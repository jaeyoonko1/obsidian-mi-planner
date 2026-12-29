import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, sep } from 'node:path';
import { promisify } from 'node:util';
import type { Locator, Page, TestInfo } from '../plugin/node_modules/@playwright/test/index.js';
import { repo } from '../tools/vault-fixtures.mjs';
import { onRendererError, openInspectorDock, closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';
import type { Context } from '../plugin/src/contract';

const notes = 'MI/노트/';
const unchangedRows = ['링크.md', '모음', '모음/기록.md', '일반', '일반/기록.md'];
const screens = join(repo, 'qa/screens/040/tree');
const nav = (p: Page) => p.locator('[data-type=mi-nav]:visible');
const node = (p: Page, path: string) => nav(p).locator('[data-node="' + notes + path + '"]');
const item = (p: Page, path: string) => p.locator('[data-type=file-explorer] .tree-item-self[data-path="' + notes + path + '"]');
const editor = (p: Page) => p.locator('.mod-root [data-type=mi-note]:visible .le').first();
const paths = async (vault: string) => (await readdir(join(vault, notes), { recursive: true })).map(s => s.split(sep).join('/')).sort();
const read = (vault: string, path: string) => readFile(join(vault, notes, path), 'utf8');
const order = async (vault: string) => JSON.parse(await readFile(join(vault, 'MI/.mi/tree.json'), 'utf8'));
const rows = (p: Page) => nav(p).locator('[data-node]').evaluateAll(els => els.map(el => el.getAttribute('data-node')!.slice('MI/노트/'.length)));

async function seed(vault: string) {
  const entries = ['C', 'A', 'B', '링크', '모음/모음', '모음/기록', '일반/기록'];
  for (const [i, path] of entries.entries()) {
    const file = join(vault, notes, path + '.md');
    await mkdir(dirname(file), { recursive: true });
    const body = path === '링크' ? '[[A]] · [[B]] · [[모음]]' : path + ' 본문';
    await writeFile(file, ['---', 'mi_type: note', 'mi_id: N-000' + (i + 1), 'mi_order: ' + i, '---', body, ''].join('\n'));
  }
  await mkdir(join(vault, 'MI/.mi'), { recursive: true });
  await writeFile(join(vault, 'MI/.mi/ids.json'), JSON.stringify({ N: entries.length, T: 0 }));
  await writeFile(join(vault, 'MI/.mi/tree.json'), JSON.stringify({ [notes + '모음']: 4, [notes + '일반']: 5 }));
}

async function desktop(info: TestInfo, exercise: (p: Page, vault: string) => Promise<void>, theme = 'light', populate = seed, cssTheme = 'MI Aurora') {
  let root = '';
  await withIsolatedVault('MI-NoteTree021', info, async vault => {
    root = vault;
    await populate(vault);
    await copyBuiltPlugin(vault);
    const config = join(vault, '.obsidian');
    await cp(join(repo, 'theme', cssTheme), join(config, 'themes', cssTheme), { recursive: true });
    await writeFile(join(config, 'appearance.json'), JSON.stringify({ cssTheme, theme: theme === 'dark' ? 'obsidian' : 'moonstone' }));
    await writeFile(join(config, 'app.json'), JSON.stringify({ alwaysUpdateLinks: true, trashOption: 'local', nativeMenus: false }));
    await writeFile(join(config, 'community-plugins.json'), JSON.stringify(['mi-planner']));
    await writeFile(join(config, 'plugins/mi-planner/data.json'), JSON.stringify({ firstRunDone: true, name: '나', density: 'compact', start: 'today' }));
  }, async p => {
    const errors: string[] = [];
    let phase = 'before trust';
    onRendererError(p, (e: Error) => errors.push(e.stack || e.message || String(e)));
    p.setDefaultTimeout(5000);
    const session = await p.context().newCDPSession(p);
    session.on('Runtime.exceptionThrown', ({exceptionDetails: e}) =>
      console.log('Note tree renderer', phase, e));
    await session.send('Runtime.enable');
    await p.waitForFunction(() => window.app!.metadataCache.initialized && window.app!.metadataCache.isCacheClean());
    await p.setViewportSize({ width: 1440, height: 900 });
    expect(await p.evaluate(() => window.require('electron').ipcRenderer.sendSync('version'))).toBe('1.13.7');
    phase = 'enable plugin';
    await p.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ }).click();
    try {
      await expect(nav(p).locator('[data-node]').first()).toBeVisible();
      await closeTrustSettings(p);
      await expect(p.locator('body')).toHaveClass(new RegExp('theme-' + theme));
      phase = 'exercise';
      await exercise(p, root);
      expect(errors).toEqual([]);
    } catch (error) {
      console.log('Note tree', errors, await p.locator('.notice').allTextContents(), await paths(root), await rows(p));
      await p.screenshot({ path: info.outputPath('failure.png'), scale: 'css' });
      throw error;
    }
  });
}

async function explorer(p: Page) {
  await p.evaluate(async () => {
    const workspace = window.app!.workspace;
    await workspace.revealLeaf(workspace.getLeavesOfType('file-explorer')[0]);
  });
  for (const path of ['MI', 'MI/노트']) {
    const folder = p.locator('[data-type=file-explorer] .nav-folder-title[data-path="' + path + '"]');
    await expect(folder).toBeVisible();
    if (await folder.locator('..').evaluate(el => el.classList.contains('is-collapsed'))) await folder.click();
  }
  await expect(p.locator('[data-type=file-explorer] .nav-file-title:visible').first()).toBeVisible();
}

async function drag(source: Locator, target: Locator, fraction = .5) {
  const height = await target.evaluate(el => el.getBoundingClientRect().height);
  await source.dragTo(target, { targetPosition: { x: 70, y: height * fraction } });
}

async function openNote(p: Page, path: string, text: string) {
  await expect.poll(() => p.evaluate(() => window.app!.workspace.getActiveFile()?.path)).toBe(notes + path);
  await expect(editor(p)).toContainText(text);
}

async function follow(p: Page, name: string, path: string, text: string) {
  const link = editor(p).locator('[data-link]').filter({ hasText: new RegExp('^' + name + '$') });
  await expect(link).toBeVisible();
  const target = await link.getAttribute('data-link');
  await expect.poll(() => p.evaluate(target => window.app!.metadataCache.getFirstLinkpathDest(target!, 'MI/노트/링크.md')?.path, target))
    .toBe(notes + path);
  await link.click({ modifiers: ['Control'] });
  await openNote(p, path, text);
}

async function nest(p: Page, vault: string) {
  await drag(node(p, 'B.md'), node(p, 'A.md'));
  await expect(node(p, 'A')).toHaveAttribute('aria-expanded', 'true');
  await expect(node(p, 'A/B.md')).toBeVisible();
  await expect(node(p, 'A/A.md')).toHaveCount(0);
  await expect.poll(async () => (await rows(p)).slice(0, 4)).toEqual(['C.md', 'A', 'A/B.md', '링크.md']);
  await expect.poll(async () => (await order(vault))[notes + 'A']).toBe(1);
  expect(await paths(vault)).not.toContain('A.md');
  expect(await paths(vault)).not.toContain('B.md');
  expect(await read(vault, 'A/A.md')).toContain('A 본문');
  expect(await read(vault, 'A/B.md')).toContain('B 본문');
}

