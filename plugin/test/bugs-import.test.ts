import assert from 'node:assert/strict';
import test from 'node:test';
import { parseTsv } from '../src/import/clipboard';
import { guessColumns } from '../src/import/headers';
import { blankStep, mapRows, previewImport } from '../src/import/mapping';
import { excelDate, parseXlsx, type Sheet } from '../src/import/xlsx';
import { writeZip } from '../src/import/zip';

const incoming = (sheet: Sheet) => mapRows(sheet, 0, guessColumns(sheet.rows[0]), '합성', 'all-mi');
const original = { ...blankStep('S-000001', '01', 'mi'), note: '직접 입력', next_lot: '2026-01-01' };

// Supply only the XML DOM surface consumed by parseXlsx. Node has no DOMParser.
function element(localName: string, attrs: Record<string, string> = {}, ...children: unknown[]) {
  return { localName, attrs, children, textContent: '', attributes: [] as unknown[] };
}
function value(textContent: string, tag = 'v') {
  return { ...element(tag), textContent };
}
async function workbook(...cells: ReturnType<typeof element>[]) {
  const sheet = element('sheet', { name: 'A' });
  sheet.attributes.push({ localName: 'id', namespaceURI: 'rel', value: 'r1' });
  const parts = {
    'xl/workbook.xml': element('workbook', {}, element('sheets', {}, sheet)),
    'xl/_rels/workbook.xml.rels': element('Relationships', {},
      element('Relationship', { Id: 'r1', Type: 'rel/worksheet', Target: 'sheet.xml' })),
    'xl/sharedStrings.xml': element('sst', {}, element('si', {}, element('r', {}, value('A_x000D_', 't')),
      element('r', {}, value('B_x005F_x0041_', 't')))),
    'xl/sheet.xml': element('worksheet', {}, element('sheetData', {},
      element('row', {}, element('c', { t: 'str' }, value('Step')), element('c', { t: 'str' }, value('메모'))),
      element('row', {}, element('c', { t: 'str' }, value('01')), ...cells.filter(c => c.localName === 'c')),
      ...cells.filter(c => c.localName === 'row')), ...cells.filter(c => c.localName === 'mergeCells')),
    'xl/styles.xml': element('styleSheet', {},
      element('numFmts', {}, element('numFmt', { numFmtId: '164', formatCode: '000000' })),
      element('cellXfs', {}, element('xf', {}), element('xf', { numFmtId: '164' }))),
  };
  const zip = writeZip(new Map(Object.entries(parts).map(([path, part]) => [path, new TextEncoder().encode(JSON.stringify(part))])));
  const parser = { parseFromString(source: string) {
    const documentElement = JSON.parse(source, (_, item) => item?.attrs
      ? { ...item, getAttribute: (key: string) => item.attrs[key] ?? null } : item);
    return { documentElement, getElementsByTagNameNS: () => [] };
  } } as unknown as DOMParser;
  return (await parseXlsx(zip, parser))[0];
}

for (const [name, cell] of [
  ['error', element('c', { t: 'e' }, value('#DIV/0!'))],
  ['uncached formula', element('c', {}, value('A2+1', 'f'), value(''))],
] as const) test('xlsx review ' + name, async () => {
  const result = previewImport(incoming(await workbook(cell)), [original]);
  assert.equal(result.rows[0].note, '직접 입력');
  assert.equal(result.results[0].result, 'review');
});

test('xlsx cached formula keeps digits', async () => {
  const sheet = await workbook(element('c', { t: 'str' }, value('A2', 'f'), value('001234567890123456789')));
  assert.equal(incoming(sheet)[0].patch.note, '001234567890123456789');
});

test('xlsx shared runs decode escapes once', async () => {
  const sheet = await workbook(element('c', { t: 's' }, value('0')));
  assert.equal(sheet.rows[1][1], 'A\rB_x0041_');
});

test('xlsx duplicate cell address', async () => {
  await assert.rejects(workbook(element('c', { r: 'A2' }, value('99'))), /주소/);
});

