import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { desktop, main, nav, note, openNote } from './auroraHarness';
import { expect, test } from './harness';

// The tab goes back to the note shown before, which nobody chose to write in.
for (const again of [false,true]) test('열린 노트를 휴지통으로 옮긴 뒤 누른 키 · '+(again ? '다시 실행' : '처음'), async ({}, info) => {
  await desktop(info, async (page, vault) => {
    await openNote(page);
    const before = await readFile(join(vault,note),'utf8');
    await nav(page).locator('[data-action=newnote]').click();
    await expect(main(page).locator('[data-note-title]')).toBeFocused();
    await page.keyboard.type('합성 버릴 노트');
    await page.keyboard.press('Enter');
    const row = nav(page).locator('[data-node$="합성 버릴 노트.md"]');
    await expect(main(page).locator('.mi-note .le').first()).toBeFocused();
    await row.click();
    await page.waitForTimeout(500);
    await page.keyboard.press('Delete');
    await page.locator('dialog[open] [type=submit]').click();
    await expect(row).toHaveCount(0);
    await expect(page.getByText('페이지를 휴지통으로 옮겼어요.')).toBeVisible();
    if (again) {
      await nav(page).locator('[data-nav=today]').focus();
      await page.keyboard.press('Control+z');
      await row.click();
      await expect(main(page).locator('.mi-note .le').first()).toBeVisible();
      await page.keyboard.press('Control+Shift+z');
      await expect(row).toHaveCount(0);
    }
    await page.waitForTimeout(1000);
    expect(await page.evaluate(() => !!document.activeElement?.closest('[data-type="mi-nav"]'))).toBe(true);
    for (const key of ['q','Delete']) {
      await page.keyboard.press(key);
      if (await page.locator('dialog[open]').count()) await page.keyboard.press('Escape');
    }
    await page.waitForTimeout(2300);
    expect(await readFile(join(vault,note),'utf8')).toBe(before);
  });
});
