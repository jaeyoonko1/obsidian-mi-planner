import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, sep } from 'node:path';
import type { Locator, Page, TestInfo } from '../plugin/node_modules/@playwright/test/index.js';
import { boardUI } from './wp24-boardHelpers';
import { repo } from '../tools/vault-fixtures.mjs';
import { onRendererError, openInspectorDock, closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

const issue = (id: number) => '이슈/T-0' + id + '.md';
const journal = '일지/2026/2026-12-15.md';
const config = '.mi/structure.json';
const output = join(repo, 'qa/screens/040/structure');

function controls(p: Page, root: string) {
  const tree = p.locator('.mod-root .mi-structure:visible');
  const inspector = p.locator('.mi-native-inspector:visible');
  const nav = p.locator('[data-type=mi-nav]:visible');
  const row = (id: number) => tree.locator('[data-issue="T-0' + id + '"]');
  const ids = () => tree.locator('.str').evaluateAll(rows => rows.map(row => row.getAttribute('data-issue')));
  const pick = (id: number, modifiers: ('Shift' | 'Control')[] = []) => row(id).locator('.lvi').click({ modifiers });
  const tool = (name: string) => tree.locator('[data-action="' + name + '"]').click();
  const mode = (name: string) => tree.locator('[data-mode="' + name + '"]').click();
  const read = (path: string) => readFile(join(root, 'MI', path), 'utf8');
  const snapshot = async () => {
    const paths = (await readdir(join(root, 'MI'), { recursive: true, withFileTypes: true }))
      .filter(entry => entry.isFile())
      .map(entry => join(entry.parentPath, entry.name).slice(join(root, 'MI').length + 1).split(sep).join('/'))
      .filter(path => !/^(보관\/|\.mi\/(archive\/|cache\/|state\.json(\.tmp)?$|recovery\.json(\.tmp)?$))/.test(path));
    return Object.fromEntries(await Promise.all(paths.map(async path => [path, await readFile(join(root, 'MI', path), 'base64')])));
  };
  return { p, root, tree, inspector, nav, row, ids, pick, tool, mode, read, snapshot,
    press: (key: string) => p.keyboard.press(key), dialog: p.locator('dialog.mi-structure-dialog:visible') };
}

async function desktop(info: TestInfo, exercise: (ui: ReturnType<typeof controls>) => Promise<void>, theme = 'dark') {
  let root = '';
  await withIsolatedVault('MI-Tree011', info, async vault => {
    root = vault;
    await cp(join(repo, 'sample-vault'), root, { recursive: true });
    const obsidian = join(root, '.obsidian');
    await cp(join(repo, 'theme', 'MI Graphite'), join(obsidian, 'themes', 'MI Graphite'), { recursive: true });
    await writeFile(join(obsidian, 'appearance.json'), JSON.stringify({ cssTheme: 'MI Graphite', theme: theme === 'dark' ? 'obsidian' : 'moonstone' }));
    await writeFile(join(obsidian, 'app.json'), JSON.stringify({ trashOption: 'local' }));
    await copyBuiltPlugin(root);
    await writeFile(join(obsidian, 'plugins/mi-planner/data.json'), JSON.stringify({ name: '나', firstRunDone: true, density: 'compact' }));
    await writeFile(join(root, 'MI', config), JSON.stringify({
      fields: [{ key: 'f_check', name: '검토', type: 'select', options: ['확인', '보류'] }],
      locations: [{ when: { level: 'issue' }, path: '연구 개발/{issue}', priority: 1 }],
    }));
  }, async p => {
    p.setDefaultTimeout(5000);
    const errors: string[] = [];
    onRendererError(p, error => errors.push(error.stack || error.message));
    await p.setViewportSize({ width: 1440, height: 900 });
    expect(await p.evaluate(() => window.require('electron').ipcRenderer.sendSync('version'))).toBe('1.13.7');
    await p.waitForFunction(() => {
      const cache = window.app!.metadataCache;
      return cache.initialized && cache.isCacheClean();
    });
    await p.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ }).click();
    await expect(p.locator('.mod-root [data-type=mi-today]:visible .today-step').first()).toBeVisible();
    await closeTrustSettings(p);
    await openInspectorDock(p);
    const ui = controls(p, root);
    await ui.nav.locator('[data-nav=structure]').click();
    await expect(ui.tree.locator('.str')).toHaveCount(21);
    try {
      await exercise(ui);
      expect(errors).toEqual([]);
    } catch (error) {
      console.log('Tree failure', errors, await p.locator('.notice').allTextContents(),
        await p.evaluate(() => document.activeElement?.outerHTML.slice(0, 130)));
      await p.screenshot({ path: info.outputPath('failure.png'), scale: 'css' });
      throw error;
    }
  });
}