test('xlsx boolean text', async () => {
  assert.equal((await workbook(element('c', { t: 'b' }, value('true')))).rows[1][1], 'TRUE');
});

test('import unnamed and trailing columns', () => {
  const rows = [['Step', '', '중복', '중복'], ['01', '첫값', '둘째', '셋째', '끝값']];
  const [row] = incoming({ rows, name: 'A', rowNumbers: [1, 2] });
  assert.equal(row.patch.import_extra, '2열: 첫값\n중복: 둘째\n중복: 셋째\n5열: 끝값');
});

test('import quoted empty record', () => {
  assert.deepEqual(parseTsv('A\r\n""'), [['A'], ['']]);
});

test('import malformed closing quote', () => {
  assert.deepEqual(parseTsv('01\t"first"second\tX'), [['01', '"first"second', 'X']]);
});

test('import keeps a row whose only broken cell is in an unused column', () => {
  const rows = [['Step', '메모', '조회'], ['01', '새 메모', ''], ['', '', '']];
  const result = previewImport(incoming({ rows, name: 'A', rowNumbers: [1, 2, 3], errors: { 1: [2], 2: [2] } }), [original]);
  assert.equal(result.rows[0].note, '새 메모');
  assert.equal(result.results.length, 1);
});

test('import reads dates with a clock time', () => {
  for (const time of ['오전 10:30', '오후 3:05:00', '3:05 PM', '10:30']) assert.equal(excelDate('2026-02-03 ' + time), '2026-02-03');
});

test('import rejects non-time date suffix', () => {
  const rows = [['Step', '다음 Lot'], ['01', '2026-02-03 보류']];
  const result = previewImport(incoming({ rows, name: 'A', rowNumbers: [1, 2] }), [original]);
  assert.equal(result.rows[0].next_lot, original.next_lot);
  assert.equal(result.results[0].result, 'review');
});

import { parsePlanRows, parsePlanTable } from '../src/core/plan/table';
import { inspectExcelTableBlock, replaceExcelTable, serializeExcelTable } from '../src/core/markdown/excel/excel-table-block.js';
import { parseTable, parseMosTime, waferKey, parseWaferSpec, resolveColumns, DEFAULT_MAPPING } from '../src/core/eval/eval-mos-paste-model.js';
import { exportXlsx } from '../src/core/eval/evalExport';
import { readZip } from '../src/import/zip';

test('import broken product carry', () => {
  const rows = [['제품', 'Step', '메모'], ['A', '00', '유지'], ['', '02', '오류'], ['', '01', '다른 제품'], ['B', '03', '정상']];
  const mapped = incoming({ rows, name: 'X', rowNumbers: [1, 2, 3, 4, 5], errors: { 2: [0] } });
  assert.equal(previewImport(mapped.filter(r => r.product === 'A'), [original]).rows.find(r => r.code === '01')?.note, original.note);
  assert.equal(mapped[3].problem, undefined);
});

test('import group cannot duplicate a Step code', () => {
  const rows = [['Step', 'group'], ['02', '01']];
  const result = previewImport(incoming({ rows, name: 'A', rowNumbers: [1, 2] }), [original]);
  assert.equal(result.rows.filter(row => row.code === '01').length, 1);
  assert.equal(result.counts.review, 1);
});

test('import ambiguous group name', () => {
  const rows = [['Step', 'group'], ['01', '공통']];
  const groups = ['10', '20'].map(code => ({ ...blankStep('S-' + code, code, 'proc'), name: '공통' }));
  const result = previewImport(incoming({ rows, name: 'A', rowNumbers: [1, 2] }), [groups[0], original, groups[1]]);
  assert.equal(result.counts.review, 1);
  assert.equal(result.rows[1].id, original.id);
});

