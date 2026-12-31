import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { expect, test } from './harness';
import { boardUI, child, isolatedBoards, other, personalParent, read, readBoard, shared } from './wp24-boardHelpers';

const issue = (id: string) => `MI/이슈/${id}.md`;

async function structure(page: Page) {
  const ui = boardUI(page);
  await ui.structure();
  await expect(ui.current('default')).toBeVisible();
  await expect(ui.rows).toHaveCount(21);
  const table = ui.tree.locator('.st');
  const item = (text: string) => page.locator('.menu:visible').getByText(text, { exact: true }).first();
  const open = (id: string) => ui.row(id).locator('.lvi').click({ button: 'right' });
  const move = async (id: string) => {
    await open(id);
    await item('이동').hover();
    if (!await item('이동').evaluate(el => el.closest('.menu-item')?.querySelector('.menu-item-icon.mod-submenu, .menu-item-submenu-indicator') != null)) {
      await item('위로').waitFor({ state: 'visible', timeout: 800 }).catch(async error => {
        if (error.name !== 'TimeoutError') throw error;
        await item('이동').click();
      });
    }
    await expect(item('위로')).toBeVisible();
  };
  const disabled = (text: string) => expect(page.locator('.menu:visible .menu-item:is(.is-disabled,[aria-disabled=true])')
    .getByText(text, { exact: true })).toBeVisible();
  const closeMove = async () => {
    await page.keyboard.press('Escape');
    if (await item('이동').isVisible()) await page.keyboard.press('Escape');
    await expect(page.locator('.menu:visible')).toHaveCount(0);
  };
  const undo = async () => {
    await expect(table).not.toHaveAttribute('aria-busy', 'true');
    await table.press('Control+z');
  };
  return { ...ui, table, item, open, move, closeMove, disabled, undo };
}

test('WP55 구조 · 하위 추가와 계층 이동을 파일에 저장하고 한 번에 되돌린다', async ({}, info) => {
  await isolatedBoards(info, async (page, vault) => {
    const ui = await structure(page);
    const placement = async (id: string) => {
      const text = await read(vault, issue(id));
      return [text.match(/^parent: .*?\[\[(T-\d+)\]\]/m)?.[1], Number(text.match(/^mi_order: (.+)$/m)?.[1])];
    };
    await ui.open(personalParent);
    await ui.item('하위 이슈 추가').click();
    const title = ui.tree.locator('[data-title-input]');
    await expect(title).toBeFocused();
    await title.press('Enter');
    await expect(title).toHaveCount(0);
    await expect.poll(() => placement('T-0523')).toEqual([personalParent, 3]);
    await ui.undo();
    await expect(ui.row('T-0523')).toHaveCount(0);

    const before = await read(vault, issue(other));
    for (const [action, parent, order] of [
      ['앞 이슈 안으로', child, 0], ['한 단계 바깥으로', 'T-0502', 0.5], ['위로', personalParent, 0.5],
    ] as const) {
      await ui.move(other);
      await ui.item(action).click();
      await expect.poll(() => placement(other)).toEqual([parent, order]);
      await ui.undo();
      await expect.poll(() => read(vault, issue(other))).toBe(before);
      await expect(ui.table).not.toHaveAttribute('aria-busy', 'true');
    }
    await ui.move('T-0501');
    await ui.disabled('위로');
    await ui.disabled('한 단계 바깥으로');
  });
});

