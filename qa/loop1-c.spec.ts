import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page, TestInfo } from '../plugin/node_modules/@playwright/test/index.js';
import { repo } from '../tools/vault-fixtures.mjs';
import { desktop, nav, setup, tick } from './auroraHarness';
import { closeTrustSettings, copyBuiltPlugin, expect, journal, openJournal, settleJournal, test, withIsolatedVault } from './harness';

const today = '2026-12-15';
const path = (date = today) => 'MI/일지/2026/' + date + '.md';
const live = (p: Page) => journal(p).locator('.jr-sheet:not(.mi-ghost) .jr-day.selected:not([hidden])');
const editor = (p: Page) => live(p).locator('.le');
const focused = (p: Page) => expect.poll(() => p.evaluate(() =>
  !!document.activeElement?.closest('.mi-host-content > .mi-root'))).toBe(true);

async function start(p: Page) {
  await p.setViewportSize({ width: 1440, height: 900 });
  await p.clock.setFixedTime(new Date(today + 'T09:10:00+09:00'));
  await p.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ }).click();
  await closeTrustSettings(p);
  await expect(editor(p)).toBeVisible();
  await settleJournal(p);
}

async function palette(p: Page) {
  await p.keyboard.press('Control+k');
  const search = p.locator('.mi-palette input[type=search]');
  await expect(search).toBeFocused();
  await p.keyboard.press('Escape');
  await expect(search).toBeHidden();
  await focused(p);
}

async function emptyVault(vault: string, firstRunDone = true) {
  await copyBuiltPlugin(vault);
  await writeFile(join(vault, '.obsidian/community-plugins.json'), JSON.stringify(['mi-planner']));
  await writeFile(join(vault, '.obsidian/plugins/mi-planner/data.json'),
    JSON.stringify({ firstRunDone, advancedMotion: false, start: 'today' }));
}

test('C4 · empty vault accepts the first keystrokes without a click', async ({}, info) => {
  let vault = '';
  await withIsolatedVault('MI-Loop1-Empty', info, async dir => {
    vault = dir;
    await emptyVault(dir, false);
  }, async p => {
    await start(p);
    await expect(editor(p)).toBeFocused();
    await p.keyboard.type('First');
    await expect(editor(p).locator('.le-t').last()).toHaveText('First');
    await expect.poll(() => readFile(join(vault, path()), 'utf8').catch(e => {
      if (e.code === 'ENOENT') return '';
      throw e;
    })).toContain('First');
  });
});

async function checkLayout(p: Page) {
  await tick(p);
  const intersections = await journal(p).evaluate(view => {
    const dates = [...view.querySelectorAll('.jr-days:not(.mi-ghost) .jr-day:not([hidden])')];
    const rects = dates.map(day => day.getBoundingClientRect());
    const errors: string[] = [];
    for (const [i, a] of rects.entries()) {
      for (const b of rects.slice(i + 1)) {
        if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top)
          errors.push('dates intersect at ' + a.top + '/' + b.top);
      }
      if (dates[i].querySelector('.le')!.getBoundingClientRect().bottom > a.bottom + 1) errors.push('editor overflows');
    }
    const main = view.querySelector('.jr-main')!.getBoundingClientRect();
    const list = view.querySelector('.jr-pane')!.getBoundingClientRect();
    if (list.width && list.right > main.left + 1 && list.top < main.bottom - 1) errors.push('tasks cover journal');
    return errors;
  });
  expect(intersections).toEqual([]);
}