test('plan blank keys', () => {
  assert.throws(() => parsePlanRows(['id', 'kind', '  '], [['S-1', 'mi', 'keep']]));
});
test('plan blank id', () => {
  assert.throws(() => parsePlanRows(['id', 'kind'], [[' ', 'mi']]));
});
test('plan detached step', () => {
  assert.throws(() => parsePlanTable('| id | kind | note |\n| --- | --- | --- |\nS-1 | mi | first |\n| S-2 | mi | second |'));
});
test('plan canonical escapes', () => {
  const source = '| id | kind | note |\r\n| --- | --- | --- |\r\n| S-1 | mi | A\\\\\\|B<br>\\<br> |\r\n\r\n메모\r\n';
  assert.equal(parsePlanTable(source).rows[0].note, 'A\\|B\n<br>');
});

const table = { version: 1, id: 'T', columns: ['C'], rows: [{ id: 'R', cells: [{ displayText: '0.5%', value: { type: 'number', raw: '0.005' } }] }] };
test('excel duplicate JSON member', () => {
  const src = serializeExcelTable(table).replace('"rows":', '"rows":[{"id":"old","cells":[{"displayText":"lost"}]}],"rows":');
  assert.equal(replaceExcelTable(src, 'T', table), null);
  assert.equal(inspectExcelTableBlock({ kind: 'code', src })?.table, null);
});
test('excel indented duplicate id', () => {
  const src = serializeExcelTable(table);
  assert.equal(replaceExcelTable(src + '\n\n  ' + src, 'T', table), null);
});

test('MOS quoted multiline', () => {
  const result = parseTable('Lot\t메모\r\n01\t"one\r\n02\t""two"""\r\n03\tlast');
  assert.deepEqual(result.rows, [{ line: 2, cells: ['01', 'one\r\n02\t"two"'] }, { line: 4, cells: ['03', 'last'] }]);
});
test('MOS incomplete quote', () => {
  assert.match(parseTable('Lot\tStage\n01\t"측정').error, /따옴표/);
});
test('MOS duplicate wafer header', () => {
  const columns = resolveColumns(['Lot', 'EQP', 'Stage', 'Wafer', 'Wafer'], DEFAULT_MAPPING);
  assert.ok(columns.duplicate.includes('wafer'));
});
test('MOS long wafer identity', () => {
  assert.equal(waferKey('W009007199254740993'), '9007199254740993');
});
test('MOS invalid time', () => {
  assert.equal(parseMosTime('2026-02-03T11:35:00+99:99'), null);
});
test('MOS unsafe range', () => {
  const range = '9007199254740994-9007199254740994';
  assert.deepEqual(parseWaferSpec(range, new Set(['9007199254740994'])).bad, [range]);
});
test('evaluation export literal escapes', async () => {
  const bytes = exportXlsx({ evaluation: { name: '표_x0041_', fields: [], stages: [] }, lots: [], equipment: [], cells: [] } as any);
  const sheet = new TextDecoder().decode((await readZip(bytes)).get('xl/worksheets/sheet1.xml'));
  assert.ok(sheet.includes('표_x005F_x0041_'));
});

import { buildPack, packWrites, previewPack, unpack } from '../src/pack/pack';
import { cellSource, cellText, parseNoteTable } from '../src/core/markdown/excel/note-table-model.js';
import { tsvToBlock, tableBlockToSource } from '../src/core/markdown/excel/paste-html.js';
import { cellPlain } from '../src/core/markdown/excel/note-table-range.js';

