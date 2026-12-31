import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { copyExcelRange, excelTableFromPaste, EXCEL_RANGE_TYPE, readExcelTable, serializeExcelTable } from '../src/core/markdown/excel/excel-table-block.js';
import { planPaste } from '../src/core/markdown/excel/paste-doc.js';
import { parseNoteTable } from '../src/core/markdown/excel/note-table-model.js';
import { rangeToHtml, rangeToTsv } from '../src/core/markdown/excel/note-table-range.js';
import { mountNoteExcel } from '../src/editor/excel/note-excel.js';
import { clipboardMarkdown, tableSelectionHtml, pasteTableSource } from '../src/editor/paste';
import { readDocument, rowSource } from '../src/core/markdown/serialize';

function read(html: string) {
  const plan = planPaste({ html, keepSingleExcelCell: true });
  assert.equal(plan?.kind, 'table');
  const { block } = plan;
  const table = excelTableFromPaste(block, { id: 'sheet', rowIds: block.rows.map((_, i) => 'r' + i),
    columnIds: Array.from({ length: block.cols }, (_, i) => 'c' + i) });
  assert.ok(table);
  return table;
}

const sample = String.raw`<html xmlns:x="urn:schemas-microsoft-com:office:excel"><body>
<table style='mso-displayed-decimal-separator:"\.";mso-displayed-thousand-separator:"\,"'>
<col width="72" style="width:54pt"><col width="125"><col style="width:88px"><col width="90">
<tr style="height:20pt"><td rowspan="2" colspan="2" x:str style='font-family:"맑은 고딕", monospace;font-size:12pt;
color:#123456;font-weight:700;font-style:italic;text-decoration:underline line-through;text-underline-style:double-accounting;
background-color:#FFEEDD;mso-pattern:#ABCDEF thin-diag-cross;border-top:1pt solid red;border-bottom:3pt double black;
border-left:1px dashed blue;border-right:.5pt dot-dash #123456;text-align:center;vertical-align:middle;
text-indent:9pt;white-space:normal;mso-rotate:30;mso-number-format:"\@"'>제목<br>둘째 줄</td>
<td x:num="1234.5" style='mso-number-format:"\#\,\#\#0\.00";mso-text-control:shrinktofit'>1,234.50</td>
<td x:num="0.125" style='mso-number-format:"0\.0%"'>12.5%</td></tr>
<tr height="25"><td x:num="45292" style='mso-number-format:"yyyy-mm-dd"'>2024-01-01</td>
<td x:str="00123" style='mso-number-format:"\@"'>00123</td></tr>
<tr><td x:str style='mso-number-format:"\@"'><b>두껍게</b><br><i>기울임</i><sup>2</sup><u>밑줄</u></td>
<td x:str style='mso-number-format:"\@"'>&lt;script&gt; &amp; "인용"</td>
<td x:str style='mso-number-format:"\@"'>=A1+1</td>
<td x:str style='mso-number-format:"\@"'>12345678901234567890</td></tr></table></body></html>`;
const model = read(sample);
const full = { r0: 0, r1: 2, c0: 0, c1: 3 };

// Excel halves pixel sizes on a 200% display, so copies carry the same sizes in points.
const sized = (value: any): any => JSON.parse(JSON.stringify(value), (key, size) =>
  /^(?:width|height|c\d+)$/.test(key) && typeof size === 'string' && /^[\d.]+(?:px)?$/.test(size) ? parseFloat(size) * 0.75 + 'pt' : size);

