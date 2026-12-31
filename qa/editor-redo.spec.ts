import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { desktop, main, note, openNote, tick } from './auroraHarness';
import { expect, test } from './harness';

for (const theme of ['light','dark'] as const) {
  test('편집 · 줄 끝과 인용 해제 · '+theme,async({},info)=>{
    await desktop(info,async(page,vault)=>{
      const errors:string[]=[];
      page.on('pageerror',error=>errors.push(error.message));
      const file=join(vault,note);
      const read=()=>readFile(file,'utf8');
      const header=(await read()).match(/^---[\s\S]*?\n---\n/)![0];
      const body='첫 줄\n가운데\n> 인용\n\n다음 줄\n';
      await writeFile(file,header+body);
      await openNote(page);
      const rows=main(page).locator('.mi-note .le-t:visible');
      await expect(rows.first()).toHaveText('첫 줄');
      await rows.first().dblclick({position:{x:200,y:8}});
      await page.keyboard.type('Z');
      await expect.poll(read).toBe(header+body.replace('첫 줄','첫 줄Z'));
      await page.keyboard.press('Control+z');
      await expect.poll(read).toBe(header+body);
      await rows.filter({hasText:'인용'}).click();
      await page.keyboard.press('Home');
      await page.keyboard.press('Backspace');
      await expect(rows).toHaveText(['첫 줄','가운데','인용','','다음 줄']);
      await expect.poll(read).toBe(header+body.replace('> ',''));
      for (const [width,height] of [[1440,900],[1040,800]]) {
        await page.setViewportSize({width,height});
        await expect(rows.last()).toBeInViewport();
        await tick(page);
        await page.screenshot({path:join(repo,'qa/screens/WP-90',`editor-redo-${theme}-${width}x${height}.png`)});
      }
      expect(errors).toEqual([]);
    },theme);
  });
}
