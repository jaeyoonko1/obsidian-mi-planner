import { cp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Locator, Page, TestInfo } from '../plugin/node_modules/@playwright/test/index.js';
import { repo } from '../tools/vault-fixtures.mjs';
import { onRendererError, settleJournal, openJournal, openInspectorDock, closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

const today = '2026-12-15';
const journal = (date = today) => 'MI/일지/2026/' + date + '.md';
const issue = (id: string) => 'MI/이슈/' + id + '.md';
const ids = (rows: Locator) => rows.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-iss')));
const screen = (page: Page, kind: string) => ['today', 'day', 'week', 'month'].includes(kind)
  ? page.locator('.mod-root .mi-jr[data-view=' + (kind === 'today' ? 'day' : kind) + ']:visible')
  : page.locator('.workspace-leaf-content[data-type=mi-' + kind + ']:visible');
async function open(page: Page, kind: string) {
  if (kind === 'today' || kind === 'week' || kind === 'month') await openJournal(page, kind === 'today' ? 'day' : kind);
  else await screen(page, 'nav').locator('[data-nav=' + kind + ']').click();
  const view = screen(page, kind);
  await expect(view).toBeVisible();
  return view;
}

async function showTasks(view: Locator) {
  const toggle = view.locator('[data-jr-todo]');
  if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
  await expect(view.locator('.jr-pane')).toBeVisible();
}

async function run(info: TestInfo, exercise: (page: Page, read: (path: string) => Promise<string>) => Promise<void>,
  theme: 'dark' | 'light' = 'dark', extraTasks = 0) {
  let root = '';
  await withIsolatedVault('MI-Journal011', info, async vault => {
    root = vault;
    await cp(join(repo, 'sample-vault'), vault, { recursive: true, filter: path => !path.endsWith('workspace.json') });
    if (extraTasks) {
      const template = await readFile(join(vault, issue('T-0522')), 'utf8');
      for (let n = 0; n < extraTasks; n++) {
        const id = 'T-' + (1000 + n);
        await writeFile(join(vault, issue(id)), template.replace('T-0522', id).replaceAll('이미지 분석 스터디', '목록 검증 ' + n));
      }
    }
    const config = join(vault, '.obsidian');
    await cp(join(repo, 'theme', 'MI Graphite'), join(config, 'themes', 'MI Graphite'), { recursive: true });
    await writeFile(join(config, 'appearance.json'), JSON.stringify({ cssTheme: 'MI Graphite', theme: theme === 'dark' ? 'obsidian' : 'moonstone' }));
    await copyBuiltPlugin(vault);
    await writeFile(join(config, 'plugins/mi-planner/data.json'), JSON.stringify({ name: '나', density: 'compact', firstRunDone: true, start: 'today' }));
  }, async page => {
    const errors: string[] = [];
    let phase = '볼트 인덱싱';
    onRendererError(page, error => errors.push(phase + ' · ' + (error.stack || error.message)));
    page.setDefaultTimeout(5500);
    await page.setViewportSize({ width: 1440, height: 900 });
    if (new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }) !== today) {
      await page.clock.setFixedTime(new Date(today + 'T09:00:00+09:00'));
    }
    try {
      expect(await page.evaluate(() => window.require('electron').ipcRenderer.sendSync('version'))).toBe('1.13.7');
      await page.waitForFunction(() => {
        const cache = window.app!.metadataCache;
        return cache.initialized && cache.isCacheClean();
      });
      phase = '플러그인 신뢰';
      await page.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ }).click();
      await expect(screen(page, 'today').locator('.today-step')).toHaveCount(7);
      phase = '설정 창 닫기';
      await closeTrustSettings(page);
      await expect(page.locator('body')).toHaveClass(new RegExp('theme-' + theme));
      phase = '화면 조작';
      await exercise(page, path => readFile(join(root, path), 'utf8'));
      expect(errors).toEqual([]);
    } catch (error) {
      console.error(errors);
      await page.screenshot({ path: info.outputPath('failure.png'), scale: 'css' });
      throw error;
    }
  });
}

