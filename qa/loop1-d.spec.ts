import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Locator, Page } from '../plugin/node_modules/@playwright/test/index.js';
import { desktop, main, nav, setup } from './auroraHarness';
import { closeTrustSettings, expect, test, withIsolatedVault } from './harness';
import { writeZip } from '../plugin/src/import/zip';
import type { Context } from '../plugin/src/contract';
import { isolatedBoards } from './wp24-boardHelpers';

const peek = (p: Page) => p.locator('.mi-peek:visible');
const open = (p: Page, kind: string) => nav(p).locator('[data-nav="' + kind + '"]').click();

async function escapeFilter(input: Locator, results: Locator, term: string) {
  await input.fill(term);
  await input.dispatchEvent('keydown', { key: 'Escape', isComposing: true });
  await input.dispatchEvent('keydown', { key: 'Escape', keyCode: 229 });
  await expect(input).toHaveValue(term);
  await input.press('Escape');
  await expect(input).toHaveValue('');
  await expect(input).toBeFocused();
  await input.press('Escape');
  await expect(results).toBeFocused();
}

test('D1 card body and controls distinguish a click, threshold drag, cancel and drop', async ({}, info) => {
  await desktop(info, async p => {
    await open(p, 'kanban');
    const board = main(p).locator('.mi-kanban');
    const card = board.locator('[data-kb-card=T-0509]');
    const title = card.locator('[data-inline-field=title]');
    await title.click();
    await expect(card.locator('[data-title-input]')).toBeFocused();
    await p.keyboard.press('Escape');
    await card.click({position:{x:4,y:8}});
    await expect(peek(p)).toContainText('T-0509');
    await p.keyboard.press('Escape');
    await expect(peek(p)).toHaveCount(0);
    const key = card.locator('[data-kb-field=key]');
    await key.click();
    await expect(peek(p)).toContainText('T-0509');
    await p.keyboard.press('Escape');
    await expect(peek(p)).toHaveCount(0);
    await key.hover();
    const rect = (await key.boundingBox())!;
    const x = Math.floor(rect.x + rect.width / 2), y = Math.floor(rect.y + rect.height / 2);
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x + 3, y);
    await expect(board.locator('[data-drop]')).toHaveCount(0);
    await p.mouse.move(x + 4, y);
    await expect(board.locator('[data-drop]')).toHaveCount(1);
    await p.keyboard.press('Escape');
    await p.mouse.up();
    await expect(board.locator('[data-drop]')).toHaveCount(0);
    await expect(peek(p)).toHaveCount(0);
    for (const [from, to] of [[title, 'todo'], [key, 'doing'], [card, 'todo']] as const) {
      const column = board.locator('[data-kb-column="' + to + '"]');
      await from.dragTo(column.locator('.kb-list'), from === card ? { sourcePosition: { x: 4, y: 8 } } : {});
      await expect(column.locator('[data-kb-card=T-0509]')).toBeVisible();
      await expect(board.locator('[data-inline-editor]')).toHaveCount(0);
      await expect(peek(p)).toHaveCount(0);
    }
    const grip = card.locator('[data-kb-grip]');
    await grip.press('Space');
    await expect(board.locator('[data-drop]')).toHaveCount(1);
    await p.keyboard.press('Escape');
    await expect(board.locator('[data-drop]')).toHaveCount(0);
  });
});

test('D2 filter Escape stays in the tab and clears applied conditions before moving focus', async ({}, info) => {
  await desktop(info, async p => {
    await open(p, 'issues');
    const view = main(p).locator('.mi-issues');
    const rows = view.locator('tr[data-issue]');
    await expect(rows.nth(1)).toBeVisible();
    const text = view.getByLabel('이슈 텍스트');
    await text.fill('T-0509');
    await expect(rows).toHaveCount(1);
    await escapeFilter(text, view.locator('.mi-issues-scroll'), 'T-0509');
    await expect(rows.nth(1)).toBeVisible();
    await view.locator('[data-filter-facet=status]').click();
    await escapeFilter(view.getByLabel('필터 값 찾기'), view.locator('[data-if-value]').first(), '완료');
    await view.locator('[data-if=close-facet]').click();
    await view.getByRole('button', { name: '고급', exact: true }).click();
    const expr = view.getByLabel('고급 조건식');
    await expr.fill('key = T-0509');
    await expr.press('Enter');
    await expect(rows).toHaveCount(1);
    await escapeFilter(expr, view.locator('.mi-issues-scroll'), 'key = T-0509');
    await expect(rows.nth(1)).toBeVisible();
    await open(p, 'kanban');
    await escapeFilter(main(p).getByLabel('이슈 텍스트'), main(p).locator('.kb-grid'), 'T-0509');
    await open(p, 'tasks');
    await escapeFilter(main(p).locator('#tq'), main(p).locator('#tl2'), 'T-0509');
  });
});

