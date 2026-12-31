
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';
import type { BuildOptions, BuildResult } from 'esbuild';
import type { Browser, BrowserType, Page } from 'playwright';
import type { Plan, Step, Write } from '../src/contract';
import { writeZip } from '../src/import/zip';
import { excelDate } from '../src/import/xlsx';

const enabled = process.env.MI_PRODUCT_BROWSER_TEST === '1';
const nodeRequire = createRequire(resolve('package.json'));
const options = { skip: !enabled, timeout: 40_000 };

async function browserFixture(use: (page: Page) => Promise<void>): Promise<void> {
  const { chromium } = nodeRequire('playwright') as { chromium: BrowserType };
  const { build } = nodeRequire('esbuild') as { build: (options: BuildOptions) => Promise<BuildResult> };
  const bundle = await build({
    stdin: {
      contents: [
        "export { parseXlsx } from './src/import/xlsx';",
        "export { parseClipboard } from './src/import/clipboard';",
        "export { renderPlan } from './src/views/plan';",
        "export { routePaletteKey } from './src/editor/keys';",
        "export { openImport } from './src/import/importModal';",
        "export { openPack } from './src/pack/packModal';",
      ].join('\n'),
      resolveDir: process.cwd(),
    },
    bundle: true,
    platform: 'browser',
    // Plan's linked issues share the desktop finder. Only initialise its native imports here.
    external: ['node:fs', 'node:fs/promises', 'node:child_process', 'node:path'],
    banner: { js: 'window.require = () => ({ realpath: { native() {} } });' },
    format: 'iife',
    globalName: 'productFixture',
    write: false,
    plugins: [{
      name: 'native-api-fixture',
      setup(plugin) {
        plugin.onResolve({ filter: /^(?:obsidian|node:crypto|node:util)$/ }, ({ path }) => ({ path, namespace: 'fixture' }));
        plugin.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({
          contents: path === 'node:util'
            ? 'export const promisify = fn => fn; export function isDeepStrictEqual() { throw new Error("Issue edits require the Node fixture"); }'
            : path === 'obsidian' ? [
            'export class Scope {} export class Modal {} export class Menu {} export class PluginSettingTab {}',
            'export function addIcon() {} export function removeIcon() {}',
            'export function finishRenderMath() {} export function loadMathJax() {} export function renderMath() {}',
            'export class Notice { constructor() { throw new Error("Unexpected native notice"); } }',
            'export function setIcon() {}',
            'export function getIconIds() { return []; }',
            'export function parseYaml(text) {',
            "  return Object.fromEntries(text.trim().split(/\\r?\\n/).filter(Boolean).map(line => {",
            "    const colon = line.indexOf(':');",
            "    return [line.slice(0, colon), JSON.parse(line.slice(colon + 1))];",
            '  }));',
            '}',
            'export const stringifyYaml = JSON.stringify;',
          ].join('\n') : [
            'export const randomUUID = () => globalThis.crypto.randomUUID();',
            'export const randomBytes = (count) => globalThis.crypto.getRandomValues(new Uint8Array(count));',
            'export function createHash() { throw new Error("Native hash is covered by Node unit tests"); }',
          ].join('\n'),
        }));
      },
    }],
  });
  const browser: Browser = await chromium.launch({
    channel: 'chrome',
    args: ['--disable-background-networking', '--disable-component-update', '--disable-sync', '--no-first-run'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, offline: true });
    await page.route('**/*', route => route.abort());
    await page.setContent('<main class="mi-root" style="width:860px;height:800px;position:relative"><div id="host"><div class="view"></div></div></main>');
    const css = await Promise.all(['tokens.css', 'views.css', 'product-extra.css', 'table-widths.css', 'issue-inline.css']
      .map(name => readFile('styles/' + name, 'utf-8')));
    await page.addStyleTag({ content: css.join('\n') });
    await page.addScriptTag({ content: bundle.outputFiles![0].text });
    await use(page);
  } finally {
    await browser.close();
  }
}

test('palette shortcuts work only in the non-modal month panel among dialogs', options, async () => {
  await browserFixture(async page => {
    await page.evaluate(() => {
      document.body.innerHTML = '<section class="mi-month-edit" data-day-panel role="dialog">' +
        '<div class="mi-editor"><div class="le" contenteditable="true"></div></div></section>';
      document.addEventListener('keydown', event => (window as any).productFixture.routePaletteKey(event, {
        action: (name: string) => document.body.dataset.action = name,
      }));
    });
    await page.locator('.le').focus();
    for (const key of ['Control+k', 'Control+Space']) {
      await page.keyboard.press(key);
      assert.equal(await page.getAttribute('body', 'data-action'), 'palette');
      await page.evaluate(() => delete document.body.dataset.action);
    }
    await page.locator('section').evaluate(panel => panel.setAttribute('aria-modal', 'true'));
    await page.keyboard.press('Control+k');
    assert.equal(await page.getAttribute('body', 'data-action'), null);
    await page.locator('.mi-editor').evaluate(editor => editor.setAttribute('role', 'dialog'));
    await page.locator('section').evaluate(panel => panel.removeAttribute('aria-modal'));
    await page.keyboard.press('Control+Space');
    assert.equal(await page.getAttribute('body', 'data-action'), null);
  });
});