for (const theme of ['dark', 'light']) test('C1 · day geometry, typing, folding and zoom · ' + theme, async ({}, info: TestInfo) => {
  await withIsolatedVault('MI-Loop1-Layout', info, async dir => {
    await setup(dir, theme, 'compact');
    const file = join(dir, path());
    await writeFile(file, (await readFile(file, 'utf8')) + '\n' + '합성 기록 내용 '.repeat(140) +
      '\n\n| 열 | 값 |\n| --- | --- |\n| A | 42 |\n\n![[MI/첨부/w03-edge-compare.png|320]]\n');
  }, async p => {
    await start(p);
    const view = journal(p);
    await expect(live(p).locator('table').first()).toBeVisible();
    await expect.poll(() => live(p).locator('img').first().evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    await expect(view.locator('.jr-days:not(.mi-ghost) .first-past .le')).toBeVisible();
    await p.evaluate(() => { window.app!.workspace.leftSplit.collapse(); window.app!.workspace.rightSplit.collapse(); });
    const zoom = (value: number) => p.evaluate(factor => (window as any).require('electron').webFrame.setZoomFactor(factor), value);
    try {
      for (const factor of [1, 1.25, 1.5]) {
        await zoom(factor);
        for (const width of [360, 548, 740, 1100, 1440]) {
          await view.evaluate((el, width) => {
            el.style.setProperty('width', width + 'px', 'important');
            el.style.setProperty('max-width', 'none', 'important');
          }, width);
          await expect.poll(() => view.evaluate(el => el.clientWidth)).toBe(width);
          await checkLayout(p);
          if (width > 548) continue;
          const toggle = view.locator('[data-jr-todo]');
          if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
          await expect(view.locator('.jr-pane')).toBeVisible();
          await checkLayout(p);
          await toggle.click();
          await editor(p).locator('.le-t').last().click();
          await p.keyboard.press('End');
          await p.keyboard.insertText('너비 확인 '.repeat(20));
          await checkLayout(p);
          const fold = live(p).locator('[data-editor=fold]').first();
          await fold.click();
          await checkLayout(p);
          await fold.click();
          await checkLayout(p);
          if (width === 548 && factor === 1) {
            const dir = join(repo, 'qa/screens/WP-73');
            await mkdir(dir, { recursive: true });
            await p.screenshot({ path: join(dir, 'loop1-c-' + theme + '.png'), animations: 'disabled' });
          }
        }
      }
    } finally { await zoom(1); }
  });
});

test('C2–C4 · editor, menu, dialog, date and view changes preserve keyboard routing', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    const j = journal(p);
    await expect(editor(p)).toBeFocused();
    await p.keyboard.insertText('끝에 추가');
    await expect(editor(p).locator('.le-t').last()).toHaveText('끝에 추가');
    await p.keyboard.press('Alt+1');
    await expect(editor(p).locator('.le-l').last()).toHaveClass(/m-none/);
    await p.keyboard.press('Control+1');
    await expect(editor(p).locator('.le-l').last()).toHaveClass(/m-todo/);
    await p.keyboard.press('Escape');
    await focused(p);
    for (const [key, mode] of [['Alt+2', 'week'], ['Alt+3', 'month'], ['Alt+1', 'day']]) {
      await p.keyboard.press(key);
      await expect(j).toHaveAttribute('data-view', mode);
      await settleJournal(p);
      await focused(p);
    }
    await editor(p).locator('.le-t').first().click();
    await p.keyboard.press('Escape');
    await focused(p);
    await p.keyboard.press('PageUp');
    await expect(j).toHaveAttribute('data-ref', 'day:2026-12-14');
    await focused(p);
    await p.keyboard.press('PageDown');
    await expect(j).toHaveAttribute('data-ref', 'day:' + today);
    await focused(p);
    await p.keyboard.press('Escape');
    await p.keyboard.press('n');
    await expect(j.locator('#qa')).toBeFocused();
    await p.keyboard.press('Escape');
    await focused(p);
    await j.locator('[data-jr-more]').click();
    await expect(p.locator('.menu:visible').first()).toBeVisible();
    await p.keyboard.press('Escape');
    await focused(p);
    await p.keyboard.press('Shift+/');
    const help = p.getByText('MI 단축키', { exact: true }).last();
    await expect(help).toBeVisible();
    await expect(p.locator('.modal:visible')).toContainText('Alt+1');
    await p.keyboard.press('Escape');
    await expect(help).toBeHidden();
    await focused(p);
    await palette(p);
    await p.keyboard.press('PageUp');
    await expect(j).toHaveAttribute('data-ref', 'day:2026-12-14');
    await p.keyboard.press('Escape');
    await p.keyboard.press('t');
    await expect(j).toHaveAttribute('data-ref', 'day:' + today);
    await expect(editor(p)).toBeFocused();
    await p.keyboard.press('Alt+PageUp');
    await expect(j).toHaveAttribute('data-ref', 'day:2026-12-14');
    await expect(editor(p)).toBeFocused();
    await p.keyboard.insertText('이전 날짜 입력');
    await expect.poll(() => readFile(join(vault, path('2026-12-14')), 'utf8')).toContain('이전 날짜 입력');
    await p.keyboard.press('Alt+PageDown');
    await expect(j).toHaveAttribute('data-ref', 'day:' + today);
    await expect(editor(p)).toBeFocused();
    await palette(p);
  });
});

