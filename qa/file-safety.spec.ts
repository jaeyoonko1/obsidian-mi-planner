// 저장 중 종료, 깨진 복구 기록, 옛 인코딩, 속성 보존을 실제 앱에서 확인한다. 자료는 모두 가상이다.

import { cp, mkdir, readdir, readFile, rename as renameDisk, unlink, utimes, writeFile } from 'node:fs/promises';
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
    const slow = { timeout: 20000 }; // Start-up under a full test run.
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
      await expect(nav(p).locator('[data-node]').first()).toBeVisible(slow);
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

test('순서를 바꿔도 끈 노트의 속성값과 설명이 그대로다', async ({}, info) => {
  await desktop(info, async (p, v) => {
    await drag(node(p, 'D.md'), node(p, 'B.md'), .1); await wait(2000);
    expect(await read(v, 'D.md')).toContain(odd);
  }, 'light', tied);
});
test('순서를 바꿔도 건드리지 않은 이웃 노트의 속성값이 그대로다', async ({}, info) => {
  await desktop(info, async (p, v) => {
    await drag(node(p, 'D.md'), node(p, 'B.md'), .1); await wait(2000);
    expect(await read(v, 'B.md')).toContain(odd);
    expect(await read(v, 'C.md')).toContain(odd);
  }, 'light', tied);
});
test('이슈 속성 하나를 저장해도 다른 속성값이 그대로다(저장 함수 직접 호출)', async ({}, info) => {
  await desktop(info, async (p, v) => {
    await p.evaluate(async () => {
      const { data } = (window.app as any).plugins.plugins['mi-planner'].host.context;
      const path = 'MI/이슈/T-0001.md';
      await data.commit('할 날', [{ path, expected: await data.read(path), fields: { planned: '2026-12-31' } }]);
    });
    expect(await readFile(join(v, 'MI/이슈/T-0001.md'), 'utf8')).toContain('f_code: 00123');
  }, 'light', async v => { await seed(v); await put(v, 'MI/이슈/T-0001.md', '---\nmi_type: issue\nmi_id: T-0001\ntitle: 가상 이슈\nlevel: issue\nstatus: todo\nf_code: 00123\n---\n'); });
});
test('CP949 글을 MI 노트로 바꿔도 원래 바이트가 볼트 어딘가에 남는다', async ({}, info) => {
  const bytes = Buffer.from([0xb0, 0xa1, 0xb3, 0xaa, 0xb4, 0xd9]);
  await desktop(info, async (p, v) => {
    await node(p, '옛글.md').click({ button: 'right' });
    await p.getByRole('menuitem', { name: 'MI 노트로 바꾸기' }).click(); await wait(2000);
    const text = await read(v, '옛글.md');
    expect(text.includes('가나다') || (await grepVault(v, bytes as any)).length > 0).toBe(true);
  }, 'light', async v => { await seed(v); await put(v, notes + '옛글.md', Buffer.concat([bytes, Buffer.from('\n')])); });
});
for (const name of ['보관', '휴지통']) test('이름을 ' + name + '으로 바꿔도 노트가 트리에 남거나 거절한다', async ({}, info) => {
  await desktop(info, async (p, v) => {
    await rename(p, '모음', name); await wait(2000);
    expect((await rows(p)).some(path => path.endsWith('/기록.md') && !path.startsWith('일반'))).toBe(true);
  });
});
test('휴지통 확인 창이 숨은 노트까지 센다', async ({}, info) => {
  await desktop(info, async (p, v) => {
    await node(p, '일반').focus(); await p.keyboard.press('Delete');
    const dialog = p.locator('dialog[open]'); await expect(dialog).toBeVisible();
    const text = await dialog.textContent();
    await dialog.getByRole('button', { name: '휴지통으로 옮기기' }).click(); await wait(1500);
    const lost = !Object.keys(await everything(v)).includes('일반/보관/중요.md');
    expect(!lost || !text!.includes('하위 1개')).toBe(true);
  }, 'light', async v => { await seed(v); await put(v, notes + '일반/보관/중요.md', head('N-0077', 1) + '중요 본문\n'); });
});
for (const at of [2]) test('두 번째 단계가 실패하면 처음 상태로 돌아온다', async ({}, info) => {
  await desktop(info, async (p, v) => {
    const before = await everything(v);
    await p.evaluate(at => { const fm = window.app!.fileManager as any, o = fm.renameFile.bind(fm); let n = 0; fm.renameFile = async (f: any, t: string) => { if (++n === at) throw Error('가상 실패'); return o(f, t); }; }, at);
    await rename(p, '모음', '새모음'); await wait(3000);
    expect(await everything(v)).toEqual(before);
  });
});
const recovery = 'MI/.mi/recovery.json';
const cut = head('N-0002', 1) + 'A 본문 저장하던 글\n';
const interrupted = JSON.stringify({ '00000000-0000-4000-8000-000000000001': { label: '노트 편집', saving: true,
  before: [head('N-0002', 1) + 'A 본문\n'], writes: [{ path: notes + 'A.md', text: cut, expected: head('N-0002', 1) + 'A 본문\n' }] } });
