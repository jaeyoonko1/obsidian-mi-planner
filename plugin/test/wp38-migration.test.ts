import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import type { App, Plugin } from 'obsidian';
import { EventEmitter } from 'node:events';
import { actions } from '../src/actions';
import { makeRows } from '../src/core/query';
import { loadRows } from '../src/data/issueQuery';
import type { Context, Data, Issue, RecordFields, Step } from '../src/contract';
import { issueFromFrontmatter, issueToFrontmatter } from '../src/core/model';
import { createWorkspaceData } from '../src/data/workspace';
import { replaceFrontmatter, splitDocument } from '../src/data/document';

const path = 'MI/이슈/T-0001.md';
const legacy = { mi_type: 'issue', mi_id: 'T-0001', title: '검사', aliases: ['검사', '별칭'],
  level: 'issue', status: 'todo', f_kind: 'A', other: { keep: true } };
const yaml = { parse: JSON.parse, stringify: JSON.stringify };
const document = (fields: object) => '---\n' + JSON.stringify(fields) + '\n---\n메모\n';

async function open(t: TestContext, fields: object, warm = false) {
  const file = { path, stat: { mtime: 1234, size: 99 } };
  const reads: string[] = [];
  const app = {
    vault: {
      adapter: {
        exists: async (p: string) => warm && p.endsWith('/index.json'),
        read: async () => JSON.stringify({ v: 2, files: { [path]: { ...file.stat, fields } } }),
      },
      on() {}, getMarkdownFiles: () => [file], getFileByPath: () => file,
      read: async () => { reads.push(path); return document(fields); },
    },
    metadataCache: { on() {}, getFileCache: () => null },
  } as unknown as App;
  const plugin = { registerEvent() {}, register: (cleanup: () => void) => t.after(cleanup) } as unknown as Plugin;
  const data = await createWorkspaceData(app, plugin, yaml);
  assert.deepEqual(reads, warm ? [] : [path]);
  return data.issues.get(legacy.mi_id)!;
}

test('legacy_roundtrip_preserves_body_alias_custom', async t => {
  const issue = await open(t, legacy);
  assert.deepEqual([issue.assignee, issue.labels, issue.created, issue.updated], ['', [], '', '']);
  assert.deepEqual(issue.fields, { f_kind: 'A' });
  const old = issueFromFrontmatter(legacy)!;
  const renamed = issueToFrontmatter({ ...old, title: '변경' });
  const reopened = splitDocument(replaceFrontmatter(document(legacy), renamed, yaml), yaml);
  assert.equal(reopened.body, '메모\n');
  assert.deepEqual(reopened.fields, { ...legacy, title: '변경', aliases: ['변경', '별칭'] });
  const unusual = { ...legacy, labels: '기존 값', assignee: 7 };
  assert.deepEqual(issueToFrontmatter(issueFromFrontmatter(unusual)!), unusual);
  const indexed = await open(t, unusual);
  assert.deepEqual([indexed.assignee, indexed.labels], ['', []]);
});

test('cold_warm_rows_equal', async t => {
  const fields = { ...legacy, assignee: '가', labels: [' A ', 'a', ' ', '검토'.normalize('NFD'), '검토'],
    created: '2026-12-17T01:00:00+09:00', updated: '2026-12-17T11:00:00Z' };
  const cold = await open(t, fields);
  assert.deepEqual(cold, await open(t, fields, true));
  assert.deepEqual([cold.assignee, cold.labels, cold.created, cold.updated], ['가', ['A', '검토'], fields.created, fields.updated]);
  const copy = issueToFrontmatter({ ...issueFromFrontmatter(fields)!, mi_id: 'T-0002' });
  assert.deepEqual((await open(t, { ...copy, mi_id: legacy.mi_id })).labels, ['A', '검토']);
});

