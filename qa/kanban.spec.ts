import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { repo } from '../tools/vault-fixtures.mjs';
import { desktop, main, nav, tick } from './auroraHarness';
import { expect, test } from './harness';
import { issueHashes, journal, read, restartBoards } from './wp24-boardHelpers';

const path = 'MI/.mi/kanban.json';
const board = (p: Page) => main(p).locator('.mi-kanban');
const cards = (p: Page) => board(p).locator('[data-kb-card]');
const card = (p: Page, id: string) => board(p).locator(`[data-kb-card="${id}"]`);
const grip = (p: Page, id: string) => card(p, id).locator('[data-kb-grip]');
const column = (p: Page, id: string) => board(p).locator(`[data-kb-column="${id}"]`);
const ids = (p: Page) => cards(p).evaluateAll(nodes => nodes.map(node => node.getAttribute('data-kb-card')!).sort());
const open = async (p: Page) => {
  await nav(p).locator('[data-nav=kanban]').click();
  await expect(cards(p).first()).toBeVisible();
};

test('WP38 invalid drafts and missing current user block navigation', async ({}, info) => {
  await desktop(info, async p => {
    await open(p);
    const search = board(p).locator('[data-kb=search]');
    await board(p).getByRole('button', { name: '고급', exact: true }).click();
    const input = board(p).getByRole('textbox', { name: '고급 조건식' });
    await input.fill('status IN (');
    await expect(search).toBeDisabled();
    await input.fill('status = todo');
    await input.press('Enter');
    await expect(search).toBeEnabled();
    await input.dispatchEvent('compositionstart');
    await expect(search).toBeDisabled();
    await input.dispatchEvent('compositionend');
    await expect(search).toBeEnabled();
    await p.evaluate(() => { window.app!.plugins.plugins['mi-planner'].miPreferences.name = ''; });
    const mine = board(p).locator('[data-quick="0"]');
    await mine.click();
    await expect(board(p)).toContainText('설정에서 이름을 입력하세요');
    await expect(search).toBeDisabled();
    await mine.click();
    await search.click();
    const view = main(p).locator('.mi-issues');
    await view.getByRole('button', { name: '고급', exact: true }).click();
    const editor = view.getByRole('textbox', { name: '고급 조건식' });
    await editor.fill('assignee = currentUser()');
    await editor.press('Enter');
    await expect(view).toContainText('설정에서 이름을 입력하세요');
    await expect(view.getByRole('button', { name: '칸반에서 보기' })).toBeDisabled();
    await expect(view.locator('[data-issue-all]')).toBeDisabled();
    await view.locator('[data-if=library]').click();
    const library = p.getByRole('dialog', { name: '필터 불러오기' });
    await expect(library.locator('[data-saved=copy]')).toBeDisabled();
    await library.locator('[data-saved=close]').click();
    const changeName = (name: string) => p.evaluate(async name => {
      const plugin = window.app!.plugins.plugins['mi-planner'] as unknown as {
        update(change: { name: string }): Promise<void>;
        host: { context: import('../plugin/src/contract').Context };
      };
      if (name) await plugin.host.context.patchIssue('T-0509', { assignee: name });
      await plugin.update({ name });
    }, name);
    await changeName('합성 담당');
    await view.locator('[data-issue-all]').check();
    await expect(view.locator('[data-issue-selected]')).toHaveText('1건 선택');
    await changeName('');
    await expect(view.locator('[data-issue-all]')).toBeDisabled();
    await expect(view.locator('[data-issue-selected]')).toBeHidden();
    await expect(editor).toHaveValue('assignee = currentUser()');
    await editor.fill('status = doing');
    await editor.press('Enter');
    await expect(view.locator('[data-issue-all]')).toBeEnabled();
  });
});

