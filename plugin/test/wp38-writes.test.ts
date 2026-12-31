import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import type { App, Plugin } from 'obsidian';
import type { Context, Write } from '../src/contract';
import { actions, changeIssues, type Target } from '../src/actions';
import { parseFilters, serializeFilters, type FilterFile } from '../src/core/query';
import { Conflict } from '../src/data/conflict';
import { loadFilters, saveFilters } from '../src/data/issueQuery';
import { createWorkspaceData } from '../src/data/workspace';

const filters = 'MI/.mi/issue-filters.json';
const board = 'MI/.mi/kanban.json';
const journal = 'MI/일지/2026/2026-12-17.md';
const empty: FilterFile = { v: 1, filters: [] };
const saved = { id: '12345678-1111-4444-8888-123456789012', name: ' 이번 주 ', query: 'due>=startOfWeek() order BY due' };
const first: FilterFile = { v: 1, filters: [saved] };
const md = (fields: object) => '---\n' + JSON.stringify(fields) + '\n---\n';
const targets: Target[] = ['T-0001','T-0002'].map((id,i) => ({
  id, path: 'MI/이슈/' + id + '.md',
  text: md({ mi_type: 'issue', mi_id: id, title: '항목' + i, status: 'todo', level: 'issue' }) + '본문\n',
}));
const text = md({ mi_type: 'journal', mi_id: 'jr/2026-12-17' }) + '- [ ] 항목0 [[T-0001]]\n- [ ] 항목1 [[T-0002]]\n- [ ] 유지 [[T-0003]]\n';

async function fixture(t: TestContext, files = new Map<string,string>()) {
  const reads: string[] = [];
  const calls: Write[][] = [];
  const events: string[] = [];
  let intercept = (_p: string) => {};
  const read = async (p: string) => { reads.push(p); return files.get(p)!; };
  const write = async (p: string, value: string) => { files.set(p,value); return value; };
  const process = async (p: string, fn: (text: string) => string) => {
    intercept(p);
    return write(p, fn(files.get(p)!));
  };
  const file = (path: string) => ({ path });
  const app = {
    vault: {
      on() {}, getFolderByPath: () => ({}), getFileByPath: (p: string) => files.has(p) ? file(p) : null,
      getMarkdownFiles: () => [...files.keys()].filter(p => p.endsWith('.md')).map(file),
      read: ({ path }: {path: string}) => read(path), create: write,
      process: ({ path }: {path: string}, fn: (text: string) => string) => process(path, fn),
      adapter: { exists: async (p: string) => files.has(p), read, write, process, async mkdir() {},
        trashSystem: async (p: string) => files.delete(p) },
    },
    metadataCache: { on() {}, getFileCache: () => null },
  } as unknown as App;
  const plugin = { registerEvent() {}, register: (cleanup: () => void) => t.after(cleanup) } as unknown as Plugin;
  const data = await createWorkspaceData(app, plugin, { parse: JSON.parse, stringify: JSON.stringify });
  const commit = data.commit;
  data.commit = (label, writes) => { calls.push(writes); return commit(label, writes); };
  const ctx = { data, notify: (s: string) => events.push(s) } as unknown as Context;
  reads.length = 0;
  return { data, ctx, files, calls, events, reads, intercept(fn: typeof intercept) { intercept = fn; } };
}

function originals() {
  const files = new Map(targets.map(target => [target.path,target.text]));
  files.set(journal, text);
  return files;
}

test('undo a star restores the exact issue and linked journal bytes', async t => {
  const files = originals();
  const target = targets[0];
  const before = target.text.replace('{"mi_type"', '{  "mi_type"').replaceAll('\n', '\r\n');
  files.set(target.path, before);
  const { ctx, data } = await fixture(t, files);
  await actions(ctx).patchIssue(target.id, { mark: 'star' });
  assert.match(files.get(target.path)!, /"mark":"star"/);
  await data.undo();
  assert.equal(files.get(target.path), before);
  assert.equal(files.get(journal), text);
});

