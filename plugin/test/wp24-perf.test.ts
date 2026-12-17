import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import type { App, Plugin } from 'obsidian';
import { createWorkspaceData } from '../src/data/workspace';

test('Startup indexes cached and uncached documents once, then reconciles only cache misses', async t => {
  const cached = { path: 'MI/노트/N-0001.md' };
  const uncached = { path: 'MI/노트/N-0002.md' };
  const concurrent = { path: 'MI/노트/N-0003.md' };
  const unreadable = { path: 'MI/노트/N-0004.md' };
  const noFrontmatter = { path: 'MI/노트/일반.md' };
  const files = [cached, uncached, noFrontmatter, concurrent, unreadable];
  const metadata = new EventEmitter();
  const vault = new EventEmitter();
  const fields = (id: string, order: number) => ({ mi_type: 'note', mi_id: id, mi_order: order });
  const cache = new Map<string, { frontmatter?: object }>([
    [cached.path, { frontmatter: fields('N-0001', 10) }],
    [noFrontmatter.path, {}],
  ]);
  const source = (value: object) => `---\n${JSON.stringify(value)}\n---\n합성 본문`;
  const lookups: string[] = [], reads: string[] = [];
  const indexPath = 'MI/.mi/cache/index.json';
  const internalReads: string[] = [];
  let scans = 0;
  const app = {
    vault: {
      adapter: {
        exists: async (path: string) => path === indexPath,
        read: async (path: string) => {
          internalReads.push(path);
          return JSON.stringify({
            [cached.path]: fields('N-0001', 1),
            [uncached.path]: fields('N-0002', 2),
            [unreadable.path]: fields('N-0004', 4),
            [noFrontmatter.path]: fields('N-0005', 5),
          });
        },
      },
      getMarkdownFiles: () => { scans++; return files; },
      getFileByPath: (path: string) => files.find(file => file.path === path) ?? null,
      read: async ({ path }: { path: string }) => {
        reads.push(path);
        if (path === unreadable.path) throw Error('Fixture read failure');
        if (path === concurrent.path) {
          const latest = fields('N-0003', 31);
          metadata.emit('changed', concurrent, source(latest), { frontmatter: latest });
          return source(fields('N-0003', 3));
        }
        return source(fields('N-0002', 20));
      },
      on: vault.on.bind(vault),
    },
    metadataCache: {
      on: metadata.on.bind(metadata),
      getFileCache: ({ path }: { path: string }) => { lookups.push(path); return cache.get(path); },
    },
  } as unknown as App;
  const plugin = { registerEvent() {}, register: (cleanup: () => void) => t.after(cleanup) } as unknown as Plugin;
  const data = await createWorkspaceData(app, plugin, { parse: JSON.parse, stringify: JSON.stringify });
  assert.equal(data.notes.get('N-0001')?.order, 10);
  assert.equal(data.notes.get('N-0002')?.order, 20);
  assert.equal(data.notes.get('N-0003')?.order, 31);
  assert.equal(data.notes.get('N-0004')?.order, 4);
  assert.equal(data.notes.has('N-0005'), false);
  assert.deepEqual(reads, [uncached.path, concurrent.path, unreadable.path]);
  assert.deepEqual(internalReads, [indexPath]);
  const first = data.notes.get('N-0001');
  lookups.length = 0;
  cache.set(uncached.path, { frontmatter: fields('N-0002', 30) });
  cache.set(unreadable.path, { frontmatter: fields('N-0004', 40) });
  metadata.emit('resolved');
  metadata.emit('resolved');
  assert.deepEqual(lookups, [uncached.path, unreadable.path]);
  assert.equal(scans, 1);
  assert.equal(data.notes.get('N-0001'), first);
  assert.equal(data.notes.get('N-0002')?.order, 30);
  assert.equal(data.notes.get('N-0004')?.order, 40);
  metadata.emit('changed', cached, source(fields('N-0001', 40)), { frontmatter: fields('N-0001', 40) });
  assert.equal(data.notes.get('N-0001')?.order, 40);
});
