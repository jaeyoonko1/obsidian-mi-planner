import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { expect, test } from './harness';
import { boardUI, child, isolatedBoards, personalParent, shared } from './wp24-boardHelpers';

for (const theme of ['light', 'dark'] as const) {
  test('구조에서 보기 · 찾기와 상세 · ' + theme, async ({}, info) => {
    await isolatedBoards(info, async page => {
      const ui = boardUI(page);
      await ui.structure();
      await expect(ui.rows).toHaveCount(21);
      await expect(ui.tree.locator('[data-mode]')).toHaveCount(2);
      await ui.tool('collapse').click();
      await expect(ui.row(child)).toHaveCount(0);
      const search = ui.tree.locator('[data-board-search]');
      await search.fill('없는 이슈 이름');
      const find = async (id: string) => {
        await page.keyboard.press('Control+k');
        const palette = page.locator('.mi-palette:visible');
        await palette.locator('input').fill(id);
        const row = palette.locator('.pi.on');
        await expect(row).toContainText(id);
        await expect(row.locator('.mi-reveal-key')).toHaveText('Ctrl+Enter 구조에서 보기');
      };
      const selected = ui.row(child);
      await find(child);
      await page.keyboard.press('Control+Enter');
      await expect(search).toHaveValue('');
      await expect(selected).toBeFocused();
      await expect(selected).toBeInViewport();
      await expect(selected).toHaveClass(/\bsel\b/);
      await expect(selected).toHaveAttribute('data-new-issue', '');
      await page.screenshot({ path: join(repo, 'qa/screens/WP-88', 'structure-reveal-' + theme + '.png') });
      await expect(selected).not.toHaveAttribute('data-new-issue', '');
      await expect(ui.row(personalParent).locator('[data-action=fold]')).toHaveAttribute('aria-expanded', 'true');
      for (const key of ['F2', 'Enter']) {
        await page.keyboard.press(key);
        await expect(selected.locator('[data-title-input]')).toBeFocused();
        await page.keyboard.press('Escape');
      }
      await page.keyboard.press('ArrowUp');
      await expect(ui.row(shared)).toHaveClass(/\bcur\b/);

      await ui.tool('collapse').click();
      await find(child);
      await page.keyboard.press('Enter');
      const peek = page.locator('.mi-peek:visible');
      await expect(peek.locator('.itop .mono')).toHaveText(child);
      await peek.locator('[data-panel-open=more]').click();
      await peek.locator('[data-panel-pop=more]').getByRole('button', { name: '구조에서 보기' }).click();
      await expect(peek).toHaveCount(0);
      await expect(selected).toBeFocused();
      await expect(page.locator('.mod-root .mi-structure')).toHaveCount(1);
      await ui.create('personal', '합성 보드');
      await find(child);
      await page.keyboard.press('Control+Enter');
      await expect(ui.current('default')).toBeVisible();
      await expect(selected).toBeFocused();
    }, { theme });
  });
}
