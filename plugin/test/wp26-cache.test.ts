import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import test, { type TestContext } from 'node:test';
import type { App, Plugin } from 'obsidian';
import { createWorkspaceData } from '../src/data/workspace';

const indexPath = 'MI/.mi/cache/index.json';
const note = (id: string) => ({
  path: `MI/노트/${id}.md`, stat: { mtime: 1234, size: 64 },
  fields: { mi_type: 'note', mi_id: id, mi_order: 20 },
});
type File = ReturnType<typeof note>;
const entry = (file: File) => ({ ...file.stat, fields: { ...file.fields, mi_order: 10 } });
const source = (fields: object) => `---\n${JSON.stringify(fields)}\n---\n합성 본문`;

function fixture(t: TestContext, files: File[], snapshot: unknown) {
  const vault = new EventEmitter();
  const metadata = new EventEmitter();
  const cache = new Map<string, { frontmatter?: object }>();
  const reads: string[] = [], lookups: string[] = [], internalReads: string[] = [];
  const app = {
    vault: {
      adapter: {
        exists: async (path: string) => path === indexPath || path === 'MI' || path === 'MI/.mi' || path === 'MI/.mi/cache',
        read: async (path: string) => {
          internalReads.push(path);
          return typeof snapshot === 'string' ? snapshot : JSON.stringify(snapshot);
        },
        process: async (path: string, update: (text: string) => string) => {
          vault.emit(path, JSON.parse(update('')));
        },
      },
      getFolderByPath: () => ({}),
      getMarkdownFiles: () => files,
      getFileByPath: (path: string) => files.find(file => file.path === path) ?? null,
      read: async (file: File) => {
        reads.push(file.path);
        return read(file);
      },
      on: vault.on.bind(vault),
    },
    metadataCache: {
      on: metadata.on.bind(metadata),
      getFileCache: (file: File) => { lookups.push(file.path); return cache.get(file.path); },
    },
  } as unknown as App;
  const plugin = { registerEvent() {}, register: (cleanup: () => void) => t.after(cleanup) } as unknown as Plugin;
  let read = async (file: File) => source(file.fields);
  return {
    vault, cache, metadata, reads, lookups, internalReads,
    start(load = read) {
      read = load;
      return createWorkspaceData(app, plugin, { parse: JSON.parse, stringify: JSON.stringify });
    },
    async saved(timeout = 3000) {
      const [value] = await once(vault, indexPath, { signal: AbortSignal.timeout(timeout) });
      return value;
    },
  };
}

test('shared IDs choose ctime then path across mixed cache hits, renames and a restart', async t => {
  const copy = (name:string, ctime:number) => {
    const file = note('N-0001');
    return {...file,path:'MI/노트/'+name+'.md',stat:{...file.stat,ctime}};
  };
  const a=copy('a',20), b=copy('b',10), c=copy('c',10);
  const files=[a,b,c];
  const f=fixture(t,files,{v:2,files:{[c.path]:entry(c)}});
  f.cache.set(a.path,{frontmatter:a.fields});
  const data=await f.start();
  const owner=()=>data.notes.get('N-0001')?.path;
  assert.equal(owner(),b.path);
  assert.equal(data.tree?.duplicates?.size,2);
  assert.equal(data.linkInfo(c.path),undefined);
  const snapshot=await f.saved();
  const warm=fixture(t,[c,b,a],snapshot);
  assert.equal((await warm.start()).notes.get('N-0001')?.path,b.path);
  assert.deepEqual(warm.reads,[]);
  const late=copy('later',1);
  files.push(late);
  f.cache.set(late.path,{frontmatter:late.fields});
  f.vault.emit('create',late);
  const old=b.path;
  b.path='MI/노트/z.md';
  f.cache.set(b.path,{frontmatter:b.fields});
  f.vault.emit('rename',b,old);
  assert.equal(data.tree?.duplicates?.has(b.path),false);
  assert.equal(owner(),b.path);
  f.metadata.emit('changed',b,'edit',{frontmatter:b.fields});
  assert.equal(owner(),b.path);
  f.metadata.emit('changed',b,'other',{frontmatter:{...b.fields,mi_id:'N-0002'}});
  assert.equal(data.notes.get('N-0002')?.path,b.path);
  assert.equal(owner(),c.path);
  const promoted=files.find(file=>file.path===owner())!;
  const prev=promoted.path;
  promoted.path='outside.md';
  f.vault.emit('rename',promoted,prev);
  assert.equal(owner(),a.path);
  f.vault.emit('delete',files.find(file=>file.path===owner()));
  assert.ok(owner());
  assert.equal(data.tree?.duplicates?.size,0);
});

