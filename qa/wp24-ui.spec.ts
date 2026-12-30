import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Locator } from '../plugin/node_modules/@playwright/test/index.js';
import { desktop, issued, main, nav } from './auroraHarness';
import { openJournal, openInspectorDock, expect, test } from './harness';

const journal = (root: string, date: string) => join(root, 'MI', '일지', '2026', date + '.md');
const issue = (root: string, id: string) => join(root, 'MI', '이슈', id + '.md');
const day = (month: Locator, date: string) => month.locator(`.jr-month:not(.mi-ghost) [data-day="${date}"]`);
const miniEdit = (cell: Locator) => cell.getByRole('button', { name: /일지 편집/ });
const openDay = (cell: Locator) => cell.getByRole('button', { name: /일지 열기/ });
const editor = (month: Locator) => month.locator('[data-day-panel]');
const weekend = (month: Locator) => month.getByRole('button', { name: /^주말 (숨기기|보기)$/ });

test('WP-24 월간 조합키와 셀 재생성', async ({}, info) => {
  await desktop(info, async (page, root) => {
    const calendar = () => openJournal(page, 'month');
    await calendar();
    const month = main(page);
    const cell = day(month, '2026-12-14');
    const panel = editor(month);
    const open = openDay(cell);
    const edit = miniEdit(cell);

    // Only one day participates in Tab order. Move one week down in the default layout.
    await openDay(day(month, '2026-12-07')).press('ArrowDown');
    await expect(open).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(main(page).locator('.jr-head h1')).toContainText('12월 14일 월요일');
    await calendar();
    await open.focus();
    await expect(open).toBeFocused();

    const imeEvents = [{ isComposing: true, keyCode: 0 }, { isComposing: false, keyCode: 229 }];
    for (const ime of imeEvents) {
      await open.dispatchEvent('keydown', { key: 'F2', bubbles: true, cancelable: true, ...ime });
      await expect(panel).toHaveCount(0);
      await expect(page.locator('.rename-textarea')).toHaveCount(0);
    }
    await page.keyboard.press('Tab');
    await expect(edit).toBeFocused();
    await page.keyboard.press('Enter');
    const text = panel.getByRole('textbox', { name: 'MI 편집기' });
    await expect(text).toBeFocused();
    for (const ime of imeEvents) {
      await text.evaluate((el, opts) => {
        const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, ...opts });
        if (!(event.isComposing || event.keyCode === 229)) throw Error('Invalid IME event');
        el.dispatchEvent(event);
      }, ime);
      await expect(text).toBeFocused();
    }

    await text.locator('.le-t').filter({ hasText: 'MT-03' }).first().click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' 합성 평일 편집');
    await weekend(month).click();
    await expect(weekend(month)).toHaveAttribute('aria-pressed', 'false');
    await expect(text).toContainText('합성 평일 편집');
    await panel.getByRole('button', { name: '닫기', exact: true }).click();
    await expect(panel).toHaveCount(0);
    await expect(open).toBeFocused();
    await expect.poll(() => readFile(journal(root, '2026-12-14'), 'utf8')).toContain('합성 평일 편집');

    await page.keyboard.press('F2');
    await expect(text).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(open).toBeFocused();
  }, 'light', 'normal');
});