test('WP38 lane draft survives an external assignee change', async ({}, info) => {
  await desktop(info, async p => {
    const assign = (assignee: string) => p.evaluate(async name => {
      const plugin = window.app!.plugins.plugins['mi-planner'] as unknown as { host: { context: import('../plugin/src/contract').Context } };
      await plugin.host.context.patchIssue('T-0509', { assignee: name });
    }, assignee);
    await assign('합성 담당');
    await open(p);
    await expect(card(p, 'T-0509').locator('[data-kb-field=assignee]')).toHaveText('합성 담당');
    await board(p).locator('[data-kb-lane]').selectOption('assignee');
    const lane = board(p).locator('[data-kb-column][aria-label^="합성 담당"]').first();
    const input = lane.locator('[data-inline-input=title]');
    await expect(input).toBeHidden();
    await lane.getByRole('button', { name: '+ 이슈 추가', exact: true }).click();
    await expect(input).toBeFocused();
    await input.fill('보관할 초안');
    await input.dispatchEvent('compositionstart');
    await assign('다른 담당');
    await tick(p);
    await input.dispatchEvent('compositionend');
    await tick(p);
    await expect(input).toHaveValue('보관할 초안');
    await expect(input).toBeFocused();
    await input.press('Escape');
    await expect(lane).toHaveCount(0);
    await expect(board(p).locator('[data-kb-column][aria-label^="다른 담당"]').first()).toBeVisible();
  });
});

test('WP38 damaged query link and Seoul date rollover', async ({}, info) => {
  await desktop(info, async p => {
    await open(p);
    await p.evaluate(async () => {
      const [leaf] = window.app!.workspace.getLeavesOfType('mi-kanban');
      await leaf.setViewState({ type: 'mi-kanban', state: { ref: 'q:%' } });
    });
    await expect(board(p).locator('[data-if=new]')).toBeDisabled();
    await expect(board(p).locator('[data-kb=search]')).toBeDisabled();
    await board(p).locator('[data-if=reset]').click();
    await expect(card(p, 'T-0509')).toBeVisible();
    await board(p).locator('[data-quick="2"]').click();
    await expect(card(p, 'T-0509')).toHaveCount(0);
    await p.clock.setFixedTime(new Date('2026-12-18T00:00:01+09:00'));
    await expect(card(p, 'T-0509')).toBeVisible({ timeout: 20_000 });
  });
});

test('WP38 kanban parity', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    await open(p);
    const expected = Object.keys(await issueHashes(vault)).map(file => file.replace(/\.md$/, '')).sort();
    expect(await ids(p)).toEqual(expected);
    for (const field of ['key', 'title']) {
      await expect(cards(p).locator(`[data-kb-field="${field}"]`)).toHaveCount(expected.length);
    }
    await expect(cards(p).locator('[data-kb-field=status]')).toHaveCount(0);
    await expect(card(p, 'T-0501').locator(':is([data-kb-field=assignee], [data-kb-field=due], [data-kb-field=priority])')).toHaveCount(0);
    await expect(card(p, 'T-0511').locator('[data-kb-field=priority]')).toHaveText('높음');
    await expect(card(p, 'T-0520').locator('[data-kb-field=due] .mi-date')).toHaveClass(/\bover\b/);
    await expect(card(p, 'T-0520').locator('[data-kb-field=mark]')).toHaveText('!');
    // The first card is ready for the arrow keys, so its grip already shows.
    const grip = card(p, 'T-0502').locator('[data-kb-grip]');
    await expect(grip).toHaveCSS('opacity', '0');
    await card(p, 'T-0502').hover();
    await expect(grip).toHaveCSS('opacity', '1');
    await grip.focus();
    await p.mouse.move(0, 0);
    await expect(grip).toHaveCSS('opacity', '1');
    await board(p).locator('[data-quick]').filter({ hasText: '중요·긴급' }).click();
    const filtered = ['T-0510', 'T-0513', 'T-0520'];
    expect(await ids(p)).toEqual(filtered);
    await board(p).getByRole('button', { name: '검색에서 보기' }).click();
    await expect(main(p).getByRole('heading', { name: /이슈 검색/ })).toBeVisible();
    await expect.poll(async () => [...new Set((await main(p).innerText()).match(/T-\d{4,}/g))].sort()).toEqual(filtered);
    await main(p).getByRole('button', { name: '칸반에서 보기' }).click();
    await expect.poll(() => ids(p)).toEqual(filtered);
  });
});

async function query(p: Page, source: string) {
  await p.evaluate(async text => {
    const [leaf] = window.app!.workspace.getLeavesOfType('mi-kanban');
    await leaf.setViewState({ type: 'mi-kanban', state: { ref: 'q:' + encodeURIComponent(text) } });
  }, source);
}

