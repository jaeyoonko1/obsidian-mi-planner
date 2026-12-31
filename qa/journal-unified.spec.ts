import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Locator, Page, TestInfo } from '../plugin/node_modules/@playwright/test/index.js';
import { setup, tick } from './auroraHarness';
import { onRendererError, closeTrustSettings, expect, journal, settleJournal, test, withIsolatedVault } from './harness';
import { repo } from '../tools/vault-fixtures.mjs';

const date = '2026-12-22';
const unit = 12.5 / 13; // Compact density at the default display scale.
const views = ['day', 'week', 'month'] as const;
const path = (day = date) => 'MI/일지/' + day.slice(0, 4) + '/' + day + '.md';
const days = (page: Page) => journal(page).locator('.jr-days:not(.mi-ghost) .jr-day[data-day]:visible');
const day = (page: Page, key = date) => days(page).and(page.locator('[data-day="' + key + '"]'));
const text = (area: Locator) => area.locator('.le-t:visible');
const tools = (page: Page) => journal(page).locator('.jr-top .jr-tools');
const cell = (page: Page, key: string) => journal(page).locator('.jr-month:not(.mi-ghost) [data-day="' + key + '"] [data-day-open]');
const panel = (page: Page) => journal(page).getByRole('dialog');
const segment = (page: Page, view: typeof views[number]) => journal(page).locator('[data-jr-view=' + view + ']');
const nav = (page: Page, target: 'prev' | 'today' | 'next') => journal(page).locator('[data-jr-nav=' + target + ']');

async function show(page: Page, view: typeof views[number]) {
  await segment(page, view).click();
  await expect(journal(page)).toHaveAttribute('data-view', view);
  await expect(segment(page, view)).toHaveAttribute('aria-pressed', 'true');
  await settleJournal(page);
  await expect(journal(page).locator(view === 'month' ? '.jr-month' : '.jr-days')).toBeVisible();
  await tick(page);
}

async function run(info: TestInfo, exercise: (page: Page, vault: string) => Promise<void>,
  mode = 'light', theme = 'MI Aurora', legacy?: 'week' | 'month') {
  let root = '';
  await withIsolatedVault('MI-Journal-Unified', info, async vault => {
    root = vault;
    await setup(vault, mode, 'compact');
    const config = join(vault, '.obsidian');
    await writeFile(join(config, 'appearance.json'), JSON.stringify({ cssTheme: theme, theme: mode === 'dark' ? 'obsidian' : 'moonstone' }));
    for (const key of ['2026-11-04', ...Array.from({ length: 11 }, (_, i) => '2026-12-' + (21 + i))]) {
      await writeFile(join(vault, path(key)), '---\nmi_type: journal\nmi_id: jr/' + key + '\n---\n합성 첫째 줄\n합성 둘째 줄\n합성 셋째 줄\n');
    }
    if (legacy) {
      const leaf = (id: string, type: string) => ({ id, type: 'leaf', state: { type, state: {} } });
      await writeFile(join(config, 'workspace.json'), JSON.stringify({
        main: { id: 'main', type: 'split', direction: 'vertical', children: [
          { id: 'tabs', type: 'tabs', children: [leaf('old-journal', 'mi-' + legacy)] },
        ] }, active: 'old-journal',
      }));
    }
  }, async page => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.clock.setFixedTime(new Date(date + 'T09:10:00+09:00'));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const errors: string[] = [];
    onRendererError(page, error => errors.push(error.message));
    await page.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ }).click();
    await closeTrustSettings(page);
    await expect(journal(page)).toBeVisible();
    await expect(page.locator('body')).toHaveClass(new RegExp('theme-' + mode));
    await tick(page);
    await exercise(page, root);
    expect(errors).toEqual([]);
  });
}

async function box(locator: Locator) {
  await expect(locator).toBeVisible();
  return (await locator.boundingBox())!;
}

function near(actual: number, expected: number) {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1);
}

async function pressEditor(page: Page, key: string) {
  await day(page).locator('.jr-editor').getByRole('textbox', { name: 'MI 편집기' }).press(key);
}

