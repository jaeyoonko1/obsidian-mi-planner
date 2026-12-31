import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { nav } from './auroraHarness';
import { expect, test } from './harness';
import { boardUI, isolatedBoards } from './wp24-boardHelpers';

for (const theme of ['light','dark'] as const) {
  test('좁은 창 · 구조, Plan, 이슈 · '+theme, async ({},info) => {
    await isolatedBoards(info,async page=>{
      const ui=boardUI(page);
      for (const [width,height] of [[1440,900],[1040,800]]) {
        await page.setViewportSize({width,height});
        const shot=async (name:string)=>{
          await page.evaluate(async ()=>{
            await document.fonts.ready;
            await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
          });
          await page.screenshot({path:join(repo,'qa/screens/WP-89',name+'-'+theme+'-'+width+'x'+height+'.png'),scale:'css'});
        };
        await ui.structure();
        await expect(ui.rows.first()).toBeVisible();
        await shot('structure');
        const pane=await ui.tree.evaluate(el=>el.clientWidth);
        const count=pane<=460?2:pane<=600?3:pane<=760?4:pane<=920?6:7;
        await expect(ui.tree.locator('.sth > div:visible')).toHaveCount(count);
        await expect(ui.rows.first().locator(':scope > div:visible')).toHaveCount(count);

        await nav(page).locator('[data-plan]').filter({hasText:'R12A'}).first().click();
        const plan=page.locator('.mod-root .mi-plan:visible');
        await expect(plan.locator('.grr[data-step]').first()).toBeVisible();
        await shot('plan');
        if (await plan.evaluate(el=>el.clientWidth<=840)) {
          await expect(plan.locator('.grh .c-tool,.grr .c-tool,.mtx,.packmeta').filter({visible:true})).toHaveCount(0);
          await plan.locator('.grr[data-step] .c-meth').first().click();
          await page.keyboard.press('Tab');
          await expect(plan.locator('.c-ppid.act')).toBeVisible();
        }

        await nav(page).locator('[data-nav=issues]').click();
        const scroll=page.locator('.mod-root .mi-issues-scroll:visible');
        await expect(scroll.locator('tr[data-issue]').first()).toBeVisible();
        await shot('issues');
        if (width===1440) expect(await scroll.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
        expect(await scroll.locator('td :is([data-inline-field=due],[data-inline-field=status])')
          .evaluateAll(cells=>cells.length>0 && cells.every(cell=>cell.scrollWidth<=cell.clientWidth+1))).toBe(true);
      }
    },{theme});
  });
}
