import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Locator, Page } from '../plugin/node_modules/@playwright/test/index.js';
import { desktop, nav, tick } from './auroraHarness';
import { expect, openInspectorDock, test } from './harness';

const id = 'T-0509';
const path = 'MI/이슈/' + id + '.md';
const peek = (page: Page) => page.locator('.mi-peek');
const list = (page: Page) => page.locator('.mi-issues:visible .mi-issues-scroll');
const opener = (page: Page) => list(page).locator(`[data-issue-detail="${id}"]`);
const source = (vault: string) => readFile(join(vault, path), 'utf8').catch(error => {
  if (error.code === 'ENOENT') return null;
  throw error;
});

async function openIssue(page: Page, issue = id) {
  await nav(page).locator('[data-nav=issues]').click();
  if (issue !== id) await page.getByRole('searchbox', { name: '이슈 텍스트' }).fill(issue);
  await list(page).locator(`[data-issue-detail="${issue}"]`).click();
  await expect(peek(page).locator('.itop .mono')).toHaveText(issue);
}

async function openStructureIssue(page: Page, issue: string) {
  await page.locator(`.mi-structure:visible .st [data-issue="${issue}"] .cpath`).dblclick();
  await expect(peek(page).locator('.itop .mono')).toHaveText(issue);
}

async function trashMore(panel: Locator) {
  await panel.locator('[data-panel-open=more]').click();
  await panel.locator('[data-panel-pop=more] [data-action=trash]').click();
  await panel.getByRole('dialog', { name: '이슈 휴지통' }).getByRole('button', { name: '휴지통', exact: true }).click();
}

async function trashMenu(page: Page, target: Locator) {
  await target.click({ button: 'right' });
  await page.locator('.menu:visible').getByText('휴지통으로 옮기기', { exact: true }).click();
}

test('구조에서 상세를 지우면 표로 초점이 돌아오고 되돌린 원문을 다시 열 수 있다', async ({}, info) => {
  await desktop(info, async (page, vault) => {
    await nav(page).locator('[data-nav=structure]').click();
    await openStructureIssue(page, id);
    const before = await source(vault);
    expect(before).not.toBeNull();
    await trashMore(peek(page));
    await expect.poll(() => source(vault)).toBeNull();
    await expect(peek(page)).toHaveCount(0);
    await expect(page.locator('.mi-structure:visible .st:focus-within')).toHaveCount(1);
    const toast = page.locator('.mi-root:not(.mi-peek) > .toast.show');
    await expect(toast).toContainText('휴지통으로 옮겼어요');
    await toast.getByRole('button', { name: '되돌리기' }).click();
    await expect.poll(() => source(vault)).toBe(before);
    await expect(peek(page)).toHaveCount(0);
    await openStructureIssue(page, id);
  });
});

test('구조에서 상위 상세를 거쳐 연 하위를 지우면 색인 갱신 뒤에도 창이 닫혀 있다', async ({}, info) => {
  await desktop(info, async (page, vault) => {
    await nav(page).locator('[data-nav=structure]').click();
    await openStructureIssue(page, 'T-0503');
    await peek(page).locator(`.mi-child-row [data-action=issue][data-value="${id}"]`).click();
    await expect(peek(page).locator('.itop .mono')).toHaveText(id);
    await trashMore(peek(page));
    await expect.poll(() => source(vault)).toBeNull();
    await expect(peek(page)).toHaveCount(0);
    await tick(page);
    await expect(peek(page)).toHaveCount(0);
  });
});

test('더 보기에서 원본을 휴지통으로 보내면 상세 창이 닫힌다', async ({}, info) => {
  await desktop(info, async (page, vault) => {
    await openIssue(page);
    await trashMore(peek(page));
    await expect.poll(() => source(vault)).toBeNull();
    await expect(peek(page)).toHaveCount(0);
  });
});

test('상세 번호를 우클릭해 원본을 지우면 상세 창이 닫힌다', async ({}, info) => {
  await desktop(info, async (page, vault) => {
    await openIssue(page);
    await trashMenu(page, peek(page).locator('.itop .mono'));
    await expect.poll(() => source(vault)).toBeNull();
    await expect(peek(page)).toHaveCount(0);
    await expect(opener(page)).toHaveCount(0);
  });
});

test('하위 행을 우클릭해 지우면 상위 상세가 남고 목록과 수가 줄어든다', async ({}, info) => {
  await desktop(info, async (page, vault) => {
    await openIssue(page, 'T-0503');
    const rows = peek(page).locator('.mi-child-row');
    const count = peek(page).locator('[data-inline-related-count]');
    await expect(rows).toHaveCount(3);
    await expect(count).toHaveText('0/3');
    const child = rows.locator(`[data-action=issue][data-value="${id}"]`);
    await trashMenu(page, child);
    await expect.poll(() => source(vault)).toBeNull();
    await expect(page.locator('.toast.show').filter({ hasText: '휴지통으로 옮겼어요' })).toBeVisible();
    await expect(child).toHaveCount(0);
    await expect(rows).toHaveCount(2);
    await expect(count).toHaveText('0/2');
    await expect(peek(page)).not.toHaveAttribute('inert');
    await expect(peek(page).locator('.itop .mono')).toHaveText('T-0503');
  });
});

test('다른 곳에서 파일을 휴지통으로 보내도 보고 있던 상세 창이 닫힌다', async ({}, info) => {
  await desktop(info, async (page, vault) => {
    await openIssue(page);
    await page.evaluate(async path => {
      const { vault, fileManager } = window.app!;
      await fileManager.trashFile(vault.getFileByPath(path)!);
    }, path);
    await expect.poll(() => source(vault)).toBeNull();
    await expect(opener(page)).toHaveCount(0);
    await expect(peek(page)).toHaveCount(0);
  });
});

