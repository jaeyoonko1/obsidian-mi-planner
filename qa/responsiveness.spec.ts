import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { main, nav, note, tick } from './auroraHarness';
import { expect, test } from './harness';
import { isolatedBoards } from './wp24-boardHelpers';

const marker = '합성속도점검본문';
async function seed(vault: string) {
  const path = join(vault,note);
  const header = (await readFile(path,'utf8')).match(/^---\r?\n[\s\S]*?\r?\n---\r?\n/)![0];
  await writeFile(path,header + Array.from({length:220},(_,i)=>i===0 ? marker : '합성 문장 '+i).join('\n'));
}

for (const theme of ['light','dark'] as const) {
  for (const [width,height] of [[1440,900],[1040,800]]) {
    test('화면 전환과 저장 중 입력 · '+theme+' '+width,async ({},info)=>{
      await isolatedBoards(info,async (page,vault)=>{
        await page.setViewportSize({width,height});
        await expect(page.locator('body')).toHaveClass(new RegExp('theme-'+theme));
        const shot = async (name:string)=>{
          await tick(page);
          await page.screenshot({path:join(repo,'qa/screens/WP-89',name+'-'+theme+'-'+width+'x'+height+'.png')});
        };
        const go = async (kind:string,selector:string)=>{
          await nav(page).locator('[data-nav="'+kind+'"]').click();
          await expect(main(page).locator(selector).first()).toBeVisible();
        };
        await go('tasks','#tl2 [data-iss]');
        await go('today','[data-jr-view=day]');
        for (const mode of ['month','week','day']) {
          await main(page).locator('[data-jr-view='+mode+']').click();
          await expect(main(page).locator(mode==='month'?'.dn:visible':'.jr-day.selected .le:visible').first()).toBeVisible();
        }
        const editor = main(page).locator('.jr-day.selected .le:visible').first();
        const files = async ()=>(await readdir(join(vault,'MI/이슈'))).filter(name=>/^T-\d+\.md$/.test(name)).length;
        const before = await files();
        await editor.locator('.le-t').last().click();
        await page.keyboard.press('Control+End');
        await page.keyboard.press('Enter');
        await editor.evaluate(el=>{
          const data = new DataTransfer();
          data.setData('application/x-mi-lines',Array.from({length:5},(_,i)=>'합성연속 '+i).join('\n'));
          el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
        });
        const rows = editor.locator('.le-l').filter({hasText:'합성연속'});
        await expect(rows).toHaveCount(5);
        await rows.last().locator('.le-t').click();
        await page.keyboard.press('End');
        for (let i=0;i<5;i++) {
          if (i) await page.keyboard.press('ArrowUp');
          await page.keyboard.press('Control+Shift+Enter');
        }
        await page.keyboard.press('End');
        await page.keyboard.insertText('XYZ');
        await expect(rows.first().locator('.le-t')).toHaveText('합성연속 0XYZ');
        await expect(rows.locator('.tchip[data-issue]')).toHaveCount(5,{timeout:20000});
        await expect.poll(files).toBe(before+5);
        await shot('journal');
        await go('issues','tr[data-issue]');
        await go('structure','.str[data-issue]');
        await go('kanban','[data-kb-card]');
        const products = nav(page).locator('.mi-products');
        if (!await products.locator('[data-plan]').count()) await products.locator('[data-toggle]').first().click();
        await products.locator('[data-plan]').first().click();
        await expect(main(page).locator('#grb [data-step]').first()).toBeVisible();
        await page.keyboard.press('Control+k');
        const input = page.locator('.mi-palette:visible .pq input');
        await input.fill(marker);
        await input.press('Enter');
        const body = main(page).locator('.mi-note .le-t');
        await expect(body.last()).toHaveText('합성 문장 219');
        await body.last().click();
        await page.keyboard.press('End');
        await page.keyboard.type('abc');
        await expect(body.last()).toHaveText('합성 문장 219abc');
        await expect.poll(()=>readFile(join(vault,note),'utf8')).toContain('합성 문장 219abc');
        await shot('long-note');
        await nav(page).locator('[data-action=newnote]').click();
        const title = main(page).locator('[data-note-title]');
        await expect(title).toBeFocused();
        await title.fill('합성 새 노트');
        await title.press('Enter');
        await page.keyboard.insertText('첫 입력 123');
        await expect(body.first()).toHaveText('첫 입력 123');
        await expect(main(page).locator('.mi-note .le').first()).toBeFocused();
        await shot('new-note');
      },{theme,seed});
    });
  }
}