async function selection(line: Locator) {
  return line.evaluate(el => {
    const selected = getSelection()!;
    return { inLine: el.contains(selected.anchorNode), offset: selected.anchorOffset, collapsed: selected.isCollapsed };
  });
}

test('01 압축 밀도 도구·머리줄·제목 크기와 왼쪽 정렬', async ({}, info) => run(info, async page => {
  const title = journal(page).locator('header.jr-head h1');
  const start = (await box(title)).x;
  for (const view of views) {
    await show(page, view);
    near((await box(journal(page).locator('.jr-top'))).height, 52 * unit);
    near((await box(journal(page).locator('.jr-head'))).height, 76 * unit);
    near((await box(title)).x, start);
    expect(await title.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeCloseTo(28 * unit, 2);
    await expect(title).toHaveCSS('font-weight', '700');
  }
}));

test('02 머리줄 조작 위치 · 보기 전환과 이전 12회', async ({}, info) => run(info, async page => {
  const controls = journal(page).locator('.jr-nav button, .jr-seg button, [data-jr-more]');
  const positions = () => controls.evaluateAll(nodes => nodes.map(el => {
    const { x, y } = el.getBoundingClientRect();
    return [x, y];
  }));
  await expect(controls).toHaveCount(7);
  const start = await positions();
  for (const view of views) {
    await show(page, view);
    expect(await positions()).toEqual(start);
    for (let i = 0; i < 12; i++) {
      const title = journal(page).locator('.jr-head h1');
      const old = await title.innerText();
      await nav(page, 'prev').click();
      await expect(title).not.toHaveText(old);
      expect(await positions()).toEqual(start);
    }
    await nav(page, 'today').click();
  }
}));

test('03 본문 시작 y는 세 보기에서 같다', async ({}, info) => run(info, async page => {
  const header = await box(journal(page).locator('.jr-head'));
  for (const view of views) {
    await show(page, view);
    const body = await box(journal(page).locator('.jr-body'));
    const content = await box(journal(page).locator(view === 'month' ? '.jr-month' : '.jr-days'));
    near(body.y, header.y);
    near(content.y, header.y + header.height);
  }
}));

test('04 주간 월→화→수→목→월 편집 중 도구 줄 고정', async ({}, info) => run(info, async page => {
  await show(page, 'week');
  const y = (await box(tools(page))).y;
  for (const key of ['21', '22', '23', '24', '21']) {
    await text(day(page, '2026-12-' + key)).first().click();
    await expect(tools(page).locator('[data-jr-format]:visible')).toBeEnabled();
    expect((await box(tools(page))).y).toBe(y);
  }
}));

test('05 선택한 요일만 넓어지고 일곱 열의 순서와 높이가 유지된다', async ({}, info) => run(info, async page => {
  await show(page, 'week');
  await expect(days(page)).toHaveCount(7);
  const geometry = () => days(page).evaluateAll(nodes => {
    const origin = nodes[0].getBoundingClientRect();
    return nodes.map(el => {
      const rect = el.getBoundingClientRect();
      return [rect.x - origin.x, rect.y, rect.height, rect.width];
    });
  });
  const start = await geometry();
  for (const key of ['21', '22', '23', '24', '21']) {
    await text(day(page, '2026-12-' + key)).first().click();
    await settleJournal(page);
    const active = Number(key) - 21;
    const current = await geometry();
    for (const [i, [x, y, height, width]] of current.entries()) {
      near(y, start[i][1]);
      near(height, start[i][2]);
      near(x, i ? current[i - 1][0] + current[i - 1][3] : 0);
      if (i !== active) expect(width).toBeLessThan(current[active][3]);
    }
    expect(await days(page).nth(active).getAttribute('data-day')).toBe('2026-12-' + key);
    await expect(days(page).nth(active)).toHaveClass(/\bselected\b/);
  }
}));

test('06 일·주·월 편집 창 본문 글자 16·15와 줄 간격 1.5', async ({}, info) => run(info, async page => {
  for (const view of views) {
    await show(page, view);
    if (view === 'month') await cell(page, date).press('F2');
    const line = text(view === 'month' ? panel(page) : day(page)).first();
    const size = view === 'day' ? 16 : 15;
    const [font, height] = await line.evaluate(el => {
      const style = getComputedStyle(el);
      return [parseFloat(style.fontSize), parseFloat(style.lineHeight)];
    });
    expect(font).toBeCloseTo(size * unit, 2);
    expect(height).toBeCloseTo(size * 1.5 * unit, 2);
  }
}));

test('07 1440·1000·700에서 도구 줄과 본문이 겹치지 않는다', async ({}, info) => run(info, async page => {
  for (const width of [1440, 1000, 700]) {
    await page.setViewportSize({ width, height: 900 });
    for (const view of views) {
      await show(page, view);
      if (view === 'month') await cell(page, date).press('F2');
      const line = text(view === 'month' ? panel(page) : day(page)).first();
      const bar = tools(page);
      const toolbar = await box(bar);
      expect((await box(line)).y).toBeGreaterThanOrEqual(toolbar.y + toolbar.height - 1);
      if (view === 'month') await page.keyboard.press('Escape');
    }
  }
}));

test('08 1440·1000·700에서 압축 밀도 도구 높이, 한 줄, 가로 넘침 없음', async ({}, info) => run(info, async page => {
  for (const width of [1440, 1000, 700]) {
    await page.setViewportSize({ width, height: 900 });
    for (const view of views) {
      await show(page, view);
      if (view === 'month') await cell(page, date).press('F2');
      else await text(day(page)).first().click();
      const bar = tools(page);
      near((await box(bar)).height, 30 * unit);
      const { overflow, centers } = await bar.evaluate(el => ({
        overflow: el.scrollWidth - el.clientWidth,
        centers: Array.from(el.querySelectorAll<HTMLButtonElement>('button')).filter(button => button.checkVisibility())
          .map(button => { const r = button.getBoundingClientRect(); return r.y + r.height / 2; }),
      }));
      expect(overflow).toBeLessThanOrEqual(1);
      expect(centers).toHaveLength(4);
      expect(Math.max(...centers) - Math.min(...centers)).toBeLessThanOrEqual(1);
      if (view === 'month') await page.keyboard.press('Escape');
    }
  }
}));

test('09 표 버튼 하나 · Excel/일반 표를 각각 두 번으로 삽입', async ({}, info) => run(info, async (page, vault) => {
  await show(page, 'week');
  const table = tools(page).getByRole('button', { name: '표 넣기', exact: true });
  for (const [key, name, marker] of [
    ['2026-12-22', 'Excel 표', /\x60{3}mi-excel-table/],
    ['2026-12-23', '일반 표', /^\|.*\|$/m],
  ] as const) {
    await text(day(page, key)).last().click();
    await expect(journal(page).getByRole('button', { name: /^(표 넣기|표|표 추가|Excel 표 추가|일반 표 추가)$/ })).toHaveCount(1);
    await table.click();
    await page.getByText(name, { exact: true }).click();
    await expect.poll(() => readFile(join(vault, path(key)), 'utf8')).toMatch(marker);
  }
}));

test('10 11월 4일 월→주→일→월 · 같은 날짜와 탭', async ({}, info) => run(info, async page => {
  const tabs = page.locator('.mod-root .workspace-tab-header');
  const count = await tabs.count();
  const selected = '2026-11-04';
  await show(page, 'month');
  await nav(page, 'prev').click();
  await settleJournal(page);
  await cell(page, selected).dblclick();
  await expect(journal(page)).toHaveAttribute('data-view', 'day');
  await show(page, 'week');
  const body = await box(journal(page).locator('.jr-days'));
  near((await box(day(page, selected).locator('.jr-day-head'))).y, body.y + 12 * unit);
  await show(page, 'day');
  await expect(days(page).and(page.locator('.selected'))).toHaveAttribute('data-day', selected);
  await show(page, 'month');
  await expect(cell(page, selected)).toHaveAttribute('tabindex', '0');
  await expect(tabs).toHaveCount(count);
}));

test('11 화요일 셋째 줄 커서와 되돌리기 · 주→일→월→주', async ({}, info) => run(info, async (page, vault) => {
  await show(page, 'week');
  const line = text(day(page)).nth(2);
  await line.click();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.insertText('X');
  const before = await selection(line);
  expect(before).toMatchObject({ inLine: true, collapsed: true });
  await show(page, 'day');
  await expect.poll(() => selection(line)).toEqual(before);
  await show(page, 'week');
  await expect.poll(() => selection(line)).toEqual(before);
  await show(page, 'month');
  await show(page, 'week');
  await expect.poll(() => selection(line)).toEqual(before);
  await expect.poll(() => readFile(join(vault, path()), 'utf8')).toContain('합X성 셋째 줄');
  await page.keyboard.press('Control+z');
  await expect(line).toHaveText('합성 셋째 줄');
}));

test('12 일·주 할 일 목록 x·폭·압축 밀도 행 높이과 연말 겹침', async ({}, info) => run(info, async (page, vault) => {
  for (const [id, when] of [['T-0509', date], ['T-0510', date], ['T-0511', '2026-12-28'], ['T-0512', '2026-12-29']]) {
    const file = join(vault, 'MI/이슈/' + id + '.md');
    const source = await readFile(file, 'utf8');
    await page.evaluate(async ({ id, source, when }) => {
      const vault = window.app!.vault;
      const file = vault.getFileByPath('MI/이슈/' + id + '.md')!;
      await vault.modify(file, source.replace(/^planned:.*$/m, 'planned: ' + when));
    }, { id, source, when });
  }
  const list = journal(page).locator('.jr-list');
  const start = await box(list);
  near(start.width, ((await box(journal(page))).width <= 1296 * unit ? 264 : 296) * unit - 1);
  for (const period of ['day', 'week', 'next'] as const) {
    if (period === 'next') await nav(page, 'next').click();
    else await show(page, period);
    await settleJournal(page);
    const id = period === 'next' ? 'T-0511' : 'T-0509';
    const row = list.locator('[data-iss=' + id + ']');
    await expect(row).toBeVisible();
    const bounds = await box(list);
    near(bounds.x, start.x);
    near(bounds.width, start.width);
    const rows = await list.locator('[data-iss]:visible').evaluateAll(nodes =>
      nodes.map(el => {
        const { top, bottom } = el.getBoundingClientRect(), title = el.querySelector('.today-title')!;
        return [top, bottom, Math.round(title.getBoundingClientRect().height / parseFloat(getComputedStyle(title).lineHeight))];
      }).sort((a, b) => a[0] - b[0]));
    expect(rows.length).toBeGreaterThan(1);
    for (const [index, [top, bottom, lines]] of rows.entries()) {
      // A title that does not fit beside its date takes a second line. The others keep one height.
      expect(lines).toBeLessThanOrEqual(2);
      if (lines === 2) expect(bottom - top).toBeGreaterThan(28 * unit);
      else near(bottom - top, 28 * unit);
      if (index) expect(top).toBeGreaterThanOrEqual(rows[index - 1][1] - 1);
    }
  }
}));

test('13 머리와 도구 버튼 치수 · 호버에서 글꼴 고정과 선택 굵기', async ({}, info) => run(info, async page => {
  await text(day(page)).first().click();
  const controls = journal(page).locator('.jr-head button:visible, .jr-top button:visible');
  for (const control of await controls.all()) {
    const isSegment = await control.getAttribute('data-jr-view') !== null;
    const strip = await control.evaluate(el => !!el.closest('.jr-strip'));
    near((await box(control)).height, (strip ? 50 : isSegment ? 28 : 30) * unit);
    expect(await control.evaluate(el => parseFloat(getComputedStyle(el).borderTopLeftRadius))).toBeCloseTo((strip ? 9 : 7) * unit, 2);
  }
  near((await box(journal(page).locator('.jr-seg'))).height, 32 * unit);
  const button = segment(page, 'week');
  const font = () => button.evaluate(el => {
    const style = getComputedStyle(el);
    return [style.fontSize, style.fontWeight];
  });
  const original = await font();
  const hover = nav(page, 'prev');
  const fill = await hover.evaluate(el => getComputedStyle(el).backgroundColor);
  const old = await box(hover);
  await hover.hover();
  await expect(hover).not.toHaveCSS('background-color', fill);
  expect(await box(hover)).toEqual(old);
  await button.hover();
  expect(await font()).toEqual(original);
  expect(original[1]).toBe('500');
  await show(page, 'week');
  expect(await font()).toEqual([original[0], '600']);
}));

test('14 Aurora·기본 × 라이트·다크의 배경과 배치', async ({}, info) => {
  const layouts: number[][][] = [];
  const folder = join(repo, 'qa/screens/WP-62');
  await mkdir(folder, { recursive: true });
  for (const theme of ['MI Aurora', '']) for (const mode of ['light', 'dark']) {
    await run(info, async page => {
      const colors = new Set<string>();
      const layout: number[][] = [];
      for (const view of views) {
        await show(page, view);
        const bounds = await journal(page).locator('.jr-head, .jr-top, .jr-body').evaluateAll(nodes => nodes.map(node => {
          const { x, y, width, height } = node.getBoundingClientRect();
          const root = node.closest('.mi-jr')!.getBoundingClientRect();
          // Aurora reserves a status row. The default theme overlays it. Compare the
          // stretching body's height relative to the available journal height.
          const body = node.classList.contains('jr-body');
          return [x - root.x, y - root.y, width - root.width, body ? height - root.height : height];
        }));
        const [top, body] = bounds;
        near(body[1], top[1] + top[3]);
        near(body[1] + body[3], 0);
        layout.push(bounds.flat());
        const area = journal(page).locator(view === 'month' ? '.jr-month' : '.jr-days');
        colors.add(await area.evaluate(el => {
          for (let node: Element | null = el; node; node = node.parentElement) {
            const { backgroundColor } = getComputedStyle(node);
            if (backgroundColor !== 'rgba(0, 0, 0, 0)') return backgroundColor;
          }
          return '';
        }));
        if (view === 'week') {
          await expect(day(page)).toHaveCSS('box-shadow', 'none');
          const head = day(page).locator('.jr-day-head');
          const color = await head.evaluate(el => getComputedStyle(el).backgroundColor);
          expect([colors.values().next().value, 'rgba(0, 0, 0, 0)']).toContain(color);
        }
        await page.screenshot({ path: join(folder, (theme ? 'aurora' : 'default') + '-' + mode + '-' + view + '.png'), scale: 'css' });
      }
      expect(colors.size).toBe(1);
      layouts.push(layout);
    }, mode, theme);
  }
  for (const layout of layouts.slice(1)) {
    layout.flat().forEach((value, index) => near(value, layouts[0].flat()[index]));
  }
});

test('15 본문 폭 656에 주간 일지 600 이상 · 가로 넘침 없음', async ({}, info) => run(info, async page => {
  await page.evaluate(() => {
    window.app!.workspace.leftSplit.collapse();
    window.app!.workspace.rightSplit.collapse();
  });
  // Obsidian animates the side panes. Measure the frame around the journal only after they are gone.
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.workspace-split:is(.mod-left-split,.mod-right-split)')]
    .reduce((sum, el) => sum + el.getBoundingClientRect().width, 0))).toBe(0);
  const chrome = 1440 - (await box(journal(page))).width;
  await page.setViewportSize({ width: Math.round(656 + chrome), height: 900 });
  await show(page, 'week');
  near((await box(journal(page))).width, 656);
  expect((await box(journal(page).locator('.jr-days'))).width).toBeGreaterThanOrEqual(600);
  const overflow = await journal(page).evaluate(root =>
    [root, ...root.querySelectorAll('.jr-head,.jr-top,.jr-tools,.jr-body,.jr-main,.jr-days,.jr-day,.jr-editor')]
      .filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 1).map(el => el.className));
  expect(overflow).toEqual([]);
}));

