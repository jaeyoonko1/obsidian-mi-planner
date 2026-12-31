import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { desktop, main, nav, setup, tick } from './auroraHarness';
import { openJournal, closeTrustSettings, expect, settleJournal, test, withIsolatedVault } from './harness';
import { boardUI, issueHashes } from './wp24-boardHelpers';
import { repo } from '../tools/vault-fixtures.mjs';

const journal = (root: string, day: string) => join(root, 'MI/일지/2026/2026-12-' + day + '.md');
const read = (path: string) => readFile(path, 'utf8');

test('1 · 날짜 입력 확정', async ({}, info) => {
  await desktop(info, async (p, root) => {
    await nav(p).locator('[data-nav=issues]').click();
    await main(p).locator('[data-issue-detail=T-0509]').click();
    const panel = p.locator('.mi-peek');
    const file = join(root, 'MI/이슈/T-0509.md');
    for (const [day, action] of [['29', 'enter'], ['10', 'blur'], ['31', 'enter'], ['29', 'blur'], ['11', 'escape']]) {
      const before = await read(file);
      await panel.locator('[data-panel-open=due]').click();
      const input = panel.locator('[data-input=due]');
      await input.focus();
      await p.keyboard.press('ArrowLeft');
      await p.keyboard.press('ArrowLeft');
      await p.keyboard.type('2026', { delay: 120 });
      await p.keyboard.press('ArrowRight');
      await p.keyboard.type('12' + day, { delay: 120 });
      await expect(input).toHaveValue('2026-12-' + day);
      expect(await read(file)).toBe(before);
      await expect(input).toBeFocused();
      if (action === 'escape') {
        await p.keyboard.press('Escape');
        await expect(panel.locator('[data-panel-pop=due]')).toBeHidden();
        expect(await read(file)).toBe(before);
      } else {
        if (action === 'blur') await panel.locator('.itop').click();
        else await p.keyboard.press('Enter');
        await expect.poll(() => read(file)).toMatch(new RegExp('^due: ["\']?2026-12-' + day, 'm'));
      }
    }
  });
});

test('1 · 기간 필터는 입력 중 유지하고 확정 뒤 적용', async ({}, info) => {
  await desktop(info, async p => {
    await nav(p).locator('[data-nav=issues]').click();
    const view = main(p);
    await view.locator('[data-if=dates]').click();
    const start = view.getByLabel('납기 시작', { exact: true });
    await start.focus();
    await p.keyboard.type('2026', { delay: 120 });
    await p.keyboard.press('ArrowRight');
    await p.keyboard.type('1229', { delay: 120 });
    await expect(start).toHaveValue('2026-12-29');
    await expect(view.locator('[data-range=due]')).toHaveCount(0);
    await p.keyboard.press('Enter');
    await expect(view.locator('[data-range=due]')).toContainText('2026-12-29');
  });
});

test('2·6 · 연속 추가와 일지 빈 곳', async ({}, info) => {
  await desktop(info, async (p, root) => {
    const quick = main(p).locator('#qa');
    const folder = join(root, 'MI/이슈');
    const old = new Set(await readdir(folder));
    for (const text of ['첫 기록 @합성인 제품:합성P', '둘째 기록']) {
      await quick.fill(text);
      await quick.press('Enter');
      await expect(quick).toHaveValue('');
    }
    const added = async () => (await readdir(folder)).filter(name => !old.has(name)).sort();
    // The field clears at once and keeps its text as a draft until each file is written.
    await expect.poll(added).toHaveLength(2);
    const files = await added();
    const issue = join(folder, files[1]);
    const original = await read(issue);
    expect(original).not.toMatch(/합성인|합성P/);
    const editor = main(p).locator('.jr-day.selected:visible .le');
    await expect(editor).toContainText('둘째 기록');
    const path = journal(root, '15');
    const before = await read(path);
    const clickBlank = async () => {
      const point = await editor.evaluate(el => {
        const bottom = [...el.querySelectorAll('.le-l:not([hidden])')].at(-1)!.getBoundingClientRect().bottom;
        const day = el.closest('.jr-day')!;
        const x = day.getBoundingClientRect().left + 25, y = bottom + 8;
        const hit = document.elementFromPoint(x, y);
        if (!day.contains(hit) || hit?.closest('.le-l,button,input')) throw Error('No blank space below journal rows');
        return { x, y };
      });
      await p.mouse.click(point.x, point.y);
      await expect(editor).toBeFocused();
    };
    await clickBlank();
    await quick.click();
    expect(await read(path)).toBe(before);
    await clickBlank();
    await p.keyboard.insertText('별도 기록');
    await quick.click();
    await expect.poll(() => read(path)).toContain(before.trimEnd() + '\n별도 기록');
    expect(await read(issue)).toBe(original);
  });
});

