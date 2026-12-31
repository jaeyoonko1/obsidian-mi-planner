import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Locator, Page } from '../plugin/node_modules/@playwright/test/index.js';
import { frontmatter, repo, timestamp, writeFixture } from '../tools/vault-fixtures.mjs';
import { nav, note, setup, tick } from './auroraHarness';
import { boardPath, statePath, type SavedBoard } from './wp24-boardHelpers';
import { closeTrustSettings, expect, openInspectorDock, test, withIsolatedVault } from './harness';

const shots = join(repo, 'qa/screens/issue-detail');
const sample = 'T-0503';
const labelNames = Array.from({ length: 10 }, (_, i) => '합성 검토 라벨 ' + (i + 1));
const customFields = Array.from({ length: 5 }, (_, i) => ({
  key: 'f_check_' + (i + 1), name: '합성 검토 사용자 정의 필드 ' + (i + 1), type: 'text',
}));
const cases = [
  ['long-title', 'T-0601', '합성 실험 조건과 측정 결과를 함께 확인하는 제목 '.repeat(14).trim()],
  ['zero-children', 'T-0602', '하위 이슈가 없는 합성 프로젝트'],
  ['thirty-children', 'T-0603', '하위 이슈가 서른 개 있는 합성 프로젝트'],
  ['long-memo', 'T-0604', '긴 메모가 있는 합성 이슈'],
  ['ten-labels', 'T-0605', '라벨이 열 개 있는 합성 이슈'],
  ['empty', 'T-0606', '빈 속성의 합성 이슈'],
  ['custom-fields', 'T-0607', '사용자 정의 필드가 있는 합성 이슈'],
] as const;
const memo = Array.from({ length: 28 }, (_, i) => `합성 메모 ${i + 1} · 동일 조건에서 표본과 결과를 다시 확인합니다.`).join('\n\n');

async function seed(vault: string) {
  const idsPath = join(vault, 'MI/.mi/ids.json');
  const ids = JSON.parse(await readFile(idsPath, 'utf8'));
  const issue = (id: string, title: string, fields: Record<string, unknown>, body = '') =>
    writeFixture(vault, `MI/이슈/${id}.md`, frontmatter({
      mi_type: 'issue', mi_id: id, title, aliases: [title], level: 'issue',
      status: 'todo', priority: 'normal', parent: '', mi_order: 0,
      planned: '', due: '', assignee: '', requester: '', mark: '', step: '',
      created: timestamp, updated: timestamp, ...fields,
    }, body));
  await Promise.all([
    ...cases.map(([name, id, title]) => {
      const fields: Record<string, unknown> = name.endsWith('-children') ? { level: 'project' } : {};
      if (name === 'zero-children') Object.assign(fields, { status: 'doing', step: 'S-28JT97', due: '2026-12-17' });
      if (name === 'ten-labels') fields.labels = labelNames;
      if (name === 'custom-fields') {
        for (const { key } of customFields) fields[key] = '합성 입력값 ' + key.slice(-1);
      }
      return issue(id, title, fields, name === 'long-memo' ? memo : '');
    }),
    ...Array.from({ length: 30 }, (_, i) => issue(`T-0${610 + i}`, `합성 하위 이슈 ${i + 1}`, {
      parent: '[[T-0603]]', mi_order: i, status: i % 3 === 0 ? 'done' : 'doing',
      priority: i % 2 === 0 ? 'high' : 'normal', due: '2026-12-17', assignee: '합성 담당',
    })),
    writeFile(join(vault, 'MI/.mi/structure.json'), JSON.stringify({ fields: customFields })),
    writeFile(idsPath, JSON.stringify({ ...ids, T: 639 })),
  ]);
}

async function capture(page: Page, panel: Locator, name: string, theme: string) {
  await expect(panel.locator('.mi-detail-head')).toBeVisible();
  await expect(page.locator('.notice:visible')).toHaveCount(0, { timeout: 12_000 });
  if (name !== 'child-hover') await page.mouse.move(10, 10);
  await tick(page);
  const overflow = await panel.evaluate(root => {
    const regions = '.mi-detail-fields, .mi-detail-head, .mi-issue-body, .mi-issue-main, .mi-issue-rail, ' +
      '.mi-issue-props, .mi-issue-links, .mi-prop, .mi-child-row, [data-inline-add], [data-section]';
    const frame = root.getBoundingClientRect();
    return [root, ...root.querySelectorAll(regions)].flatMap(el => {
      const rect = el.getBoundingClientRect();
      return rect.width && (el.scrollWidth > el.clientWidth + 1 || rect.left < frame.left - 1 ||
        rect.right > frame.right + 1 || rect.left < -1 || rect.right > innerWidth + 1)
        ? [el.getAttribute('data-section') ?? el.className] : [];
    });
  });
  expect(overflow, name + ' horizontal overflow').toEqual([]);
  await page.screenshot({ path: join(shots, name + '-' + theme + '.png'), scale: 'css', animations: 'disabled' });
}