test('Review · 한글 조합 중 단축키 무시, 보기 버튼 전환은 확정·저장 뒤에', async ({}, info) => run(info, async (page, vault) => {
  await show(page, 'week');
  const editor = day(page).getByRole('textbox', { name: 'MI 편집기' });
  await text(day(page)).first().click();
  await page.keyboard.press('End');
  const ime = await page.context().newCDPSession(page);
  await ime.send('Input.imeSetComposition', {text:'한글', selectionStart:2, selectionEnd:2});
  await expect(text(day(page)).first()).toHaveText('합성 첫째 줄한글');
  await editor.dispatchEvent('keydown', { key: '1', code: 'Digit1', altKey: true, isComposing: true });
  await editor.dispatchEvent('keydown', { key: '1', code: 'Digit1', altKey: true, keyCode: 229 });
  await tick(page);
  await expect(journal(page)).toHaveAttribute('data-view', 'week');
  await segment(page, 'day').dispatchEvent('click');
  await tick(page);
  await expect(journal(page)).toHaveAttribute('data-view', 'week');
  await ime.send('Input.insertText', {text:'한글'});
  await ime.detach();
  await expect(journal(page)).toHaveAttribute('data-view', 'day');
  expect(await readFile(join(vault, path()), 'utf8')).toContain('합성 첫째 줄한글\n합성 둘째 줄');
}));