async function drag(source: Locator, target: Locator, fraction = .5) {
  if (await source.getAttribute('data-node')) {
    // Both endpoints must be in the same visible scroll region throughout the drag.
    await target.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await source.scrollIntoViewIfNeeded();
    await expect(source).toBeInViewport();
    await expect(target).toBeInViewport();
  }
  const height = await target.evaluate(element => element.getBoundingClientRect().height);
  await source.dragTo(target, { targetPosition: { x: 55, y: height * fraction } });
}

test('WP45 Structure Home/End and range selection', async ({}, info) => {
  await desktop(info, async ({ tree, pick, press }) => {
    const rows = tree.locator('.str[data-issue]');
    await pick(509);
    await press('End');
    await expect(rows.last()).toHaveClass(/cur/);
    await press('Home');
    await expect(rows.first()).toHaveClass(/cur/);
    await press('Control+Shift+End');
    await expect(rows.last()).toHaveClass(/cur/);
    await expect(tree.locator('.str.sel')).toHaveCount(await rows.count());
    await press('Control+Home');
    await expect(rows.first()).toHaveClass(/cur/);
    await expect(tree.locator('.str.sel')).toHaveCount(1);
  });
});

test('S6 · 3구역 이동, 순환 거부, 들여쓰기와 되돌리기·다시 실행', async ({}, info) => {
  await desktop(info, async ({ p, tree, row, ids, pick, read, press, snapshot }) => {
    const before = await snapshot();
    const previous = await ids();
    await drag(row(503), row(509));
    await expect(p.locator('.notice').filter({ hasText: '자기 하위' })).toBeVisible();
    expect(await snapshot()).toEqual(before);
    await drag(row(511), row(509), .1);
    await expect.poll(ids).toEqual([...previous.slice(0, 3), 'T-0511', 'T-0509', 'T-0510', ...previous.slice(6)]);
    await drag(row(511), row(510), .9);
    await expect.poll(ids).toEqual(previous);
    await drag(row(511), row(510));
    await expect(row(511).locator('.inv')).toHaveText('⤴');
    expect(await read(issue(511))).toContain('[[T-0510]]');
    await press('Control+z');
    await expect(row(511).locator('.inv')).toHaveCount(0);
    await press('Control+Shift+z');
    await expect(row(511).locator('.inv')).toHaveText('⤴');
    await pick(511);
    await press('Alt+ArrowLeft');
    await expect.poll(() => read(issue(511))).toContain('[[T-0503]]');
    await expect(row(511).locator('.inv')).toHaveCount(0);
    await press('Alt+ArrowRight');
    await expect.poll(() => read(issue(511))).toContain('[[T-0510]]');
    await expect(row(511).locator('.inv')).toHaveText('⤴');
    await press('Alt+ArrowLeft');
    await press('Alt+ArrowRight');
    await expect(tree.locator('.st')).not.toHaveAttribute('aria-busy', 'true');
    await expect.poll(() => read(issue(511))).toContain('[[T-0510]]');
    await press('Control+z');
    await expect.poll(() => read(issue(511))).toContain('[[T-0503]]');
    await expect(row(511).locator('.inv')).toHaveCount(0);
  });
});