test('WP25-1 본문 저장과 구조 변경 분리', async ({}, info: TestInfo) => {
  const day = '2026-12-10';
  const journal = 'MI/일지/2026/' + day + '.md';
  const frames = (p: Page) => p.evaluate(() => new Promise<void>(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await desktop(info, async (p, vault) => {
    const body = nav(p).locator('#lbody');
    const middle = () => body.evaluate(el => { el.scrollTop = (el.scrollHeight - el.clientHeight) / 2; });
    await middle();
    await node(p, '일반').click();
    await node(p, '모음/기록.md').click();
    await openNote(p, '모음/기록.md', '모음/기록 본문');
    for (const path of [notes + '모음/기록.md', journal]) {
      if (path === journal) await nav(p).locator('[data-date="' + day + '"]').click();
      const area = path === journal ? p.locator('.mod-root .mi-jr[data-view=day]:visible .jr-days:not(.mi-ghost) .jr-day.selected .jr-editor:visible .le') : editor(p);
      await area.locator('.le-t').first().click();
      await p.keyboard.press('End');
      await middle();
      await frames(p);
      await expect(node(p, '일반')).toHaveAttribute('aria-expanded', 'false');
      const probe = await body.evaluateHandle((el, prefix) => {
        const app = window.app!;
        const { data } = (app.plugins.plugins['mi-planner'] as unknown as { host: { context: Context } }).host.context;
        const side = el.parentElement!;
        const find = (name: string) => el.querySelector('[data-node="' + prefix + name + '"]')!;
        const child = find('모음/기록.md'), sibling = find('일반');
        const selected = child.classList.contains('on'), top = el.scrollTop;
        const native = ['.nav-file-title.is-active', '.mod-left-split .workspace-tab-header.is-active'].map(s => document.querySelector(s));
        const events: Record<string, number[]> = {};
        const mark = (kind: string, file = '') => (events[kind + (file.split('/')[1] ?? '')] ??= []).push(Math.round(performance.now()));
        const input = (e: Event) => mark(e.type);
        document.addEventListener('keydown', input, true);
        document.addEventListener('blur', input, true);
        const modify = app.vault.on('modify', file => mark('modify', file.path));
        const metadata = app.metadataCache.on('changed', file => mark('metadata', file.path));
        const unsubscribe = data.subscribe(file => mark('data', file));
        const observer = new MutationObserver(records => {
          for (const record of records) for (const removed of record.removedNodes)
            if ([side, el, child, sibling].some(n => removed.contains(n))) mark('detach');
        });
        observer.observe(side.parentElement!, { childList: true, subtree: true });
        return () => {
          observer.disconnect();
          unsubscribe();
          app.vault.offref(modify);
          app.metadataCache.offref(metadata);
          document.removeEventListener('keydown', input, true);
          document.removeEventListener('blur', input, true);
          return { events, detachCount: events.detach?.length ?? 0, top, after: el.scrollTop,
            sameRows: side.isConnected && el.isConnected && child === find('모음/기록.md') && sibling === find('일반'),
            selection: child.classList.contains('on') === selected, expanded: sibling.getAttribute('aria-expanded'),
            native: native.map(n => n?.isConnected ?? null) };
        };
      }, notes);
      try {
        await p.keyboard.type('abcdefghij', { delay: 50 });
        await p.keyboard.type('xyz', { delay: 600 });
        await expect(area).toBeFocused();
        await area.blur();
        await expect.poll(() => readFile(join(vault, path), 'utf8')).toContain('abcdefghijxyz');
        await frames(p);
        await p.evaluate(async path => {
          const app = window.app!;
          const file = app.vault.getFileByPath(path)!;
          await app.vault.modify(file, await app.vault.read(file) + 'external\n');
        }, path);
        await expect(area).toContainText('external');
        await frames(p);
      } finally {
        const result = await probe.evaluate(stop => stop());
        console.log('WP25-1', result);
        await probe.dispose();
        expect.soft(result.detachCount).toBe(0);
        expect.soft(result.sameRows).toBe(true);
        expect.soft(result.after).toBe(result.top);
        expect.soft(result.selection).toBe(true);
        expect.soft(result.expanded).toBe('false');
      }
    }
    const untouched = await node(p, '모음/기록.md').elementHandle();
    const late = await p.evaluateHandle(async () => {
      const { data } = (window.app!.plugins.plugins['mi-planner'] as unknown as { host: { context: Context } }).host.context;
      const steps = data.steps;
      let release!: () => void;
      const gate = new Promise<void>(resolve => { release = resolve; });
      data.steps = async id => { await gate; return steps(id); };
      await data.commit('제품 추가', [{ path: 'MI/제품/검사/검사.md', expected: null,
        text: '---\nmi_type: plan\nmi_id: PL-123456\nproduct: P-123456\nplan: 검사\nsteps_file: 검사.steps.tsv\n---\n' }]);
      return () => { data.steps = steps; release(); };
    });
    await expect(nav(p).locator('[data-toggle="P-123456"]')).toBeAttached();
    await node(p, 'A.md').focus();
    const mixed = await p.evaluate(async prefix => {
      const app = window.app!;
      const { data } = (app.plugins.plugins['mi-planner'] as unknown as { host: { context: Context } }).host.context;
      const bodyPath = prefix + '링크.md';
      const expected = await data.read(bodyPath);
      const frames: string[][] = [];
      let batch: string[] | undefined;
      const stop = data.subscribe(path => {
        if (!batch) {
          batch = [];
          frames.push(batch);
          requestAnimationFrame(() => { batch = undefined; });
        }
        batch.push(path === bodyPath ? 'body' : path === prefix + '추가.md' ? 'create' :
          path === prefix + 'C.md' ? 'badge' : 'other');
      });
      await data.commit('동시 변경', [
        { path: prefix + '추가.md', text: '---\nmi_type: note\nmi_id: N-0999\nmi_order: 3\n---\n추가\n', expected: null },
        { path: prefix + 'C.md', fields: { mi_issue: 'T-0001' } },
        { path: 'MI/이슈/T-0001.md', fields: { status: 'done' } },
        { path: bodyPath, expected, text: expected + '본문만 변경\n' },
      ]).finally(stop);
      return frames;
    }, notes);
    expect(mixed.some(group => group.includes('create') && group.includes('badge') && group.at(-1) === 'body')).toBe(true);
    await expect(node(p, '추가.md')).toBeVisible();
    await expect(node(p, 'C.md')).toContainText('T-0001');
    await expect(nav(p).locator('[data-nav=tasks] .ct')).toHaveText('0');
    await p.evaluate(async prefix => {
      const app = window.app!;
      await app.vault.rename(app.vault.getFileByPath(prefix + 'A.md')!, prefix + '변경.md');
      await app.vault.trash(app.vault.getFileByPath(prefix + '추가.md')!, false);
    }, notes);
    await expect(node(p, '변경.md')).toBeFocused();
    await expect(node(p, 'C.md')).toContainText('T-0001');
    await expect(node(p, '추가.md')).toHaveCount(0);
    await expect(nav(p).locator('[data-nav=tasks] .ct')).toHaveText('0');
    await drag(node(p, 'B.md'), node(p, '변경.md'));
    await expect(node(p, '변경/B.md')).toBeVisible();
    await late.evaluate(release => release());
    await late.dispose();
    await expect(nav(p).locator('[data-toggle="P-123456"]')).toContainText('100%');
    await frames(p);
    expect(await untouched!.evaluate(el => el.isConnected)).toBe(true);
  }, 'light', async vault => {
    await seed(vault);
    await mkdir(dirname(join(vault, journal)), { recursive: true });
    await writeFile(join(vault, journal), '---\nmi_type: journal\nmi_id: jr/' + day + '\n---\n기존 일지\n');
    await mkdir(join(vault, 'MI/제품/검사'), { recursive: true });
    await writeFile(join(vault, 'MI/제품/검사/검사.steps.tsv'),
      'id\tcode\tname\tkind\tmethod\ttool_group\ttool\tppid\tstage\towner\tnext_lot\tnote\nS-123456\t1\t검사\tmi\t\t\t\t\t5\t\t\t\n');
    await mkdir(join(vault, 'MI/이슈'), { recursive: true });
    await writeFile(join(vault, 'MI/이슈/T-0001.md'), '---\nmi_type: issue\nmi_id: T-0001\ntitle: 검사\nlevel: issue\nstatus: todo\n---\n');
    await Promise.all(Array.from({ length: 310 }, (_, i) => writeFile(join(vault, notes, '합성' + i + '.md'),
      '---\nmi_type: note\nmi_id: N-' + (1000 + i) + '\nmi_order: ' + (i < 155 ? -1 : 10) + '\n---\n본문\n')));
  });
});

test('C1 · 가운데 놓기, 폴더 노트 접기·열기와 기존 A·B 링크', async ({}, info: TestInfo) => {
  await desktop(info, async (p, vault) => {
    await nest(p, vault);
    const a = node(p, 'A');
    await a.locator('.tw').click();
    await expect(node(p, 'A/B.md')).toHaveCount(0);
    await a.locator('.lb').click();
    await openNote(p, 'A/A.md', 'A 본문');
    await expect(a).toHaveAttribute('aria-expanded', 'false');
    await a.press('ArrowRight');
    await expect(node(p, 'A/B.md')).toBeVisible();
    await a.press('ArrowLeft');
    await expect(node(p, 'A/B.md')).toHaveCount(0);
    await node(p, '링크.md').click();
    await follow(p, 'A', 'A/A.md', 'A 본문');
    await node(p, '링크.md').click();
    await follow(p, 'B', 'A/B.md', 'B 본문');
    await a.press('Enter');
    await openNote(p, 'A/A.md', 'A 본문');
  });
});

test('C2 · Ctrl+Z 한 번으로 원래 경로·본문·순서 복원', async ({}, info: TestInfo) => {
  await desktop(info, async (p, vault) => {
    const initial = await paths(vault);
    const original = ['C.md', 'A.md', 'B.md', ...unchangedRows];
    await expect.poll(() => rows(p)).toEqual(original);
    const tree = await order(vault);
    const files = await Promise.all(['C.md', 'A.md', 'B.md'].map(path => read(vault, path)));
    await nest(p, vault);
    await p.keyboard.press('Control+z');
    await expect.poll(() => paths(vault)).toEqual(initial);
    await expect.poll(() => order(vault)).toEqual(tree);
    await expect.poll(() => rows(p)).toEqual(original);
    expect(await Promise.all(['C.md', 'A.md', 'B.md'].map(path => read(vault, path)))).toEqual(files);
  });
});

test('C3 · 하위 맨 뒤 추가와 순환 이동 거부', async ({}, info: TestInfo) => {
  await desktop(info, async (p, vault) => {
    await nest(p, vault);
    await drag(node(p, 'C.md'), node(p, 'A'));
    const original = ['A', 'A/B.md', 'A/C.md', ...unchangedRows];
    await expect.poll(() => rows(p)).toEqual(original);
    const initial = await paths(vault);
    const tree = await order(vault);
    await drag(node(p, 'A'), node(p, 'A/B.md'));
    await expect(p.locator('.notice').filter({ hasText: '자기 하위' })).toBeVisible();
    expect(await paths(vault)).toEqual(initial);
    expect(await order(vault)).toEqual(tree);
    await expect.poll(() => rows(p)).toEqual(original);
    expect(await read(vault, 'A/C.md')).toContain('C 본문');
  });
});

test('C4 · 실제 이관 결과에서 기준/기준.md를 한 행으로 열기', async ({}, info: TestInfo) => {
  await desktop(info, async (p, vault) => {
    expect(await read(vault, '기준/기준.md')).toContain('겨울 기준');
    const folder = node(p, '기준');
    await expect(folder).toHaveCount(1);
    if (await folder.getAttribute('aria-expanded') === 'false') await folder.locator('.tw').click();
    await expect(folder).toHaveAttribute('aria-expanded', 'true');
    await expect(node(p, '기준/기준.md')).toHaveCount(0);
    await expect(node(p, '기준 (2)/기준.md')).toBeVisible();
    await folder.locator('.lb').click();
    await openNote(p, '기준/기준.md', '겨울 기준');
  }, 'light', async vault => {
    await mkdir(vault);
    await promisify(execFile)('python', ['-X', 'utf8', join(repo, 'tools/migrate/mi_planner_to_obsidian.py'),
      '--src', join(repo, 'qa/fixtures/mi_planner_src'), '--vault', vault, '--apply']);
  });
});

test('C5 · 일반 노트 위·아래 놓기와 형제 순서 저장', async ({}, info: TestInfo) => {
  await desktop(info, async (p, vault) => {
    const initial = await paths(vault);
    for (const [fraction, sequence] of [[.1, ['C.md', 'B.md', 'A.md']], [.9, ['C.md', 'A.md', 'B.md']]] as const) {
      await drag(node(p, 'B.md'), node(p, 'A.md'), fraction);
      await expect.poll(async () => (await rows(p)).slice(0, 3)).toEqual(sequence);
      expect(await paths(vault)).toEqual(initial);
      // WP-41: only the moved note gets an order between its neighbours.
      const orders = await Promise.all(sequence.map(async name => Number((await read(vault, name)).match(/^mi_order: (.+)$/m)![1])));
      expect(orders).toEqual([...orders].sort((x, y) => x - y));
      expect(new Set(orders).size).toBe(orders.length);
    }
  });
});

async function menu(p: Page, row: Locator, title: string | RegExp) {
  await row.click({ button: 'right' });
  await p.locator('.menu:visible').getByText(title, { exact: true }).click();
}

async function folderName(p: Page, value: string) {
  const input = p.locator('.nav-folder-title-content[contenteditable=true]');
  await expect(input).toBeFocused();
  await input.fill(value);
  await input.press('Enter');
  await expect(input).toHaveCount(0);
}

async function createChild(p: Page, vault: string, name: string, parent: string) {
  const modal = p.locator('.modal:visible');
  await modal.getByLabel('노트 제목').fill(name);
  await modal.getByRole('button', { name: '만들기' }).click();
  await expect(modal).toHaveCount(0);
  await expect.poll(() => paths(vault)).toContain(parent + '/' + name + '.md');
  expect(await read(vault, parent + '/' + name + '.md')).toMatch(/^mi_type: ["']?note/m);
}

async function explorerBasics(p: Page, vault: string) {
  const folder = item(p, '모음');
  const arrow = folder.locator('.collapse-icon');
  await expect(folder).toHaveClass(/\bmi-folder-note\b/);
  await expect(arrow).toHaveClass(/is-collapsed/);
  await arrow.click();
  await expect(item(p, '모음/기록.md')).toBeVisible();
  await expect(item(p, '모음/모음.md')).toHaveClass(/mi-folder-note-body/);
  await expect(item(p, '모음/모음.md')).toBeHidden();
  await expect(editor(p)).toHaveCount(0);
  await arrow.click();
  await expect(item(p, '모음/기록.md')).toBeHidden();
  await expect(editor(p)).toHaveCount(0);
  const tabs = p.locator('.mod-root .workspace-tab-header');
  const count = await tabs.count();
  await folder.locator('.nav-folder-title-content').click({ modifiers: ['Control'] });
  await openNote(p, '모음/모음.md', '모음 본문');
  await expect(tabs).toHaveCount(count + 1);
  await expect(folder).toHaveClass(/mi-folder-note-active/);
  await expect(arrow).toHaveClass(/is-collapsed/);
  await item(p, '링크.md').click();
  await openNote(p, '링크.md', '모음');
  await folder.locator('.nav-folder-title-content').click();
  await openNote(p, '모음/모음.md', '모음 본문');
  await expect(arrow).toHaveClass(/is-collapsed/);
  await item(p, '일반').locator('.nav-folder-title-content').click();
  await expect(item(p, '일반/기록.md')).toBeVisible();
  await openNote(p, '모음/모음.md', '모음 본문');
  await menu(p, item(p, '일반'), '폴더 노트 만들기');
  await expect.poll(() => paths(vault)).toContain('일반/일반.md');
  await expect(item(p, '일반')).toHaveClass(/\bmi-folder-note\b/);
  await menu(p, item(p, 'C.md'), '새 하위 노트');
  await createChild(p, vault, '새 기록', 'C');
  expect(await read(vault, 'C/C.md')).toContain('C 본문');

  // A native file rename must trigger the explorer listener even without the MI title editor.
  await p.evaluate(async () => {
    const { vault, fileManager } = window.app!;
    await fileManager.renameFile(vault.getFileByPath('MI/노트/일반/일반.md')!, 'MI/노트/일반/분류.md');
  });
  await expect.poll(() => paths(vault)).toContain('분류/분류.md');
  await expect(item(p, '분류')).toHaveClass(/\bmi-folder-note\b/);
  expect(await paths(vault)).not.toContain('일반');
  expect(await read(vault, '분류/기록.md')).toContain('일반/기록 본문');
}

async function renamePair(p: Page, vault: string) {
  await menu(p, item(p, '모음'), /^(이름 변경|Rename)$/);
  await folderName(p, '묶음');
  await expect.poll(() => paths(vault)).toContain('묶음/묶음.md');
  expect(await paths(vault)).not.toContain('묶음/모음.md');
  await expect.poll(()=>read(vault,'링크.md')).toContain('묶음');
  await item(p, '링크.md').click();
  await follow(p, '묶음', '묶음/묶음.md', '모음 본문');
  const title = p.locator('.mod-root [data-type=mi-note]:visible [data-note-title]');
  await expect(title).toHaveValue('묶음');
  await title.click();
  await title.fill('새 모음');
  await expect(title).toHaveValue('새 모음');
  await title.press('Enter');
  await expect.poll(() => paths(vault)).toContain('새 모음/새 모음.md');
  expect(await paths(vault)).not.toContain('묶음');
  expect(await read(vault, '새 모음/기록.md')).toContain('모음/기록 본문');
  await expect.poll(()=>read(vault,'링크.md')).toContain('새 모음');
  await item(p, '링크.md').click();
  await follow(p, '새 모음', '새 모음/새 모음.md', '모음 본문');
}

test('C6 · 기본 탐색기 접기·열기, 메뉴, 두 방향 이름 동기화와 링크', async ({}, info: TestInfo) => {
  await desktop(info, async (p, vault) => {
    await explorer(p);
    await explorerBasics(p, vault);
    await renamePair(p, vault);
  });
});

test('C6 · 기본 탐색기에서 새 폴더 생성 시 본문 자동 생성', async ({}, info: TestInfo) => {
  await desktop(info, async (p, vault) => {
    await explorer(p);
    await menu(p, item(p, '일반'), /^(새 폴더|New folder)$/);
    await folderName(p, '새 분류');
    await expect.poll(() => paths(vault)).toContain('일반/새 분류/새 분류.md');
    expect(await read(vault, '일반/새 분류/새 분류.md')).toMatch(/^mi_type: ["']?note/m);
    await expect(item(p, '일반/새 분류')).toHaveClass(/\bmi-folder-note\b/);
  });
});

async function holdDrag(p: Page, source: Locator, target: Locator) {
  await source.hover();
  await p.mouse.down();
  const box = await target.boundingBox();
  if (!box) throw new Error('Missing drop target');
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 9 });
  await p.mouse.move(box.x + box.width / 2 + 1, box.y + box.height / 2);
}

test('C6 · 탐색기에서 연 폴더 노트 제목을 변경하고 기존 링크로 열기', async ({}, info: TestInfo) => {
  await desktop(info, async (p, vault) => {
    await explorer(p);
    await menu(p, item(p, '모음'), '폴더 노트 열기');
    await openNote(p, '모음/모음.md', '모음 본문');
    const title = p.locator('.mod-root [data-type=mi-note]:visible [data-note-title]');
    await title.fill('관찰');
    await title.press('Enter');
    await expect.poll(() => paths(vault)).toContain('관찰/관찰.md');
    expect(await paths(vault)).not.toContain('모음');
    await item(p, '링크.md').click();
    await follow(p, '관찰', '관찰/관찰.md', '모음 본문');
  });
});

test('C6 · 기본 탐색기 노트 가운데 놓기 후 폴더는 선택되고 본문은 숨김', async ({}, info: TestInfo) => {
  await desktop(info, async (p, vault) => {
    await explorer(p);
    const target = item(p, 'A.md');
    await holdDrag(p, item(p, 'B.md'), target);
    await expect(target).toHaveClass(/mi-explorer-drop-in/);
    await p.mouse.up();
    await expect(item(p, 'A')).toHaveClass(/\bmi-folder-note\b/);
    await item(p, 'A').locator('.nav-folder-title-content').click();
    await openNote(p, 'A/A.md', 'A 본문');
    await expect(item(p, 'A')).toHaveClass(/mi-folder-note-active/);
    await item(p, 'A').locator('.collapse-icon').click();
    await expect(item(p, 'A/A.md')).toBeHidden();
    await expect(item(p, 'A/B.md')).toBeVisible();
    await expect.poll(() => read(vault, 'A/B.md')).toContain('B 본문');
  });
});

test('C7 · 탐색기 DOM 실패 시 드래그만 중단, 한 번 알리고 표시·열기·메뉴·동기화 유지', async ({}, info: TestInfo) => {
  await desktop(info, async (p, vault) => {
    await explorer(p);
    const warning = p.locator('.mi-explorer-drag-warning');
    await expect(warning).toHaveCount(0);
    const probes = await p.evaluate(() => {
      const w = window.app!.workspace;
      const root = w.getLeavesOfType('file-explorer')[0].view.containerEl;
      const original = root.querySelector;
      let failures = 0;
      Object.defineProperty(root, 'querySelector', { configurable: true, value(sel: string) {
        if (sel === '.nav-files-container') {
          failures++;
          throw new Error('QA forced drag probe failure');
        }
        return original.call(root, sel);
      } });
      try {
        w.trigger('layout-change');
        w.trigger('layout-change');
      } finally {
        Reflect.deleteProperty(root, 'querySelector');
      }
      return failures;
    });
    expect(probes).toBeGreaterThan(0);
    await expect(warning).toHaveCount(1);
    await expect(warning).toBeVisible();
    await expect(warning).toContainText('끌어 넣기');
    const before = await paths(vault);
    await holdDrag(p, item(p, 'B.md'), item(p, 'A.md'));
    await expect(item(p, 'A.md')).not.toHaveClass(/mi-explorer-drop-in/);
    await p.mouse.up();
    await p.evaluate(() => window.app!.workspace.trigger('layout-change'));
    await expect(warning).toHaveCount(1);
    expect(await paths(vault)).toEqual(before);
    await explorerBasics(p, vault);
    await renamePair(p, vault);
    await expect(warning).toHaveCount(1);
    expect(await read(vault, 'A.md')).toContain('A 본문');
    expect(await read(vault, 'B.md')).toContain('B 본문');
  });
});

test('C6·C8 · 같은 드래그를 MI와 기본 탐색기에서 실행하고 디스크 트리 비교', async ({}, info: TestInfo) => {
  const snapshot = async (vault: string) => ({
    paths: await paths(vault), tree: await order(vault),
    parent: await read(vault, 'A/A.md'), child: await read(vault, 'A/B.md'),
  });
  let reference: Awaited<ReturnType<typeof snapshot>> | undefined;
  await desktop(info, async (p, vault) => {
    await nest(p, vault);
    reference = await snapshot(vault);
  });
  await desktop(info, async (p, vault) => {
    await explorer(p);
    const a = item(p, 'A.md');
    await holdDrag(p, item(p, 'B.md'), a);
    await expect(a).toHaveClass(/mi-explorer-drop-in/);
    await p.mouse.up();
    await expect(item(p, 'A')).toHaveClass(/\bmi-folder-note\b/);
    await expect.poll(() => paths(vault)).toEqual(reference!.paths);
    await expect.poll(() => snapshot(vault)).toEqual(reference);
    await item(p, 'A').locator('.nav-folder-title-content').click();
    await openNote(p, 'A/A.md', 'A 본문');
  });
});

test('C8 · MI 우클릭·상세와 탐색기 새 하위 노트의 경로 비교', async ({}, info: TestInfo) => {
  let reference: string[] = [];
  await desktop(info, async (p, vault) => {
    await node(p, 'A.md').click({ button: 'right' });
    await p.getByRole('menuitem', { name: '새 하위 노트' }).click();
    await createChild(p, vault, '초안', 'A');
    await expect(node(p, 'A/초안.md')).toBeVisible();
    await node(p, 'A').locator('.lb').click();
    await openNote(p, 'A/A.md', 'A 본문');
    await openInspectorDock(p);
    await p.locator('.mi-native-inspector:visible [data-action=new-child]').click();
    await createChild(p, vault, '검토', 'A');
    await expect(node(p, 'A/검토.md')).toBeVisible();
    reference = await paths(vault);
  });
  await desktop(info, async (p, vault) => {
    await explorer(p);
    await menu(p, item(p, 'A.md'), '새 하위 노트');
    await createChild(p, vault, '초안', 'A');
    await menu(p, item(p, 'A'), '새 하위 노트');
    await createChild(p, vault, '검토', 'A');
    expect(await paths(vault)).toEqual(reference);
    expect(await read(vault, 'A/A.md')).toContain('A 본문');
  });
});

for (const theme of ['light', 'dark']) test('Visual QA · 노트 drop-in, 폴더 노트와 기본 탐색기 · ' + theme, async ({}, info: TestInfo) => {
  await desktop(info, async p => {
    const folder = '실험 계획';
    const child = '조건 비교.md';
    const target = node(p, folder + '.md');
    await mkdir(screens, { recursive: true });
    async function shot(name: string) {
      const image = await p.screenshot({ path: join(screens, name + '-' + theme + '.png'), scale: 'css', animations: 'disabled' });
      expect([image.readUInt32BE(16), image.readUInt32BE(20)]).toEqual([1440, 900]);
    }
    await node(p, '참고 자료.md').click();
    await expect(editor(p)).toContainText('관찰 기록');
    await holdDrag(p, node(p, child), target);
    await expect(target).toHaveClass(/drop-in/);
    await expect(target).not.toHaveCSS('box-shadow', 'none');
    await shot('drop-in');
    await p.mouse.up();
    await expect(node(p, folder + '/' + child)).toBeVisible();
    await node(p, folder).locator('.lb').click();
    await openNote(p, folder + '/' + folder + '.md', '반복 측정');
    await expect(node(p, folder)).toHaveAttribute('aria-expanded', 'true');
    await expect(node(p, folder).locator('.tw svg')).toBeVisible();
    await p.mouse.move(900, 800);
    await openInspectorDock(p);
    await expect(p.locator('.mi-native-inspector:visible')).toContainText('조건 비교');
    await shot('folder-row');
    await explorer(p);
    const row = item(p, folder);
    await expect(row).toHaveClass(/mi-folder-note-active/);
    if (await row.locator('.collapse-icon').evaluate(el => el.classList.contains('is-collapsed'))) await row.locator('.collapse-icon').click();
    await expect(item(p, folder + '/' + child)).toBeVisible();
    await expect(item(p, folder + '/' + folder + '.md')).toBeHidden();
    await p.mouse.move(900, 800);
    await shot('explorer');
  }, theme, async vault => {
    await cp(join(repo, 'sample-vault'), vault, { recursive: true });
    const entries = [
      ['실험 계획', '## 반복 측정\n동일한 시편에서 조명 방향을 바꿔 반사 차이를 확인한다.\n## 기록 항목\n- 조명 각도와 노출 시간\n- 위치별 검출 건수\n- 반복 측정 간 편차'],
      ['조건 비교', '조명 각도별 비교 결과를 기록한다.'],
      ['참고 자료', '## 관찰 기록\n동일한 위치에서 세 차례 관찰한 결과를 정리한다.\n- [[실험 계획]]\n- [[조건 비교]]'],
    ];
    for (const [i, [name, body]] of entries.entries()) {
      await writeFile(join(vault, notes, name + '.md'), ['---', 'mi_type: note', 'mi_id: N-000' + (5 + i), 'mi_order: ' + (2 + i), '---', body, ''].join('\n'));
    }
    await writeFile(join(vault, 'MI/.mi/ids.json'), JSON.stringify({ T: 522, N: 7 }));
    await writeFile(join(vault, 'MI/.mi/state.json'), JSON.stringify({ navigationOpen: [] }));
  });
});

test('O-28 · 탐색기 드롭 직후 한 번에 취소하고 다시 실행', async ({},info) => {
  await desktop(info,async (p,vault)=>{
    const initial = await paths(vault);
    const before = await order(vault);
    await explorer(p);
    await drag(item(p,'B.md'),item(p,'A.md'));
    await expect.poll(async()=> (await order(vault))[notes+'A']).toBe(1);
    await expect(item(p,'A')).toHaveClass(/mi-folder-note/);
    await p.keyboard.press('Control+z');
    await expect.poll(()=>paths(vault)).toEqual(initial);
    expect(await order(vault)).toEqual(before);
    await p.keyboard.press('Control+Shift+z');
    await expect.poll(()=>paths(vault)).toContain('A/B.md');
    await expect.poll(async()=> (await order(vault))[notes+'A']).toBe(1);
    expect(await read(vault,'A/A.md')).toContain('A 본문');
  });
});

test('O-28 · 기본 범위, 볼트 전체 선택과 자동 생성·드롭 끄기', async ({},info)=>{
  await desktop(info,async (p,vault)=>{
    await explorer(p);
    const other = p.locator('[data-type=file-explorer] .nav-folder-title[data-path="다른 자료"]');
    await expect(other).toBeVisible();
    await expect(other).not.toHaveClass(/mi-folder-note/);
    await p.evaluate(async()=>{
      const plugin = (window.app as any).plugins.plugins['mi-planner'];
      await plugin.update({explorerVaultWide:true, explorerAutoCreate:false, explorerDrag:false});
      await window.app!.vault.createFolder('MI/노트/자동 꺼짐');
      await window.app!.vault.createFolder('자동 꺼짐');
    });
    await expect(other).toHaveClass(/mi-folder-note/);
    await expect(item(p,'자동 꺼짐')).toBeVisible();
    await p.waitForTimeout(850);
    expect(await paths(vault)).not.toContain('자동 꺼짐/자동 꺼짐.md');
    expect(await readdir(join(vault,'자동 꺼짐'))).toEqual([]);
    const state = JSON.parse(await readFile(join(vault,'.obsidian/plugins/mi-planner/data.json'),'utf8'));
    expect(state).toMatchObject({explorerVaultWide:true,explorerDrag:false,explorerAutoCreate:false});
    await drag(item(p,'B.md'),item(p,'A.md'));
    await expect(item(p,'B.md')).toBeVisible();
    expect(await paths(vault)).not.toContain('A/A.md');
    await menu(p, other,'새 하위 노트');
    const modal = p.locator('.modal:visible');
    await modal.getByLabel('노트 제목').fill('바깥 본문');
    await modal.getByRole('button',{name:'만들기'}).click();
    await expect.poll(()=>readdir(join(vault,'다른 자료'))).toContain('바깥 본문.md');
    expect(await readFile(join(vault,'다른 자료/다른 자료.md'),'utf8')).toBe('일반 문서');
    await p.evaluate(async()=> (window.app as any).plugins.plugins['mi-planner'].update({explorerVaultWide:false}));
    await expect(other).not.toHaveClass(/mi-folder-note/);
  },'light',async vault=>{
    await seed(vault);
    await mkdir(join(vault,'다른 자료'));
    await writeFile(join(vault,'다른 자료/다른 자료.md'),'일반 문서');
  });
});

test('O-27 · 방금 편집한 본문 보존, 기존 폴더 병합과 충돌 번호',async ({},info)=>{
  await desktop(info,async (p,vault)=>{
    await node(p,'A.md').click();
    await openNote(p,'A.md','A 본문');
    const original = await read(vault,'A/B.md');
    await editor(p).locator('.le-l').filter({hasText:'A 본문'}).first().click();
    await p.keyboard.press('End');
    await p.keyboard.insertText(' 즉시 보존');
    await drag(node(p,'B.md'),node(p,'A.md'));
    await expect(node(p,'A/B (2).md')).toBeVisible();
    await expect(node(p,'A/A.md')).toHaveCount(0);
    await expect(p.locator('.notice').filter({hasText:'B (2).md'})).toBeVisible();
    await expect.poll(()=>read(vault,'A/A.md')).toContain('즉시 보존');
    expect(await read(vault,'A/B.md')).toEqual(original);
    expect(await read(vault,'A/B (2).md')).toContain('B 본문');
    await p.keyboard.press('Control+z');
    await expect(node(p,'A.md')).toBeVisible();
    await expect.poll(()=>read(vault,'A.md')).toContain('즉시 보존');
    expect(await read(vault,'A/B.md')).toEqual(original);
    expect(await paths(vault)).not.toContain('A/B (2).md');
  },'dark',async vault=>{
    await seed(vault);
    await mkdir(join(vault,notes,'A'));
    await writeFile(join(vault,notes,'A/B.md'),'---\nmi_type: note\nmi_id: N-0099\nmi_order: 0\n---\n기존 본문\n');
  });
});

test('O-27 · 키보드 순회와 선택한 경로 복사',async ({},info)=>{
  await desktop(info,async p=>{
    await node(p,'C.md').focus();
    await p.keyboard.press('ArrowDown');
    await expect(node(p,'A.md')).toBeFocused();
    await p.keyboard.press('ArrowUp');
    await expect(node(p,'C.md')).toBeFocused();
    await p.keyboard.press('End');
    await expect(node(p,'일반/기록.md')).toBeFocused();
    await p.keyboard.press('ArrowLeft');
    await expect(node(p,'일반')).toBeFocused();
    await p.keyboard.press('Home');
    await expect(node(p,'C.md')).toBeFocused();
    await p.keyboard.press('Space');
    await openNote(p,'C.md','C 본문');
    await p.evaluate(()=>{
      Object.defineProperty(navigator.clipboard,'writeText',{configurable:true,value:async (text:string)=>{
        document.body.dataset.copiedPath=text;
      }});
    });
    await node(p,'C.md').click({button:'right'});
    await p.getByRole('menuitem',{name:'경로 복사',exact:true}).click();
    await expect(p.locator('body')).toHaveAttribute('data-copied-path',notes+'C.md');
  });
});

const viewState = async (vault: string) => JSON.parse(await readFile(join(vault, 'MI/.mi/state.json'), 'utf8'));
async function restartPlanner(p: Page) {
  await p.evaluate(async () => {
    const plugins = window.app!.plugins;
    await plugins.disablePlugin('mi-planner');
    await plugins.enablePlugin('mi-planner');
  });
  await expect(nav(p).locator('[data-node]').first()).toBeVisible();
}

test('WP25-4 전체 접기 복원', async ({}, info) => {
  const paths = [notes + '모음', notes + '일반', notes + '일반/안쪽'];
  await desktop(info, async (p, vault) => {
    const toggle = (name: string) => nav(p).getByRole('button', { name, exact: true });
    await node(p, '모음/기록.md').click();
    await openNote(p, '모음/기록.md', '모음/기록 본문');
    await toggle('전체 접기').hover();
    await expect(toggle('전체 접기')).toHaveCSS('opacity', '1');
    await p.mouse.move(0, 0);
    await toggle('전체 접기').focus();
    await expect(toggle('전체 접기')).toBeFocused();
    await expect(toggle('전체 접기')).toHaveCSS('opacity', '1');
    await toggle('전체 접기').press('Enter');
    await expect(toggle('전체 펼치기')).toBeFocused();
    await expect(toggle('전체 펼치기')).not.toHaveAttribute('aria-busy','true');
    await expect(node(p, '모음/기록.md')).toHaveCount(0);
    await expect(node(p, '모음')).toHaveAttribute('tabindex', '0');
    await expect(editor(p)).toContainText('모음/기록 본문');
    expect((await viewState(vault)).navigationOpen.sort()).toEqual(['P1', 'journals']);
    await restartPlanner(p);
    // The restored tab opens its own path without storing it.
    await expect(node(p, '모음/기록.md')).toHaveAttribute('aria-current', 'page');
    await expect(node(p, '일반')).toHaveAttribute('aria-expanded', 'false');
    await toggle('전체 접기').click();
    await expect(toggle('전체 펼치기')).not.toHaveAttribute('aria-busy','true');
    await toggle('전체 펼치기').click();
    await expect(toggle('전체 접기')).not.toHaveAttribute('aria-busy','true');
    expect((await viewState(vault)).navigationOpen.sort()).toEqual(['P1', 'journals', ...paths].sort());
    expect((await viewState(vault)).structureBoards).toEqual({ scope: 'personal' });
    await restartPlanner(p);
    await expect(node(p, '일반/안쪽')).toHaveAttribute('aria-expanded', 'true');
    const body = nav(p).locator('#lbody');
    const badge = node(p,iconPath).locator(customIcon);
    await expect(badge).toBeVisible();
    await body.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await expect(badge).toHaveCount(0);
    await body.evaluate(el => { el.scrollTop = 0; });
    await expect(badge).toBeVisible();
    await p.evaluate(() => {
      const data = (window.app!.plugins.plugins['mi-planner'] as any).host.context.data;
      const remember = data.remember;
      data.remember = (key: string, ...rest: unknown[]) => {
        if (key !== 'navigationOpen') return remember(key, ...rest);
        data.remember = remember;
        return Promise.reject(new Error('synthetic state error'));
      };
      window.app!.commands.executeCommandById('mi-planner:toggle-note-branches');
      document.querySelector<HTMLButtonElement>('[data-toggle=journals]')!.click();
    });
    await expect(p.locator('.notice').filter({hasText:'다시 시도'})).toBeVisible();
    await expect(async () => {
      expect((await viewState(vault)).navigationOpen.sort()).toEqual(['P1', ...paths].sort());
    }).toPass({timeout:3000});
    await expect(node(p, '일반/안쪽')).toHaveAttribute('aria-expanded', 'true');
  }, 'light', async vault => {
    await seed(vault);
    await mkdir(join(vault, notes, '일반/안쪽'));
    for (let i = 0; i < 305; i++) await writeFile(join(vault, notes, '일반/안쪽', i + '.md'),
      '---\nmi_type: note\nmi_id: N-' + (1000+i) + '\nmi_order: ' + i + '\n---\n본문');
    await writeFile(join(vault,'MI/.mi/state.json'), JSON.stringify({
      'noteIcon:N-0006': {shape:'microscope',color:'teal'},
      navigationOpen: ['P1', 'journals', paths[0], paths[2]], structureBoards: {scope:'personal'}
    }));
  });
});

const iconTitle = (p: Page) => p.locator('.mi-note:visible').getByRole('button', { name: '노트 아이콘 변경' });
const iconPicker = (p: Page) => p.getByRole('dialog', { name: '노트 아이콘 변경' });
const iconKey = 'noteIcon:N-0006';
const iconPath = '모음/기록.md';
const customIcon = '[data-note-icon="N-0006"][data-shape="microscope"][data-color="teal"] svg';
async function pickMicroscope(p: Page) {
  const dialog = iconPicker(p);
  const search = dialog.getByRole('searchbox');
  await expect(search).toBeFocused();
  const shapes = dialog.locator('button[data-shape]');
  expect(new Set(await shapes.evaluateAll(els => els.filter(e => e.querySelector('svg')).map(e => e.getAttribute('data-shape')))).size).toBeGreaterThanOrEqual(40);
  await expect(dialog.locator('button[data-color]')).toHaveCount(12);
  await search.fill('없는 모양');
  await expect(dialog.getByRole('status')).toContainText('없');
  await search.fill('실 험');
  await expect(shapes).toHaveCount(8);
  await search.fill('MICRO scope');
  await expect(shapes).toHaveCount(1);
  await search.press('ArrowDown');
  await p.keyboard.press('Enter');
  await search.fill('');
  await dialog.getByRole('button', {name:'청록',exact:true}).click();
  await expect(dialog.locator('[data-preview] [data-shape="microscope"][data-color="teal"] svg')).toBeVisible();
}

test('WP25-5 아이콘 선택과 동기화', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    const files = [...(await paths(vault)).filter(f=>f.endsWith('.md')).map(f=>notes+f), 'MI/첨부/sample.bin'];
    const hashes = () => Promise.all(files.map(async f => createHash('sha256').update(await readFile(join(vault,f))).digest('hex')));
    const before = await hashes();
    await node(p, iconPath).click();
    await openNote(p, iconPath, '모음/기록 본문');
    const title = iconTitle(p), dialog = iconPicker(p);
    await expect(title).toBeVisible();
    await title.click();
    await pickMicroscope(p);
    await p.keyboard.press('Escape');
    await expect(title).toBeFocused();
    await expect(node(p, iconPath).locator(customIcon)).toHaveCount(0);
    await node(p, iconPath).click({button:'right'});
    await p.getByRole('menuitem',{name:'노트 아이콘 변경'}).click();
    await pickMicroscope(p);
    const initial = await editor(p).elementHandle();
    await dialog.getByRole('button',{name:'적용'}).click();
    await expect(dialog).toHaveCount(0);
    expect(await initial!.evaluate(e => e.isConnected)).toBe(true);
    expect((await viewState(vault))[iconKey]).toEqual({shape:'microscope',color:'teal'});
    await openInspectorDock(p);
    for (const root of [node(p, iconPath), title, p.locator('#insp'), p.locator('.workspace-tab-header')]) {
      await expect(root.locator(customIcon)).toHaveCount(1);
    }
    await expect(node(p, '일반/기록.md').locator('[data-shape]')).toHaveCount(0);
    await nav(p).locator('[data-action=palette]').click();
    await p.getByRole('searchbox',{name:'찾기'}).fill('기록');
    await expect(p.locator('#mi-palette-list').locator(customIcon)).toHaveCount(1);
    await p.keyboard.press('Escape');
    await explorer(p);
    const folder = item(p, '모음');
    if (await folder.locator('..').evaluate(el=>el.classList.contains('is-collapsed'))) await folder.locator('.collapse-icon').click();
    await expect(item(p, iconPath).locator(customIcon)).toBeVisible();
    expect(await hashes()).toEqual(before);
    await restartPlanner(p);
    await expect(node(p, iconPath).locator(customIcon)).toBeVisible();
    await node(p, iconPath).click();
    await expect(title).toBeVisible();
    await p.evaluate(()=>window.app!.commands.executeCommandById('mi-planner:choose-note-icon'));
    await dialog.getByRole('button',{name:'기본값'}).click();
    await expect(title.locator(customIcon)).toHaveCount(1);
    await dialog.getByRole('button',{name:'적용'}).click();
    await expect(dialog).toHaveCount(0);
    await expect(p.locator(customIcon)).toHaveCount(0);
    expect(Object.hasOwn(await viewState(vault),iconKey)).toBe(false);
    expect(await hashes()).toEqual(before);
  }, 'light', async vault => {
    await seed(vault);
    await mkdir(join(vault,'MI/첨부'));
    await writeFile(join(vault,'MI/첨부/sample.bin'),Buffer.from([1,2,3]));
  });
});

for (const look of ['MI Aurora', 'MI Graphite']) for (const theme of ['dark','light'])
test('WP25-visual WP25-5 · ' + look + ' · ' + theme, async ({},info) => {
  await desktop(info, async p => {
    await node(p, iconPath).click();
    await iconTitle(p).click();
    await pickMicroscope(p);
    await p.mouse.move(10,10);
    const contrast = await iconPicker(p).evaluate(root => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const ctx = canvas.getContext('2d')!;
      const style = getComputedStyle(root);
      const token = (name:string) => style.getPropertyValue('--mi-' + name);
      function luminance(...colors:string[]) {
        ctx.clearRect(0,0,1,1);
        for (const color of colors) { ctx.fillStyle = color; ctx.fillRect(0,0,1,1); }
        const [r,g,b] = [...ctx.getImageData(0,0,1,1).data].map(v => v/255).map(v =>
          v <= 0.04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
        return .2126*r+.7152*g+.0722*b;
      }
      const ratio = (a:number,b:number) => (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
      const surface = style.backgroundColor;
      const backgrounds = [luminance(surface), ...['hover','sel','bg-input','bg-side'].map(t => luminance(surface,token(t)))];
      const colors = [...root.querySelectorAll('button[data-color]')].map(el => getComputedStyle(el).backgroundColor);
      const ink = getComputedStyle(root.querySelector('.mi-icon-group b')!).color;
      return {colors:new Set(colors).size, shapes:root.querySelectorAll('button[data-shape] > span:first-child svg').length,
        icon:Math.min(...colors.flatMap(c => backgrounds.map(bg => ratio(luminance(c),bg)))),
        label:ratio(luminance(ink),luminance(surface))};
    });
    console.log('WP25-5 contrast',theme,contrast);
    expect(contrast.colors).toBe(12);
    expect(contrast.shapes).toBeGreaterThanOrEqual(40);
    expect(contrast.icon).toBeGreaterThanOrEqual(3);
    expect(contrast.label).toBeGreaterThanOrEqual(4.5);
    const shot = async (name:string) => {
      const png=await p.screenshot({path:join(repo,'qa/screens/WP-25',name + (look === 'MI Graphite' ? '-graphite-' : '-') + theme + '.png'),scale:'css',animations:'disabled'});
      expect([png.readUInt32BE(16),png.readUInt32BE(20)]).toEqual([1440,900]);
    };
    await shot('icons');
    await iconPicker(p).locator('[data-apply]').click();
    await expect(iconTitle(p).locator(customIcon)).toBeVisible();
    await nav(p).getByRole('button',{name:'전체 접기',exact:true}).click();
    await expect(nav(p).getByRole('button',{name:'전체 펼치기',exact:true})).toBeVisible();
    await shot('collapsed');
    await nav(p).getByRole('button',{name:'전체 펼치기',exact:true}).click();
    await expect(node(p,iconPath).locator(customIcon)).toBeVisible();
    await expect(node(p,iconPath)).toHaveClass(/\bon\b/);
    const tint=await iconTitle(p).locator(customIcon).evaluate(e=>getComputedStyle(e).color);
    await p.evaluate(()=>window.app!.commands.executeCommandById('mi-planner:theme'));
    await expect.poll(()=>iconTitle(p).locator(customIcon).evaluate(e=>getComputedStyle(e).color)).not.toBe(tint);
  },theme,async vault=>{
    await seed(vault);
    await writeFile(join(vault,'MI/.mi/state.json'), JSON.stringify({
      'noteIcon:N-0001':{shape:'calendar',color:'orange'}, 'noteIcon:N-0002':{shape:'book-open',color:'violet'},
      'noteIcon:N-0003':{shape:'chart-line',color:'sky'}, 'noteIcon:N-0004':{shape:'link',color:'blue'},
      'noteIcon:N-0005':{shape:'layers',color:'green'}, 'noteIcon:N-0007':{shape:'bookmark',color:'pink'},
    }));
    await writeFile(join(vault,notes,iconPath),'---\nmi_type: note\nmi_id: N-0006\nmi_order: 5\n---\n## 반복 측정\n동일한 시편에서 조명 각도를 바꿔 관찰했다.\n## 관찰 항목\n- 조명 각도와 노출 시간\n- 위치별 측정값의 편차\n- 반복 측정 횟수');
  },look);
});

test('WP25-4 접을 폴더가 없으면 비활성화하고 빈 배열을 유지한다', async ({},info) => {
  await desktop(info, async (p,vault) => {
    await expect(nav(p).getByRole('button',{name:'전체 펼치기'})).toBeDisabled();
    expect((await viewState(vault)).navigationOpen).toEqual([]);
  },'dark',async vault=>{
    await mkdir(join(vault,notes),{recursive:true});
    await mkdir(join(vault,'MI/.mi'),{recursive:true});
    await writeFile(join(vault,notes,'단독.md'),'---\nmi_type: note\nmi_id: N-0001\n---\n내용');
    await writeFile(join(vault,'MI/.mi/state.json'),'{"navigationOpen":[]}');
  });
});

test('WP25-5 충돌 안내와 두 탭, 폴더 노트 전환, 이름 변경, 기본 탐색기 해제', async ({},info) => {
  await desktop(info, async (p,vault) => {
    await node(p,'A.md').click();
    await openNote(p,'A.md','A 본문');
    await p.evaluate(async ()=>{
      const ws=window.app!.workspace;
      const state=ws.getLeavesOfType('mi-note')[0].getViewState();
      const copy=ws.getLeaf('tab');
      await copy.setViewState({...state,active:true});
      await ws.revealLeaf(copy);
    });
    const dialog=iconPicker(p);
    await iconTitle(p).click();
    const file=join(vault,'MI/.mi/state.json');
    const key='noteIcon:N-0002';
    await writeFile(file,JSON.stringify({...await viewState(vault),[key]:{shape:'star',color:'red'}}));
    await dialog.locator('[data-shape=heart]').click();
    await dialog.locator('[data-apply]').click();
    await expect(dialog.getByRole('alert')).toContainText('다른 창');
    expect((await viewState(vault))[key]).toEqual({shape:'star',color:'red'});
    await dialog.locator('[data-cancel]').click();
    await expect(node(p,'A.md').locator('[data-shape=star] svg')).toBeVisible();
    await iconTitle(p).click();
    await expect(dialog.locator('button[data-shape=star]')).toHaveAttribute('aria-pressed','true');
    await dialog.locator('button[data-shape=heart]').click();
    await dialog.locator('[data-apply]').click();
    const marker='[data-note-icon="N-0002"][data-shape=heart][data-color=red] svg';
    await expect(p.locator('.workspace-tab-header').locator(marker)).toHaveCount(2);
    await expect(p.locator('[data-choose-icon]').locator(marker)).toHaveCount(2);
    await nest(p,vault);
    await expect(node(p,'A').locator(marker)).toBeVisible();
    await node(p,'A').click({button:'right'});
    await p.getByRole('menuitem',{name:'이름 변경'}).click();
    await p.getByLabel('페이지 이름').fill('새 이름');
    await p.keyboard.press('Enter');
    await expect(node(p,'새 이름').locator(marker)).toBeVisible();
    await explorer(p);
    await expect(item(p,'새 이름').locator(marker)).toBeVisible();
    await p.evaluate(async () => {
      const app=window.app!;
      const file=app.vault.getFileByPath('MI/노트/새 이름/새 이름.md')!;
      await app.fileManager.processFrontMatter(file, fields => { fields.mi_id = 'N-0100'; });
    });
    await expect(item(p,'새 이름').locator(marker)).toHaveCount(0);
    await p.evaluate(()=>window.app!.plugins.disablePlugin('mi-planner'));
    await expect(p.locator('.mi-explorer-icon')).toHaveCount(0);
  });
});

test('WP25-5 HTML·표 색만 바꿀 때 기본 모양과 종류 배지 유지', async ({},info) => {
  await desktop(info,async p=>{
    for(const [path,shape,tag] of [['표.md','table','표'],['웹.md','code','HTML']]) {
      const row=node(p,path);
      await row.click({button:'right'});
      await p.getByRole('menuitem',{name:'노트 아이콘 변경'}).click();
      const picker=iconPicker(p);
      await picker.locator('button[data-color=violet]').click();
      await expect(picker.locator('[data-preview] [data-shape="'+shape+'"] svg')).toBeVisible();
      await picker.locator('[data-apply]').click();
      await expect(row.locator('[data-shape="'+shape+'"][data-color=violet] svg')).toBeVisible();
      await expect(row.locator('.rt')).toHaveText(tag);
    }
  },'light',async vault=>{
    await seed(vault);
    await writeFile(join(vault,notes,'표.md'),'---\nmi_type: note\nmi_id: N-0008\ntags: [mi-table]\n---\n');
    await writeFile(join(vault,notes,'웹.md'),'---\nmi_type: note\nmi_id: N-0009\nmi_page: html\n---\n');
  });
});
