import type { Page, TestInfo } from '../plugin/node_modules/@playwright/test/index.js';
import { ribbonCommands, tableCommands, type RibbonId } from '../plugin/src/core/ribbon';
import type { Chart, Table } from '../plugin/src/editor/excel/bridge.js';
import { expect, test } from './harness';
import { changed, command, desktop, focusText, main, openNote, readNote, ribbon, tab } from './auroraHarness';

type StoredTable = Table & { columnWidths?: Record<string, string> };
const tables = (text: string): StoredTable[] =>
  Array.from(text.matchAll(/^```mi-excel-table\r?\n([\s\S]*?)\r?\n```\r?$/gm), m => JSON.parse(m[1]));
const sheet = (text: string) => tables(text).find(t => t.id === 't1')!;
const grid = (p: Page) => main(p).locator('[data-excel-id="t1"]');
const cell = (p: Page, row = 1, column = 1) => grid(p).locator('tr').nth(row).locator('td').nth(column);
const button = (p: Page, id: RibbonId) => ribbon(p).locator('button[data-cmd="' + id + '"]:visible');
const tableTab = (p: Page) => ribbon(p).locator('button[data-rp=table]');

async function selectCell(p: Page) {
  await cell(p).click();
  await expect(tableTab(p)).toBeVisible();
  await expect(tableTab(p)).toHaveAttribute('aria-selected', 'true');
  await expect(cell(p)).toBeFocused();
}

async function press(p: Page, id: RibbonId, value?: string) {
  const [label, key] = ribbonCommands[id];
  const pane = tableCommands.has(id) ? 'table' : id === 'table' || id === 'chart' ? 'insert' : 'home';
  await expect(ribbon(p).getByRole('tab', {selected:true})).toHaveAttribute('data-rp', pane);
  await expect(button(p, id)).toHaveAccessibleName(label);
  await expect(button(p, id)).toHaveAttribute('title', key ? label + ' ' + key : label);
  await command(p, id, value);
}

async function undo(p: Page, root: string, before: string) {
  await tab(p, 'home');
  await press(p, 'undo');
  await expect.poll(() => readNote(root)).toBe(before);
}

test('Aurora table · contextual tab, insert and delete rows and columns', async ({}, info: TestInfo) => {
  await desktop(info, async (p, root) => {
    await openNote(p);
    await expect(tableTab(p)).toBeHidden();
    await selectCell(p);
    const pane = ribbon(p).locator('[role=tabpanel][data-rp=table]');
    await expect(pane.locator('button:visible')).toHaveCount(15);
    expect(await pane.locator('button').evaluateAll(nodes => nodes.map(n => n.getAttribute('data-cmd')))).toEqual([...tableCommands]);
    await focusText(p);
    await expect(tableTab(p)).toBeHidden();
    await expect(ribbon(p).getByRole('tab', {name:'홈'})).toHaveAttribute('aria-selected', 'true');
    const before = await readNote(root);
    const original = sheet(before);
    for (const [id, index] of [['row-above',1], ['row-below',2], ['col-left',1], ['col-right',2]] as const) {
      await selectCell(p);
      await press(p, id);
      const saved = sheet(await changed(p, root, before));
      if (id.startsWith('row')) {
        const [inserted] = saved.rows.splice(index, 1);
        expect(inserted.cells).toEqual([null, null, null, null]);
        expect(original.rows.map(r => r.id)).not.toContain(inserted.id);
        await expect(grid(p).locator('tr')).toHaveCount(5);
      } else {
        const [inserted] = saved.columns.splice(index, 1);
        expect(original.columns).not.toContain(inserted);
        for (const row of saved.rows) expect(row.cells.splice(index, 1)).toEqual([null]);
        await expect(grid(p).locator('col')).toHaveCount(5);
      }
      expect(saved).toEqual(original);
      await undo(p, root, before);
    }
    for (const axis of ['row', 'column', 'table']) {
      await selectCell(p);
      await press(p, 'delete', axis);
      if (axis === 'table') await p.getByRole('dialog').getByRole('button', {name:'표 삭제'}).click();
      const after = await changed(p, root, before);
      if (axis === 'table') {
        expect(tables(after)).toHaveLength(0);
        await expect(grid(p)).toHaveCount(0);
      } else {
        const expected = sheet(before);
        if (axis === 'row') expected.rows.splice(1, 1);
        else {
          expected.columns.splice(1, 1);
          for (const row of expected.rows) row.cells.splice(1, 1);
        }
        expect(sheet(after)).toEqual(expected);
      }
      await undo(p, root, before);
      await expect(cell(p)).toHaveText('212');
    }
  });
});