test('S6 · 접힘 복원, 방향키, Esc 순서, 다중 선택과 이동 창', async ({}, info) => {
  await desktop(info, async ({ p, tree, inspector, ids, pick, row, press, tool, dialog, read }) => {
    await pick(503);
    await press('ArrowLeft');
    await expect(row(509)).toHaveCount(0);
    await row(503).locator('.lvi').click({ button: 'right' });
    await p.locator('.menu:visible .menu-item').filter({ hasText: '하위 이슈만 보기' }).click();
    await expect.poll(ids).toEqual(['T-0509', 'T-0510', 'T-0511']);
    await press('Escape');
    await expect(row(503)).toBeVisible();
    await expect(row(509)).toHaveCount(0);
    await press('ArrowRight');
    await press('ArrowRight');
    await expect(row(509)).toHaveClass(/cur/);
    await press('ArrowLeft');
    await expect(row(503)).toHaveClass(/cur/);
    await press('Escape');
    await expect(tree.locator('.sel')).toHaveCount(0);
    await press('Escape');
    await expect(inspector).toContainText('선택한 항목이 없어요');
    await tool('collapse');
    await expect(tree.locator('.str')).toHaveCount(4);
    await tool('expand');
    await pick(509);
    await pick(511, ['Shift']);
    await expect(tree.locator('[data-selected-count]')).toHaveText('3개 선택');
    await pick(510, ['Control']);
    await expect(tree.locator('[data-selected-count]')).toHaveText('2개 선택');
    await row(509).locator('.lvi').click({ button: 'right' });
    await p.locator('.menu:visible .menu-item').filter({ hasText: '2건 이동…' }).click();
    await dialog.locator('[data-move-query]').fill('T-0504');
    await dialog.locator('select').selectOption('T-0504');
    await dialog.locator('[type=submit]').click();
    await expect(dialog).toHaveCount(0);
    for (const id of [509, 511]) expect(await read(issue(id))).toContain('[[T-0504]]');
    expect(await read(issue(510))).toContain('[[T-0503]]');
  });
});

test('S6 · 키보드 형제·하위 추가, 제목 편집, 하위 포함 휴지통과 복원', async ({}, info) => {
  await desktop(info, async ({ p, root, tree, row, pick, press, dialog, read, snapshot }) => {
    await pick(509);
    const input = tree.locator('[data-title-input]');
    await tree.locator('.st').evaluate(el => {
      for (const init of [{ isComposing: true }, { keyCode: 229 }]) {
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, ...init }));
      }
    });
    await expect(input).toHaveCount(0);
    await press('Control+Enter');
    await expect(input).toBeFocused();
    await input.fill('합성 형제');
    await press('Enter');
    await expect(row(523)).toContainText('합성 형제');
    await expect(tree.locator('.st')).toBeFocused();
    expect(await read(issue(523))).toContain('[[T-0503]]');
    await press('Shift+Enter');
    await expect(input).toBeFocused();
    await input.fill('합성 하위');
    await press('Enter');
    await expect(row(524)).toContainText('합성 하위');
    await expect(tree.locator('.st')).toBeFocused();
    expect(await read(issue(524))).toContain('[[T-0523]]');
    for (const key of ['F2', 'Enter']) {
      await press(key);
      await expect(input, key).toBeFocused();
      await input.fill('취소 시험');
      await press('Escape');
      await expect(row(524)).toContainText('합성 하위');
      await expect(tree.locator('.st')).toBeFocused();
    }
    const before = await snapshot();
    await pick(503);
    await press('Delete');
    await expect(dialog).toContainText('6개');
    await dialog.locator('[type=submit]').click();
    await expect(row(503)).toHaveCount(0);
    await expect(dialog).toHaveCount(0);
    const trash = await readdir(join(root, '.trash'), { recursive: true });
    for (const id of [503, 509, 510, 511, 523, 524]) expect(trash.some(path => path.endsWith('T-0' + id + '.md'))).toBe(true);
    expect(await read(journal)).not.toContain('[[T-0509]]');
    expect(await read(journal)).toContain('설비사 간 검출력 비교');
    await expect(p.locator('.toast button').filter({ hasText: '되돌리기' })).toBeVisible();
    await expect(tree.locator('.st')).toBeFocused();
    await press('Control+z');
    await expect(row(503)).toBeVisible();
    expect(await snapshot()).toEqual(before);
    await press('Control+Shift+z');
    await expect(row(503)).toHaveCount(0);
    await tree.locator('[data-action=undo]').click();
    await expect(row(524)).toBeVisible();
    expect(await snapshot()).toEqual(before);
  });
});