async function prepare(page: Page, theme: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.setFixedTime(new Date('2026-12-15T09:10:00+09:00'));
  await page.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ }).click();
  await expect(nav(page).locator('[data-nav=issues]')).toBeVisible({ timeout: 30_000 });
  await closeTrustSettings(page);
  await expect(page.locator('body')).toHaveClass(new RegExp('theme-' + theme));
  await page.evaluate(() => window.app!.workspace.rightSplit.collapse());
}

async function seedFull(vault: string) {
  const title = 'TSV Reveal CMP 검출력';
  await writeFixture(vault, `MI/이슈/${sample}.md`, frontmatter({
    mi_type: 'issue', mi_id: sample, title, aliases: [title], level: 'project', parent: '[[T-0502]]', mi_order: 0,
    status: 'doing', priority: 'high', mark: 'star', planned: '2026-12-15', due: '2026-12-17',
    assignee: '김도윤', requester: '정TD', labels: ['검출력', '설비 비교'], step: 'S-28JT97', created: timestamp, updated: timestamp,
  }, ['설비 B가 같은 시편 외곽에서 더 많이 검출함.', '광학 조건을 고정하고 같은 위치 3점을 다시 측정.',
    '비교 범위는 외곽 5mm 링으로 합의.'].join('\n\n')));
  for (const [id, owner] of [['T-0509', '정TD'], ['T-0510', '이서진']]) {
    const path = join(vault, `MI/이슈/${id}.md`);
    await writeFile(path, (await readFile(path, 'utf8')).replace(/^priority:/m, `assignee: "${owner}"\npriority:`));
  }
  for (const [date, body] of [
    ['2026-12-15', '- [*] 외곽 오검출 원인 분류 [[T-0503]]\n- 외곽 검출 재확인 [[T-0503]]'],
    ['2026-12-14', '- 정TD와 비교 범위 합의 [[T-0503]]'],
  ]) await writeFixture(vault, `MI/일지/2026/${date}.md`, frontmatter({ mi_type: 'journal', mi_id: 'jr/' + date }, body));
  const text = await readFile(join(vault, note), 'utf8');
  await writeFile(join(vault, note), text.replace('mi_issue: "T-0509"', 'mi_issue: "T-0503"'));
  const boards: Record<string, SavedBoard> = {
    'detail-personal': { name: '12월 셋업', scope: 'personal', issueIds: ['T-0502', sample], placements: {
      'T-0502': { parent: '', order: 0 }, [sample]: { parent: 'T-0502', order: 0 },
    } },
    'detail-department': { name: 'HBM12 공동', scope: 'department', issueIds: [sample],
      placements: { [sample]: { parent: '', order: 0 } } },
  };
  for (const [id, board] of Object.entries(boards)) await writeFixture(vault, boardPath(id), JSON.stringify(board));
  await writeFixture(vault, statePath, JSON.stringify({ lastSelection: { issue: sample },
    structureBoards: { lastBoardId: 'detail-personal' } }));
}

test('값이 다 찬 이슈 캡처 · light/dark', async ({}, info) => {
  for (const theme of ['light', 'dark']) {
    await withIsolatedVault('MI-Issue-Full-' + theme, info, async vault => {
      await setup(vault, theme, 'compact');
      await seedFull(vault);
    }, async page => {
      await prepare(page, theme);
      await nav(page).locator('[data-nav=issues]').click();
      const issues = page.locator('.mi-issues:visible');
      await issues.getByRole('searchbox', { name: '이슈 텍스트' }).fill(sample);
      await issues.locator(`[data-issue-detail="${sample}"]`).click();
      const panel = page.locator('.mi-peek:visible #insp.mi-issue-mode');
      await expect(panel.locator('.itop .mono')).toHaveText(sample);
      await expect(panel.locator('[data-action=journal]')).toHaveCount(3);
      await expect(panel.locator('[data-action=note]')).toHaveCount(1);
      await expect(panel.locator('[data-action=board-location]')).toHaveCount(2);
      await expect(panel.locator('[data-board-locations] [aria-current=true]')).toContainText('12월 셋업');
      await expect(panel.locator('[data-action=remove-label]')).toHaveCount(2);
      await expect(panel.locator('.mi-child-row')).toHaveCount(3);
      await expect(panel.locator('[data-inspector-memo]')).toContainText('비교 범위는 외곽 5mm 링으로 합의.');
      await capture(page, panel, 'full', theme);
      if (theme === 'light') {
        await panel.locator('[data-panel-open=due]').click();
        await expect(panel.locator('[data-panel-pop=due]')).toBeVisible();
        await capture(page, panel, 'full-due', theme);
      }
    });
  }
});

