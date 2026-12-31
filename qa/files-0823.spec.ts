import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Page, TestInfo } from '../plugin/node_modules/@playwright/test/index.js';
import { repo } from '../tools/vault-fixtures.mjs';
import { onRendererError, closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';
const notes = 'MI/노트/';
const nav = (p: Page) => p.locator('[data-type=mi-nav]:visible');
const node = (p: Page, path: string) => nav(p).locator('[data-node="' + notes + path + '"]');
const editor = (p: Page) => p.locator('.mod-root [data-type=mi-note]:visible .le').first();
const read = (vault: string, path: string) => readFile(join(vault, notes, path), 'utf8');
const excelNote = ['앞','```mi-excel-table',JSON.stringify({
  version:1,id:'T',columns:['C'],rows:[{id:'R',cells:[{displayText:'abcd',value:null}]}],
}),'```','뒤'].join('\n');

async function seed(vault: string) {
  const entries = ['C', 'A', 'B', '링크', '모음/모음', '모음/기록', '일반/기록'];
  for (const [i, path] of entries.entries()) {
    const file = join(vault, notes, path + '.md');
    await mkdir(dirname(file), { recursive: true });
    const body = path === 'C' ? excelNote : path === '링크' ? '[[A]] · [[B]] · [[모음]]' : path + ' 본문';
    await writeFile(file, ['---', 'mi_type: note', 'mi_id: N-000' + (i + 1), 'mi_order: ' + i, '---', body, ''].join('\n'));
  }
  await mkdir(join(vault, 'MI/.mi'), { recursive: true });
  await writeFile(join(vault, 'MI/.mi/ids.json'), JSON.stringify({ N: entries.length, T: 0 }));
  await writeFile(join(vault, 'MI/.mi/tree.json'), JSON.stringify({ [notes + '모음']: 4, [notes + '일반']: 5 }));
}
async function desktop(info: TestInfo, exercise: (p: Page, vault: string) => Promise<void>, theme = 'light', populate = seed, cssTheme = 'MI Aurora') {
  let root = '';
  await withIsolatedVault('MI-FileSafety', info, async vault => {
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
const nativeRename = (p:Page, from:string, to:string) => p.evaluate(async ([from,to])=>{
  const app=window.app!;
  await app.fileManager.renameFile(app.vault.getAbstractFileByPath(from)!,to);
},[notes+from,notes+to]);

test('23-01 잠긴 날짜만 남기고 다음 시작 때 다시 옮긴다',async({},info)=>{
  await desktop(info,async(p,v)=>{
    const plugin=(enable:boolean)=>p.evaluate(async enable=>{
      const plugins=(window.app as any).plugins;
      if (enable) await plugins.enablePlugin('mi-planner');
      else await plugins.disablePlugin('mi-planner');
    },enable);
    await plugin(false);
    const paths=(day:number)=>Array.from({length:3},(_,i)=>'2026-12-0'+day+'/10000'+i+' A.md/MI/노트/A.md.bak');
    for (const file of [...paths(1),...paths(2)]) {
      const path=join(v,'MI/보관',file);
      await mkdir(dirname(path),{recursive:true});
      await writeFile(path,'보관 글 '+file);
    }
    await p.waitForTimeout(3000);
    await p.evaluate(()=>{
      const adapter=window.app!.vault.adapter, rename=adapter.rename.bind(adapter);
      adapter.rename=async(from,to)=>{
        if (from==='MI/보관/2026-12-01') throw Object.assign(Error('held'),{code:'EPERM'});
        return rename(from,to);
      };
      (window as any).unlock=()=>{adapter.rename=rename;};
    });
    await plugin(true);
    const check=async(root:string,day:number)=>{
      for (const file of paths(day))
        await expect.poll(()=>readFile(join(v,root,file),'utf8').catch(()=>''),{timeout:20000}).toBe('보관 글 '+file);
    };
    await check('MI/.mi/archive',2);
    await check('MI/보관',1);
    await plugin(false);
    await p.evaluate(()=>(window as any).unlock());
    await plugin(true);
    await check('MI/.mi/archive',1);
    expect((await readdir(join(v,'MI/보관'),{recursive:true})).filter(path=>path.endsWith('.bak'))).toEqual([]);
  });
});

for (const theme of ['light','dark'] as const) {
  test('23-02 외부 이름 변경과 조합 입력 · '+theme,async({},info)=>{
    await desktop(info,async(p,v)=>{
      await open(p,'A.md');
      await typeEnd(p,' 하나');
      await expect.poll(()=>read(v,'A.md')).toContain(' 하나');
      const original=await editor(p).elementHandle();
      await nativeRename(p,'A.md','A2.md');
      await p.waitForTimeout(1500);
      await expect(editor(p)).toBeFocused();
      await p.keyboard.insertText('이어서');
      await expect.poll(()=>read(v,'A2.md')).toContain(' 하나이어서');
      await p.keyboard.press('Home');
      await p.keyboard.press('ArrowRight');
      await nativeRename(p,'A2.md','A3.md');
      await p.keyboard.type('x');
      await nativeRename(p,'A3.md','A4.md');
      await p.evaluate(path=>window.app!.vault.create(path,'---\nmi_type: note\nmi_id: N-0088\n---\n다른 노트\n').then(()=>{}),notes+'A3.md');
      await p.keyboard.type('y');
      const cdp=await p.context().newCDPSession(p);
      await cdp.send('Input.imeSetComposition',{text:'ㅎ',selectionStart:1,selectionEnd:1});
      await nativeRename(p,'A4.md','A5.md');
      await cdp.send('Input.insertText',{text:'한'});
      await p.keyboard.type('z');
      await expect.poll(()=>read(v,'A5.md')).toContain('Axy한z 본문 하나이어서');
      expect(await read(v,'A5.md')).toContain('mi_id: N-0002');
      expect(await read(v,'A3.md')).toBe('---\nmi_type: note\nmi_id: N-0088\n---\n다른 노트\n');
      expect(await original!.evaluate(el=>el===document.activeElement)).toBe(true);

      await open(p,'일반/기록.md');
      await typeEnd(p,'one');
      await cdp.send('Input.imeSetComposition',{text:'ㄱ',selectionStart:1,selectionEnd:1});
      await nativeRename(p,'일반','옮김');
      await cdp.send('Input.insertText',{text:'글'});
      await p.keyboard.type('two');
      await expect.poll(()=>read(v,'옮김/기록.md')).toContain('일반/기록 본문one글two');

      await open(p,'C.md');
      await editor(p).locator('[data-excel-id] td').first().focus();
      await p.keyboard.press('F2');
      await p.keyboard.type('X');
      await p.evaluate(async path=>{
        const vault=window.app!.vault;
        await vault.process(vault.getFileByPath(path)!,s=>s.replace('앞','수정').replace('"rows":[','"rows":[{"id":"above","cells":[{"displayText":"첫 줄","value":null}]},'));
      },notes+'C.md');
      await expect(editor(p).locator('[data-excel-row=above]')).toBeVisible();
      await p.keyboard.type('Y');
      const field=editor(p).locator('[data-excel-row=R] .note-excel-field');
      await expect(field).toBeFocused();
      await expect(field).toHaveValue('abcdXY');
      for (const [width,height] of [[1440,900],[1040,800]]) {
        await p.setViewportSize({width,height});
        await expect(field).toBeInViewport();
        await p.screenshot({path:join(repo,'qa/screens/WP-89','files-'+theme+'-'+width+'x'+height+'.png'),scale:'css'});
      }
      await p.keyboard.press('Enter');
      await expect.poll(()=>read(v,'C.md')).toMatch(/수정[\s\S]*첫 줄[\s\S]*abcdXY/);
    },theme);
  });
}

test('23-03 이름을 재사용하고 두 번 되돌려도 원래 링크와 바깥 수정이 남는다',async({},info)=>{
  await desktop(info,async(p,v)=>{
    const before=await read(v,'링크.md');
    expect(before).toContain('[[A]] · [[B]] · [[모음]]');
    await node(p,'모음').focus();
    await p.keyboard.press('Delete');
    await p.locator('dialog[open]').getByRole('button',{name:/휴지통으로 (이동|옮기기)/}).click();
    await expect(node(p,'모음')).toHaveCount(0);
    await rename(p,'B.md','모음');
    await expect.poll(()=>read(v,'링크.md')).toContain('[[A]] · [[모음]] · [[모음]]');
    const undo=()=>p.evaluate(async()=>{
      const c=(window.app as any).plugins.plugins['mi-planner'].host.context;
      await c.data.undo({open:{includes:()=>true}});
    });
    await undo();
    await undo();
    await p.waitForTimeout(1500);
    expect(await read(v,'모음/모음.md')).toContain('모음/모음 본문');
    expect(await read(v,'B.md')).toContain('B 본문');
    expect(await read(v,'링크.md')).toBe(before);

    await rename(p,'B.md','바꿈');
    await expect.poll(()=>read(v,'링크.md')).toContain('[[바꿈]]');
    await expect(node(p,'바꿈.md')).toBeVisible();
    await p.evaluate(async path=>{
      const vault=window.app!.vault;
      await vault.process(vault.getFileByPath(path)!,s=>s+'바깥 수정\n');
    },notes+'링크.md');
    const edited=await read(v,'링크.md');
    await undo();
    await expect(p.locator('.notice').filter({hasText:'링크.md'}).first()).toBeVisible();
    expect(await read(v,'링크.md')).toBe(edited);
  });
});
