import { readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { note } from './auroraHarness';
import { openInspectorDock, expect, test } from './harness';
import {
  boardPath, boardUI, child, compareBoards, departmentParent, isolatedBoards, issueHashes,
  journal, linkedMarker, other, personalParent, read, readBoard, restartBoards, shared, statePath,
  type SavedBoard,
} from './wp24-boardHelpers';

const names = { a: '이번 주 집중', b: '다음 주 후보', c: '공동 검토' };
const linkedNote = 'N-0001';
const notice = /이름을 입력|같은 이름|중복|이미 사용/;
const conflict = /다른 변경|다른 곳에서|최신 배치/;
const issuePath = (id: string) => `MI/이슈/${id}.md`;

test('CR-027 · 개인 A/B·부서 C에서 한 원본을 독립 배치하고 노트·일지 왕복과 재시작을 복원한다', async ({}, info) => {
  await isolatedBoards(info, async (page, vault) => {
    const ui = boardUI(page);
    await ui.structure();
    await expect(ui.current('default')).toBeVisible();
    const a = await test.step('개인 A 생성 후 빈 이름과 같은 범위의 중복 이름을 거부한다', async () => {
      const id = await ui.create('personal', ` ${names.a} `);
      expect(await readBoard(vault, id)).toMatchObject({ name: names.a, scope: 'personal', issueIds: [], placements: {} });
      await ui.tree.locator('[data-board-new="personal"]').click();
      const form = ui.dialog.filter({ has: page.locator('input[name=boardName]') });
      const input = form.locator('input[name=boardName]');
      const submit = form.locator('button[type=submit]');
      const boardFiles = await readdir(join(vault, 'MI/.mi/boards'));
      for (const invalid of ['   ', ` ${names.a} `]) {
        await input.fill(invalid);
        if (await submit.isEnabled()) await submit.click();
        await expect(input).toHaveValue(invalid);
        await expect(form).toBeVisible();
        await expect(form.getByText(notice).or(page.locator('.notice:visible').filter({ hasText: notice })).last()).toBeVisible();
        expect(await readdir(join(vault, 'MI/.mi/boards'))).toEqual(boardFiles);
      }
      await form.getByRole('button', { name: '취소' }).click();
      return id;
    });
    const b = await ui.create('personal', names.b);
    expect(await readBoard(vault, b)).toMatchObject({ name: names.b, scope: 'personal', issueIds: [] });
    await ui.scope('department');
    const c = await ui.create('department', names.c);
    expect(await readBoard(vault, c)).toMatchObject({ name: names.c, scope: 'department', issueIds: [] });
    expect(new Set([a, b, c]).size).toBe(3);

    const original = await issueHashes(vault);
    const aMembers = [personalParent, shared, child, other];
    const cMembers = [departmentParent, shared, personalParent, child, other];
    const assertMembers = async (id: string, expected: string[]) => {
      const board = await readBoard(vault, id);
      expect([...(board.issueIds ?? [])].sort()).toEqual([...expected].sort());
    };
    const parentIn = async (id: string, issue: string, parent: string) => {
      await expect.poll(async () => (await readBoard(vault, id)).placements[issue]?.parent).toBe(parent);
    };
    await test.step('같은 원본을 선택해서만 연결하고 위치 바로가기로 보드를 오간다', async () => {
      await ui.importIssues(cMembers);
      await assertMembers(c, cMembers);
      for (const id of cMembers) expect((await readBoard(vault, c)).placements[id]?.parent).toBe('');
      await ui.drag(shared, departmentParent);
      await parentIn(c, shared, departmentParent);
      await ui.drag(child, personalParent);
      await parentIn(c, child, personalParent);
      await ui.scope('personal');
      await expect(ui.current(b)).toBeVisible();
      await expect(ui.rows).toHaveCount(0);
      await expect(ui.menu.locator('[data-board-id="default"]')).toBeVisible();
      await ui.open(a);
      await ui.importIssues([personalParent, shared]);
      await ui.importIssues([child, other], [personalParent, shared]);
      await assertMembers(a, aMembers);
      await ui.drag(shared, personalParent);
      await parentIn(a, shared, personalParent);
      await ui.drag(child, shared);
      await parentIn(a, child, shared);

      await ui.pick(shared);
      await openInspectorDock(page);
      await expect(ui.panel.locator('[data-board-locations] .ih')).toHaveText(/보드\s*2/);
      for (const [name, parent] of [[names.a, personalParent], [names.c, departmentParent]]) {
        const title = /^title: "([^"]+)"/m.exec(await read(vault, issuePath(parent)))![1];
        await expect(ui.panel.getByRole('button', { name: new RegExp(name) })).toContainText(title);
      }
      await ui.panel.getByRole('button', { name: new RegExp(names.c) }).click();
      await expect(ui.current(c)).toBeVisible();
      await expect(ui.row(shared)).toHaveClass(/\bsel\b/);
      await ui.panel.getByRole('button', { name: new RegExp(names.a) }).click();
      await expect(ui.current(a)).toBeVisible();
      await expect(ui.row(shared)).toHaveClass(/\bsel\b/);
    });

    const cOriginal = await read(vault, boardPath(c));
    await test.step('드롭 세 위치와 되돌리기·다시 실행이 A의 배치만 바꾼다', async () => {
      const order = async (expected: string[]) => expect.poll(ui.names).toEqual(expected);
      await ui.drag(shared, other, .1);
      await parentIn(a, shared, '');
      await order([personalParent, shared, child, other]);
      await ui.drag(shared, other, .9);
      await order([personalParent, other, shared, child]);
      await ui.drag(shared, personalParent);
      await parentIn(a, shared, personalParent);
      await order([personalParent, shared, child, other]);
      await ui.page.keyboard.press('Control+z');
      await order([personalParent, other, shared, child]);
      await ui.page.keyboard.press('Control+Shift+z');
      await order([personalParent, shared, child, other]);
      await ui.grip(shared).press('Enter');
      const move = page.getByRole('dialog', { name: '이슈 이동' });
      await move.locator('select[name=target]').selectOption(personalParent);
      await move.getByRole('radio', { name: '아래' }).check();
      await move.getByRole('button', { name: '이동', exact: true }).press('Enter');
      await expect(move).toBeHidden();
      await parentIn(a, shared, '');
      await order([personalParent, shared, child, other]);
      await ui.tree.locator('.st').focus();
      await ui.page.keyboard.press('Control+z');
      await parentIn(a, shared, personalParent);
      const afterRedo = await read(vault, boardPath(a));
      await ui.drag(shared, child);
      await expect(page.locator('.notice:visible').filter({ hasText: /자기 하위|하위로 옮길 수/ }).last()).toBeVisible();
      expect(await read(vault, boardPath(a))).toBe(afterRedo);
      expect(await read(vault, boardPath(c))).toBe(cOriginal);
      expect(await issueHashes(vault)).toEqual(original);
    });

    const newTitle = '합성 반복 측정 비교';
    const aBeforeExclude = await read(vault, boardPath(a));
    const storedScroll = (screen: ReturnType<typeof boardUI>) => screen.tree.locator('.st').evaluate(table => table.scrollLeft);
    let aScroll = 0;
    let cScroll = 0;
    await test.step('A에서 편집한 원본을 C에서도 보고, 보드별 접힘·필터를 저장한다', async () => {
      await ui.row(shared).locator('.mi-structure-title').click();
      const title = ui.row(shared).locator('[data-title-input]');
      await title.fill('취소할 합성 제목');
      await title.press('Escape');
      expect(await issueHashes(vault)).toEqual(original);
      await ui.row(shared).locator('.mi-structure-title').click();
      await title.fill(newTitle);
      await title.press('Enter');
      await expect.poll(() => read(vault, issuePath(shared))).toContain(newTitle);
      await expect.poll(() => read(vault, journal)).toContain(newTitle);
      await ui.row(shared).locator('[data-action=priority]').click();
      await expect.poll(() => read(vault, issuePath(shared))).toMatch(/^priority: ["']?high["']?\r?$/m);
      await ui.row(other).locator('[data-action=status]').click();
      await expect.poll(() => read(vault, issuePath(other))).toMatch(/^status: ["']?done["']?\r?$/m);
      await ui.row(personalParent).locator('[data-action=fold]').click();
      await expect(ui.row(shared)).toBeHidden();
      await expect(ui.row(personalParent)).toBeVisible();
      await expect.poll(async () => {
        const state=await read(vault,statePath);
        return state ? JSON.parse(state).structureBoards?.byBoard[a]?.folded.tree : [];
      }).toContain(personalParent);
      aScroll = await storedScroll(ui);
      await ui.scope('department');
      await expect(ui.current(c)).toBeVisible();
      await expect(ui.row(shared)).toContainText(newTitle);
      await expect(ui.row(shared).locator('[data-action=priority]')).toContainText('높음');
      await expect(ui.row(child)).toBeVisible();
      await expect(ui.row(other).locator('.mi-structure-status')).toContainText('완료');
      await ui.row(personalParent).locator('[data-action=fold]').click();
      await expect(ui.row(child)).toBeHidden();
      const filter = ui.tree.getByRole('button', { name: /미완료/ });
      await filter.click();
      await expect(filter).toHaveAttribute('aria-pressed', 'true');
      await expect(ui.row(other)).toBeHidden();
      await ui.tool('columns').click();
      const columns = page.getByRole('dialog', { name: '열 · 정렬' });
      await columns.getByRole('checkbox', { name: '수준', exact: true }).uncheck();
      await columns.getByRole('spinbutton', { name: '계층 / 이슈 너비' }).fill('750');
      await columns.locator('button[type=submit]').click();
      await expect(columns).toBeHidden();
      await ui.pick(shared);
      await expect(ui.row(shared)).toHaveClass(/\bsel\b/);
      await ui.tree.locator('.st').hover({ position: { x: 300, y: 25 } });
      await page.mouse.wheel(150, 0);
      await expect.poll(() => storedScroll(ui)).toBeGreaterThan(0);
      cScroll = await storedScroll(ui);
      await expect.poll(async () => JSON.parse(await read(vault, statePath))).toMatchObject({
        structureBoards: { lastBoardId: c, lastByScope: { personal: a, department: c },
          byBoard: { [a]: { folded: { tree: [personalParent] } },
            [c]: { folded: { tree: [personalParent] }, incomplete: true, cursor: shared,
              columns: [0, 2, 3, 4, 5, 6, 7], widths: [750, 50, 96, 130, 116, 54, 72, 64, 64], left: cScroll } } },
      });
    });

    const savedNote = await read(vault, note);
    const journalLinks = (await read(vault, journal)).split(`[[${shared}]]`).length - 1;
    expect(journalLinks).toBe(1);
    const checkC = async (screen: ReturnType<typeof boardUI>) => {
      await expect(screen.current(c)).toBeVisible();
      await expect(screen.row(shared)).toHaveClass(/\bsel\b/);
      await expect(screen.row(shared)).toContainText(newTitle);
      await expect(screen.row(personalParent)).toBeVisible();
      await expect(screen.row(child)).toBeHidden();
      await expect(screen.row(other)).toBeHidden();
      await expect(screen.tree.locator('.sth').getByText('수준', { exact: true })).toBeHidden();
      await expect(screen.tree.getByRole('button', { name: /미완료/ })).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => storedScroll(screen)).toBe(cScroll);
      await expect(screen.panel).toContainText(shared);
    };
    const openLinked = async (screen: ReturnType<typeof boardUI>) => {
      await screen.panel.locator(`[data-action="note"][data-value="${linkedNote}"]`).click();
      await expect(screen.page.locator('.mod-root [data-type=mi-note]:visible .le').filter({ hasText: linkedMarker })).toBeVisible();
    };

    await test.step('C → 연결 노트 → 오늘 일지 → 구조', async () => {
      await openLinked(ui);
      await ui.menu.locator('[data-date="2026-12-15"]').click();
      await expect(page.locator('.mod-root .le:visible').filter({ hasText: newTitle }).first()).toBeVisible();
      await ui.structure();
      await checkC(ui);
      await expect.poll(async () => JSON.parse(await read(vault, statePath))).toMatchObject({
        lastView: { kind: 'structure' }, structureBoards: { lastBoardId: c },
      });
    });

    await test.step('같은 격리 Vault를 재시작하고 제외는 해당 보드만 바꾼다', async () => {
      await restartBoards(page, vault, info, async restarted => {
        await openInspectorDock(restarted);
        const screen = boardUI(restarted);
        await checkC(screen);
        await openLinked(screen);
        expect(await read(vault, note)).toBe(savedNote);
        expect((await read(vault, journal)).split(`[[${shared}]]`).length - 1).toBe(journalLinks);
        await screen.structure();
        await checkC(screen);
        await screen.scope('personal');
        await expect(screen.current(a)).toBeVisible();
        await expect(screen.row(shared)).toBeHidden();
        await expect(screen.tree.getByRole('button', { name: /미완료/ })).toHaveAttribute('aria-pressed', 'false');
        await expect.poll(() => storedScroll(screen)).toBe(aScroll);
        await expect(screen.tree.locator('.sth').getByText('수준', { exact: true })).toBeVisible();
        expect(await read(vault, boardPath(a))).toBe(aBeforeExclude);
        await screen.open(b);
        await expect(screen.rows).toHaveCount(0);
        await screen.open(a);
        await screen.row(personalParent).locator('[data-action=fold]').click();
        await screen.pick(shared);
        const beforeExclude = await issueHashes(vault);
        await restarted.locator('[data-board-exclude]:visible').first().click();
        const confirm = screen.dialog.getByRole('button', { name: /제외/ });
        await expect.poll(async () => await confirm.isVisible() || !await screen.row(shared).isVisible()).toBe(true);
        if (await confirm.isVisible()) await confirm.click();
        await expect(screen.row(shared)).toBeHidden();
        await expect.poll(async () => (await readBoard(vault, a)).issueIds).not.toContain(shared);
        await parentIn(a, child, personalParent);
        await expect(screen.row(child)).toBeVisible();
        expect(await issueHashes(vault)).toEqual(beforeExclude);
        expect(await read(vault, boardPath(c))).toBe(cOriginal);
        await screen.importIssues([shared], [child]);
        await parentIn(a, shared, '');
        expect(await issueHashes(vault)).toEqual(beforeExclude);
        await screen.scope('department');
        await checkC(screen);
      });
    });
  });
});

test('CR-027 · 보드 저장 직전의 외부 배치를 보존하고 불러오기 초안을 유지한다', async ({}, info) => {
  await isolatedBoards(info, async (page, vault) => {
    const ui = boardUI(page);
    await ui.structure();
    const a = await ui.create('personal', names.a);
    await ui.importIssues([personalParent, shared]);
    const source = await issueHashes(vault);
    const original = await readBoard(vault, a);
    const path = boardPath(a);
    const external = JSON.stringify({
      ...original,
      placements: { ...original.placements, [shared]: { parent: personalParent, order: 0 } },
    });
    await ui.tree.locator('[data-board-import]').click();
    const form = ui.dialog.filter({ has: page.locator('[data-board-issue]') });
    const choice = form.locator(`[data-board-issue="${child}"]`);
    await choice.check();

    // The selected file changes after the store's preflight but before its final compare-and-swap.
    const race = await page.evaluateHandle(({ path, external }) => {
      const adapter = window.app!.vault.adapter;
      const read = adapter.read;
      let delivered = false;
      adapter.read = async function (target) {
        const text = await read.call(adapter, target);
        if (target === path && !delivered) {
          delivered = true;
          await adapter.write(path, external);
        }
        return text;
      };
      return { get delivered() { return delivered; }, restore() { adapter.read = read; } };
    }, { path, external });
    try {
      await form.locator('button[type=submit]').click();
      await expect.poll(() => race.evaluate(value => value.delivered)).toBe(true);
      await expect(form.getByText(conflict).or(page.locator('.notice:visible').filter({ hasText: conflict })).last()).toBeVisible();
      await expect(form).toBeVisible();
      await expect(choice).toBeChecked();
      expect(await read(vault, path)).toBe(external);
      expect(await issueHashes(vault)).toEqual(source);
    } finally {
      await race.evaluate(value => value.restore());
      await race.dispose();
    }
    await form.getByRole('button', { name: '취소' }).click();
    await ui.tool('review').click();
    await expect(ui.tool('reapply')).toBeVisible();
    expect(await read(vault, path)).toBe(external);
    await ui.tool('reapply').click();
    await expect(ui.row(child)).toBeVisible();
    const reapplied = await readBoard(vault, a);
    expect(reapplied.issueIds).toContain(child);
    expect(reapplied.placements[shared]).toEqual({ parent: personalParent, order: 0 });
    expect(await issueHashes(vault)).toEqual(source);
  });
});

test('CR-027 · 기존 default 보드와 단일 보기 상태를 읽고 전체 이슈를 계속 표시한다', async ({}, info) => {
  const previous = JSON.stringify({
    name: '기존 전체 보드',
    placements: { [shared]: { parent: departmentParent, order: -1 } },
  }, null, 2) + '\n';
  await isolatedBoards(info, async (page, vault) => {
    const ui = boardUI(page);
    await ui.structure();
    await expect(ui.current('default')).toBeVisible();
    await expect(ui.tree.locator('[data-mode=tree]')).toHaveAttribute('aria-pressed', 'true');
    await expect(ui.tree.locator('[data-mode]')).toHaveCount(2);
    const copy = ui.menu.locator('[data-board-id]').filter({ hasText: '이전 자유 배치' });
    await expect(copy).toHaveCount(1);
    await copy.click();
    await expect(ui.row(departmentParent)).toBeVisible();
    const count = Object.keys(await issueHashes(vault)).length;
    await expect(ui.rows).toHaveCount(count);
    expect((await ui.names()).indexOf(shared)).toBe((await ui.names()).indexOf(departmentParent) + 1);
    await ui.tool('all').click();
    await expect(ui.current('default')).toBeVisible();
    await ui.pick(shared);
    await openInspectorDock(page);
    await expect(ui.panel).toContainText(shared);
    await expect(page.locator('[data-board-exclude]:visible')).toHaveCount(0);
    for (const mode of ['class', 'tree']) {
      await ui.tree.locator(`[data-mode="${mode}"]`).click();
      await expect(ui.tree.locator(`[data-mode="${mode}"]`)).toHaveAttribute('aria-pressed', 'true');
      await expect(ui.row(shared)).toBeVisible();
    }
    expect(await read(vault, boardPath('default'))).toBe(previous);
    await ui.tool('add').click();
    await expect(ui.rows).toHaveCount(count + 1);
    await expect.poll(async () => Object.keys(await issueHashes(vault))).toHaveLength(count + 1);
  }, { seed: async vault => {
    await writeFile(join(vault, boardPath('default')), previous);
    await writeFile(join(vault, statePath), JSON.stringify({ structureView: {
      mode: 'free', folded: { tree: [], class: [], free: [departmentParent] },
    } }));
  } });
});

for (const theme of ['dark', 'light'] as const) {
  test(`CR-027 Visual QA · 1440×900 ${theme}에서 공동 검토와 보드별 위치를 대조한다`, async ({}, info) => {
    const personal = 'wp24-visual-a';
    const empty = 'wp24-visual-b';
    const department = 'wp24-visual-c';
    await isolatedBoards(info, async (page, vault) => {
      const ui = boardUI(page);
      await ui.structure();
      await ui.scope('department');
      await ui.open(department);
      await expect(ui.rows).toHaveCount(5);
      await ui.pick(shared);
      await openInspectorDock(page);
      await expect(ui.panel.locator('[data-board-locations] .ih')).toHaveText(/보드\s*2/);
      await expect(ui.panel.getByRole('button', { name: new RegExp(names.a) })).toBeVisible();
      await expect(ui.panel.getByRole('button', { name: new RegExp(names.c) })).toBeVisible();
      await compareBoards(page, theme);
      expect((await readBoard(vault, empty)).issueIds).toEqual([]);
    }, { theme, seed: async vault => {
      const boards: Record<string, SavedBoard> = {
        [personal]: { name: names.a, scope: 'personal', issueIds: [personalParent, shared], placements: {
          [personalParent]: { parent: '', order: 0 }, [shared]: { parent: personalParent, order: 0 },
        } },
        [empty]: { name: names.b, scope: 'personal', issueIds: [], placements: {} },
        [department]: { name: names.c, scope: 'department', issueIds: [departmentParent, shared, other, personalParent, child], placements: {
          [departmentParent]: { parent: '', order: 0 }, [shared]: { parent: departmentParent, order: 0 },
          [other]: { parent: departmentParent, order: 1 }, [personalParent]: { parent: '', order: 1 },
          [child]: { parent: personalParent, order: 0 },
        } },
      };
      await Promise.all(Object.entries(boards).map(([id, board]) => writeFile(join(vault, boardPath(id)), JSON.stringify(board))));
    } });
  });
}

test('CR-027 · 다른 창의 보기 변경은 보드 쓰기 전에 멈추고 사용자가 재적용한다', async ({}, info) => {
  await isolatedBoards(info, async (page, vault) => {
    const ui = boardUI(page);
    await ui.structure();
    const a = await ui.create('personal', names.a);
    const original = await read(vault, boardPath(a));
    const source = await issueHashes(vault);
    await ui.tree.locator('[data-board-import]').click();
    const form = ui.dialog.filter({ has: page.locator('[data-board-issue]') });
    const choice = form.locator(`[data-board-issue="${child}"]`);
    await choice.check();
    await page.evaluate(async ({statePath,a}) => {
      await window.app!.vault.adapter.process(statePath, text => {
        const state = JSON.parse(text);
        state.structureBoards.byBoard[a].widths[0] = 319;
        return JSON.stringify(state);
      });
    }, {statePath,a});
    await form.locator('button[type=submit]').click();
    await expect(form.getByText(conflict).or(page.locator('.notice:visible').filter({hasText:conflict})).last()).toBeVisible();
    await expect(choice).toBeChecked();
    expect(await read(vault,boardPath(a))).toBe(original);
    await form.getByRole('button',{name:'취소'}).click();
    await ui.tool('review').click();
    await ui.tool('reapply').click();
    await expect(ui.row(child)).toBeVisible();
    expect((await readBoard(vault,a)).issueIds).toContain(child);
    expect(await issueHashes(vault)).toEqual(source);
    await expect(async () => {
      expect(JSON.parse(await read(vault,statePath)).structureBoards.byBoard[a].widths[0]).toBe(319);
    }).toPass({timeout:5000});
  });
});