test('Review · 저장 실패에서 주 이동 차단과 초안 보존', async ({}, info) => run(info, async (page, vault) => {
  await show(page, 'week');
  const old = await readFile(join(vault, path()), 'utf8');
  await page.evaluate(path => {
    const vault = window.app!.vault;
    const process = vault.process.bind(vault);
    vault.process = async (file, ...args) => {
      if (file.path === path) throw new Error('합성 저장 실패');
      return process(file, ...args);
    };
  }, path());
  await text(day(page)).first().click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' 보존 초안');
  await pressEditor(page, 'Alt+PageDown');
  await expect(page.locator('.notice:visible').filter({ hasText: /저장|합성 저장 실패/ }).first()).toBeVisible();
  await expect(day(page)).toContainText('보존 초안');
  await expect(journal(page)).toHaveAttribute('data-view', 'week');
  expect(await readFile(join(vault, path()), 'utf8')).toBe(old);
}));

test('Review · 빠른 보기 전환에서 마지막 선택과 날짜 편집기 하나', async ({}, info) => run(info, async page => {
  await show(page, 'week');
  const editor = await day(page).locator('.jr-editor').elementHandle();
  await journal(page).evaluate(root => {
    for (const view of ['month', 'day', 'week', 'day', 'month']) {
      root.querySelector<HTMLButtonElement>('[data-jr-view=' + view + ']')!.click();
    }
  });
  await expect(journal(page)).toHaveAttribute('data-view', 'month');
  await expect(segment(page, 'month')).toHaveAttribute('aria-pressed', 'true');
  await show(page, 'week');
  await expect(days(page)).toHaveCount(7);
  await expect(day(page).locator('.jr-editor')).toHaveCount(1);
  expect(await day(page).locator('.jr-editor').evaluate((el, previous) => el === previous, editor)).toBe(true);
}));

