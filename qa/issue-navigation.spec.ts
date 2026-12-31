import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { main, nav } from './auroraHarness';
import { openInspectorDock, expect, test } from './harness';
import { boardUI, isolatedBoards, restartBoards, shared, personalParent } from './wp24-boardHelpers';
import { repo } from '../tools/vault-fixtures.mjs';

test('WP38 navigation preserves boards', async ({}, info) => {
  await isolatedBoards(info, async page => {
    const sidebar = nav(page);
    await expect(sidebar.locator('.mi-issue-nav > [data-nav]')).toHaveCount(4);
    expect(await sidebar.locator('.mi-issue-nav > [data-nav]').evaluateAll(items =>
      items.map(item => (item as HTMLElement).dataset.nav))).toEqual(['issues', 'kanban', 'structure', 'evaluation']);
    await expect(sidebar.locator('[data-nav=evaluation]')).toHaveAccessibleName('평가 현황판');
    const saved = sidebar.getByRole('group', { name: '구조', exact: true });
    await expect(saved.locator('[data-board-id=default]')).toBeVisible();
    const ui = boardUI(page);
    await ui.structure();
    const id = await ui.create('personal', '탐색 검증');
    await sidebar.locator('[data-nav=issues]').click();
    await expect(page.locator('.workspace-leaf-content[data-type=mi-issues]:visible')).toBeVisible();
    await expect(sidebar.locator('[data-nav=issues]')).toHaveAttribute('aria-current', 'page');
    await expect(saved.locator(`[data-board-id="${id}"]`)).not.toHaveAttribute('aria-current', 'true');
    await expect(sidebar.locator('[data-nav=structure]')).not.toHaveClass(/\bon\b/);
    await sidebar.locator('[data-nav=kanban]').click();
    await expect(page.locator('.workspace-leaf-content[data-type=mi-kanban]:visible')).toBeVisible();
    const tab = page.locator('.mod-root .mi-kanban-tab.is-active');
    await expect(tab.locator('.workspace-tab-header-inner-icon svg')).toBeVisible();
    const title = tab.locator('.workspace-tab-header-inner-title');
    await expect(title).toHaveText('칸반');
    expect(await title.evaluate(el => {
      const text = document.createRange();
      text.selectNodeContents(el);
      const bounds = el.getBoundingClientRect();
      const label = text.getBoundingClientRect();
      return label.left >= bounds.left && label.right <= bounds.right + 1;
    })).toBe(true);
    await ui.open(id);
    await expect(sidebar.locator('[data-nav=structure]')).toHaveAttribute('aria-current', 'page');
    await ui.open('default');
    await expect(saved.locator('[data-board-id=default]')).toHaveAttribute('aria-current', 'true');
  });
});

test('WP38 palette and restore', async ({}, info) => {
  await isolatedBoards(info, async (page, vault) => {
    const ui = boardUI(page);
    await ui.structure();
    const id = await ui.create('personal', '복원 검증');
    await ui.importIssues([personalParent, shared]);
    await ui.pick(shared);
    const palette = page.locator('.mi-palette:visible');
    await openInspectorDock(page);
    await ui.panel.getByRole('button', { name: '연결…' }).click();
    await expect(palette.getByRole('searchbox')).toHaveAttribute('placeholder', 'Step 코드·PPID·설비 찾기');
    await palette.getByRole('searchbox').fill('2D INSP');
    await expect(palette.getByRole('option').first()).toBeVisible();
    await palette.getByRole('searchbox').press('Escape');
    await expect(palette).toBeHidden();
    await main(page).focus();
    await page.keyboard.press('Control+k');
    await expect(palette).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(palette).toBeHidden();
    await main(page).focus();
    await page.keyboard.press('Control+Space');
    await expect(palette).toBeVisible();
    await palette.locator('input').fill('이슈 검색 열기');
    await palette.getByRole('option', { name: '이슈 검색 열기' }).click();
    await expect(page.locator('.workspace-leaf-content[data-type=mi-issues]:visible')).toBeVisible();
    await page.evaluate(() => window.app!.commands.executeCommandById('mi-planner:kanban'));
    await expect(page.locator('.workspace-leaf-content[data-type=mi-kanban]:visible')).toBeVisible();
    const ref = 'q:' + encodeURIComponent('status = doing ORDER BY due ASC');
    await page.evaluate(async queryRef => {
      const plugin = window.app!.plugins.plugins['mi-planner'] as unknown as {
        host: { open: (kind: string, ref: string) => Promise<void> };
      };
      await plugin.host.open('kanban', queryRef);
    }, ref);
    const kanbanRefs = () => page.evaluate(() =>
      window.app!.workspace.getLeavesOfType('mi-kanban').map(leaf => leaf.getViewState().state?.ref));
    await expect.poll(kanbanRefs).toEqual([ref]);
    await restartBoards(page, vault, info, async restarted => {
      await expect(restarted.locator('.workspace-leaf-content[data-type=mi-kanban]:visible')).toBeVisible();
      // The board restores its own filter with its scroll position, so the tab no longer carries it.
      await expect(restarted.locator('.workspace-leaf-content[data-type=mi-kanban]:visible textarea[aria-label="고급 조건식"]'))
        .toHaveValue('status = "doing" ORDER BY due ASC');
      await nav(restarted).locator('[data-nav=structure]').click();
      const restored = boardUI(restarted);
      await expect(restored.current(id)).toBeVisible();
      await expect(restored.row(shared)).toHaveClass(/\bsel\b/);
    });
  });
});

for (const theme of ['dark', 'light'] as const) test(`WP38 navigation visual ${theme}`, async ({}, info) => {
  await isolatedBoards(info, async page => {
    await expect(nav(page).getByRole('group', { name: '구조', exact: true })).toBeVisible();
    const screens = join(repo, 'qa/screens/WP-38');
    await mkdir(screens, { recursive: true });
    await expect(page.locator('.notice:visible')).toHaveCount(0, { timeout: 12000 });
    await page.screenshot({ path: join(screens, `navigation-${theme}.png`) });
  }, { theme });
});
