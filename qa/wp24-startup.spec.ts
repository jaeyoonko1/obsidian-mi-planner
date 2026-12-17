import { desktop, main, nav } from './auroraHarness';
import { expect, test } from './harness';

test('WP-24 startup · keep the trust settings window open', async ({}, info) => {
  await desktop(info, async page => {
    await nav(page).locator('[data-nav=structure]').click();
    await expect(main(page).locator('[data-issue="T-0509"]').first()).toBeVisible();
  }, 'dark', 'compact', { settingsAction: 'keep-open' });
});

test('WP-24 startup · close trust settings with MI disabled', async ({}, info) => {
  await desktop(info, async page => {
    await expect(nav(page)).toHaveCount(0);
  }, 'dark', 'compact', { disablePlugin: true, settingsAction: 'page-close' });
});

test('WP-24 startup · keep trust settings open with MI disabled', async ({}, info) => {
  await desktop(info, async page => {
    await expect(nav(page)).toHaveCount(0);
  }, 'dark', 'compact', { disablePlugin: true, settingsAction: 'keep-open' });
});

test('WP-24 startup · close trust settings from its renderer with MI disabled', async ({}, info) => {
  await desktop(info, async page => {
    await expect(nav(page)).toHaveCount(0);
  }, 'dark', 'compact', { disablePlugin: true, settingsAction: 'window-close' });
});

test('WP-24 startup · close trust settings without explicit foregrounding and with MI disabled', async ({}, info) => {
  await desktop(info, async page => {
    await expect(nav(page)).toHaveCount(0);
  }, 'dark', 'compact', { disablePlugin: true, skipBringToFront: true });
});
