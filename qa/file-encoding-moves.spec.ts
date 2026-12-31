// 0.8.22(main 565bcdd0) 재확인에서 새로 찾은 빈틈. 고친 뒤의 기대를 적었으므로 0.8.22에서는 모두 실패한다. 자료는 모두 가상이다.
// 쓰는 법: qa/에 복사한 뒤 plugin/에서 npx playwright test bug-hunt-files-0.8.22.spec.ts

import { cp, mkdir, readdir, readFile, rename as renameDisk, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, sep } from 'node:path';

import type { Locator, Page, TestInfo } from '../plugin/node_modules/@playwright/test/index.js';
import { repo } from '../tools/vault-fixtures.mjs';
import { onRendererError, closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

const notes = 'MI/노트/';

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

async function drag(source: Locator, target: Locator, fraction = .5) {
  const height = await target.evaluate(el => el.getBoundingClientRect().height);
  await source.dragTo(target, { targetPosition: { x: 70, y: height * fraction } });
}
const head = (id: string, order: number, extra = '') => ['---','mi_type: note','mi_id: '+id,'mi_order: '+order,...(extra?[extra]:[]),'---',''].join('\n');
async function put(vault: string, path: string, text: string | Buffer) {
  const file = join(vault, path);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, text);
}
async function open(p: Page, path: string) {
  await p.evaluate(async path => {
    const ctx = (window.app as any).plugins.plugins['mi-planner'].host.context;
    await ctx.open('note', ctx.data.noteIdAt(path));
  }, notes + path);
  await expect.poll(() => p.evaluate(() => window.app!.workspace.getActiveFile()?.path)).toBe(notes + path);
  await expect(editor(p)).toBeVisible();
}
async function typeEnd(p: Page, text: string) {
  await editor(p).locator('.le-t').last().click();
  await p.keyboard.press('Control+End');
  await p.keyboard.type(text);
}
async function rename(p: Page, path: string, title: string) {
  await node(p, path).focus();
  await p.keyboard.press('F2');
  const input = p.locator('.mi-page-rename');
  await input.fill(title);
  await input.press('Enter');
}
async function everything(vault: string, root = 'MI/노트') {
  const out: Record<string,string> = {};
  for (const e of await readdir(join(vault, root), { recursive: true, withFileTypes: true }))
    if (e.isFile()) { const f = join((e as any).parentPath ?? (e as any).path, e.name); out[f.slice(join(vault, root).length + 1)] = await readFile(f, 'utf8'); }
  return out;
}
async function grepVault(vault: string, word: string) {
  const hits: string[] = [];
  for (const e of await readdir(vault, { recursive: true, withFileTypes: true }))
    if (e.isFile()) { const f = join((e as any).parentPath ?? (e as any).path, e.name); if (f.includes('/plugins/')) continue; if ((await readFile(f)).includes(word)) hits.push(f.slice(vault.length + 1)); }
  return hits;
}
const notices = (p: Page) => p.locator('.notice').allTextContents();
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const undoAll = (p: Page) => p.evaluate(async () => {
  const c = (window.app as any).plugins.plugins['mi-planner'].host.context;
  try { await c.data.undo({ open: { includes: () => true } }); return ''; } catch (e) { return String(e); }
});
const slowRename = (p: Page, ms: number) => p.evaluate(ms => {
  const fm = window.app!.fileManager as any, original = fm.renameFile.bind(fm);
  fm.renameFile = async (file: any, to: string) => { await new Promise(r => setTimeout(r, ms)); return original(file, to); };
}, ms);
const nativeRename = (p: Page, from: string, to: string) => p.evaluate(async ([from, to]) => {
  const app = window.app!;
  await app.fileManager.renameFile(app.vault.getAbstractFileByPath(from)!, to);
}, [notes + from, notes + to]);
// The text must be on screen, in a note file, or offered for recovery in this session.
async function kept(p: Page, vault: string, word: string) {
  const files = Object.values(await everything(vault)).join('\n');
  const screen = await p.locator('.mod-root .workspace-leaf-content:visible').allTextContents();
  const offers = await p.locator('.notice textarea').evaluateAll(els => els.map(el => (el as HTMLTextAreaElement).value));
  return [files, ...screen, ...offers].some(text => text.includes(word));
}
const odd = '# 내가 쓴 설명\n문서번호: 00123\n버전: 1.10\n부품: 1E5';
const tied = async (vault: string) => {
  await seed(vault);
  for (const [name, id] of [['A', 2], ['B', 3], ['C', 1], ['D', 8]] as const)
    await put(vault, notes + name + '.md', head('N-000' + id, 0, odd) + name + ' 본문\n');
};

const ko = Buffer.from([0xb0, 0xa1, 0xb3, 0xaa, 0xb4, 0xd9]); // CP949 "가나다"
const cp949 = (before: string, after = '') => Buffer.concat([Buffer.from(before), ko, Buffer.from('\n' + after)]);
const survives = async (v: string, path: string) => (await readFile(join(v, path))).includes(ko);

test('22-01 기본 탐색기에서 폴더 이름을 바꿔도 그 폴더 노트를 링크한 CP949 파일의 원문이 남는다', async ({}, info) => {
  await desktop(info, async (p, v) => {
    await nativeRename(p, '모음', '새모음'); await wait(4000);
    expect((await survives(v, '자료/밖.md')) || (await grepVault(v, ko as any)).length > 0).toBe(true);
  }, 'light', async v => { await seed(v); await put(v, '자료/밖.md', cp949('', '[[모음]]\n')); });
});
test('22-02 상대 경로 링크가 있는 CP949 폴더 노트를 끌어 옮겨도 원문이 남는다', async ({}, info) => {
  await desktop(info, async (p, v) => {
    await drag(node(p, '옛'), node(p, '모음'), .5); await wait(3000);
    expect((await grepVault(v, ko as any)).length).toBeGreaterThan(0);
  }, 'light', async v => {
    await seed(v);
    await put(v, notes + '옛/옛.md', cp949(head('N-0050', 9), '[비](../B.md)\n'));
    await put(v, notes + '옛/자식.md', head('N-0051', 1) + '자식\n');
  });
});
test('22-03 순서를 바꾸지 못하면 문제가 있는 노트의 이름을 알려 준다', async ({}, info) => {
  await desktop(info, async (p, v) => {
    await drag(node(p, 'D.md'), node(p, 'B.md'), .1); await wait(2000);
    const said = (await notices(p)).join(' ');
    expect(said.includes('순서를 바꿨어요') || /(^|[^A-Z])C(\.md|[^A-Za-z])/.test(said)).toBe(true);
  }, 'light', async v => {
    await seed(v);
    for (const [name, id] of [['A', 2], ['B', 3], ['D', 8]] as const) await put(v, notes + name + '.md', head('N-000' + id, 0) + name + '\n');
    await put(v, notes + 'C.md', '---\n  mi_type: note\n  mi_id: N-0001\n  mi_order: 0\n---\nC\n');
  });
});