for (const theme of ['light', 'dark']) {
  test('이슈 상세 화면 캡처 · ' + theme, async ({}, info) => {
    await withIsolatedVault('MI-Issue-Detail-' + theme, info, async vault => {
      await setup(vault, theme, 'compact');
      if (theme === 'light') await seed(vault);
    }, async page => {
      await prepare(page, theme);
      const issues = page.locator('.mi-issues:visible');
      const search = issues.getByRole('searchbox', { name: '이슈 텍스트' });
      const opener = (id: string) => issues.locator(`[data-issue-detail="${id}"]`);
      const peek = page.locator('.mi-peek:visible');
      const panel = peek.locator('#insp.mi-issue-mode');
      const close = async () => {
        await peek.locator('.mi-peek-close').click();
        await expect(peek).toHaveCount(0);
      };
      if (theme === 'light') {
        await nav(page).locator('[data-nav=structure]').click();
        await page.locator('.mi-structure:visible [data-issue="T-0509"] .cpath').dblclick();
        await expect(panel.locator('.itop .mono')).toHaveText('T-0509');
        await capture(page, panel, 'structure-1440x900', theme);
        await close();
      }
      await nav(page).locator('[data-nav=issues]').click();
      await search.fill(sample);
      await opener(sample).click();
      await expect(panel.locator('.itop .mono')).toHaveText(sample);
      const children = panel.locator('.mi-child-row');
      await expect(children).toHaveCount(3);
      for (const [width, height] of [[1440, 900], [1920, 1080], [3840, 2160]]) {
        await page.setViewportSize({ width, height });
        await capture(page, panel, `${width}x${height}`, theme);
        if (width !== 1440) continue;
        for (const name of ['more', 'due', 'level']) {
          await panel.locator(`[data-panel-open=${name}]`).click();
          const pop = panel.locator(`[data-panel-pop=${name}]`);
          await expect(pop).toBeVisible();
          await capture(page, panel, name, theme);
          await page.keyboard.press('Escape');
          await expect(pop).toBeHidden();
        }
        const child = children.first();
        await child.hover();
        await expect(child.locator('[data-inline-field=title]')).toHaveCSS('opacity', '1');
        await capture(page, panel, 'child-hover', theme);
        await child.locator('[data-inline-field=due]').click();
        const due = child.locator('[data-inline-input=due]');
        await expect(due).toBeFocused();
        await capture(page, panel, 'child-due-edit', theme);
        await due.press('Escape');
        await expect(due).toHaveCount(0);
        await panel.locator('.insp').focus();
      }
      await close();
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.evaluate(async () => {
        const ws = window.app!.workspace;
        await ws.createLeafBySplit(ws.activeLeaf!, 'vertical').setViewState({ type: 'mi-kanban', active: true });
      });
      await expect(page.locator('.mi-kanban:visible')).toBeVisible();
      await opener(sample).click();
      await expect(panel.locator('.itop .mono')).toHaveText(sample);
      await expect(children).toHaveCount(3);
      await capture(page, panel, 'split', theme);
      await close();
      await page.evaluate(() => window.app!.workspace.getLeavesOfType('mi-kanban')[0].detach());
      await openInspectorDock(page);
      const sidebar = page.locator('.mod-right-split:visible');
      await sidebar.evaluate(el => { (el as HTMLElement).style.width = '336px'; });
      await expect.poll(async () => Math.round((await sidebar.boundingBox())?.width ?? 0)).toBe(336);
      const dock = sidebar.locator('#insp.mi-issue-mode:visible');
      await expect(dock.locator('.itop .mono')).toHaveText('T-0503');
      await expect(dock.locator('.mi-child-row')).toHaveCount(3);
      await capture(page, dock, 'sidebar-336', theme);
      if (theme === 'dark') return;
      await page.evaluate(() => window.app!.workspace.rightSplit.collapse());
      for (const [name, id] of cases) {
        await search.fill(id);
        await opener(id).click();
        await expect(panel.locator('.itop .mono')).toHaveText(id);
        if (name === 'long-title') {
          const title = panel.locator('[data-input=title]');
          const lines = await title.evaluate(el => {
            const line = Number.parseFloat(getComputedStyle(el).lineHeight);
            return { visible: el.clientHeight / line, full: el.scrollHeight / line };
          });
          expect(lines.visible).toBeCloseTo(3, 0);
          expect(lines.full).toBeGreaterThan(3);
        }
        if (name.endsWith('-children')) {
          await expect(panel.locator('.mi-child-row')).toHaveCount(name === 'zero-children' ? 0 : 30);
        }
        if (name === 'long-memo') await expect(panel.locator('[data-inspector-memo]')).toContainText('합성 메모 28');
        if (name === 'ten-labels') await expect(panel.getByRole('button', { name: /합성 검토 라벨 \d+ 라벨 제거/ })).toHaveCount(10);
        if (name === 'custom-fields') {
          for (const { name } of customFields) await expect(panel.locator('.mi-issue-props')).toContainText(name);
        }
        await capture(page, panel, name, theme);
        await close();
      }
    });
  });
}