test('missing_filters_no_write', async t => {
  const { data, calls, files } = await fixture(t);
  assert.deepEqual(await loadFilters(data), { raw: null, value: empty });
  assert.equal(files.size, 0);
  assert.equal(calls.length, 0);
});

test('filter_v1_restart_and_conflict', async t => {
  const { data, files, calls } = await fixture(t);
  const base = await loadFilters(data);
  const snapshot = await saveFilters(data, base, first);
  assert.equal(snapshot.value.filters[0].name, '이번 주');
  assert.equal(snapshot.value.filters[0].query, 'due >= startOfWeek() ORDER BY due ASC');
  assert.equal(calls[0][0].expected, null);
  const restarted = await fixture(t, files);
  assert.deepEqual(await loadFilters(restarted.data), snapshot);
  const renamed = await saveFilters(data, snapshot, { v: 1, filters: [{ ...saved, name: '새 이름' }] });
  assert.equal(calls[1][0].expected, snapshot.raw);
  await assert.rejects(saveFilters(restarted.data, snapshot, empty), Conflict);
  assert.equal(files.get(filters), renamed.raw);
  await saveFilters(data, renamed, empty);
  await data.undo();
  assert.deepEqual(await loadFilters(data), renamed);
  await data.redo();
  assert.deepEqual((await loadFilters(data)).value, empty);
  for (const raw of ['{','{"v":2,"filters":[]}', '{"v":1,"filters":[null]}']) {
    files.set(filters,raw);
    await assert.rejects(loadFilters(data));
    await assert.rejects(saveFilters(data, { raw, value: empty }, first));
    assert.equal(files.get(filters), raw);
    assert.equal(parseFilters(raw).ok, false);
  }
  for (const list of [[saved, {...saved, name:'다른 이름'}], [{...saved, query:'due = x'}],
    [{ ...saved, name: ' 가A ' }, { ...saved, id:'other', name:'가a'.normalize('NFD') }]]) {
    assert.equal(serializeFilters({ v: 1, filters: list }).ok, false);
  }
});

test('two_targets_one_journal', async t => {
  const f = await fixture(t, originals());
  await changeIssues(f.ctx, targets, {status: 'done', assignee:'가', labels:['A','a'], mark:'star', priority:'high', due:'2026-12-17'});
  assert.equal(f.calls.length, 1);
  assert.deepEqual(f.calls[0].map(w => w.path), [...originals().keys()]);
  assert.equal(f.files.get(journal), text.replace('[ ] 항목0','[x] 항목0').replace('[ ] 항목1','[x] 항목1'));
  assert.equal(f.reads.filter(p => p === journal).length, 2); // one action read and one Store check
  for (const target of targets) {
    const issue = f.data.issues.get(target.id)!;
    assert.deepEqual([issue.status,issue.assignee,issue.labels,issue.priority,issue.mark,issue.due],
      ['done','가',['A'],'high','star','2026-12-17']);
  }
  await f.data.undo();
  for (const [p,original] of originals()) assert.equal(f.files.get(p), original);
  await f.data.redo();
  assert.equal(f.data.issues.get(targets[1].id)?.status, 'done');
  assert.match(f.files.get(journal)!, /\[x\] 항목1/);
});

test('no_op_and_validation', async t => {
  const f = await fixture(t, originals());
  const [a,b] = targets;
  await changeIssues(f.ctx, targets, { status:'todo', labels:[] });
  for (const group of [[], [a,a], [{...a, path:b.path}], [{...a, text:b.text}],
    [{...a, text:a.text.replace('todo','hold')}]]) {
    await assert.rejects(changeIssues(f.ctx, group, { status:'doing' }));
  }
  await assert.rejects(changeIssues(f.ctx, targets, { due:'2026-02-30' }));
  await assert.rejects(changeIssues(f.ctx, targets, { status:'invalid' as 'todo' }));
  await assert.rejects(changeIssues(f.ctx, targets, {mark:'star'}, [{path:filters, text:'{}',expected:null}]));
  assert.equal(f.calls.length, 0);
  await changeIssues(f.ctx, [a], { assignee: '나' });
  assert.ok(!f.reads.includes(journal));
  assert.equal(f.files.get(b.path), b.text);
});

