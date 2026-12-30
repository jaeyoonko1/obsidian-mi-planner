import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { main, nav, openNote, setup, tick } from './auroraHarness';
import { closeTrustSettings, expect, test, withIsolatedVault } from './harness';

test('P · quick switches preserve rows, selection, scroll and keyboard focus', async ({}, info) => {
  await withIsolatedVault('MI-Loop1-P', info, async vault => {
    await setup(vault, 'dark', 'compact');
    const dir = join(vault, 'MI/이슈');
    const template = await readFile(join(dir, 'T-0522.md'), 'utf8');
    for (let i = 0; i < 170; i++) {
      const id = 'T-' + (1000 + i);
      await writeFile(join(dir, id + '.md'), template.replace('T-0522', id)
        .replaceAll('이미지 분석 스터디', '전환 확인 ' + i));
    }
  }, async page => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.clock.setFixedTime(new Date('2026-12-15T09:00:00+09:00'));
    await page.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ }).click();
    await closeTrustSettings(page);
    const go = (key: string) => nav(page).locator('[data-nav=' + key + ']').click();
    await go('tasks');
    const list = main(page).locator('#tl2');
    const rows = list.locator('.ir');
    await expect(rows).toHaveCount(179);
    await expect(rows.last()).toContainText('전환 확인 169');
    await list.focus();
    for (let i = 0; i < 35; i++) await page.keyboard.press('j');
    await tick(page);
    const selected = list.locator('.ir.sel');
    const id = await selected.getAttribute('data-iss');
    const top = await list.evaluate(el => el.scrollTop);
    expect(top).toBeGreaterThan(0);
    await expect(list).toBeFocused();
    await expect(selected).toBeInViewport();
    await go('kanban');
    await expect(main(page).locator('[data-kb-card]').first()).toBeVisible();
    await go('structure');
    await expect(main(page).locator('.str[data-issue="T-1169"]')).toContainText('전환 확인 169');
    await go('issues');
    await expect(main(page).locator('tr[data-issue="T-1169"]')).toContainText('전환 확인 169');
    for (const key of ['today', 'structure', 'kanban', 'tasks']) await go(key);
    await expect(selected).toHaveAttribute('data-iss', id!);
    await expect(selected).toBeInViewport();
    await expect.poll(() => list.evaluate(el => el.scrollTop)).toBe(top);
    await expect.poll(() => main(page).evaluate(el => el.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('k');
    await expect(list).toBeFocused();
    await expect(selected).not.toHaveAttribute('data-iss', id!);
    await page.keyboard.press('j');
    await expect(selected).toHaveAttribute('data-iss', id!);
    await expect(rows.last()).toContainText('전환 확인 169');

    await openNote(page);
    const note = main(page).locator('.col-root').first();
    const line = note.locator('.le-t').first();
    await line.click();
    await page.keyboard.press('End');
    await page.keyboard.type('undo-check');
    await expect(line).toContainText('undo-check');
    for (const key of ['Control+z', 'Control+y']) {
      await page.keyboard.press(key);
      if (key.endsWith('z')) await expect(line).not.toContainText('undo-check');
      else await expect(line).toContainText('undo-check');
      await expect(note.locator('.col-bar [role=status]')).toBeHidden();
    }
  });
});
