import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { repo } from '../tools/vault-fixtures.mjs';
import { expect, test } from './harness';
import { main, nav, openNote, tick } from './auroraHarness';
import { child, isolatedBoards, journal, linkedMarker, read, restartBoards, statePath } from './wp24-boardHelpers';

const search = (page:Page) => main(page).locator('.mi-issues .mi-filter-basic input[type=search]');
const mine = (page:Page) => main(page).locator('.mi-kanban [data-quick="0"]');
const destination = 'MI/일지/2026/2026-12-20.md';
const issuePath = 'MI/이슈/' + child + '.md';
async function readDay(vault:string) {
  try { return await read(vault,destination); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

for (const theme of ['light','dark'] as const) {
  test('검색과 칸반 복원 · 찾기 · 주간 이동과 되돌리기 · ' + theme, async ({},info)=>{
    await isolatedBoards(info,async (page,vault)=>{
      const capture = async (screen:string)=>{
        await tick(page);
        const size = page.viewportSize()!;
        await page.screenshot({path:join(repo,'qa/screens/WP-89',screen+'-'+theme+'-'+size.width+'x'+size.height+'.png')});
      };
      await page.setViewportSize({width:1440,height:900});
      await openNote(page);
      const editor = main(page).locator('.mi-note .le').filter({hasText:linkedMarker});
      await editor.focus();
      await page.keyboard.press('Control+f');
      await page.locator('.mi-find:visible input').first().fill(linkedMarker);
      await page.waitForFunction(()=> (CSS as any).highlights.get('mi-current')?.size === 1);
      await page.keyboard.press('Enter');
      await tick(page);
      const match = editor.locator('.le-t').filter({hasText:linkedMarker}).last();
      const top = await match.evaluate(e=>e.getBoundingClientRect().top);
      await page.keyboard.press('Escape');
      await expect(editor).toBeFocused();
      await expect.poll(()=>match.evaluate(e=>e.contains(getSelection()?.anchorNode ?? null))).toBe(true);
      expect(Math.abs((await match.evaluate(e=>e.getBoundingClientRect().top))-top)).toBeLessThan(2);

      await nav(page).locator('[data-nav=issues]').click();
      await search(page).fill(child);
      await main(page).locator('[data-issue-sort=title]').click();
      await expect(main(page).locator('[data-issue-head=title]')).toHaveAttribute('aria-sort','ascending');
      await main(page).locator('[data-if=library]').click();
      await expect(page.getByRole('dialog',{name:'필터 불러오기'})).toBeVisible();
      await capture('filters');
      await page.keyboard.press('Escape');
      await nav(page).locator('[data-nav=kanban]').click();
      await mine(page).click();
      await expect(main(page).locator('[data-kb-card]')).toHaveCount(1);
      const card = main(page).locator('[data-kb-card="'+child+'"]');
      await card.locator('[data-kb-field=key]').focus();
      await page.keyboard.press('Alt+1');
      const view = main(page).locator('.mi-jr');
      await expect(view).toHaveAttribute('data-view','day');
      await view.locator('[data-jr-view=week]').click();
      const sheet = view.locator('.jr-days:not(.mi-ghost)[data-layout=week]');
      await expect(sheet.locator('.jr-day.selected .le')).toBeFocused();
      await expect(sheet.locator('.jr-day[data-day]:visible')).toHaveCount(7);
      for (const width of [1440,1366,1040]) {
        await page.setViewportSize({width,height:width===1040 ? 800 : 900});
        await tick(page);
        if (width >= 1366) await expect.poll(()=>sheet.evaluate(el=>{
          const days = [...el.querySelectorAll('.jr-day[data-day]')].map(day=>day.getBoundingClientRect());
          const box = el.getBoundingClientRect();
          return days.every(d=>d.left>=box.left-1 && d.right<=box.right+1 && Math.abs(d.top-days[0].top)<1) &&
            el.scrollWidth<=el.clientWidth+1;
        })).toBe(true);
        await capture('week');
      }
      await page.setViewportSize({width:725,height:800});
      await expect(page.locator('.workspace-leaf-content[data-type=mi-nav]:visible')).toHaveCount(0);
      await page.setViewportSize({width:1440,height:900});
      await expect(page.locator('.workspace-leaf-content[data-type=mi-nav]')).toBeVisible();

      const before = await read(vault,journal);
      const issue = await read(vault,issuePath);
      expect(await readDay(vault)).toBeNull();
      const source = sheet.locator('[data-day="2026-12-15"] .le-l:has(.tchip[data-issue="'+child+'"]) > .le-m');
      await source.dragTo(sheet.locator('[data-day="2026-12-20"] .jr-day-head'));
      await expect.poll(()=>readDay(vault)).toContain('[['+child+']]');
      await expect.poll(()=>read(vault,journal)).not.toContain('[['+child+']]');
      // While the offer is visible Ctrl+Z can invoke its button instead of scoped history.
      await expect(view.locator('.toast.show')).toBeHidden({timeout:10000});
      await sheet.locator('[data-day="2026-12-15"] .le').focus();
      await page.keyboard.press('Control+z');
      await expect.poll(()=>readDay(vault)).toBeNull();
      await expect.poll(()=>read(vault,journal)).toBe(before);
      await expect.poll(()=>read(vault,issuePath)).toBe(issue);
      await nav(page).locator('[data-nav=issues]').click();
      await expect(search(page)).toHaveValue(child);
      await expect.poll(async()=>JSON.parse(await read(vault,statePath))).toMatchObject({
        issuesView:{ref:expect.stringContaining(child)},kanbanView:{quick:[0]},
      });
      await restartBoards(page,vault,info,async restarted=>{
        await nav(restarted).locator('[data-nav=issues]').click();
        await expect(search(restarted)).toHaveValue(child);
        await expect(main(restarted).locator('[data-issue-head=title]')).toHaveAttribute('aria-sort','ascending');
        await nav(restarted).locator('[data-nav=kanban]').click();
        await expect(mine(restarted)).toHaveAttribute('aria-pressed','true');
        await main(restarted).locator('[data-if=reset]').first().click();
        await expect(mine(restarted)).toHaveAttribute('aria-pressed','false');
      });
    },{theme,seed:async vault=>{
      const text = await read(vault,issuePath);
      await writeFile(join(vault,issuePath),text.replace(/^planned:/m,'assignee: "나"\nplanned:'));
    }});
  });
}
