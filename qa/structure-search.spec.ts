import { expect, test } from './harness';
import { boardUI, child, isolatedBoards, restartBoards } from './wp24-boardHelpers';

test('구조 검색은 접힌 이슈도 보여 주고, 검색을 지우면 접힘이 그대로다', async ({}, info) => {
  await isolatedBoards(info, async (page, vault) => {
    let ui = boardUI(page);
    await ui.structure();
    await expect(ui.rows).toHaveCount(21);
    await ui.tree.getByRole('button', { name: '모두 접기' }).click();
    await expect(ui.row(child)).toHaveCount(0);
    const folded = await ui.rows.count();
    const search = ui.tree.locator('[data-board-search]');
    await search.fill(child);
    await expect(ui.row(child)).toBeVisible();
    await expect(ui.rows).toHaveCount(1);
    await page.screenshot({ path: info.outputPath('search.png') });
    // Folding a found parent works for this search only.
    await search.fill('T-05');
    await expect(ui.row(child)).toBeVisible();
    const found = await ui.rows.count();
    await ui.rows.locator('[data-action=fold]').first().click();
    await expect.poll(() => ui.rows.count()).toBeLessThan(found);
    await search.fill('');
    await expect(ui.rows).toHaveCount(folded);
    await ui.tree.locator('[data-mode=class]').click();
    await ui.tree.getByRole('button', { name: '모두 접기' }).click();
    await expect(ui.rows).toHaveCount(0);
    await search.fill(child);
    await expect(ui.row(child)).toBeVisible();
    await search.fill('');
    await expect(ui.rows).toHaveCount(0);
    await search.fill('없는 이슈 이름');
    await expect(ui.tree.getByText('검색 조건에 맞는 이슈가 없어요.')).toBeVisible();
    await search.fill('');
    await restartBoards(page, vault, info, async again => {
      ui = boardUI(again);
      await ui.structure();
      await expect(ui.rows).toHaveCount(0);
      await ui.tree.locator('[data-mode=tree]').click();
      await expect(ui.rows).toHaveCount(folded);
    });
  });
});
