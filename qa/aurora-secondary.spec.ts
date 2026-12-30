import { monitorPageErrors } from './auroraHarness';
import { cp, mkdir, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, type Page } from '../plugin/node_modules/@playwright/test/index.mjs';
import { EVAL_PATH, evaluationApi, parseEvaluations } from '../plugin/src/core/eval/evalData';
import { repo } from '../tools/vault-fixtures.mjs';
import { onRendererError, openJournal, closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

import { audit } from './auroraHarness';
const output = join(repo, 'qa/screens/040/secondary');
const viewport = { width: 1440, height: 900 };
const clock = new Date('2026-12-15T09:10:00+09:00');
const html = 'MI/노트/MI 공정업무/HTML 문서.md';
const screens = [
  'structure', 'classification', 'free', 'tasks', 'week', 'month', 'day', 'plan',
  'evaluation-list', 'evaluation', 'htmlPage', 'palette', 'import', 'pack-import', 'settings',
] as const;
type Screen = typeof screens[number];

// Same small matrix as wp23.spec.ts, with deterministic wait times.
function evaluation() {
  const db = parseEvaluations(null);
  const api = evaluationApi(db, () => {});
  api.createEvaluation({
    name: '합성 평가 A', request_id: 'synthetic', template_id: 1, excluded: [],
    equipment: ['EQ-A', 'EQ-B'].map(name => ({ name, vendor: null })),
    lots: [{ lot_no: 'LOT-A', wafers: ['01', '02'] }],
  });
  api.setEvalWarnHours(1, { inspection_wait: 4, review_wait: 4 });
  const ago = (hours: number) => new Date(+clock - hours * 3600000).toISOString();
  api.moveEvalCells(1, { moves: [
    { cell_id: 1, stage_key: 'inspection_wait', at: ago(10) },
    { cell_id: 3, stage_key: 'review_wait', at: ago(5) },
    { cell_id: 4, stage_key: 'closed', at: ago(1) },
  ] });
  return db;
}

async function setup(vault: string, mode: string, density = 'normal') {
  await cp(join(repo, 'sample-vault'), vault, { recursive: true });
  const config = join(vault, '.obsidian');
  await cp(join(repo, 'theme/MI Graphite'), join(config, 'themes/MI Graphite'), { recursive:true });
  await cp(join(repo, 'theme/MI Aurora'), join(config, 'themes/MI Aurora'), { recursive: true });
  await writeFile(join(config, 'appearance.json'), JSON.stringify({
    cssTheme: 'MI Aurora', theme: mode === 'dark' ? 'obsidian' : 'moonstone',
  }));
  await copyBuiltPlugin(vault);
  await writeFile(join(config, 'plugins/mi-planner/data.json'), JSON.stringify({
    name: '나', density, firstRunDone: true, start: 'today',
  }));
  await writeFile(join(vault, 'MI/.mi/state.json'), JSON.stringify({ lastSelection: { issue: 'T-0509' } }));
  await mkdir(join(vault, 'MI/평가'), { recursive: true });
  await writeFile(join(vault, EVAL_PATH), JSON.stringify(evaluation()));
  await writeFile(join(vault, html), [
    '---', 'mi_type: "note"', 'mi_id: "N-0999"', 'mi_page: "html"', 'mi_order: 10', '---',
    '<style>body{font:14px/1.6 system-ui;padding:24px}h2{font-size:17px}</style>',
    '<h2>TSV Reveal 설비사 간 검출력 비교</h2>',
    '<p>동일 시편 외곽에서 설비 B 검출 건수가 많음. 광학 조건 고정 후 같은 위치 3점 재측정.</p>',
  ].join('\n'));
}

async function settle(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}

async function compare(reference: Page, actual: Page, name: Screen, mode: string) {
  // The tracked Aurora targets are visual references. Verify the unified layout separately.
  const url = pathToFileURL(join(repo, 'design/aurora', name + '.html'));
  url.searchParams.set('mode', mode);
  await reference.goto(url.href);
  await expect(reference.locator('.screen,dialog')).toBeVisible();
  if (name === 'day' || name === 'week' || name === 'month') {
    await expect(reference.locator('body')).toHaveAttribute('data-screen', name);
    await expect(reference.locator('html')).toHaveAttribute('data-mode', mode);
    await expect(actual.locator('.mod-root .mi-jr:visible')).toHaveAttribute('data-view', name);
  }
  await Promise.all([settle(reference), settle(actual)]);
  const path = (kind: string) => join(output, name + '-' + mode + '-' + kind + '.png');
  const options = { animations: 'disabled', scale: 'css' } as const;
  const target = await reference.screenshot({ ...options, path: path('target') });
  // The native settings page displays an absolute path to its temporary vault.
  const mask = name === 'settings'
    ? [actual.locator('.setting-item').filter({ hasText: '볼트 경로' }).locator('.setting-item-description')] : [];
  const shot = await actual.screenshot({ ...options, mask, maskColor: 'gray', path: path('actual') });
  const pair = await reference.evaluate(async data => {
    const canvas = document.createElement('canvas');
    canvas.width = innerWidth * 2;
    canvas.height = innerHeight;
    const context = canvas.getContext('2d')!;
    for (const [index, src] of data.entries()) {
      const image = new Image();
      image.src = 'data:image/png;base64,' + src;
      await image.decode();
      if (image.width !== innerWidth || image.height !== innerHeight) throw Error('Unexpected image dimensions');
      context.drawImage(image, index * innerWidth, 0);
    }
    return canvas.toDataURL().split(',')[1];
  }, [target.toString('base64'), shot.toString('base64')]);
  await writeFile(path('pair'), Buffer.from(pair, 'base64'));
}

for (const density of ['normal','compact','cozy'])
for (const mode of ['dark', 'light']) test('Aurora secondary visual · ' + mode + ' ' + density, async ({}, info) => {
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({ channel: 'msedge', args: ['--disable-background-networking', '--disable-sync'] });
  try {
    const reference = await browser.newPage({ viewport, offline: true });
    const errors: string[] = [];
    onRendererError(reference, error => errors.push(error.message), 'reference');
    reference.on('request', request => {
      if (!request.url().startsWith('file:')) errors.push('Unexpected reference request ' + request.resourceType());
    });
    await withIsolatedVault('MI-Secondary', info, vault => setup(vault, mode, density), async page => {
      await monitorPageErrors(page, errors);
      page.setDefaultTimeout(6500);
      await page.setViewportSize(viewport);
      await page.clock.setFixedTime(clock);
      await page.waitForFunction(() => window.app!.metadataCache.initialized && window.app!.metadataCache.isCacheClean());
      await page.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ }).click();
      await closeTrustSettings(page, undefined, 'page-close');
      const nav = page.locator('[data-type=mi-nav]:visible');
      const main = page.locator('.mod-root .workspace-leaf-content:visible .mi-root').first();
      await expect(main.locator('.jr-days:not(.mi-ghost) .jr-day.selected .jr-editor:visible .le')).toBeVisible();
      await expect(main).toHaveAttribute('data-density', density);
      await expect(page.locator('body')).toHaveClass(new RegExp('theme-' + mode));
      expect(await page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--mi-aurora').trim())).toBe('1');
      const captured: Screen[] = [];
      const checks:Awaited<ReturnType<typeof audit>>[] = [];
      const shot = async (name: Screen, target = page) => {
        await target.mouse.move(0, 0);
        await expect(target.locator('.notice:visible')).toHaveCount(0);
        await settle(target);
        for (const width of [1024,1280,1440]) {
          await target.setViewportSize({width,height:viewport.height});
          await settle(target);
          const checked = await audit(target,name);
          checks.push(checked);
          expect.soft(checked.issues,name+' '+width+' contrast and bounds').toEqual([]);
          const overflow = await target.evaluate(() => [...document.querySelectorAll<HTMLElement>(
          '.mod-root .mi-root, .mod-root .mi-root .vh, .mod-root .mi-root .tb, .mi-plan .grh, .mi-structure .sth, .eb-tools, .pal, .mi-product-dialog .drop',
        )].filter(el => el.offsetWidth && el.scrollWidth > el.clientWidth + 1).map(el => el.className));
          expect.soft(overflow, name + ' ' + width + ' visible toolbar overflow').toEqual([]);
        }
        if (density === 'normal') await compare(reference, target, name, mode);
        captured.push(name);
        if (captured.length===screens.length) await writeFile(join(output,'audit-'+mode+'-'+density+'.json'),JSON.stringify(checks,null,2));
      };
      await page.evaluate(() => window.app!.workspace.rightSplit.collapse());
      await expect(page.locator('.mod-right-split.is-sidedock-collapsed')).toBeAttached();
      const open = (key: string) => key === 'week' || key === 'month' ? openJournal(page, key) : nav.locator('[data-nav="' + key + '"]').click();

      await open('tasks');
      await expect(main.locator('#tl2 .ir')).toHaveCount(9);
      await expect(main.locator('#tl2')).toContainText('300010');
      await shot('tasks');
      await open('week');
      await expect(main.locator('.jr-day[data-day]:visible')).toHaveCount(7);
      await expect(main.locator('.jr-day[data-day="2026-12-15"]')).toContainText('외곽');
      await expect(main.locator('.jr-editor .excel-add:visible')).toHaveCount(0);
      await shot('week');
      await open('month');
      await expect(main.locator('.mog .tod .jl')).toContainText('09:10');
      await shot('month');
      await main.locator('[data-day="2026-12-14"] [data-day-open]').dblclick();
      await expect(main.locator('.jr-days:not(.mi-ghost) .jr-day.selected .jr-editor:visible .le')).toContainText('MT-03');
      await shot('day');

      await open('structure');
      await expect(main.locator('[data-issue="T-0509"]')).toBeVisible();
      await shot('structure');
      await main.locator('[data-mode=class]').click();
      await expect(main.locator('.mi-structure-group').first()).toBeVisible();
      await shot('classification');
      await main.locator('[data-mode=free]').click();
      await expect(main.locator('.banner')).toContainText('원본');
      await expect(main.locator('[data-issue="T-0509"]')).toBeVisible();
      await shot('free');

      await nav.locator('[data-action=packin]').click();
      await expect(page.locator('.mi-product-dialog[open] .drop')).toContainText('ZIP');
      await shot('pack-import');
      await page.keyboard.press('Escape');
      await open('evaluation');
      const board = main.locator('.mi-eval-page');
      await expect(board.locator('.eval-row')).toHaveCount(1);
      await shot('evaluation-list');
      await board.getByRole('button', { name: '합성 평가 A' }).click();
      await expect(board.locator('.eb-cell[data-id]')).toHaveCount(4);
      await shot('evaluation');
      await nav.locator('[data-node="' + html + '"]').click();
      const note = main.locator('.mi-note');
      await expect(note.frameLocator('iframe').frameLocator('iframe').locator('h2')).toContainText('TSV Reveal');
      await shot('htmlPage');
      await nav.locator('[data-node="' + html + '"]').click({button:'right'});
      await page.getByRole('menuitem',{name:'수정',exact:true}).click();
      await expect(note.getByLabel('HTML 원문')).toBeVisible();
      await note.getByRole('button',{name:'완료',exact:true}).click();
      await expect(note.locator('iframe')).toBeVisible();

      const product = nav.locator('[data-toggle][aria-expanded=false]').filter({ hasText: 'DEMO-HBM12' });
      if (await product.count()) await product.first().click();
      await nav.getByText('R12A', { exact: true }).first().click();
      await expect(main.locator('.grr[data-step] .mi-plan-code').first()).toHaveText('100010');
      await page.evaluate(() => window.app!.workspace.rightSplit.collapse());
      await expect(page.locator('.mod-right-split.is-sidedock-collapsed')).toBeAttached();
      await expect(main.locator('.grh .c-tool')).toBeVisible();
      await shot('plan');
      await main.locator('.mi-plan-filters [data-f=warn]').click();
      await expect(main.locator('.grr[data-step]')).toHaveCount(2);
      await main.locator('.mi-plan-filters [data-f=all]').click();
      await expect(main.locator('.grr[data-step] .mi-plan-code').first()).toHaveText('100010');
      await main.locator('[data-a=import]').click();
      await expect(page.locator('.mi-product-dialog[open] .drop')).toContainText('.xlsx');
      await shot('import');
      await page.keyboard.press('Escape');
      await page.evaluate(() => window.app!.workspace.rightSplit.collapse());
      await nav.locator('[data-action=palette]').click();
      await expect(page.locator('.pal .pi.on')).toBeVisible();
      await shot('palette');
      await page.keyboard.press('Escape');

      const popup = page.context().waitForEvent('page');
      await nav.locator('[data-action=settings]').click();
      const settings = await popup;
      await settings.setViewportSize(viewport);
      await expect(settings.getByText('MI_Planner에서 가져오기', { exact: true })).toBeVisible();
      await shot('settings', settings);

      await settings.getByRole('group',{name:'밀도'}).getByText('촘촘').click();
      await expect(settings.getByRole('group',{name:'밀도'}).getByText('촘촘')).toHaveAttribute('aria-pressed','true');
      await settings.close();
      expect(captured.sort()).toEqual([...screens].sort());
      console.log('MATRIX',mode,density,captured.length,'screens × 3 widths');
      expect(errors).toEqual([]);
    });
  } finally {
    await browser.close();
  }
});

