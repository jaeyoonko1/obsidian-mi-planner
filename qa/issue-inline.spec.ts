import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Locator, Page } from '../plugin/node_modules/@playwright/test/index.mjs';
import { issued, main, nav } from './auroraHarness';
import { openJournal, openInspectorDock, expect, test } from './harness';
import { boardUI, isolatedBoards, issueHashes, read, readBoard, restartBoards, shared } from './wp24-boardHelpers';
import { repo } from '../tools/vault-fixtures.mjs';

const path = (id: string) => `MI/이슈/${id}.md`;
const title = (scope: Locator) => scope.locator('[data-inline-add] [data-inline-input=title]');
const cell = (scope: Locator, id: string, field: string) =>
  scope.locator(`[data-inline-id="${id}"][data-inline-field="${field}"]`);
const fieldValue = (source: string, field: string) => {
  const value = new RegExp('^' + field + ': *(.*)$', 'm').exec(source)?.[1]?.trim();
  return value?.replace(/^(["'])(.*)\1$/, '$2');
};
const titleExists = async (vault: string, text: string) => {
  for (const name of Object.keys(await issueHashes(vault))) {
    if (fieldValue(await read(vault, `MI/이슈/${name}`), 'title') === text) return name.slice(0, -3);
  }
  return '';
};
const open = (page: Page, kind: string) => kind === 'week' || kind === 'month' ? openJournal(page, kind) : nav(page).locator(`[data-nav=${kind}]`).click();

async function add(scope: Locator, vault: string, text: string): Promise<string> {
  const taskAdd = scope.locator('.vh [data-a=add]');
  if (await taskAdd.isVisible() && !await title(scope).isVisible()) await taskAdd.click();
  const open = scope.locator('[data-inline-open]');
  if (await open.isVisible()) await open.click();
  await expect(title(scope)).toBeVisible();
  await title(scope).fill(text);
  await title(scope).press('Enter');
  await expect(title(scope)).toBeFocused();
  await expect(title(scope)).toHaveValue('');
  await expect.poll(() => titleExists(vault, text)).toMatch(/^T-\d+$/);
  return titleExists(vault, text);
}

test('WP38 inline matrix', async ({}, info) => {
  await isolatedBoards(info, async (page, vault) => {
    const center = main(page);
    await center.locator('[data-a=details]').click();
    await page.locator('.menu:visible').getByText('자세히 추가',{exact:true}).click();
    const planned = await add(center, vault, '오늘 바로 입력');
    expect(await read(vault, path(planned))).toMatch(/^planned: "2026-12-15"$/m);
    const form = center.locator('.today-compose');
    await form.locator('[data-inline-input=due]').fill('2026-12-15');
    await form.locator('[data-inline-input=assignee]').fill('나');
    await form.locator('[data-inline-input=priority]').selectOption('high');
    await form.locator('[data-inline-input=status]').selectOption('doing');
    const due = await add(center, vault, '납기 바로 입력');
    expect(await read(vault, path(due))).toMatch(/^due: "2026-12-15"$/m);
    for (const [key,value] of [['assignee','나'],['status','doing'],['priority','high']]) {
      expect(fieldValue(await read(vault,path(due)),key)).toBe(value);
    }
    await center.locator('[data-a=scope]').click();
    await page.locator('.menu:visible').getByText('중요·긴급만 보기',{exact:true}).click();
    const marked = await add(center, vault, '중요 바로 입력');
    expect(await read(vault, path(marked))).toMatch(/^mark: "star"$/m);

    await open(page, 'tasks');
    await center.locator('[data-f=done]').click();
    const done = await add(center, vault, '완료 바로 입력');
    expect(await read(vault, path(done))).toMatch(/^status: "done"$/m);
    await center.locator('[data-f=open]').click();
    const id = await add(center, vault, '열림 바로 입력');
    for (const [field, value, inputType] of [
      ['title', '제목 바로 수정', 'text'], ['due', '2026-12-19', 'text'],
      ['priority', 'high', 'select'],
      ...['doing', 'hold', 'todo', 'done'].map(value => ['status', value, 'select']),
    ]) {
      await cell(center, id, field).click();
      const input = center.locator(`[data-inline-editor] [data-inline-input=${field}]`);
      if (inputType === 'select') await input.selectOption(value);
      else await input.fill(value);
      await input.press('Enter');
      await expect(input).toHaveCount(0);
      await expect.poll(async () => fieldValue(await read(vault, path(id)), field)).toBe(value);
    }
    await center.locator('[data-f=done]').click();
    await expect(cell(center, id, 'title')).toHaveText('제목 바로 수정');

    await open(page, 'week');
    await center.locator('.jr-day[data-day="2026-12-17"] [data-jr-open]').click();
    await expect(center.locator('.mi-jr')).toHaveAttribute('data-ref', 'day:2026-12-17');
    await center.locator('[data-jr-view=week]').click();
    await expect(center.locator('.mi-jr')).toHaveAttribute('data-view', 'week');
    if (await center.locator('.jr-pane').isHidden()) await center.locator('[data-jr-todo]').click();
    if (await form.isHidden()) await center.locator('[data-a=expand-add]').click();
    const weeklyPlan = await add(form, vault, '주간 바로 입력 계획');
    expect(fieldValue(await read(vault, path(weeklyPlan)), 'planned')).toBe('2026-12-15');
    await form.locator('[data-inline-input=due]').fill('2026-12-17');
    const weekly = await add(form, vault, '주간 바로 입력 납기');
    const file = await read(vault, path(weekly));
    expect(fieldValue(file, 'planned')).toBe('2026-12-15');
    expect(fieldValue(file, 'due')).toBe('2026-12-17');
    await open(page, 'month');
    const friday = center.locator('.mog [data-day="2026-12-18"]');
    await friday.hover();
    await friday.locator('[data-issues-day]').click();
    const monthly = await add(center.locator('[data-day-panel]'), vault, '월간 바로 입력');
    expect(await read(vault, path(monthly))).toContain('planned: "2026-12-18"');
    await center.locator('[data-day-panel]').getByRole('button', { name: '닫기', exact: true }).click();
    await expect(center.locator('[data-day-panel]')).toHaveCount(0);

    await open(page, 'structure');
    const root = await add(center.locator('[data-structure-inline]'), vault, '구조 바로 입력');
    expect(await read(vault, path(root))).toMatch(/^parent: ""$/m);
    await center.locator('[data-mode=class]').click();
    const grouped = await add(center.locator('[data-inline-group=hold]'), vault, '보류 묶음 바로 입력');
    expect(fieldValue(await read(vault, path(grouped)), 'status')).toBe('hold');
    await center.locator('[data-mode=tree]').click();
    await boardUI(page).pick(shared);
    await openInspectorDock(page);
    await expect(issued(page).locator('[data-inline-open]')).toBeVisible();
    const linked = await add(issued(page), vault, '상세 하위 바로 입력');
    expect(await read(vault, path(linked))).toContain(`parent: "[[${shared}]]"`);
    await open(page, 'today');
    if (await center.locator('.jr-pane').isHidden()) await center.locator('[data-jr-todo]').click();
    await center.locator('[data-a=scope]').click();
    await page.locator('.menu:visible').getByText('중요·긴급만 보기',{exact:true}).click();
    const step = center.locator('.today-step').first();
    const stepId = await step.getAttribute('data-step');
    await step.click();
    const connected = await add(page.locator('.mi-peek'), vault, '상세 Step 바로 입력');
    expect(fieldValue(await read(vault, path(connected)), 'step')).toBe(stepId);
  });
});

test('WP38 inline assignee and labels', async ({}, info) => {
  await isolatedBoards(info, async (page, vault) => {
    const ui = boardUI(page);
    await ui.structure();
    await ui.pick(shared);
    await openInspectorDock(page);
    const detail = issued(page);
    await detail.locator('[data-panel-open=assignee]').click();
    const editor = detail.locator('[data-panel-pop=assignee] [data-input=assignee]');
    await editor.fill('가');
    await editor.press('Tab');
    await expect.poll(async () => fieldValue(await read(vault, path(shared)), 'assignee')).toBe('가');
    const label = detail.locator('[data-label-input]');
    const addLabel = detail.getByRole('button', { name: '+ 라벨', exact: true });
    for (const value of ['검토', '대기']) {
      await expect(label).toBeHidden();
      await addLabel.click();
      await expect(label).toBeFocused();
      await label.fill(value);
      await label.press('Enter');
      await expect(detail.getByRole('button', { name: value + ' 라벨 제거' })).toBeVisible();
    }
    await detail.getByRole('button', { name: '검토 라벨 제거' }).click();
    await expect(detail.getByRole('button', { name: '검토 라벨 제거' })).toBeHidden();
    await restartBoards(page, vault, info, async restarted => {
      await openInspectorDock(restarted);
      await expect(issued(restarted).locator('[data-panel-open=assignee]')).toContainText('가');
      await expect(issued(restarted).getByRole('button', { name: '대기 라벨 제거' })).toBeVisible();
      await expect(issued(restarted).getByRole('button', { name: '검토 라벨 제거' })).toBeHidden();
    });
  });
});

test('WP38 IME blur conflict', async ({}, info) => {
  await isolatedBoards(info, async (page, vault) => {
    await open(page, 'tasks');
    const center = main(page);
    const original = await issueHashes(vault);
    await center.locator('.vh [data-a=add]').click();
    await title(center).fill('한글 조합 중');
    await title(center).dispatchEvent('compositionstart');
    for (const [key, keyCode, ctrlKey] of [['Enter', 229, false], ['Tab', 9, false],
      ['ArrowDown', 40, false], ['k', 75, true]] as const) {
      await title(center).dispatchEvent('keydown', { key, keyCode, ctrlKey, bubbles: true, cancelable: true });
    }
    await expect(title(center)).toBeFocused();
    expect(await issueHashes(vault)).toEqual(original);
    await center.locator('[data-f=done]').click();
    await expect(title(center)).toHaveValue('한글 조합 중');
    await title(center).dispatchEvent('compositionend');
    await title(center).press('Escape');
    expect(await issueHashes(vault)).toEqual(original);
    const id = await add(center, vault, '충돌 확인');
    const button = cell(center, id, 'title');
    await button.click();
    const editor = center.locator('[data-inline-editor] [data-inline-input=title]');
    await editor.fill('보존할 초안');
    const before = await read(vault, path(id));
    await writeFile(join(vault, path(id)), before.replace('충돌 확인', '외부 제목'));
    await editor.press('Enter');
    await expect(center.locator('[data-inline-editor] [role=status]')).toContainText(/변경|최신/);
    await expect(editor).toHaveValue('보존할 초안');
    expect(await read(vault, path(id))).toContain('title: "외부 제목"');
  });
});

test('WP38 virtual inline focus', async ({}, info) => {
  await isolatedBoards(info, async (page, vault) => {
    await open(page, 'tasks');
    const center = main(page);
    const box = center.locator('#tl2');
    const first = box.locator('[data-inline-field=title]').first();
    const id = (await first.getAttribute('data-inline-id'))!;
    const before = await read(vault, path(id));
    await first.focus();
    await first.press('F2');
    const editor = box.locator('[data-inline-editor] [data-inline-input=title]');
    await editor.fill('취소할 긴 목록 초안');
    await box.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await expect(editor).toBeFocused();
    await editor.press('Escape');
    await expect(box).toBeFocused();
    await expect(cell(box, id, 'title')).toBeInViewport();
    expect(await read(vault, path(id))).toBe(before);
  }, {
    seed: async vault => {
      const template = await read(vault, path('T-0522'));
      for (let n = 1000; n < 1210; n++) {
        await writeFile(join(vault, path('T-' + n)), template.replace('T-0522', 'T-' + n));
      }
    },
  });
});

test('WP38 named structure creation', async ({}, info) => {
  await isolatedBoards(info, async (page, vault) => {
    const ui = boardUI(page);
    await ui.structure();
    const board = await ui.create('personal', '바로 입력 검증');
    await ui.importIssues([shared]);
    await ui.pick(shared);
    await ui.tree.locator('[data-inline-child]').click();
    const area = ui.tree.locator('[data-structure-inline]');
    await area.locator('[data-inline-input=assignee]').fill('가');
    await area.locator('[data-inline-input=due]').fill('2026-12-19');
    await area.locator('[data-inline-input=priority]').selectOption('high');
    const id = await add(area, vault, '명명 구조 하위');
    const saved = await read(vault, path(id));
    expect(saved).toMatch(/assignee: ["']?가/);
    expect(saved).toMatch(/due: ["']?2026-12-19/);
    expect(saved).toMatch(/priority: ["']?high/);
    expect(fieldValue(saved, 'parent')).toBe('');
    expect((await readBoard(vault, board)).placements[id].parent).toBe(shared);
    await ui.tree.locator('.st').focus();
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await readBoard(vault, board)).issueIds).not.toContain(id);
    await expect.poll(() => readdir(join(vault, 'MI/이슈'))).not.toContain(id + '.md');
    await ui.tree.locator('.st').focus();
    await page.keyboard.press('Control+Shift+z');
    await expect.poll(() => readdir(join(vault, 'MI/이슈'))).toContain(id + '.md');
    expect(await read(vault, path(id))).toBe(saved);
    await restartBoards(page, vault, info, async restarted => {
      const restored = boardUI(restarted);
      await expect(restored.current(board)).toBeVisible();
      expect((await readBoard(vault, board)).placements[id].parent).toBe(shared);
      expect(await read(vault, path(id))).toBe(saved);
    });
  });
});

for (const theme of ['dark', 'light'] as const) test(`WP38 inline visual ${theme}`, async ({}, info) => {
  await isolatedBoards(info, async page => {
    await open(page, 'tasks');
    await main(page).locator('.vh [data-a=add]').click();
    await expect(title(main(page))).toBeVisible();
    const screens = join(repo, 'qa/screens/WP-38');
    await mkdir(screens, { recursive: true });
    await expect(page.locator('.notice:visible')).toHaveCount(0, { timeout: 12000 });
    await page.screenshot({ path: join(screens, `inline-${theme}.png`) });
  }, { theme });
});
