import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { promisify } from 'node:util';
import type { Locator, Page } from '../plugin/node_modules/@playwright/test/index.js';
import { repo } from '../tools/vault-fixtures.mjs';
import { onRendererError, openInspectorDock, closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

const source = join(repo, 'qa/fixtures/mi_planner_src');
const script = join(repo, 'tools/migrate/mi_planner_to_obsidian.py');
const screens = join(repo, 'qa/screens/021/migrate');
const changed = 'MI/이슈/T-0041.md';
const notes = [
  '자료집', '자료집/현장 기록', '자료집/현장 기록/관찰.md', '자료집/현장 기록/관찰 (2).md',
  '자료집/현장 기록/개요.md', '자료집/가이드.md', '기준', '기준/기준.md', '기준 (2)', '기준 (2)/기준.md',
].map(path => 'MI/노트/' + path);

async function snapshot(root: string) {
  const files = (await readdir(root, { recursive: true, withFileTypes: true })).filter(item => item.isFile());
  const hashes: Record<string, string> = {};
  for (const file of files) {
    const path = join(file.parentPath, file.name);
    hashes[relative(root, path).split(sep).join('/')] = createHash('sha256').update(await readFile(path)).digest('hex');
  }
  return hashes;
}

async function migrate(vault: string, created: number, same: number, skipped: number, preview = false) {
  const { stdout, stderr } = await promisify(execFile)('python', [
    '-X', 'utf8', script, '--src', source, '--vault', vault, ...(preview ? [] : ['--apply']),
  ]);
  expect(stderr).toBe('');
  const report = stdout.split(/\r?\n/).slice(1).filter(Boolean);
  console.log(preview ? '미리보기' : '적용', report.find(line => line.startsWith('- 파일:')));
  expect(report).toEqual([
    '- 이슈: 5', '- 연결 줄: 2', '- 없는 할일을 가리키는 줄: 1', '- 일지 날짜: 3',
    '- 노트: 6', '- 노트 폴더: 4', '- 노트가 아니라 보관만 한 페이지: 3',
    '    · table (table)', '    · z/board (board)', '    · z/html (html)',
    '- 파일: 새로 ' + created + ', 같음 ' + same + ', 다름(건너뜀) ' + skipped + ', 덮어씀 0',
    ...(skipped ? ['  ! 이미 있고 내용이 달라 건너뜀: ' + changed] : []),
    ...(preview ? ['미리보기라 아무것도 쓰지 않았습니다.'] : []),
  ]);
}

async function verifyFiles(vault: string, originals: Record<string, string>) {
  const files = await snapshot(vault);
  expect(Object.keys(files)).toHaveLength(26);
  const read = (path: string) => readFile(join(vault, path), 'utf8');
  expect(JSON.parse(await read('MI/.mi/ids.json'))).toEqual({ T: 41, N: 6 });
  expect(JSON.parse(await read('MI/.mi/tree.json'))).toEqual({
    'MI/노트/자료집': 0, 'MI/노트/자료집/현장 기록': 0, 'MI/노트/기준': 1, 'MI/노트/기준 (2)': 2,
  });
  expect(Object.keys(files).filter(path => path.startsWith('MI/노트/')).sort()).toEqual(notes.filter(path => path.endsWith('.md')).sort());
  for (const [index, key, body] of [
    [2, 'z/z/z', '첫 번째 관찰 기록'], [3, 'z/z/a', '두 번째 관찰 기록'], [7, 'b', '겨울 기준'], [9, 'a', '가을 기준'],
  ] as const) {
    const text = await read(notes[index]);
    expect(text).toContain('mi_source: "mi_planner:' + key + '"');
    expect(text).toContain('\n---\n' + body + '\n');
  }
  expect(await read(notes[2])).toContain('mi_issue: "T-0041"');
  expect(await read(changed)).toContain('f_regions: ["오른쪽", "왼쪽"]');
  expect(await read('MI/일지/2026/2026-12-15.md')).toContain('\n  - [!] 분포 다시 확인 [[T-0041]]\n    - 같은 위치에서 한 번 더 확인\n');
  const archive = 'MI/보관/mi_planner/';
  expect(originals['vault/.trash/deleted/index.md']).toBeDefined();
  expect(files[archive + 'mi_planner.db']).toBe(originals['data/mi_planner.db']);
  for (const page of ['table', 'z/board', 'z/html']) {
    for (const filename of ['_page.json', page === 'z/html' ? 'index.html' : 'index.md']) {
      const path = page + '/' + filename;
      expect(originals['vault/' + path]).toBeDefined();
      expect(files[archive + '페이지/' + path]).toBe(originals['vault/' + path]);
    }
  }
  expect(files['MI/첨부/일지-2026-11-plot.png']).toBe(originals['vault/files/plot.png']);
  expect(files['MI/첨부/일지-2026-12-plot.png']).toBe(originals['vault/일지/2026/2026-12/files/plot.png']);
  expect(Object.keys(files).some(path => path.includes('.trash') || path.includes('삭제 기록'))).toBe(false);
}

async function verifyImage(view: Locator, month: string, naturalWidth: number, width?: number) {
  const image = view.locator('.le-image img');
  await expect(image).toBeVisible();
  await expect(image).toHaveAttribute('alt', '일지-2026-' + month + '-plot.png');
  await expect.poll(() => image.evaluate((el: HTMLImageElement) => [el.complete, el.naturalWidth, el.naturalHeight]))
    .toEqual([true, naturalWidth, 170]);
  expect(await image.getAttribute('width')).toBe(width ? String(width) : null);
  if (width) expect((await image.boundingBox())?.width).toBeCloseTo(width, 2);
}

async function verifyDesktop(page: Page, theme: string) {
  const nav = page.locator('[data-type=mi-nav]:visible');
  await openInspectorDock(page);
  const inspector = page.locator('.mod-right-split .mi-native-inspector:visible');
  const tree = page.locator('.mod-root .mi-structure:visible');
  const day = page.locator('.mod-root .mi-jr[data-view=day]:visible .jr-days:not(.mi-ghost) .jr-day.selected .jr-editor:visible');
  const today = page.locator('.mod-root [data-type=mi-today]:visible .jr-days:not(.mi-ghost) .jr-day.selected .jr-editor:visible');
  const shot = (name: string) => page.screenshot({ path: join(screens, name + '-' + theme + '.png'), scale: 'css' });
  const selected = (field: string) => inspector.locator('[data-field="' + field + '"][aria-pressed=true]');
  const detail = inspector.locator('.itop .mono');
  await expect(nav.locator('[data-nav=structure] .ct')).toHaveText('5');
  const visiblePaths = notes.filter(path => path !== 'MI/노트/기준/기준.md');
  await expect(nav.locator('[data-node]')).toHaveCount(9);
  await expect(nav.locator('[data-node="MI/노트/기준"]')).toHaveAttribute('aria-expanded', 'true');
  await expect(nav.locator('[data-node="MI/노트/기준/기준.md"]')).toHaveCount(0);
  expect(await nav.locator('[data-node]').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-node')))).toEqual(visiblePaths);
  await expect(nav.locator('[data-node] .lb')).toHaveText(['자료집', '현장 기록', '관찰', '관찰 (2)', '개요', '가이드', '기준', '기준 (2)', '기준']);
  await expect(nav.locator('[data-date]')).toHaveCount(2);
  const november = nav.locator('[data-month="2026-11"]');
  await expect(november).toHaveAttribute('aria-expanded', 'false');
  await november.click();
  await expect(november).toHaveAttribute('aria-expanded', 'true');
  await expect(nav.locator('[data-date]')).toHaveCount(3);
  await nav.locator('[data-nav=structure]').click();
  await expect.poll(() => tree.locator('.str').evaluateAll(rows => rows.map(row => row.getAttribute('data-issue'))))
    .toEqual(['T-0003', 'T-0007', 'T-0012', 'T-0041', 'T-0022']);
  await expect(tree.locator('.str .clv')).toHaveText(['에픽', '유형', '프로젝트', '이슈', '이슈']);
  await expect(tree.locator('.str .stc .mi-status-ring')).toHaveClass(
    ['doing', 'hold', 'todo', 'doing', 'done'].map(status => 'mi-status-ring mi-status-' + status));
  await expect(tree.locator('.str .mi-structure-status > .tnum')).toHaveText(['1/2', '1/2', '1/2']);
  expect(await tree.locator('.str').evaluateAll(rows => rows.map(row => (row as HTMLElement).style.getPropertyValue('--mi-lvl'))))
    .toEqual(['0', '1', '2', '3', '3']);
  await expect(tree.locator('.str .cpath')).toHaveText(['최상위', '관찰 기록 정비', '관찰 기록 정비 › 반복 관찰',
    '반복 관찰 › 겨울 표본 비교', '반복 관찰 › 겨울 표본 비교']);
  await tree.locator('.str[data-issue=T-0012] .lvi').click();
  await expect(detail).toHaveText('T-0012');
  await expect(selected('mark')).toHaveAttribute('data-value', 'star');
  await shot('structure');

  await nav.locator('[data-date="2026-12-14"]').click();
  await expect(day).toContainText('남은 기록 → 할일 #999');
  await expect(day.locator('.tchip')).toHaveCount(0);
  await nav.locator('[data-date="2026-11-30"]').click();
  await verifyImage(day, '11', 500);
  await day.locator('.tchip[data-issue=T-0022]').click();
  await expect(page.locator('.mi-peek .itop .mono')).toHaveText('T-0022');
  await page.keyboard.press('Escape');
  await expect(detail).toHaveText('T-0022');
  await expect(inspector.locator('[data-input=title]')).toHaveValue('초기값 기록');
  await nav.locator('[data-date="2026-12-15"]').click();
  await verifyImage(today, '12', 480, 320);
  const link = today.locator('.tchip[data-issue=T-0041]');
  await expect(link).toHaveText('T-0041');
  await expect(today.locator('.le-l:has(.tchip)')).toHaveCSS('--mi-d', '1');
  await expect(today.locator('.le-l').filter({ hasText: '같은 위치에서 한 번 더 확인' })).toHaveCSS('--mi-d', '2');
  await link.click();
  await expect(page.locator('.mi-peek .itop .mono')).toHaveText('T-0041');
  await page.keyboard.press('Escape');
  await expect(detail).toHaveText('T-0041');
  await expect(inspector.locator('[data-action=issue]:not(.mi-ancestor *)')).toHaveText(['관찰 기록 정비', '반복 관찰', '겨울 표본 비교']);
  await expect(inspector.locator('[data-input=title]')).toHaveValue('분포 다시 확인');
  await expect(selected('mark')).toHaveAttribute('data-value', 'urgent');
  await expect(selected('priority')).toHaveAttribute('data-value', 'high');
  await expect(selected('f_phase')).toHaveText('시험');
  await expect(selected('f_regions')).toHaveText(['왼쪽', '오른쪽']);
  await expect(inspector.locator('[data-input=f_review]')).toHaveValue('2026-12-18');
  await expect(inspector.locator('[data-input=f_owner]')).toHaveValue('검토자 가');
  await expect(inspector.locator('[data-inspector-memo]')).toContainText('동일한 간격으로 세 차례 관찰');
  await shot('journal');
  return inspector;
}

for (const theme of ['dark', 'light'] as const) {
  test('2C · MI_Planner 가져오기, 일지 이동, 재실행과 편집 보호 · ' + theme, async ({}, info) => {
    const originals = await snapshot(source);
    let root = '';
    await withIsolatedVault('MI-Migrate-' + theme, info, async vault => {
      root = vault;
      await mkdir(vault);
      await migrate(vault, 26, 0, 0, true);
      expect(await readdir(vault)).toEqual([]);
      await migrate(vault, 26, 0, 0);
      await verifyFiles(vault, originals);
      const config = join(vault, '.obsidian');
      await copyBuiltPlugin(vault);
      await cp(join(repo, 'theme/MI Graphite'), join(config, 'themes/MI Graphite'), { recursive: true });
      await writeFile(join(config, 'appearance.json'), JSON.stringify({ cssTheme: 'MI Graphite', theme: theme === 'dark' ? 'obsidian' : 'moonstone' }));
      await writeFile(join(config, 'community-plugins.json'), JSON.stringify(['mi-planner']));
      await writeFile(join(config, 'plugins/mi-planner/data.json'), JSON.stringify({ firstRunDone: true, name: '나', density: 'compact', start: 'today' }));
    }, async page => {
      page.setDefaultTimeout(5500);
      const errors: string[] = [];
      onRendererError(page, error => errors.push(error.stack || error.message || String(error)));
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.clock.setFixedTime(new Date('2026-12-15T09:00:00+09:00'));
      try {
        expect(await page.evaluate(() => window.require('electron').ipcRenderer.sendSync('version'))).toBe('1.13.7');
        await page.waitForFunction(() => window.app!.metadataCache.initialized && window.app!.metadataCache.isCacheClean());
        await page.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ }).click();
        await expect(page.locator('.mod-root .workspace-leaf-content[data-type=mi-today]:visible')).toBeVisible();
        await closeTrustSettings(page);
        await expect(page.locator('body')).toHaveClass(new RegExp('theme-' + theme));
        console.log('MI-Planner', await page.evaluate(() => window.app!.plugins.plugins['mi-planner'].manifest.version));
        const inspector = await verifyDesktop(page, theme);
        await migrate(root, 0, 26, 0);
        const readIssue = () => readFile(join(root, changed));
        const original = await readIssue();
        await inspector.locator('[data-field=priority][data-value=low]').click();
        await expect(inspector.locator('[data-field=priority][data-value=low]')).toHaveAttribute('aria-pressed', 'true');
        await expect.poll(async () => (await readIssue()).toString()).toMatch(/^priority: ["']?low["']?\s*$/m);
        const edited = await readIssue();
        expect(edited.equals(original)).toBe(false);
        expect(edited.toString()).toContain('mi_planner#41');
        await migrate(root, 0, 25, 1);
        expect(await readIssue()).toEqual(edited);
        expect(errors).toEqual([]);
      } catch (error) {
        console.error(errors, await page.locator('.notice').allTextContents());
        await page.screenshot({ path: info.outputPath('failure.png'), scale: 'css' });
        throw error;
      }
    });
    expect(await snapshot(source)).toEqual(originals);
  });
}