// Use native time for Obsidian's debounced appearance.json save and file watcher.
test('Aurora native appearance · switch and reopen settings',async({},info)=>{
  let root='';
  await withIsolatedVault('MI-Theme',info,vault=>setup(root=vault,'dark'),async page=>{
    await page.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    await closeTrustSettings(page);
    const nav=page.locator('[data-type=mi-nav]:visible');
    for(const [prev,name] of [['MI Aurora','MI Graphite'],['MI Graphite','MI Aurora'],['MI Aurora','']]){
      const popup=page.context().waitForEvent('page');
      await nav.locator('[data-action=settings]').click();
      const settings=await popup;
      await expect(settings.getByRole('button',{name:prev,exact:true})).toHaveAttribute('aria-pressed','true');
      if(name){
        await settings.getByRole('button',{name,exact:true}).click();
        await expect(settings.getByRole('button',{name,exact:true})).toHaveAttribute('aria-pressed','true');
        const applied=()=>page.evaluate(()=>getComputedStyle(document.body).getPropertyValue('--mi-aurora').trim());
        await expect.poll(applied).toBe(name==='MI Aurora'?'1':'');
        await expect.poll(async()=>JSON.parse(await readFile(join(root,'.obsidian/appearance.json'),'utf8')).cssTheme,{timeout:12000}).toBe(name);
      }
      await settings.close();
    }
  });
});
