import { join } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { desktop, note, openNote } from './auroraHarness';
import { expect, test } from './harness';

declare global { interface Window { app?: any } }

for (const moved of [true,false]) test('Popout · '+(moved ? 'typing goes on after the tab moves to a new window' : 'typing in a note opened in a new window'),async({},info)=>{
  await desktop(info,async(p,vault)=>{
    const file=join(vault,note);
    const header=(await readFile(file,'utf8')).match(/^---[\s\S]*?\n---\n/)![0];
    await writeFile(file,header+'첫째 줄\n둘째 줄\n');
    await openNote(p);
    await expect(p.locator('.le:visible').filter({hasText:'둘째 줄'})).toBeVisible();
    const opened=p.context().waitForEvent('page');
    await p.evaluate(({moved,note})=>{
      const {workspace,vault}=window.app;
      const source=workspace.getActiveViewOfType(Object)?.leaf ?? workspace.activeLeaf;
      if (moved) workspace.moveLeafToPopout(source);
      else {
        const leaf=workspace.openPopoutLeaf();
        void leaf.setViewState({...source.getViewState(),active:true});
      }
    },{moved,note});
    const w=await opened;
    const le=w.locator('.le:visible').filter({hasText:'둘째 줄'});
    await expect(le).toBeVisible();
    await w.bringToFront();
    // The system never focuses the off-screen test window, so tell Obsidian which window is active.
    await p.evaluate(()=>window.app.workspace.iterateAllLeaves((leaf:any)=>{
      const win=leaf.view.containerEl.ownerDocument.defaultView;
      if (win!==window) (window as any).activeWindow=win;
    }));
    await le.locator('.le-row,.le-t').filter({hasText:'둘째 줄'}).last().click();
    await w.keyboard.press('End');
    await w.keyboard.type(' 새 창');
    await w.keyboard.press('Enter');
    await w.keyboard.type('셋째 줄');
    await expect.poll(()=>readFile(file,'utf8')).toContain('둘째 줄 새 창\n셋째 줄');
    await w.keyboard.press('Shift+Home');
    await w.keyboard.press('Control+b');
    await expect.poll(()=>readFile(file,'utf8')).toContain('**셋째 줄**');
    await w.keyboard.press('Control+z');
    await expect.poll(()=>readFile(file,'utf8')).not.toContain('**셋째 줄**');
    await w.keyboard.press('Control+a');
    await w.keyboard.press('End');
    await w.keyboard.press('Enter');
    await w.keyboard.type('/표');
    await expect(w.locator('.menu:visible,[role=listbox]:visible').first()).toBeVisible();
    await w.screenshot({path:info.outputPath('popout.png')});
    expect(await readFile(file,'utf8')).toContain('첫째 줄\n둘째 줄');
  });
});

test('Popout · F2 renames an issue in Structure after the tab moves to a new window',async({},info)=>{
  await desktop(info,async(p,vault)=>{
    await p.locator('[data-nav=structure]:visible').click();
    await expect(p.locator('.mi-structure:visible [data-issue="T-0509"]')).toBeVisible();
    const opened=p.context().waitForEvent('page');
    await p.evaluate(()=>{ window.app.workspace.moveLeafToPopout(window.app.workspace.activeLeaf); });
    const w=await opened;
    const row=w.locator('.mi-structure:visible [data-issue="T-0509"]');
    await expect(row).toBeVisible();
    await w.bringToFront();
    await p.evaluate(()=>window.app.workspace.iterateAllLeaves((leaf:any)=>{
      const win=leaf.view.containerEl.ownerDocument.defaultView;
      if (win!==window) (window as any).activeWindow=win;
    }));
    await row.locator('[data-inline-field=title]').click();
    await w.keyboard.press('F2');
    const input=row.locator('[data-inline-input=title]');
    await expect(input).toBeFocused();
    await input.fill('새 창에서 바꾼 제목');
    await w.keyboard.press('Enter');
    await expect.poll(()=>readFile(join(vault,'MI/이슈/T-0509.md'),'utf8')).toContain('새 창에서 바꾼 제목');
    await w.screenshot({path:info.outputPath('popout-structure.png')});
  });
});