test('Aurora table · alignment, wrap, header, fit, sort and sum', async ({}, info: TestInfo) => {
  await desktop(info, async (p, root) => {
    await openNote(p);
    const before = await readNote(root);
    const original = sheet(before);
    const pressed = async (id: RibbonId, active: boolean) =>
      expect(button(p, id)).toHaveAttribute('aria-pressed', String(active));
    await selectCell(p);
    expect(original.rows[1].cells[1]?.value?.type).toBe('number');
    await expect(cell(p)).toHaveCSS('text-align','right');
    await pressed('left', false);
    await pressed('right', true);
    let previous = before;
    const history: string[] = [];
    for (const align of ['left', 'center', 'right'] as const) {
      history.push(previous);
      await press(p, align);
      previous = await changed(p, root, previous);
      expect(sheet(previous).rows[1].cells[1]?.styles?.['text-align']).toBe(align);
      for (const id of ['left','center','right'] as const) await pressed(id, id === align);
    }
    for (const snapshot of history.reverse()) await undo(p, root, snapshot);
    await selectCell(p);
    expect(original.rows[1].cells[1]?.value?.type).toBe('number');
    await expect(cell(p)).toHaveCSS('text-align','right');
    await pressed('left', false);
    await pressed('right', true);
    await pressed('center', false);

    for (const id of ['wrap','header','fit','sort','sum'] as const) {
      await selectCell(p);
      if (id === 'wrap' || id === 'header') await pressed(id, false);
      await press(p, id, id === 'sort' ? 'asc' : undefined);
      const saved = sheet(await changed(p, root, before));
      if (id === 'wrap') {
        await pressed(id, true);
        expect(saved.rows[1].cells[1]?.styles?.['white-space']).toBe('pre-wrap');
        await cell(p, 1, 2).click();
        await pressed(id, false);
        await selectCell(p);
        await pressed(id, true);
      } else if (id === 'header') {
        await pressed(id, true);
        for (const c of saved.rows[0].cells) expect(c?.styles?.['font-weight']).toBe('bold');
        expect(saved.rows.slice(1)).toEqual(original.rows.slice(1));
      } else if (id === 'fit') {
        await expect(grid(p).locator('table')).toHaveAttribute('data-excel-fixed', '');
        expect(saved.columnWidths?.c2).toMatch(/^[1-9]\d*(?:\.\d+)?px$/);
        expect(saved.rows).toEqual(original.rows);
      } else if (id === 'sort') {
        expect(saved.rows).toEqual([original.rows[0], ...original.rows.slice(1).reverse()]);
        await expect(cell(p)).toHaveText('96');
        const ascending = await readNote(root);
        await press(p, 'sort', 'desc');
        expect(sheet(await changed(p, root, ascending))).toEqual(original);
        await undo(p, root, ascending);
      } else {
        expect(saved.rows.slice(0, -1)).toEqual(original.rows);
        expect(saved.rows.at(-1)?.cells).toEqual([null, {displayText:'492',value:{type:'number',raw:'492'}}, null, null]);
        await expect(cell(p, 4, 1)).toHaveText('492');
      }
      await undo(p, root, before);
      if (id === 'wrap' || id === 'header') {
        await selectCell(p);
        await pressed(id, false);
      }
    }
  });
});

