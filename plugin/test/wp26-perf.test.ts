import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test, { type TestContext } from 'node:test';
import type { App, Plugin } from 'obsidian';
import { createWorkspaceData } from '../src/data/workspace';

function fixture(t: TestContext, count: number) {
  const vault = new EventEmitter();
  const metadata = new EventEmitter();
  const files = Array.from({ length: count }, (_, i) => {
    const id = String(i + 1).padStart(4, '0');
    const fields = i % 2 === 0
      ? { mi_type: 'note', mi_id: `N-${id}` }
      : { mi_type: 'issue', mi_id: `T-${id}`, title: `이슈 ${id}`, level: 'task', status: 'todo' };
    return { path: `MI/${fields.mi_id}.md`, stat: { mtime: 1 }, fields };
  });
  const paths = new Map(files.map(file => [file.path, file]));
  const plugin = { registerEvent() {}, register: (cleanup: () => void) => t.after(cleanup) } as unknown as Plugin;
  const start = (beforeRead?: (path: string) => Promise<void> | void) => {
    const app = {
      vault: {
        on: vault.on.bind(vault),
        adapter: { exists: async () => false },
        getMarkdownFiles: () => files,
        getFileByPath: (path: string) => paths.get(path),
        read: async (file: typeof files[number]) => {
          await beforeRead?.(file.path);
          return `---\n${JSON.stringify(file.fields)}\n---\n`;
        },
      },
      metadataCache: { on: metadata.on.bind(metadata), getFileCache: () => null },
    } as unknown as App;
    return createWorkspaceData(app, plugin, { parse: JSON.parse, stringify: JSON.stringify });
  };
  return { start, files, paths, vault, metadata };
}

test('cold startup indexes 2000 uncached files exactly once with a rename mid-flight', async t => {
  const { start, files, paths, vault } = fixture(t, 2000);
  const [moved, deleted, trigger] = files;
  const oldPath = moved.path;
  const reads = new Set<string>();
  const data = await start(path => {
    assert.ok(!reads.has(path), path);
    reads.add(path);
    if (path !== trigger.path) return;
    assert.ok(reads.has(oldPath) && reads.has(deleted.path));
    paths.delete(oldPath);
    moved.path = 'MI/이동.md';
    paths.set(moved.path, moved);
    vault.emit('rename', moved, oldPath);
    paths.delete(deleted.path);
    vault.emit('delete', deleted);
  });
  assert.equal(data.issues.size + data.notes.size, 2000 - 1);
  assert.equal(data.notes.get(moved.fields.mi_id)?.path, moved.path);
  assert.equal(data.linkInfo(oldPath), undefined);
  assert.equal(data.linkInfo(deleted.path), undefined);
  assert.ok(data.linkInfo(moved.path));
  const ids = new Set([...data.issues.keys(), ...data.notes.keys()]);
  assert.deepEqual(ids, new Set([...paths.values()].map(file => file.fields.mi_id)));
});

test('startup refills freed slots while a slow read is pending and caps concurrency at 128', async t => {
  const { start, files } = fixture(t, 256);
  let active = 0, peak = 0, started = 0, beforeRelease = 0;
  const data = await start(async path => {
    started++;
    peak = Math.max(peak, ++active);
    if (path === files[0].path) {
      await new Promise<void>(resolve => setImmediate(resolve));
      beforeRelease = started;
    }
    await Promise.resolve();
    active--;
  });
  assert.equal(data.issues.size + data.notes.size, files.length);
  assert.equal(peak, 128);
  assert.ok(beforeRelease > 128, `only ${beforeRelease} reads started before the slow read finished`);
});

test('product updates follow plan reassignment, replacement and removal', async t => {
  const { start, metadata, vault } = fixture(t, 0);
  const data = await start();
  const change = (path: string, frontmatter: object) => metadata.emit('changed', { path }, '', { frontmatter });
  const plan = (product: string) => ({ mi_type: 'plan', mi_id: 'PL-000001', product, plan: '계획' });
  const product = (mi_id: string, name: string) => ({ mi_type: 'product', mi_id, name });
  const current = () => data.plans.get('PL-000001');
  change('MI/A/plan.md', plan('P1'));
  change('MI/A/product.md', product('P1', '첫째'));
  assert.equal(current()?.productName, '첫째');
  change('MI/A/plan.md', plan('P2'));
  change('MI/A/product.md', product('P1', '수정'));
  assert.equal(current()?.productName, 'A');
  change('MI/B/product.md', product('P2', '둘째'));
  assert.equal(current()?.productName, '둘째');
  change('MI/C/plan.md', plan('P1'));
  vault.emit('delete', { path: 'MI/A/plan.md' });
  vault.emit('delete', { path: 'MI/B/product.md' });
  assert.equal(current()?.productName, '수정');
  vault.emit('delete', { path: 'MI/A/product.md' });
  assert.equal(current()?.productName, 'C');
  vault.emit('delete', { path: 'MI/C/plan.md' });
  change('MI/A/product.md', product('P1', '복원'));
  assert.equal(current(), undefined);
});

test('index preserves normalized search, custom fields and vault exclusions', async t => {
  const { start, metadata } = fixture(t, 0);
  const data = await start();
  const fields = {
    mi_type: 'issue', mi_id: 'T-0001', level: 'task', status: 'todo',
    title: ' J\u030C ', aliases: ['Cafe\u0301', '별칭'], f_flag: false, f_value: 0, other: 'ignored',
  };
  const change = (path: string) => metadata.emit('changed', { path, stat: { mtime: 1 } }, '', { frontmatter: fields });
  for (const path of ['MI/.hidden/a.md', 'MI/노트/.a.md', 'MI/보관/a.md', 'MI/첨부/a.md', 'MI/a.txt', 'X/a.md']) {
    change(path);
    assert.equal(data.linkInfo(path), undefined);
  }
  const path = 'MI/노트/a.MD';
  change(path);
  assert.deepEqual(data.issues.get('T-0001')?.fields, { f_flag: false, f_value: 0 });
  assert.equal(data.linkInfo(path)?.title, 'j\u030C');
  assert.equal(data.linkInfo(path)?.search, 'ǰ t-0001 café 별칭');
});
