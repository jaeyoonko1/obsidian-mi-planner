import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test, { type TestContext } from 'node:test';
import type { App, Plugin } from 'obsidian';
import type { Context } from '../src/contract';
import { createWorkspaceData } from '../src/data/workspace';
import { followLink, linkCandidates, openExternalLink, previewLink } from '../src/editor/links';

const note = (title: string, id: number, mtime = 1, aliases?: string | string[]) => ({
  path: 'MI/노트/' + title + '.md', stat: { mtime },
  frontmatter: { mi_type: 'note', mi_id: 'N-' + (1000 + id), aliases },
});

async function fixture(t: TestContext, files: { path: string; stat: { mtime: number }; frontmatter: object }[],
                       recent: string[] = []) {
  const workspace = Object.assign(new EventEmitter(), { getLastOpenFiles: () => recent });
  const app = {
    workspace,
    vault: Object.assign(new EventEmitter(), {
      adapter: { exists: async () => false },
      getMarkdownFiles: () => files,
      getFileByPath: (path: string) => files.find(file => file.path === path),
    }),
    metadataCache: Object.assign(new EventEmitter(), { getFileCache: (file: object) => file }),
  } as unknown as App;
  const plugin = { registerEvent() {}, register: (fn: () => void) => t.after(fn) } as unknown as Plugin;
  const data = await createWorkspaceData(app, plugin, { parse: JSON.parse, stringify: JSON.stringify });
  const opened: string[][] = [];
  const ctx = { data, open: (...args: string[]) => opened.push(args) } as unknown as Context;
  return { ctx, workspace, opened, vault: app.vault as unknown as EventEmitter,
    targets: (query: string) => linkCandidates(ctx, query).map(item => item.target) };
}

test('Recent files rank opens and edits together and filter before limiting', async t => {
  const a = note('Demo A', 1), b = note('Demo B', 2, 12);
  const journal = { path: 'MI/일지/2026-12-15.md', stat: { mtime: 19 },
    frontmatter: { mi_type: 'journal', mi_id: 'jr/2026-12-15' } };
  const issue = { path: 'MI/이슈/T-2001.md', stat: { mtime: 14 },
    frontmatter: { mi_type: 'issue', mi_id: 'T-2001', title: 'Demo Task', level: 'issue', status: 'todo' } };
  const { ctx: {data}, workspace } = await fixture(t, [b, issue, journal, a], [a.path]);
  assert.deepEqual(data.recentFiles(3).map(x => x.title), ['Demo A', '2026-12-15', 'Demo Task']);
  workspace.emit('file-open', b);
  assert.deepEqual(data.recentFiles(2, 'note').map(x => x.path), [b.path, a.path]);
  journal.stat.mtime = Date.now() + 500;
  assert.equal(data.recentFiles(1)[0].recent, data.linkInfo(journal.path)?.recent);
  assert.equal(data.recentFiles(1, 'issue')[0].mtime, 14);
  assert.equal(data.recentFiles(1, 'journal')[0].id, '2026-12-15');
  assert.deepEqual(data.recentFiles(0), []);
});

test('Recent shelf keeps the top eight on a 6000-document index without reads', async t => {
  const files = Array.from({ length: 6000 }, (_, i) => note('Demo ' + i, i, i));
  const { ctx: {data} } = await fixture(t, files);
  const samples = Array.from({ length: 60 }, () => {
    const start = performance.now();
    const items = data.recentFiles(8);
    const elapsed = performance.now() - start;
    assert.equal(items.length, 8);
    assert.equal(items[0].path, files[5999].path);
    assert.equal(items[7].path, files[5992].path);
    return elapsed;
  }).sort((a,b) => a - b);
  t.diagnostic('recentFiles(8) / 6000 docs (ms): p95=' + samples[56].toFixed(2));
});

test('Notes come before newer tasks and journals for a short keyword', async t => {
  const tasks = Array.from({ length: 8 }, (_, i) => ({ path: `MI/이슈/T-${2000 + i}.md`, stat: { mtime: 100 + i },
    frontmatter: { mi_type: 'issue', mi_id: `T-${2000 + i}`, title: 'HBM 측정 ' + i, level: 'issue', status: 'todo' } }));
  const { targets } = await fixture(t, [...tasks, note('오늘 평가 hbm', 1, 1), note('HBM 정리', 2, 2)]);
  assert.deepEqual(targets('hbm').slice(0, 2), ['HBM 정리', '오늘 평가 hbm']);
  assert.equal(targets('hbm').length, 8);
  assert.deepEqual(targets('평가 HBM'), ['오늘 평가 hbm']);
  assert.ok(targets('측정').every(target => target.startsWith('T-')));
});

test('More than eight matching notes leave no room for tasks', async t => {
  const task = { path: 'MI/이슈/T-3000.md', stat: { mtime: 999 },
    frontmatter: { mi_type: 'issue', mi_id: 'T-3000', title: 'hbm 작업', level: 'issue', status: 'todo' } };
  const { targets } = await fixture(t, [task, ...Array.from({ length: 9 }, (_, i) => note('hbm ' + i, i, i))]);
  assert.deepEqual(targets('hbm'), ['hbm 8', 'hbm 7', 'hbm 6', 'hbm 5', 'hbm 4', 'hbm 3', 'hbm 2', 'hbm 1']);
});