const worksheet = (text: string) => '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
  + text + '</sheetData></worksheet>';
const relation = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const xmlRow = (number: number, cells: string, attrs = '') => '<row r="' + number + '" ' + attrs + '>' + cells + '</row>';

test('Chromium parses OOXML variants and two Excel HTML clipboard shapes offline', options, async () => {
  const files = {
    'xl/workbook.xml': '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
      + '<workbookPr date1904="1"/><sheets><sheet r:id="rId1" name="합성 시트"/><sheet r:id="rId2" name="숨김" state="veryHidden"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Type="' + relation + 'worksheet" Target="worksheets/sheet1.xml"/>'
      + '<Relationship Id="rId2" Type="' + relation + 'worksheet" Target="worksheets/sheet2.xml"/></Relationships>',
    'xl/sharedStrings.xml': '<sst><si><t>STEP_ID</t></si><si><r><t>합성</t></r><r><t> 계측</t></r><rPh><t>제외</t></rPh></si></sst>',
    'xl/worksheets/sheet1.xml': worksheet(
      xmlRow(3, '<c r="A3" t="s"><v>0</v></c><c r="C3" t="inlineStr"><is><t>다음 Lot</t></is></c>')
      + xmlRow(4, '<c r="A4" t="inlineStr"><is><t>숨긴 행</t></is></c>', 'hidden="1"')
      + xmlRow(5, '<c r="A5" t="s"><v>1</v></c><c r="C5"><v>44910</v></c><c r="D5" t="b"><v>1</v></c>')),
    'xl/worksheets/sheet2.xml': worksheet(xmlRow(1, '<c r="A1"><v>0</v></c>')),
  };
  const books = [
    files,
    { ...files, 'xl/worksheets/sheet1.xml': worksheet(xmlRow(1, '<c r="A1" t="s"><v>1</v></c>')) },
    { ...files, 'xl/worksheets/sheet1.xml': worksheet(xmlRow(1, '<c r="A1" t="inlineStr"><is><r><t>인라인</t></r></is></c>')) },
    { ...files, 'xl/worksheets/sheet1.xml': worksheet(xmlRow(1, '<c r="A1"><v>1</v></c>') + xmlRow(2, '<c r="A2"><v>2</v></c>', 'hidden="true"')) },
    { ...files, 'xl/worksheets/sheet1.xml': worksheet(xmlRow(1, '<c r="A1"><v>44909.75</v></c>')) },
  ];
  const archives = books.map(book => [...writeZip(new Map(Object.entries(book).map(([key, value]) => [key, new TextEncoder().encode(value)])))]);
  await browserFixture(async page => {
    const result = await page.evaluate(async inputs => {
      const api = (window as any).productFixture;
      const allCases = await Promise.all(inputs.map(bytes => api.parseXlsx(new Uint8Array(bytes))));
      const excel = '<!--StartFragment--><table><tr><td style="mso-number-format:\\@">0001</td><td>검사<br>계측</td></tr></table>';
      const merged = '<table><tr><td rowspan="2">제품</td><td colspan="2">Step</td></tr>'
        + '<tr><td>0002</td><td><span>이름</span></td></tr></table>';
      const a = api.parseClipboard(excel, '', '계획', document).rows;
      const b = api.parseClipboard(merged, '', '계획', document).rows;
      return { xlsx: allCases[0], allCases, a, b };
    }, archives);
    assert.equal(result.xlsx.length, 1);
    assert.equal(result.xlsx[0].date1904, true);
    assert.deepEqual(result.xlsx[0].rowNumbers, [3, 5]);
    assert.deepEqual(result.xlsx[0].rows[0], ['STEP_ID', undefined, '다음 Lot']);
    assert.deepEqual(result.xlsx[0].rows[1], ['합성 계측', undefined, '44910', 'TRUE']);
    assert.deepEqual(result.allCases.map((workbook: unknown[]) => workbook.length), [1, 1, 1, 1, 1]);
    assert.deepEqual(result.allCases.slice(1).map((workbook: { rows: string[][] }[]) => workbook[0].rows), [
      [['합성 계측']], [['인라인']], [['1']], [['44909.75']],
    ]);
    assert.equal(excelDate(result.allCases[4][0].rows[0][0], result.allCases[4][0].date1904), '2026-12-15');
    assert.deepEqual(result.a, [['0001', '검사\n계측']]);
    assert.deepEqual(result.b, [['제품', 'Step', ''], ['', '0002', '이름']]);
  });
});