test('WP38 column mapping lanes WIP', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    await open(p);
    const all = await ids(p);
    await board(p).getByRole('button', { name: '열 설정' }).click();
    const dialog = p.getByRole('dialog', { name: '열 설정' });
    await dialog.locator('[data-kb-config=hold] [data-remove]').click();
    const doing = dialog.locator('[data-kb-config=doing]');
    await doing.getByLabel('보류', { exact: true }).check();
    await doing.getByLabel('첫 상태').selectOption('hold');
    await doing.getByLabel('WIP 제한').fill('2');
    await dialog.getByRole('button', { name: '적용' }).click();
    const heads = board(p).locator('[data-kb-head]');
    await expect(heads).toHaveCount(3);
    const header = board(p).locator('[data-kb-head=doing]');
    await expect(header.locator('.kb-count')).toHaveText('3개 표시 · 전체 3 / 2');
    await expect(header.locator('.kb-count .warn')).toHaveText('전체 3 / 2');
    await expect(header).toHaveAttribute('title', /표시 3건 · 전체 3건.*초과/);
    await expect(column(p, 'doing').locator('[data-inline-open]')).toHaveText('+ 이슈 추가');
    for (const mode of ['assignee', 'product', 'priority', 'none']) {
      await board(p).getByLabel('스윔레인').selectOption(mode);
      await expect(board(p).locator('[data-kb-mode]')).toHaveAttribute('data-kb-mode', mode);
      expect(await ids(p)).toEqual(all);
      await expect(header.locator('.kb-count')).toHaveText('3개 표시 · 전체 3 / 2');
    }
    for (const [label, expected] of [['납기 지남', ['T-0520']], ['내 담당', []],
      ['미완료', all.filter(id => id !== 'T-0517')], ['중요·긴급', ['T-0510', 'T-0513', 'T-0520']]] as const) {
      const button = board(p).locator('[data-quick]').filter({ hasText: label });
      await button.click();
      expect(await ids(p)).toEqual(expected);
      const shown = await column(p,'doing').locator('[data-kb-card]').count();
      await expect(header.locator('.kb-count')).toHaveText(shown+'개 표시 · 전체 3 / 2');
      await expect(header).toHaveAttribute('title', /표시 \d건 · 전체 3건/);
      await button.click();
      expect(await ids(p)).toEqual(all);
    }
    await query(p, 'status = todo OR status = doing');
    await expect(cards(p)).toHaveCount(all.length - 2);
    await board(p).locator('[data-quick]').filter({ hasText: '중요·긴급' }).click();
    expect(await ids(p)).toEqual(['T-0510', 'T-0513']);
    await board(p).locator('[data-quick]').filter({ hasText: '납기 지남' }).click();
    await expect(cards(p)).toHaveCount(0);
    await board(p).locator('[data-quick]').filter({ hasText: '납기 지남' }).click();
    expect(await ids(p)).toEqual(['T-0510', 'T-0513']);
    await board(p).locator('[data-quick]').filter({ hasText: '중요·긴급' }).click();
    await board(p).locator('[data-if=reset]').click();
    await expect(card(p, 'T-0509')).toBeVisible();
    await grip(p, 'T-0509').press('n');
    const composer = column(p, 'doing').locator('[data-inline-input=title]');
    await expect(composer).toBeFocused();
    await composer.fill('열 기본 상태 확인');
    await composer.press('Enter');
    await expect(composer).toHaveValue('');
    await expect(composer).toBeFocused();
    const added = column(p, 'doing').locator('[data-kb-card]').filter({ hasText: '열 기본 상태 확인' });
    await expect(added).toHaveCount(1);
    const id = await added.getAttribute('data-kb-card');
    expect(await read(vault, `MI/이슈/${id}.md`)).toMatch(/^status: "hold"$/m);
    await composer.fill('같은 열에 이어서 추가');
    await composer.press('Enter');
    await expect(column(p, 'doing').getByText('같은 열에 이어서 추가', { exact: true })).toHaveCount(1);
    await expect(composer).toHaveValue('');
    await expect(composer).toBeFocused();
  });
});