test('2 · 주간 빈 곳 클릭은 원문을 보존하고 입력하면 새 줄에 저장', async ({}, info) => {
  await desktop(info, async (p, root) => {
    await openJournal(p, 'week');
    const editor = main(p).locator('.jr-day[data-day="2026-12-14"] .le');
    await expect(editor).toBeVisible();
    const path = journal(root, '14');
    const before = await read(path);
    const clickBlank = async () => {
      const box = (await editor.boundingBox())!;
      await p.mouse.click(box.x + 20, box.y + box.height + 40);
    };
    await clickBlank();
    await main(p).locator('.jr-head h1').click();
    expect(await read(path)).toBe(before);
    // The first click widened the day. Its text wraps again until the column settles.
    await settleJournal(p);
    await clickBlank();
    await p.keyboard.insertText('주간 새 기록');
    await main(p).locator('.jr-head h1').click();
    await expect.poll(() => read(path)).toContain(before.trimEnd() + '\n주간 새 기록');
  });
});

test('3 · 월간 연필과 F2', async ({}, info) => {
  await desktop(info, async (p, root) => {
    await openJournal(p, 'month');
    for (const day of ['14', '29']) {
      const path = journal(root, day);
      const before = await read(path).catch(error => { if (error.code !== 'ENOENT') throw error; return ''; });
      const cell = main(p).locator('.mog [data-day="2026-12-' + day + '"]');
      for (const write of [false, true]) {
        await cell.hover();
        if (day === '14') await cell.locator('[data-mini-edit]').click();
        else await cell.locator('[data-day-open]').press('F2');
        await expect(main(p).locator('[data-day-panel] .le')).toBeFocused();
        if (write) await p.keyboard.insertText('바로 기록');
        await p.keyboard.press('Escape');
        await expect(main(p).locator('.mi-month-edit')).toHaveCount(0);
        if (write) await expect.poll(() => read(path)).toContain(before.trimEnd() + '\n바로 기록');
        else if (before) expect(await read(path)).toBe(before);
        else await expect(read(path)).rejects.toMatchObject({ code: 'ENOENT' });
      }
    }
  });
});

test('4 · Plan 셀 안내', async ({}, info) => {
  await desktop(info, async p => {
    await nav(p).getByText('R12A', { exact: true }).first().click();
    const plan = main(p);
    await plan.locator('.cell[data-col="1"]').first().click();
    await expect(plan.locator('.hint')).not.toContainText('셋업 단계');
    await p.keyboard.press(']');
    await expect(plan.locator('[data-edit]')).toHaveValue(']');
    await p.keyboard.press('Escape');
    await p.keyboard.press('3');
    await expect(plan.locator('[data-edit]')).toHaveValue('3');
    await p.keyboard.press('Escape');
    await plan.locator('.cell[data-col="5"]').first().click();
    await expect(plan.locator('.hint')).toContainText('셋업 단계');
  });
});

