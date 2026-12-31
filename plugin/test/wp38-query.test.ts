import test from 'node:test';
import assert from 'node:assert/strict';
import { formatQuery, fromBasic, parseQuery, runQuery, toBasic, type Query, type Row } from '../src/core/query';

const nowMs = Date.parse('2026-12-16T15:00:00Z');
const rows: Row[] = ['가','나',''].map((assignee, i) => ({
  projectId: i < 2 ? 'T-001' + i : '', projectName: i < 2 ? '같은 이름' : '',
  issue: {
    id: 'T-000' + (i + 1), path: '', title: ['가나다', 'ABC', '기타'][i], level: 'issue', parent: '', order: i,
    status: (['todo','doing','done'] as const)[i], priority: (['normal','high','low'] as const)[i],
    labels: [['검토','대기'],['검토'],[]][i], mark: i === 1 ? 'urgent' : '', planned: '',
    due: ['2026-12-17','2026-12-18',''][i], assignee, requester: '가', step: i === 1 ? 'S-001' : '', fields: {},
    created: ['2026-12-16T15:00:00Z','2026-12-17T23:59:59.999+09:00',''][i],
    updated: ['2026-12-16T14:59:59.999Z','2026-12-16T15:00:00.001Z','invalid'][i],
  },
  ...(i === 1 ? { ref: { productId: 'P-2', productName: '제품', planId: 'PL-2', planName: '계획', stepName: '단계' } } : {}),
}));
function parse(source: string) {
  const q = parseQuery(source);
  assert.ok(q.ok, JSON.stringify(q));
  return q.value;
}
function ids(source: string | Query, me = '나', input = rows) {
  return runQuery(input, typeof source === 'string' ? parse(source) : source, { me, nowMs }).map(r => r.issue.id);
}
const [a,b,c] = ['T-0001','T-0002','T-0003'];

test('precedence_and_functions', () => {
  const query = parse('status = todo OR status IN (doing, hold) AND NOT assignee = currentUser()');
  assert.deepEqual(ids(query), [a]);
  assert.equal(toBasic(query), null);
  assert.deepEqual(parse(formatQuery(query)), query);
  assert.deepEqual(ids('(STATUS = 할일 or status in (진행, 보류)) and NOT assignee = CURRENTUSER()', '가'), [b]);
  assert.throws(() => ids('assignee = currentUser()', ''), /이름/);
  assert.deepEqual(ids('mark = 긴급 AND priority = 높음'), [b]);
  assert.deepEqual(ids('assignee = ""'), [c]);
  assert.deepEqual(ids('assignee = currentUser()'), [b]);
  assert.deepEqual(ids('assignee IN (currentUser(), "")'), [b,c]);
  assert.deepEqual(ids('assignee = 나'), [b]);
  assert.deepEqual(ids('requester = currentUser()'), []);
});

test('labels_membership', () => {
  assert.deepEqual(ids('labels != "검토"'), [c]);
  assert.deepEqual(ids('labels IN ("대기","검토")'), [a,b]);
  assert.deepEqual(ids("labels = ''"), [c]);
  for (const term of ['ABC','제품','P-2','PL-2','계획','S-001','단계']) assert.deepEqual(ids('text ~ ' + term), [b]);
  assert.deepEqual(ids('project = T-0011'), [b]);
  assert.deepEqual(ids('project = "같은 이름"'), [a,b]);
  assert.deepEqual(ids('text ~ ".*"'), []);
  assert.deepEqual(ids('title ~ " A "'), []);
});

test('seoul_bounds', () => {
  assert.deepEqual(ids('due = now()'), [a]);
  assert.deepEqual(ids('created >= 2026-12-17 AND created <= 2026-12-17'), [a,b]);
  assert.deepEqual(ids('created = now()'), [a]);
  assert.deepEqual(ids('updated < now()'), [a]);
  assert.deepEqual(ids('updated > now()'), [b]);
  assert.deepEqual(ids('updated >= 2026-12-17 AND updated <= 2026-12-17'), [b]);
  assert.deepEqual(ids('updated = 2026-12-17T00:00:00.001+09:00'), [b]);
  const input = rows.map((r,i) => ({...r, issue: {...r.issue, due: ['2026-12-13','2026-12-14','2026-12-15'][i]}}));
  assert.deepEqual(ids('due = startOfWeek()', '가', input), [b]);
});

