import assert from 'node:assert/strict';
import test from 'node:test';
import { parseTaskTokens } from '../src/core/journal/promote';
import { plainText, serializeInline, styledChars, type Style } from '../src/core/markdown/inline';
import { HIGHLIGHTS } from '../src/core/markdown/sanitize';
import { readDocument, rowSource } from '../src/core/markdown/serialize';
import { tableSelectionHtml } from '../src/editor/paste';
import { tableChoice } from '../src/import/dropTables';
import { parseXlsx } from '../src/import/xlsx';
import { writeZip } from '../src/import/zip';
import { NOTE, scenario } from './editor-bughunt-helper';

const el = (localName: string, attrs: Record<string, string> = {}, children: unknown[] = [], textContent = '') =>
  ({ localName, attrs, children, textContent, attributes: [{ localName: 'id', namespaceURI: 'rel', value: attrs.id }] });
const parser = { parseFromString(s: string) {
  return { documentElement: JSON.parse(s, (_, x) => x?.attrs ? { ...x, getAttribute: (key: string) => x.attrs[key] ?? null } : x),
    getElementsByTagNameNS: () => [] };
} } as unknown as DOMParser;
function book(rows: unknown[], extra: unknown[] = [], format = 'yyyy-mm-dd') {
  const parts = new Map<string, Uint8Array>();
  const put = (path: string, x: unknown) => parts.set('xl/' + path, new TextEncoder().encode(JSON.stringify(x)));
  put('workbook.xml', el('workbook', {}, [...extra, el('sheets', {}, [el('sheet', { name: '일정', id: 'r1' })])]));
  put('_rels/workbook.xml.rels', el('Relationships', {}, [
    el('Relationship', { Id: 'r1', Type: 'rel/worksheet', Target: 's.xml' }),
    el('Relationship', { Id: 'r2', Type: 'rel/styles', Target: 'styles.xml' })]));
  put('styles.xml', el('styleSheet', {}, [
    el('numFmts', {}, [el('numFmt', { numFmtId: '164', formatCode: format }), el('numFmt', { numFmtId: '165', formatCode: '0.0%' }),
      el('numFmt',{numFmtId:'166',formatCode:'0.0 %'}), el('numFmt',{numFmtId:'167',formatCode:'yyyy-mm-dd hh:mm:ss'}),
      el('numFmt',{numFmtId:'168',formatCode:'0 "days"'}), el('numFmt',{numFmtId:'169',formatCode:'#,##0.00 "days"'})]),
    el('cellXfs', {}, [el('xf', { numFmtId: '0' }), el('xf', { numFmtId: '164' }), el('xf', { numFmtId: '165' }), ...['14','20','22','9','10','46','999','166','167','168','169'].map(numFmtId => el('xf', { numFmtId }))])]));
  put('s.xml', el('worksheet', {}, [el('sheetData', {}, rows)]));
  return tableChoice('가상.xlsx', () => parseXlsx(writeZip(parts), parser));
}
const num = (value: string, s = '0') => el('c', { s }, [el('v', {}, [], value)]);
const shown = (text: string) => [...text.matchAll(/"displayText":\s*"([^"]*)"/g)].map(match => match[1]);

for (const [name, style] of [['yyyy-mm-dd', '1'], ['기본 날짜 형식', '3']])
  test('문제 1: Excel의 날짜 칸이 날짜로 들어간다 · ' + name, async () => {
    const { text } = await book([el('row', {}, [num('46386', style)])]) as { text: string };
    assert.equal(shown(text)[0], '2026-12-30');
  });
test('문제 1: 백분율 칸이 보이던 값으로 들어간다', async () => {
  const { text } = await book([el('row', {}, [num('0.125', '2')])]) as { text: string };
  assert.equal(shown(text)[0], '12.5%');
});

test('문제 2: 보호를 켜지 않은 통합 문서는 표로 넣을 수 있다', async () => {
  const result = await book([el('row', {}, [num('1')])], [el('workbookProtection')]) as { text?: string; reason?: string };
  assert.ok(result.text, result.reason);
});
test('대조: 구조를 잠근 통합 문서는 거절한다', async () => {
  const result = await book([el('row', {}, [num('1')])], [el('workbookProtection', { lockStructure: '1' })]) as { reason?: string };
  assert.match(result.reason!, /보호/);
});

for (const text of ['다음주 금요일까지 정리', '다음 주 금요일까지 정리'])
  test('문제 3: "' + text + '"를 이번 주 금요일로 읽지 않는다', () => {
    assert.deepEqual(parseTaskTokens(text, '2026-12-31'), { title: '정리', due: '2027-01-08' });
  });
