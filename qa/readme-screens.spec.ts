import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { desktop, issued, main, nav, openNote, tick } from './auroraHarness';
import { openInspectorDock, expect, test } from './harness';

// Set MI_README_SCREENSHOTS=1 to refresh tracked images during release preparation.
test.skip(process.env.MI_README_SCREENSHOTS !== '1', 'Release screenshots only');

for (const theme of ['dark', 'light']) {
  test('README screenshots · ' + theme, async ({}, info) => {
    await desktop(info, async p => {
      const capture = async (name: string) => {
        const tabStrip = p.locator('.mod-root .workspace-tab-header-container:visible').first();
        const parking = await tabStrip.evaluate(strip => {
          const rect = strip.getBoundingClientRect();
          const y = Math.floor(rect.top + rect.height / 2);
          for (let x = Math.floor(rect.right) - 8; x > rect.left; x -= 8) {
            const hit = document.elementFromPoint(x, y);
            if (hit === strip || hit?.matches('.workspace-tab-header-container-inner, .workspace-tab-header-spacer')) {
              return { x, y };
            }
          }
          throw new Error('No empty space in the tab strip');
        });
        await p.mouse.move(parking.x, parking.y);
        await p.waitForTimeout(400);
        await expect(p.locator('.notice:visible, .tooltip:visible, [role=tooltip]:visible')).toHaveCount(0);
        await tick(p);
        await p.screenshot({
          path: join(repo, 'design/screens', name + '.png'),
          animations: 'disabled', scale: 'css',
        });
      };
      const sidebar = nav(p);
      const product = sidebar.locator('[data-toggle]').filter({ hasText: 'DEMO-HBM12' });
      if (await product.getAttribute('aria-expanded') === 'false') await product.click();
      await expect(sidebar.getByText('R12A', { exact: true })).toBeVisible();
      if (theme === 'light') {
        await capture('05-오늘-라이트');

        await sidebar.locator('[data-nav=issues]').click();
        const search = main(p).locator('.mi-issues');
        await expect(search.locator('tr[data-issue]').first()).toBeVisible();
        await search.getByRole('button', { name: '고급', exact: true }).click();
        const query = search.getByRole('textbox', { name: '고급 조건식' });
        await query.fill('status IN (todo, doing) AND due >= startOfWeek() ORDER BY due ASC');
        await search.getByRole('button', { name: '적용', exact: true }).click();
        await expect(search.locator('tr[data-issue]').first()).toBeVisible();
        await p.evaluate(() => {
          const { leftSplit, rightSplit } = window.app!.workspace;
          leftSplit.collapse();
          rightSplit.collapse();
          // Fit all issue columns at the same 1440×900 capture size.
          const { webFrame } = window.require('electron') as unknown as {
            webFrame: { setZoomFactor(factor: number): void };
          };
          webFrame.setZoomFactor(0.9);
        });
        await expect.poll(() => search.locator('.mi-issues-scroll').evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
        await capture('09-이슈검색-라이트');
        return;
      }
      await sidebar.locator('[data-nav=week]').click();
      await expect(main(p).locator('.day.today')).toBeVisible();
      await capture('07-주간-다크');

      await sidebar.locator('[data-nav=structure]').click();
      for (const issue of ['T-0506', 'T-0507']) {
        await main(p).locator(`[data-issue="${issue}"] button[aria-expanded="true"]`).click();
      }
      await main(p).locator('.str[data-issue="T-0509"] .lvi').click();
      await openInspectorDock(p);
      await expect(issued(p)).toBeVisible();
      await capture('02-구조-다크');

      await openNote(p);
      await sidebar.locator('[data-nav=today]').scrollIntoViewIfNeeded();
      await capture('04-노트-다크');

      await sidebar.getByText('R12A', { exact: true }).click();
      await main(p).locator('.grr[data-step="S-28JT97"] .c-name').click();
      await expect(p.locator('.mi-native-inspector:visible')).toContainText('300010');
      await sidebar.locator('[data-nav=today]').scrollIntoViewIfNeeded();
      await capture('03-제품Plan-다크');

      await sidebar.locator('[data-nav=kanban]').click();
      await expect(main(p).locator('.mi-kanban [data-kb-card]').first()).toBeVisible();
      await p.evaluate(() => window.app!.workspace.rightSplit.collapse());
      await capture('08-칸반-다크');
    }, theme, 'compact');
  });
}
