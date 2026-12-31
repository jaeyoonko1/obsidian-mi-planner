import { expect, test } from './harness';
import { boardUI, child, isolatedBoards, personalParent, readBoard, shared } from './wp24-boardHelpers';

for (const gap of [0,60,100,300]) test('구조 · 되돌리기와 다시 실행을 바로 이어 누르기 · '+gap+'ms', async ({}, info) => {
  await isolatedBoards(info, async (page, vault) => {
    const ui = boardUI(page);
    await ui.structure();
    await expect(ui.current('default')).toBeVisible();
    const table = ui.tree.locator('.st');
    const board = await ui.create('personal', '합성 배치');
    await ui.importIssues([personalParent, shared, child]);
    const parent = async () => (await readBoard(vault, board)).placements[child]?.parent;
    const before = await parent();
    await ui.drag(child, personalParent);
    await expect.poll(parent).toBe(personalParent);
    await expect(table).not.toHaveAttribute('aria-busy', 'true');
    await ui.row(child).locator('.lvi').click();
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(gap);
    await page.keyboard.press('Control+Shift+z');
    await page.waitForTimeout(2500);
    expect(await parent()).toBe(personalParent);
    // An even number of keys must not reach the issue import before the move.
    for (const key of ['Control+z','Control+Shift+z','Control+z']) { await page.keyboard.press(key); await page.waitForTimeout(gap); }
    await page.waitForTimeout(2500);
    expect(await parent()).toBe(before);
    await expect(ui.row(child)).toBeVisible();
  });
});
