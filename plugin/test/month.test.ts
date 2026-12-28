import assert from 'node:assert/strict';
import test from 'node:test';
import { allocate, journalPreview, monthWeeks, step } from '../src/core/journal/month';

test('month weeks cover four, five or six Mondays including year boundaries', () => {
  assert.deepEqual(monthWeeks('2021-02'), ['2021-02-01', '2021-02-08', '2021-02-15', '2021-02-22']);
  assert.deepEqual(monthWeeks('2027-01-01'), ['2026-12-28', '2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25']);
  assert.deepEqual(monthWeeks('2026-08-01'), ['2026-07-27', '2026-08-03', '2026-08-10', '2026-08-17', '2026-08-24', '2026-08-31']);
});

test('month preview strips metadata, linked tasks, empty lines and formatting', () => {
  assert.deepEqual(journalPreview(''), { first: '', linked: new Set() });
  assert.deepEqual(journalPreview([
    '---', 'mi_type: journal', '---', '## **일지**', '', '   ', '- [x] 완료 [[T-0012]]',
    '- [ ] 미연결', '- [[문서|별칭]] ==확인==', '   **끝**  ',
  ].join('\r\n')), { first: '일지', linked: new Set(['T-0012']) });
  assert.equal(journalPreview('- [ ] 미연결').first, '미연결');
  assert.equal(journalPreview('- [ ] 연결 [[T-0012]]\n- [[문서|별칭]] ==확인==').first, '별칭 확인');
  assert.deepEqual(journalPreview('- [ ] 연결 [[T-0012]]\n  - [x] 완료 [[T-0013]]'),
    { first: '', linked: new Set(['T-0012', 'T-0013']) });
});

test('month preview keeps only the first row of each Markdown table', () => {
  assert.deepEqual(journalPreview([
    '| **항목** | 값\\|단위 |', '| :--- | ---: |', '| 둘째 | 줄 |',
    '', '- [ ] 연결 [[T-1234]]', '| a | b |', '뒤',
  ].join('\r\n')), { first: '표 · 항목, 값|단위', linked: new Set(['T-1234']) });
});

test('month preview uses Excel display text without the fence, JSON or later rows', () => {
  const table = { version: 1, id: 't1', columns: ['a', 'b'], rows: [
    { id: 'r1', cells: [{ displayText: '첫\n칸' }, { displayText: '12%' }] },
    { id: 'r2', cells: [{ displayText: '둘째' }, { displayText: '줄' }] },
  ] };
  assert.equal(journalPreview(['~~~mi-excel-table', JSON.stringify(table, null, 2), '~~~', '뒤'].join('\n')).first,
    '표 · 첫 칸, 12%');
});

test('month allocation counts one preview and only hidden tasks in overflow', () => {
  assert.deepEqual(allocate(0, 0, 3), { journal: 0, issues: 0, rest: 0 });
  assert.deepEqual(allocate(2, 1, 3), { journal: 1, issues: 1, rest: 0 });
  assert.deepEqual(allocate(4, 3, 4), { journal: 1, issues: 3, rest: 0 });
  assert.deepEqual(allocate(4, 5, 5), { journal: 1, issues: 3, rest: 2 });
  assert.deepEqual(allocate(4, 0, 1), { journal: 1, issues: 0, rest: 0 });
  assert.deepEqual(allocate(0, 5, 3), { journal: 0, issues: 2, rest: 3 });
  assert.deepEqual(allocate(2, 3, 1), { journal: 1, issues: 0, rest: 3 });
  assert.deepEqual(allocate(0, 2, 1), { journal: 0, issues: 1, rest: 1 });
});

test('month arrows transpose day and week steps across years', () => {
  const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
  assert.deepEqual(keys.map(key => step('2026-12-31', key, 'across')),
    ['2026-12-30', '2027-01-01', '2026-12-24', '2027-01-07']);
  assert.deepEqual(keys.map(key => step('2026-12-31', key, 'down')),
    ['2026-12-24', '2027-01-07', '2026-12-30', '2027-01-01']);
});