test('Excel HTML preserves raw and shown values, geometry, formats and rich runs', () => {
  const stored = readExcelTable(serializeExcelTable(model), model.id);
  const { html } = copyExcelRange(stored, full);
  assert.match(html, /<col width="72"/);
  assert.match(html, /<br style="mso-data-placement:same-cell">/);
  assert.match(html, /text-decoration:underline">밑줄/);
  assert.doesNotMatch(html, /<script|x:fmla|<a\s|var\(--/i);
  assert.deepEqual(sized(read(html)), sized(model));
  assert.doesNotMatch(html, /(?:width|height):[\d.]+px/);
  if (process.env.MI_EXCEL_HTML) writeFileSync('dist/test/excel-copy.html', html);
});

test('existing Office clipboard fixture retains its dimensions, borders and percentage formats', () => {
  const fixture = read(readFileSync('test/fixtures/office/excel-range.html', 'utf8').split(/(?=<html )/).at(-1)!);
  const result = copyExcelRange(fixture, { r0: 0, r1: 4, c0: 0, c1: 2 });
  assert.deepEqual(read(result.html), fixture);
  assert.doesNotMatch(result.html, /<link|file:/i);
});

test('offset range and merged anchor use local coordinates and omit covered cells only', () => {
  const part = copyExcelRange(model, { r0: 1, r1: 2, c0: 2, c1: 3 });
  assert.equal(part.text, '2024-01-01\t00123\r\n=A1+1\t12345678901234567890');
  const grid = read(part.html);
  assert.deepEqual(grid.columnWidths, { c0: '66pt', c1: '67.5pt' });
  assert.deepEqual(grid.rows.map(row => row.cells), model.rows.slice(1).map(row => row.cells.slice(2)));
  const merge = copyExcelRange(model, { r0: 0, r1: 1, c0: 0, c1: 1 });
  assert.equal(merge.html.match(/<td\b/g)?.length, 1);
  assert.deepEqual(read(merge.html).rows[0].cells[0], model.rows[0].cells[0]);
  assert.equal(copyExcelRange(model, { r0: 1, r1: 1, c0: 0, c1: 1 }), null);
});

test('untrusted formats cannot inject CSS or HTML, text cannot become a formula', () => {
  const table = structuredClone(model);
  table.numberSeparators.decimal = 'x;background:url(bad)';
  table.rows[2].cells = ['=1+1', '+2', '-3', '@x'].map(displayText => ({
    displayText, value: { type: 'text', raw: displayText }, numberFormat: 'General',
  }));
  table.rows[0].cells[2].numberFormat = '0;behavior:url(bad);" onload="bad';
  table.rows[0].cells[2].styles['font-family'] = '"font\n;background:url(bad);"';
  const html = copyExcelRange(table, full).html;
  assert.doesNotMatch(html, /url\(|onload|x:fmla/i);
  for (const cell of read(html).rows[2].cells) assert.equal(cell.numberFormat, String.raw`"\@"`);
});

const plain = '| 항목 | 값 |\n| --- | ---: |\n| **가**<br>나 | =1+1 |';
test('plain table retains rich markup, alignment, safe text and TSV', () => {
  const table = parseNoteTable(plain);
  const range = { r0: 0, r1: 1, c0: 0, c1: 1 };
  assert.equal(rangeToTsv(table, range), '항목\t값\r\n"가\n나"\t=1+1');
  const html = rangeToHtml(table, range);
  assert.match(html, /<b>가<\/b><br style="mso-data-placement:same-cell">나/);
  assert.match(html, /text-align:right/);
  assert.match(html, /mso-number-format:&quot;\\@&quot;/);
});

test('whole table selection preserves MI and native Markdown source, skips unsupported blocks', () => {
  const source = serializeExcelTable(model) + '\n\n' + plain;
  const render = (src: string) => {
    const rows = readDocument(src).rows;
    return tableSelectionHtml(rows, rows.map(rowSource));
  };
  const html = render(source)!;
  assert.equal(html.match(/<table\b/g)?.length, 2);
  assert.match(render('간단 <내용>\n\n' + plain)!, /간단 &lt;내용&gt;/);
  const mixed = render('**강조**\n\n' + plain)!;
  assert.match(mixed, /<b>강조<\/b>/);
  assert.match(mixed, /<table\b/);
  assert.equal(render('~~~mi-excel-chart\n{}\n~~~'), undefined);
  assert.equal(render('~~~mi-excel-table\n{}\n~~~'), undefined);
  const types = { 'text/html': html, 'text/plain': source, 'application/x-mi-lines': source };
  const data = { getData: key => types[key] || '' };
  assert.equal(clipboardMarkdown(null, data, true), source);
  let inserted = '';
  const event = { clipboardData: data, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  pasteTableSource(event, { replaceSelection: value => { inserted = value; } });
  assert.equal(event.defaultPrevented, true);
  assert.equal(inserted, source);
  event.defaultPrevented = false;
  types['application/x-mi-lines'] = '';
  assert.equal(clipboardMarkdown(null, data, true), source);
  types['text/plain'] = 'unrelated';
  pasteTableSource(event, { replaceSelection: assert.fail });
  assert.equal(event.defaultPrevented, false);
  types['text/html'] = '<table><tr><td>external</td></tr></table>';
  pasteTableSource(event, { replaceSelection: assert.fail });
  assert.equal(event.defaultPrevented, false);
});

test('blank coordinates stay in place, and rich whitespace and raw attributes are escaped', () => {
  const table = read('<table><tr><td x:str="a&quot;&amp;&lt;b" style=\'mso-number-format:"\\@"\'>'
    + '<span style="white-space:pre-wrap">  앞  뒤 </span></td><td></td><td x:num="42" x:fmla="=R1C1">42</td></tr></table>');
  table.rows[0].cells[1] = null;
  const { html } = copyExcelRange(table, { r0: 0, r1: 0, c0: 0, c1: 2 });
  assert.doesNotMatch(html, /x:fmla|R1C1/);
  const output = read(html).rows[0].cells;
  assert.equal(output[0].displayText, '  앞  뒤 ');
  assert.equal(output[0].value.raw, 'a"&<b');
  assert.equal(output[1].displayText, '');
  assert.deepEqual(output[2].value, { type: 'number', raw: '42' });
});

test('grid cut publishes HTML before clearing and undo restores the exact source', () => {
  const before = serializeExcelTable(model);
  let current = model;
  const handlers = {};
  const cell = { dataset: { excelRow: 'r0', excelColumn: 'c0', excelX: '0' }, rowSpan: 2, colSpan: 2,
    parentElement: { rowIndex: 0, cells: [] }, closest: () => cell, matches: () => true, focus() {},
    style: {}, replaceChildren() {}, childNodes: [], querySelectorAll: () => [] };
  const grid = { querySelector: () => cell, setAttribute() {} };
  const block = { _source: before, dataset: { excelId: model.id }, hasAttribute: () => true,
    querySelector: () => grid, ownerDocument: { createElement: () => ({ content: grid }) },
    addEventListener: (name, handler) => { handlers[name] = handler; } };
  const messages = [];
  mountNoteExcel(block, { current: () => current, update: table => { current = table; },
    changed() {}, registerContext() {}, toast: message => messages.push(message) });
  handlers.cut({ target: cell, type: 'cut', preventDefault() {}, stopPropagation() {},
    clipboardData: { setData(key) { if (key === 'text/html') throw Error('denied'); } } });
  assert.equal(messages.length, 1);
  assert.equal(block._source, before);
  assert.equal(block._tableHistory.canUndo(), false);
  const data = new Map();
  handlers.cut({ target: cell, type: 'cut', preventDefault() {}, stopPropagation() {},
    clipboardData: { setData(key, value) { assert.equal(block._source, before); data.set(key, value); } } });
  assert.ok(data.has(EXCEL_RANGE_TYPE));
  assert.equal(read(data.get('text/html')).rows[0].cells[0].displayText, '제목\n둘째 줄');
  assert.equal(current.rows[0].cells[0].displayText, '');
  block._tableHistory.undo();
  assert.equal(block._source, before);
});

test('copy 5,000 formatted cells in under 200 ms', t => {
  const columns = Array.from({ length: 20 }, (_, i) => 'c' + i);
  const rows = Array.from({ length: 250 }, (_, i) => ({ id: 'r' + i, cells: columns.map(() => model.rows[0].cells[2]) }));
  const start = performance.now();
  const { html } = copyExcelRange({ version: 1, id: 'large', columns, rows }, { r0: 0, r1: 249, c0: 0, c1: 19 });
  const elapsed = performance.now() - start;
  t.diagnostic(elapsed.toFixed(1) + ' ms');
  assert.equal(html.match(/<td\b/g)?.length, 5000);
  assert.ok(elapsed < 200);
});