test('5 · 구조 첫 Esc', async ({}, info) => {
  await desktop(info, async (p, root) => {
    await nav(p).locator('[data-nav=structure]').click();
    const before = await issueHashes(root);
    const add = main(p).locator('[data-structure-toolbar] [data-action=add]');
    const title = main(p).locator('[data-title-input]');
    await add.click();
    await expect(title).toBeFocused();
    await p.keyboard.press('Escape');
    await expect.poll(() => issueHashes(root)).toEqual(before);
    const grid = main(p).locator('.st');
    await grid.press('Control+z');
    await grid.press('Control+Shift+z');
    await tick(p);
    expect(await issueHashes(root)).toEqual(before);
    await add.click();
    await title.fill('보존할 제목');
    await title.press('Enter');
    await main(p).locator('[data-inline-field=title]').filter({ hasText: '보존할 제목' }).click();
    await title.press('Escape');
    await expect(title).toHaveCount(0);
    expect(Object.keys(await issueHashes(root))).toHaveLength(Object.keys(before).length + 1);
    await add.click();
    await title.fill('바깥 클릭 보존');
    await main(p).locator('.vh h1').click();
    await expect.poll(async () => {
      const names = Object.keys(await issueHashes(root)).filter(name => !(name in before));
      return Promise.all(names.map(name => read(join(root, 'MI/이슈', name))));
    }).toEqual(expect.arrayContaining([expect.stringContaining('보존할 제목'), expect.stringContaining('바깥 클릭 보존')]));
  });
});

test('5 · 하위 추가 뒤 Esc로 원래 구조 복원', async ({}, info) => {
  await desktop(info, async (p, root) => {
    const before = await issueHashes(root);
    const log = await read(journal(root, '15'));
    await nav(p).locator('[data-nav=issues]').click();
    await main(p).locator('[data-issue-detail=T-0509]').click();
    await p.locator('.mi-peek [data-action=child]').click();
    const input = main(p).locator('[data-title-input]');
    await expect(input).toBeFocused();
    await input.press('Escape');
    await expect.poll(() => issueHashes(root)).toEqual(before);
    expect(await read(journal(root, '15'))).toBe(log);
  });
});

test('5 · 개인 보드에서 만든 하위의 배치도 함께 취소', async ({}, info) => {
  await desktop(info, async (p, root) => {
    const before = await issueHashes(root);
    const ui = boardUI(p);
    await ui.structure();
    const id = await ui.create('personal', '합성 배치');
    await ui.importIssues(['T-0509']);
    const board = join(root, 'MI/.mi/boards', id + '.json');
    const snapshot = () => read(board).catch(error => { if (error.code !== 'ENOENT') throw error; return null; });
    const row = main(p).locator('[data-issue=T-0509]');
    await row.locator('.clv').click();
    const original = await snapshot();
    await p.keyboard.press('Shift+Enter');
    await expect(main(p).locator('[data-title-input]')).toBeFocused();
    expect(await snapshot()).not.toBe(original);
    await p.keyboard.press('Escape');
    await expect.poll(() => issueHashes(root)).toEqual(before);
    await expect.poll(snapshot).toBe(original);
  });
});

for (const theme of ['dark', 'light']) test('7 · 주간 여백 ' + theme, async ({}, info) => {
  await withIsolatedVault('MI-Week', info, async root => {
    await setup(root, theme, 'normal');
    await writeFile(join(root, '.obsidian/appearance.json'), JSON.stringify({
      cssTheme: '', theme: theme === 'light' ? 'moonstone' : 'obsidian',
    }));
  }, async p => {
    await p.setViewportSize({ width: 1440, height: 900 });
    await p.clock.setFixedTime(new Date('2026-12-15T09:10:00+09:00'));
    await p.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ }).click();
    await expect(nav(p).locator('[data-nav=today]')).toBeVisible({ timeout: 20000 }); // Start-up on a busy PC.
    await closeTrustSettings(p);
    await openJournal(p, 'week');
    const week = main(p).locator('.jr-main');
    await expect(week.locator('.jr-day:visible .le')).toHaveCount(7);
    await expect(p.locator('.notice:visible')).toHaveCount(0, { timeout: 10000 });
    await tick(p);
    await p.screenshot({ path: join(repo, 'qa/screens/WP-53/week-' + theme + '.png'), scale: 'css' });
    const gaps = await week.evaluate(el => {
      const bottom = el.getBoundingClientRect().bottom;
      return { pane: el.closest('.mi-host-content')!.getBoundingClientRect().bottom - bottom,
        window: innerHeight - bottom, status: document.querySelector('.status-bar')!.getBoundingClientRect().top - bottom };
    });
    console.log(theme, gaps);
    expect(Math.abs(gaps.window - 40)).toBeLessThanOrEqual(3);
    expect(gaps.status).toBeGreaterThanOrEqual(0);
  });
});