test('Review · 외부 파일 변경과 자정에도 열린 편집기 유지', async ({}, info) => run(info, async page => {
  await show(page, 'week');
  await text(day(page)).first().click();
  const editor = await day(page).locator('.jr-editor').elementHandle();
  await page.evaluate(async path => {
    const vault = window.app!.vault;
    const file = vault.getFileByPath(path)!;
    await vault.modify(file, (await vault.read(file)).replace('합성 첫째 줄', '합성 외부 변경'));
  }, path('2026-12-23'));
  await expect(day(page, '2026-12-23')).toContainText('합성 외부 변경');
  await page.clock.setFixedTime(new Date('2026-12-23T00:00:01+09:00'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(journal(page)).toHaveAttribute('data-view', 'week');
  expect(await day(page).locator('.jr-editor').evaluate((el, previous) => el === previous, editor)).toBe(true);
  await nav(page, 'today').click();
  await show(page, 'day');
  await expect(days(page).and(page.locator('.selected'))).toHaveAttribute('data-day', '2026-12-23');
}));

test('Review · 저장된 mi-week/mi-month 탭 호환', async ({}, info) => {
  for (const legacy of ['week', 'month'] as const) {
    await run(info, async page => {
      await expect(journal(page)).toHaveAttribute('data-view', legacy);
      const headers = page.locator('.mod-root .workspace-tab-header');
      const count = await headers.count();
      await show(page, 'day');
      await expect(days(page).and(page.locator('.selected'))).toHaveCount(1);
      await expect(headers).toHaveCount(count);
    }, 'light', 'MI Aurora', legacy);
  }
});