test('C2, C3 · note marking, trash and undo without refocusing', async ({}, info) => {
  await withIsolatedVault('MI-Loop1-Trash', info, async dir => {
    await setup(dir, 'dark', 'compact');
    await writeFile(join(dir, 'MI/노트/복구 검사.md'), '---\nmi_type: note\nmi_id: N-9001\n---\n합성 줄\n');
  }, async p => {
    await start(p);
    const note = nav(p).locator('[data-node="MI/노트/복구 검사.md"]');
    await note.click();
    const row = p.locator('.mod-root .mi-note:visible .le-l').filter({ hasText: '합성 줄' }).first();
    await row.locator('.le-t').click();
    await p.keyboard.press('Alt+1');
    await expect(row).toHaveClass(/m-todo/);
    await note.click({ button: 'right' });
    await p.getByRole('menuitem', { name: '휴지통으로 옮기기' }).click();
    await p.locator('dialog[open] [type=submit]').click();
    await expect(note).toHaveCount(0);
    await expect(p.locator('dialog[open]')).toHaveCount(0);
    await focused(p);
    await p.keyboard.press('Control+z');
    await expect(note).toBeVisible();
    await palette(p);
    await openJournal(p, 'day');
    await expect(editor(p)).toBeFocused();
  });
});

test('C2, C5–C7 · shared counts, row movement, menu, deletion and undo', async ({}, info) => {
  await withIsolatedVault('MI-Loop1-Counts', info, async dir => {
    await emptyVault(dir);
    await mkdir(join(dir, 'MI/이슈'), { recursive: true });
    for (const id of ['T-0006', 'T-0007']) await writeFile(join(dir, 'MI/이슈', id + '.md'),
      ['---', 'mi_type: issue', 'mi_id: ' + id, 'title: 합성 ' + id, 'level: issue', 'status: todo',
        'priority: normal', 'planned: "2026-12-14"', 'due:', '---', ''].join('\n'));
  }, async p => {
    await start(p);
    const summary = '이월 2 · 오늘 0';
    await expect(p.locator('.mi-status')).toContainText(summary);
    if (!await journal(p).locator('.jr-pane').isVisible()) await journal(p).locator('[data-jr-todo]').click();
    await expect(journal(p).locator('[data-group=today] .today-section')).toHaveText(summary);
    await nav(p).locator('[data-nav=tasks]').click();
    const box = p.locator('#tl2:visible');
    await expect(box.locator('.ir')).toHaveCount(2);
    await expect(box.locator('..').locator('.vh .sub')).toContainText(summary);
    await box.focus();
    await p.keyboard.press('j');
    await p.keyboard.press('ArrowDown');
    await expect(box.locator('.ir.sel')).toHaveAttribute('data-iss', 'T-0007');
    await p.keyboard.press('k');
    await expect(box.locator('.ir.sel')).toHaveAttribute('data-iss', 'T-0006');
    await p.keyboard.press('Shift+F10');
    for (const label of ['할 날', '납기']) await expect(p.locator('.menu:visible').getByText(label, { exact: true })).toBeVisible();
    await p.locator('.menu:visible').getByText('휴지통으로 옮기기', { exact: true }).click();
    await expect(box.locator('.ir')).toHaveCount(1);
    await focused(p);
    await p.keyboard.press('Control+z');
    await expect(box.locator('.ir')).toHaveCount(2);
    await palette(p);
    await nav(p).locator('[data-nav=issues]').click();
    const table = p.locator('.mi-issues-scroll:visible');
    await expect(table.locator('tr[data-issue]')).toHaveCount(2);
    await table.focus();
    await p.keyboard.press('j');
    await p.keyboard.press('j');
    await expect(table.locator('tr[aria-current=true]')).toHaveAttribute('aria-rowindex', '3');
    await p.keyboard.press('ArrowUp');
    await expect(table.locator('tr[aria-current=true]')).toHaveAttribute('aria-rowindex', '2');
    await expect(table.locator('input:checked')).toHaveCount(0);
  });
});