test('import quoted note boundaries', () => {
  const rows = parseTsv('Step\t메모\r\n01\t"\nA\t|\\B\n"');
  assert.equal(incoming({ rows, name: 'A', rowNumbers: [1, 2] })[0].patch.note, '\nA\t|\\B\n');
});
test('MOS quoted CSV multiline', () => {
  const data = parseTable('Lot,Stage,메모\n01,측정,"a\nb"\n02,검증,c');
  assert.deepEqual(data.rows.map(r => r.cells), [['01', '측정', 'a\nb'], ['02', '검증', 'c']]);
});
test('MOS trailing blank cells are harmless', () => {
  assert.equal(parseTable('Lot\tEQP\tStage\nA\tB\t검사\t\t').error, '');
});
test('MOS short row cannot mean all wafers', () => {
  const result = parseTable('Lot\tEQP\tStage\tWafer\nA\tB\t검사');
  assert.ok(result.error);
});
test('excel long cell still readable', () => {
  const src = serializeExcelTable({ ...table, rows: [{ id: 'R', cells: [{ displayText: 'a'.repeat(1024 * 1024), value: null }] }] });
  assert.equal(inspectExcelTableBlock({ kind: 'code', src })?.table?.id, 'T');
});
test('note pipes and backslashes', () => {
  for (const raw of ['a|b', 'a\\|b', 'a\\\\|b', '<br>', '\\<br>', 'A\nB\tC', '\\\\folder\\end']) {
    assert.equal(cellText(cellSource(raw)), raw);
    const doc = tableBlockToSource(tsvToBlock('메모\t분류\n"' + raw + '"\tx'));
    assert.equal(cellPlain(parseNoteTable(doc).rows[1].cells[0]), raw);
  }
});

import { insertTableColumns, deleteTableRows, writeNoteTable } from '../src/core/markdown/excel/note-table-model.js';
test('note surplus column insert', () => {
  const t = parseNoteTable('| A | B |\n| --- | --- |\n| x | y | keep |');
  insertTableColumns(t, 1);
  assert.ok(writeNoteTable(t).includes('keep'));
});
test('note surplus header promotion', () => {
  const t = parseNoteTable('| A | B |\n| --- | --- |\n| x | y | keep |');
  deleteTableRows(t, 0);
  const next = parseNoteTable(writeNoteTable(t));
  assert.equal(next?.rows[0].cells[2], 'keep');
});
for (const raw of ['a\\\\b', 'a\\\\\\b', '\\\\folder\\end', '\\\\|', 'a\\\\\\\\|b', '\\<br>']) {
  test('note literal ' + raw, () => {
    const doc = tableBlockToSource(tsvToBlock('메모\t분류\n"' + raw + '"\tx'));
    assert.equal(cellPlain(parseNoteTable(doc).rows[1].cells[0]), raw);
  });
}

import { toggleTableHeader } from '../src/core/markdown/excel/note-table-model.js';
test('note surplus header toggle', () => {
  const t = parseNoteTable('|  |  |\n| --- | --- |\n| x | y | keep |');
  toggleTableHeader(t);
  assert.equal(parseNoteTable(writeNoteTable(t))?.rows[0].cells[2], 'keep');
});
test('import formatted extra identifiers', () => {
  const rows = [['Step', '설비', '기타'], ['01', '123', '45']];
  const [row] = incoming({ rows, name: 'A', rowNumbers: [1, 2], display: { 1: ['01', '00123', '00045'] } });
  assert.deepEqual([row.patch.tool, row.patch.import_extra], ['00123', '기타: 00045']);
});
test('xlsx duplicate physical row', async () => {
  const cell = element('c', { r: 'B1' }, value('99'));
  await assert.rejects(workbook(cell), /주소/);
});
test('excel duplicate nested member', () => {
  const src = serializeExcelTable(table).replace('"displayText":', '"displayText":"old","displayText":');
  assert.equal(inspectExcelTableBlock({ kind: 'code', src })?.table, null);
});
test('excel escaped quotes and braces roundtrip', () => {
  const src = serializeExcelTable({ ...table, rows: [{ id: 'R', cells: [{ displayText: '{"key":"a"}\\|', value: null }] }] }, '\r\n');
  assert.equal(serializeExcelTable(inspectExcelTableBlock({ kind: 'code', src })?.table, '\r\n'), src);
});

