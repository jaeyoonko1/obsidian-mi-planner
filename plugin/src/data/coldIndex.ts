import type { App } from 'obsidian';
import { readFile, realpath } from 'node:fs';
import { resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { assertVaultPath } from './conflict';

const canonical = promisify(realpath.native);
const read = promisify(readFile);
const maxBytes = 64 * 1024;

// Refill each slot as it finishes so a slow file cannot stall the whole batch.
export async function readPool(paths: string[], concurrency: number, load: (path: string) => Promise<void>,
                               disposed: () => boolean): Promise<void> {
  let cursor = 0;
  const drain = async () => {
    while (!disposed() && cursor < paths.length) await load(paths[cursor++]);
  };
  try {
    await Promise.all(Array.from({ length: Math.min(paths.length, concurrency) }, drain));
  } catch (error) {
    cursor = paths.length;
    throw error;
  }
}

// The desktop Vault read queue is also busy building Obsidian's own index.
// Only read Markdown files already enumerated by the local adapter. The host
// handles normal edits, large files, remote adapters and changing paths.
export async function coldIndex(app:App, paths:string[], receive:(path:string,header:string)=>void,
                                disposed:()=>boolean, pending?: ReadonlySet<string>):Promise<number> {
  const adapter = app.vault.adapter;
  if (paths.length < 512 || !('getBasePath' in adapter) || typeof adapter.getBasePath !== 'function') return 0;
  const base = await canonical(adapter.getBasePath());
  let count = 0;
  async function load(path:string) {
    if (disposed()) return;
    assertVaultPath(path);
    const file = app.vault.getFileByPath(path);
    if (!file || file.path !== path || file.stat.size > maxBytes || !path.endsWith('.md')) return;
    const target = resolve(base,path);
    if (!target.startsWith(base + sep)) throw Error('색인 경로가 볼트 밖에 있습니다.');
    const source = await canonical(target).catch(()=>null);
    if (!source) return;
    if (source !== target) throw Error('다른 경로로 연결된 색인 파일입니다. ' + path);
    // Obsidian may have resolved this miss while the filesystem request was queued.
    if (disposed() || (pending && !pending.has(path)) || app.vault.getFileByPath(path) !== file) return;
    const bytes = await read(source).catch(() => null);
    if (!bytes || bytes.length > maxBytes || disposed() || app.vault.getFileByPath(path) !== file) return;
    const text = bytes.toString('utf8');
    const header = /^\uFEFF?---[ \t]*\r?\n[\s\S]*?^---[ \t]*(?:\r?\n|$)/m.exec(text);
    receive(path,header?.index===0 ? header[0] : '');
    count++;
  }
  // Keep the shared filesystem queue responsive to the host's own metadata reads.
  await readPool(paths, 128, load, disposed);
  return count;
}