test('D3 reveal a virtual issue, expire the fill and offer a filtered result', async ({}, info) => {
  await isolatedBoards(info, async p => {
    await open(p, 'issues');
    const view = main(p).locator('.mi-issues');
    const add = view.locator('[data-inline-add]');
    await add.locator('[data-inline-open]').click();
    const title = add.locator('[data-inline-input=title]');
    await title.fill('합성 새 행');
    await title.press('Enter');
    const row = view.locator('tr[data-issue]').filter({ hasText: '합성 새 행' });
    await expect(row).toBeInViewport();
    await expect(row).toHaveAttribute('data-new-issue', '');
    await expect(row).not.toHaveAttribute('data-new-issue', '', { timeout: 2500 });
    await view.getByLabel('이슈 텍스트').fill('T-0509');
    if (!await title.isVisible()) await add.locator('[data-inline-open]').click();
    await title.fill('합성 숨은 행');
    await title.press('Enter');
    const notice = view.locator('[data-issue-outside]');
    await expect(notice).toContainText('조건');
    await notice.getByText('보기', { exact: true }).click();
    await expect(peek(p).locator('[data-input=title]')).toHaveValue('합성 숨은 행');
  }, { seed: async vault => {
    const sample = await readFile(join(vault, 'MI/이슈/T-0509.md'), 'utf8');
    for (let i = 1000; i < 1210; i++) {
      await writeFile(join(vault, 'MI/이슈/T-' + i + '.md'), sample.replaceAll('T-0509', 'T-' + i));
    }
  } });
});

test('D4 Plan issue count, keyboard, link and create use the selected Step', async ({}, info) => {
  await desktop(info, async p => {
    await p.evaluate(() => {
      const { context } = (window.app!.plugins.plugins['mi-planner'] as unknown as {host: {context: Context}}).host;
      return context.open('plan', [...context.data.plans.values()].find(v => v.plan === 'R12B')!.id);
    });
    const view = main(p).locator('.mi-plan');
    await escapeFilter(view.locator('#pq'), view.locator('#gr'), '400010');
    const row = view.locator('[data-step=S-ZBGJ09]');
    const count = row.locator('.c-iss .cnt');
    await count.click();
    await expect(peek(p)).toContainText('T-0513');
    await p.keyboard.press('Escape');
    await row.locator('.c-name').click();
    await p.keyboard.press('End');
    await p.keyboard.press('Enter');
    await expect(peek(p)).toContainText('T-0513');
    await p.keyboard.press('Escape');
    await row.locator('[data-step-actions]').click();
    const dialog = p.locator('dialog[open].mi-product-dialog');
    await dialog.getByRole('button', {name:'이슈 연결'}).click();
    const id = await dialog.locator('[data-link-issue]').first().getAttribute('data-link-issue');
    await dialog.getByRole('button', {name:'연결하기'}).click();
    await expect(peek(p)).toContainText(id!);
    await p.keyboard.press('Escape');
    await count.click();
    await expect(dialog).toContainText('T-0513');
    await expect(dialog).toContainText(id!);
    await dialog.getByRole('button', {name:'새 이슈'}).click();
    await dialog.locator('input').fill('합성 Step 이슈');
    await dialog.getByRole('button', {name:'만들기'}).click();
    await expect(peek(p).locator('[data-input=title]')).toHaveValue('합성 Step 이슈');
    await p.keyboard.press('Escape');
    await row.locator('.c-name').click();
    await p.keyboard.press('End');
    await p.keyboard.press('Enter');
    await expect(dialog).toContainText('합성 Step 이슈');
  });
});