test('제목 편집과 되돌리기, 파일 이름 변경과 색인 재생성은 같은 상세 창을 유지한다', async ({}, info) => {
  await desktop(info, async (page, vault) => {
    await openIssue(page);
    const panel = peek(page);
    const original = await panel.elementHandle();
    const title = panel.locator('[data-input=title]');
    const before = await title.inputValue();
    await title.fill('합성 제목 변경');
    await title.press('Enter');
    await expect.poll(() => source(vault)).toContain('합성 제목 변경');
    await panel.locator('[data-panel-open=more]').click();
    await panel.locator('[data-panel-pop=more] [data-action=undo]').click();
    await expect(title).toHaveValue(before);
    await page.evaluate(async path => {
      const { vault } = window.app!;
      await vault.rename(vault.getFileByPath(path)!, path.replace('.md', '-renamed.md'));
    }, path);
    await tick(page);
    await expect(panel.locator('.itop .mono')).toHaveText(id);
    await page.evaluate(async () => {
      const plugin = window.app!.plugins.plugins['mi-planner'] as unknown as { loadIndex(): Promise<void> };
      await plugin.loadIndex();
    });
    await tick(page);
    await expect(title).toHaveValue(before);
    expect(await original!.evaluate(el => el.isConnected && !el.hasAttribute('inert'))).toBe(true);
  });
});

test('고정한 사이드바에서 원본을 지워도 빈 안내가 남는다', async ({}, info) => {
  await desktop(info, async (page, vault) => {
    await openIssue(page);
    await peek(page).locator('.mi-peek-close').click();
    await expect(peek(page)).toHaveCount(0);
    await openInspectorDock(page);
    const dock = page.locator('.mod-right-split .mi-native-inspector');
    await expect(dock.locator('.itop .mono')).toHaveText(id);
    await trashMenu(page, dock.locator('.itop .mono'));
    await expect.poll(() => source(vault)).toBeNull();
    await expect(dock.getByText('선택한 항목이 없어요', { exact: true })).toBeVisible();
  });
});

for (const target of ['body', '목록']) {
  test(`초점이 ${target}에 있을 때 Esc로 상세 창을 닫는다`, async ({}, info) => {
    await desktop(info, async page => {
      await openIssue(page);
      if (target === 'body') await page.evaluate(() => (document.activeElement as HTMLElement).blur());
      else await list(page).focus();
      await expect(target === 'body' ? page.locator('body') : list(page)).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(peek(page)).toHaveCount(0);
      await expect(opener(page)).toBeFocused();
    });
  });
}

test('창 밖에서 조합 중이거나 이미 처리한 Esc와 다른 탭의 Esc는 상세를 닫지 않는다', async ({}, info) => {
  await desktop(info, async page => {
    await openIssue(page);
    await list(page).focus();
    await list(page).dispatchEvent('keydown', { key: 'Escape', isComposing: true });
    await list(page).dispatchEvent('keydown', { key: 'Escape', keyCode: 229 });
    await list(page).evaluate(el => el.addEventListener('keydown', e => e.preventDefault(), { once: true }));
    await page.keyboard.press('Escape');
    await expect(peek(page)).not.toHaveAttribute('inert');
    await page.evaluate(async () => {
      const ws = window.app!.workspace;
      const next = ws.createLeafBySplit(ws.activeLeaf!, 'vertical');
      await next.setViewState({ type: 'mi-kanban', active: true });
      ws.setActiveLeaf(next, { focus: true });
    });
    await expect(page.locator('.mi-kanban:visible')).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await expect(page.locator('body')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(peek(page).locator('.itop .mono')).toHaveText(id);
    await expect(peek(page)).not.toHaveAttribute('inert');
  });
});

test('창이 닫힌 뒤에도 알림의 되돌리기로 원문을 복원한다', async ({}, info) => {
  await desktop(info, async (page, vault) => {
    await openIssue(page);
    const before = await source(vault);
    expect(before).not.toBeNull();
    await trashMore(peek(page));
    await expect.poll(() => source(vault)).toBeNull();
    await expect(peek(page)).toHaveCount(0);
    const toast = page.locator('.mi-root:not(.mi-peek) > .toast.show');
    await expect(toast).toContainText('휴지통으로 옮겼어요');
    await toast.getByRole('button', { name: '되돌리기' }).click();
    await expect.poll(() => source(vault)).toBe(before);
    await expect(opener(page)).toBeVisible();
    await expect(peek(page)).toHaveCount(0);
  });
});

test('열었던 행이 사라지면 이웃 행이나 검색 결과 목록이 초점을 받는다', async ({}, info) => {
  await desktop(info, async page => {
    await openIssue(page);
    const neighbors = await opener(page).evaluate(button => {
      const row = button.closest('tr')!;
      return [row.previousElementSibling, row.nextElementSibling].map(el => el?.getAttribute('data-issue')).filter(Boolean);
    });
    await trashMenu(page, peek(page).locator('.itop .mono'));
    await expect(opener(page)).toHaveCount(0);
    await expect(peek(page)).toHaveCount(0);
    await tick(page);
    await expect.poll(() => list(page).evaluate((el, ids) => {
      const active = document.activeElement;
      const row = active?.closest('tr')?.getAttribute('data-issue');
      return active === el || !!row && el.contains(active) && ids.includes(row);
    }, neighbors)).toBe(true);
  });
});
