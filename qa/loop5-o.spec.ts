import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { desktop, main, nav } from './auroraHarness';
import { expect, test } from './harness';

async function create(p: Page, vault: string, name: string) {
  await p.evaluate(()=>window.app!.commands.executeCommandById('mi-planner:new-note'));
  const input = p.locator('.mi-new-note input');
  await input.fill(name);
  await input.press('Enter');
  await expect(main(p).locator('[data-note-title]')).toHaveValue(name);
  const editor = main(p).locator('.mi-note .le').first();
  await expect(editor.locator('.le-t')).toHaveCount(1);
  await editor.click();
  const file = join(vault,'MI/노트',name+'.md');
  return {editor,file,read:async ()=>(await readFile(file,'utf8')).replace(/\r/g,'').split('---\n').at(-1)!};
}

test('O1 · object conversion never directs input to the measurement',async ({},info)=>{
  test.setTimeout(180000);
  await desktop(info,async (p,vault)=>{
    const cdp = await p.context().newCDPSession(p);
    const k = p.keyboard;
    for (const [kind,source,selector] of [
      ['image','![[some-image.png]]','.le-image'],['table','/table','.note-table'],
      ['slides','![[sample.pptx]]','[data-office-embed]'],['code','/code','.le-code'],
      ['formula','/math','.le-t'],
    ]) {
      const {editor,read} = await create(p,vault,'Object-'+kind);
      for (const key of ['Delete','Backspace','Enter','a','paste','composition']) {
        if (key!=='Delete') {
          await editor.locator('.le-t').first().click();
          await k.press('Control+a');
        }
        await k.insertText('12.35 nm');
        await k.press('Enter');
        await k.type(source);
        if (source.startsWith('/')) await k.press('Enter');
        await expect(editor.locator(selector).last()).toBeVisible();
        if (kind==='formula') await expect(editor.locator('.le-t').last()).toHaveText('$$');
        if (key==='paste') {
          await p.evaluate(()=>navigator.clipboard.writeText('pasted'));
          await k.press('Control+v');
        } else if (key==='composition') {
          await cdp.send('Input.imeSetComposition',{text:'한',selectionStart:1,selectionEnd:1});
          await cdp.send('Input.insertText',{text:'한'});
        } else await k.press(key);
        await expect(editor.locator('.le-t').first(),kind+' '+key).toHaveText('12.35 nm');
        await k.press('Control+s');
        await expect.poll(read).toMatch(/^12\.35 nm\n/);
        if (key==='composition' && kind==='image')
          await expect.poll(read).toBe('12.35 nm\n![[some-image.png]]\n한');
      }
    }
  });
});

test('O1 O2 · journal input stays below the picture',async ({},info)=>{
  await desktop(info,async (p,vault)=>{
    const editor = main(p).locator('.jr-day.selected .le:visible');
    const day = await editor.evaluate(el=>el.closest<HTMLElement>('[data-day]')!.dataset.day!);
    const file = join(vault,'MI/일지',day.slice(0,4),day+'.md');
    const first = editor.locator('.le-t').first();
    const before = await first.innerText();
    await editor.locator('.le-t').last().click();
    const k = p.keyboard;
    await k.press('Control+End');
    await k.press('Enter');
    await k.insertText('12.35 nm');
    await k.press('Enter');
    await k.type('![[some-image.png]]');
    await k.press('Delete');
    await k.press('Enter');
    await k.insertText('설명');
    await expect(first).toHaveText(before);
    await expect.poll(()=>readFile(file,'utf8')).toMatch(/12\.35 nm\r?\n!\[\[some-image.png\]\]\r?\n설명/);
  });
});

test('O2 · two pictures and a caption stay at the end of a long note',async ({},info)=>{
  await desktop(info,async (p,vault)=>{
    const {editor,read} = await create(p,vault,'Caption');
    const k = p.keyboard;
    await k.insertText('측정 시작');
    for (let i=0;i<40;i++) { await k.press('Enter'); await k.insertText('line '+i); }
    for (const name of ['one','two']) { await k.press('Enter'); await k.type('![['+name+'.png]]'); }
    await k.press('Enter');
    await k.insertText('설명');
    await expect(editor.locator('.le-t').last()).toBeInViewport();
    await expect.poll(read).toMatch(/^측정 시작\n[\s\S]*line 39\n!\[\[one.png\]\]\n!\[\[two.png\]\]\n설명$/);
  });
});