test('WP55 구조 · 키보드, 접기, 필터, 편집 중 우클릭과 여러 건 선택', async ({}, info) => {
  await isolatedBoards(info, async (page, vault) => {
    const ui = await structure(page);
    await ui.pick(personalParent);
    await ui.table.press('Shift+F10');
    await expect(ui.item('상세 열기')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(ui.table).toBeFocused();
    await ui.open(personalParent);
    await ui.item('접기').click();
    await expect(ui.row(shared)).toHaveCount(0);
    await ui.open(personalParent);
    await ui.item('펼치기').click();
    await expect(ui.row(shared)).toBeVisible();
    await ui.open(personalParent);
    await ui.item('하위 이슈만 보기').click();
    await expect.poll(ui.names).toEqual([shared, child, other]);
    await ui.open(shared);
    await ui.item('하위 이슈 필터 해제').click();
    await expect(ui.rows).toHaveCount(21);

    await ui.open(child);
    await ui.item('이름 바꾸기').click();
    const input = ui.row(child).locator('[data-title-input]');
    await expect(input).toBeFocused();
    await input.fill('합성 이름 변경');
    await input.press('Enter');
    await expect.poll(() => read(vault, issue(child))).toContain('합성 이름 변경');
    await expect(input).toHaveCount(0);
    await ui.open(child);
    await ui.item('휴지통으로 옮기기…').click();
    await expect(ui.dialog).toContainText(child);
    await ui.dialog.getByRole('button', { name: '취소' }).click();

    await ui.pick(shared);
    await ui.row(child).locator('.lvi').click({ modifiers: ['Control'] });
    for (let i = 0; i < 2; i++) await ui.row(other).locator('.lvi').click({ modifiers: ['Control'] });
    await ui.table.press('Shift+F10');
    await expect(ui.item('2건 복사')).toBeVisible();
    await page.keyboard.press('Escape');
    await ui.open(shared);
    await expect(ui.tree.locator('.str.sel')).toHaveCount(2);
    for (const label of ['2건 복사', '2건 이동…', '2건 휴지통으로 옮기기…']) await expect(ui.item(label)).toBeVisible();
    for (const label of ['상세 열기', '이름 바꾸기', '하위 이슈 추가', '이동']) await expect(ui.item(label)).toHaveCount(0);
    await page.keyboard.press('Escape');
    const search = ui.tree.locator('[data-board-search]');
    await search.fill(shared);
    await expect(ui.row(child)).toHaveCount(0);
    await ui.open(shared);
    await ui.item('2건 휴지통으로 옮기기…').click();
    for (const id of [shared, child]) await expect(ui.dialog).toContainText(id);
    await ui.dialog.getByRole('button', { name: '취소' }).click();
    await search.fill('');
    await ui.open(other);
    await expect(ui.tree.locator('.str.sel')).toHaveCount(1);
    await expect(ui.row(other)).toHaveClass(/\bsel\b/);
    await expect(page.locator('.mi-peek')).toHaveCount(0);
    await ui.item('상세 열기').click();
    await expect(page.locator('.mi-peek .itop .mono')).toHaveText(other);
    await page.keyboard.press('Escape');
    await expect(page.locator('.mi-peek')).toHaveCount(0);
    await ui.open(child);
    await ui.item('이름 바꾸기').click();
    await expect(input).toBeFocused();
    await input.click({ button: 'right' });
    await expect(ui.item('상세 열기')).toHaveCount(0);
  });
});

test('WP55 구조 · 분류 묶음 입력과 이동 제한, 개인 보드 위에 추가', async ({}, info) => {
  await isolatedBoards(info, async (page, vault) => {
    const ui = await structure(page);
    await ui.tree.locator('[data-mode=class]').click();
    const group = ui.tree.locator('[data-group=todo]');
    await group.click({ button: 'right' });
    await ui.item('접기').click();
    await expect(group.locator('[data-action=group-fold]')).toHaveAttribute('aria-expanded', 'false');
    await group.click({ button: 'right' });
    await ui.item('이 묶음에 이슈 추가').click();
    await expect(ui.tree.locator('[data-inline-group=todo] [data-inline-input=title]')).toBeFocused();
    await ui.move(child);
    for (const label of ['위로', '아래로', '앞 이슈 안으로', '한 단계 바깥으로']) await ui.disabled(label);
    await ui.closeMove();
    const board = await ui.create('personal', '합성 배치');
    await ui.importIssues([personalParent, shared, child]);
    await ui.drag(shared, personalParent);
    await ui.drag(child, personalParent);
    const original = await read(vault, issue(child));
    // The board ignores a right-click until the drop has been saved.
    await expect(ui.table).not.toHaveAttribute('aria-busy', 'true');
    await ui.open(child);
    await ui.item('위에 추가').click();
    const title = ui.tree.locator('[data-title-input]');
    await expect(title).toBeFocused();
    await title.press('Enter');
    await expect(title).toHaveCount(0);
    await expect.poll(async () => (await readBoard(vault, board)).placements['T-0523']).toEqual({ parent: personalParent, order: 0.5 });
    expect(await read(vault, issue(child))).toBe(original);
    await ui.undo();
    await expect(ui.row('T-0523')).toHaveCount(0);
  });
});

test('WP55 구조 · 보드 안의 이동 경계, 정렬과 여러 건 제외 되돌리기', async ({}, info) => {
  await isolatedBoards(info, async (page, vault) => {
    const ui = await structure(page);
    const board = await ui.create('personal', '합성 배치');
    await ui.importIssues([child, other]);
    await ui.move(child);
    for (const label of ['위로', '앞 이슈 안으로', '한 단계 바깥으로']) await ui.disabled(label);
    await ui.closeMove();
    await ui.tool('columns').click();
    await ui.dialog.locator('select[name=sort]').selectOption('title');
    await ui.dialog.locator('[type=submit]').click();
    await expect(ui.dialog).toBeHidden();
    await ui.move(other);
    for (const label of ['위로', '아래로']) await ui.disabled(label);
    await ui.closeMove();
    await ui.pick(child);
    await ui.row(other).locator('.lvi').click({ modifiers: ['Control'] });
    await ui.open(child);
    await ui.item('2건 이 구조에서 제외').click();
    await expect(ui.rows).toHaveCount(0);
    await expect.poll(async () => (await readBoard(vault, board)).issueIds).toEqual([]);
    await ui.undo();
    await expect(ui.rows).toHaveCount(2);
    await expect.poll(async () => (await readBoard(vault, board)).issueIds).toEqual([child, other]);
  });
});

test('구조 · 줄의 빈칸을 더블클릭하면 상세가 열리고 단추와 편집 칸은 그대로다', async ({}, info) => {
  await isolatedBoards(info, async page => {
    const ui = await structure(page);
    const detail = page.locator('.mi-peek:visible');
    for (const mode of ['tree', 'class']) {
      await page.locator('[data-mode=' + mode + ']:visible').click();
      const row = ui.row('T-0509');
      await row.locator('.cpath').dblclick();
      await expect(detail.locator('.itop .mono')).toHaveText('T-0509');
      await page.screenshot({ path: info.outputPath('detail-' + mode + '.png') });
      await page.keyboard.press('Escape');
      await expect(detail).toHaveCount(0);
    }
    await ui.row('T-0509').locator('[data-inline-field=priority]').dblclick();
    await expect(detail).toHaveCount(0);
  });
});