for (const theme of ['dark', 'light'] as const) {
  test('A6 · 내 담당 Step 구분과 Lot 정렬, Plan과 상세 이동 · ' + theme, async ({}, info) => {
    await run(info, async page => {
      const view = screen(page, 'today');
      const rows = view.locator('.today-step');
      await expect(rows.locator('.today-when')).toHaveText(['1일 지남', '12/17 · D-2', ...Array(4).fill('12/22 · D-7'), '12/29 · D-14']);
      const stages = rows.locator('.mi-ring[data-stage]');
      await expect(stages).toHaveCount(7);
      expect(await stages.evaluateAll(nodes=>nodes.map(node=>{
        const fraction = parseFloat(getComputedStyle(node).getPropertyValue('--mi-stage-progress'));
        return /^[0-5]$/.test(node.getAttribute('data-stage')!) &&
          Math.abs(fraction - Number(node.getAttribute('data-stage')) / 6 * 100) < .001 &&
          getComputedStyle(node,'::before').backgroundImage.includes('conic-gradient');
      }))).toEqual(Array(7).fill(true));
      expect(await rows.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-code')))).toEqual(['300020', '300010', '400010', '300010', '300020', '400010', '600010']);
      const root = page.locator('.mod-root [data-type=mi-today]:visible .mi-root');
      for (const [width, height] of [[1440, 900], [1280, 800], [1024, 768]]) {
        await page.setViewportSize({ width, height });
        for (const density of ['compact', 'normal', 'cozy']) {
          await expect(root).toHaveAttribute('data-density', density);
          await showTasks(view);
          await expect.poll(() => rows.evaluateAll(nodes => nodes.flatMap(row => {
            const parts = [...row.querySelectorAll('.today-text,.mi-ring,.today-when')];
            return parts.filter(part => part.scrollWidth > part.clientWidth || part.getBoundingClientRect().right > row.getBoundingClientRect().right).map(el => el.textContent);
          }))).toEqual([]);
          await expect.poll(() => view.locator('.jr-list').evaluate(el => {
            const bar = document.querySelector('.status-bar')?.getBoundingClientRect();
            el.scrollTop = el.scrollHeight;
            const rect = el.querySelector('.today-step:last-child')!.getBoundingClientRect();
            return !bar || rect.right <= bar.left ? 0 : rect.bottom - bar.top;
          })).toBeLessThanOrEqual(0);
          await page.screenshot({ path: info.outputPath('today-' + theme + '-' + density + '-' + width + '.png'), scale: 'css', animations: 'disabled' });
          await root.focus();
          await page.keyboard.press('Control+Shift+.');
        }
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await showTasks(view);
      for (const [id, plan] of [['S-28JT97', 'R12A'], ['S-HTPRE9', 'R12B']]) {
        const row = view.locator('.today-step[data-step="' + id + '"]');
        await expect(row).toHaveAttribute('title', /DEMO-HBM12 · 300010 2D INSP/);
        await expect(row).not.toContainText('DEMO-HBM12');
        await expect(row.locator('.today-text > span')).toHaveText('2D INSP');
        await expect(row.locator('small')).toContainText(plan + ' · ');
        await row.click();
        await expect(screen(page, 'plan').locator('.mi-plan-heading [data-plan].on')).toHaveText(plan);
        await expect(screen(page, 'plan').locator('.mi-peek')).toContainText(id);
        await expect(screen(page, 'plan').locator('.mi-peek').locator('.mi-step-path')).toContainText(plan);
        await page.keyboard.press('Escape');
        await open(page, 'today');
      }
    }, theme);
  });
}

test('B10 오늘 · 나란히 보기, 묶음과 표시 필터, 제목·상세·완료·되돌리기, 빠른 추가', async ({}, info) => {
  await run(info, async (page, read) => {
    const view = screen(page, 'today');
    const panes = await view.locator('.jr-pane, .jr-main').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()));
    expect(panes).toHaveLength(2);
    expect(Math.abs(panes[0].top - panes[1].top)).toBeLessThanOrEqual(1);
    expect(panes[0].right).toBeLessThanOrEqual(panes[1].left);
    expect(panes[0].width).toBeGreaterThan(0);
    const rows = view.locator('.today-task');
    await expect(view.locator('[data-a=scope]')).toContainText('나와 미지정');
    await expect.poll(() => view.locator('[data-group] .today-section').evaluateAll(nodes => nodes.map(el => el.getAttribute('title'))))
      .toEqual(['지남 1개','이월 1 · 오늘 4','이번 주 1개','다음 주 1개','나중에 2개']);
    expect(await ids(view.locator('[data-bucket=late]'))).toEqual(['T-0520']);
    expect((await ids(view.locator('[data-bucket=today]'))).sort()).toEqual(['T-0509','T-0510','T-0511','T-0512','T-0517']);
    expect(await ids(view.locator('[data-bucket=week]'))).toEqual(['T-0513']);
    const marked = async () => {
      await view.locator('[data-a=scope]').click();
      await page.locator('.menu:visible').getByText('중요·긴급만 보기',{exact:true}).click();
    };
    await marked();
    expect(await ids(rows)).toEqual(['T-0520','T-0510','T-0513']);
    await expect(rows.locator('.today-mark.star')).toHaveCount(1);
    await expect(rows.locator('.today-mark.urgent')).toHaveCount(2);
    await marked();
    expect((await ids(view.locator('[data-planned="2026-12-15"]'))).sort()).toEqual(['T-0509','T-0510','T-0511','T-0517','T-0520']);
    await expect(view.locator('.jr-days:not(.mi-ghost) .jr-day.selected .jr-editor:visible .tchip')).toHaveCount(5);
    const row = view.locator('[data-iss=T-0511]');
    await row.locator('.today-title').dblclick();
    await expect(page.locator('.mi-peek')).toContainText('T-0511');
    await page.keyboard.press('Escape');
    await row.locator('.today-title').click();
    await expect(row.locator('.edit-in')).toHaveCount(0);
    await row.press('F2');
    await expect(row.locator('.edit-in')).toBeFocused();
    await row.locator('.edit-in').press('Escape');
    await row.locator('.today-check').click();
    await expect(row.locator('.today-check[aria-label="T-0511 완료 해제"]')).toBeVisible();
    await expect(view.locator('.le-l:has([data-issue=T-0511]) .jr-check .mi-ring[data-status=done]')).toBeVisible();
    await view.locator('.toast button').click();
    await expect(row.locator('.today-check')).toHaveAttribute('aria-label', 'T-0511 완료');
    await view.locator('[data-jr-more]').click();
    await page.locator('.menu:visible').getByText('원문 보기',{exact:true}).click();
    await expect(view.locator('pre.jr-raw:visible')).toContainText('[[T-0511]]');
    await view.locator('[data-jr-more]').click();
    await page.locator('.menu:visible').getByText('편집으로 돌아가기',{exact:true}).click();
    await expect(view.locator('.jr-days:not(.mi-ghost) .jr-day.selected .jr-editor:visible .le')).toBeVisible();
    await view.locator('[data-a=add]').click();
    const input = view.locator('#qa');
    await expect(input).toBeFocused();
    await input.fill('신규 재검증 @정TD ~내일 ! 제품:DEMO-HBM12');
    await input.press('Enter');
    const added = rows.filter({ hasText: '신규 재검증' });
    await expect(added).toHaveCount(1);
    const id = await added.getAttribute('data-iss');
    expect(id).toMatch(/^T-\d+$/);
    const file = await read(issue(id!));
    for (const field of ['requester: "정TD"', 'planned: "2026-12-15"', 'due: "2026-12-16"', 'mark: "urgent"', 'f_product: "DEMO-HBM12"']) expect(file).toContain(field);
    expect((await read(journal())).trim().endsWith('- [!] 신규 재검증 [[' + id + ']]')).toBe(true);
    await expect(view.locator('.jr-days:not(.mi-ghost) .jr-day.selected .jr-editor:visible .tchip').last()).toHaveText(id!);
  });
});