test('WP-24 주말 숨김은 충돌 초안을 보존하고 저장 후 주말 버튼으로 복귀한다', async ({}, info) => {
  await desktop(info, async (page, root) => {
    await openJournal(page, 'month');
    const month = main(page);
    const saturday = day(month, '2026-12-12');
    const file = journal(root, '2026-12-12');
    const original = await readFile(file, 'utf8');
    const toggle = weekend(month);
    const panel = editor(month);
    const text = panel.getByRole('textbox', { name: 'MI 편집기' });
    await miniEdit(saturday).press('Enter');
    await text.locator('.le-t').first().click();
    await page.keyboard.press('Control+End');

    // Keep the autosave timer pending while a separate writer changes the file.
    const now = new Date('2026-12-15T09:10:00+09:00');
    await page.clock.install({ time: now });
    await page.clock.pauseAt(new Date(now.getTime() + 1000));
    await page.keyboard.insertText(' 합성 주말 초안');
    const outside = original + '\n합성 외부 변경\n';
    await writeFile(file, outside, 'utf8');
    await toggle.press('Enter');
    await expect(panel.locator('.le-conflict')).toBeVisible();
    await expect(text).toContainText('합성 주말 초안');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(saturday).toBeVisible();
    expect(await readFile(file, 'utf8')).toBe(outside);

    await page.clock.resume();
    await panel.getByRole('button', { name: '내 글로 저장', exact: true }).click();
    await expect.poll(() => readFile(file, 'utf8')).toContain('합성 주말 초안');
    await text.locator('.le-t').first().click();
    await page.keyboard.press('Control+End');
    await page.keyboard.insertText(' 저장 후 숨김');
    await toggle.press('Enter');
    await expect(panel).toHaveCount(0);
    await expect(saturday).toHaveCount(0);
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(await readFile(file, 'utf8')).toContain('합성 주말 초안 저장 후 숨김');
  });
});