test('parse_print_basic_roundtrip', () => {
  const q = parse(String.raw`assignee IN ('가\'나', "다\\라", "") AND due >= 2026-12-14 ORDER BY priority desc, key`);
  assert.deepEqual(parse(formatQuery(q)), q);
  assert.deepEqual(toBasic(q), { assignee: ["가'나", "다\\라", ''], due: { from: '2026-12-14' } });
  for (const expr of ['NOT status = todo','status = todo OR status = done','due >= now()',
    'assignee = currentUser()', 'status = todo AND status = hold', 'title ~ "가"']) assert.equal(toBasic(parse(expr)), null);
  assert.deepEqual(parse('  '), { where: null, order: [] });
});

test('reject_bad_queries', () => {
  for (const [source, offset] of [
    ['status IN (todo,',16], ['status IN ()',11], ['due = 2026-02-29',6], ['created = 2026-12-17T10:00:00',10],
    ['due = currentUser()',6], ['due = later()',6], ['foo = x',0], ['status = missing',9],
    ['ORDER BY labels',9], ['order by due UP',13], ['key = a x',8], ['title = "미완성',8],
    ['('.repeat(33) + 'key=a' + ')'.repeat(33),32], ['NOT '.repeat(33) + 'key=a',128],
    [' '.repeat(4097),4096], ['title < x',6], ['due >= ""',7], ['order by key order by title',13],
  ] as const) {
    const result = parseQuery(source);
    assert.ok(!result.ok, source);
    assert.equal(result.error.offset, offset, source);
    assert.match(result.error.message, /[가-힣]/);
  }
});

test('stable_ties_empty_last', () => {
  const input = [...rows].reverse();
  const before = structuredClone(input);
  assert.deepEqual(ids('ORDER BY due DESC', '나', input), [b,a,c]);
  assert.deepEqual(ids('ORDER BY due ASC', '나', input), [a,b,c]);
  assert.deepEqual(ids('ORDER BY priority', '나', input), [c,a,b]);
  assert.deepEqual(ids('ORDER BY requester DESC', '나', input), [a,b,c]);
  assert.deepEqual(ids('ORDER BY requester, status DESC', '나', input), [c,b,a]);
  assert.deepEqual(input, before);
});

test('basic_advanced_same_ids', () => {
  const q = fromBasic({ labels: ['검토'], status: ['todo','doing'], due: { from: '2026-12-17', to: '2026-12-18' },
    requester: [], text: 'aBc' }, [{ field: 'key', dir: 'desc' }]);
  assert.ok(q.ok);
  assert.deepEqual(ids(q.value), [b]);
  assert.deepEqual(ids(formatQuery(q.value)), [b]);
  assert.deepEqual(ids('title ~ "' + '가'.normalize('NFD') + '"'), [a]);
  const attack = fromBasic({ text: '가" OR status = done OR text ~ "' });
  assert.ok(attack.ok);
  assert.deepEqual(ids(formatQuery(attack.value)), []);
  assert.equal(fromBasic({due:{from:'2026-12-18',to:'2026-12-17'}}).ok, false);
  assert.equal(fromBasic({due:{from:'2026-02-30'}}).ok, false);
  assert.equal(fromBasic({priority:['unknown']}).ok, false);
});

test('an ID selection cannot match an unrelated project or product name', () => {
  const input = rows.map((r,i) => ({ ...r, projectName: i ? 'T-0010' : '계획',
    ref: { productId: i ? 'P-000002' : 'P-000001', productName: i ? 'P-000001' : '제품',
      planId: 'PL-X', planName: '계획', stepName: '검사' } }));
  for (const selection of [{ project: ['T-0010'] }, { product: ['P-000001'] }]) {
    const q = fromBasic(selection);
    assert.ok(q.ok);
    assert.deepEqual(ids(q.value, '나', input), [a]);
  }
  assert.deepEqual(ids('project ~ T-0010', '나', input), [a,b]);
  assert.deepEqual(ids('product = 제품', '나', input), [a]);
});

test('valid limit-length queries survive view transitions', () => {
  for (const source of ['title=' + 'a'.repeat(4090), "title='" + '"'.repeat(4088) + "'"]) {
    const q = parse(source);
    assert.deepEqual(parse(formatQuery(q)), q);
  }
});

test('I4 · issue text accepts compact words and initial consonants',()=>{
  const input=[{...rows[0],issue:{...rows[0].issue,title:'임계값 28→35 검증'}}];
  for(const text of ['ㅇㄱㄱ 28','임계값28']) assert.deepEqual(ids('text ~ "'+text+'"','나',input),[a]);
});
