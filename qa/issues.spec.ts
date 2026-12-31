import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { issued, nav, tick } from './auroraHarness';
import { test, expect } from './harness';
import { isolatedBoards, restartBoards } from './wp24-boardHelpers';
import { repo } from '../tools/vault-fixtures.mjs';

const issueDir = 'MI/이슈';
const issuePath = (id: string) => `${issueDir}/${id}.md`;
const journalPath = 'MI/일지/2026/2026-12-15.md';
const filterPath = 'MI/.mi/issue-filters.json';
const read = (vault: string, path: string) => readFile(join(vault, path), 'utf8');
const mixed = '(key = T-0509 OR key = T-0510) AND NOT status = done ORDER BY due DESC';

async function openIssues(page: Page) {
  await nav(page).locator('[data-nav=issues]').click();
  const view = page.locator('.mod-root .mi-issues:visible');
  await expect(view.getByRole('heading', { name: '이슈 검색', exact: true })).toBeVisible();
  await expect(view.locator('tr[data-issue]').first()).toBeVisible();
  return view;
}

function ids(view: ReturnType<Page['locator']>) {
  return view.locator('tr[data-issue]').evaluateAll(rows => rows.map(row => row.getAttribute('data-issue')));
}

async function advanced(view: ReturnType<Page['locator']>, query: string) {
  await view.getByRole('button', { name: '고급', exact: true }).click();
  const editor = view.getByRole('textbox', { name: '고급 조건식' });
  await editor.fill(query);
  await view.getByRole('button', { name: '적용', exact: true }).click();
  return editor;
}

async function seedFacets(vault: string) {
  const path = issuePath('T-0510');
  const text = await read(vault, path);
  await writeFile(join(vault, path), text.replace(/^requester:/m, 'assignee: "검토 담당"\nlabels: ["합성 검토"]\nrequester:'));
}

test('WP38 filter roundtrip', async ({}, info) => {
  await isolatedBoards(info, async page => {
    const view = await openIssues(page);
    for (const [field, name, values] of [
      ['project', '프로젝트', ['TSV Reveal CMP 검출력']],
      ['product', '제품', ['DEMO-HBM12']],
      ['status', '상태', ['할 일', '진행']],
      ['assignee', '담당자', ['검토 담당']],
      ['requester', '요청자', ['정TD']],
      ['priority', '우선순위', ['보통', '높음']],
      ['labels', '라벨', ['합성 검토']],
      ['mark', '표시', ['중요']],
    ] as const) {
      await view.locator(`button[data-filter-facet="${field}"]`).click();
      const picker = view.getByRole('group', { name, exact: true });
      for (const value of values) await picker.getByRole('checkbox', { name: value, exact: field !== 'product' }).check();
      await picker.getByRole('button', { name: '닫기' }).click();
    }
    await view.getByRole('button', { name: '기간' }).click();
    for (const [name, value] of [
      ['납기 시작', '2026-12-16'], ['납기 끝', '2026-12-16'],
      ['생성 시작', '2026-12-15'], ['생성 끝', '2026-12-15'],
      ['수정 시작', '2026-12-15'], ['수정 끝', '2026-12-15'],
    ]) await view.getByLabel(name, { exact: true }).fill(value);
    await view.getByRole('button', { name: '기간 닫기' }).click();
    await view.getByRole('searchbox', { name: '이슈 텍스트' }).fill('외곽');
    await expect.poll(() => ids(view)).toEqual(['T-0510']);
    await view.getByRole('button', { name: '납기', exact: true }).last().click();
    await view.getByRole('button', { name: '고급', exact: true }).click();
    const editor = view.getByRole('textbox', { name: '고급 조건식' });
    await expect(editor).toHaveValue(/ORDER BY due ASC/i);
    await expect.poll(() => ids(view)).toEqual(['T-0510']);
    await advanced(view, mixed);
    await view.getByRole('button', { name: '기본', exact: true }).click();
    await expect(editor).toHaveValue(mixed);
    await expect.poll(() => ids(view)).toEqual(['T-0509', 'T-0510']);

    await editor.fill('status IN (');
    await editor.press('Enter');
    await expect(editor).toHaveAttribute('aria-invalid', 'true');
    await expect(view.getByRole('button', { name: '칸반에서 보기' })).toBeDisabled();
    await expect(view.getByRole('button', { name: '필터 저장', exact: true })).toBeDisabled();
    await expect(view.getByRole('checkbox', { name: '현재 결과 전체 선택' })).toBeDisabled();
    await expect.poll(() => ids(view)).toEqual(['T-0509', 'T-0510']);
  }, { seed: seedFacets });
});