test('v2 snapshot with matching stat skips the read and preserves Obsidian cache priority', async t => {
  const a = note('N-0001'), b = note('N-0002'), plain = note('N-0003');
  const f = fixture(t, [a, b, plain], {
    v: 2, files: { [a.path]: entry(a), [b.path]: entry(b), [plain.path]: entry(plain) },
  });
  f.cache.set(b.path, { frontmatter: b.fields });
  f.cache.set(plain.path, {});
  const data = await f.start();
  assert.deepEqual(f.reads, []);
  assert.deepEqual(f.internalReads, [indexPath]);
  assert.equal(data.notes.get('N-0001')?.order, 10);
  assert.equal(data.notes.get('N-0002')?.order, 20);
  assert.equal(data.notes.has('N-0003'), false);
  f.lookups.length = 0;
  f.metadata.emit('resolved');
  assert.deepEqual(f.lookups, []);
  f.metadata.emit('changed', a, source(a.fields), { frontmatter: a.fields });
  assert.equal(data.notes.get('N-0001')?.order, 20);
});

test('changed mtime or size is re-read even within the same second', async t => {
  const a = note('N-0001'), b = note('N-0002'), c = note('N-0003');
  const f = fixture(t, [a, b, c], { v: 2, files: {
    [a.path]: { ...entry(a), mtime: 1233 }, [b.path]: { ...entry(b), size: 63 }, [c.path]: entry(c),
  } });
  const data = await f.start();
  assert.deepEqual(f.reads, [a.path, b.path]);
  assert.equal(data.notes.get('N-0001')?.order, 20);
  assert.equal(data.notes.get('N-0002')?.order, 20);
  assert.equal(data.notes.get('N-0003')?.order, 10);
});

test('added file without entry is read and deleted or renamed paths are dropped on save', async t => {
  const added = note('N-0001'), deleted = note('N-0002'), moved = note('N-0003');
  const f = fixture(t, [added, moved], { v: 2, files: {
    [deleted.path]: entry(deleted), 'MI/노트/이전.md': entry(moved),
  } });
  const data = await f.start();
  assert.deepEqual(f.reads, [added.path, moved.path]);
  assert.equal(data.notes.has('N-0002'), false);
  assert.equal(data.notes.get('N-0003')?.path, moved.path);
  assert.deepEqual(await f.saved(), { v: 2, files: {
    [added.path]: { ...added.stat, fields: added.fields }, [moved.path]: { ...moved.stat, fields: moved.fields },
  } });
});

test('old format snapshot is stale but still the unreadable fallback', async t => {
  const a = note('N-0001'), b = note('N-0002');
  const f = fixture(t, [a, b], { [a.path]: entry(a).fields, [b.path]: entry(b).fields });
  const data = await f.start(async file => {
    if (file === b) throw Error('Fixture read failure');
    return source(file.fields);
  });
  assert.deepEqual(f.reads, [a.path, b.path]);
  assert.equal(data.notes.get('N-0001')?.order, 20);
  assert.equal(data.notes.get('N-0002')?.order, 10);
  assert.deepEqual(await f.saved(), { v: 2, files: { [a.path]: { ...a.stat, fields: a.fields } } });
});

test('a stale v2 fallback cannot certify unread fields with the current stat', async t => {
  const a = note('N-0001');
  const f = fixture(t, [a], { v: 2, files: { [a.path]: { ...entry(a), mtime: 1233 } } });
  const data = await f.start(async () => { throw Error('Fixture read failure'); });
  assert.deepEqual(f.reads, [a.path]);
  assert.equal(data.notes.get('N-0001')?.order, 10);
  const saved = await f.saved();
  assert.notEqual(saved.files[a.path]?.mtime, 1234);
  f.metadata.emit('changed', a, source(entry(a).fields), { frontmatter: entry(a).fields });
  assert.deepEqual((await f.saved(15000)).files[a.path], entry(a));
});

test('a stat change before the deferred save cannot certify older fields', async t => {
  const a = note('N-0001');
  const f = fixture(t, [a], {});
  await f.start();
  a.stat.mtime++;
  const saved = await f.saved();
  assert.notEqual(saved.files[a.path]?.mtime, 1235);
});

test('corrupt snapshot falls back to reading', async t => {
  const a = note('N-0001');
  for (const snapshot of ['{', { v: 2, files: [] }, { v: 2, files: null },
    { v: 1, files: { [a.path]: entry(a) } }]) {
    const f = fixture(t, [a], snapshot);
    const data = await f.start();
    assert.deepEqual(f.internalReads, [indexPath]);
    assert.deepEqual(f.reads, [a.path]);
    assert.equal(data.notes.get('N-0001')?.order, 20);
  }
});

