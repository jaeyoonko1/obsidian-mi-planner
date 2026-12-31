import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { frontmatter, repo } from '../tools/vault-fixtures.mjs';
import { desktop, main, nav } from './auroraHarness';
import { expect, test } from './harness';

for (const theme of ['light','dark']) test('Ctrl+K · recent notes, tree visits, trash and restart · '+theme,async({},info)=>{
  await desktop(info,async(p,vault)=>{
    await p.setViewportSize({width:1366,height:768});
    const title = (i:number)=>'합성 기록 '+i;
    const path = (i:number)=>'MI/노트/'+title(i)+'.md';
    const row = (i:number)=>nav(p).locator('[data-node="'+path(i)+'"]');
    // The sample vault alone has fewer than twenty documents. Keep opens newer than fixture mtimes.
    for (let i=1;i<=24;i++)
      await writeFile(join(vault,path(i)),frontmatter({mi_type:'note',mi_id:'N-'+(8000+i)},'합성 본문'));
    await p.clock.setFixedTime(new Date(Date.now()+60000));
    for (let i=1;i<=24;i++) await expect(row(i)).toBeAttached({timeout:30000});
    // The tree redraws once more after the last file; a click during that redraw is lost.
    await p.waitForTimeout(500);
    const visit = async(i:number)=>{
      await row(i).click();
      await expect(main(p).locator('[data-note-title]')).toHaveValue(title(i));
    };
    const palette = p.locator('.mi-palette');
    const search = palette.locator('input');
    const notes = palette.locator('[data-recent] .tt');
    const count = palette.getByRole('group',{name:'최근 노트 개수'});
    const key = (k:string)=>p.keyboard.press(k);
    const open = async()=>{
      await key('Control+k');
      await expect(search).toBeFocused();
      await expect(palette.locator('.pg-recent')).toBeInViewport({ratio:1});
    };
    await visit(3);
    await visit(1);
    await visit(2);
    await open();
    await expect(count.locator('[aria-pressed=true]')).toHaveText('5');
    await expect(notes).toHaveCount(5);
    await expect(notes.nth(0)).toHaveText(title(1));
    await expect(notes.nth(1)).toHaveText(title(3));
    expect(await notes.allTextContents()).not.toContain(title(2));
    await key('ArrowDown');
    const selected = await palette.locator('.pi.on .tt').innerText();
    for (let i=0;i<3;i++) await key('Tab');
    await key('ArrowRight');
    await expect(count.getByRole('button',{name:'10'})).toBeFocused();
    await key('Enter');
    await expect(notes).toHaveCount(10);
    await count.getByRole('button',{name:'20'}).click();
    await expect(search).toBeFocused();
    await expect(notes).toHaveCount(20);
    await expect(palette.locator('.pi.on .tt')).toHaveText(selected);
    await expect.poll(()=>count.evaluate(el=>{
      const box = (selector:string)=>el.querySelector(selector)!.getBoundingClientRect();
      return Math.abs(box('i').left-box('.on').left)+Math.abs(box('i').width-box('.on').width);
    })).toBeLessThan(1);
    const shots = join(repo,'qa/screens/WP-80');
    await mkdir(shots,{recursive:true});
    await p.screenshot({path:join(shots,theme+'-1366.png')});
    await p.keyboard.insertText('칸반');
    await expect(count).toBeHidden();
    await expect(palette.locator('.pi.on .tt')).toHaveText('MI: 칸반 열기');
    await key('Escape');
    await p.reload();
    await expect(nav(p).locator('[data-nav=today]')).toBeVisible({timeout:30000});
    await visit(1);
    await visit(2);
    await open();
    await expect(count.locator('[aria-pressed=true]')).toHaveText('20');
    await expect(notes).toHaveCount(20);
    await expect(notes.first()).toHaveText(title(1));
    await key('Escape');
    await row(1).click({button:'right'});
    await p.getByRole('menuitem',{name:'휴지통으로 이동'}).click();
    await p.getByRole('dialog',{name:'휴지통으로 이동'}).getByRole('button',{name:'휴지통으로 이동'}).click();
    await expect(row(1)).toHaveCount(0);
    await expect(p.locator('dialog, .modal-container')).toHaveCount(0);
    await open();
    await expect(notes).toHaveCount(20);
    const titles = await notes.allTextContents();
    expect(titles).not.toContain(title(1));
    expect(new Set(titles).size).toBe(20);
  },theme);
});