test('WP38 saved filters reload', async ({}, info) => {
  await isolatedBoards(info, async (page, vault) => {
    const name = '합성 <em>검토</em> & "보기"';
    const view = await openIssues(page);
    await advanced(view, mixed);
    await view.getByRole('button', { name: '필터 저장', exact: true }).click();
    // The title follows the step: save, load, rename, delete.
    const manager = page.getByRole('dialog', { name: /^(필터 (저장|불러오기|삭제|갱신)|이름 바꾸기)$/ });
    await expect(manager).toHaveAccessibleName('필터 저장');
    await manager.getByRole('textbox', { name: '필터 이름' }).fill(name);
    await manager.getByRole('button', { name: '저장', exact: true }).click();
    await expect(manager).toBeHidden();
    const saved = await read(vault, filterPath);
    expect(JSON.parse(saved).filters[0].name).toBe(name);
    expect(JSON.parse(saved).filters[0].id).toMatch(/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i);

    await view.getByRole('button', { name: '필터 불러오기' }).click();
    await manager.getByLabel('저장한 필터').selectOption({ label: name });
    await manager.getByRole('button', { name: '삭제', exact: true }).click();
    await manager.getByRole('button', { name: '삭제 취소' }).click();
    expect(await read(vault, filterPath)).toBe(saved);

    await manager.getByRole('button', { name: '이름 바꾸기' }).click();
    const draft = manager.getByRole('textbox', { name: '필터 이름' });
    await draft.fill('수정 초안');
    const external = JSON.parse(saved);
    external.filters[0].name = '외부 수정';
    await writeFile(join(vault, filterPath), JSON.stringify(external));
    await manager.getByRole('button', { name: '저장', exact: true }).click();
    await expect(draft).toHaveValue('수정 초안');
    await expect(manager.getByRole('button', { name: '다시 불러오기' })).toBeVisible();
    expect(JSON.parse(await read(vault, filterPath)).filters[0].name).toBe('외부 수정');
    await manager.getByRole('button', { name: '다시 불러오기' }).click();
    await expect(draft).toHaveValue('수정 초안');
    await manager.getByRole('button', { name: '저장', exact: true }).click();
    await expect(manager).toBeHidden();
    await view.getByRole('button', { name: '칸반에서 보기' }).click();
    await page.getByRole('button', { name: '필터 불러오기' }).click();
    await expect(manager.getByLabel('저장한 필터').locator('option')).toContainText(['수정 초안']);
    await manager.getByRole('button', { name: '닫기', exact: true }).click();

    await nav(page).locator('[data-nav=structure]').click();
    await expect(page.locator('.mod-root .mi-structure:visible')).toBeVisible();
    await restartBoards(page, vault, info, async restarted => {
      const reopened = await openIssues(restarted);
      await reopened.getByRole('button', { name: '필터 불러오기' }).click();
      const picker = restarted.getByRole('dialog', { name: '필터 불러오기' });
      await picker.getByLabel('저장한 필터').selectOption({ label: '수정 초안' });
      await picker.getByRole('button', { name: '불러오기', exact: true }).click();
      await expect.poll(() => ids(reopened)).toEqual(['T-0509', 'T-0510']);
    });
  });
});

test('WP38 issues sort and bulk', async ({}, info) => {
  await isolatedBoards(info, async (page, vault) => {
    const view = await openIssues(page);
    const expected = (await readdir(join(vault, issueDir))).map(file => file.replace(/\.md$/, '')).sort();
    await expect.poll(async () => (await ids(view)).sort()).toEqual(expected);
    const due = view.getByRole('columnheader', { name: '납기' });
    await due.getByRole('button', { name: /^납기(?! 너비)/ }).click();
    await expect(due).toHaveAttribute('aria-sort', 'ascending');
    await due.getByRole('button', { name: /^납기(?! 너비)/ }).click();
    await expect(due).toHaveAttribute('aria-sort', 'descending');
    await view.getByRole('button', { name: '고급', exact: true }).click();
    await expect(view.getByRole('textbox', { name: '고급 조건식' })).toHaveValue(/ORDER BY due DESC/i);
    const a = 'T-0509', b = 'T-0510';
    for (const id of [a, b]) await view.getByRole('checkbox', { name: `${id} 선택` }).check();
    const others = await Promise.all(expected.filter(id => id !== a && id !== b).map(id => read(vault, issuePath(id))));
    await view.getByRole('button', { name: '일괄 변경', exact: true }).click();
    const editor = page.getByRole('dialog', { name: '일괄 변경' });
    await editor.getByRole('button', { name: '여러 항목 변경' }).click();
    await editor.getByLabel('상태', { exact: true }).selectOption('done');
    await editor.getByRole('button', { name: '변경 확인' }).click();
    await editor.getByRole('button', { name: '2건 변경', exact: true }).click();
    await expect(editor).toBeHidden();
    for (const id of [a, b]) expect(await read(vault, issuePath(id))).toMatch(/^status: (?:"done"|done)\r?$/m);
    expect(await Promise.all(expected.filter(id => id !== a && id !== b).map(id => read(vault, issuePath(id))))).toEqual(others);
  });
});