test('stale_second_target_keeps_both', async t => {
  const f = await fixture(t, originals());
  const [a,b] = targets;
  f.intercept(path => { if (path === b.path) f.files.set(path, b.text + '외부'); });
  await assert.rejects(changeIssues(f.ctx, targets, {mark:'star'}), Conflict);
  assert.equal(f.files.get(a.path), a.text);
  assert.equal(f.files.get(b.path), b.text + '외부');
  assert.equal(f.files.get(journal), text);
  assert.deepEqual(f.events, []);
});

test('rank_write_failure_rolls_back_issue_and_journal', async t => {
  const f = await fixture(t, originals());
  f.files.set(board, '{}');
  f.intercept(path => {
    if (path === board) {
      assert.match(f.files.get(journal)!, /\[!\] 항목0/);
      throw new Error('순서 쓰기 실패');
    }
  });
  await assert.rejects(changeIssues(f.ctx, targets, {mark:'urgent'}, [{path:board, text:'{"v":1}', expected:'{}'}]), /순서 쓰기 실패/);
  for (const [p,original] of originals()) assert.equal(f.files.get(p), original);
  assert.equal(f.files.get(board), '{}');
  assert.deepEqual(f.events, []);
});

test('host-spread Data still resolves the workspace YAML parser', async t => {
  const f = await fixture(t, originals());
  await changeIssues({ ...f.ctx, data: { ...f.data } }, targets, { assignee: '가' });
  assert.equal(f.data.issues.get(targets[0].id)?.assignee, '가');
});

test('title edit preserves aliases in a flow-style header', async t => {
  const files = originals();
  const [a] = targets;
  files.set(a.path, a.text.replace('"status":', '"aliases":["항목0","다른 별칭"],"status":'));
  const f = await fixture(t, files);
  await actions(f.ctx).patchIssue(a.id, {title: '변경'});
  assert.deepEqual(JSON.parse(f.files.get(a.path)!.split('\n')[1]).aliases, ['변경','다른 별칭']);
});

test('bulk planned date moves both journal subtrees once and undo restores the source bytes', async t => {
  const planned = '2026-12-17';
  const dest = 'MI/일지/2026/2026-12-19.md';
  const group = targets.map(row => ({...row, text:row.text.replace('"status"', '"planned":"'+planned+'","status"')}));
  const files = new Map(group.map(row=>[row.path,row.text]));
  const original = text.replace('항목0','직접 쓴 내용').replace('- [ ] 항목1','  - [ ] 다른 내용');
  files.set(journal,original);
  const existing = md({mi_type:'journal',mi_id:'jr/2026-12-19'})+'기존 내용\n';
  files.set(dest,existing);
  const f=await fixture(t,files);
  await changeIssues(f.ctx,[...group].reverse(),{planned:'2026-12-19'});
  assert.equal(f.calls.length,1);
  assert.match(files.get(dest)!,/직접 쓴 내용.*T-0001\]\]\n  - \[ \] 다른 내용.*T-0002/);
  assert.doesNotMatch(files.get(journal)!,/T-000[12]/);
  await f.data.undo();
  assert.equal(files.get(journal),original);
  assert.equal(files.get(dest),existing);
  for (const row of group) assert.equal(files.get(row.path),row.text);
});

test('saving a filter preserves other top-level values and CRLF',async t=>{
  const raw='{\r\n  "v":1,"filters":[], "future":{"value":[1,"합성"]}\r\n}\r\n';
  const {data,files}=await fixture(t,new Map([[filters,raw]]));
  const base=await loadFilters(data);
  const next=await saveFilters(data,base,first);
  assert.deepEqual(JSON.parse(next.raw!).future,{value:[1,'합성']});
  assert.doesNotMatch(next.raw!,/(?<!\r)\n/);
  assert.equal(files.get(filters),next.raw);
  await data.undo();
  assert.equal(files.get(filters),raw);
});
