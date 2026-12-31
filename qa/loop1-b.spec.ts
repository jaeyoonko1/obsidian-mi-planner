import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { repo } from '../tools/vault-fixtures.mjs';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

const file = 'MI/노트/편집 시험.md';
const shots = join(repo,'qa/screens/WP-73');
const sample = ['- 첫째','- 둘째','  - 자식','- 셋째',...Array.from({length:64},(_,i)=>'시험 줄 '+i)].join('\n');

async function visibleCaret(p: Page) {
  await expect.poll(()=>p.evaluate(()=>{
    const selection = getSelection();
    if (!selection?.focusNode) return false;
    const range = document.createRange();
    range.setStart(selection.focusNode,selection.focusOffset);
    range.collapse(true);
    const node = selection.focusNode;
    const text = (node.nodeType === 1 ? node as Element : node.parentElement)?.closest('.le-t');
    if (!text) return false;
    const rect = range.getBoundingClientRect();
    // A collapsed range after <br> is empty. The padded row extends below the caret.
    const box = rect.height ? rect : (text.querySelector('br') ?? text).getBoundingClientRect();
    const scroll = text.closest('[data-editor-host],.jr-days,.mi-month-body')!;
    const bounds = scroll.getBoundingClientRect();
    const bar = scroll.querySelector('.mi-ribbon:not([hidden])')?.getBoundingClientRect();
    const status = document.querySelector('.status-bar')?.getBoundingClientRect();
    const margin = 2*parseFloat(getComputedStyle(text).lineHeight);
    return box.top >= Math.max(bounds.top,bar?.bottom ?? 0)-1 &&
      box.bottom <= Math.min(innerHeight,bounds.bottom,status?.height ? status.top : innerHeight)-margin+1;
  }),{timeout:2000}).toBe(true);
}