test('WP38 bulk conflict and undo', async ({}, info) => {
  await isolatedBoards(info, async (page, vault) => {
    const view = await openIssues(page);
    await advanced(view, mixed);
    const a = issuePath('T-0509'), b = issuePath('T-0510');
    const [originalA, originalB, originalJournal] = await Promise.all([a, b, journalPath].map(path => read(vault, path)));
    await view.getByRole('checkbox', { name: '현재 결과 전체 선택' }).check();
    const edit = async () => {
      await view.getByRole('button', { name: '일괄 변경', exact: true }).click();
      await dialog.getByRole('button', { name: '여러 항목 변경' }).click();
    };
    const dialog = page.getByRole('dialog', { name: '일괄 변경' });
    const confirm = async () => {
      await dialog.getByRole('button', { name: '변경 확인' }).click();
      await dialog.getByRole('button', { name: '2건 변경', exact: true }).click();
    };
    await edit();
    await dialog.getByLabel('상태', { exact: true }).selectOption('done');
    const external = originalB + '\n외부 합성 편집\n';
    await writeFile(join(vault, b), external);
    await confirm();
    await expect(dialog.getByRole('alert')).toContainText(/변경|원본|충돌/);
    expect(await read(vault, a)).toBe(originalA);
    expect(await read(vault, b)).toBe(external);
    expect(await read(vault, journalPath)).toBe(originalJournal);
    await dialog.getByRole('button', { name: '취소', exact: true }).click();
    await edit();
    await expect(dialog.getByLabel('상태', { exact: true })).toHaveValue('done');
    await confirm();
    await expect(dialog).toBeHidden();
    const applied = await read(vault, journalPath);
    expect(applied).toMatch(/- \[x\].*\[\[T-0509\]\]/);
    expect(applied).toMatch(/- \[x\].*\[\[T-0510\]\]/);
    await view.locator('.mi-issues-scroll').focus();
    await page.keyboard.press('Control+z');
    await expect.poll(() => read(vault, journalPath)).toBe(originalJournal);
    await page.keyboard.press('Control+Shift+z');
    await expect.poll(() => read(vault, journalPath)).toBe(applied);
  });
});

test('WP38 search board parity', async ({}, info) => {
  await isolatedBoards(info, async page => {
    const view = await openIssues(page);
    await advanced(view, mixed);
    await expect.poll(() => ids(view)).toEqual(['T-0509', 'T-0510']);
    await view.getByRole('button', { name: '칸반에서 보기' }).click();
    const board = page.locator('.mod-root .workspace-leaf-content:visible').filter({
      has: page.getByRole('button', { name: '검색에서 보기' }),
    }).first();
    await expect(board.getByText('T-0509', { exact: true }).first()).toBeVisible();
    await expect(board.getByText('T-0510', { exact: true }).first()).toBeVisible();
    await expect(board.getByText('T-0511', { exact: true })).toHaveCount(0);
    await board.getByRole('button', { name: '검색에서 보기' }).click();
    await expect.poll(() => ids(view)).toEqual(['T-0509', 'T-0510']);
    await expect(view.getByRole('textbox', { name: '고급 조건식' })).toHaveValue(/ OR .*ORDER BY due DESC/i);
  });
});

