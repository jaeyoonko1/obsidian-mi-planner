import test from 'node:test';
import assert from 'node:assert/strict';
import type { Issue } from '../src/contract';
import { todayBucket, todayGroups } from '../src/core/today';

const today = '2026-12-30';
const issue = (id: string, values: Partial<Issue> = {}): Issue => ({
  id, title: id, path: '', level: 'issue', parent: '', order: 0, status: 'todo', priority: 'normal',
  mark: '', planned: '', due: '', requester: '', step: '', fields: {}, ...values,
});

test('today groups cross year-end at +3 and defer even an overdue deadline', () => {
  for (const [due, planned, bucket] of [
    ['2026-12-29', '', 'late'], [today, '', 'today'], ['2027-01-02', '', 'soon'],
    ['2027-01-03', '', 'later'], ['', '', 'later'], ['', '2026-12-29', 'today'],
    ['2027-01-03', today, 'today'], ['2026-12-29', today, 'late'],
    ['2026-12-29', '2026-12-31', 'soon'], [today, '2027-01-03', 'later'],
    ['', '2027-01-02', 'soon'], ['', '2027-01-03', 'later'],
  ]) assert.equal(todayBucket({ due, planned, mark: '' }, today), bucket, due + '/' + planned);
});

test('today scopes include unassigned issues and exclude completed and non-issue levels', () => {
  const issues = [issue('a', {assignee:'나',mark:'urgent'}), issue('b', {assignee:''}),
    issue('c', {assignee:'다른 사람',mark:'star'}), issue('d'), issue('e', {status:'done'}), issue('f', {level:'epic'})];
  const ids = (me: string, all = false, marked = false) =>
    todayGroups(issues, today, me, {all,marked}).later.map(i => i.id);
  assert.deepEqual(ids('나'), ['a','b','d']);
  assert.deepEqual(ids(''), ['a','b','c','d']);
  assert.deepEqual(ids('나', true), ids(''));
  assert.deepEqual(ids('나', false, true), ['a']);
  assert.deepEqual(ids('나', true, true), ['a','c']);
});

test('today keeps issue number order when a rewritten file moves in the data map', () => {
  const issues = ['T-1000','T-0999','T-0101'].map(id => issue(id,{planned:today}));
  assert.deepEqual(todayGroups(issues,today,'',{all:false,marked:false}).today.map(i=>i.id), ['T-0101','T-0999','T-1000']);
});

test('today sorts by number, other buckets sort by effective date with undated tasks last', () => {
  const issues = [issue('a'), issue('b',{due:'2027-01-02'}), issue('c',{due:'2026-12-29',planned:'2026-12-31'}),
    issue('d',{planned:today}),issue('e',{due:today}),issue('f',{planned:'2027-01-03'})];
  const groups = todayGroups(issues,today,'',{all:false,marked:false});
  assert.deepEqual(groups.today.map(i=>i.id), ['d','e']);
  assert.deepEqual(groups.soon.map(i=>i.id), ['c','b']);
  assert.deepEqual(groups.later.map(i=>i.id), ['f','a']);
  assert.equal(issues[0].id, 'a');
});
