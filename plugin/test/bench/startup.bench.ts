import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import type { App, Plugin } from 'obsidian';
import { createWorkspaceData } from '../../src/data/workspace';

const files = Array.from({ length: 6000 }, (_, i) => {
  const id = String(i + 1).padStart(4, '0');
  const frontmatter = i % 3 === 0
    ? { mi_type: 'note', mi_id: `N-${id}`, mi_order: i }
    : i % 3 === 1
      ? { mi_type: 'issue', mi_id: `T-${id}`, title: `합성 이슈 ${id}`, level: 'task', status: 'todo' }
      : { mi_type: 'plan', mi_id: `PL-00${id}`, product: `P-${i % 100}`, plan: `합성 계획 ${id}` };
  const path = `MI/${frontmatter.mi_type}/${frontmatter.mi_id}.md`;
  return { path, cache: { frontmatter }, text: `---\n${JSON.stringify(frontmatter)}\n---\n합성 본문` };
});
const byPath = new Map(files.map(file => [file.path, file]));

async function measure(warm: boolean): Promise<number> {
  const adapter = {
    exists: async (path: string) => byPath.has(path),
    read: async (path: string) => byPath.get(path)!.text,
  };
  const app = {
    vault: {
      adapter, on() {},
      getMarkdownFiles: () => files,
      getFileByPath: (path: string) => byPath.get(path),
      read: ({ path }: { path: string }) => adapter.read(path),
    },
    metadataCache: {
      on() {},
      getFileCache: (file: typeof files[number]) => warm ? file.cache : null,
    },
  } as unknown as App;
  const cleanups: Array<() => void> = [];
  const plugin = { registerEvent() {}, register: (fn: () => void) => cleanups.push(fn) } as unknown as Plugin;
  const start = performance.now();
  const data = await createWorkspaceData(app, plugin, { parse: JSON.parse, stringify: JSON.stringify });
  const elapsed = performance.now() - start;
  for (const cleanup of cleanups) cleanup();
  assert.equal(data.notes.size + data.issues.size + data.plans.size, files.length);
  return elapsed;
}

async function median(warm: boolean): Promise<number> {
  const times: number[] = [];
  for (let i = 0; i < 5; i++) times.push(await measure(warm));
  return Number(times.sort((a, b) => a - b)[2].toFixed(2));
}

async function main() {
  const bundleBytes = statSync('dist/main.js').size;
  const warmIndexMs = await median(true);
  const coldIndexMs = await median(false);
  console.log(JSON.stringify({ bundleBytes, warmIndexMs, coldIndexMs, files: files.length }));
}

void main();