test('저장 중에 꺼져 빈 노트가 다시 켜면 돌아온다', async ({}, info) => {
  await desktop(info, async (p, v) => {
    await expect.poll(() => read(v, 'A.md')).toBe(cut);
    await expect(p.locator('.notice', { hasText: '저장 중에 꺼져 비었던 글 1개를 되살렸어요' })).toBeVisible();
    await p.screenshot({ path: info.outputPath('restored.png') });
    expect(JSON.parse(await readFile(join(v, recovery), 'utf8'))).toEqual({});
    await open(p, 'A.md');
    await expect(editor(p)).toContainText('저장하던 글');
  }, 'light', async v => { await seed(v); await put(v, notes + 'A.md', ''); await put(v, recovery, interrupted); });
});
for (const [name, text] of [['빈', ''], ['0으로 채워진', '\0'.repeat(64)], ['깨진', '{"a":']]) test('' + name + ' 복구 기록이 있어도 노트가 저장된다', async ({}, info) => {
  await desktop(info, async (p, v) => {
    await open(p, 'A.md'); await typeEnd(p, ' 새글');
    await expect.poll(() => read(v, 'A.md')).toContain('A 본문 새글');
    await expect.poll(async () => JSON.parse(await readFile(join(v, recovery), 'utf8'))).toEqual({});
    expect((await readdir(join(v, 'MI/.mi'))).filter(file => file.endsWith('.tmp'))).toEqual([]);
  }, 'light', async v => { await seed(v); await put(v, recovery, text); });
});
const archivedTexts = async (vault: string) => Promise.all((await readdir(join(vault, 'MI'), { recursive: true }))
  .filter(path => path.endsWith('.bak')).map(path => readFile(join(vault, 'MI', path))));
// 이슈처럼 마저 쓸 수 있는 저장 기록이다.
const finishing = interrupted.replace('"saving":true', '"saving":true,"finish":true');
test('사라진 노트의 보관한 글을 알림에서 바로 연다',async ({},info)=>{
  await desktop(info,async(p,v)=>{
    await p.getByRole('button',{name:'보관한 글 보기'}).click();
    await expect(p.getByRole('textbox',{name:'보관한 글'})).toHaveValue(cut);
    expect(await paths(v)).not.toContain('A.md');
  },'light',async v=>{
    await seed(v);
    await unlink(join(v,notes,'A.md'));
    await put(v,recovery,finishing);
  });
});

