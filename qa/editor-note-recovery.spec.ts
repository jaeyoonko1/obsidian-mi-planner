import { cp, mkdir, readdir, readFile, rename as renameDisk, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Page, TestInfo } from '../plugin/node_modules/@playwright/test/index.js';
import { repo } from '../tools/vault-fixtures.mjs';
import { onRendererError, closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';
const notes = 'MI/노트/';
const nav = (p: Page) => p.locator('[data-type=mi-nav]:visible');
const node = (p: Page, path: string) => nav(p).locator('[data-node="' + notes + path + '"]');
const editor = (p: Page) => p.locator('.mod-root [data-type=mi-note]:visible .le').first();
const read = (vault: string, path: string) => readFile(join(vault, notes, path), 'utf8');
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
  await withIsolatedVault('MI-NoteRecovery', info, async vault => {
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
    onRendererError(p, (e: Error) => errors.push(e.stack || e.message || String(e)));
    p.setDefaultTimeout(5000);
    const slow = { timeout: 20000 }; // Start-up under a full test run.
    const session = await p.context().newCDPSession(p);
    session.on('Runtime.exceptionThrown', ({exceptionDetails: e}) =>
      console.log('Note tree renderer', e));
    await session.send('Runtime.enable');
    await p.waitForFunction(() => window.app!.metadataCache.initialized && window.app!.metadataCache.isCacheClean());
    await p.setViewportSize({ width: 1440, height: 900 });
    expect(await p.evaluate(() => window.require('electron').ipcRenderer.sendSync('version'))).toBe('1.13.7');
    await p.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ }).click();
    try {
      await expect(nav(p).locator('[data-node]').first()).toBeVisible(slow);
      await closeTrustSettings(p);
      await expect(p.locator('body')).toHaveClass(new RegExp('theme-' + theme));
      await exercise(p, root);
      expect(errors).toEqual([]);
    } catch (error) {
      await p.screenshot({path:info.outputPath('failure.png'),scale:'css'});
      throw error;
    }
  });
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
const slowRename = (p: Page, ms: number) => p.evaluate(ms => {
  const fm = window.app!.fileManager as any, original = fm.renameFile.bind(fm);
  fm.renameFile = async (file: any, to: string) => { await new Promise(r => setTimeout(r, ms)); return original(file, to); };
}, ms);
const nativeRename = (p: Page, from: string, to: string) => p.evaluate(async ([from, to]) => {
  const app = window.app!;
  await app.fileManager.renameFile(app.vault.getAbstractFileByPath(from)!, to);
}, [notes + from, notes + to]);

test('first key and Ctrl+End after opening a note never prepend text',async({},info)=>{
  await desktop(info,async(p,v)=>{
    await node(p,'A.md').click();
    await expect(editor(p)).toBeVisible();
    await p.keyboard.type('XYZ');
    await p.keyboard.press('Control+End');
    await p.keyboard.press('Enter');
    await p.keyboard.type('ABC');
    await expect.poll(()=>read(v,'A.md')).toContain('A 본문XYZ\nABC');
  });
});

test('typing during a four-second folder rename follows the child',async({},info)=>{
  await desktop(info,async(p,v)=>{
    await open(p,'모음/기록.md');
    await slowRename(p,4000);
    await rename(p,'모음','새모음');
    await typeEnd(p,'during-move');
    await expect.poll(()=>read(v,'새모음/기록.md').catch(()=>''),{timeout:20000}).toContain('during-move');
    await expect(editor(p)).toContainText('during-move');
    await typeEnd(p,'after-move');
    await expect.poll(()=>read(v,'새모음/기록.md')).toContain('after-move');
  });
});

for (const folder of [true,false]) test('outside rename keeps the draft on the moved '+(folder?'folder':'file'),async({},info)=>{
  await desktop(info,async(p,v)=>{
    const from = folder?'일반/기록.md':'A.md', to = folder?'일반2/기록.md':'새A.md';
    await open(p,from);
    await typeEnd(p,'before-move');
    if (folder) await renameDisk(join(v,notes,'일반'),join(v,notes,'일반2'));
    else await nativeRename(p,from,to);
    await expect.poll(()=>read(v,to).catch(()=>''),{timeout:12000}).toContain('before-move');
    await open(p,to);
    await expect(editor(p)).toContainText('before-move');
    if (!folder) {
      await p.evaluate(async()=>{
        const ctx=(window.app as any).plugins.plugins['mi-planner'].host.context;
        const note=await ctx.newNote('A');
        await ctx.open('note',note.id);
      });
      await expect.poll(()=>p.evaluate(()=>window.app!.workspace.getActiveFile()?.path)).toBe(notes+from);
      await expect(editor(p)).not.toContainText('before-move');
    }
  });
});

test('the delete dialog keeps the keyboard until a slow delete is done',async({},info)=>{
  await desktop(info,async(p,v)=>{
    await open(p,'A.md');
    await p.evaluate(()=>{
      const fm = window.app!.fileManager as any, trash = fm.trashFile.bind(fm);
      fm.trashFile = async (file:any)=>{ await new Promise(resolve=>setTimeout(resolve,3000)); return trash(file); };
    });
    await node(p,'A.md').focus();
    await p.keyboard.press('Delete');
    const dialog=p.locator('dialog[open]');
    await dialog.getByRole('button',{name:'휴지통으로 옮기기'}).click();
    await p.keyboard.insertText('recover-this');
    await expect(dialog).toBeVisible();
    await expect(editor(p)).not.toContainText('recover-this');
    await expect(dialog).toBeHidden();
    await expect.poll(()=>readdir(join(v,notes))).not.toContain('A.md');
  });
});

test('outside deletion offers the exact draft and saves a new identity',async({},info)=>{
  await desktop(info,async(p,v)=>{
    await open(p,'A.md');
    await typeEnd(p,'recover-this');
    await unlink(join(v,notes,'A.md'));
    const button = p.getByRole('button',{name:'새 노트로 저장'});
    await expect(button).toBeVisible({timeout:10000});
    await expect.poll(()=>p.locator('.notice textarea,.le-compare:visible pre').evaluateAll(els=>
      els.map(el=>el instanceof HTMLTextAreaElement?el.value:el.textContent).join(''))).toContain('recover-this');
    await button.click();
    await expect.poll(async()=>{
      const files = await readdir(join(v,notes));
      const copy = files.find(file=>file.startsWith('복구한 노트 '));
      return copy ? read(v,copy) : '';
    }).toContain('recover-this');
    const copy=(await readdir(join(v,notes))).find(file=>file.startsWith('복구한 노트 '))!;
    expect(await read(v,copy)).not.toContain('N-0002');
  });
});
