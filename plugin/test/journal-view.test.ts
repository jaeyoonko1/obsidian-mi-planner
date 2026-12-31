import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';
import { formatJournalRef, parseJournalRef } from '../src/core/journal/view';
import { isoWeek } from '../src/core/dates';

const nodeRequire = createRequire(resolve('package.json'));
const { buildSync } = nodeRequire('esbuild') as typeof import('esbuild');
function load<T>(name: string): T {
  const bundle = buildSync({
    entryPoints: ['src/views/' + name + '.ts'], platform: 'node', bundle: true, external: ['obsidian'], write: false,
  });
  const mod = { exports: {} as T };
  new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(mod, mod.exports,
    (id: string) => id === 'obsidian' ? { Modal: class {} } : nodeRequire(id));
  return mod.exports;
}
const { restoredJournal, shiftJournal, journalTitle, journalPlace, pastDates } = load<typeof import('../src/views/journalDays')>('journalDays');

test('journal references round-trip and malformed places fall back to today', () => {
  const today = '2026-12-23';
  for (const view of ['day', 'week', 'month'] as const) {
    const place = { view, date: today };
    assert.deepEqual(parseJournalRef(formatJournalRef(place)), place);
  }
  for (const ref of ['', 'year:2026-01-01', 'month:2026-02-29', 'week:2026-12-23:extra', 'day:0000-01-01']) {
    assert.deepEqual(journalPlace(ref, today), { view: 'day', date: today });
  }
});

test('legacy workspace leaves keep their view without a lastView preference', () => {
  const today = '2026-12-23';
  assert.equal(restoredJournal('mi-week', '', today), 'week:2026-12-23');
  assert.equal(restoredJournal('mi-month', '2026-11', today), 'month:2026-11-01');
  assert.equal(restoredJournal('mi-month', 'week:2026-12-01', today), 'week:2026-12-01');
  assert.equal(restoredJournal('markdown', '', today), undefined);
});

test('journal navigation keeps the weekday and clamps dates at month boundaries', () => {
  assert.equal(shiftJournal({ view: 'month', date: '2026-11-30' }, -1, '2026-12'), '2026-11-30');
  assert.equal(shiftJournal({ view: 'month', date: '2027-01-02' }, 1, '2026-12'), '2027-01-02');
  assert.equal(shiftJournal({ view: 'month', date: '2026-01-31' }, 1, '2026-01'), '2026-02-28');
  assert.equal(shiftJournal({ view: 'day', date: '2026-12-31' }, 1), '2027-01-01');
  assert.equal(shiftJournal({ view: 'week', date: '2027-01-01' }, -1), '2026-12-25');
  assert.equal(shiftJournal({ view: 'month', date: '2026-12-23' }, 1), '2027-01-23');
  assert.equal(shiftJournal({ view: 'month', date: '2024-03-31' }, -1), '2024-02-29');
  assert.equal(shiftJournal({ view: 'month', date: '2025-01-31' }, 1), '2025-02-28');
});

test('old workspace tabs accept date and month keys while explicit places win', () => {
  const today = '2026-12-23';
  assert.deepEqual(journalPlace('2026-11-04', today, 'week'), { view: 'week', date: '2026-11-04' });
  assert.deepEqual(journalPlace('2026-02', today, 'month'), { view: 'month', date: '2026-02-01' });
  assert.deepEqual(journalPlace('2026-13', today, 'month'), { view: 'month', date: today });
  assert.deepEqual(journalPlace('day:2026-11-04', today, 'month'), { view: 'day', date: '2026-11-04' });
});

test('journal titles include ISO week 53 across the year boundary', () => {
  const date = '2026-12-23';
  assert.equal(journalTitle({ view: 'day', date }), '12월 23일 수요일');
  assert.equal(journalTitle({ view: 'month', date }), '12월 2026년');
  assert.equal(journalTitle({ view: 'week', date }), '12월 21일 – 27일');
  assert.equal(journalTitle({ view: 'week', date: '2027-01-01' }), '12월 28일 – 1월 3일');
  assert.equal(isoWeek('2027-01-01').week, 53);
});

test('day history skips empty records and stops at three earlier dates across years', async () => {
  const dates = ['2027-01-03', '2026-12-25', '2026-12-31', '2027-01-01', '2026-12-30', '2026-12-20', '2027-01-02'];
  assert.deepEqual(await pastDates(dates, '2027-01-02', async date => date !== '2026-12-31'),
    ['2027-01-01', '2026-12-30', '2026-12-25']);
});

test('weekly tasks exclude actual linked rows only, and use planned regardless of due', () => {
  const { journalRecord, plannedTasks } = load<typeof import('../src/views/journalDayTasks')>('journalDayTasks');
  assert.equal(journalRecord('---\nmi_type: journal\n---\n  \n').hasText, false);
  const record = journalRecord('- [x] 완료 [[T-0001]]\n- 참고 [[T-0002]]\n\n~~~\n- [ ] 예시 [[T-0003]]\n~~~');
  const issues = ['T-0001', 'T-0002', 'T-0003', 'T-0004'].map((id, i) => ({
    id, due: '2026-12-23', planned: i === 3 ? '2026-12-24' : '2026-12-23',
  }));
  assert.deepEqual(plannedTasks(issues, '2026-12-23', record.linked).map(x => x.id), ['T-0002', 'T-0003']);
  assert.deepEqual(plannedTasks(issues, '2026-12-24', record.linked).map(x => x.id), ['T-0004']);
});

test('journal motion follows periods, retaining the selected date inside a week or month', () => {
  const { transition } = load<typeof import('../src/views/journalMotion')>('journalMotion');
  const date = '2026-12-23';
  const day = { view: 'day', date } as const, week = { view: 'week', date } as const, month = { view: 'month', date } as const;
  assert.deepEqual(transition(day, month), [2.4, -1]);
  assert.deepEqual(transition(month, week), [1.6, 1]);
  assert.deepEqual(transition(week, day), [1.35, 1]);
  assert.deepEqual(transition(day, { ...day, date: '2026-12-22' }), ['slide', -1]);
  assert.equal(transition(week, { ...week, date: '2026-12-27' }), undefined);
  assert.equal(transition(month, { ...month, date: '2026-12-31' }), undefined);
  assert.deepEqual(transition(week, { ...week, date: '2026-12-28' }), ['slide', 1]);
});

test('weekly cards distinguish my assignee from unassigned work without hiding journal text',()=>{
  const { plannedTasks } = load<typeof import('../src/views/journalDayTasks')>('journalDayTasks');
  const date='2027-01-01';
  const issues=['나','','팀원'].map((assignee,id)=>({id:String(id),planned:date,assignee}));
  assert.deepEqual(plannedTasks(issues,date,new Set(),'나'),issues.slice(0,1));
  assert.deepEqual(plannedTasks(issues,date,new Set()),issues);
});
