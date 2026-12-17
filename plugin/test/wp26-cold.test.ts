import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import type { App } from 'obsidian';
import { coldIndex } from '../src/data/coldIndex';

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'mi-wp26-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const base = join(root, 'vault');
  await mkdir(join(base, 'MI'), { recursive: true });
  const known = new Map<string, { path: string; stat: { size: number } }>();
  const app = {
    vault: {
      adapter: { getBasePath: () => base },
      getFileByPath: (path: string) => known.get(path) ?? null,
    },
  } as unknown as App;
  const pending = new Set<string>();
  const seen = new Map<string, string>();
  const run = (...paths: string[]) => {
    // Exercise the desktop fast path without creating hundreds of unrelated files.
    const missing = Array.from({ length: 512 }, (_, i) => 'MI/missing-' + i + '.md');
    return coldIndex(app, [...paths, ...missing], (path, header) => seen.set(path, header), () => false, pending);
  };
  const register = (path: string, size: number) => {
    pending.add(path);
    known.set(path, { path, stat: { size } });
  };
  return { root, base, seen, run, register, pending };
}

test('cold index rejects traversal and linked paths before returning any content', async t => {
  const { root, base, seen, run, register } = await fixture(t);
  const outside = join(root, 'outside');
  await mkdir(outside);
  const file = join(outside, 'note.md');
  await writeFile(file, '---\nmi_type: note\n---\n');
  await symlink(outside, join(base, 'MI/link'), process.platform === 'win32' ? 'junction' : 'dir');
  register('MI/link/note.md', 22);
  await assert.rejects(run('MI/link/note.md'), /다른 경로/);
  await assert.rejects(run('MI/../../outside/note.md'), /볼트 경로/);
  await assert.rejects(run('MI/..\\outside\\note.md'), /볼트 경로/);
  try {
    await symlink(file, join(base, 'MI/link.md'), 'file');
  } catch (error) {
    if (process.platform !== 'win32' || (error as NodeJS.ErrnoException).code !== 'EPERM') throw error;
    t.diagnostic('Windows denied file symlink creation. Directory junction verified.');
    assert.equal(seen.size, 0);
    return;
  }
  register('MI/link.md', 22);
  await assert.rejects(run('MI/link.md'), /다른 경로/);
  assert.equal(seen.size, 0);
});

test('cold index honors the 64 KiB limit even if the file grew after enumeration', async t => {
  const { base, run, register, seen } = await fixture(t);
  const header = '\uFEFF---\r\nmi_type: note\r\ntitle: ' + '가'.repeat(2000) + '\r\n---\r\n';
  const exact = header + 'x'.repeat(65536 - Buffer.byteLength(header));
  await writeFile(join(base, 'MI/exact.md'), exact);
  await writeFile(join(base, 'MI/large.md'), exact + 'x');
  await writeFile(join(base, 'MI/grew.md'), exact + 'x');
  register('MI/exact.md', 65536);
  register('MI/large.md', 65537);
  register('MI/grew.md', 100);
  assert.equal(await run('MI/exact.md', 'MI/large.md', 'MI/grew.md'), 1);
  assert.deepEqual(seen, new Map([['MI/exact.md', header]]));
});

test('cold index skips a queued read when Obsidian has already supplied its metadata', async t => {
  const { base, run, register, pending, seen } = await fixture(t);
  const path = 'MI/cached.md';
  await writeFile(join(base, path), '---\nmi_type: note\n---\n');
  register(path, 22);
  const indexing = run(path);
  pending.delete(path);
  assert.equal(await indexing, 0);
  assert.equal(seen.size, 0);
});
