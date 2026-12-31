// 0.8.21에서 실패하는 시험. plugin/test/에 복사하고 `npm test`로 돌린다. 자료는 모두 가상이다.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import type { Context } from '../src/contract';
import { actions } from '../src/actions';
import type { App, Plugin } from 'obsidian';
import { splitDocument } from '../src/data/document';
import { createWorkspaceData } from '../src/data/workspace';

// Coerces bare numbers like Obsidian's YAML reader does.
const yaml = {
  parse: (text: string) => Object.fromEntries(text.split(/\r?\n/).filter(line => /^\w+:/.test(line)).map(line => {
    const at = line.indexOf(':'), raw = line.slice(at + 1).trim();
    return [line.slice(0, at), /^["[{]/.test(raw) ? JSON.parse(raw) : /^\d+(\.\d+)?$/.test(raw) ? Number(raw) : raw];
  })),
  stringify: (fields: object) => Object.entries(fields).map(([key, value]) =>
    key + ': ' + (typeof value === 'string' && !/^\d/.test(value) ? value : JSON.stringify(value))).join('\n') + '\n',
};

// Files are bytes, so a wrong decode is as destructive here as on disk.
function fixture(initial: Record<string, string | Uint8Array>) {
  const files = new Map(Object.entries(initial).map(([path, value]) => [path, Buffer.from(value as string)]));
  const folders = new Set(['MI', 'MI/.mi', 'MI/노트', 'MI/이슈', 'MI/제품', 'MI/제품/합성']);
  const metadata = new EventEmitter(), events = new EventEmitter();
  const notices: string[] = [], cleanups: (() => void)[] = [];
  const hidden = (path: string) => path.split('/').some(part => part.startsWith('.'));
  const read = (path: string) => { assert.ok(files.has(path), 'missing ' + path); return files.get(path)!.toString('utf8'); };
  const stats = new Map<string, object>();
  const entry = (path: string) => {
    if (!stats.has(path)) stats.set(path, { path, stat: { mtime: 1, ctime: 1, size: files.get(path)!.length } });
    return stats.get(path)!;
  };
  const file = (path: string) => files.has(path) && !hidden(path) ? entry(path) : null;
  const folder = (path: string) => folders.has(path) ? { path, children: [] } : null;
  const put = (path: string, text: string) => { files.set(path, Buffer.from(text)); };
  const visible = () => [...files.keys()].filter(path => !hidden(path));
  const vault = {
    adapter: {
      exists: async (path: string) => files.has(path) || folders.has(path),
      read: async (path: string) => read(path), write: async (path: string, text: string) => put(path, text),
      readBinary: async (path: string) => new Uint8Array(files.get(path)!).buffer,
      process: async (path: string, fn: (text: string) => string) => { const next = fn(read(path)); put(path, next); return next; },
      mkdir: async (path: string) => { folders.add(path); },
      copy: async (from: string, to: string) => { files.set(to, files.get(from)!); },
      rename: async (from: string, to: string) => { files.set(to, files.get(from)!); files.delete(from); },
      trashSystem: async () => false, trashLocal: async (path: string) => { files.delete(path); },
      list: async () => ({ files: [], folders: [] }),
    },
    getFileByPath: file, getFolderByPath: folder, getAbstractFileByPath: (path: string) => file(path) ?? folder(path),
    getFiles: () => visible().map(entry), getAllFolders: () => [...folders].map(folder),
    getMarkdownFiles: () => visible().filter(path => path.endsWith('.md')).map(entry),
    read: async ({ path }: { path: string }) => read(path), cachedRead: async ({ path }: { path: string }) => read(path),
    readBinary: async ({ path }: { path: string }) => new Uint8Array(files.get(path)!).buffer,
    createFolder: async (path: string) => { folders.add(path); }, trash: async ({ path }: { path: string }) => { files.delete(path); },
    create: async (path: string, text: string) => { assert.ok(!files.has(path)); put(path, text); return entry(path); },
    createBinary: async (path: string, bytes: ArrayBuffer) => { files.set(path, Buffer.from(bytes)); return entry(path); },
    copy: async ({ path }: { path: string }, to: string) => { files.set(to, files.get(path)!); return entry(to); },
    process: async ({ path }: { path: string }, fn: (text: string) => string) => { const next = fn(read(path)); put(path, next); return next; },
    on: events.on.bind(events),
  };
  const app = {
    vault, fileManager: { trashFile: async ({ path }: { path: string }) => { files.delete(path); return true; } },
    metadataCache: { on: metadata.on.bind(metadata), resolvedLinks: {}, getFileCache: ({ path }: { path: string }) => {
      try { return { frontmatter: splitDocument(read(path), yaml).fields }; } catch { return {}; }
    } },
  } as unknown as App;
  const plugin = { registerEvent() {}, register: (fn: () => void) => cleanups.push(fn) } as unknown as Plugin;
  return { files, read, notices, app, close: () => cleanups.forEach(fn => fn()),
    setup: () => createWorkspaceData(app, plugin, yaml, (message => { notices.push(message); }) as never) };
}

const notePath = 'MI/노트/합성.md';
const note = '---\nmi_type: note\nmi_id: N-0001\n---\n처음 글\n';

const R='MI/.mi/recovery.json', B='MI/노트/둘째.md';
const id='11111111-1111-4111-8111-111111111111';
const h='---\nmi_type: note\nmi_id: N-0001\n---\n';
const context = (data: unknown) => ({ data, notify() {}, me: '합성인' }) as unknown as Context;

const text1 = h + '첫 줄\n둘째 줄\n', typed = h + '첫 줄\n둘째 줄\n쓰던 글\n';
const J = 'MI/일지/2026/2026-12-31.md', T = 'MI/이슈/T-0001.md';
const saving = (writes: object[], before: unknown[], finish = true) => JSON.stringify({ [id]: { label: '노트 편집', writes, before, saving: true, finish: finish || undefined } });
const everywhere = (files: Map<string, Buffer>, text: string) => [...files].some(([path, value]) => path !== R && value.toString('utf8') === text);
const quiet = async <T>(run: () => Promise<T>) => { const { error } = console; console.error = () => {}; try { return await run(); } finally { console.error = error; } };

test('기준 · 꺼진 저장을 마저 한다', async t => {
  const f = fixture({ [notePath]: text1, [R]: saving([{ path: notePath, text: typed, expected: text1 }], [text1]) }); t.after(f.close);
  await f.setup();
  assert.equal(f.read(notePath), typed);
});

test('기준 · 바깥에서 새로 쓴 글은 덮지 않는다', async t => {
  const f = fixture({ [notePath]: text1 + '바깥 글\n', [R]: saving([{ path: notePath, text: typed, expected: text1 }], [text1]) }); t.after(f.close);
  await f.setup();
  assert.equal(f.read(notePath), text1 + '바깥 글\n');
  assert.ok(everywhere(f.files, typed));
});

test('R-01 · 한글 글자 중간에서 잘린 노트도 되살린다', async t => {
  const bytes = Buffer.from(typed);
  const f = fixture({ [notePath]: bytes.subarray(0, bytes.length - 3), [R]: saving([{ path: notePath, text: typed, expected: text1 }], [text1]) }); t.after(f.close);
  await quiet(() => f.setup());
  assert.equal(f.read(notePath), typed);
});

test('R-02 · 속성만 바꾸다 잘린 노트를 되살리거나 알린다', async t => {
  const f = fixture({ [notePath]: h.replace(/---\n$/, 'mi_order: 7\n---\n') + '첫 줄\n둘',
    [R]: saving([{ path: notePath, fields: { mi_order: 7 }, expected: text1 }], [text1], false) }); t.after(f.close);
  await f.setup();
  assert.ok(f.read(notePath).includes('둘째 줄') || f.notices.length > 0, '노트가 잘린 채 알림도 없다');
});

test('R-03 · 되돌리기를 쓰다 잘린 노트를 되살리거나 알린다', async t => {
  const f = fixture({ [notePath]: h + '첫 줄\n둘', [R]: JSON.stringify({ [id]: { label: '노트 편집', changes: [{ path: notePath, before: typed, after: text1 }] } }) }); t.after(f.close);
  await f.setup();
  assert.ok(f.read(notePath) === text1 || f.notices.length > 0, '노트가 잘린 채 알림도 없다');
});

test('R-04 · 바깥에서 줄인 글을 덮기 전에 보관에 남긴다', async t => {
  const short = h + '첫 줄\n';
  const f = fixture({ [notePath]: short, [R]: saving([{ path: notePath, text: typed, expected: text1 }], [text1]) }); t.after(f.close);
  await f.setup();
  assert.ok(everywhere(f.files, short), '줄인 글이 파일에도 보관에도 없다');
});

// Stop right after the first of two files is written, then start again.
for (const [name, run] of [
  ['이슈 완료', data => actions(context(data)).patchIssue('T-0001', { status: 'done' })],
  ['이슈 제목 바꾸기', data => actions(context(data)).patchIssue('T-0001', { title: '바뀐 제목' })],
] as [string, (data: Awaited<ReturnType<ReturnType<typeof fixture>['setup']>>) => Promise<void>][]) {
  test('R-05 · ' + name + ' 도중 꺼져도 이슈와 일지가 같다', async t => {
    const f = fixture({ [T]: '---\nmi_type: issue\nmi_id: T-0001\ntitle: 합성\nlevel: issue\nstatus: todo\nplanned: 2026-12-31\n---\n',
      [J]: '---\nmi_type: journal\nmi_id: jr/2026-12-31\n---\n- [ ] 합성 [[T-0001]]\n' }); t.after(f.close);
    const data = await f.setup(), start = f.read(T);
    let stopped: Map<string, Buffer> | undefined;
    const set = f.files.set.bind(f.files);
    f.files.set = (path, value) => { set(path, value); if (path === T && !stopped) stopped = new Map(f.files); return f.files; };
    await run(data);
    assert.ok(stopped && f.read(T) !== start);
    const g = fixture(Object.fromEntries(stopped)); t.after(g.close);
    await g.setup();
    assert.equal(g.read(J), f.read(J));
  });
}

test('R-06 · 새 노트를 바깥에서 옮겼으면 옛 자리에 또 만들지 않는다', async t => {
  const f = fixture({ [B]: typed, [R]: saving([{ path: notePath, text: typed, expected: null }], [null]) }); t.after(f.close);
  await f.setup();
  assert.ok(!f.files.has(notePath), '같은 번호의 노트가 둘이 됐다');
});
