import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { main, nav, tick } from './auroraHarness';
import { expect, test } from './harness';
import { isolatedBoards, read } from './wp24-boardHelpers';

for (const theme of ['light','dark'] as const) {
  test('느린 새 노트 · 입력 유지와 커서 복원 · '+theme,async ({},info)=>{
    await isolatedBoards(info,async (page,vault)=>{
      await nav(page).locator('[data-action=newnote]').click();
      const title=main(page).locator('[data-note-title]');
      await expect(title).toBeFocused();
      const name='합성 입력 확인';
      await title.fill(name);
      // Pause only the synthetic rename. Keep the dialog open across editor registration.
      await page.evaluate(()=>{
        const fm=window.app!.fileManager;
        const rename=fm.renameFile;
        let resume:()=>void;
        const gate=new Promise<void>(resolve=>{resume=resolve;});
        fm.renameFile=async (file,to)=>{
          if (to.endsWith('/합성 입력 확인.md')) await gate;
          return rename.call(fm,file,to);
        };
        (window as any).releaseRename=()=>{fm.renameFile=rename;resume();};
      });
      const field=page.locator('textarea.mi-note-start');
      const dialog=page.getByRole('dialog',{name:'입력한 글을 버릴까요?'});
      try {
        await title.press('Enter');
        await expect(field).toBeFocused();
        await page.keyboard.insertText('첫 줄\n가다');
        await field.press('ArrowLeft');
        await expect(field).toHaveClass(/mi-first-recovery/);
        await expect(field).toBeEditable();
        await field.press('Escape');
        await expect(dialog).toHaveCount(1);
        for (const [width,height] of [[1440,900],[1040,800]]) {
          await page.setViewportSize({width,height});
          await tick(page);
          await expect(dialog).toBeInViewport();
          await expect(field).toHaveValue('첫 줄\n가다');
          await page.screenshot({path:join(repo,'qa/screens/WP-90','new-note-'+theme+'-'+width+'x'+height+'.png')});
        }
      } finally {
        await page.evaluate(()=>(window as any).releaseRename());
      }
      await expect.poll(()=>page.evaluate(()=>window.app!.workspace.getActiveFile()?.path)).toMatch(/합성 입력 확인\.md$/);
      const path=await page.evaluate(()=>window.app!.workspace.getActiveFile()!.path);
      await expect(field).toHaveValue('첫 줄\n가다');
      await dialog.getByRole('button',{name:'취소',exact:true}).click();
      const body=main(page).locator('.mi-note .le').first();
      await expect(body).toBeFocused();
      await expect(field).toHaveCount(0);
      await page.keyboard.insertText('나');
      await expect(body.locator('.le-t')).toHaveText(['첫 줄','가나다']);
      await expect.poll(async()=> (await read(vault,path)).replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/,'').trimEnd())
        .toMatch(/^첫 줄\r?\n가나다$/);
    },{theme});
  });
}
