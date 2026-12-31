import { readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { main, tick } from './auroraHarness';
import { expect, openInspectorDock, test } from './harness';
import { boardUI, child, isolatedBoards, journal, personalParent, read, statePath } from './wp24-boardHelpers';

const path = (id: string) => 'MI/이슈/' + id + '.md';
const epic = 'T-0501';
const kind = 'T-0502';
const sentence = '합성 검토 금요일까지';

async function seed(vault: string) {
  const fields = [{ key: 'f_group', name: '에픽', type: 'text' }, { key: 'f_kind', name: '유형', type: 'text' }];
  await writeFile(join(vault, 'MI/.mi/structure.json'), JSON.stringify({ fields }));
  await writeFile(join(vault, path(child)), (await read(vault, path(child))).replace(/^priority:/m, 'f_group: "직접 입력"\npriority:'));
  await writeFile(join(vault, journal), await read(vault, journal) + '\n- ' + sentence + '\n');
  const state = JSON.parse(await read(vault, statePath));
  state.structureBoards = { lastBoardId: 'default', byBoard: { default: { focus: personalParent } } };
  await writeFile(join(vault, statePath), JSON.stringify(state));
}

for (const theme of ['light', 'dark'] as const) {
  test('구조의 상위 값과 일지 납기 · ' + theme, async ({}, info) => {
    await isolatedBoards(info, async (page, vault) => {
      const ui = boardUI(page);
      const menu = page.locator('.menu:visible .menu-item');
      const line = main(page).locator('.jr-day[data-day="2026-12-15"] .le-l').filter({ hasText: sentence });
      const before = await read(vault, journal);
      const issues = async () => (await readdir(join(vault, 'MI/이슈'))).filter(name => /^T-\d+\.md$/.test(name)).sort();
      const initial = await issues();
      await line.locator('.le-t').click();
      if (theme === 'light') await page.keyboard.press('Control+Shift+Enter');
      else {
        await line.locator('.le-t').click({ button: 'right' });
        await menu.filter({ hasText: '할 일로 만들기' }).click();
      }
      await expect(page.locator('.mi-undo-toast:visible')).toContainText('납기 12/18(금)');
      await expect(line.locator('.tchip')).toHaveText(/^T-\d+$/);
      const created = await read(vault, path((await line.locator('.tchip').innerText()).trim()));
      expect(created).toContain('title: "합성 검토"');
      expect(created).toContain('due: "2026-12-18"');
      expect(await read(vault, journal)).toContain(sentence + ' [[');
      await line.locator('.le-t').click();
      await page.keyboard.press('Control+z');
      await expect.poll(() => read(vault, journal)).toBe(before);
      await expect.poll(issues).toEqual(initial);
      await ui.structure();
      const clear = ui.tree.locator('.tb [data-action=focus]');
      await expect(clear).toHaveText('필터 해제');
      await clear.click();
      await expect(ui.rows).toHaveCount(21);
      await expect(ui.tree.locator('.tb [data-action=move], .tb [data-action=focus]')).toHaveCount(0);
      await ui.row(personalParent).click({ button: 'right' });
      await expect(menu.filter({ hasText: /^이동$/ })).toBeVisible();
      await menu.filter({ hasText: '하위 이슈만 보기' }).click();
      await expect(ui.rows).toHaveCount(3);
      await clear.click();
      await openInspectorDock(page);
      await ui.pick(child);
      const dock = page.locator('.mod-right-split .mi-native-inspector:visible');
      const links = '.mi-issue-props [data-action=issue]';
      await expect(dock.locator(links)).toHaveCount(3);
      await ui.drag(child, kind);
      await expect(dock.locator(links)).toHaveCount(2);
      await ui.drag(child, personalParent);
      await expect(dock.locator(links)).toHaveCount(3);
      await page.evaluate(() => window.app!.workspace.rightSplit.collapse());
      await ui.row(child).click({ button: 'right' });
      await menu.filter({ hasText: '상세 열기' }).click();
      const peek = page.locator('.mi-peek:visible');
      const row = (name: string) => peek.locator('.mi-prop').filter({ has: page.locator('span[title="' + name + '"]') });
      await expect(row('에픽')).toHaveCount(1);
      await expect(row('에픽').locator('input')).toHaveValue('직접 입력');
      await expect(row('에픽').locator('[data-action=issue]')).toHaveText(/^구조: /);
      await expect(row('유형').locator('[data-action=issue]')).toHaveText('검사 조건');
      const change = (id: string, key: string, value: string) => page.evaluate(async ({ file, key, value }) => {
        const vault = window.app!.vault;
        await vault.process(vault.getFileByPath(file)!, text => text.replace(new RegExp('^' + key + ':.*$', 'm'), key + ': ' + JSON.stringify(value)));
      }, { file: path(id), key, value });
      await change(kind, 'title', '합성 유형');
      await expect(row('유형').locator('[data-action=issue]')).toHaveText('합성 유형');
      await change(personalParent, 'level', 'type');
      await expect(row('유형').locator('[data-action=issue]')).toHaveAttribute('data-value', personalParent);
      await change(personalParent, 'level', 'project');
      await expect(row('유형').locator('[data-action=issue]')).toHaveAttribute('data-value', kind);
      for (const [width, height] of [[1440, 900], [1040, 800]]) {
        await page.setViewportSize({ width, height });
        await row('유형').scrollIntoViewIfNeeded();
        await tick(page);
        await page.screenshot({ path: join(repo, 'qa/screens/WP-88', 'structure-detail-' + theme + '-' + width + 'x' + height + '.png') });
      }
      await row('에픽').locator('[data-action=issue]').click();
      await expect(peek.locator('.itop .mono')).toHaveText(epic);
      await peek.locator('[data-action=back]').click();
      await expect(peek.locator('.itop .mono')).toHaveText(child);
      await row('유형').getByRole('button', { name: '구조에서 보기' }).click();
      await expect(peek).toHaveCount(0);
      await expect(ui.row(child)).toBeFocused();
      expect(await read(vault, path(child))).toMatch(/^f_group: ["']?직접 입력["']?\s*$/m);
    }, { theme, seed });
  });
}