test('문제 3: "지난 금요일까지"를 앞으로 올 금요일로 읽지 않는다', () => {
  assert.deepEqual(parseTaskTokens('지난 금요일까지 한 일', '2026-12-31'), { title: '지난 금요일까지 한 일' });
});
test('대조: "금요일까지"는 다가오는 금요일이다', () => {
  assert.deepEqual(parseTaskTokens('자료 금요일까지 정리', '2026-12-31'), { title: '자료 정리', due: '2027-01-01' });
});

const paint = (source: string, style: Partial<Style>, from = 0, to = Infinity) =>
  serializeInline(styledChars(source).map((char, i) => i < from || i >= to ? char : { ...char, style: { ...char.style, ...style } }));
for (const [source, style, name, to] of [
  ['a==b 비교 **글**', { highlight: HIGHLIGHTS[0] }, '형광펜', Infinity],
  ['~금 까지 **회의**', { strike: true }, '취소선', Infinity],
  ['오후 3~', { strike: true }, '취소선', Infinity],
  ['뒤**굵게**\\*\\*굵은\\*\\*글', { bold: true }, '굵은 표시', 6],
] as const)
  test('문제 4: "' + source + '"에 ' + name + '을 칠해도 글자가 그대로다', () => {
    const saved = paint(source, style, 0, to);
    const key = Object.keys(style)[0] as keyof Style;
    const off = paint(saved, { [key]: key === 'highlight' ? '' : false }, 0, to);
    assert.ok(styledChars(saved).slice(0,to).every(c => /\s/.test(c.ch) || c.style[key]));
    assert.ok(styledChars(off).slice(0,to).every(c => !c.style[key]));
    assert.equal(plainText(off), plainText(source));
    assert.equal(plainText(saved), plainText(source), '저장된 글: ' + saved);
  });
test('대조: 서식이 섞인 보통 줄에 형광펜을 칠한다', () => {
  assert.equal(plainText(paint('문단 **굵게**하나 *기울임*', { highlight: HIGHLIGHTS[0] })), '문단 굵게하나 기울임');
});

const TABLE = ['```mi-excel-table', JSON.stringify({ version: 1, id: '11111111-1111-4111-8111-111111111111', columns: ['c1'],
  rows: [{ id: 'r1', cells: [{ displayText: '가상', value: null }] }] }, null, 2), '```'].join('\n');