test('Chromium drives a 9,549-row Plan, keyboard editing, lock and Excel preview/apply', options, async t => {
  await browserFixture(async page => {
    const notices: string[] = [];
    page.on('pageerror', error => notices.push(error.message));
    const path = 'MI/제품/합성/Plan 1.md', sidecar = 'MI/제품/합성/Plan 1.steps.tsv';
    await page.evaluate(({ path, sidecar }) => {
      const api = (window as any).productFixture;
      const row = (index: number): Step => ({
        id: 'S-' + index, code: String(index), name: '합성 Step ' + index, kind: index === 0 ? 'proc' : 'mi',
        owner: index % 2 ? '테스트' : '', stage: '2', next_lot: '2026-12-16', tool_group: 'OP', tool: 'OP-01',
        method: index ? '검사' : '', ppid: '', note: '',
      });
      let rows = Array.from({ length: 9549 }, (_, index) => row(index));
      const history: Step[][] = [];
      const owner = { owner: '테스트', ver: 1, exported: '2026-12-01' };
      const plan: Plan = { id: 'PL-000001', path, productId: 'P-000001', productName: '합성', plan: 'Plan 1', owner: owner.owner, packVer: owner.ver };
      const text = '---\nmi_type: "plan"\nmi_id: "PL-000001"\nproduct: "P-000001"\nplan: "Plan 1"\nmi_pack: '
        + JSON.stringify(owner) + '\nsteps_file: "Plan 1.steps.tsv"\n---\n';
      const docs = new Map([
        [path, text],
        [sidecar, 'id\tcode\tname\tkind\tmethod\ttool_group\ttool\tppid\tstage\towner\tnext_lot\tnote\n'
         + 'S-0\t0\t묶음\tproc\t\t\t\t\t\t\t\t\nS-1\t1\t합성 Step 1\tmi\t검사\tOP\tOP-01\t\t2\t테스트\t2026-12-16\t\n'],
      ]);
      const writes: { label: string; bundle: Write[] }[] = [];
      const toast: string[] = [];
      const ctx = {
        today: '2026-12-15', me: '테스트', selection: {} as { plan?: string; step?: string },
        notify: (text: string) => toast.push(text),
        select: (value: { plan?: string; step?: string }) => { ctx.selection = value; },
        data: {
          plans: new Map([[plan.id, plan]]), issues: new Map(),
          steps: async () => rows.slice(),
          writeSteps: async (_: string, next: Step[]) => { history.push(rows); rows = next; },
          undo: async () => { rows = history.pop()!; },
          read: async (path: string) => docs.get(path) ?? null,
          commit: async (label: string, bundle: Write[]) => { writes.push({ label, bundle }); },
          subscribe: () => () => undefined, state: (_: string, fallback: unknown) => fallback, remember: async () => undefined,
        },
        open: () => undefined, refresh: () => undefined, source: () => undefined,
      };
      const host = document.querySelector('.view');
      // During tab restoration Obsidian may supply the file path before indexing metadata.
      const cleanup = api.renderPlan(host, ctx, plan.path);
      Object.assign(window, { demo: { api, ctx, plan, writes, toast, cleanup, rows: () => rows } });
    }, { path, sidecar });

    assert.equal(await page.locator('[data-plan].on').textContent({timeout:2000}), 'Plan 1');
    await page.locator('[data-step="S-1"]').waitFor();
    assert.equal(await page.locator('.gr').getAttribute('aria-rowcount'), '9550');
    assert.ok(await page.locator('.grr').count() < 70);
    await page.locator('[data-step="S-1"] [data-col="1"]').dblclick();
    const editor = page.locator('[data-edit]');
    await editor.fill('합성 이름 변경');
    await editor.press('Escape');
    assert.equal(await page.locator('[data-step="S-1"] [data-col="1"]').textContent(), '합성 Step 1');
    await page.locator('[data-step="S-1"] [data-col="1"]').click();
    await page.locator('.gr').press('F2');
    await editor.fill('합성 이름 변경');
    await editor.press('Tab');
    assert.match((await page.locator('.gr').getAttribute('aria-activedescendant'))!, /-2$/);
    await page.locator('.gr').press('Control+z');
    assert.equal(await page.locator('[data-step="S-1"] [data-col="1"]').textContent(), '합성 Step 1');
    await page.locator('[data-step="S-1"] [data-col="5"] .stg').click();
    await page.locator('.gr').press('5');
    assert.equal(await page.locator('[data-step="S-1"] .stg').textContent(), 'PRP 연동');
    await page.locator('.gr').press('ArrowDown');
    assert.equal(await page.evaluate(() => (window as any).demo.ctx.selection.step), 'S-2');
    for (let index = 0; index < 10; index++) {
      await page.locator('.gr').press('1');
      await page.locator('.gr').press('ArrowDown');
    }
    assert.deepEqual(await page.evaluate(() => (window as any).demo.rows().slice(2, 12).map((step: Step) => step.stage)),
      Array(10).fill('1'));
    await page.getByRole('button', { name: '합성 Step 0 접기' }).click();
    assert.equal(await page.locator('.gr').getAttribute('aria-rowcount'), '2');
    await page.locator('.gr').press('Space');
    assert.equal(await page.locator('.gr').getAttribute('aria-rowcount'), '9550');

    const frameStats = await page.evaluate(async () => {
      const grid = document.querySelector('.gr')!;
      const frames: number[] = [];
      for (let i = 1; i <= 15; i++) {
        await new Promise<void>(resolve => requestAnimationFrame(time => {
          frames.push(time);
          grid.scrollTop = (grid.scrollHeight - grid.clientHeight) * i / 15;
          resolve();
        }));
      }
      return { max: Math.max(...frames.slice(1).map((frame, index) => frame - frames[index])) };
    });
    await page.locator('[data-step="S-9548"]').waitFor();
    assert.ok(await page.locator('.grr').count() < 70);
    t.diagnostic('Offline Chromium scripted scroll, max RAF interval ' + frameStats.max.toFixed(1) + ' ms');

    await page.locator('[data-f="mine"]').click();
    await page.locator('#pq').fill('합성 Step 5');
    await page.locator('[data-step="S-5"]').waitFor();
    await page.locator('.vh [data-a="import"]').click();
    await page.getByRole('dialog').evaluate(dialog => {
      const transfer = new DataTransfer();
      transfer.setData('text/plain', 'Step Code\tMI_TYPE\tPPID\n1\t검사\tRCP-02');
      dialog.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, clipboardData: transfer }));
    });
    await page.getByRole('button', { name: /\d개 반영/ }).waitFor({ state: 'visible' });
    assert.equal(await page.evaluate(() => (window as any).demo.writes.length), 0);
    await page.getByRole('button', { name: /\d개 반영/ }).click();
    const result = await page.evaluate(() => (window as any).demo.writes);
    assert.equal(result.length, 1);
    assert.deepEqual(result[0].bundle.map((item: Write) => item.path), [sidecar, path]);
    assert.ok(result[0].bundle[0].text.includes('RCP-02'));
    assert.ok(result[0].bundle[0].text.includes('\t2\t테스트\t2026-12-16'));

    await page.evaluate(() => {
      const demo = (window as any).demo;
      demo.ctx.me = '다른 담당자';
      demo.api.openPack(demo.ctx, 'out', demo.plan.id);
    });
    assert.equal(await page.getByRole('dialog').count(), 0);
    await page.locator('#pq').clear();
    await page.locator('[data-f="all"]').click();
    await page.locator('[data-step="S-1"] [data-col="5"] .stg').click();
    await page.locator('.gr').press('6');
    const lock = await page.evaluate(() => ({ stage: (window as any).demo.rows()[1].stage, toast: (window as any).demo.toast }));
    assert.equal(lock.stage, '5');
    assert.ok(lock.toast.some((line: string) => line.includes('담당자만 팩')));
    assert.ok(lock.toast.some((line: string) => line.includes('값 변경은 담당자에게')));
    assert.deepEqual(notices, []);

    const switches = await page.evaluate(async () => {
      const demo = (window as any).demo;
      demo.cleanup();
      demo.ctx.me = '테스트';
      demo.ctx.selection = {};
      const alternate = { ...demo.plan, id: 'PL-000002', plan: 'Plan 2' };
      demo.ctx.data.plans.set(alternate.id, alternate);
      const fixtureRows = demo.rows().slice(0, 100);
      demo.ctx.data.steps = async () => fixtureRows.slice();
      const host = document.querySelector('.view')!;
      let cleanup: (() => void) | undefined;
      const measurements: number[] = [];
      for (let index = 0; index < 12; index++) {
        cleanup?.();
        const start = performance.now();
        cleanup = demo.api.renderPlan(host, demo.ctx, index % 2 ? alternate.id : demo.plan.id);
        await new Promise<void>(resolve => {
          const mounted = new MutationObserver(() => {
            if (!host.querySelector('[data-step="S-1"]')) return;
            mounted.disconnect();
            resolve();
          });
          mounted.observe(host, { childList: true, subtree: true });
        });
        measurements.push(performance.now() - start);
      }
      cleanup?.();
      return measurements;
    });
    assert.ok(switches.every(sample => sample <= 100), JSON.stringify(switches));
    t.diagnostic('Offline Chromium 2 × 100-row Plan switch, max ' + Math.max(...switches).toFixed(1) + ' ms');
  });
});
