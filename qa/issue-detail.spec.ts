import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Locator, Page } from '../plugin/node_modules/@playwright/test/index.js';
import { desktop, nav, tick } from './auroraHarness';
import { expect, test } from './harness';
import { boardUI, isolatedBoards } from './wp24-boardHelpers';

const issueId = 'T-0509';
const peek = (page: Page) => page.locator('.mi-peek:visible');
const detail = (page: Page) => peek(page).locator('#insp.mi-issue-mode');
const sourcePath = (id: string) => 'MI/이슈/' + id + '.md';
const source = (vault: string, id = issueId) => readFile(join(vault, sourcePath(id)), 'utf8');
const field = (vault: string, name: string, id = issueId) => async () => {
  const value = new RegExp('^' + name + ':[ \\t]*(.*)$', 'm').exec(await source(vault, id))?.[1];
  return value?.trim().replace(/^(["'])(.*)\1$/, '$2');
};

async function openIssue(page: Page, id = issueId) {
  const issues = page.locator('.mi-issues:visible');
  if (!await issues.isVisible()) await nav(page).locator('[data-nav=issues]').click();
  const opener = issues.locator(`[data-issue-detail="${id}"]`);
  if (id !== issueId) await issues.getByRole('searchbox', { name: '이슈 텍스트' }).fill(id);
  await opener.click();
  await expect(detail(page).locator('.itop .mono')).toHaveText(id);
}

async function closePeek(page: Page) {
  await peek(page).locator('.mi-peek-close').click();
  await expect(peek(page)).toHaveCount(0);
}

async function bounds(locator: Locator) {
  await expect(locator).toBeVisible();
  return locator.evaluate(async el => {
    const animations: Animation[] = [];
    for (let node: Element | null = el; node; node = node.parentElement) {
      animations.push(...node.getAnimations().filter(animation => animation.playState === 'running'));
      if (node.matches('.mi-peek')) break;
    }
    await Promise.all(animations.map(animation => animation.finished));
    return el.getBoundingClientRect().toJSON() as DOMRect;
  });
}

test('두 단과 한 단은 상세 폭을 따른다', async ({}, info) => {
  await desktop(info, async page => {
    await page.evaluate(() => window.app!.workspace.rightSplit.collapse());
    const panel = detail(page);
    const main = panel.locator('.mi-issue-main');
    const rail = panel.locator('.mi-issue-rail');
    const columns = async (width: number) => {
      await tick(page);
      expect(Math.abs((await bounds(peek(page))).width - width)).toBeLessThan(1);
      expect((await bounds(main)).right).toBeLessThanOrEqual((await bounds(rail)).left + 1);
    };
    await openIssue(page);
    await columns(880);
    await closePeek(page);
    await page.evaluate(async () => {
      const ws = window.app!.workspace;
      await ws.createLeafBySplit(ws.activeLeaf!, 'vertical').setViewState({ type: 'mi-kanban', active: true });
    });
    await expect(page.locator('.mi-kanban:visible')).toBeVisible();
    await openIssue(page);
    const memo = panel.locator('[data-section=memo]');
    const props = panel.locator('.mi-issue-props');
    expect((await bounds(props)).bottom).toBeLessThanOrEqual((await bounds(memo)).top + 1);
    expect((await bounds(main)).bottom).toBeLessThanOrEqual((await bounds(panel.locator('.mi-issue-links'))).top + 1);
    await closePeek(page);
    await page.evaluate(() => window.app!.workspace.getLeavesOfType('mi-kanban')[0].detach());
    await page.setViewportSize({ width: 3840, height: 2160 });
    await openIssue(page);
    await columns(1408);
  });
});

test('Tab 순서가 보이는 순서와 같다', async ({}, info) => {
  await desktop(info, async page => {
    await openIssue(page, 'T-0503');
    const panel = peek(page);
    for (const [width, expected] of [
      [1440, ['head', 'main', 'props', 'links', 'close']],
      [680, ['head', 'props', 'main', 'links', 'close']],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      await tick(page);
      await panel.focus();
      const groups: string[] = [];
      const controls = await panel.locator('button, input, textarea, select, a[href], [tabindex], [contenteditable]').count();
      for (let i = 0; i < controls; i++) {
        await page.keyboard.press('Tab');
        const group = await panel.evaluate(el => {
          const focused = el.ownerDocument.activeElement;
          if (!el.contains(focused)) return '';
          return [
            ['head', '.mi-detail-head'], ['main', '.mi-issue-main'],
            ['props', '.mi-issue-props'], ['links', '.mi-issue-links'], ['close', '.mi-peek-close'],
          ].find(([, selector]) => focused?.closest(selector))?.[0] ?? '';
        });
        expect(group, 'Tab focus stays in a visible detail group').not.toBe('');
        if (groups[groups.length - 1] !== group) groups.push(group);
        if (group === 'close') break;
      }
      expect(groups).toEqual(expected);
    }
  });
});

test('제목을 저장하지 못해도 입력한 초안과 원본이 남는다', async ({}, info) => {
  await desktop(info, async (page, vault) => {
    await openIssue(page);
    const before = await source(vault);
    await page.evaluate(path => {
      const vault = window.app!.vault;
      const process = vault.process;
      vault.process = async function (file, ...args) {
        if (file.path !== path) return process.call(this, file, ...args);
        vault.process = process;
        throw new Error('합성 제목 저장 실패');
      };
    }, sourcePath(issueId));
    const title = detail(page).locator('[data-input=title]');
    await title.fill('합성 제목 초안');
    await title.press('Enter');
    await expect(page.locator('.notice:visible').filter({ hasText: '합성 제목 저장 실패' })).toBeVisible();
    await expect(title).toHaveValue('합성 제목 초안');
    expect(await source(vault)).toBe(before);
  });
});

const savedValue = (page: Page, key: string) => () => page.evaluate(({ path, key }) =>
  window.app!.metadataCache.getCache(path)?.frontmatter?.[key], { path: sourcePath(issueId), key });

test('사용자 정의 필드의 형식과 값을 저장한다', async ({}, info) => {
  const fields = [
    { key: 'f_text', name: '합성 설명', type: 'text' },
    { key: 'f_number', name: '합성 수량', type: 'number' },
    { key: 'f_date', name: '합성 날짜', type: 'date' },
    { key: 'f_bool', name: '합성 승인', type: 'boolean' },
    { key: 'f_check', name: '합성 확인', type: 'checkbox' },
    { key: 'f_pick', name: '합성 선택', type: 'select', options: ['가', '나'] },
    { key: 'f_many', name: '합성 복수', type: 'select', options: ['가', '나'], list: true },
    { key: 'f_list', name: '합성 목록', type: 'text', list: true },
  ];
  await isolatedBoards(info, async page => {
    await openIssue(page);
    const panel = detail(page);
    for (const [key, text, expected] of [
      ['f_text', '합성 값', '합성 값'], ['f_number', '12.5', 12.5],
      ['f_date', '2026-12-23', '2026-12-23'], ['f_list', '가, 나', ['가', '나']],
    ] as const) {
      const input = panel.locator(`[data-input="${key}"]`);
      if (key !== 'f_date') await expect(input).toHaveAttribute('placeholder', '없음');
      await input.focus();
      await input.fill(text);
      await input.press('Enter');
      await expect.poll(savedValue(page, key)).toEqual(expected);
    }
    const date = panel.locator('[data-input=f_date]');
    const conflict = page.getByRole('dialog', { name: '이슈 값 비교' });
    await date.focus();
    for (const value of ['2026-12-24', '2026-12-25']) {
      await date.fill(value);
      await expect.poll(savedValue(page, 'f_date')).toBe(value);
      await expect(date).toBeFocused();
      await expect(conflict).toHaveCount(0);
    }
    await date.blur();
    await tick(page);
    await expect(conflict).toHaveCount(0);
    for (const [key, value, expected] of [
      ['f_bool', 'true', true], ['f_check', 'false', false], ['f_pick', '나', '나'],
      ['f_many', '가', ['가']], ['f_many', '나', ['가', '나']],
    ] as const) {
      await panel.locator(`[data-field="${key}"][data-value="${value}"]`).click();
      await expect.poll(savedValue(page, key)).toEqual(expected);
    }
  }, { seed: vault => writeFile(join(vault, 'MI/.mi/structure.json'), JSON.stringify({ fields })) });
});

test('라벨을 추가하고 지우면 원본과 칩이 함께 바뀐다', async ({}, info) => {
  await desktop(info, async page => {
    await openIssue(page);
    const panel = detail(page);
    await panel.locator('[data-action=open-label]').click();
    const input = panel.locator('[data-label-input]');
    await input.fill('합성 검토');
    await input.press('Enter');
    const labels = savedValue(page, 'labels');
    await expect.poll(labels).toEqual(['합성 검토']);
    const chip = panel.getByRole('button', { name: '합성 검토 라벨 제거' });
    await chip.click();
    await expect(chip).toHaveCount(0);
    await expect.poll(labels).toEqual([]);
  });
});

test('보드 위치에 지금 보는 보드를 표시한다', async ({}, info) => {
  await isolatedBoards(info, async page => {
    const ui = boardUI(page);
    await ui.structure();
    await expect(ui.current('default')).toBeVisible();
    const id = await ui.create('personal', '합성 검토판');
    await ui.importIssues([issueId]);
    await openIssue(page);
    const board = detail(page).locator(`[data-board-locations] [data-value="${id}"]`);
    await expect(board).toHaveAttribute('aria-current', 'true');
    await expect(board).toContainText('합성 검토판');
    await expect(board).toContainText('개인 · 최상위 · 지금 보는 보드');
  });
});

test('찾을 수 없는 Step은 연결 번호와 안내를 보여 준다', async ({}, info) => {
  await isolatedBoards(info, async page => {
    await openIssue(page);
    const links = detail(page).locator('.mi-issue-links');
    await expect(links).toContainText('S-ZZZ999 · 연결을 확인하세요.');
    await expect(links.locator('[data-action=step]')).toHaveCount(0);
  }, { seed: async vault => {
    const text = await source(vault);
    await writeFile(join(vault, sourcePath(issueId)), text.replace(/^title:/m, 'step: "S-ZZZ999"\ntitle:'));
  } });
});

test('N은 입력과 조합 중에는 무시하고 평소에는 하위 추가 행을 연다', async ({}, info) => {
  await desktop(info, async page => {
    await openIssue(page);
    const panel = detail(page);
    const child = panel.locator('[data-inline-add] [data-inline-input=title]');
    const more = panel.locator('[data-panel-open=more]');
    await more.focus();
    await more.dispatchEvent('keydown', { key: 'ㅜ', code: 'KeyN', isComposing: true });
    await expect(child).toBeHidden();
    await more.dispatchEvent('keydown', { key: 'n', code: 'KeyN', keyCode: 229 });
    await expect(child).toBeHidden();
    const title = panel.locator('[data-input=title]');
    await title.fill('합성 제목');
    await title.press('n');
    await expect(title).toHaveValue('합성 제목n');
    await expect(child).toBeHidden();
    const memo = panel.locator('[data-inspector-memo] .le').first();
    await memo.click();
    await page.keyboard.press('End');
    await page.keyboard.press('n');
    await expect(memo).toBeFocused();
    await expect(memo).toContainText('n');
    await expect(child).toBeHidden();
    await more.press('n');
    await expect(child).toBeFocused();
  });
});

test('표시는 다시 누르면 없어진다', async ({}, info) => {
  await desktop(info, async (page, vault) => {
    await openIssue(page);
    const panel = detail(page);
    const star = panel.locator('button[data-field=mark][data-value=star]');
    const mark = field(vault, 'mark');
    expect(await mark()).toBe('');
    await star.click();
    await expect.poll(mark).toBe('star');
    await star.click();
    await expect.poll(mark).toBe('');
    const urgent = panel.locator('button[data-field=mark][data-value=urgent]');
    await urgent.evaluate(button => {
      (button as HTMLButtonElement).click();
      (button as HTMLButtonElement).click();
    });
    await expect.poll(mark).toBe('');
    // Undo proves the rapid pair cleared urgent, even if polling missed the intermediate value.
    await panel.locator('[data-panel-open=more]').click();
    await panel.locator('[data-panel-pop=more] [data-action=undo]').click();
    await expect.poll(mark).toBe('urgent');
  });
});

test('더 보기에서 원문, 되돌리기, 휴지통', async ({}, info) => {
  await desktop(info, async (page, vault) => {
    await openIssue(page);
    const panel = detail(page);
    const menu = panel.locator('[data-panel-pop=more]');
    const action = async (name: string) => {
      const more = panel.getByRole('button', { name: '더 보기' });
      await more.press('Enter');
      await expect(menu).toBeVisible();
      await menu.locator(`[data-action=${name}]`).press('Enter');
      await expect(menu).toBeHidden();
    };
    const status = field(vault, 'status');
    const before = await status();
    await panel.locator('[data-field=status][data-value=hold]').click();
    await expect.poll(status).toBe('hold');
    await action('undo');
    await expect.poll(status).toBe(before);
    const restored = await source(vault);
    await action('trash');
    const confirm = page.locator('dialog[open], .modal:visible').filter({ hasText: /휴지통/ });
    await expect(confirm).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(confirm).toBeHidden();
    expect(await source(vault)).toBe(restored);
    await action('source');
    await expect.poll(() => page.evaluate(() => {
      const state = window.app!.workspace.activeLeaf?.getViewState();
      return [state?.type, state?.state?.file, state?.state?.mode];
    })).toEqual(['markdown', sourcePath(issueId), 'source']);
  });
});

test('하위 이슈 값을 고쳐도 순서가 그대로다', async ({}, info) => {
  await desktop(info, async (page, vault) => {
    await openIssue(page, 'T-0503');
    const rows = detail(page).locator('.mi-child-row');
    const order = () => rows.locator('[data-action=issue]').evaluateAll(nodes => nodes.map(n => n.getAttribute('data-value')!));
    await expect(rows).toHaveCount(3);
    const initial = await order();
    for (const [index, name, value] of [[0, 'due', '2026-12-22'], [1, 'status', 'doing']] as const) {
      const row = rows.nth(index);
      await row.hover();
      await row.locator(`[data-inline-field=${name}]`).click();
      const editor = row.locator(`[data-inline-input=${name}]`);
      if (name === 'status') await editor.selectOption(value);
      else await editor.fill(value);
      await editor.press('Enter');
      await expect(editor).toHaveCount(0);
      await expect.poll(field(vault, name, initial[index])).toBe(value);
      await tick(page);
      expect(await order()).toEqual(initial);
    }
    await closePeek(page);
    await openIssue(page, 'T-0503');
    await expect.poll(order).toEqual(initial);
    await closePeek(page);
    await nav(page).locator('[data-nav=structure]').click();
    const parent = page.locator('.mi-structure:visible .str[data-issue="T-0503"]');
    await expect(parent).toBeVisible();
    await expect.poll(() => parent.evaluate(root => {
      const depth = (el: Element) => Number((el as HTMLElement).style.getPropertyValue('--mi-lvl'));
      const ids = [];
      for (let row = root.nextElementSibling; row && depth(row) > depth(root); row = row.nextElementSibling) {
        if (depth(row) === depth(root) + 1) ids.push(row.getAttribute('data-issue'));
      }
      return ids;
    })).toEqual(initial);
  });
});

test('사용자 정의 필드 이름과 값이 정렬되고 하위 담당자 다섯 글자가 보인다', async ({}, info) => {
  const fields = ['구분', '사용자 정의 필드 1', '합성 검토 사용자 정의 필드 1',
    '합성 검토 사용자 정의 필드 이름이 두 줄을 넘어가는 경우의 전체 이름'].map(
    (name, i) => ({ key: 'f_text_' + i, name, type: 'text' }));
  await isolatedBoards(info, async page => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => window.app!.workspace.rightSplit.collapse());
    await openIssue(page, 'T-0503');
    const panel = detail(page);
    const rows = panel.locator('.mi-custom-fields > .mi-prop');
    await expect(rows).toHaveCount(fields.length);
    await tick(page);
    const metrics = await rows.evaluateAll(nodes => nodes.map(row => {
      const label = row.querySelector('span')!;
      return { height: row.getBoundingClientRect().height, x: row.querySelector('input')!.getBoundingClientRect().x,
        lines: label.clientHeight / parseFloat(getComputedStyle(label).lineHeight),
        overflowX: label.scrollWidth > label.clientWidth,
        clipped: label.scrollHeight > label.clientHeight + 1, title: label.title };
    }));
    for (const [i, item] of metrics.entries()) {
      expect(item.lines).toBeCloseTo(i < 2 ? 1 : 2, 1);
      expect(item.overflowX).toBe(false);
      if (i < 2) expect(Math.abs(item.height - 32)).toBeLessThanOrEqual(1);
      expect(Math.abs(item.x - metrics[0].x)).toBeLessThanOrEqual(1);
      expect(item.clipped).toBe(i === 3);
      expect(item.title).toBe(fields[i].name);
    }
    const owner = panel.locator('.mi-child-row [data-inline-field=assignee]').first();
    await expect(owner).toHaveText('가나다라마');
    expect(await owner.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  }, { seed: async vault => {
    await writeFile(join(vault, 'MI/.mi/structure.json'), JSON.stringify({ fields }));
    await writeFile(join(vault, sourcePath(issueId)), (await source(vault)).replace(/^priority:/m, 'assignee: "가나다라마"\npriority:'));
  } });
});

test('하위 이슈 줄에서 바로 고친다', async ({}, info) => {
  await desktop(info, async (page, vault) => {
    await openIssue(page, 'T-0503');
    await page.setViewportSize({ width: 680, height: 900 });
    const row = detail(page).locator('.mi-inspector-inline-row.mi-child-row')
      .filter({ has: page.locator(`[data-inline-id="${issueId}"]`) });
    for (const [name, value] of [
      ['status', 'done'], ['assignee', '합성 담당자'], ['due', '2026-12-22'],
      ['priority', 'high'], ['title', '합성 하위 제목 변경'],
    ]) {
      const cell = row.locator(`button[data-inline-field=${name}]`);
      await row.hover();
      if (name === 'title') await cell.press('F2');
      else await cell.click();
      const editor = row.locator(`[data-inline-editor] [data-inline-input=${name}]`);
      await expect(editor).toBeFocused();
      const input = await bounds(editor);
      const line = await bounds(row);
      expect(input.left).toBeGreaterThanOrEqual(line.left - 1);
      expect(input.right).toBeLessThanOrEqual(line.right + 1);
      expect(input.top).toBeGreaterThanOrEqual(line.top - 1);
      expect(input.bottom).toBeLessThanOrEqual(line.bottom + 1);
      if (name === 'status' || name === 'priority') await editor.selectOption(value);
      else await editor.fill(value);
      await editor.press('Enter');
      await expect(editor).toHaveCount(0);
      await expect.poll(field(vault, name)).toBe(value);
    }
    await row.locator('[data-action=issue]').click();
    await expect(detail(page).locator('.itop .mono')).toHaveText(issueId);
  });
});

test('단축키와 팝오버', async ({}, info) => {
  await desktop(info, async page => {
    await openIssue(page);
    await page.setViewportSize({ width: 1440, height: 480 });
    const panel = detail(page);
    const rail = panel.locator('.mi-issue-rail');
    const viewport = page.viewportSize()!;
    await bounds(peek(page));
    const number = panel.locator('.itop .mono');
    await page.mouse.move(10, 10);
    const initialLeft = (await bounds(number)).left;
    await panel.locator('[data-panel-open=level]').hover();
    expect((await bounds(number)).left).toBe(initialLeft);
    for (const [key, name] of [['d', 'planned'], ['u', 'due'], ['r', 'requester'], ['l', 'level']]) {
      await peek(page).press(key);
      const popover = panel.locator(`[data-panel-pop=${name}]:popover-open`);
      const anchor = panel.locator(`[data-panel-open=${name}]`);
      const box = await bounds(popover);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(viewport.width);
      expect(box.top).toBeGreaterThanOrEqual(0);
      expect(box.bottom).toBeLessThanOrEqual(viewport.height);
      if (name === 'level') expect(Math.abs(box.left - (await bounds(anchor)).left)).toBeLessThan(2);
      if (name === 'planned') {
        const initial = await bounds(anchor);
        await rail.evaluate(el => { el.scrollTop += 24; });
        const moved = await bounds(anchor);
        expect(initial.top - moved.top).toBeGreaterThan(5);
        await expect.poll(async () => {
          const pop = await bounds(popover);
          return Math.min(Math.abs(pop.top - moved.bottom), Math.abs(moved.top - pop.bottom));
        }).toBeLessThanOrEqual(8);
      }
      await page.keyboard.press('Escape');
      await expect(popover).toHaveCount(0);
    }
  });
});

test('Step 상세는 그대로다', async ({}, info) => {
  await desktop(info, async page => {
    await openIssue(page);
    await detail(page).locator('.mi-issue-links [data-action=step]').click();
    const panel = peek(page);
    await expect(panel.locator('#insp.mi-issue-mode')).toHaveCount(0);
    for (const selector of ['.stepper', '.kv', '.ifoot']) {
      await expect(panel.locator(selector).first()).toBeVisible();
    }
    await tick(page);
    expect(Math.abs((await bounds(panel)).width - 640)).toBeLessThan(1);
  });
});

test('폭을 바꿔도 메모 초안과 포커스가 남는다', async ({}, info) => {
  await desktop(info, async (page, vault) => {
    await openIssue(page);
    const panel = detail(page);
    const memo = panel.locator('[data-inspector-memo] .le').first();
    await memo.click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' 합성 메모 초안');
    await expect(memo).toBeFocused();
    const memoNode = (await memo.elementHandle())!;
    await page.setViewportSize({ width: 680, height: 900 });
    await tick(page);
    expect(await memoNode.evaluate(el => el === el.ownerDocument.activeElement)).toBe(true);
    await expect(memo).toContainText('합성 메모 초안');
    await page.keyboard.press('Escape');
    await expect.poll(() => source(vault)).toContain('합성 메모 초안');
    const child = panel.locator('[data-section=children] [data-inline-add] [data-inline-input=title]');
    await panel.locator('[data-section=children] [data-inline-open]').click();
    await expect(child).toBeFocused();
    await child.fill('합성 하위 초안');
    await page.setViewportSize({ width: 1440, height: 900 });
    await tick(page);
    await expect(child).toBeFocused();
    await expect(child).toHaveValue('합성 하위 초안');
    await page.setViewportSize({ width: 680, height: 900 });
    await tick(page);
    await expect(child).toBeFocused();
    await expect(child).toHaveValue('합성 하위 초안');
  });
});
