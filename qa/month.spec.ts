import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page, TestInfo } from '../plugin/node_modules/@playwright/test/index.js';
import { generatePerf } from '../tools/gen-perf.mjs';
import { issueMarkdown, repo } from '../tools/vault-fixtures.mjs';
import { desktop, main, monitorPageErrors, nav, setup, tick } from './auroraHarness';
import { settleJournal, openJournal, closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';
import { M } from '../plugin/src/ui/spring';
import { restartBoards } from './wp24-boardHelpers';

const today = '2026-12-15';
const monday = '2026-12-14';
const now = new Date(today + 'T09:10:00+09:00');
const viewport = { width: 1440, height: 900 };
const cell = (page: Page, date: string) => main(page).locator('.jr-month:not(.mi-ghost) .mog > .c[data-day="' + date + '"]');
const openDay = (page: Page, date: string) => cell(page, date).locator('button[data-day-open]');
const panel = (page: Page) => main(page).locator('section.mi-month-edit[role=dialog][data-day-panel]');
const editor = (page: Page) => panel(page).getByRole('textbox', { name: 'MI 편집기' });
const addTitle = (page: Page) => panel(page).locator('[data-inline-add] [data-inline-input=title]');
const journal = (root: string) => join(root, 'MI/일지/2026', monday + '.md');
const heading = (page: Page) => main(page).locator('.jr-head h1');
const axisButton = (page: Page) => main(page).locator('.jr-month-tools [data-axis]');

async function openMonth(page: Page) {
  await openJournal(page, 'month');
  await expect(heading(page)).toHaveText('12월 2026년');
  await expect(main(page).locator('.mo > .mog > .c')).toHaveCount(35);
  await tick(page);
}

async function checkDayActions(day: ReturnType<typeof cell>, hovered = true) {
  for (const selector of ['[data-mini-edit]', '[data-issues-day]']) {
    const button = day.locator(selector);
    await expect(button).toHaveCSS('opacity', hovered ? '1' : '0');
    const size = await button.locator('svg').evaluate(svg => {
      const { width, height } = svg.getBoundingClientRect();
      return [width, height];
    });
    for (const px of size) expect(px).toBeCloseTo(14 * 12.5 / 13, 1);
  }
}

async function checkAxis(page: Page, axis: 'across' | 'down') {
  const across = axis === 'across';
  const grid = main(page).locator('.mo > .mog.' + axis);
  await expect(axisButton(page)).toHaveAttribute('data-axis', axis);
  await expect(axisButton(page)).toHaveAttribute('aria-pressed', String(!across));
  // Wait for the actual positions, not just the class that starts the transition.
  await expect.poll(() => grid.evaluate((el, across) => {
    const boxes = [...el.querySelectorAll<HTMLElement>('.c[data-day]')].map(c => c.getBoundingClientRect());
    return boxes.length === 35 && boxes.every((box, i) => {
      const week = i - i % 7, day = i % 7;
      const col = across ? day : week, row = across ? week : day;
      return box.width > 0 && box.height > 0 && box.x === boxes[col].x && box.y === boxes[row].y &&
        (!col || box.x >= boxes[col - (across ? 1 : 7)].right - 1) &&
        (!row || box.y >= boxes[row - (across ? 7 : 1)].bottom - 1);
    });
  }, across)).toBe(true);
}

test('WP49 월간 · 기본 방향, 한글 V, 칸 재사용과 재시작 후 방향 복원', async ({}, info: TestInfo) => {
  await desktop(info, async (page, root) => {
    await openMonth(page);
    await checkAxis(page, 'across');
    const view = main(page);
    await expect(view.locator('button button')).toHaveCount(0);
    await expect(view.locator('.mog .c[role=group][tabindex="-1"]')).toHaveCount(35);
    const grid = view.locator('.mog');
    const original = await grid.evaluateHandle(el => [...el.querySelectorAll('.c[data-day]')]);
    const focus = openDay(page, monday);
    await focus.focus();
    await focus.dispatchEvent('keydown', { key: 'ㅍ', code: 'KeyV', bubbles: true, cancelable: true });
    await checkAxis(page, 'down');
    await expect(focus).toBeFocused();
    expect(await grid.evaluate((el, before) => [...el.querySelectorAll('.c[data-day]')]
      .every((node, i) => node === before[i]), original)).toBe(true);
    await original.dispose();
    await expect.poll(async () => JSON.parse(await readFile(join(root, 'MI/.mi/state.json'), 'utf8')).calendarMonthAxis).toBe('down');
    // The shared restart helper recognizes the restored Structure tab or the trust prompt.
    await nav(page).locator('[data-nav=structure]').click();
    await expect(main(page).locator('.mi-structure')).toBeVisible();
    await restartBoards(page, root, info, async restarted => {
      await openMonth(restarted);
      await checkAxis(restarted, 'down');
      await axisButton(restarted).click();
      await checkAxis(restarted, 'across');
    });
  });
});

test('WP49 월간 · 방향키, 칸 안 Tab, 해 넘김과 오늘 복귀', async ({}, info: TestInfo) => {
  await desktop(info, async page => {
    await openMonth(page);
    const view = main(page);
    const next = view.locator('[data-jr-nav=next]');
    const prev = view.locator('[data-jr-nav=prev]');
    await next.click();
    await expect(heading(page)).toHaveText('1월 2027년');
    await settleJournal(page);
    await expect(heading(page)).toHaveAttribute('title', /지남 0$/);
    await expect(openDay(page, '2027-01-15')).toBeFocused();
    await expect(cell(page, '2027-01-31')).toBeVisible();
    await prev.click();
    await expect(heading(page)).toHaveText('12월 2026년');
    await settleJournal(page);
    await expect(openDay(page, today)).toBeFocused();
    await openDay(page, monday).press('PageDown');
    await expect(heading(page)).toHaveText('1월 2027년');
    await settleJournal(page);
    await expect(openDay(page, '2027-01-14')).toBeFocused();
    await page.keyboard.press('PageUp');
    await expect(openDay(page, monday)).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(openDay(page, today)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(openDay(page, '2026-12-22')).toBeFocused();
    await page.keyboard.press('v');
    await checkAxis(page, 'down');
    await page.keyboard.press('ArrowLeft');
    await expect(openDay(page, today)).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(openDay(page, monday)).toBeFocused();
    const active = cell(page, monday);
    expect(await view.locator('.jr-month:not(.mi-ghost) .mog .c').evaluateAll(days => days.filter(d =>
      [...d.querySelectorAll('button')].some(b => b.tabIndex >= 0)).map(d => d.getAttribute('data-day')))).toEqual([monday]);
    for (const selector of ['[data-mini-edit]', '[data-issues-day]', '.it[data-iss=T-0512]']) {
      await page.keyboard.press('Tab');
      await expect(active.locator(selector)).toBeFocused();
    }
    await openDay(page, '2026-11-30').press('ArrowLeft');
    await expect(openDay(page, '2026-11-30')).toBeFocused();
    await prev.click();
    await expect(heading(page)).toHaveText('11월 2026년');
    await settleJournal(page);
    await page.keyboard.press('t');
    await expect(heading(page)).toHaveText('12월 2026년');
    await settleJournal(page);
    await next.click();
    await expect(heading(page)).toHaveText('1월 2027년');
    await settleJournal(page);
    await view.locator('[data-jr-nav=today]').click();
    await expect(cell(page, today)).toHaveClass(/\btod\b/);
  });
});

test('WP49 월간 · 조합키, 조합 코드 229, 수정키와 입력란은 월간 단축키에서 제외', async ({}, info: TestInfo) => {
  await desktop(info, async page => {
    await openMonth(page);
    await main(page).locator('[data-jr-nav=prev]').click();
    const focus = openDay(page, '2026-11-16');
    await focus.focus();
    const shortcuts = [['ㅍ', 'KeyV'], ['ㅅ', 'KeyT'], ['ㅜ', 'KeyN'], ['PageUp', 'PageUp'], ['PageDown', 'PageDown']];
    for (const guard of [{ isComposing: true }, { keyCode: 229 }, { ctrlKey: true }, { altKey: true }, { metaKey: true }]) {
      for (const [key, code] of shortcuts) {
        if (guard.altKey && (code === 'PageUp' || code === 'PageDown')) continue;
        await focus.dispatchEvent('keydown', { key, code, ...guard, bubbles: true, cancelable: true });
        await tick(page);
        if (guard.ctrlKey && (code === 'PageUp' || code === 'PageDown')) {
          // Obsidian owns tab switching. Inspect the original leaf even when it is hidden.
          const month = page.locator('.workspace-leaf-content[data-type=mi-today] .mi-jr[data-view=month]');
          await expect(month.locator('.jr-head h1')).toHaveText('11월 2026년');
          await expect(month.locator('.jr-month:not(.mi-ghost) .mog.across')).toHaveCount(1);
          await expect(month.locator('[data-day-panel]')).toHaveCount(0);
          await page.locator('.mod-root .workspace-tab-header-inner-title').filter({ hasText: /^일지$/ }).click();
          await focus.focus();
        }
        await expect(heading(page)).toHaveText('11월 2026년');
        await expect(main(page).locator('.jr-month:not(.mi-ghost) .mog.across')).toBeVisible();
        await expect(panel(page)).toHaveCount(0);
        if (guard.altKey && code === 'KeyN') {
          // Alt+N opens the create dialog from anywhere, and Esc returns to the same day.
          await expect(page.locator('dialog[open]')).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(page.locator('dialog[open]')).toHaveCount(0);
          await focus.focus();
        }
      }
    }
    await focus.press('Alt+PageDown');
    await expect(heading(page)).toHaveText('12월 2026년');
    await settleJournal(page);
    await openDay(page, '2026-12-16').press('Alt+PageUp');
    await expect(heading(page)).toHaveText('11월 2026년');
    await settleJournal(page);
    await focus.press('n');
    await expect(addTitle(page)).toBeFocused();
    await addTitle(page).pressSequentially('vtn');
    await addTitle(page).press('PageDown');
    await expect(addTitle(page)).toHaveValue('vtn');
    await expect(heading(page)).toHaveText('11월 2026년');
    await settleJournal(page);
    await expect(main(page).locator('.jr-month:not(.mi-ghost) .mog.across')).toBeVisible();
    await addTitle(page).fill('');
    await panel(page).getByRole('button', { name: '닫기', exact: true }).click();
    await expect(panel(page)).toHaveCount(0);
    await nav(page).locator('[data-nav=today]').press('v');
    await expect(main(page).locator('.jr-month:not(.mi-ghost) .mog.across')).toBeVisible();
  });
});

test('WP49 월간 · 요약 중복 제거, n개 더, 날짜 창과 탭 안 이슈 상세', async ({}, info: TestInfo) => {
  await desktop(info, async page => {
    await openMonth(page);
    await expect(heading(page)).toHaveAttribute('title', '일지 5일 · 이슈 9 · 완료 1 · 지남 1');
    await expect(cell(page, '2026-12-12').locator('.it.due.late[data-iss=T-0520]')).toBeVisible();
    await expect(main(page).locator('.mog .it.late.due')).toHaveCount(1);
    await expect(main(page).locator('.mog .it.late:not([data-iss=T-0520])')).toHaveCount(0);
    const current = cell(page, today);
    await expect(current.locator('.jl').first()).toContainText('09:10');
    const more = current.locator('button[data-issues-expand]');
    await expect(more).toHaveText((5 - await current.locator('.it').count()) + '개 더');
    await current.locator('.it').last().focus();
    await page.keyboard.press('Tab');
    await expect(more).toBeFocused();
    await more.click();
    const popup = panel(page);
    await expect(popup).toHaveCount(1);
    await expect(editor(page)).toContainText('09:10');
    await expect(editor(page).locator('.tchip')).toHaveCount(5);
    await expect(popup.locator('.ir[data-iss]')).toHaveCount(0);
    await expect(popup.locator('[data-pop-open-day]')).toBeVisible();
    await expect(main(page).locator('.jr-top [data-owner=month] .jr-ribbon:visible')).toHaveCount(1);
    await expect(popup.locator('.jr-ribbon')).toHaveCount(0);
    await expect(popup).not.toHaveAttribute('data-day');
    await expect(addTitle(page)).not.toBeFocused();
    await expect(main(page).locator('button button')).toHaveCount(0);
    await expect(editor(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(popup).toHaveCount(0);
    await expect(openDay(page, today)).toBeFocused();
    const issue = cell(page, monday).locator('button.it[draggable=true][data-iss=T-0512]');
    await expect(issue).toHaveAttribute('title', /할 날.*T-0512/);
    await issue.click();
    const leaf = page.locator('.workspace-leaf-content:visible').filter({has: page.locator('.mi-jr[data-view=month]:visible')});
    await expect(leaf.getByRole('dialog', {name:'MI 상세'}).locator('.itop .mono')).toHaveText('T-0512');
    await expect(page.locator('.mod-root .mi-jr:visible')).toHaveAttribute('data-view', 'month');
  });
});

test('WP49 월간 · 납기 표시를 끌면 계획과 연결 줄만 이동하고 되돌리면 파일이 복구된다', async ({}, info: TestInfo) => {
  await desktop(info, async (page, root) => {
    await openMonth(page);
    const paths = [journal(root), join(root, 'MI/일지/2026/2026-12-17.md'), join(root, 'MI/이슈/T-0512.md')];
    const readAll = () => Promise.all(paths.map(path => readFile(path, 'utf8')));
    const original = await readAll();
    const flag = cell(page, '2026-12-19').locator('button.it.due[data-iss=T-0512]');
    await expect(flag).toHaveAttribute('title', /납기.*T-0512/);
    await expect(flag).not.toHaveClass(/\blate\b/);
    await expect(flag.locator('.mi-ring')).toBeVisible();
    await expect(flag).toHaveAccessibleName(/^납기 · T-0512 · 진행/);
    await expect(flag.locator('[data-cal-icon=flag] svg')).toBeVisible();
    await expect(main(page).locator('.jr-month:not(.mi-ghost) .it.done [data-cal-icon=flag]')).toHaveCount(0);
    await flag.dragTo(openDay(page, '2026-12-17'));
    const undo = main(page).locator('.toast.show').getByRole('button', { name: '되돌리기' });
    await expect(undo).toBeVisible();
    const [source, target, issue] = await readAll();
    expect(source).not.toContain('[[T-0512');
    expect(target).toContain('[[T-0512');
    expect(issue).toMatch(/planned: ["']?2026-12-17/);
    expect(issue).toMatch(/due: ["']?2026-12-19/);
    await expect(flag).toBeVisible();
    await undo.click();
    await expect.poll(readAll).toEqual(original);
    await expect(cell(page, monday).locator('.it[data-iss=T-0512]')).toBeVisible();
  });
});

async function typeDraft(page: Page, text: string) {
  await expect(panel(page)).toHaveClass(/\bediting\b/);
  await expect(editor(page)).toBeFocused();
  const first = editor(page).locator('.le-t').first();
  await first.click();
  await first.evaluate(el => getSelection()!.collapse(el, el.childNodes.length));
  await page.keyboard.insertText(text);
  await expect(editor(page)).toContainText(text.trim());
}

test('WP49 월간 · 칸 작업 버튼, 날짜 창 미연결 이슈와 추가 입력란', async ({}, info: TestInfo) => {
  await desktop(info, async page => {
    // Linked tasks already appear in the editor. Exercise standalone issue rows here.
    await page.evaluate(async () => {
      const v = window.app!.vault;
      const f = v.getFileByPath('MI/일지/2026/2026-12-15.md')!;
      await v.process(f, source => source.replace(/ \[\[T-\d+\]\]/g,''));
    });
    await openMonth(page);
    const day = cell(page, today);
    await day.hover();
    await checkDayActions(day);
    await day.locator('[data-issues-expand]').click();
    await page.mouse.move(0, 0);
    const popup = panel(page);
    await expect(editor(page)).toBeFocused();
    await checkDayActions(day, false);
    const rows = popup.locator('.mi-month-list .ir');
    await expect(rows).toHaveCount(5);
    await expect(rows.locator('.mi-inline-meta:visible')).toHaveCount(0);
    await expect(rows.locator('.mk.star')).toBeVisible();
    await expect(rows.locator('.mk.urgent')).toBeVisible();
    expect(await rows.evaluateAll(items => items.every((row, i) => {
      const box = row.getBoundingClientRect();
      const [check, title, due] = ['.ck', '.tt', '[data-inline-field=due]'].map(s => row.querySelector(s)!.getBoundingClientRect());
      const mid = check.top + check.height / 2;
      return (!i || items[i - 1].getBoundingClientRect().bottom <= box.top + 1) &&
        [check, title, due].every(r => r.width > 0 && r.top >= box.top - 1 && r.bottom <= box.bottom + 1 && r.top <= mid && r.bottom >= mid) &&
        check.right <= title.left && title.right <= due.left;
    }))).toBe(true);
    const selected = popup.locator('.mi-month-list .ir.sel');
    const paint = () => selected.evaluate(el => getComputedStyle(el, '::before').backgroundColor);
    const idle = await paint();
    await selected.locator('.tt').focus();
    await expect.poll(paint).not.toBe(idle);
    const title = addTitle(page);
    const extras = popup.locator('[data-inline-add] > :is([data-inline-input]:not([data-inline-input=title]), [data-inline-create]):visible');
    await expect(title).toBeVisible();
    await expect(extras).toHaveCount(0);
    await title.focus();
    await expect.poll(paint).toBe(idle);
    await expect(extras).toHaveCount(5);
    await title.fill('합성 입력 유지');
    await popup.focus();
    await expect(extras).toHaveCount(5);
    await title.fill('');
    await popup.focus();
    await expect(extras).toHaveCount(0);
    await popup.press('Escape');
    await expect(popup).toHaveCount(0);
    await openDay(page, '2026-12-31').press('n');
    await expect(title).toBeFocused();
    await expect(extras).toHaveCount(5);
    await expect(popup).toBeInViewport({ ratio: 0.99 });
  });
});

test('WP49 월간 · 날짜 창을 연 채 한 번에 추가 취소와 할일 이동', async ({}, info: TestInfo) => {
  await desktop(info, async (page, root) => {
    await openMonth(page);
    await openDay(page, monday).press('n');
    const title = addTitle(page);
    const added = panel(page).locator('.ir .tt, .le-l:has(.tchip) .le-t').filter({ hasText: /^합성 추가 취소$/ });
    await title.fill('합성 추가 취소');
    await title.press('Enter');
    await expect(added).toHaveCount(1);
    await expect(added).toBeVisible();
    await main(page).locator('.toast.show').getByRole('button', { name: '되돌리기' }).click();
    await expect(added).toHaveCount(0);
    await expect(panel(page)).toBeVisible();
    await expect(heading(page)).toHaveAttribute('title', /· 이슈 9 ·/);
    await editor(page).locator('.le-t').first().click();
    await typeDraft(page, ' 합성 할일 이동 저장');
    await nav(page).locator('[data-nav=tasks]').click();
    await expect(page.locator('.workspace-leaf-content[data-type=mi-tasks]:visible')).toBeVisible();
    await expect.poll(() => readFile(journal(root), 'utf8')).toContain('합성 할일 이동 저장');
    await expect(page.locator('.mi-jr[data-view=month] [data-day-panel]')).toHaveCount(0);
  });
});

test('WP49 월간 · 연필 편집, 전환 중 초안 유지, 바깥 클릭과 Esc 저장', async ({}, info: TestInfo) => {
  await desktop(info, async (page, root) => {
    await openMonth(page);
    const date = cell(page, monday);
    const popup = panel(page);
    const read = () => readFile(journal(root), 'utf8');
    await date.hover();
    await date.locator('[data-mini-edit]').click();
    await typeDraft(page, ' 합성 전환 저장');
    await axisButton(page).click();
    await checkAxis(page, 'down');
    await expect(popup).toHaveCount(1);
    await expect(editor(page)).toContainText('합성 전환 저장');
    await expect(date).toHaveClass(/\bopen\b/);
    // Another date switches the editor. A click on a weekday header dismisses it.
    const outside = await main(page).locator('.mog').evaluate(grid => {
      for (const button of grid.querySelectorAll<HTMLElement>('.c:not(.open) [data-day-open]')) {
        const rect = button.getBoundingClientRect();
        if (button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))) {
          return button.closest<HTMLElement>('[data-day]')!.dataset.day!;
        }
      }
      throw Error('No date button outside the editor');
    });
    await openDay(page, outside).click();
    await expect(popup).toHaveAttribute('data-day-panel', outside);
    await expect(editor(page)).toBeFocused();
    await main(page).locator('.mog .wd').first().click();
    await expect(popup).toHaveCount(0);
    await expect(openDay(page, outside)).toBeFocused();
    await openDay(page, monday).focus();
    await expect.poll(read).toContain('합성 전환 저장');
    await page.keyboard.press('F2');
    await typeDraft(page, ' 합성 Esc 저장');
    await page.keyboard.press('Escape');
    await expect(popup).toHaveCount(0);
    await expect(openDay(page, monday)).toBeFocused();
    await expect.poll(read).toContain('합성 전환 저장 합성 Esc 저장');
    await date.hover();
    await date.locator('[data-issues-day]').click();
    await expect(addTitle(page)).toBeFocused();
    await popup.locator('[data-pop-open-day]').click();
    await expect(main(page).locator('.jr-days:not(.mi-ghost) .jr-day.selected .jr-editor:visible .le')).toContainText('합성 Esc 저장');
  });
});

test('WP49 월간 · 저장 충돌 시 닫기와 달 이동을 막고 초안과 외부 변경을 보존한다', async ({}, info: TestInfo) => {
  await desktop(info, async (page, root) => {
    await openMonth(page);
    const path = journal(root);
    const outside = await readFile(path, 'utf8') + '\n합성 외부 변경\n';
    await openDay(page, monday).press('F2');
    await expect(editor(page)).toBeFocused();
    await editor(page).locator('.le-t').first().click();
    await page.keyboard.press('End');
    // Prevent autosave from winning the race against the external writer.
    await page.clock.install({ time: now });
    await page.clock.pauseAt(new Date(+now + 1000));
    try {
      await page.keyboard.insertText(' 합성 충돌 초안');
      await writeFile(path, outside);
      await page.keyboard.press('Escape');
      await expect(panel(page).locator('.le-conflict')).toBeVisible();
      await main(page).locator('[data-jr-nav=next]').press('Enter');
      await expect(panel(page).locator('.le-conflict')).toBeVisible();
      await expect(editor(page)).toContainText('합성 충돌 초안');
      await expect(heading(page)).toHaveText('12월 2026년');
      expect(await readFile(path, 'utf8')).toBe(outside);
    } finally {
      await page.clock.resume();
    }
    await panel(page).getByRole('button', { name: '내 글로 저장', exact: true }).click();
    await expect.poll(() => readFile(path, 'utf8')).toContain('합성 충돌 초안');
    await main(page).locator('[data-jr-nav=next]').click();
    await expect(heading(page)).toHaveText('1월 2027년');
    await settleJournal(page);
    await expect(panel(page)).toHaveCount(0);
  });
});

test('WP49 월간 · 동작 줄이기에서는 칸 이동 애니메이션 생략', async ({}, info: TestInfo) => {
  await desktop(info, async page => {
    await openMonth(page);
    for (const reducedMotion of ['no-preference', 'reduce'] as const) {
      await page.emulateMedia({ reducedMotion });
      const axis = reducedMotion === 'reduce' ? 'across' : 'down';
      const durations = await axisButton(page).evaluate(async button => {
        const grid = button.closest('.mi-jr')!.querySelector('.mog')!;
        (button as HTMLButtonElement).click();
        await new Promise(requestAnimationFrame);
        return [...grid.querySelectorAll('.c')].flatMap(c => c.getAnimations()
          .map(a => a.effect as KeyframeEffect)
          .filter(effect => effect.getKeyframes().some(frame => frame.transform))
          .map(effect => effect.getTiming().duration));
      });
      if (reducedMotion === 'reduce') expect(durations).toEqual([]);
      else expect(durations).toContain(M.move.duration);
      await checkAxis(page, axis);
    }
  });
});

test('WP49 월간 · 좁은 폭은 제목을 감추고 날짜 창에서 일지와 이슈를 보여 준다', async ({}, info: TestInfo) => {
  await desktop(info, async page => {
    await openMonth(page);
    await page.setViewportSize({ width: 640, height: 900 });
    await tick(page);
    const view = main(page);
    await expect.poll(() => view.evaluate(el => el.clientWidth)).toBeLessThanOrEqual(640);
    await expect(heading(page)).toHaveAttribute('title', /일지 5일 · 이슈 9/);
    await expect(cell(page, monday).locator('.jl').first()).toContainText('300020');
    for (const date of [monday, '2026-12-19']) {
      const item = cell(page, date).locator('.it[data-iss=T-0512]');
      await expect(item).toBeVisible();
      await expect(item.locator('.mi-ring')).toBeVisible();
      await expect(item.locator('.mi-month-title')).toBeHidden();
    }
    await openDay(page, monday).press('F2');
    await expect(editor(page)).toContainText('MT-03');
    await expect(editor(page).locator('.tchip[data-issue=T-0512]')).toBeVisible();
    await expect(panel(page)).toBeInViewport({ ratio: 0.99 });
    await panel(page).locator('[data-pop-open-day]').click();
    await expect(main(page).locator('.jr-head h1')).toContainText('12월 14일');
  });
});

async function isolatedMonth(info: TestInfo, populate: (root: string) => Promise<void>,
  exercise: (page: Page) => Promise<void>) {
  await withIsolatedVault('MI-Month', info, populate, async page => {
    const errors: string[] = [];
    await monitorPageErrors(page, errors);
    await page.setViewportSize(viewport);
    await page.clock.setFixedTime(now);
    await page.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ }).click();
    await expect(nav(page).locator('[data-nav=today]')).toBeVisible({ timeout: 45000 });
    await closeTrustSettings(page);
    await openMonth(page);
    await exercise(page);
    expect(errors).toEqual([]);
  });
}

async function seedDates(root: string, count: number, busyDay?: string) {
  for (let start = 0; start < count; start += 32) {
    await Promise.all(Array.from({ length: Math.min(count - start, 32) }, async (_, i) => {
      const n = start + i;
      const id = 'T-' + String(n + (busyDay ? 2000 : 1)).padStart(4, '0');
      const planned = busyDay ?? new Date(Date.UTC(2026, 11, 1 + n % 62)).toISOString().slice(0, 10);
      const source = issueMarkdown({ id, title: '합성 일정 ' + id, planned },
        { level: 'issue', order: n + 1, status: 'todo', priority: 'normal' });
      await writeFile(join(root, 'MI/이슈', id + '.md'), source);
    }));
  }
}

test.describe('WP49 월간 화면 캡처', () => {
  for (const theme of ['Graphite', 'Aurora']) for (const mode of ['light', 'dark']) {
    test(theme + ' ' + mode, async ({}, info: TestInfo) => {
      const output = join(repo, 'qa/screens/WP-49');
      await mkdir(output, { recursive: true });
      await isolatedMonth(info, async root => {
        await setup(root, mode, 'normal');
        await writeFile(join(root, '.obsidian/appearance.json'), JSON.stringify({
          cssTheme: 'MI ' + theme, theme: mode === 'light' ? 'moonstone' : 'obsidian',
        }));
        await seedDates(root, 18, '2026-12-23');
      }, async page => {
        await expect(page.locator('body')).toHaveClass(new RegExp('theme-' + mode));
        await expect.poll(() => page.evaluate(() =>
          getComputedStyle(document.body).getPropertyValue('--mi-aurora').trim() === '1')).toBe(theme === 'Aurora');
        const view = main(page);
        const shot = async (name: string, hover = false) => {
          if (hover) await cell(page, today).hover();
          else await page.mouse.move(0, 0);
          await expect(page.locator('.notice:visible')).toHaveCount(0);
          await tick(page);
          await page.screenshot({ path: join(output, [theme, mode, name].join('-') + '.png'),
            scale: 'css', animations: 'disabled', caret: 'hide' });
        };
        for (const axis of ['across', 'down'] as const) {
          if (await axisButton(page).getAttribute('data-axis') !== axis) await axisButton(page).click();
          await checkAxis(page, axis);
          await expect(cell(page, today).locator('.jl').first()).toBeVisible();
          for (const width of [1440, 1280, 1024, 640]) {
            await page.setViewportSize({ width, height: 900 });
            await shot(axis + '-' + width);
            if (axis === 'across' && width === 1440) {
              const gap = await view.locator('.mo').evaluate(month =>
                month.closest('.mi-host-content')!.getBoundingClientRect().bottom - month.getBoundingClientRect().bottom);
              expect(Math.abs(gap - 40)).toBeLessThanOrEqual(1);
            }
          }
          await page.setViewportSize(viewport);
          await tick(page);
          await shot(axis + '-hover', true);
          await cell(page, '2026-12-23').locator('[data-issues-expand]').click();
          await expect(panel(page).locator('.ir')).toHaveCount(19); // 18 seeded issues and one sample deadline.
          await shot(axis + '-busy');
          await panel(page).getByRole('button', { name: '닫기', exact: true }).click();
          await expect(panel(page)).toHaveCount(0);
          await cell(page, today).locator('[data-issues-expand]').click();
          await expect(editor(page)).toBeVisible();
          await shot(axis + '-panel');
          await editor(page).locator('.le-t').first().click();
          await expect(editor(page)).toBeFocused();
          await shot(axis + '-editing');
          await page.keyboard.press('Escape');
          await expect(panel(page)).toHaveCount(0);
          for (const month of [11, 10, 9, 8]) {
            await view.locator('[data-jr-nav=prev]').click();
            await expect(heading(page)).toHaveText(month + '월 2026년');
            await settleJournal(page);
          }
          await expect(view.locator('.mog .c')).toHaveCount(42);
          await shot(axis + '-2026-08');
          await view.locator('[data-jr-nav=today]').click();
          await expect(heading(page)).toHaveText('12월 2026년');
          await settleJournal(page);
        }
      });
    });
  }
});

if (process.env.MI_MONTH_PERF === '1') test('WP49 월간 성능 · 6천 문서', async ({}, info: TestInfo) => {
  test.setTimeout(300_000);
  await isolatedMonth(info, async root => {
    await generatePerf(root);
    // Keep the fixture at 5,000 notes and 1,000 issues, with work in both months.
    await seedDates(root, 1000);
    await copyBuiltPlugin(root);
    await cp(join(repo, 'theme/MI Aurora'), join(root, '.obsidian/themes/MI Aurora'), { recursive: true });
    await writeFile(join(root, '.obsidian/appearance.json'), JSON.stringify({ cssTheme: 'MI Aurora', theme: 'obsidian' }));
    await writeFile(join(root, '.obsidian/community-plugins.json'), '["mi-planner"]');
    await writeFile(join(root, '.obsidian/plugins/mi-planner/data.json'),
      JSON.stringify({ name: '나', firstRunDone: true, density: 'normal', start: 'today' }));
  }, async page => {
    await openMonth(page);
    await expect(cell(page, today).locator('.it').first()).toBeVisible();
    const samples = await main(page).locator('.mi-jr').evaluate(async view => {
      const axisMs: number[] = [], monthMs: number[] = [];
      const grid = view.querySelector<HTMLElement>('.mog')!;
      const click = (selector: string) => view.querySelector<HTMLButtonElement>(selector)!.click();
      for (let i = 0; i < 30; i++) {
        const axis = i % 2 === 0 ? 'down' : 'across';
        const start = performance.now();
        click('[data-axis]');
        if (!grid.classList.contains(axis)) throw Error('Axis did not change to ' + axis);
        // Include layout, exclude animation playback and CDP round trips.
        grid.getBoundingClientRect();
        axisMs.push(performance.now() - start);
        await Promise.all([...grid.querySelectorAll('.c')].flatMap(c => c.getAnimations().map(a => a.finished)));
        await new Promise(requestAnimationFrame);
      }
      for (let i = 0; i < 30; i++) {
        const next = i % 2 === 0;
        const target = next ? '2027-01-15' : '2026-12-15';
        const selector = '[data-day="' + target + '"] .it';
        // A changed heading precedes async journal loading. Wait for the new rows and layout.
        await new Promise<void>((resolve, reject) => {
          const observer = new MutationObserver(() => {
            const item = grid.querySelector(selector);
            if (!item || !item.getBoundingClientRect().height) return;
            monthMs.push(performance.now() - start);
            observer.disconnect();
            clearTimeout(timer);
            resolve();
          });
          const timer = setTimeout(() => {
            observer.disconnect();
            reject(Error('Missing monthly issue rows for ' + target));
          }, 5000);
          observer.observe(grid, { childList: true, subtree: true });
          const start = performance.now();
          click(next ? '[data-jr-nav=next]' : '[data-jr-nav=prev]');
        });
        await new Promise(requestAnimationFrame);
      }
      return { axisMs, monthMs };
    });
    for (const [name, limit] of [['axisMs', 16], ['monthMs', 100]] as const) {
      const values = samples[name];
      expect(values).toHaveLength(30);
      const sorted = [...values].sort((a, b) => a - b);
      const p50 = sorted[Math.ceil(values.length * .5) - 1], p95 = sorted[Math.ceil(values.length * .95) - 1];
      const body = JSON.stringify({ name, p50, p95, limit, values });
      console.log('WP49', body);
      await info.attach(name, { body, contentType: 'application/json' });
      expect.soft(p95, name).toBeLessThanOrEqual(limit);
    }
  });
});