test('Recent opens and edits outrank eight prefix hits, including for an empty query', async t => {
  const files = Array.from({ length: 8 }, (_, i) => note('HBM ' + i, i));
  const last = note('오늘 평가 hbm', 8, 10);
  const { targets, workspace } = await fixture(t, [...files, last], [last.path, files[5].path]);
  assert.equal(targets('hbm').length, 8);
  assert.deepEqual(targets('hbm').slice(0, 2), ['오늘 평가 hbm', 'HBM 5']);
  workspace.emit('file-open', files[7]);
  assert.deepEqual(targets('  ').slice(0, 2), ['HBM 7', '오늘 평가 hbm']);
  last.stat.mtime = Date.now() + 100;
  assert.equal(targets('hbm')[0], '오늘 평가 hbm');
});

test('Equal timestamps favor title, word and interior matches, then aliases', async t => {
  const { targets } = await fixture(t, [
    note('가hbm', 1), note('다 HBM', 2), note('hBm 시작', 3), note('가나다', 4, 1, 'HBM'),
  ]);
  assert.deepEqual(targets('hbM'), ['hBm 시작', '다 HBM', '가hbm', '가나다']);
});

test('All words must match across normalized titles, paths, aliases and issue IDs', async t => {
  const { targets } = await fixture(t, [
    note('A/오늘 평가 hbm', 1, 2, ['합성 별명', '비교']), note('B/오늘 평가 hbm', 2),
    note('평가', 3), note('평가[검사]', 4),
    { path: 'MI/이슈/T-1001.md', stat: { mtime: 3 },
      frontmatter: { mi_type: 'issue', mi_id: 'T-1001', title: '일정', aliases: ['기한'], level: 'issue', status: 'todo' } },
  ]);
  assert.deepEqual(targets('HBM   평가'.normalize('NFD')), ['MI/노트/A/오늘 평가 hbm', 'MI/노트/B/오늘 평가 hbm']);
  assert.deepEqual(targets('별명 비교 오늘'), ['MI/노트/A/오늘 평가 hbm']);
  assert.deepEqual(targets('A/오늘'), ['MI/노트/A/오늘 평가 hbm']);
  assert.deepEqual(targets('기한 t-1001'), ['T-1001']);
  assert.deepEqual(targets('검사'), []);
});

test('Web links request the external action without opening a note', async t => {
  const { ctx, opened } = await fixture(t, []);
  const url = 'https://example.com/a?b=1';
  const actions: unknown[][] = [];
  ctx.action = (...args) => { actions.push(args); };
  followLink(ctx, url);
  assert.deepEqual(actions, [['open-link', url]]);
  assert.deepEqual(opened, []);
});

test('Only safe URLs reach the shell and launch errors propagate', async () => {
  const sent: string[] = [];
  const shell = { async openExternal(url: string) { sent.push(url); } };
  const safe = ['https://example.com/a?b=1', 'mailto:test@example.com'];
  for (const url of safe) await openExternalLink(url, shell);
  for (const url of ['javascript:alert(1)', 'file:///test', 'data:text/plain,test', 'https://example.com/\n']) {
    await assert.rejects(openExternalLink(url, shell));
  }
  assert.deepEqual(sent, safe);
  await assert.rejects(openExternalLink(safe[0], { async openExternal() { throw new Error('failed'); } }), /failed/);
});

test('An alias selects the right note even when another title differs only in case', async t => {
  const first = note('A/HBM', 1);
  const { targets, ctx, opened, vault } = await fixture(t, [first, note('B/hbm', 2, 1, ['합성별명'])]);
  const [target] = targets('합성별명');
  followLink(ctx, target);
  assert.deepEqual(opened, [['note', 'N-1002']]);
  assert.equal(target, 'MI/노트/B/hbm');
  assert.deepEqual(targets('HBM').sort(), ['MI/노트/A/HBM', 'MI/노트/B/hbm']);
  vault.emit('delete', first);
  assert.deepEqual(targets('합성별명'), ['hbm']);
});

test('Journal links use the indexed path for insertion, preview and day navigation', async t => {
  const path = 'MI/일지/2026/2026-12-15.md';
  const { targets, ctx, opened } = await fixture(t, [
    { path, stat: { mtime: 5 }, frontmatter: { mi_type: 'journal', mi_id: 'jr/2026-12-15', aliases: '기록' } },
  ]);
  const target = 'MI/일지/2026/2026-12-15';
  assert.deepEqual(targets('기록 12-15'), [target]);
  assert.equal(previewLink(ctx, target).title, '2026-12-15');
  followLink(ctx, target);
  assert.deepEqual(opened, [['day', '2026-12-15']]);
});

test('Link completion stays capped on a 6000-document index without reading files', async t => {
  const files = Array.from({ length: 6000 }, (_, i) => note('합성 평가 HBM ' + i, i, i, ['별명 ' + i]));
  const { targets } = await fixture(t, files);
  const samples: number[] = [];
  for (let i = 0; i < 60; i++) {
    const start = performance.now();
    const results = targets(['', 'hbm', 'HBM 평가', '별명'][i % 4]);
    samples.push(performance.now() - start);
    assert.equal(results.length, 8);
    assert.equal(results[0], '합성 평가 HBM 5999');
  }
  samples.sort((a, b) => a - b);
  t.diagnostic('6000 docs / 60 queries (ms): p95=' + samples[56].toFixed(2) + ', max=' + samples[59].toFixed(2));
});