test('O3 · continuous input saves mid-group, composition updates only the draft',async ({},info)=>{
  await desktop(info,async (p,vault)=>{
    const {editor,read} = await create(p,vault,'Continuous');
    const k = p.keyboard;
    for (let i=0;i<30;i++) { await k.press('a'); await p.waitForTimeout(200); }
    expect(await read()).toMatch(/^a+$/);
    await expect.poll(read).toBe('a'.repeat(30));
    await k.press('Control+z');
    await expect.poll(read).toBe('');
    await k.press('Control+Shift+z');
    await expect.poll(read).toBe('a'.repeat(30));
    await k.press('End');
    await k.type('b');
    const cdp = await p.context().newCDPSession(p);
    await cdp.send('Input.imeSetComposition',{text:'한',selectionStart:1,selectionEnd:1});
    await p.waitForTimeout(2600);
    expect(await read()).toBe('a'.repeat(30));
    expect(await p.evaluate(()=>Object.values(localStorage).some(value=>value.includes('aaaaab한')))).toBe(true);
    await cdp.send('Input.insertText',{text:'한'});
    await expect.poll(read).toBe('a'.repeat(30)+'b한');
    await expect(editor).toContainText('ab한');
  });
});

test('O4 · rapid journal replay drains before typing and still detects a competing writer',async ({},info)=>{
  await desktop(info,async (p,vault)=>{
    const editor = main(p).locator('.jr-day.selected .le:visible');
    const day = await editor.evaluate(el=>el.closest<HTMLElement>('[data-day]')!.dataset.day!);
    const file = join(vault,'MI/일지',day.slice(0,4),day+'.md');
    const read = ()=>readFile(file,'utf8');
    const k = p.keyboard;
    await editor.locator('.le-t').last().click();
    await k.press('Control+End');
    await k.press('Enter');
    await k.insertText('ReplayTask');
    await k.press('Control+Shift+Enter');
    const row = editor.locator('.le-l').filter({hasText:'ReplayTask'});
    await row.locator('.tchip').waitFor();
    await row.locator('[data-editor=done]').click();
    await expect.poll(read).toContain('[x] ReplayTask');
    await row.locator('.le-t').click();
    await k.press('End');
    for (let i=0;i<5;i++) await k.press('Control+z');
    for (let i=0;i<6;i++) await k.press('Control+Shift+z');
    await k.insertText('AfterReplay');
    await expect.poll(read,{timeout:20000}).toContain('[x] ReplayTaskAfterReplay');
    await expect(main(p).locator('.le-conflict:visible')).toHaveCount(0);
    const outside = await read()+'\nExternal';
    await k.insertText('local');
    await writeFile(file,outside);
    await expect(main(p).locator('.le-conflict:visible')).toHaveCount(1);
    expect(await read()).toBe(outside);
  });
});

test('O5 · cancel leaves the parent intact, submit creates the child once',async ({},info)=>{
  await desktop(info,async (p,vault)=>{
    const {file,read} = await create(p,vault,'Parent');
    await p.keyboard.insertText('original');
    await expect.poll(read).toBe('original');
    const before = await readFile(file,'utf8');
    const row = nav(p).locator('[data-node="MI/노트/Parent.md"]');
    const open = async ()=>{
      await row.click({button:'right'});
      await p.getByRole('menuitem',{name:'새 하위 노트'}).click();
      await expect(p.locator('.mi-new-note input')).toBeFocused();
    };
    await open();
    await p.keyboard.press('Escape');
    await expect(p.locator('.mi-new-note input')).toHaveCount(0);
    expect(await readFile(file,'utf8')).toBe(before);
    await expect(stat(file.slice(0,-3))).rejects.toMatchObject({code:'ENOENT'});
    await open();
    await p.keyboard.type('Invalid?');
    await p.keyboard.press('Enter');
    await expect(p.locator('.mi-new-note input')).toHaveValue('Invalid?');
    expect(await readFile(file,'utf8')).toBe(before);
    await p.locator('.mi-new-note input').fill('Child');
    await p.keyboard.press('Enter');
    await expect(nav(p).locator('[data-node="MI/노트/Parent/Child.md"]')).toBeVisible();
    expect(await readFile(join(vault,'MI/노트/Parent/Parent.md'),'utf8')).toContain('original');
  });
});

test('O6 · plain and Excel table edges exit in both directions without editing a cell',async ({},info)=>{
  await desktop(info,async (p,vault)=>{
    const k = p.keyboard;
    for (const kind of ['table','excel']) {
      const {editor,read} = await create(p,vault,'Edge-'+kind);
      await k.type('/'+kind);
      await k.press('Enter');
      const cells = editor.locator(kind==='table' ? '.note-table-cell' : 'td[data-excel-row]');
      await cells.last().click();
      await k.press('ArrowDown');
      await expect(editor).toBeFocused();
      await k.type('below');
      await cells.first().click();
      await k.press('ArrowUp');
      await expect(editor).toBeFocused();
      await k.type('above');
      await expect.poll(read).toMatch(/^above\n[\s\S]*\nbelow$/);
      await expect(editor.locator('[data-excel-slot]')).not.toContainText(/above|below/);
    }
  });
});
