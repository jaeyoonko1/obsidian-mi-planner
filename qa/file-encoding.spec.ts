// 0.8.21(main d2ec4999) 재확인에서 새로 찾은 빈틈. 0.8.21에서는 "통과" 표시 외에 모두 실패한다. 자료는 모두 가상이다.
// 쓰는 법: qa/에 복사한 뒤 plugin/에서 npx playwright test bug-hunt-files-0.8.21.spec.ts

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
    if (e.isFile()) { const f = join((e as any).parentPath ?? (e as any).path, e.name); if (/[\\/]plugins[\\/]/.test(f)) continue; if ((await readFile(f)).includes(word)) hits.push(f.slice(vault.length + 1).replaceAll('\\', '/')); }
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

test('21-01 여러 줄 대괄호 태그가 있어도 순서 변경이 다른 속성값을 바꾸지 않는다', async ({}, info) => {
  const extra = '문서번호: 00123\n버전: 1.10 # 확정\ntags: [\n  회의,\n  설계\n]';
  await desktop(info, async (p, v) => {
    await drag(node(p, 'D.md'), node(p, 'B.md'), .1); await wait(2000);
    expect(await read(v, 'D.md')).toContain(extra);
    expect(await read(v, 'C.md')).toContain(extra);
  }, 'light', async v => {
    await seed(v);
    for (const [name, id] of [['A', 2], ['B', 3], ['C', 1], ['D', 8]] as const) await put(v, notes + name + '.md', head('N-000' + id, 0, extra) + name + ' 본문\n');
  });
});
for (const [name, extra] of [['앵커', '가: &x 001\n나: *x'], ['#이 든 키', '가#나: 001'], ['태그가 붙은 키', '!!str 숫자: 001'], ['대괄호 키', '[[링크]]: 001']] as const)
  test('21-02 드문 속성(' + name + ')이 있어도 바꾸지 않은 줄은 그대로다', async ({}, info) => {
    await desktop(info, async (p, v) => {
      const error = await p.evaluate(async path => {
        const { data } = (window.app as any).plugins.plugins['mi-planner'].host.context;
        try { await data.commit('순서', [{ path, expected: await data.read(path), fields: { mi_order: 7 } }]); } catch (e) { return String(e); }
      }, notes + 'D.md');
      // Refusing with a message is fine too. Rewriting the values is not.
      const text = await read(v, 'D.md');
      console.log(name, error, JSON.stringify(text));
      expect(text).toContain('코드: 00123\n' + extra + '\n---');
    }, 'light', async v => { await seed(v); await put(v, notes + 'D.md', head('N-0008', 1, '코드: 00123\n' + extra) + '본문\n'); });
  });
test('21-03 노트 이름을 바꿔도 그 노트를 링크한 CP949 파일의 원문이 어딘가에 남는다', async ({}, info) => {
  await desktop(info, async (p, v) => {
    await rename(p, 'A.md', 'A새'); await wait(2500);
    expect((await survives(v, '자료/밖.md')) || (await grepVault(v, ko as any)).length > 0).toBe(true);
  }, 'light', async v => { await seed(v); await put(v, '자료/밖.md', cp949('', '[[A]]\n')); });
});
test('21-04 CP949 노트를 휴지통에 넣고 되돌리면 원문이 돌아오거나 되돌리지 않는다', async ({}, info) => {
  await desktop(info, async (p, v) => {
    await node(p, '옛.md').focus(); await p.keyboard.press('Delete');
    await p.locator('dialog[open]').getByRole('button', { name: '휴지통으로 옮기기' }).click(); await wait(1500);
    await undoAll(p); await wait(1000);
    const back = await readFile(join(v, notes, '옛.md')).catch(() => null);
    expect(back === null || back.includes(ko)).toBe(true);
  }, 'light', async v => { await seed(v); await put(v, notes + '옛.md', cp949(head('N-0050', 9))); });
});
test('21-05 꺼진 뒤 바깥에서 줄인 글을 복구가 덮어쓰면 줄인 글을 보관에 남긴다', async ({}, info) => {
  const before = head('N-0002', 1) + '첫 줄\n둘째 줄\n', after = before + '더 쓴 줄\n', now = head('N-0002', 1) + '첫 줄\n';
  await desktop(info, async (p, v) => {
    await wait(1500);
    const archived = (await grepVault(v, '첫 줄')).filter(path => path.startsWith('MI/.mi/archive/'));
    expect(await read(v, 'A.md') === now || archived.length > 0).toBe(true);
  }, 'light', async v => {
    await seed(v); await put(v, notes + 'A.md', now);
    await put(v, 'MI/.mi/recovery.json', JSON.stringify({ '00000000-0000-4000-8000-000000000001': { label: '노트 편집', saving: true, finish: true, before: [before], writes: [{ path: notes + 'A.md', text: after, expected: before }] } }));
  });
});
test('21-통과 상태 파일의 바꿔치기가 계속 막혀도 노트는 저장된다', async ({}, info) => {
  await desktop(info, async (p, v) => {
    await open(p, 'A.md');
    await p.evaluate(() => {
      const fs = window.require('node:fs/promises') as any, original = fs.rename;
      fs.rename = async (from: string, to: string) => { if (String(from).endsWith('.tmp')) throw Object.assign(Error('EPERM: 가상'), { code: 'EPERM' }); return original(from, to); };
    });
    await typeEnd(p, ' 잠금글');
    await expect.poll(() => read(v, 'A.md'), { timeout: 20000 }).toContain('잠금글');
  }, 'light', async v => { await seed(v); await put(v, 'MI/.mi/recovery.json', '{}'); await put(v, 'MI/.mi/drafts.json', '{}'); });
});