test('WP45 Kanban Home/End within the current cell', async ({}, info) => {
  await desktop(info, async p => {
    await open(p);
    await query(p, 'status = doing ORDER BY key DESC');
    await expect(column(p, 'doing').locator('[data-kb-card]')).toHaveCount(2);
    await grip(p, 'T-0512').press('End');
    await expect(grip(p, 'T-0509')).toBeFocused();
    await p.keyboard.press('Home');
    await expect(grip(p, 'T-0512')).toBeFocused();
  });
});

test('WP38 drag keyboard undo restart', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    await open(p);
    await query(p, 'status = doing ORDER BY key DESC');
    await expect(cards(p)).toHaveCount(2);
    await expect(cards(p).first()).toHaveAttribute('data-kb-card', 'T-0512');
    await board(p).getByRole('button', { name: '수동 순서' }).click();
    await expect(cards(p).first()).toHaveAttribute('data-kb-card', 'T-0509');
    const hold = column(p, 'hold');
    await hold.getByRole('button', { name: '+ 이슈 추가', exact: true }).click();
    const title = hold.locator('[data-inline-input=title]');
    await title.fill('합성 대기 항목');
    await title.press('Enter');
    await expect(board(p).getByRole('button', { name: '상세 열기' })).toBeVisible();
    await query(p, '');
    await expect(column(p, 'hold')).toContainText('합성 대기 항목');
    const before = await issueHashes(vault);
    const target = card(p, 'T-0512');
    const bounds = (await target.boundingBox())!;
    await grip(p, 'T-0509').dragTo(target, { targetPosition: { x: bounds.width / 2, y: bounds.height * 0.75 } });
    await expect(column(p, 'doing').locator('[data-kb-card]').first()).toHaveAttribute('data-kb-card', 'T-0512');
    expect(await issueHashes(vault)).toEqual(before);
    const rank = await read(vault, path);
    const linked = await read(vault, journal);
    const move = async (confirm: string) => {
      await grip(p, 'T-0509').press('Space');
      await p.keyboard.press('ArrowRight');
      await p.keyboard.press('ArrowRight');
      await p.keyboard.press(confirm);
    };
    await move('Escape');
    expect(await read(vault, path)).toEqual(rank);
    await move('Enter');
    await expect(column(p, 'done')).toContainText('T-0509');
    await expect.poll(() => read(vault, journal)).toMatch(/\[x\].*T-0509/);
    await expect(grip(p, 'T-0509')).toBeFocused();
    await p.keyboard.press('Control+z');
    await expect(column(p, 'doing')).toContainText('T-0509');
    expect(await read(vault, journal)).toEqual(linked);
    expect(await read(vault, path)).toEqual(rank);
    await restartBoards(p, vault, info, async restarted => {
      await open(restarted);
      await expect(column(restarted, 'doing').locator('[data-kb-card]').first()).toHaveAttribute('data-kb-card', 'T-0512');
      await expect(column(restarted, 'hold')).toContainText('합성 대기 항목');
    });
  });
});

test('WP38 stale rank', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    await open(p);
    const before = await issueHashes(vault);
    const external = JSON.stringify({ v: 1, lane: 'none', rank: ['T-0512', 'T-0509'],
      columns: ['todo', 'doing', 'hold', 'done'].map(id => ({ id, name: id, statuses: [id], wip: null })) });
    await grip(p, 'T-0509').press('Space');
    await p.keyboard.press('ArrowRight');
    await writeFile(join(vault, path), external);
    await p.keyboard.press('Enter');
    await expect(board(p).locator('.kb-live')).toContainText('이동 초안');
    await expect(column(p, 'doing').locator('[data-kb-card]').first()).toHaveAttribute('data-kb-card', 'T-0512');
    expect(await read(vault, path)).toBe(external);
    expect(await issueHashes(vault)).toEqual(before);
  });
});

for (const theme of ['dark', 'light']) test(`WP38 kanban visual ${theme}`, async ({}, info) => {
  await desktop(info, async p => {
    await open(p);
    await tick(p);
    const folder = join(repo, 'qa/screens/WP-38');
    await mkdir(folder, { recursive: true });
    await expect(p.locator('.notice:visible')).toHaveCount(0, { timeout: 12000 });
    await p.screenshot({ path: join(folder, `kanban-${theme}.png`), scale: 'css' });
  }, theme);
});