test('B9 S4 · 오늘·상세·일지·구조 각각에서 제목과 상태를 바꿔 나머지 세 화면과 파일 대조', async ({}, info) => {
  await run(info, async (page, read) => {
    const id = 'T-0509';
    const view = screen(page, 'today');
    const list = view.locator('.today-task[data-iss=T-0509]');
    const line = view.locator('.jr-days:not(.mi-ghost) .jr-day.selected .jr-editor:visible .le-l:has(.tchip[data-issue=T-0509])');
    await openInspectorDock(page);
    const detail = screen(page, 'inspector');
    // The dock animation crosses the task overlay breakpoint.
    await expect(view).toHaveClass(/\bjr-overlay\b/);
    const structure = screen(page, 'structure').locator('[data-issue=T-0509]');
    await showTasks(view);
    await list.locator('.today-title').dblclick();
    await expect(page.locator('.mi-peek')).toContainText(id);
    await page.keyboard.press('Escape');
    await expect(detail).toContainText(id);
    const check = async (title: string, status: 'doing' | 'done' | 'todo') => {
      const done = status === 'done';
      await expect.poll(() => read(issue(id))).toMatch(new RegExp('status: ["\']?' + status));
      await expect.poll(() => read(issue(id))).toContain(title);
      const linked = '- [' + (done ? 'x' : ' ') + '] ' + title + ' [[' + id + ']]';
      await expect.poll(() => read(journal())).toContain(linked);
      expect((await read(journal())).split('[[' + id + ']]')).toHaveLength(2);
      await expect(detail.locator('[data-input=title]')).toHaveValue(title);
      await expect(detail.locator('[data-field=status][aria-pressed=true]')).toHaveAttribute('data-value', status);
      if (!await view.isVisible()) await open(page, 'today');
      await showTasks(view);
      await expect(list.locator('.today-title')).toHaveText(title);
      await expect(list.locator('.today-check')).toHaveAttribute('aria-label', id + (done ? ' 완료 해제' : ' 완료'));
      if (done) {
        await expect(list).toHaveClass(/\bdone\b/);
        await expect(view.locator('[data-iss=T-0509] ~ [data-bucket=today]:not(.done)')).toHaveCount(0);
      }
      await expect(line.locator('.le-t')).toHaveText(title);
      await expect(line.locator('.jr-check')).toHaveAttribute('aria-label', done ? '완료 해제' : '완료');
      await page.screenshot({ path: info.outputPath('S4-' + status + '-' + title + '.png'), scale: 'css' });
      await open(page, 'structure');
      await expect(structure.locator('.mi-structure-title')).toHaveText(title);
      await expect(structure.locator('.stc .mi-status-' + status)).toBeVisible();
      await open(page, 'today');
      await showTasks(view);
    };
    const rename = async (input: Locator, title: string) => {
      await input.fill(title);
      await input.press('Enter');
    };
    await test.step('오늘 목록', async () => {
      await list.press('F2');
      await rename(list.locator('.edit-in'), '비교 평가');
      await check('비교 평가', 'doing');
      await list.locator('.today-check').click();
      await check('비교 평가', 'done');
    });
    await test.step('상세 칩', async () => {
      await rename(detail.locator('[data-input=title]'), '비교 평가 2차');
      await check('비교 평가 2차', 'done');
      await detail.locator('[data-field=status][data-value=todo]').click();
      await check('비교 평가 2차', 'todo');
    });
    await test.step('일지 연결 줄', async () => {
      if (await view.evaluate(el => el.classList.contains('jr-overlay'))) await view.locator('[data-jr-todo]').click();
      await line.locator('.le-t').click();
      await page.keyboard.press('End');
      await page.keyboard.insertText(' 확인');
      await view.locator('[data-jr-more]').focus();
      await check('비교 평가 2차 확인', 'todo');
      if (await view.evaluate(el => el.classList.contains('jr-overlay'))) await view.locator('[data-jr-todo]').click();
      await line.locator('.jr-check').click();
      await check('비교 평가 2차 확인', 'done');
    });
    await test.step('구조 상태', async () => {
      await open(page, 'structure');
      await structure.locator('.lvi').click();
      await expect(structure).toHaveClass(/\bcur\b/);
      await page.keyboard.press('F2');
      await rename(structure.locator('[data-title-input]'), '비교 평가 3차');
      await check('비교 평가 3차', 'done');
      await open(page, 'structure');
      await structure.locator('.stc').click();
      await check('비교 평가 3차', 'todo');
    });
  });
});

