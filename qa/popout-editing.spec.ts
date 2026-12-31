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
