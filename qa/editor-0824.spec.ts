import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { desktop, note, openNote, tick } from './auroraHarness';
import { expect, test } from './harness';

const table = ['```mi-excel-table', JSON.stringify({
  version:1, id:'11111111-1111-4111-8111-111111111111', columns:['c1','c2'],
  rows:[{id:'r1',cells:['2026-12-30','12.5%'].map(displayText => ({displayText,value:null}))}],
},null,2), '```'].join('\n');

for (const theme of ['light','dark'] as const) {
  test('편집기 · 서식 기호와 Excel 표 복사 · '+theme, async ({},info) => {
    await desktop(info,async (page,vault) => {
      const file = join(vault,note);
      const read = () => readFile(file,'utf8');
      const header = (await read()).match(/^---[\s\S]*?\n---\n/)![0];
      const source = header+'a==b 비교 **글**\n~금 까지 **회의**\n- **일정** *확인*\n\n'+table+'\n\n끝\n';
      await writeFile(file,source);
      await openNote(page);
      const editor = page.locator('.mi-note .le:visible').filter({hasText:'a==b'});
      const tables = editor.locator('[data-excel-id]');
      await expect(tables).toHaveCount(1);
      for (const [words,key,tag] of [['a==b 비교 글','Control+Alt+h','mark'],['~금 까지 회의','Control+Shift+x','s']]) {
        const line = editor.locator('.le-t').filter({hasText:words});
        await line.click();
        await page.keyboard.press('Home');
        await page.keyboard.press('Shift+End');
        await page.keyboard.press(key);
        await expect(line.locator(tag).first()).toBeVisible();
        await expect(line).toHaveText(words);
        await page.keyboard.press(key);
        await expect(line.locator(tag)).toHaveCount(0);
        await expect(line).toHaveText(words);
      }
      await editor.locator('.le-t').filter({hasText:'끝'}).click();
      await page.keyboard.press('Control+a');
      const data = await page.evaluateHandle(() => {
        const clipboardData = new DataTransfer();
        document.activeElement!.dispatchEvent(new ClipboardEvent('copy',{clipboardData,bubbles:true,cancelable:true}));
        return clipboardData;
      });
      const html = await data.evaluate(d => d.getData('text/html'));
      for (const tag of ['<table','<b>','<i>','<li>']) expect(html).toContain(tag);
      await page.keyboard.press('Control+End');
      await page.keyboard.press('Enter');
      await expect.poll(read).toMatch(/끝\n\n$/);
      const before = await read();
      await data.evaluate(clipboardData => {
        document.activeElement!.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
      });
      await expect(tables).toHaveCount(2);
      const ids = await tables.evaluateAll(nodes => nodes.map(el => el.getAttribute('data-excel-id')));
      expect(new Set(ids).size).toBe(2);
      await expect.poll(async () => (await read()).match(/mi-excel-table/g)?.length).toBe(2);
      for (const [width,height] of [[1440,900],[1040,800]]) {
        await page.setViewportSize({width,height});
        await tick(page);
        await page.screenshot({path:join(repo,'qa/screens/WP-89',`editor-0824-${theme}-${width}x${height}.png`)});
      }
      await page.keyboard.press('Control+z');
      await expect(tables).toHaveCount(1);
      await expect.poll(read).toBe(before);
    },theme);
  });
}
