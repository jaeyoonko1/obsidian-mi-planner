import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Locator, Page } from '../plugin/node_modules/@playwright/test/index.js';
import { desktop, main, nav, tick } from './auroraHarness';
import { openJournal, expect, test } from './harness';

const item = (p: Page, text: string) => p.locator('.menu:visible').getByText(text, { exact: true }).first();
const issue = (root: string, id: string) => readFile(join(root, 'MI/이슈', id + '.md'), 'utf8');
const right = (row: Locator) => row.click({ button: 'right' });

async function submenu(p: Page, field: string, value: string) {
  await item(p, field).hover();
  if (!await item(p, field).evaluate(el => el.closest('.menu-item')?.querySelector('.menu-item-icon.mod-submenu, .menu-item-submenu-indicator') != null)) {
    await item(p, value).waitFor({ state: 'visible', timeout: 800 }).catch(async error => {
      if (error.name !== 'TimeoutError') throw error;
      await item(p, field).click();
    });
  }
  await item(p, value).click();
}

async function undo(p: Page, root: string, id: string, before: string) {
  const toast = p.locator('.mod-root .mi-root:visible .toast.show');
  await expect(toast).toBeVisible();
  await expect(p.locator('.menu:visible')).toHaveCount(0);
  await main(p).focus();
  // A board passes the pane's focus on to its current card.
  await expect.poll(() => main(p).evaluate(el => el.contains(document.activeElement))).toBe(true);
  await p.keyboard.press('Control+z');
  await expect.poll(() => issue(root, id).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  })).toBe(before);
  await expect(toast).toBeHidden();
}

async function star(p: Page, root: string, row: Locator, id = 'T-0509') {
  const before = await issue(root, id);
  await right(row);
  await item(p, '별표').click();
  await expect.poll(() => issue(root, id)).toMatch(/^mark: ["']?star["']?\s*$/m);
  await undo(p, root, id, before);
}

test('WP55 할일 · 메뉴 키, 날짜, 이름, 휴지통과 완료 상태', async ({}, info) => {
  await desktop(info, async (p, root) => {
    await nav(p).locator('[data-nav=tasks]').click();
    const list = main(p).locator('#tl2');
    const row = list.locator('[data-iss=T-0509]');
    const before = await issue(root, 'T-0509');
    await star(p, root, row);
    await row.locator('.meta').click();
    await list.press('Shift+F10');
    await expect(item(p, '별표')).toBeVisible();
    await p.keyboard.press('Escape');
    await expect(list).toBeFocused();
    await row.dispatchEvent('compositionstart');
    await row.dispatchEvent('contextmenu', { button: 2 });
    await expect(item(p, '별표')).toHaveCount(0);
    await row.dispatchEvent('compositionend');
    await right(row);
    await submenu(p, '납기', '직접 입력');
    const due = row.locator('[data-inline-input=due]');
    await due.fill('2026-12-22');
    await due.press('Escape');
    await expect(due).toHaveCount(0);
    expect(await issue(root, 'T-0509')).toBe(before);
    await right(row);
    await submenu(p, '납기', '내일 · 12/16');
    await expect.poll(() => issue(root, 'T-0509')).toMatch(/^due: "?2026-12-16"?$/m);
    await undo(p, root, 'T-0509', before);
    const undated = list.locator('[data-iss=T-0518]');
    const original = await issue(root, 'T-0518');
    await right(undated);
    await submenu(p, '할 날', '하루 미루기');
    await expect.poll(() => issue(root, 'T-0518')).toMatch(/^planned: "?2026-12-16"?$/m);
    await undo(p, root, 'T-0518', original);
    await right(row);
    await item(p, '이름 바꾸기').click();
    const title = row.locator('[data-inline-input=title]');
    await expect(title).toBeFocused();
    await right(title);
    await expect(item(p, '별표')).toHaveCount(0);
    if (await p.locator('.menu:visible').count()) await p.keyboard.press('Escape');
    await title.fill('합성 이슈 제목 변경');
    await title.press('Enter');
    await expect.poll(() => issue(root, 'T-0509')).toContain('합성 이슈 제목 변경');
    await undo(p, root, 'T-0509', before);
    await right(row);
    await item(p, '휴지통으로 옮기기').click();
    await expect(row).toHaveCount(0);
    await expect.poll(() => issue(root, 'T-0509').then(() => '', error => error.code)).toBe('ENOENT');
    await undo(p, root, 'T-0509', before);
    await expect(row).toBeVisible();
    await main(p).locator('[data-f=done]').click();
    await right(list.locator('[data-iss=T-0517]'));
    await expect(item(p, '완료 취소')).toBeVisible();
    await expect(p.locator('.menu:visible .menu-item:is(.is-disabled,[aria-disabled=true])')
      .getByText('내일로 미루기', { exact: true })).toBeVisible();
    await p.evaluate(async () => {
      const plugin = window.app!.plugins.plugins['mi-planner'] as unknown as {
        host: { context: import('../plugin/src/contract').Context };
      };
      await plugin.host.context.trashIssue('T-0517');
    });
    await expect(list.locator('[data-iss=T-0517]')).toHaveCount(0);
    await item(p, '별표').click();
    await expect(p.locator('.notice').filter({ hasText: '이슈가 없어졌어요. 목록을 확인하세요.' })).toBeVisible();
    expect(await issue(root, 'T-0509')).toBe(before);
  });
});

test('WP55 주간, 월간 칸과 날짜 창, 칸반 · 별표와 되돌리기', async ({}, info) => {
  await desktop(info, async (p, root) => {
    await openJournal(p, 'week');
    await star(p, root, main(p).locator('.jr-list [data-iss=T-0509]'));
    await openJournal(p, 'month');
    await expect(main(p).locator('.mo > .mog > .c')).toHaveCount(35);
    await tick(p);
    await star(p, root, main(p).locator('.mog [data-day="2026-12-14"] .it[data-iss=T-0512]'), 'T-0512');
    await main(p).locator('.mog [data-day="2026-12-19"] [data-day-open]').click();
    await star(p, root, main(p).locator('[data-day-panel] [data-iss=T-0512]'), 'T-0512');
    await nav(p).locator('[data-nav=kanban]').click();
    await star(p, root, main(p).locator('[data-kb-card=T-0509]'));
  });
});

test('WP55 이슈 검색과 상세 · 별표, 두 건 일괄 변경과 선택 해제', async ({}, info) => {
  await desktop(info, async (p, root) => {
    await nav(p).locator('[data-nav=issues]').click();
    const view = main(p).locator('.mi-issues');
    const row = view.locator('tr[data-issue=T-0509]');
    const key = row.locator('[data-issue-detail]');
    await star(p, root, key);
    await key.click();
    const panel = p.locator('.mi-peek');
    await expect(panel.locator('.itop .mono')).toHaveText('T-0509');
    await star(p, root, panel.locator('.itop .mono'));
    await panel.locator('.mi-peek-close').click();
    await expect(panel).toHaveCount(0);
    for (const id of ['T-0509', 'T-0510']) await view.locator('[data-issue-pick="' + id + '"]').check();
    await right(key);
    await expect(p.locator('.menu:visible .menu-item-title')).toHaveText(['2건 일괄 변경…', '선택 해제']);
    await item(p, '2건 일괄 변경…').click();
    await expect(view.locator('[data-bulk-targets]')).toContainText('2건');
    await view.locator('[data-bulk=cancel]').click();
    await right(key);
    await item(p, '선택 해제').click();
    await expect(view.locator('[data-issue-pick]:checked')).toHaveCount(0);
  });
});
