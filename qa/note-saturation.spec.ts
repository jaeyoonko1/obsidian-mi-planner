import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { expect, test } from './harness';
import { main, nav, note, openNote, tick } from './auroraHarness';
import { isolatedBoards, read, statePath } from './wp24-boardHelpers';

const iconKey = 'noteIcon:N-0001', satKey = 'noteSaturation:N-0001';
const marker = '[data-note-icon="N-0001"]';
const icon = {shape:'microscope',color:'teal'};
const state = async (vault:string) => JSON.parse(await read(vault,statePath));

for (const theme of ['light','dark'] as const) {
  test('노트 아이콘 채도 · 미리보기, 저장과 되돌리기 · ' + theme, async ({},info) => {
    await isolatedBoards(info,async (page,vault)=>{
      const original = await read(vault,note);
      await openNote(page);
      const anchor = main(page).locator('[data-choose-icon]');
      const row = nav(page).locator('.tr '+marker);
      const tab = page.locator('.workspace-tab-header.is-active '+marker).first();
      const picker = page.locator('.mi-icon-picker:popover-open');
      const slider = picker.getByRole('slider',{name:'채도'});
      const preview = picker.locator('[data-preview] span');
      await anchor.click();
      await expect(slider).toHaveAttribute('aria-valuetext','100%');
      await expect(picker.locator('button[data-color]')).toHaveCount(12);
      const box = (await slider.boundingBox())!;
      await page.mouse.move(box.x+box.width*2/3,box.y+box.height/2);
      await page.mouse.down();
      await page.mouse.move(box.x+box.width*.25,box.y+box.height/2,{steps:8});
      const value = await slider.inputValue();
      expect(Number(value)).toBeLessThan(60);
      for (const el of [preview,row]) await expect(el).toHaveAttribute('data-saturation',value);
      expect((await state(vault))[satKey]).toBeUndefined();
      await page.mouse.up();
      await expect.poll(async ()=>(await state(vault))[satKey]).toBe(Number(value));
      expect((await state(vault))[iconKey]).toEqual(icon);
      await expect(tab).toHaveAttribute('data-saturation',value);
      await slider.press('Escape');
      await expect(anchor).toBeFocused();
      await page.locator('.mi-undo-toast:visible').getByRole('button',{name:'되돌리기'}).click();
      await expect(row).toHaveAttribute('data-saturation','100');
      expect((await state(vault))[satKey]).toBeUndefined();
      for (const [width,height] of [[1440,900],[1040,800]]) {
        await page.setViewportSize({width,height});
        await anchor.click();
        await slider.press('Home');
        await slider.press('ArrowRight');
        await expect(slider).toHaveAttribute('aria-valuetext','1%');
        await expect.poll(async ()=>(await state(vault))[satKey]).toBe(1);
        await expect(row).toHaveAttribute('data-saturation','1');
        await expect(picker).toBeInViewport({ratio:1});
        await tick(page);
        const png = await page.screenshot({scale:'css',path:join(repo,'qa/screens/WP-88',
          'note-saturation-'+theme+'-'+width+'x'+height+'.png')});
        expect([png.readUInt32BE(16),png.readUInt32BE(20)]).toEqual([width,height]);
        await picker.getByRole('button',{name:'기본',exact:true}).click();
        await expect.poll(async ()=>(await state(vault))[satKey]).toBeUndefined();
        await expect(row).toHaveAttribute('data-saturation','100');
        await slider.press('Escape');
      }
      await anchor.click();
      await slider.press('End');
      await expect.poll(async ()=>(await state(vault))[satKey]).toBe(150);
      await slider.press('Escape');
      await page.keyboard.press('Control+k');
      const palette = page.locator('.mi-palette:visible');
      await palette.locator('input').fill('N-0001');
      await expect(palette.locator(marker).first()).toHaveAttribute('data-saturation','150');
      await page.keyboard.press('Escape');
      expect(await read(vault,note)).toBe(original);
    },{theme,seed:async vault=>{
      await writeFile(join(vault,statePath),JSON.stringify({...await state(vault),[iconKey]:icon}));
    }});
  });
}