for (const theme of ['dark','light']) test('loop 1 B · editor · '+theme,async ({},info)=>{
  test.setTimeout(180000);
  let vault = '';
  await mkdir(shots,{recursive:true});
  await withIsolatedVault('MI-Loop1B',info,async dir=>{
    vault = dir;
    await cp(join(repo,'sample-vault'),dir,{recursive:true});
    const config = join(dir,'.obsidian');
    await cp(join(repo,'theme/MI Aurora'),join(config,'themes/MI Aurora'),{recursive:true});
    await writeFile(join(config,'appearance.json'),JSON.stringify({cssTheme:'MI Aurora',theme:theme === 'dark'?'obsidian':'moonstone'}));
    await copyBuiltPlugin(dir);
    await writeFile(join(config,'plugins/mi-planner/data.json'),JSON.stringify({firstRunDone:true,updateCheck:false}));
    await writeFile(join(dir,file),'---\nmi_type: note\nmi_id: N-9731\n---\n'+sample);
  },async p=>{
    await p.setViewportSize({width:1440,height:900});
    await p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    const nav = p.locator('[data-type=mi-nav]:visible');
    await expect(nav.locator('[data-nav=today]')).toBeAttached({ timeout: 30_000 });
    await closeTrustSettings(p);
    await expect(p.locator('body')).toHaveClass(new RegExp('theme-'+theme));
    await p.evaluate(async path=>{
      const ws = window.app!.workspace, leaf = ws.getLeaf('tab');
      await leaf.setViewState({type:'mi-note',active:true,state:{file:path,ref:'N-9731'}});
      await ws.revealLeaf(leaf);
    },file);
    const pane = p.locator('.mod-root [data-type=mi-note]:visible').last();
    const editor = pane.locator('.le').first();
    const rows = editor.locator('.le-t');
    const press = (key:string)=>p.keyboard.press(key);
    const disk = ()=>readFile(join(vault,file),'utf8');
    await rows.first().click();
    await press('Control+Home');
    for (let i=0;i<45;i++) { await press('ArrowDown'); await visibleCaret(p); }
    await press('Control+End');
    for (let i=0;i<10;i++) { await press('Enter'); await visibleCaret(p); }
    await p.keyboard.insertText('유지');
    await press('Enter'); await p.keyboard.insertText('철회');
    await press('Control+z');
    await expect(rows.last()).toHaveText('유지');
    await visibleCaret(p);
    await press('Control+Shift+z');
    await expect(rows.last()).toHaveText('철회');
    await visibleCaret(p);
    await expect(editor).toHaveCSS('outline-style','none');
    await p.screenshot({path:join(shots,'b-note-'+theme+'.png'),scale:'css'});
    const cdp = await p.context().newCDPSession(p);
    await cdp.send('Input.imeSetComposition',{text:'한',selectionStart:1,selectionEnd:1});
    await visibleCaret(p);
    await editor.evaluate(el=>{
      for(const key of ['ArrowDown','ArrowUp','Enter','Backspace']) {
        if (!el.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,isComposing:true,keyCode:229}))) {
          throw Error('조합 중 단축키 실행 '+key);
        }
      }
    });
    await cdp.send('Input.insertText',{text:'한'});
    await expect(rows.last()).toHaveText('철회한');
    await visibleCaret(p);
    await press('Backspace'); await visibleCaret(p);
    await press('Control+Home');
    await visibleCaret(p);
    const bullet = editor.locator('.bul').nth(1);
    await expect(bullet).toHaveCSS('cursor','grab');
    const from = (await bullet.boundingBox())!, to = (await rows.first().boundingBox())!;
    await p.mouse.move(from.x+from.width/2,from.y+from.height/2); await p.mouse.down();
    await p.mouse.move(to.x+4,to.y+2,{steps:6}); await p.mouse.up();
    await expect.poll(disk).toContain('- 둘째\n  - 자식\n- 첫째');
    await press('Control+z');
    await expect.poll(disk).toContain('- 첫째\n- 둘째\n  - 자식');
    await rows.nth(1).click();
    await press('Alt+ArrowUp');
    await expect.poll(disk).toContain('- 둘째\n  - 자식\n- 첫째');
    await press('Alt+ArrowDown');
    await expect.poll(disk).toContain('- 첫째\n- 둘째\n  - 자식');
    await press('Control+End'); await press('Enter');
    const literals = ['[긴급]','2026. 12. 30','C:\\폴더\\','a_b','3 * 4'];
    for(const text of literals) { await p.keyboard.insertText(text); await press('Enter'); }
    await expect.poll(disk).toContain(literals.join('\n'));
    await p.keyboard.type('[] '); await p.keyboard.insertText('확인');
    await expect.poll(disk).toContain('- [ ] 확인');
    await press('Enter'); await press('Enter');
    await p.keyboard.type('**bold**');
    await expect(rows.last().locator('b')).toHaveText('bold');
    await press('Control+z'); await expect(rows.last()).toHaveText('**bold**');
    await press('Enter'); await p.keyboard.type('---'); await press('Enter');
    await expect(editor.locator('hr')).toHaveCount(1);
    await press('Backspace'); await expect(editor.locator('hr')).toHaveCount(0);
    await p.keyboard.insertText('/표'); await press('Enter');
    await expect.poll(disk).toContain('| --- |');
    const cell = editor.locator('.note-table textarea').first();
    await cell.click(); await press('F2');
    await expect(cell).toBeFocused();
    await expect(cell).toHaveCSS('outline-style','none');
    await expect(cell).toHaveCSS('box-shadow','none');
    await p.screenshot({path:join(shots,'b-table-'+theme+'.png'),scale:'css'});
    await rows.last().click(); await press('Control+End'); await press('Enter');
    await pane.locator('button[data-rp=insert]:visible').click();
    await pane.locator('[data-plain-table]:visible').click();
    await expect.poll(async()=> (await disk()).split('\n| --- |').length-1).toBe(2);
    expect(await disk()).not.toContain('mi-excel-table');
    await rows.last().click(); await press('Control+End'); await press('Enter');
    await pane.locator('button[data-rp=insert]:visible').click();
    await pane.locator('button[data-cmd=table]:visible').click();
    await expect.poll(disk).toContain('mi-excel-table');
    await pane.locator('[data-note-title]').click(); await press('Tab');
    await expect(pane.locator('button:focus-visible')).toHaveCSS('outline-style','solid');
    await nav.locator('[data-nav=today]').click();
    await p.locator('.mi-jr:visible [data-jr-view=day]').click();
    const journal = p.locator('.mi-jr:visible .jr-day.selected .jr-editor .le:visible').first();
    const first = journal.locator('.le-t,[data-editor=first]').first();
    await first.click(); await press('Control+End');
    for (let i=0;i<30;i++) {
      await press('Enter'); await visibleCaret(p);
      await p.keyboard.insertText('일지 시험 '+i); await visibleCaret(p);
    }
    await p.screenshot({path:join(shots,'b-journal-'+theme+'.png'),scale:'css'});
    await press('Enter'); await p.keyboard.type('- one'); await press('Enter'); await p.keyboard.type('two');
    const last = journal.locator('.bul').last();
    await last.dragTo(journal.locator('.le-t').filter({hasText:'one'}).last(),{targetPosition:{x:4,y:2}});
    await expect(journal.locator('.le-t').last()).toHaveText('one');
    await press('Control+z');
    await expect(journal.locator('.le-t').last()).toHaveText('two');
    for(let i=0;i<5;i++){
      const title = '첫입력시험'+i, body = 'first-key-'+i;
      if(i%2) {
        const add = nav.locator('[data-add-page="'+file+'"],[data-add-page="'+file.slice(0,-3)+'"]').first();
        await add.locator('..').hover(); await add.click();
      } else await nav.locator('[data-action=newnote]').click();
      const input = p.locator(i%2 ? '.mi-page-dialog[open] input[name=title]' : '.mod-root [data-type=mi-note]:visible [data-note-title]:focus');
      await input.fill(title);
      await press('Enter');
      await p.keyboard.type(body);
      await expect(pane.locator('[data-note-title]')).toHaveValue(title);
      await expect(editor).toBeFocused();
      await expect(rows.first()).toHaveText(body);
      // One click puts a note next to the selected one: the subnote's folder from the second note on.
      // The pre-edit archive has the same basename and still contains only frontmatter.
      const path = join(vault,i ? file.slice(0,-3) : 'MI/노트',title+'.md');
      await expect.poll(async()=> (await readFile(path,'utf8')).replace(/\r/g,'').split('\n---\n').at(-1))
        .toBe(body);
    }
  });
});