test('Aurora insert · Excel table and contextual merge', async ({}, info: TestInfo) => {
  await desktop(info, async (p, root) => {
    await openNote(p);
    await focusText(p);
    const before = await readNote(root);
    await tab(p, 'insert');
    await expect(ribbon(p).getByRole('tab', {name:'삽입'})).toHaveAttribute('aria-selected', 'true');
    await press(p, 'table');
    const inserted = await changed(p, root, before);
    const all = tables(inserted);
    expect(all).toHaveLength(2);
    expect(sheet(inserted)).toEqual(sheet(before));
    const added = all.find(t => t.id !== 't1')!;
    expect(added.columns).toEqual(['c1','c2','c3']);
    expect(added.rows[0].cells.map(c => c?.displayText)).toEqual(['열 1','열 2','열 3']);
    expect(added.rows.slice(1).map(r => r.cells)).toEqual(Array(3).fill([null,null,null]));
    const fresh = main(p).locator('[data-excel-id="' + added.id + '"]');
    const first = fresh.locator('tr').nth(1).locator('td').first();
    await expect(first).toBeVisible();
    await undo(p, root, before);
    await expect(fresh).toHaveCount(0);
    await tab(p, 'home');
    await press(p, 'redo');
    await expect.poll(() => readNote(root)).toBe(inserted);
    await first.click();
    await p.keyboard.press('Shift+ArrowRight');
    await expect(fresh.locator('td[aria-selected=true]')).toHaveCount(2);
    await expect(button(p, 'merge')).toHaveAttribute('aria-pressed', 'false');
    await press(p, 'merge');
    const merged = tables(await changed(p, root, inserted)).find(t => t.id === added.id)!;
    expect(merged.rows[1].cells).toEqual([{displayText:'', value:null, rowSpan:1, colSpan:2},null,null]);
    await expect(first).toHaveAttribute('colspan', '2');
    await expect(button(p, 'merge')).toHaveAttribute('aria-pressed', 'true');
    await undo(p, root, inserted);
    await expect(fresh.locator('tr').nth(1).locator('td')).toHaveCount(3);
    await first.click();
    await expect(button(p, 'merge')).toHaveAttribute('aria-pressed', 'false');
    await undo(p, root, before);
    await expect(fresh).toHaveCount(0);
  });
});

test('Aurora table · chart from selection and from Insert', async ({}, info: TestInfo) => {
  await desktop(info, async (p, root) => {
    await openNote(p);
    const before = await readNote(root);
    for (const id of ['graph','chart'] as const) {
      const contextual = id === 'graph';
      if (contextual) {
        await cell(p, 0, 0).click();
        await p.keyboard.press('Shift+ArrowRight');
        await p.keyboard.press('Shift+ArrowDown');
        await p.keyboard.press('Shift+ArrowDown');
        await expect(grid(p).locator('td[aria-selected=true]')).toHaveCount(6);
      } else {
        await focusText(p);
        await tab(p, 'insert');
      }
      await press(p, id);
      const form = p.getByRole('dialog');
      await expect(form.locator('[name=table]')).toHaveValue('t1');
      const kind = contextual ? 'bar' : 'line';
      const rowIds = contextual ? ['r2','r3'] : ['r2','r3','r4'];
      const yColumnIds = contextual ? ['c2'] : ['c2','c3'];
      await expect(form.locator('[name=rows]')).toHaveValues(rowIds);
      if (!contextual) await form.locator('[name=y]').selectOption(yColumnIds);
      await expect(form.locator('[name=y]')).toHaveValues(yColumnIds);
      await form.locator('[name=kind]').selectOption(kind);
      await form.getByRole('button', {name:'적용'}).click();
      const after = await changed(p, root, before);
      const charts: Chart[] = Array.from(after.matchAll(/^```mi-excel-chart\r?\n([\s\S]*?)\r?\n```\r?$/gm), m => JSON.parse(m[1]));
      expect(charts).toEqual([{version:1, id:expect.any(String), kind, source:{
        tableId:'t1', headerRowId:'r1', rowIds, xColumnId:'c1', yColumnIds, xAxis:'category',
      }}]);
      expect(sheet(after)).toEqual(sheet(before));
      const chart = main(p).getByRole('img', {name:contextual ? '막대 차트' : '선 차트'});
      await expect(chart.locator(contextual ? 'rect' : 'circle')).toHaveCount(rowIds.length * yColumnIds.length);
      await undo(p, root, before);
      await expect(chart).toHaveCount(0);
    }
  });
});
