import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { desktop, issued, main, nav, openNote, tick } from './auroraHarness';
import { expect, test } from './harness';

// Set MI_README_SCREENSHOTS=1 to refresh tracked images during release preparation.
test.skip(process.env.MI_README_SCREENSHOTS !== '1', 'Release screenshots only');

for (const theme of ['dark', 'light']) {
  test('README screenshots · ' + theme, async ({}, info) => {
    await desktop(info, async p => {
      const capture = async (name: string) => {
        await p.mouse.move(1040, 18); // empty tab-strip area: no tooltip, no hover fill
        await p.waitForTimeout(400);
        await expect(p.locator('.notice:visible')).toHaveCount(0);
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
        return;
      }
      await sidebar.locator('[data-nav=week]').click();
      await expect(main(p).locator('.day.today')).toBeVisible();
      await capture('07-주간-다크');

      await sidebar.locator('[data-nav=structure]').click();
      await main(p).locator('[data-issue="T-0509"] button.no').first().click();
      await expect(issued(p)).toBeVisible();
      await capture('02-구조-다크');

      await openNote(p);
      await capture('04-노트-다크');

      await sidebar.getByText('R12A', { exact: true }).click();
      await main(p).locator('.grr[data-step="S-28JT97"] .c-name').click();
      await expect(p.locator('.mi-native-inspector:visible')).toContainText('300010');
      await capture('03-제품Plan-다크');
    }, theme, 'compact');
  });
}