test('xlsx merged continuation protects local note', async () => {
  const sheet = await workbook(element('c', { t: 'str' }, value('묶음')),
    element('row', { r: '3' }, element('c', { t: 'str' }, value('02'))),
    element('mergeCells', {}, element('mergeCell', { ref: 'B2:B3' })));
  const second = { ...original, id: 'S-000002', code: '02' };
  assert.equal(previewImport(incoming(sheet), [original, second]).rows[1].note, '직접 입력');
});
test('xlsx hidden row and cached identifier mask', async () => {
  const sheet = await workbook(element('c', { s: '1' }, value('A2', 'f'), value('23')),
    element('row', { r: '3', hidden: '1' }, element('c', {}, value('99'))));
  assert.deepEqual(sheet.rowNumbers, [1, 2]);
  assert.equal(sheet.display?.[1][1], '000023');
});
test('xlsx exponential integer mask', async () => {
  const sheet = await workbook(element('c', { s: '1' }, value('1.23E+2')));
  assert.equal(sheet.display?.[1][1], '000123');
});
test('xlsx repeated row number', async () => {
  await assert.rejects(workbook(element('row', { r: '2' }, element('c', {}, value('99')))), /행 번호/);
});
test('xlsx missing boolean cache', async () => {
  const sheet = await workbook(element('c', { t: 'b' }, value('A2', 'f')));
  assert.equal(previewImport(incoming(sheet), [original]).rows[0].note, original.note);
});

import { parseClipboard } from '../src/import/clipboard';
test('clipboard merged continuation protects local note', () => {
  const cell = (textContent: string, rowSpan = 1) => ({ textContent, rowSpan, colSpan: 1, querySelectorAll: () => [] });
  const rows = [{ cells: [cell('Step'), cell('메모')] }, { cells: [cell('01'), cell('묶음', 2)] }, { cells: [cell('02')] }];
  const content = { querySelector: () => ({ rows }), querySelectorAll: () => [] };
  const document = { createElement: () => ({ content }) } as unknown as Document;
  const sheet = parseClipboard('<table>', '', 'A', document);
  const second = { ...original, id: 'S-000002', code: '02' };
  assert.equal(previewImport(incoming(sheet), [original, second]).rows[1].note, '직접 입력');
});

import { buildBoard } from '../src/core/eval/eval-board-model.js';
import { planPaste, buildMoves } from '../src/core/eval/eval-mos-paste-model.js';
for (const field of ['lot', 'equipment', 'wafer', 'stage']) test('MOS ambiguous ' + field, () => {
  const stages = [{ key: 's1', label: '검사' }];
  const equipment = [{ id: 1, name: 'E-1' }];
  const lots = [{ id: 1, lot_no: 'L-1', wafers: [{ id: 1, wafer_no: '01' }] }];
  if (field === 'lot') lots.push({ id: 2, lot_no: 'L1', wafers: [{ id: 2, wafer_no: '01' }] });
  if (field === 'equipment') equipment.push({ id: 2, name: 'E1' });
  if (field === 'wafer') lots[0].wafers.push({ id: 2, wafer_no: '1' });
  if (field === 'stage') stages.push({ key: 's2', label: '검 사' });
  const cells = equipment.flatMap(q => lots.flatMap(l => l.wafers.map(w => ({
    id: 10 * q.id + w.id, equipment_id: q.id, wafer_id: w.id, stage_key: null, excluded: false,
  }))));
  const board = buildBoard({ evaluation: { fields: [], stages }, equipment, lots, cells });
  const preview = planPaste(board, parseTable('Lot\tEQP\tStage\tWafer\nL-1\tE-1\t검사\t01'), DEFAULT_MAPPING);
  assert.deepEqual(buildMoves(preview), []);
  assert.ok(preview.error || preview.rows[0].error);
});
test('MOS descending range', () => {
  assert.deepEqual(parseWaferSpec('2-1', new Set(['21'])).bad, ['2-1']);
});

test('excel indented table remains opaque', () => {
  const src = serializeExcelTable(table).split('\n').map(line => '  ' + line).join('\n');
  assert.equal(replaceExcelTable('- 예시\n' + src, 'T', table), null);
});
