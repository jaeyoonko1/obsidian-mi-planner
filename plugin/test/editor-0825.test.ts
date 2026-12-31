// 0.8.25 후보(b6332e42)에 남은 문제의 시험. "대조"는 지금도 통과하고, 고친 뒤에도 통과해야 한다.
// 저장소의 plugin/test/ 에 넣고 실행한다. 모든 값은 지어낸 것이다.
// 46386 = 2026-12-30. 표시 모양까지 정하지는 않는다. 형식에 있는 연, 월, 일, 시, 분이 맞게 보이는지만 본다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { tableChoice } from '../src/import/dropTables';
import { parseXlsx } from '../src/import/xlsx';
import { writeZip } from '../src/import/zip';

const el = (localName: string, attrs: Record<string, string> = {}, children: unknown[] = [], textContent = '') =>
  ({ localName, attrs, children, textContent, attributes: [{ localName: 'id', namespaceURI: 'rel', value: attrs.id }] });
const parser = { parseFromString(s: string) {
  return { documentElement: JSON.parse(s, (_, x) => x?.attrs ? { ...x, getAttribute: (key: string) => x.attrs[key] ?? null } : x),
    getElementsByTagNameNS: () => [] };
} } as unknown as DOMParser;

async function display(formatCode: string, value: string) {
  const parts = new Map<string, Uint8Array>();
  const put = (path: string, x: unknown) => parts.set('xl/' + path, new TextEncoder().encode(JSON.stringify(x)));
  put('workbook.xml', el('workbook', {}, [el('sheets', {}, [el('sheet', { name: '일정', id: 'r1' })])]));
  put('_rels/workbook.xml.rels', el('Relationships', {}, [
    el('Relationship', { Id: 'r1', Type: 'rel/worksheet', Target: 's.xml' }),
    el('Relationship', { Id: 'r2', Type: 'rel/styles', Target: 'styles.xml' })]));
  put('styles.xml', el('styleSheet', {}, [
    el('numFmts', {}, [el('numFmt', { numFmtId: '164', formatCode })]),
    el('cellXfs', {}, [el('xf', { numFmtId: '0' }), el('xf', { numFmtId: '164' })])]));
  put('s.xml', el('worksheet', {}, [el('sheetData', {}, [el('row', {}, [el('c', { s: '1' }, [el('v', {}, [], value)])])])]));
  const { text } = await tableChoice('가상.xlsx', () => parseXlsx(writeZip(parts), parser)) as { text: string };
  return JSON.parse('"' + /"displayText":\s*"((?:[^"\\]|\\.)*)"/.exec(text)![1] + '"') as string;
}
const numbers = (shown: string) => (shown.match(/\d+/g) ?? []).map(Number);
// 보인 숫자 가운데 필요한 것이 차례와 상관없이 모두 있어야 한다. 두 자리 연도도 받는다.
function has(shown: string, wanted: number[], format: string) {
  const got = numbers(shown);
  for (const n of wanted) assert.ok(got.includes(n) || (n === 2026 && got.includes(26)), `${format} → ${shown}`);
}

const day = '46386', YMD = [2026, 12, 30];
const cases: [string, string, number[]][] = [
  // Excel이 파일에 적을 때 기호 앞에 \ 를 붙이는 모양
  ['yyyy\\-mm\\-dd', day, YMD], ['yyyy\\-mm\\-dd;@', day, YMD], ['yyyy/m/d;@', day, YMD], ['yyyy\\.mm\\.dd', day, YMD],
  ['yyyy\\.\\ m\\.\\ d\\.', day, YMD],
  ['yyyy"년" m"월" d"일"', day, YMD], ['yyyy"년"\\ m"월"\\ d"일";@', day, YMD], ['[$-412]yyyy"년"\\ m"월"\\ d"일"', day, YMD],
  ['[$-412]yyyy"년"\\ m"월"\\ d"일"\\ dddd', day, YMD], ['[$-F800]dddd\\,\\ mmmm\\ dd\\,\\ yyyy', day, [2026, 30]],
  ['yy-mm-dd(aaa)', day, YMD], ['[Red]yyyy\\-mm\\-dd', day, YMD],
  ['m/d', day, [12, 30]], ['mm/dd', day, [12, 30]], ['mm\\-dd', day, [12, 30]], ['m"월" d"일"', day, [12, 30]],
  ['yyyy-mm', day, [2026, 12]], ['yyyy"년" m"월"', day, [2026, 12]],
  ['yyyy\\-mm\\-dd\\ hh:mm', '46386.604166666664', [...YMD, 14, 30]],
  ['h:mm;@', '0.37847222222222221', [9, 5]], ['[$-412]AM/PM\\ h:mm;@', '0.37847222222222221', [9, 5]],
];
for (const [format, value, wanted] of cases) test('문제 1: Excel에서 보이던 날짜와 시각으로 들어간다 · ' + format, async () => {
  const shown = await display(format, value);
  assert.notEqual(shown, value);
  has(shown, wanted, format);
});
test('문제 1: 음수 구역이 있는 백분율도 보이던 값으로 들어간다', async () => {
  assert.match(await display('0.00%;[Red]-0.00%', '0.125'), /^12\.50?%$/);
});

for (const format of ['yyyy-mm-dd', 'm/d/yyyy'])
  test('대조: 지금도 맞게 들어가는 날짜 형식 · ' + format, async () => has(await display(format, day), YMD, format));
// 날짜 글자가 따옴표나 색 이름 안에만 있는 수는 날짜로 바뀌면 안 된다.
for (const format of ['General', '0', '#,##0', '#,##0"원"', '0"일"', '0"d"', '"No."0', '[Red]0', '#,##0;[Red]-#,##0', '0\\m', '0.00E+00', '@'])
  test('대조: 날짜가 아닌 수는 날짜가 되지 않는다 · ' + format, async () => {
    const shown = await display(format, day);
    assert.doesNotMatch(shown, /2026|\d+[-/.]\d+[-/.]\d+/, format + ' → ' + shown);
    assert.match(shown.replace(/,/g, ''), /46386|4\.64E/i, format + ' → ' + shown);
  });

const at = (days: number, h: number, m: number, s: number) => String(days + (h * 3600 + m * 60 + s) / 86400);
for (const [format, value, want] of [
  ['yyyy\\-mm\\-dd\\ hh:mm', at(46387, 23, 59, 45), '2026-12-31 23:59'],
  ['yyyy-mm-dd h:mm', at(46386, 14, 30, 45), '2026-12-30 14:30'],
  ['h:mm;@', at(0, 23, 59, 45), '23:59'],
]) test('초가 없는 형식에서 다음 분이나 다음 날로 올라가지 않는다 · ' + format, async () => assert.equal(await display(format, value), want));
// 부동소수 오차 때문에 정각이 1분 앞으로 내려가면 안 된다.
test('대조: 하루의 모든 분이 그대로 들어간다', async () => {
  for (let m = 0; m < 1440; m += 7) assert.equal(await display('hh:mm', at(46386, Math.floor(m / 60), m % 60, 0)),
    String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'));
});
test('대조: 초가 있는 형식은 초까지 그대로다', async () => assert.equal(await display('yyyy-mm-dd hh:mm:ss', at(46387, 23, 59, 45)), '2026-12-31 23:59:45'));
