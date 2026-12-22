import assert from 'node:assert/strict';
import test from 'node:test';
import { allocate, journalLines, monthWeeks, step } from '../src/core/journal/month';

test('month weeks cover four, five or six Mondays including year boundaries', () => {
  assert.deepEqual(monthWeeks('2021-02'), ['2021-02-01', '2021-02-08', '2021-02-15', '2021-02-22']);
  assert.deepEqual(monthWeeks('2027-01-01'), ['2026-12-28', '2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25']);
  assert.deepEqual(monthWeeks('2026-08-01'), ['2026-07-27', '2026-08-03', '2026-08-10', '2026-08-17', '2026-08-24', '2026-08-31']);
});

test('month preview strips metadata, linked tasks, empty lines and formatting', () => {
  assert.deepEqual(journalLines(''), []);
  assert.deepEqual(journalLines([
    '---', 'mi_type: journal', '---', '## **일지**', '', '   ', '- [x] 완료 [[T-0012]]',
    '- [ ] 미연결', '- [[문서|별칭]] ==확인==', '   **끝**  ',
  ].join('\r\n')), ['일지', '미연결', '별칭 확인', '끝']);
});

test('month allocation fills exact fits and reserves overflow after one journal line', () => {
  assert.deepEqual(allocate(0, 0, 3), { journal: 0, issues: 0, rest: 0 });
  assert.deepEqual(allocate(2, 1, 3), { journal: 2, issues: 1, rest: 0 });
  assert.deepEqual(allocate(4, 3, 4), { journal: 1, issues: 2, rest: 4 });
  assert.deepEqual(allocate(4, 1, 4), { journal: 2, issues: 1, rest: 2 });
  assert.deepEqual(allocate(0, 5, 3), { journal: 0, issues: 2, rest: 3 });
  assert.deepEqual(allocate(2, 3, 1), { journal: 1, issues: 0, rest: 4 });
  assert.deepEqual(allocate(0, 2, 1), { journal: 0, issues: 1, rest: 1 });
});

test('month arrows transpose day and week steps across years', () => {
  const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
  assert.deepEqual(keys.map(key => step('2026-12-31', key, 'across')),
    ['2026-12-30', '2027-01-01', '2026-12-24', '2027-01-07']);
  assert.deepEqual(keys.map(key => step('2026-12-31', key, 'down')),
    ['2026-12-24', '2027-01-07', '2026-12-30', '2027-01-01']);
});
