import { join } from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { desktop, note, openNote } from './auroraHarness';
import { expect, openInspectorDock, test } from './harness';
import { boardUI, child, isolatedBoards, personalParent, read } from './wp24-boardHelpers';

declare global { interface Window { app?: any } }

test('Structure · the detail opened from search stays after its title is saved',async({},info)=>{
  await isolatedBoards(info,async(page,vault)=>{
    const ui=boardUI(page);
    await ui.structure();
    await openInspectorDock(page);
    await ui.pick(personalParent);
    for (const id of [child,'T-0501','T-0502']) {
      await page.keyboard.press('Control+k');
      await page.locator('.mi-palette input, .palette input').first().fill(id);
      await expect(page.locator('[role=option]').filter({hasText:id}).first()).toBeVisible();
      await page.keyboard.press('Enter');
      const field=page.locator('.mi-peek [data-input=title]:visible, #insp [data-input=title]:visible').first();
      await expect(field).toBeVisible();
      await field.fill(id+' 고친 제목');
      await field.press('Enter');
      await expect.poll(()=>read(vault,'MI/이슈/'+id+'.md')).toContain(id+' 고친 제목');
      await page.waitForTimeout(500);
      await expect(field).toHaveValue(id+' 고친 제목');
      await page.keyboard.press('Escape');
      await ui.tree.locator('.str').first().focus().catch(()=>undefined);
    }
  });
});

test('Popout · a closed window leaves no listener behind, and a linked HTML file opens',async({},info)=>{
  await desktop(info,async(p,vault)=>{
    await mkdir(join(vault,'MI/첨부'),{recursive:true});
    const errors:string[]=[];
    // Chromium reports 'illegal access' without a stack when a window goes away; it names no code of ours.
    p.on('pageerror',error=>{ if (error.message!=='illegal access') errors.push(error.message); });
    await p.exposeFunction('miError',(text:string)=>errors.push(text));
    await p.evaluate(()=>{
      const send=(error:any)=>(window as any).miError(String(error?.stack ?? error));
      window.addEventListener('error',event=>send(event.error ?? event.message));
      window.addEventListener('unhandledrejection',event=>send(event.reason));
    });
    const file=join(vault,note);
    const header=(await readFile(file,'utf8')).match(/^---[\s\S]*?\n---\n/)![0];
    await writeFile(join(vault,'MI/첨부/보고.html'),'<!doctype html><title>보고</title><p>HTML 본문</p>');
    await writeFile(file,header+'첫째 줄 [[MI/첨부/보고.html]]\n');
    for (let i=0;i<3;i++) {
      await openNote(p);
      const opened=p.context().waitForEvent('page');
      await p.evaluate(()=>{ const {workspace}=window.app; workspace.moveLeafToPopout(workspace.getMostRecentLeaf(workspace.rootSplit)); });
      const w=await opened;
      await expect(w.locator('.le:visible').filter({hasText:'첫째 줄'})).toBeVisible();
      await w.locator('.le:visible').filter({hasText:'첫째 줄'}).click();
      await w.keyboard.press('End');
      await w.keyboard.type(' 끝');
      await p.evaluate(()=>window.app.workspace.iterateAllLeaves((leaf:any)=>{ const win=leaf.view.containerEl.ownerDocument.defaultView; if (win!==window) win.close(); }));
      await p.waitForTimeout(500);
      await writeFile(file,header+'첫째 줄 '+i+' [[MI/첨부/보고.html]]\n');
      await p.waitForTimeout(700);
    }
    await p.keyboard.press('Control+k'); await p.keyboard.press('Escape');
    expect(errors).toEqual([]);
    await openNote(p);
    // Until 0.8.27 an attached HTML file opened outside Obsidian. Since 0.8.28 it opens in the app.
    await p.evaluate(()=>{ const w=window as any; w.__opened=[]; w.require('electron').shell.openPath=async (path:string)=>{ w.__opened.push(path); return ''; }; });
    await p.locator('.le:visible .wl').filter({hasText:'보고'}).click({modifiers:['Control']});
    await expect.poll(()=>p.evaluate(()=>{
      const leaf=window.app.workspace.getMostRecentLeaf(window.app.workspace.rootSplit);
      return leaf?.getViewState().type+' '+leaf?.getViewState().state?.file;
    })).toBe('mi-html-file MI/첨부/보고.html');
    expect(await p.evaluate(()=>(window as any).__opened.length)).toBe(0);
  });
});
