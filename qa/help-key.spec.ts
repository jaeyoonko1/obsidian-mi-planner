import { desktop, main, nav } from './auroraHarness';
import { expect, test } from './harness';

test('? 도움말은 모든 화면에서 열리고 쓰는 중에는 글자로 남는다', async ({}, info) => {
  test.setTimeout(120000);
  await desktop(info, async p => {
    const help = p.locator('.modal:visible, dialog[open]:visible').filter({ hasText: '단축키' });
    for (const screen of ['today', 'tasks', 'issues', 'kanban', 'structure', 'evaluation', 'plan']) {
      if (screen === 'plan') await nav(p).getByText('R12A', { exact: true }).first().click();
      else await nav(p).locator('[data-nav=' + screen + ']').click();
      await p.waitForTimeout(900);
      if (await p.evaluate(() => document.activeElement?.matches('input,textarea,[contenteditable=true]'))) await p.keyboard.press('Escape');
      await p.keyboard.press('Shift+Slash');
      await expect(help, screen).toBeVisible();
      await p.keyboard.press('Escape');
      await expect(help, screen).toHaveCount(0);
    }
    await nav(p).locator('[data-nav=issues]').click();
    const search = main(p).locator('input:visible').first();
    await search.click();
    await p.keyboard.press('Shift+Slash');
    await expect(help).toHaveCount(0);
    await expect(search).toHaveValue('?');
  }, 'light');
});
