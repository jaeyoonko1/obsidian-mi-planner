import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { expect, test } from './harness';
import { main, nav, note, openNote, tick } from './auroraHarness';
import { boardUI, child, isolatedBoards, journal, linkedMarker, read, shared } from './wp24-boardHelpers';

const sizes = [{width:1440,height:900},{width:1040,height:800},{width:810,height:620}];
const nextDay = 'MI/일지/2026/2026-12-16.md';
const dayText='---\nmi_type: journal\nmi_id: jr/2026-12-16\n---\n합성 점검';
const title = '합성 점검 결과와 변경 내역 확인 '.repeat(5);

for (const theme of ['light','dark'] as const) {
  test('좁은 구조와 주간 일지 · 선택한 글에 링크 넣기 · '+theme,async ({},info)=>{
    const linkSelection = theme === 'light';
    await isolatedBoards(info,async (page,vault)=>{
      const shot = async (screen:string)=>{
        const {width,height}=page.viewportSize()!;
        await tick(page);
        await page.screenshot({scale:'css',path:join(repo,'qa/screens/WP-94',screen+'-'+theme+'-'+width+'x'+height+'.png')});
      };
      await openNote(page);
      const line=main(page).locator('.mi-note .le-t').filter({hasText:linkedMarker}).last();
      const palette=page.locator('.mi-palette:visible');
      const before=await read(vault,note);
      await line.click();
      await page.keyboard.press('Home');
      await page.keyboard.press('Shift+End');
      await expect.poll(()=>page.evaluate(()=>getSelection()?.toString())).toBe(linkedMarker);
      await page.keyboard.press('Control+k');
      if (linkSelection) {
        await expect(line.locator('[data-link]')).toHaveText(linkedMarker);
        await expect.poll(()=>read(vault,note)).toContain('[['+linkedMarker+']]');
        await page.keyboard.press('Control+z');
        await expect.poll(()=>read(vault,note)).toBe(before);
        await line.click();
        await page.keyboard.press('Control+k');
      }
      await expect(palette).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(palette).toBeHidden();
      const ui=boardUI(page);
      await ui.structure();
      await expect(ui.rows).toHaveCount(21);
      await page.keyboard.press('Control+k');
      await palette.locator('input').fill(shared);
      await expect(palette.locator('.pi.on')).toContainText(shared);
      await page.keyboard.press('Control+Enter');
      const row=ui.row(shared);
      await expect(row).toBeFocused();
      await expect(row.locator('.mi-structure-title')).toHaveAttribute('title',/01차$/);
      for (const size of sizes) {
        await page.setViewportSize(size);
        await tick(page);
        await expect(row).toBeInViewport();
        if (size.width===810) {
          await expect(row.locator('.cpath')).toBeHidden();
          await ui.tree.locator('.st').focus();
          await page.keyboard.press('ArrowDown');
          await expect(ui.row(child)).toHaveClass(/\bcur\b/);
          const current=ui.tree.locator('.str.cur .mi-structure-title');
          await expect(ui.tree.locator('[role=tooltip]:visible')).toHaveText(await current.innerText());
        }
        await shot('structure');
      }

      await page.setViewportSize(sizes[0]);
      await nav(page).locator('[data-nav=today]').click();
      const view=main(page).locator('.mi-jr');
      await view.locator('[data-jr-view=week]').click();
      const sheet=view.locator('.jr-days:not(.mi-ghost)[data-layout=week]');
      await expect(sheet.locator('.jr-day:visible')).toHaveCount(7);
      for (const size of sizes) {
        await page.setViewportSize(size);
        await tick(page);
        if (size.width===810) {
          await expect(sheet).toHaveCSS('flex-direction','column');
          await expect(sheet.locator('.selected .le')).toBeInViewport();
          expect(await sheet.locator('.selected .le').evaluate(el=>el.clientWidth)).toBeGreaterThan(600);
        }
        await shot('week');
      }
      const day=(date:string)=>sheet.locator('[data-day="2026-12-'+date+'"]');
      const selected=day('16').locator('.le');
      await selected.click();
      await page.keyboard.press('Control+Home');
      await page.keyboard.press('ArrowUp');
      await expect(day('15').locator('.le')).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(selected).toBeFocused();
      await page.keyboard.press('Control+Home');
      await page.keyboard.press('Shift+End');
      await page.keyboard.press('Control+k');
      if (linkSelection) {
        await expect.poll(()=>read(vault,nextDay)).toContain('[[합성 점검]]');
        await page.keyboard.press('Control+z');
        await expect.poll(()=>read(vault,nextDay)).toBe(dayText);
      } else {
        await expect(palette).toBeVisible();
        await page.keyboard.press('Escape');
        expect(await read(vault,nextDay)).toBe(dayText);
      }
      await expect(day('15').locator('.le-m .jr-check [data-status=done]').first()).toBeVisible();
      const original=await read(vault,journal);
      const source=day('15').locator('.le-l:has(.tchip[data-issue="'+child+'"]) > .le-m');
      await source.scrollIntoViewIfNeeded();
      const from=(await source.boundingBox())!, to=(await day('16').locator('.jr-day-head').boundingBox())!;
      await page.mouse.move(from.x+from.width/2,from.y+from.height/2);
      await page.mouse.down();
      await page.mouse.move(from.x+30,from.y+14,{steps:3});
      await page.mouse.move(to.x+30,to.y+10,{steps:8});
      await shot('week-drag');
      await page.mouse.up();
      await expect.poll(()=>read(vault,nextDay)).toContain('[['+child+']]');
      await expect.poll(()=>read(vault,journal)).not.toContain('[['+child+']]');
      await view.locator('.toast.show button').first().click();
      await expect.poll(()=>read(vault,journal)).toBe(original);
      await expect.poll(()=>read(vault,nextDay)).toBe(dayText);
    },{theme,seed:async vault=>{
      const settings='.obsidian/plugins/mi-planner/data.json';
      await writeFile(join(vault,settings),JSON.stringify({...JSON.parse(await read(vault,settings)),linkSelection,updateCheck:false}));
      await writeFile(join(vault,nextDay),dayText);
      for (const [id,suffix] of [[shared,'01차'],[child,'02차']]) {
        const path='MI/이슈/'+id+'.md';
        await writeFile(join(vault,path),(await read(vault,path)).replace(/^title: .*$/m,'title: "'+title+suffix+'"'));
      }
    }});
  });
}