scenario('문제 5: 복사해 붙인 Excel 표와 원래 표가 모두 표로 보인다', NOTE, '앞\n' + TABLE + '\n뒤\n', async e => {
  await e.row('뒤', 'End'); await e.keys('Enter');
  const errors: string[] = [];
  e.p.on('pageerror', error => errors.push(error.message));
  const before = await e.file();
  const count = () => e.p.locator('[data-excel-id]').count();
  assert.equal(await count(), 1);
  await e.p.evaluate(source => {
    crypto.randomUUID ??= () => '00000000-0000-4000-8000-000000000001';
    const data = new DataTransfer();
    data.setData('text/plain', source); data.setData('application/x-mi-lines', source);
    data.setData('text/html', '<div data-mi-table-source="1"><table><tr><td>가상</td></tr></table></div>');
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, TABLE);
  await e.p.waitForTimeout(300);
  assert.deepEqual(errors, []);
  assert.equal((await e.p.evaluate(() => (window as any).t.text() as string)).match(/mi-excel-table/g)?.length, 2);
  assert.equal(await count(), 2);
  assert.equal(new Set(await e.p.locator('[data-excel-id]').evaluateAll(nodes => nodes.map(n => n.getAttribute('data-excel-id')))).size, 2);
  await e.keys('Control+z');
  assert.equal(await e.file(), before);
});

const PIPE = '| 이름 | 값 |\n| --- | --- |\n| 가 | 1 |\n';
const copy = (source: string) => {
  const { rows } = readDocument(source, true);
  return tableSelectionHtml(rows, rows.map(rowSource));
};
test('문제 6: 굵은 글이 섞인 범위를 복사해도 표 서식이 담긴다', () => {
  assert.match(copy('**앞** 글\n' + PIPE + '끝\n') ?? '', /<table/);
});
test('대조: 보통 글과 표를 복사하면 표 서식이 담긴다', () => {
  assert.match(copy('앞 글\n' + PIPE + '끝\n') ?? '', /<table/);
});
test('time, date-time, percentage, elapsed time and unknown masks preserve their meaning', async () => {
  const { text } = await book([el('row', {}, [num('0.3784722222222222','4'), num('46386.60416666666','5'),
    num('0.125','6'), num('0.125','7'), num('1.5','8'), num('46386','9'), num('60','1'), num('001.25'),
    num('0.125','10'), num('46386.5','11'), num('46386','12'), num('46386','13')])]) as {text:string};
  assert.deepEqual(shown(text), ['09:05','2026-12-30 14:30','13%','12.50%','36:00:00','46386','60','001.25','12.5 %','2026-12-30 12:00:00','46386 days','46386']);
  const mac = await book([el('row', {}, [num('0','1')])], [el('workbookPr',{date1904:'1'})]) as {text:string};
  assert.deepEqual(shown(mac.text), ['1904-01-01']);
});
test('week qualifiers use a Monday boundary', () => {
  assert.deepEqual(parseTaskTokens('이번 주 금요일까지 정리','2027-01-03'), {title:'정리',due:'2027-01-01'});
  // A day without 까지 may be an event. It stays in the title.
  for (const text of ['다음주 월요일 휴가','이번 주 금요일 회의']) assert.deepEqual(parseTaskTokens(text,'2027-01-03'), {title:text});
  assert.deepEqual(parseTaskTokens('지난 금요일 정리','2027-01-03'), {title:'지난 금요일 정리'});
});
test('lists and inline formatting survive alongside tables', () => {
  const html = copy('- **앞** *글* [링크](https://example.invalid)\n'+PIPE) ?? '';
  for (const tag of ['<ul>','<li>','<b>앞</b>','<i>글</i>','<a href="https://example.invalid">링크</a>','<table']) assert.ok(html.includes(tag),html);
});

scenario('cut releases the table ID and undo restores the exact file', NOTE, '앞\n'+TABLE+'\n뒤\n', async e => {
  const before = await e.file();
  await e.row('뒤');
  await e.keys('Control+a');
  await e.p.evaluate(() => {
    const data = new DataTransfer();
    document.activeElement!.dispatchEvent(new ClipboardEvent('cut', {clipboardData:data,bubbles:true,cancelable:true}));
    (window as any).cutData = data;
  });
  assert.doesNotMatch(await e.file(), /mi-excel-table/);
  await e.p.evaluate(() => {
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', {clipboardData:(window as any).cutData,bubbles:true,cancelable:true}));
  });
  assert.ok((await e.file()).includes(TABLE));
  assert.equal(await e.p.locator('[data-excel-id]').getAttribute('data-excel-id'), '11111111-1111-4111-8111-111111111111');
  await e.keys('Control+z','Control+z');
  assert.equal(await e.file(),before);
});

test('disabled workbook locks allow import, active locks and hashes refuse it', async () => {
  const rows = [el('row', {}, [num('1')])];
  const unlocked = await book(rows,[el('workbookProtection',{lockStructure:'false',lockWindows:'0'})]);
  assert.ok(unlocked.text);
  for (const key of ['lockWindows','lockRevision','workbookPassword','revisionsPassword','workbookHashValue','revisionsHashValue']) {
    const result = await book(rows,[el('workbookProtection',{[key]:key.startsWith('lock') ? 'true' : 'ABCD'})]);
    assert.match(result.reason!,/보호/);
  }
});

const day = '46386', noon = '46386.604166666664';
for (const [format, value, want] of [
  ['yyyy\\-mm\\-dd', day, '2026-12-30'], ['yyyy\\-mm\\-dd;@', day, '2026-12-30'], ['yyyy/m/d;@', day, '2026-12-30'],
  ['yyyy"년" m"월" d"일"', day, '2026-12-30'], ['[$-412]yyyy"년"\\ m"월"\\ d"일"\\ dddd;@', day, '2026-12-30'],
  ['[$-F800]dddd\\,\\ mmmm\\ dd\\,\\ yyyy', day, '2026-12-30'], ['m/d', day, '2026-12-30'], ['mm/dd;@', day, '2026-12-30'],
  ['m"월" d"일"', day, '2026-12-30'], ['yyyy-mm', day, '2026-12'], ['yyyy"년" m"월"', day, '2026-12'], ['yyyy', day, '2026'],
  ['yyyy\\.mm\\.dd', day, '2026-12-30'], ['yy-mm-dd(aaa)', day, '2026-12-30'], ['yyyy\\-mm\\-dd\\ hh:mm', noon, '2026-12-30 14:30'],
  ['h:mm;@', '0.3784722222222222', '9:05'], ['[$-412]AM/PM\\ h:mm;@', noon, '2:30 PM'], ['h"시" mm"분"', noon, '14:30'],
  ['mm:ss.0;@', '0.001', '01:26'], ['[mm]:ss', '0.05', '72:00'], ['0.00%;[Red]-0.00%', '0.125', '12.50%'], ['0.0#%', '0.125', '12.5%'],
  // Not dates: letters inside quotes, brackets and the word General say nothing about the value.
  ['General', day, day], ['0.00"mm"', day, day], ['#,##0"day"', day, day], ['[$US$-409]#,##0', day, day], ['[Red]0', day, day],
  ['[<1]h:mm;yyyy-mm-dd', day, day], ['0.00E+00', day, day], ['@', day, day],
]) test('Excel format ' + format, async () => {
  const { text } = await book([el('row', {}, [num(value, '1')])], [], format) as { text: string };
  assert.equal(shown(text)[0], want);
});