test('D5 D6 first product, required import fields, mapping and empty Plan creation', async ({}, info) => {
  await withIsolatedVault('MI-Loop1D', info, async vault => {
    await setup(vault, 'dark', 'compact');
    await rename(join(vault, 'MI/제품'), join(vault, '..', 'unused-products'));
  }, async p => {
    await p.getByRole('button', {name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    await closeTrustSettings(p);
    await open(p, 'evaluation');
    const empty = main(p).locator('[data-empty-product]');
    await expect(empty.getByRole('button')).toHaveCount(1);
    await empty.getByText('제품 추가',{exact:true}).click();
    await expect(empty.getByText('빈 제품 만들기')).toBeVisible();
    await p.evaluate(() => (window.app!.plugins.plugins['mi-planner'] as unknown as {host: {context: Context}}).host.context.open('plan'));
    await expect(p.locator('[data-type=mi-plan]:visible [data-empty-product]')).toBeVisible();
    await empty.getByText('제품 추가',{exact:true}).click();
    await empty.getByText('엑셀에서 가져오기').click();
    const dialog = p.locator('dialog[open].mi-product-dialog');
    const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const rows = [['Step', '공정명', '장비', 'PPID', '담당자', '비고'], ['001', '검사', 'A', 'B', '합성', '확인']];
    const xml = rows.map((row, i) => '<row r="' + (i + 1) + '">' + row.map(value =>
      '<c t="inlineStr"><is><t>' + value + '</t></is></c>').join('') + '</row>').join('');
    const file = writeZip(new Map([
      ['xl/workbook.xml', Buffer.from('<workbook xmlns:r="' + rel + '"><sheets><sheet r:id="a" name="합성"/></sheets></workbook>')],
      ['xl/_rels/workbook.xml.rels', Buffer.from('<Relationships><Relationship Id="a" Type="' + rel + '/worksheet" Target="worksheets/sheet1.xml"/></Relationships>')],
      ['xl/worksheets/sheet1.xml', Buffer.from('<worksheet><sheetData>' + xml + '</sheetData></worksheet>')],
    ]));
    await dialog.locator('input[type=file]').setInputFiles({name:'합성.xlsx', buffer:Buffer.from(file),
      mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
    for (const [i, field] of ['code','name','tool','ppid','owner','note'].entries()) {
      await expect(dialog.locator('[data-column=' + field + ']')).toHaveValue(String(i));
    }
    const product = dialog.locator('[data-product]');
    await expect(product).toBeFocused();
    const code = dialog.locator('[data-column=code]');
    await code.focus();
    await code.selectOption('');
    await expect(code).toBeFocused();
    await expect(code.locator('..').getByRole('alert')).toContainText('Step');
    await code.selectOption('0');
    await expect(product).toBeFocused();
    await expect(product).toHaveAttribute('aria-invalid', 'true');
    await expect(product.locator('..').getByRole('alert')).toContainText('제품');
    await product.fill('합성 제품');
    await product.press('Tab');
    await expect(dialog.locator('[data-apply]')).toHaveText('1개 반영');
    await expect(dialog.locator('[data-apply]')).toBeEnabled();
    await dialog.getByText('취소', {exact:true}).click();
    await empty.getByText('빈 제품 만들기').click();
    await dialog.getByLabel('제품 이름').fill('합성 빈 제품');
    await dialog.getByRole('button', {name:'만들기'}).click();
    await expect(main(p).locator('.mi-plan h1')).toHaveText('합성 빈 제품');
    await expect(main(p).locator('.mi-plan [data-step]')).toHaveCount(0);
    await open(p, 'evaluation');
    await expect(main(p).locator('.mi-eval-page')).toBeVisible();
  });
});

test('D8 Structure selects before renaming and respects F2 and Enter', async ({}, info) => {
  await desktop(info, async p => {
    await open(p, 'structure');
    const view = main(p).locator('.mi-structure');
    await escapeFilter(view.locator('[data-board-search]'), view.locator('.st'), 'T-0509');
    const row = view.locator('.str:not(.sel)').first();
    const id = await row.getAttribute('data-issue');
    const chosen = view.locator('[data-issue="' + id + '"]');
    const title = chosen.locator('.mi-structure-title');
    await title.click();
    await expect(chosen).toHaveClass(/\bsel\b/);
    await expect(view.locator('.st')).toBeFocused();
    for (const key of ['F2', 'Enter', 'click']) {
      if (key === 'click') await title.click();
      else await p.keyboard.press(key);
      await expect(chosen.locator('[data-title-input]')).toBeFocused();
      await p.keyboard.press('Escape');
      await expect(view.locator('.st')).toBeFocused();
    }
  });
});
