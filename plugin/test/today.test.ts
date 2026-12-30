import test from 'node:test';
import assert from 'node:assert/strict';
import type { Issue } from '../src/contract';
import { issueDueDays, todayBucket, todayGroups } from '../src/core/today';

const today = '2026-12-30';
const issue = (id: string, values: Partial<Issue> = {}): Issue => ({
  id, title: id, path: '', level: 'issue', parent: '', order: 0, status: 'todo', priority: 'normal',
  mark: '', planned: '', due: '', requester: '', step: '', fields: {}, ...values,
});

test('completion clears deadline warnings without clearing the date', () => {
  const past = issue('b',{due:'2026-12-22'});
  assert.equal(issueDueDays(past,today),-8);
  assert.equal(issueDueDays({...past,status:'done'},today),null);
  assert.equal(issueDueDays(issue('c',{}),today),null);
});

test('a Sunday closes its week, and Monday starts the next calendar week', () => {
  const sunday = '2026-12-27', monday = '2026-12-28';
  for (const [day, planned, expected] of [
    [sunday, sunday, 'today'], [sunday, monday, 'next'], [sunday, '2027-01-03', 'next'],
    [sunday, '2027-01-04', 'later'], [monday, sunday, 'today'], [monday, monday, 'today'],
    [monday, '2027-01-03', 'week'], [monday, '2027-01-04', 'next'],
    [monday, '2027-01-10', 'next'], [monday, '2027-01-11', 'later'],
  ]) assert.equal(todayBucket(issue('a',{planned}), day), expected, day + '/' + planned);
});

test('overdue takes precedence, otherwise use plan, then deadline, then later', () => {
  for (const [due, planned, bucket] of [
    ['2026-12-29', '', 'late'], [today, '', 'today'], ['2027-01-03', '', 'week'],
    ['2027-01-04', '', 'next'], ['', '', 'later'], ['', '2026-12-29', 'today'],
    ['2027-01-03', today, 'today'], ['2026-12-29', today, 'late'],
    ['2026-12-29', '2027-01-04', 'late'], [today, '2027-01-04', 'next'],
  ]) assert.equal(todayBucket(issue('a',{due,planned}), today), bucket, due + '/' + planned);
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

test('each task appears once, with today’s completions last and undated tasks after future dates', () => {
  const issues = [issue('a'),issue('b',{due:'2027-01-02'}),issue('c',{due:'2026-12-29',planned:'2026-12-31'}),
    issue('d',{planned:today}),issue('e',{due:today}),issue('f',{planned:'2027-01-11'}),
    issue('done',{status:'done',planned:today}),issue('old',{status:'done',planned:'2026-12-29'}),
    issue('early',{status:'done',planned:'2027-01-04'}),issue('other',{status:'done',planned:today,assignee:'다른 사람'}),
    issue('g',{planned:'2027-01-04'})];
  const groups = todayGroups(issues,today,'나',{all:false,marked:false},new Set(['early']));
  assert.deepEqual(Object.values(groups).map(group=>group.map(i=>i.id)),
    [['c'],['e','d','done','early'],['b'],['g'],['f','a']]);
  assert.equal(issues[0].id, 'a');
});