test('S6 · 분류 머리로 상태 변경, 묶기 편집, 개인 보드 파일 격리', async ({}, info) => {
  await desktop(info, async ({ p, tree, row, mode, read, tool, dialog, snapshot, press }) => {
    const before = await snapshot();
    await mode('class');
    await drag(row(509), tree.locator('[data-group=todo]'));
    await expect(row(509).locator('.mi-structure-status [data-inline-field=status]')).toContainText('할 일');
    expect(await read(issue(509))).toMatch(/status: ["']?todo/);
    await press('Control+z');
    await expect(row(509).locator('.mi-structure-status [data-inline-field=status]')).toContainText('진행');
    expect(await snapshot()).toEqual(before);
    await tool('definitions');
    await dialog.locator('select[name=group]').selectOption('priority');
    await dialog.locator('[type=submit]').click();
    await expect(tree.locator('[data-group=high]')).toBeVisible();
    await tool('undo');
    await expect(tree.locator('[data-group=todo]')).toBeVisible();
    const ui = boardUI(p);
    const board = '.mi/boards/' + await ui.create('personal', '합성 배치') + '.json';
    await ui.importIssues(['T-0509', 'T-0511']);
    const placed = await snapshot();
    await drag(row(511), row(509));
    await expect(row(511).locator('.inv')).toHaveText('⤴');
    expect(JSON.parse(await read(board)).placements['T-0511'].parent).toBe('T-0509');
    const after = await snapshot();
    expect(Object.keys(after).filter(path => after[path] !== placed[path])).toEqual([board]);
    expect({ ...placed, [board]: after[board] }).toEqual(after);
    await press('Control+z');
    await expect(row(511).locator('.inv')).toHaveCount(0);
    await expect.poll(snapshot).toEqual(placed);
    await press('Control+Shift+z');
    await expect(row(511).locator('.inv')).toHaveText('⤴');
    await tool('all');
    await mode('tree');
    await expect(row(511).locator('.inv')).toHaveCount(0);
  });
});

test('S6 · 수준 편집과 역순, 하위 복사와 원본 불변', async ({}, info) => {
  await desktop(info, async ({ tree, row, pick, read, dialog, tool, snapshot, press }) => {
    const before = await snapshot();
    await tool('definitions');
    const last = dialog.locator('[data-level-index="3"]');
    await last.locator('input').fill('검토 항목');
    await last.locator('[data-level-field=icon]').selectOption('star');
    await last.locator('[data-level-field=color]').selectOption('green');
    await drag(last.locator('.meta'), dialog.locator('[data-level-index="2"]'));
    await expect(dialog.locator('[data-level-index="2"] input')).toHaveValue('검토 항목');
    await dialog.locator('[type=submit]').click();
    await expect(row(509).locator('.inv')).toHaveText('⤴');
    await expect(row(509).locator('.mi-level-green[data-mi-level-icon=star]')).toBeVisible();
    expect(JSON.parse(await read(config)).levels[2]).toMatchObject({ key: 'issue', name: '검토 항목', rank: 2, color: 'green', icon: 'star' });
    await tool('definitions');
    await dialog.locator('[data-level-index="2"] [data-level-remove]').click();
    await expect(dialog.locator('[data-level-replacements]')).toContainText('10개 이슈');
    await dialog.locator('[data-action=level-add]').click();
    await expect(dialog.locator('[data-level-index]')).toHaveCount(4);
    await dialog.getByText('취소', { exact: true }).click();
    await tool('undo');
    await expect(row(509).locator('.inv')).toHaveCount(0);
    await expect.poll(snapshot).toEqual(before);
    await pick(503);
    await tool('copy');
    await expect(tree.locator('.str')).toHaveCount(25);
    await expect(row(523)).toContainText('TSV Reveal CMP 검출력 (복사)');
    const after = await snapshot();
    for (const path of Object.keys(before)) if (path !== '.mi/ids.json') expect(after[path], path).toEqual(before[path]);
    for (const id of [524, 525, 526]) {
      const file = await read(issue(id));
      expect(file).toContain('[[T-0523]]');
      expect(file).toContain('T-0' + id);
      expect(file.split('---').at(-1)).toBe((await read(issue(id - 15))).split('---').at(-1));
    }
    await press('Control+z');
    await expect(tree.locator('.str')).toHaveCount(21);
    expect(await snapshot()).toEqual(before);
  });
});

test('S7 · 상하 이동 120ms, 상위·하위 경로, Step 왕복과 즉시 저장', async ({}, info) => {
  await desktop(info, async ({ p, inspector, pick, row, press, read }) => {
    const id = inspector.locator('.itop .mono');
    await pick(509);
    await expect(id).toHaveText('T-0509');
    for (const [key, expected] of [['ArrowDown', 'T-0510'], ['ArrowUp', 'T-0509']]) {
      await p.evaluate(expected => {
        const root = document.querySelector<HTMLElement>('.workspace-leaf-content[data-type=mi-inspector]')!;
        delete root.dataset.elapsed;
        window.addEventListener('keydown', () => {
          const start = performance.now();
          const observer = new MutationObserver(() => {
            if (root.querySelector('.itop .mono')?.textContent === expected) {
              root.dataset.elapsed = String(performance.now() - start);
              observer.disconnect();
            }
          });
          observer.observe(root, { childList: true, subtree: true });
        }, { capture: true, once: true });
      }, expected);
      await press(key);
      await expect(id).toHaveText(expected);
      const elapsed = Number(await p.locator('.workspace-leaf-content[data-type=mi-inspector]:visible').getAttribute('data-elapsed'));
      console.log(key, 'inspector ms', elapsed);
      expect(elapsed).toBeGreaterThanOrEqual(120);
    }
    const link = (name: string, value = '') => inspector.locator('[data-action="' + name + '"]' + (value ? '[data-value="' + value + '"]' : ''));
    // The type and epic values from the parents (O-78) are links too.
    await expect(inspector.locator('[data-action="issue"]:not(.mi-ancestor *)')).toHaveCount(3);
    await link('issue', 'T-0503').first().click();
    await expect(id).toHaveText('T-0503');
    await expect(inspector.locator('[data-inline-related-count]')).toHaveText('0/3');
    await link('issue', 'T-0509').click();
    await link('step').click();
    await expect(id).toHaveText('S-28JT97');
    await expect(inspector.locator('.stepper button')).toHaveCount(6);
    await expect(link('issue')).toHaveCount(4);
    await link('back').click();
    await expect(id).toHaveText('T-0509');
    const title = inspector.locator('[data-input=title]');
    await title.fill('합성 제목 변경');
    await expect.poll(() => read(issue(509))).toContain('합성 제목 변경');
    await expect.poll(() => read(journal)).toContain('합성 제목 변경');
    await expect(row(509)).toContainText('합성 제목 변경');
    const chip = (field: string, value: string) => inspector.locator('[data-field="' + field + '"][data-value="' + value + '"]');
    const previous = await read(issue(509));
    for (const [field, value] of [['priority', 'high'], ['level', 'project'], ['status', 'hold'], ['mark', 'urgent'], ['f_check', '확인']]) {
      if (field === 'level') await inspector.locator('[data-panel-open=level]').click();
      await chip(field, value).click();
      await expect(chip(field, value)).toHaveAttribute('aria-pressed', 'true');
      expect(await read(issue(509))).toMatch(new RegExp('^' + field + ': ["\x27]?' + value, 'm'));
      if (field === 'priority') {
        // Index notifications can update aria-pressed before the inspector
        // remounts. Opening a popover on that stale node loses the click.
        const applied = await chip('priority', 'high').elementHandle();
        await press('Control+z');
        await p.waitForFunction(el => !el.isConnected, applied);
        await expect(chip('priority', 'normal')).toHaveAttribute('aria-pressed', 'true');
        expect(await read(issue(509))).toEqual(previous);
        const undone = await chip('priority', 'normal').elementHandle();
        await press('Control+Shift+z');
        await p.waitForFunction(el => !el.isConnected, undone);
        await expect(chip('priority', 'high')).toHaveAttribute('aria-pressed', 'true');
      }
    }
    for (const [field, label] of [['planned', '내일'], ['due', '3일 후']]) {
      await inspector.locator('[data-panel-open="'+field+'"]').click();
      const target = inspector.locator('[data-field="' + field + '"]').filter({ hasText: label });
      const value = (await target.getAttribute('data-value'))!;
      await target.click();
      await expect(inspector.locator('[data-input="' + field + '"]')).toHaveValue(value);
      expect(await read(issue(509))).toContain(value);
    }
    const requester = inspector.locator('[data-input=requester]');
    const openRequester = async () => {
      if (!await requester.isVisible()) await inspector.locator('[data-panel-open=requester]').click();
    };
    await openRequester();
    await requester.fill('합성 요청');
    await requester.press('Enter');
    await expect(chip('requester', '합성 요청')).toHaveAttribute('aria-pressed', 'true');
    expect(await read(issue(509))).toContain('합성 요청');
    await openRequester();
    await chip('requester', '').click();
    await expect(requester).toHaveValue('');
    await openRequester();
    await chip('requester', '정TD').click();
    await expect(requester).toHaveValue('정TD');
    expect(await read(issue(509))).toContain('정TD');
  });
});

test('상세 · 위치 규칙 미리보기, 노트 확장과 재열기', async ({}, info) => {
  await desktop(info, async ({ p, pick, inspector, dialog, nav, read, snapshot }) => {
    await pick(510);
    await expect(inspector.locator('.itop .mono')).toHaveText('T-0510');
    const before = await snapshot();
    const open = inspector.locator('[data-action=create-note]');
    await open.click();
    const path = '노트/연구 개발/T-0510/합성 노트.md';
    await dialog.locator('[name=title]').fill('합성 노트');
    await expect(dialog.locator('[data-note-preview]')).toHaveText('MI/' + path);
    expect(await snapshot()).toEqual(before);
    await dialog.locator('[type=submit]').click();
    await expect(p.locator('[data-type=mi-note]:visible .le')).toBeVisible();
    expect(await read(path)).toMatch(/mi_issue: ["']?T-0510/);
    await nav.locator('[data-nav=structure]').click();
    await expect(inspector.locator('[data-action=note]').filter({ hasText: '합성 노트' })).toHaveCount(1);
    const saved = await snapshot();
    await open.click();
    await expect(p.locator('[data-type=mi-note]:visible .le')).toBeVisible();
    expect(await snapshot()).toEqual(saved);
  });
});

test('페이지 트리 · 최상위 정렬, 폴더 안으로, 순환 거부, 접힘 영속화', async ({}, info) => {
  await desktop(info, async ({ p, nav, snapshot, read }) => {
    const first = 'MI/노트/MI 공정업무';
    const second = 'MI/노트/연구 개발';
    const child = first + '/설비사 평가';
    const node = (path: string) => nav.locator('[data-node="' + path + '"]');
    const order = async () => JSON.parse(await read('.mi/tree.json'));
    const expanded = async () => JSON.parse(await read('.mi/state.json')).navigationOpen;
    const before = await snapshot();
    await drag(node(first), node(child));
    await expect(p.locator('.notice').filter({ hasText: '자기 하위' })).toBeVisible();
    expect(await snapshot()).toEqual(before);
    await drag(node(second), node(first), .1);
    await expect(nav.locator('[data-node]').first()).toHaveAttribute('data-node', second);
    await expect.poll(async () => { const o = await order(); return o[second] < o[first]; }).toBe(true);
    await drag(node(second), node(first), .9);
    await expect(nav.locator('[data-node]').first()).toHaveAttribute('data-node', first);
    await expect.poll(async () => { const o = await order(); return o[second] > o[first]; }).toBe(true);
    await node(child).click();
    await expect(node(child)).toHaveAttribute('aria-expanded', 'false');
    // adapter.process may still be writing when an out-of-process disk read
    // sees the new UI state. Require a complete JSON array within the same 5 s.
    await expect(async () => {
      const paths = await expanded();
      expect(Array.isArray(paths)).toBe(true);
      expect(paths).not.toContain(child);
    }).toPass({timeout:5000});
    await node(second).scrollIntoViewIfNeeded();
    await p.evaluate(() => new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await drag(node(first), node(second));
    const nested = second + '/MI 공정업무';
    await expect(node(nested)).toHaveAttribute('aria-expanded', 'true');
    await expect(node(nested + '/설비사 평가')).toHaveAttribute('aria-expanded', 'false');
    await expect(async () => {
      const paths = await expanded();
      expect(paths).toContain(nested);
      expect(paths).not.toContain(first);
    }).toPass({timeout:5000});
    expect(await order()).not.toHaveProperty(first);
    await nav.locator('[data-nav=tasks]').click();
    await nav.locator('[data-nav=structure]').click();
    await expect(node(nested + '/설비사 평가')).toHaveAttribute('aria-expanded', 'false');
    await node(nested + '/설비사 평가').click();
    const note = nested + '/설비사 평가/2026 샘플 평가.md';
    const content = (await read(note.slice(3))).split('---').at(-1);
    await drag(node(note), node(second));
    const moved = second + '/2026 샘플 평가.md';
    await expect(node(moved)).toBeVisible();
    expect((await read(moved.slice(3))).split('---').at(-1)).toEqual(content);
    await node(moved).click();
    await expect(p.locator('[data-type=mi-note]:visible .le')).toBeVisible();
  });
});

for (const theme of ['dark', 'light']) test('구조 시각 검증 · ' + theme, async ({}, info) => {
  await desktop(info, async ({ p, pick, inspector, tree }) => {
    await pick(509);
    await expect(inspector.locator('[data-inspector-memo] .le')).toBeVisible();
    await expect(inspector.locator('[data-action=step]')).toContainText('300010');
    await expect(p.locator('body')).toHaveClass(new RegExp('theme-' + theme));
    await mkdir(output, { recursive: true });
    await p.screenshot({ path: join(output, theme + '.png'), scale: 'css' });
    for (const [width, visible] of [[960, 7], [850, 6], [680, 4]] as const) {
      await tree.evaluate((el, width) => { el.style.width = width + 'px'; el.style.flex = 'none'; }, width);
      await expect(tree.locator('.sth > div:visible')).toHaveCount(visible);
      await expect(tree.locator('.str').first().locator(':scope > div:visible')).toHaveCount(visible);
    }
  }, theme);
});

test('S4 · 구조 상태 버튼과 토스트 복원, 상세와 일지 동기화', async ({}, info) => {
  await desktop(info, async ({ p, row, inspector, pick, read, snapshot }) => {
    await pick(509);
    const before = await snapshot();
    const toggle = row(509).locator('button.stc');
    const current = inspector.locator('[data-field=status][aria-pressed=true]');
    await toggle.click();
    await expect(current).toHaveAttribute('data-value', 'done');
    await expect(row(501).locator('.mi-structure-status > .tnum')).toHaveText('1/5');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => read(journal)).toContain('- [x] 설비사 간 검출력 비교 [[T-0509]]');
    await p.locator('.toast button').filter({ hasText: '되돌리기' }).click();
    await expect(current).toHaveAttribute('data-value', 'doing');
    expect(await snapshot()).toEqual(before);
    await toggle.click();
    await expect(current).toHaveAttribute('data-value', 'done');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await toggle.click();
    await expect(current).toHaveAttribute('data-value', 'todo');
    await expect.poll(() => read(journal)).toContain('- [ ] 설비사 간 검출력 비교 [[T-0509]]');
  });
});