test('WP-24 월간 드롭은 계획일과 일지 줄을 옮기고 취소로 원본을 복원한다', async ({}, info) => {
  await desktop(info, async (page, root) => {
    await openJournal(page, 'month');
    const month = main(page);
    const source = day(month, '2026-12-14').locator('[data-iss=T-0512]');
    const target = day(month, '2026-12-17');
    const origin = journal(root, '2026-12-14');
    const destination = journal(root, '2026-12-17');
    const issueFile = issue(root, 'T-0512');
    const paths = [origin, destination, issueFile];
    const original = await Promise.all(paths.map(path => readFile(path, 'utf8')));

    await source.dragTo(miniEdit(target));
    await expect(target.locator('[data-iss=T-0512]')).toBeVisible();
    await expect.poll(() => readFile(issueFile, 'utf8')).toMatch(/planned: ["']?2026-12-17/);
    expect(await readFile(issueFile, 'utf8')).toMatch(/due: ["']?2026-12-19/);
    const toast = month.locator('.toast.show');
    await expect(toast).toContainText('줄도 옮김 · 납기 그대로');
    expect(await readFile(origin, 'utf8')).not.toContain('[[T-0512');
    expect(await readFile(destination, 'utf8')).toContain('[[T-0512');
    await toast.getByRole('button', { name: '되돌리기' }).click();
    await expect.poll(() => Promise.all(paths.map(path => readFile(path, 'utf8')))).toEqual(original);
  });
});

async function toastLayout(toast: Locator) {
  return toast.evaluate(element => {
    const text = element.querySelector('span')!;
    const button = element.querySelector('button')!;
    const split = element.closest('.mod-right-split')!.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    const action = button.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(text);
    const lines = new Set([...range.getClientRects()].map(rect => rect.top)).size;
    return {
      lines,
      panelWidth: Math.round(split.width),
      textWidth: Math.round(text.getBoundingClientRect().width),
      actionWidth: button.offsetWidth,
      centered: Math.abs((box.left + box.right) / 2 - innerWidth / 2) <= 1,
      fitsPanelWidth: box.width <= split.width,
      aboveStatus: box.bottom <= document.querySelector('.status-bar')!.getBoundingClientRect().top,
      actionInside: action.left >= box.left && action.right <= box.right &&
        action.top >= box.top && action.bottom <= box.bottom &&
        button.contains(document.elementFromPoint(action.x + action.width / 2, action.y + action.height / 2)),
    };
  });
}

test('WP-24 상세 저장 토스트는 300px 패널에서 문구와 되돌리기를 보여 준다', async ({}, info) => {
  await desktop(info, async (page, root) => {
    await nav(page).locator('[data-nav=structure]').click();
    await main(page).locator('.str[data-issue=T-0509] .lvi').click();
    await openInspectorDock(page);
    const inspector = issued(page);
    const split = page.locator('.mod-right-split:has(.mi-native-inspector)');
    await split.evaluate(element => { (element as HTMLElement).style.width = '300px'; });
    const toast = split.locator('.mi-root > .toast.show');
    const path = issue(root, 'T-0509');
    const original = await readFile(path, 'utf8');

    for (const width of [1440, 1280, 1024]) {
      await page.setViewportSize({ width, height: 900 });
      if (width < 1180) {
        await page.waitForFunction(() => window.app!.workspace.rightSplit.collapsed);
        await page.evaluate(() => window.app!.workspace.rightSplit.expand());
        await expect(split).toBeVisible();
      }
      const dueControl = inspector.locator('[data-panel-open=due]');
      await expect(dueControl).toBeVisible();
      await expect(async () => {
        const chip = inspector.locator('[data-panel-pop=due] [data-value="2026-12-18"]').first();
        if (!await chip.isVisible()) await dueControl.click();
        await expect(chip).toBeVisible({timeout:500});
      }).toPass({timeout:4000});
      await inspector.locator('[data-panel-pop=due] [data-value="2026-12-18"]').first().click();
      await expect(toast).toBeVisible();
      const short = await toastLayout(toast);
      console.log('WP-24 short toast', width, short);
      // The message names the issue, the field and the new value, so a 300px panel may need two lines.
      expect(short.lines).toBeLessThanOrEqual(2);
      expect(short).toMatchObject({ panelWidth: 300, centered: true, fitsPanelWidth: true, aboveStatus: true, actionInside: true });
      await expect.poll(() => readFile(path, 'utf8')).toMatch(/due: ["']?2026-12-18/);

      // The shared stack is centered above the status bar. Keep the inspector's wrapping budget.
      await toast.locator(':scope > span').evaluate(element => {
        element.textContent = 'T-0512 할 날 12/14 → 12/17 · 줄도 옮김 · 납기 그대로';
      });
      const long = await toastLayout(toast);
      console.log('WP-24 long toast', width, long);
      expect(long.lines).toBeGreaterThan(1);
      expect(long).toMatchObject({ actionWidth: short.actionWidth, centered: true, fitsPanelWidth: true, aboveStatus: true, actionInside: true });
      const undo = toast.getByRole('button', { name: '되돌리기' });
      await undo.click({ trial: true });
      await undo.press('Enter');
      await expect(toast).toHaveCount(0);
      await expect.poll(() => readFile(path, 'utf8')).toBe(original);
    }
  });
});

test('WP-24 상세 저장 토스트는 다음 쓰기와 5초 뒤에 만료된다', async ({}, info) => {
  await desktop(info, async (page, root) => {
    await nav(page).locator('[data-nav=structure]').click();
    await main(page).locator('.str[data-issue=T-0509] .lvi').click();
    await openInspectorDock(page);
    const inspector = issued(page);
    const toast = page.locator('.mod-right-split .mi-root > .toast.show');
    const path = issue(root, 'T-0509');
    await page.clock.install({ time: new Date('2026-12-15T09:10:00+09:00') });

    await inspector.locator('[data-panel-open=due]').click();
    await inspector.locator('[data-panel-pop=due] [data-value="2026-12-18"]').first().click();
    await expect(toast).toBeVisible();
    const previous = await toast.elementHandle();
    await inspector.locator('[data-panel-open=due]').click();
    await inspector.locator('[data-panel-pop=due] input[data-input=due]').fill('2026-12-19');
    await expect.poll(() => readFile(path, 'utf8')).toMatch(/due: ["']?2026-12-19/);
    await expect(toast).toBeVisible();
    expect(await previous.evaluate(element => element.isConnected)).toBe(false);

    await page.clock.fastForward(5000);
    await expect(toast).toHaveCount(0);
    expect(await readFile(path, 'utf8')).toMatch(/due: ["']?2026-12-19/);
  });
});