test('외부 이동 전후와 저장 대기 중에 입력한 글이 모두 새 경로에 남는다',async ({},info)=>{
  await desktop(info,async(p,v)=>{
    await open(p,'A.md');
    await p.evaluate(()=>{
      const data=(window.app as any).plugins.plugins['mi-planner'].host.context.data;
      const original=data.commit;
      const gate=new Promise<void>(resolve=>(window as any).resumeSave=resolve);
      data.commit=async (...args:any[])=>{
        if (args[0]==='노트 편집') {
          data.commit=original;
          (window as any).savingNote=true;
          await gate;
        }
        return original(...args);
      };
    });
    await typeEnd(p,' 전');
    await p.waitForFunction(()=>(window as any).savingNote);
    const moved='일반/바뀐이름.md';
    try {
      await Promise.all([renameDisk(join(v,notes,'A.md'),join(v,notes,moved)),p.keyboard.insertText(' 중')]);
      await p.waitForFunction(path=>(window.app as any).plugins.plugins['mi-planner'].host.context.data.notes.get('N-0002')?.path===path,notes+moved);
      await expect(p.locator('.mi-status').first()).not.toContainText('A.md');
    } finally { await p.evaluate(()=>(window as any).resumeSave()); }
    await expect.poll(()=>read(v,moved),{timeout:4000}).toContain('A 본문 전 중');
    await open(p,moved);
    await typeEnd(p,' 후');
    await expect.poll(()=>read(v,moved),{timeout:4000}).toBe(head('N-0002',1)+'A 본문 전 중 후\n');
    expect(await paths(v)).not.toContain('A.md');
  });
});

test('노트를 닫고 다시 열어 한 번 되돌리면 원본 바이트가 돌아온다',async ({},info)=>{
  await desktop(info,async(p,v)=>{
    const path=join(v,notes,'A.md');
    const original=await readFile(path);
    await open(p,'A.md');
    await typeEnd(p,'XYZ');
    await expect.poll(()=>read(v,'A.md')).toContain('본문XYZ');
    await p.keyboard.press('Control+w');
    await expect.poll(()=>p.evaluate(()=>window.app!.workspace.getActiveFile()?.path)).not.toBe(notes+'A.md');
    await open(p,'A.md');
    await editor(p).locator('.le-t').last().click();
    await p.keyboard.press('Control+z');
    await expect.poll(()=>readFile(path)).toEqual(original);
    await p.keyboard.press('Control+y');
    await expect.poll(()=>read(v,'A.md')).toContain('본문XYZ');
  });
});
for (const [name, text, record, later, full] of [
  ['한글 한 글자 중간에서 잘린 노트', Buffer.from(cut).subarray(0, -2), finishing, 0, true],
  ['끝이 잘린 노트', Buffer.from(cut.slice(0, -5)), interrupted, 0, true],
  ['꺼진 뒤 다른 프로그램에서 줄인 노트', Buffer.from(cut.slice(0, -5)), finishing, 60, false],
] as const) test(name + ' · 두 글이 모두 남고 이어서 저장된다', async ({}, info) => {
  await desktop(info, async (p, v) => {
    await expect.poll(async () => JSON.parse(await readFile(join(v, recovery), 'utf8')), { timeout: 20000 }).toEqual({});
    expect(await read(v, 'A.md')).toBe(full ? cut : text.toString());
    await expect(p.locator('.notice', { hasText: '이전 글 보기' })).toBeVisible();
    // The version that is not in the note is in the archive.
    const other = full ? text.toString() : cut;
    expect((await archivedTexts(v)).some(bytes => bytes.toString() === other)).toBe(true);
    await p.screenshot({ path: info.outputPath('recovered.png') });
    await open(p, 'A.md'); await typeEnd(p, ' 새글');
    await expect.poll(() => read(v, 'A.md')).toContain(' 새글');
  }, 'light', async v => {
    await seed(v); await put(v, recovery, record); await writeFile(join(v, notes, 'A.md'), text);
    const now = Date.now() / 1000;
    await utimes(join(v, recovery), now - 600, now - 600);
    await utimes(join(v, notes, 'A.md'), now - 600 + later, now - 600 + later);
  });
});