test('WP38 virtual selection and outside add', async ({}, info) => {
  const amount = 240;
  await isolatedBoards(info, async (page, vault) => {
    const view = await openIssues(page);
    const size = (await readdir(join(vault, issueDir))).length;
    await expect(view.locator('[data-issue-count]')).toHaveText(`${size}건`);
    expect((await ids(view)).length).toBeLessThan(size);
    await view.getByRole('checkbox', { name: '현재 결과 전체 선택' }).check();
    await expect(view.locator('[data-issue-selected]')).toHaveText(`${size}건 선택`);
    await view.locator('.mi-issues-scroll').evaluate(el => { el.scrollTop = el.scrollHeight; });
    await expect(view.getByRole('checkbox', { name: 'T-9240 선택' })).toBeChecked();
    await view.getByRole('button', { name: '일괄 변경', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '일괄 변경' });
    await expect(dialog.locator('[data-bulk-targets]')).toContainText(`${size}건`);
    await dialog.getByRole('button', { name: '취소', exact: true }).click();
    await expect(view.locator('[data-issue-selected]')).toHaveText(`${size}건 선택`);

    await advanced(view, 'key = T-0509');
    await expect.poll(() => ids(view)).toEqual(['T-0509']);
    await expect(view.locator('[data-issue-selected]')).toBeHidden();
    const title = '검색 결과 밖 합성 이슈';
    const footer = view.locator('.mi-issues-add');
    const open = footer.getByRole('button', { name: '+ 이슈 추가', exact: true });
    const add = footer.getByRole('textbox', { name: '이슈 제목' });
    await expect(footer.locator('input:visible, select:visible')).toHaveCount(0);
    await view.locator('.mi-issues-scroll').press('n');
    await expect(add).toBeFocused();
    await expect(footer.locator('input:visible, select:visible')).toHaveCount(1);
    await add.press('Escape');
    await expect(open).toBeFocused();
    await open.click();
    await add.blur();
    await expect(open).toBeVisible();
    await open.click();
    await footer.getByRole('button', { name: '담당자', exact: true }).click();
    await footer.getByRole('textbox', { name: '담당자' }).fill('합성 담당');
    await footer.getByRole('button', { name: '납기', exact: true }).click();
    await footer.locator('input[type=date]').fill('2026-12-19');
    await footer.getByRole('button', { name: '우선순위', exact: true }).click();
    await footer.getByRole('combobox', { name: '우선순위' }).selectOption('high');
    await add.fill(title);
    await add.dispatchEvent('compositionstart');
    await add.press('Enter');
    await expect(add).toHaveValue(title);
    await expect(view.getByRole('button', { name: /T-\d+ 상세 열기/ })).toHaveCount(0);
    await add.dispatchEvent('compositionend');
    await add.press('Enter');
    await expect(add).toHaveValue('');
    await expect(add).toBeFocused();
    await expect.poll(async () => (await readdir(join(vault, issueDir))).length).toBe(size + 1);
    await expect.poll(() => ids(view)).toEqual(['T-0509']);
    const detail = view.getByRole('button', { name: /T-\d+ 상세 열기/ });
    const id = (await detail.textContent())?.match(/T-\d+/)?.[0];
    expect(await read(vault, issuePath(id!))).toMatch(/^due: "2026-12-19"$/m);
    expect(await read(vault, issuePath(id!))).toMatch(/^priority: "high"$/m);
    await detail.click();
    await expect(issued(page).locator('[data-input=title]')).toHaveValue(title);
    await expect(issued(page).locator('[data-panel-open=assignee]')).toHaveText('합성 담당');
  }, {
    seed: async vault => {
      const template = await read(vault, issuePath('T-0510'));
      const expected = Array.from({ length: amount }, (_, i) => `T-${9001 + i}`);
      await Promise.all(expected.map(id => writeFile(join(vault, issuePath(id)), template.replace(
        'mi_id: "T-0510"', `mi_id: "${id}"`,
      ))));
    },
  });
});

for (const theme of ['dark', 'light'] as const) {
  test(`WP38 issues visual ${theme}`, async ({}, info) => {
    await isolatedBoards(info, async page => {
      const view = await openIssues(page);
      await expect(view.getByRole('columnheader', { name: '제목' })).toBeVisible();
      await expect(view.locator('.mi-issues-add')).toBeVisible();
      await expect(view.locator('tr[data-issue="T-0501"] td').nth(4)).toHaveText('—');
      await expect(view.locator('tr[data-issue="T-0501"] td').nth(5)).toHaveText('—');
      await expect(view.locator('[data-if=new]')).not.toHaveClass(/\bpri\b/);
      await tick(page);
      const folder = join(repo, 'qa/screens/WP-38');
      await mkdir(folder, { recursive: true });
      await expect(page.locator('.notice:visible')).toHaveCount(0, { timeout: 12000 });
      await page.screenshot({ path: join(folder, `issues-${theme}.png`), scale: 'css', animations: 'disabled' });
    }, { theme });
  });
}