test('malformed v2 stat or rejected fields force a read only for the invalid entry', async t => {
  const a = note('N-0001'), b = note('N-0002');
  for (const bad of [{ mtime: '1234' }, { size: '64' }, { fields: null },
    { fields: { ...a.fields, mi_type: 'invalid' } }, { fields: { mi_type: 'note', mi_id: 'bad' } }]) {
    const f = fixture(t, [a, b], { v: 2, files: { [a.path]: { ...entry(a), ...bad }, [b.path]: entry(b) } });
    const data = await f.start();
    assert.deepEqual(f.reads, [a.path]);
    assert.equal(data.notes.get('N-0001')?.order, 20);
    assert.equal(data.notes.get('N-0002')?.order, 10);
  }
});

test('wrong optional fields in a matching snapshot do not hide a note or require a body read',async t=>{
  const file=note('N-0001');
  const f=fixture(t,[file],{v:2,files:{[file.path]:{...entry(file),fields:{...file.fields,mi_order:'10',tags:'ai, mi-table'}}}});
  const data=await f.start();
  assert.deepEqual(f.reads,[]);
  assert.equal(data.notes.get('N-0001')?.order,0);
  assert.equal(data.notes.get('N-0001')?.page,'table');
});

test('snapshot save writes v2 with stats only for indexed paths during startup reads', async t => {
  const a = note('N-0001'), pending = note('N-0002'), plain = note('N-0003');
  const f = fixture(t, [a, pending, plain], {});
  f.cache.set(a.path, { frontmatter: a.fields });
  f.cache.set(plain.path, {});
  let midScan: unknown;
  const data = await f.start(async file => {
    f.metadata.emit('changed', a, source(a.fields), { frontmatter: a.fields });
    midScan = await f.saved();
    return source(file.fields);
  });
  assert.deepEqual(midScan, { v: 2, files: { [a.path]: { ...a.stat, fields: a.fields } } });
  assert.equal(data.notes.size, 2);
});

test('lost first read retries only the missing note, without publishing an empty snapshot', {timeout:8000}, async t => {
  const a = note('N-0001');
  const f = fixture(t, [a], {});
  let late!: (value: string) => void;
  const saved = f.saved(7000);
  const data = await f.start(async file => {
    if (f.reads.length === 1) {
      f.metadata.emit('changed', note('N-0002'), '', {});
      return new Promise<string>(resolve => { late = resolve; });
    }
    return source(file.fields);
  });
  late(source({...a.fields, mi_order:999}));
  assert.deepEqual(await saved, {v:2, files:{[a.path]:{...a.stat, fields:a.fields}}});
  assert.deepEqual(f.reads,[a.path,a.path]);
  assert.equal(data.notes.get('N-0001')?.order,20);
});

test('safe index · a late change cannot resurrect a deleted file or replace its successor',async t=>{
  const a=note('N-0001'), files=[a];
  const f=fixture(t,files,{});
  const data=await f.start();
  files.pop();
  f.vault.emit('delete',a);
  f.metadata.emit('changed',a,source(a.fields),{frontmatter:a.fields});
  assert.equal(data.notes.size,0);
  const b={...note('N-0002'),path:a.path};
  files.push(b);
  f.cache.set(b.path,{frontmatter:b.fields});
  f.vault.emit('create',b);
  f.metadata.emit('changed',a,source(a.fields),{frontmatter:a.fields});
  assert.equal(data.noteIdAt!(a.path),'N-0002');
});

test('safe index · a late change cannot beat the current cache for the same file',async t=>{
  const a=note('N-0001'), f=fixture(t,[a],{});
  const latest={...a.fields,mi_order:42};
  let disk=a.fields;
  const data=await f.start(async()=>source(disk));
  disk=latest;
  f.cache.set(a.path,{frontmatter:latest});
  f.metadata.emit('changed',a,source(latest),{frontmatter:latest});
  f.metadata.emit('changed',a,source(a.fields),{frontmatter:a.fields});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(data.notes.get(a.fields.mi_id)?.order,42);
  assert.equal((await f.saved()).files[a.path].fields.mi_order,42);
});

test('safe index · stat change during cold read does not certify stale bytes',async t=>{
  const a=note('N-0001'), f=fixture(t,[a],{});
  const data=await f.start(async file=>{
    if (f.reads.length===1) {
      file.stat.mtime++;
      return source({...file.fields,mi_order:1});
    }
    return source(file.fields);
  });
  assert.equal(data.notes.get(a.fields.mi_id)?.order,20);
  assert.equal((await f.saved()).files[a.path].fields.mi_order,20);
});