test('native_project_and_step_product', async t => {
  const base = await open(t, legacy);
  const issue = (id: string, parent: string, step = '', level = 'issue'): Issue => ({ ...base, id, parent, step, level });
  const issues = [issue('A', '', '', 'project'), issue('B', '', '', 'project'), issue('C', 'B', 'mi'),
    issue('D', 'C', 'dup'), issue('E', 'F', 'lost'), issue('F', 'E', 'proc'), issue('G', 'lost')];
  assert.deepEqual(makeRows(issues, new Map()).map(r => r.projectId), ['A', 'B', 'B', 'B', '', '', '']);
  const plans = ['1','2'].map(id => ({ id, productId: 'P' + id, productName: '제품', path: id + '.md', plan: '계획' }));
  let calls = 0, fail = false;
  const listeners = new Set<(path: string) => void>();
  const data = {
    issues: new Map(issues.map(i => [i.id, i])), plans: new Map(plans.map(p => [p.id, p])),
    subscribe: (cb: (path: string) => void) => listeners.add(cb),
    async steps(id: string) {
      calls++;
      if (fail) throw new Error('Plan 읽기 오류');
      return (id === '1' ? ['mi','dup','proc'] : ['dup']).map(key =>
        ({ id: key, kind: key === 'proc' ? 'proc' : 'mi', name: '단계' } as Step));
    },
  } as unknown as Data;
  const rows = await loadRows(data);
  assert.deepEqual(rows.map(r => r.ref?.productId ?? ''), ['', '', 'P1', '', '', '', '']);
  data.issues.set('C', { ...issues[2], parent: 'A' });
  listeners.forEach(f => f(path));
  assert.equal((await loadRows(data)).find(r => r.issue.id === 'D')?.projectId, 'A');
  assert.equal(calls, 2);
  listeners.forEach(f => f('1.steps.tsv'));
  fail = true;
  await assert.rejects(loadRows(data), /Plan/);
  fail = false;
  assert.equal((await loadRows(data))[2].ref?.stepName, '단계');
});

test('create_patch_and_reopen_preserve_legacy_keys', async t => {
  const files = new Map<string, string>();
  const codec = {
    parse(text: string) {
      return Object.fromEntries(text.trim().split('\n').map(line => {
        const i = line.indexOf(':');
        return [line.slice(0, i), JSON.parse(line.slice(i + 1))];
      }));
    },
    stringify(fields: RecordFields) {
      return Object.entries(fields).map(([k, v]) => k + ': ' + JSON.stringify(v)).join('\n');
    },
  };
  const read = async (path: string) => files.get(path)!;
  const write = async (path: string, text: string) => { files.set(path, text); return text; };
  const process = async (path: string, fn: (text: string) => string) => write(path, fn(await read(path)));
  const app = { vault: {
    on() {}, getFolderByPath: () => ({}), getMarkdownFiles: () => [],
    getFileByPath: (p: string) => files.has(p) ? { path: p } : null,
    read: ({ path }: {path: string}) => read(path), create: write,
    process: ({ path }: {path: string}, fn: (text: string) => string) => process(path, fn),
    adapter: { exists: async (p: string) => files.has(p), read, write, process, async mkdir() {} },
  }, metadataCache: { on() {} } } as unknown as App;
  const plugin = { registerEvent() {}, register: (cleanup: () => void) => t.after(cleanup) } as unknown as Plugin;
  const data = await createWorkspaceData(app, plugin, codec);
  const ctx = { data, refresh() {}, notify: assert.fail } as unknown as Context;
  const { createIssue, patchIssue } = actions(ctx);
  const created = await createIssue({ title: '가', assignee: '나', labels: [' AA ', 'aa', 'BB'] });
  assert.deepEqual(created.labels, ['AA', 'BB']);
  assert.equal(created.created, data.issues.get(created.id)?.created);
  assert.ok(created.updated);
  await patchIssue(created.id, { labels: ['새 값'], assignee: '다' });
  const current = splitDocument(files.get(path)!, codec);
  assert.deepEqual(current.fields.labels, ['새 값']);
  assert.equal(current.fields.assignee, '다');
  const old = { ...current.fields, labels: 1, assignee: ['다'], aliases: ['가', '별칭'], f_test: '값', extra: 1 };
  const text = '---\n' + codec.stringify(old) + '\n---\n메모\n';
  await data.commit('이전 버전', [{ path, text, expected: files.get(path)! }]);
  await patchIssue(created.id, { title: '변경' });
  const after = splitDocument(files.get(path)!, codec);
  assert.deepEqual(after.fields, { ...old, title: '변경', aliases: ['변경', '별칭'], updated: after.fields.updated });
  assert.equal(after.body, '메모\n');
  await assert.rejects(patchIssue(created.id, { labels: [] }), /라벨/);
  await assert.rejects(patchIssue(created.id, { assignee: '가' }), /담당자/);
});

test('external Step TSV creation and rename notify both cached paths', async t => {
  const events = new EventEmitter();
  const app = {
    vault: { on: events.on.bind(events), adapter: { exists: async () => false }, getMarkdownFiles: () => [], getFileByPath: () => null },
    metadataCache: { on() {} },
  } as unknown as App;
  const plugin = { registerEvent() {}, register: (cleanup: () => void) => t.after(cleanup) } as unknown as Plugin;
  const data = await createWorkspaceData(app, plugin, yaml);
  const seen: string[] = [];
  data.subscribe(p => seen.push(p));
  const path = 'MI/제품/예시.steps.tsv';
  events.emit('create', { path });
  events.emit('rename', { path: path + '.bak' }, path);
  assert.equal(seen.filter(p => p === path).length, 2);
});
