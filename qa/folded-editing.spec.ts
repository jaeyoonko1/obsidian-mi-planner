import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { desktop, main, nav } from './auroraHarness';
import { expect, journal, openJournal, test } from './harness';

const file = 'MI/노트/실험 기록.md';
const header = '---\nmi_type: note\nmi_id: N-9876\n---\n';
const list = 'Top\n- Fold\n  - Secret\nNext';
const heading = 'Top\n# Fold\nSecret\n# Next\nTail';
const col = 'Left\n<!-- column -->\n';
const cases = [
  ['Backspace below list',list,'Next','Home',['Backspace'],'Top\n- Fold\n  - Secret\nxyzNext'],
  ['Delete above child',list,'Fold','End',['Delete'],'Top\n- Foldxyz\n  - Secret\nNext'],
  ['Indent below list in second column',col+list,'Next','End',['Tab'],col+list+'xyz'],
  ['Enter before next heading',heading,'Next','Home',['Enter'],heading.replace('Next','xyzNext')],
  ['New heading below branch',heading,'Fold','End',['Enter'],heading.replace('# Next','# xyz\n# Next')],
  ['Whole heading moves with body',heading,'Fold','End',['Alt+ArrowDown'],'Top\n# Next\nTail\n# Foldxyz\nSecret'],
] as const;

for(const [name,body,line,at,keys,expected] of cases) test('Fold · '+name,async({},info)=>{
  await desktop(info,async(p,vault)=>{
    const path=join(vault,file);
    await writeFile(path,header+body);
    await nav(p).locator('[data-node="'+file+'"]').click();
    const editor=main(p).locator('.mi-note .le').last();
    await editor.locator('.le-f').first().click({force:true});
    await expect(editor.getByText('Secret',{exact:true})).toHaveCount(0);
    await editor.getByText(line,{exact:true}).click();
    await p.keyboard.press(at);
    for(const key of keys) await p.keyboard.press(key);
    await p.keyboard.type('xyz');
    await expect.poll(()=>readFile(path,'utf8')).toBe(header+expected);
    await expect(editor).toContainText('xyz');
  });
});

for (const action of ['Delete','IME','undo child'] as const) test('Fold · '+action,async({},info)=>{
  await desktop(info,async(p,vault)=>{
    const path=join(vault,file), disk=()=>readFile(path,'utf8');
    await writeFile(path,header+list);
    // A click in the moment before Obsidian reads the new number opens its own editor.
    await expect.poll(()=>p.evaluate(at=>window.app!.metadataCache.getCache(at)?.frontmatter?.mi_id,file)).toBe('N-9876');
    await nav(p).locator('[data-node="'+file+'"]').click();
    const editor=main(p).locator('.mi-note .le').first();
    const secret=editor.getByText('Secret',{exact:true});
    if(action==='undo child') {
      await secret.click();
      await p.keyboard.press('End');
      await p.keyboard.type('abc');
      await expect.poll(disk).toBe(header+list.replace('Secret','Secretabc'));
    }
    await editor.locator('.le-f').first().click({force:true});
    await expect(editor.locator('.le-f.closed')).toHaveCount(1);
    if(action==='undo child') {
      await p.keyboard.press('Control+z');
      await expect(secret).toBeVisible();
      await p.keyboard.type('xyz');
      await expect.poll(disk).toBe(header+list.replace('Secret','Secretxyz'));
      return;
    }
    await editor.getByText('Fold',{exact:true}).click();
    await p.keyboard.press('End');
    await p.keyboard.press('Shift+ArrowRight');
    if(action==='Delete') await p.keyboard.press('Delete');
    else {
      const cdp=await p.context().newCDPSession(p);
      try {
        for(const text of ['ㅎ','하','한']) await cdp.send('Input.imeSetComposition',{text,selectionStart:1,selectionEnd:1});
        await cdp.send('Input.insertText',{text:'한'});
      } finally { await cdp.detach(); }
    }
    await expect(secret).toBeVisible();
    await expect(editor).not.toContainText('ㅎ');
    await p.keyboard.press('End');
    await p.keyboard.type('xyz');
    await expect.poll(disk).toMatch(/Top\n- Fold.*\n  - Secret.*\n.*Next/);
    await expect.poll(disk).toContain('xyz');
    await p.keyboard.press('Control+z');
    await expect.poll(disk).toBe(header+list);
  });
});

test('Fold · collapsing a journal branch keeps typing on its owner',async({},info)=>{
  await desktop(info,async(p,vault)=>{
    const path=join(vault,'MI/일지/2026/2026-12-15.md');
    const seed=(await readFile(path,'utf8')).trimEnd()+'\n- Fold\n  - Inner\n    - Secret\n- Tail\n';
    await writeFile(path,seed);
    await openJournal(p,'day');
    const editor=journal(p).locator('.le').filter({hasText:'Secret'});
    await editor.getByText('Secret',{exact:true}).click();
    await p.keyboard.press('End');
    await editor.locator('.le-l').filter({hasText:'Fold'}).locator('.le-f').click({force:true});
    await p.keyboard.type('xyz');
    await expect.poll(()=>readFile(path,'utf8')).toBe(seed.replace('- Fold\n','- Foldxyz\n'));
  });
});