test('B10 할일 목록 · 6개 필터와 필드 검색, 메모 호버, J/K/X/Enter, N', async ({}, info) => {
  await run(info, async (page, read) => {
    const tasks = await open(page, 'tasks');
    const rows = tasks.locator('#tl2 .ir');
    const expected = {
      open: [520, 510, 509, 511, 512, 513, 518, 521, 522], today: [520, 510, 509, 511],
      week: [520, 510, 509, 511, 512, 513], over: [520], mark: [520, 510, 513], done: [517],
    };
    for (const [filter, matches] of Object.entries(expected)) {
      const button = tasks.locator('#fseg [data-f=' + filter + ']');
      await expect(button.locator('.n')).toHaveText(String(matches.length));
      await button.click();
      expect(await ids(rows)).toEqual(matches.map(n => 'T-0' + n));
    }
    await tasks.locator('[data-f=open]').click();
    const box = tasks.locator('#tl2');
    const search = tasks.locator('#tq');
    const searches: Record<string, number[]> = {
      '재검증없는조건': [], '오검출': [510], 'T-0509': [509], '정TD': [510, 509, 513],
      '300010': [510, 509, 511], 'pad height': [512],
    };
    for (const [term, matches] of Object.entries(searches)) {
      await search.fill(term);
      await expect.poll(() => ids(rows)).toEqual(matches.map(n => 'T-0' + n));
      if (!matches.length) await expect(box.locator('.empty')).toContainText('조건에 맞는 할 일이 없어요');
    }
    await search.fill('');
    await tasks.locator('[data-iss=T-0509] .tt').hover();
    await expect(tasks.getByRole('tooltip')).toContainText('동일 시편 외곽에서 설비 B 검출 건수가 많음');
    await page.screenshot({ path: info.outputPath('task-preview.png'), scale: 'css' });
    await tasks.locator('h1').hover();
    await expect(tasks.getByRole('tooltip')).toHaveCount(0);
    await search.press('Escape');
    await expect(box).toBeFocused();
    const selected = box.locator('.ir.sel');
    await expect(selected).toHaveAttribute('data-iss', 'T-0509');
    for (const [key, id] of [['j', 'T-0511'], ['k', 'T-0509'], ['ArrowDown', 'T-0511'], ['ArrowUp', 'T-0509']]) {
      await page.keyboard.press(key);
      await expect(selected).toHaveAttribute('data-iss', id);
    }
    await page.keyboard.press('j');
    await page.keyboard.press('Enter');
    await expect(page.locator('.mi-peek')).toContainText('T-0511');
    await page.keyboard.press('Escape');
    await box.focus();
    await page.keyboard.press('x');
    await expect.poll(() => read(issue('T-0511'))).toMatch(/status: ["']?done/);
    await expect(tasks.locator('[data-f=done] .n')).toHaveText('2');
    await expect(box.locator('[data-iss=T-0511]')).toHaveCount(0);
    await tasks.locator('.toast button').click();
    await expect(box.locator('[data-iss=T-0511]')).toBeVisible();
    await box.focus();
    await page.keyboard.press('n');
    await expect(tasks.locator('[data-inline-add] [data-inline-input=title]')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(box).toBeFocused();
    await page.keyboard.press('/');
    await expect(search).toBeFocused();
  });
});

test('B10 주간 · 월~일 가로·세로 편집, 계획·납기·날짜 없음, 주말과 주차, 번호 칩 이동·복귀', async ({}, info) => {
  await run(info, async (page, read) => {
    const week = await open(page, 'week');
    const days = week.locator('.jr-days:not(.mi-ghost) .jr-day[data-day]:visible');
    await expect.poll(() => days.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-day'))))
      .toEqual(Array.from({ length: 7 }, (_, i) => '2026-12-' + (14 + i)));
    await expect(days.locator('.le[contenteditable=true]')).toHaveCount(7);
    for (const width of [1440, 700]) {
      await page.setViewportSize({width, height:900});
      await settleJournal(page);
      const positions = await days.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()));
      for (let i = 1; i < positions.length; i++) {
        const vertical = width === 700;
        expect(positions[i][vertical ? 'left' : 'top']).toBe(positions[0][vertical ? 'left' : 'top']);
        expect(positions[i][vertical ? 'top' : 'left']).toBeGreaterThanOrEqual(positions[i - 1][vertical ? 'bottom' : 'right'] - 1);
      }
    }
    await page.setViewportSize({width:1440, height:900});
    await expect(week.locator('.jr-day.selected:visible')).toHaveAttribute('data-day', today);
    await showTasks(week);
    const list = week.locator('.jr-list');
    await list.locator('[data-group=later] [data-a=more]').click();
    for (const [bucket, expected] of Object.entries({late:[520], today:[509,510,511,512,517], week:[513], next:[518], later:[521,522]})) {
      expect((await ids(list.locator('[data-bucket=' + bucket + ']'))).sort()).toEqual(expected.map(n => 'T-0' + n));
    }
    const planned = list.locator('.today-task:not(.done):not([data-planned=""])');
    expect((await ids(planned)).sort()).toEqual(['T-0509','T-0510','T-0511','T-0512','T-0513','T-0520']);
    for (const [id, date] of [['T-0509','17'],['T-0510','16'],['T-0511','18'],['T-0512','19']]) {
      await expect(list.locator('[data-iss=' + id + '] .today-when').last()).toHaveText('납기 ' + (date === '16' ? '내일' : '12/' + date + ' · D-' + (Number(date) - 15)));
      expect(await read(issue(id))).toContain('due: "2026-12-' + date + '"');
    }
    const weekend = week.locator('[data-jr-weekend]');
    await expect(weekend).toHaveAccessibleName('주말 숨기기');
    await week.locator('[data-jr-more]').click();
    await page.locator('.menu:visible').getByText('주말 표시', {exact:true}).click();
    await expect(weekend).toHaveAttribute('aria-pressed', 'false');
    await settleJournal(page);
    await expect(days).toHaveCount(5);
    await expect(weekend).toHaveAccessibleName('주말 보기');
    await weekend.click();
    await expect(weekend).toHaveAttribute('aria-pressed', 'true');
    await settleJournal(page);
    await expect(days).toHaveCount(7);
    await week.locator('[data-jr-nav=prev]').click();
    await expect(days.first()).toHaveAttribute('data-day', '2026-12-07');
    await week.locator('[data-jr-nav=today]').click();
    await expect(days.first()).toHaveAttribute('data-day', '2026-12-14');
    await settleJournal(page);
    const before = await read(journal());
    const chip = days.nth(1).locator('.tchip[data-issue=T-0509]');
    await chip.locator('..').hover();
    await chip.dragTo(days.first().locator('.jr-day-head'));
    await expect.poll(() => read(issue('T-0509'))).toMatch(/planned: ["']?2026-12-14/);
    expect(await read(issue('T-0509'))).toMatch(/due: ["']?2026-12-17/);
    await expect(days.first().locator('[data-issue=T-0509]')).toHaveCount(1);
    await expect(week.locator('.toast')).toContainText('12/15 → 12/14');
    await page.screenshot({ path: info.outputPath('week-move.png'), scale: 'css' });
    await week.locator('.toast button').click();
    await expect.poll(() => read(journal())).toBe(before);
    await expect.poll(() => read(issue('T-0509'))).toMatch(/planned: ["']?2026-12-15/);
    await week.locator('[data-jr-nav=next]').click();
    await expect(days.first()).toHaveAttribute('data-day', '2026-12-21');
    await settleJournal(page);
    // The day under the caret takes the letters. The other six still show their hint.
    await expect(week.locator('.jr-day.selected .le:focus')).toHaveCount(1);
    await expect(days.locator('.le-ph')).toHaveCount(6);
    for (let index = 0; index < 7; index++) {
      const day = days.nth(index);
      await day.locator('.le-ph, .le-t').first().click();
      await page.keyboard.insertText('일지 확인 ' + index);
      await page.keyboard.press('Control+s');
    }
    for (let index = 0; index < 7; index++) {
      const path = journal('2026-12-' + (21 + index));
      await expect.poll(() => read(path).catch(error => {
        if (error.code === 'ENOENT') return null;
        throw error;
      })).toContain('일지 확인 ' + index);
    }
  });
});

test('B10 월간 · 두 방향의 주차·요일, 오늘 강조와 기록·건수, 주말, 계획 변경·복귀와 날짜 열기', async ({}, info) => {
  await run(info, async (page, read) => {
    const month = await open(page, 'month');
    const grid = month.locator('.jr-month:not(.mi-ghost) .mo > .mog');
    const cells = grid.locator('.c[data-day]');
    const current = grid.locator('.tod');
    const issueIds = ['T-0509', 'T-0510', 'T-0511', 'T-0520', 'T-0517'];
    const mondays = ['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28'];
    for (const axis of ['across', 'down']) {
      if (axis === 'down') await month.locator('[data-axis]').click();
      await expect(grid).toHaveClass(new RegExp(axis));
      await expect(month.locator('[data-axis]')).toHaveAttribute('aria-pressed', String(axis === 'down'));
      const headers = grid.locator('.hd[data-week]');
      await expect(headers).toHaveCount(5);
      for (const [i, monday] of mondays.entries()) {
        await expect(headers.nth(i)).toHaveAttribute('data-week', monday);
        await expect(headers.nth(i)).toHaveAttribute('title', new RegExp('^' + (49 + i) + '주'));
        await expect(cells.nth(i * 7).locator('[data-day-open]')).toHaveAttribute('title', new RegExp('^' + (49 + i) + '주'));
        if (axis === 'down') await expect(headers.nth(i)).toContainText(['11/30', '12/7', '12/14', '12/21', '12/28'][i]);
      }
      await expect(grid.locator('.wd')).toHaveText(['월', '화', '수', '목', '금', '토', '일']);
      await expect(cells).toHaveCount(35);
      await expect(current).toHaveAttribute('data-day', today);
      await expect(current.locator('.jl').first()).toContainText('09:10');
      await grid.evaluate(async el => {
        await Promise.allSettled(el.getAnimations({ subtree: true }).filter(a => a.effect?.getTiming().iterations === 1)
          .map(a => a.finished));
      });
      const layout = await cells.evaluateAll(nodes => nodes.map(node => {
        const { x, y } = node.getBoundingClientRect();
        const number = node.querySelector('[data-day-open]')!;
        return { x, y, date: node.getAttribute('data-day'), top: number.getBoundingClientRect().top,
          fill: getComputedStyle(number).backgroundColor };
      }));
      for (const [i, cell] of layout.entries()) {
        const week = i - i % 7;
        const weekday = i % 7;
        const row = axis === 'across' ? week : weekday;
        const column = axis === 'across' ? weekday : week;
        expect(cell.date).toBe(new Date(Date.UTC(2026, 10, 30 + i)).toISOString().slice(0, 10));
        expect(cell.x).toBe(layout[column].x);
        expect(cell.y).toBe(layout[row].y);
        expect(cell.top).toBe(layout[row].top);
        if (cell.date === today) expect(cell.fill).not.toBe(layout[i - 1].fill);
      }
      await expect(grid.locator('.out')).toHaveCount(4);
      await expect(current.locator('.jl')).toHaveCount(1);
      const shown = await ids(current.locator('.it'));
      const capacity = await cells.first().locator('.ls').evaluate(el => Math.floor(el.clientHeight / parseFloat(getComputedStyle(el).lineHeight)));
      expect(shown).toHaveLength(Math.max(2, Math.min(capacity, axis === 'down' ? 3 : 5)) - 2);
      expect(shown).toEqual(issueIds.slice(0, shown.length));
      const more = current.locator('[data-issues-expand]');
      await expect(more).toHaveText((issueIds.length - shown.length) + '개 더');
      await page.screenshot({ path: info.outputPath('month-' + axis + '.png'), scale: 'css' });
      await more.click();
      const panel = month.locator('[data-day-panel]');
      await expect(panel.locator('.le-l:not(:has(.tchip)) .le-t').filter({hasText:/\S/})).toHaveCount(4);
      await expect(panel.locator('.ir[data-iss]')).toHaveCount(0);
      expect(await panel.locator('.tchip').evaluateAll(nodes => nodes.map(n => n.getAttribute('data-issue')).sort())).toEqual([...issueIds].sort());
      await panel.getByRole('button', { name: '닫기', exact: true }).click();
      await expect(panel).toHaveCount(0);
      await month.locator('[data-jr-weekend]').click();
      await expect(cells).toHaveCount(25);
      await month.locator('[data-jr-weekend]').click();
      await expect(cells).toHaveCount(35);
    }
    await month.locator('[data-axis]').click();
    const original = await read(journal('2026-12-14'));
    const target = grid.locator('[data-day="2026-12-17"]');
    await grid.locator('[data-day="2026-12-14"] [data-iss=T-0512]').dragTo(target);
    await expect.poll(() => read(issue('T-0512'))).toMatch(/planned: ["']?2026-12-17/);
    expect(await read(issue('T-0512'))).toMatch(/due: ["']?2026-12-19/);
    await expect(target.locator('[data-iss=T-0512]')).toBeVisible();
    await month.locator('.toast button').click();
    await expect.poll(() => read(journal('2026-12-14'))).toBe(original);
    await expect.poll(() => read(issue('T-0512'))).toMatch(/planned: ["']?2026-12-14/);
    await grid.locator('[data-day="2026-12-14"] [data-day-open]').dblclick();
    await expect(screen(page, 'day').locator('h1')).toContainText('12월 14일 월요일');
    await open(page, 'month');
    await month.locator('[data-jr-nav=today]').click();
    await current.locator('[data-day-open]').dblclick();
    await expect(screen(page, 'today')).toBeVisible();
  });
});

test('WP-11 할일 · 200행 초과 시 가상 스크롤과 마지막 행 검색', async ({}, info) => {
  await run(info, async page => {
    const tasks = await open(page, 'tasks');
    await expect(tasks.locator('#fseg [data-f=open] .n')).toHaveText('209');
    const box = tasks.locator('#tl2');
    const rows = box.locator('.ir');
    await expect(rows.first()).toHaveAttribute('data-iss', 'T-0520');
    expect(await rows.count()).toBeLessThan(209);
    await box.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await expect(rows.last()).toHaveAttribute('data-iss', 'T-1199');
    await expect(rows.last()).toBeInViewport();
    expect(await rows.count()).toBeLessThan(209);
    await tasks.locator('#tq').fill('목록 검증 199');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toHaveAttribute('data-iss', 'T-1199');
    await expect(rows.first()).toBeInViewport();
  }, 'dark', 200);
});
