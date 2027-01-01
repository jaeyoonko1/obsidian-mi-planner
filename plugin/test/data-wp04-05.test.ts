import assert from 'node:assert/strict';
import { moveEntry, setBranchColor, newChild, renameEntry, trashEntry, watchNote } from '../src/data/folderNotes';
import { noteBranchPaths, assertMove, available, conversion, folderBody, isBody, noteTree, treePath, zone } from '../src/core/noteTree';
import type { Context } from '../src/contract';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import type { App, Plugin } from 'obsidian';
import { createWorkspaceData, searchIndex } from '../src/data/workspace';
import { backlinks, stepBacklinks } from '../src/data/backlinks';
import { Conflict } from '../src/data/conflict';
import { replaceFrontmatter, splitDocument } from '../src/data/document';
import { BodySearch, saveReplacement } from '../src/editor/findDocuments';
import { PLAN_COLUMNS } from '../src/core/plan/table';
import { sha256 } from '../src/core/hash';
import { prepareNoteDrop, putNoteDrop, undoDrops } from '../src/data/dropNote';
import { fileLink } from '../src/core/markdown/fileLink';
import { fileDrop } from '../src/data/treeDrop';
import { Store } from '../src/data/store';
import { ColumnSession } from '../src/editor/columnSession';
import { packWrites } from '../src/pack/pack';
import { archiveRoot } from '../src/data/backup';
import { join, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { followLink, previewLink } from '../src/editor/links';
import { assignNumber } from '../src/actions';
import { ancestorColor, noteIconGroups, noteIconColors, ownNoteIcon, readSaturation } from '../src/core/noteTree';
import { isDeepStrictEqual } from 'node:util';
import { pageFamily, pageFolder } from '../src/views/pageModel';

const yaml = { parse: JSON.parse, stringify: JSON.stringify };
const issuePath = 'MI/이슈/T-0001.md';
const notePath = 'MI/노트/N-0001.md';
const journalPath = 'MI/일지/2026/2026-12-15.md';
const issueFields = { mi_type: 'issue', mi_id: 'T-0001', title: '합성 BSP', level: 'issue', status: 'todo', step: 'S-000001' };
const document = (fields: object, body = '') => `---\n${JSON.stringify(fields)}\n---\n${body}`;

function fixture(initial: Record<string, string> = {}, parser = yaml) {
  const files = new Map(Object.entries(initial));
  const folders = new Set(['MI', ...Object.keys(initial).map(path => path.slice(0, path.lastIndexOf('/')))]);
  const removed = new Map<string, string>();
  const metadata = new EventEmitter();
  const vaultEvents = new EventEmitter();
  const cleanups: Array<() => void> = [];
  const abstract = (path: string) => ({ path });
  const hide = (path: string) => path.split('/').some(part => part.startsWith('.'));
  const visibleFile = (path: string) => files.has(path) && !hide(path) ? abstract(path) : null;
  const visibleFolder = (path: string) => folders.has(path) && !hide(path) ? {path,children:[...files.keys()].filter(p=>p.startsWith(path+'/'))} : null;
  const requireInternal = (path: string) => assert.ok(hide(path), `expected adapter-only path: ${path}`);
  const requireVisible = (path: string) => assert.ok(!hide(path), `native Vault cannot see: ${path}`);
  const read = (path: string): string => {
    const content = files.get(path);
    if (content === undefined) throw new Error(`Missing fixture file: ${path}`);
    return content;
  };
  let beforeProcess: ((path: string) => void) | undefined;
  const change = (path: string) => {
    if (path.endsWith('.md')) {
      const content = read(path);
      if (path.startsWith('MI/')) metadata.emit('changed', abstract(path), content, { frontmatter: splitDocument(content, parser).fields });
    }
    vaultEvents.emit('modify', abstract(path));
  };
  const adapter = {
    stat: async (path:string) => files.has(path) ? {type:'file',mtime:1,size:Buffer.byteLength(read(path))} : null,
    list: async (dir:string) => ({
      files:[...files.keys()].filter(p => p.slice(0,p.lastIndexOf('/'))===dir),
      folders:[...folders].filter(p => p.slice(0,p.lastIndexOf('/'))===dir),
    }),
    exists: async (path: string) => (requireInternal(path), files.has(path) || folders.has(path)),
    read: async (path: string) => (requireInternal(path), read(path)),
    mkdir: async (path: string) => { requireInternal(path); folders.add(path); },
    write: async (path: string, text: string) => { requireInternal(path); files.set(path, text); },
    process: async (path: string, fn: (text: string) => string) => {
      requireInternal(path);
      const result = fn(read(path));
      files.set(path, result);
      return result;
    },
    rename: async (from:string,to:string) => {
      requireInternal(from); requireInternal(to);
      assert.ok(!files.has(to)); files.set(to,read(from)); files.delete(from);
    },
    trashSystem: async () => false,
    trashLocal: async (path: string) => { requireInternal(path); removed.set(path, read(path)); files.delete(path); },
  };
  const app = {
    vault: {
      adapter,
      getFileByPath: visibleFile,
      getFolderByPath: visibleFolder,
      getAbstractFileByPath: (path: string) => visibleFile(path) ?? visibleFolder(path),
      getFiles: () => [...files.keys()].filter(path => !hide(path)).map(path=>({path,stat:{size:Buffer.byteLength(read(path)),mtime:1}})),
      getAllFolders: () => [...folders].filter(path => !hide(path)).map(visibleFolder),
      trash: async ({path}: {path:string}, system:boolean) => {
        assert.equal(system,false);
        for (const key of [...files.keys()]) if (key === path || key.startsWith(path+'/')) {
          removed.set(key, read(key));
          files.delete(key);
          vaultEvents.emit('delete', abstract(key));
        }
        folders.delete(path);
      },
      getMarkdownFiles: () => [...files.keys()].filter(path => !hide(path) && path.endsWith('.md')).map(abstract),
      // Obsidian drops a BOM here but not in process().
      cachedRead: async ({ path }: { path: string }) => (requireVisible(path), read(path)),
      read: async ({ path }: { path: string }) => (requireVisible(path), read(path).replace(/^\ufeff/, '')),
      readBinary: async ({path}:{path:string})=>new TextEncoder().encode(read(path)).buffer,
      createFolder: async (path: string) => { requireVisible(path); folders.add(path); return {path,children:[]}; },
      create: async (path: string, text: string) => {
        requireVisible(path);
        assert.ok(!files.has(path));
        files.set(path, text);
        vaultEvents.emit('create', abstract(path));
        return abstract(path);
      },
      process: async ({ path }: { path: string }, fn: (text: string) => string) => {
        requireVisible(path);
        beforeProcess?.(path);
        const result = fn(read(path));
        files.set(path, result);
        change(path);
        return result;
      },
      createBinary: async (path: string, bytes: ArrayBuffer) => {
        requireVisible(path);
        files.set(path, Buffer.from(bytes).toString('hex'));
      },
      getResourcePath: ({ path }: { path: string }) => `fixture:${path}`,
      on: vaultEvents.on.bind(vaultEvents),
    },
    metadataCache: {
      on: metadata.on.bind(metadata),
      getFileCache: ({ path }: { path: string }) => ({ frontmatter: splitDocument(read(path), parser).fields }),
      resolvedLinks: { [journalPath]: { [issuePath]: 1 }, '외부.md': { [issuePath]: 1 } },
    },
    fileManager: {
      trashFile: async ({ path }: { path: string }) => {
        if (folders.has(path)) {
          assert.ok(![...files.keys()].some(file => file.startsWith(path+'/')));
          folders.delete(path);
          return true;
        }
        removed.set(path, read(path));
        files.delete(path);
        vaultEvents.emit('delete', abstract(path));
        return true;
      },
      renameFile: async ({ path }: { path: string }, to: string) => {
        files.set(to, read(path));
        files.delete(path);
        vaultEvents.emit('rename', abstract(to), path);
      },
      getAvailablePathForAttachment: async (name: string) => 'other/' + name,
      processFrontMatter: async ({ path }: { path: string }, fn: (fields: Record<string, unknown>) => void) => {
        const before = read(path);
        const { fields } = splitDocument(before, yaml);
        fn(fields);
        files.set(path, replaceFrontmatter(before, fields, yaml));
        change(path);
      },
    },
  } as unknown as App;
  const plugin = {
    registerEvent() {},
    register: (fn: () => void) => cleanups.push(fn),
  } as unknown as Plugin;
  return {
    app, plugin, files, folders, removed, change, vaultEvents,
    setup: () => createWorkspaceData(app, plugin, parser),
    close: () => cleanups.forEach(fn => fn()),
    intercept: (fn: (path: string) => void) => { beforeProcess = fn; },
  };
}

const simpleHeader = { ...yaml, parse(text:string) {
  if (text.includes('broken: [')) throw Error('invalid YAML');
  return Object.fromEntries([...text.matchAll(/^(\w+):[ \t]*['"]?([^'"\r\n# ]+)/gm)].map(m=>[m[1],m[2]]));
} };

test('a stale Step picker snapshot cannot turn a refreshed note into its own duplicate',async t=>{
  const id = 'N-0001';
  const note = (mi_step:string) => document({mi_type:'note',mi_id:id,mi_step});
  const f = fixture({[notePath]:note('S-000001')});
  t.after(f.close);
  const data = await f.setup();
  const snapshot = data.notes.get(id)!;
  const get = data.notes.get;
  data.notes.get = key => key === id ? snapshot : get.call(data.notes,key);
  f.files.set(notePath,note('S-000002'));
  try { f.change(notePath); } finally { data.notes.get = get; }
  assert.equal(data.notes.get(id)?.step,'S-000002');
  assert.equal(data.tree?.duplicates?.has(notePath),false);
});

test('second brain · issue and note copies stay ordinary until assigned a number with undo',async t=>{
  for(const [type,path,id] of [['issue',issuePath,'T-0001'],['note',notePath,'N-0001']]){
    const copy=path.replace('.md','_복사.md');
    const source="\ufeff---\r\nmi_type: "+type+"\r\nmi_id: '"+id+"' # 보존\r\n# {mi_id: "+id+"}\r\ntitle: 합성\r\nlevel: issue\r\nstatus: todo\r\n---\r\n[["+id+"]]\r\n";
    const f=fixture({[path]:source,[copy]:source},simpleHeader);
    t.after(f.close);
    const data=await f.setup();
    const rows=type==='issue'?data.issues:data.notes;
    assert.equal(rows.get(id)?.path,path);
    assert.equal(data.tree?.duplicates?.get(copy),id);
    const opened:string[]=[];
    const ctx={data,select:()=>{},open:(_kind:string,ref:string)=>opened.push(ref),notify:assert.fail} as unknown as Context;
    const target=path.slice(0,-3);
    followLink(ctx,target);
    followLink(ctx,id);
    assert.deepEqual(opened,[id,id]);
    assert.equal(previewLink(ctx,target).title,rows.get(id)?.title);
    assert.equal(noteTree(data.notes.values(),{},data.tree).get(copy)?.file,copy);
    const fresh=await assignNumber(data,copy,id);
    assert.equal(rows.get(fresh)?.path,copy);
    assert.equal(f.files.get(copy),source.replace(id,fresh));
    assert.equal(f.files.get(path),source);
    await data.undo(copy);
    assert.equal(f.files.get(copy),source);
    assert.equal(data.tree?.duplicates?.get(copy),id);
    await f.app.fileManager.trashFile(f.app.vault.getFileByPath(path)!);
    assert.equal(rows.get(id)?.path,copy);
    await assert.rejects(()=>assignNumber(data,copy,id));
  }
});

test('second brain · conversion keeps BOM, comments, body and line endings, rejects broken YAML',async t=>{
  for(const source of ['합성\n본문','\ufeff---\r\n# 유지\r\ntags: ai\r\nextra: 3\r\n---\r\n원문  \r\n']){
    const f=fixture({[notePath]:source},simpleHeader);
    t.after(f.close);
    const data=await f.setup();
    const id=await assignNumber(data,notePath);
    const eol=source.includes('\r\n')?'\r\n':'\n';
    const fields='mi_type: note'+eol+'mi_id: '+id+eol;
    assert.equal(f.files.get(notePath),source.startsWith('\ufeff')?source.replace('# 유지',fields+'# 유지'):'---\n'+fields+'---\n'+source);
    assert.equal(data.noteIdAt?.(notePath),id);
    await data.undo(notePath);
    assert.equal(f.files.get(notePath),source);
    for(const broken of ['---\nbroken: [\n---\n본문','---\nkey: 1','---\nmi_id: N-0001\n---\n']){
      f.files.set(notePath,broken);
      await assert.rejects(()=>assignNumber(data,notePath),/속성|YAML|번호/);
      assert.equal(f.files.get(notePath),broken);
    }
  }
});

test('second brain · root previews are exact, stale previews fail, user content and edited blocks survive',async t=>{
  const a='AGENTS.md', c='CLAUDE.md';
  for(const initial of [{}, {[a]:'\ufeff내 규칙\r\n끝',[c]:'내용\r\n@AGENTS.md\r\n'}, {[a]:'',[c]:'\ufeff다른 규칙\r\n'}]){
    const f=fixture(initial);
    t.after(f.close);
    const data=await f.setup();
    const agents=data.agents!;
    const preview=await agents.preview();
    assert.equal(preview[0].state,'연결 안 됨');
    assert.equal(f.files.get(a),initial[a]);
    f.files.set(c,'바뀐 파일');
    await assert.rejects(()=>agents.apply(preview,'connect'),/바뀌|바꿨/);
    assert.equal(f.files.get(a),initial[a]);
    if(initial[c]===undefined) f.files.delete(c); else f.files.set(c,initial[c]);
    await agents.apply(preview,'connect');
    for(const row of preview) assert.equal(f.files.get(row.name),(row.before??'')+row.add);
    assert.match(f.files.get(a)!,/<!-- mi:agents -->[\s\S]*MI\/_설명서.md/);
    assert.equal(f.files.get(c)!.split('@AGENTS.md').length,2);
    assert.ok((await agents.preview()).every(row=>row.state==='연결됨'&&!row.add));
    const original=f.files.get(a)!;
    assert.equal(original.includes('\r\n'),!!initial[a]?.includes('\r\n'));
    f.files.set(a,original+'추가한 글');
    await agents.apply(await agents.preview(),'disconnect');
    // Text typed below the block stays on its own line.
    const own=initial[a] ?? '';
    assert.equal(f.files.get(a),own+(own.endsWith('끝') ? '\r\n' : '')+'추가한 글');
    f.files.set(a,original);
    await agents.apply(await agents.preview(),'connect');
    const block=original.match(/<!-- mi:agents -->[\s\S]*?<!-- \/mi:agents -->/)![0];
    const older=block.replace('MI/_설명서.md','옛 문서');
    f.files.set(a,original.replace(block,older).replace(sha256(block),sha256(older)));
    const update=await agents.preview();
    assert.equal(update[0].state,'업데이트 있음');
    await agents.apply(update,'connect');
    assert.equal(f.files.get(a),original);
    f.files.set(a,original.replace('MI/_설명서.md','내 문서'));
    const edited=await agents.preview();
    assert.equal(edited[0].state,'직접 고침');
    await agents.apply(edited,'disconnect');
    assert.match(f.files.get(a)!,/내 문서/);
    assert.equal(f.files.get(c),initial[c]);
    f.files.set(a,original);
    await agents.apply(await agents.preview(),'disconnect');
    assert.equal(f.files.get(a),initial[a]);
    assert.equal(f.removed.has(a),initial[a]===undefined);
    assert.equal(f.removed.has(c),initial[c]===undefined);
    await assert.rejects(()=>data.read(a));
  }
});

test('journal history follows the editor and can recreate a trashed day in either redo order', async t => {
  const f = fixture();
  t.after(f.close);
  const messages: string[] = [];
  const data = await createWorkspaceData(f.app, f.plugin, yaml, message => messages.push(message));
  const a = journalPath.replace('15.md','27.md'), b = journalPath.replace('15.md','22.md');
  const text = document({mi_type:'journal',mi_id:'jr/2026-12-27'},'하나\n둘');
  await data.commit('일지 편집',[{path:a,expected:null,text}]);
  await data.commit('일지 편집',[{path:b,expected:null,text:'나'}]);
  await data.undo(b);
  await data.undo(b);
  assert.equal(await data.read(a),text);
  assert.equal(messages.pop(),'여기서 되돌릴 변경이 없어요.');
  await data.undo(a);
  assert.equal(await data.read(a),null);
  await data.redo(b);
  assert.equal(await data.read(b),'나');
  await data.redo(b);
  assert.equal(messages.pop(),'여기서 다시 실행할 변경이 없어요.');
  await data.redo(a);
  assert.equal(await data.read(a),text);
  await data.undo();
  assert.equal(messages.pop(),'일지 편집을 되돌렸어요.');
});

test('scoped replay skips independent edits but never crosses a shared path even after an ABA change',async t=>{
  const f = fixture();
  t.after(f.close);
  const data = await f.setup();
  await data.commit('연결',[{path:journalPath,expected:null,text:'A'},{path:issuePath,expected:null,text:'B'}]);
  await data.commit('다른 문서',[{path:notePath,expected:null,text:'C'}]);
  await data.undo(journalPath);
  assert.equal(await data.read(notePath),'C');
  assert.equal(await data.read(issuePath),null);
  await data.redo(journalPath);
  await data.commit('수정',[{path:issuePath,expected:'B',text:'D'}]);
  await data.commit('원래 값',[{path:issuePath,expected:'D',text:'B'}]);
  await data.undo(journalPath);
  assert.equal(await data.read(journalPath),'A');
  await data.undo();
  assert.equal(await data.read(issuePath),'D');
  await data.undo();
  f.files.set(journalPath,'외부');
  await assert.rejects(data.undo(journalPath),Conflict);
  assert.equal(await data.read(issuePath),'B');
});

test('Index handles create, metadata change, rename and trash while excluding backups and hidden files', async t => {
  const setup = fixture({
    [issuePath]: document(issueFields),
    'MI/.mi/hidden.md': document({ ...issueFields, mi_id: 'T-0040' }),
    'MI/보관/old.md': document({ ...issueFields, mi_id: 'T-0050' }),
    [journalPath]: document({ mi_type: 'journal', mi_id: 'jr/2026-12-15' }, 'S-000001'),
  });
  const data = await setup.setup();
  t.after(setup.close);
  assert.deepEqual([...data.issues.keys()], ['T-0001']);
  assert.equal(searchIndex(data, 'bsp')[0]?.id, 'T-0001');
  assert.deepEqual(backlinks(setup.app, issuePath), [journalPath, '외부.md']);
  assert.deepEqual((await stepBacklinks(data, 'S-000001', '2026-12-15')).journals, [journalPath]);
  await data.commit('노트 생성', [{ path: notePath, expected: null, text: document({ mi_type: 'note', mi_id: 'N-0001' }) }]);
  assert.equal(data.notes.get('N-0001')?.path, notePath);
  setup.files.set(issuePath, document({ ...issueFields, status: 'hold' }));
  setup.change(issuePath);
  assert.equal(data.issues.get('T-0001')?.status, 'hold');
  await data.move(notePath, 'MI/노트/이동.md');
  assert.equal(data.notes.get('N-0001')?.title, '이동');
  await data.commit('휴지통', [{ path: issuePath, trash: true, expected: setup.files.get(issuePath)! }]);
  assert.ok(setup.removed.has(issuePath));
  assert.equal(data.issues.has('T-0001'), false);
  await data.undo();
  assert.equal(data.issues.get('T-0001')?.status, 'hold');
});

test('Hidden adapter-only state persists, merges external keys and supports board undo', async t => {
  const setup = fixture({ 'MI/.mi/state.json': '{"old":true}' });
  const data = await setup.setup();
  t.after(setup.close);
  assert.equal(data.state('old', false), true);
  setup.files.set('MI/.mi/state.json', '{"old":true,"external":8}');
  await data.remember('panel', ['합성']);
  assert.deepEqual(JSON.parse(setup.files.get('MI/.mi/state.json')!), { old: true, external: 8, panel: ['합성'] });
  assert.equal(data.state('external', 0), 8);
  const board = 'MI/.mi/boards/custom.json';
  await data.commit('보드', [{ path: board, text: '{"positions":{}}', expected: null }]);
  assert.equal(await data.read(board), '{"positions":{}}');
  assert.ok(setup.folders.has('MI/.mi/boards'));
  assert.equal(setup.app.vault.getFileByPath(board), null);
  await data.undo();
  assert.equal(await data.read(board), null);
  await data.redo();
  assert.equal(await data.read(board), '{"positions":{}}');
  assert.equal((await setup.setup()).state('old', false), true);
});

test('safe edit · a stale title edit never renames a replacement at the old path',async t=>{
  const next='MI/노트/이동.md';
  const original=document({mi_type:'note',mi_id:'N-0001'},'옮긴 노트');
  const replacement=document({mi_type:'note',mi_id:'N-0002'},'다른 글');
  const fx=fixture({[notePath]:replacement,[next]:original});
  t.after(fx.close);
  const data=await fx.setup();
  const ctx={data,refresh(){},notify(){}} as unknown as Context;
  await assert.rejects(renameEntry(ctx,notePath,'입력한 제목','N-0001'),/이동|바뀌/);
  assert.equal(fx.files.get(notePath),replacement);
  assert.equal(fx.files.get(next),original);
});

test('safe edit · pack update, undo and redo retain a single BOM',async t=>{
  const path='MI/제품/합성/표.steps.tsv';
  const fx=fixture({[path]:'\ufeff이전\r\n'});
  t.after(fx.close);
  const store=new Store(fx.app,()=>{},yaml);
  const writes=packWrites({entries:[{path,name:'표.steps.tsv',previous:'이전\r\n',text:'\ufeff다음\r\n',status:'changed'}],
    logWrite:{path:'MI/.mi/packs.json',expected:null,text:'{}'},priorVersion:1});
  await store.commit('제품 팩 가져오기',writes);
  assert.equal(fx.files.get(path),'\ufeff다음\r\n');
  await store.undo(path);
  assert.equal(fx.files.get(path),'\ufeff이전\r\n');
  await store.redo(path);
  assert.equal(fx.files.get(path),'\ufeff다음\r\n');
});

test('safe edit · state writers and icon history retain outside CRLF and final newline',async t=>{
  const path='MI/.mi/state.json';
  const fx=fixture({[path]:'{\r\n  "other": 1\r\n}\r\n',[notePath]:document({mi_type:'note',mi_id:'N-0001'})});
  t.after(fx.close);
  const data=await fx.setup();
  function check() {
    assert.match(fx.files.get(path)!,/\r\n$/);
    assert.doesNotMatch(fx.files.get(path)!,/(?<!\r)\n/);
  }
  await data.remember('sample',true);
  check();
  await setBranchColor(data,'N-0001',{shape:'file',color:'blue'},null);
  check();
  await data.undo(path);
  check();
  await data.redo(path);
  check();
  await new Store(fx.app,()=>{},yaml).saveInternal(path,{other:2});
  check();
});

test('safe edit · one undo after reopening restores original bytes and redo restores the edit',async t=>{
  const before='\ufeff'+document({mi_type:'note',mi_id:'N-0001'},'앞\r\n끝');
  const fx=fixture({[notePath]:before});
  t.after(fx.close);
  const data=await fx.setup();
  const open=async()=>new ColumnSession(data,notePath,(await data.read(notePath))!,()=>{});
  const first=await open();
  await first.commit(0,'노트 편집',[{path:notePath,expected:first.frame.columns.parts[0],text:'앞\r\n끝 수정'}]);
  first.close();
  const second=await open();
  assert.ok(await second.replay(true));
  assert.equal(fx.files.get(notePath),before);
  assert.equal(second.text,before.slice(1));
  assert.ok(await second.replay(false));
  assert.equal(fx.files.get(notePath),before+' 수정');
});

test('safe edit · reopened editor cannot undo creation, another note or an outside edit',async t=>{
  const fx=fixture();
  t.after(fx.close);
  const data=await fx.setup();
  const before=document({mi_type:'note',mi_id:'N-0001'},'본문');
  await data.commit('새 노트',[{path:notePath,expected:null,text:before}]);
  const session=new ColumnSession(data,notePath,before,()=>{});
  assert.equal(await session.replay(true),false);
  assert.equal(fx.files.get(notePath),before);
  await data.commit('노트 편집',[{path:notePath,expected:before,text:before+' 바꿈'}]);
  const other='MI/노트/다른.md';
  await data.commit('새 노트',[{path:other,expected:null,text:'다른 글'}]);
  fx.files.set(notePath,before+' 외부');
  const reopened=new ColumnSession(data,notePath,fx.files.get(notePath)!,()=>{});
  assert.equal(await reopened.replay(true),false);
  assert.equal(fx.files.get(notePath),before+' 외부');
  assert.equal(fx.files.get(other),'다른 글');
});

test('safe edit · interrupted save to a deleted note offers its exact text without recreating the file',async t=>{
  const text='---\nmi_id: N-0001\n---\n끝\r\n';
  const fx=fixture({'MI/.mi/recovery.json':JSON.stringify({one:{saving:true,before:['이전'],writes:[{path:notePath,text}]}})});
  t.after(fx.close);
  let open:(()=>Promise<void>)|undefined;
  const store=new Store(fx.app,()=>{},yaml,(_,action)=>{open=action?.run;});
  const shown:string[]=[];
  await store.recoverInterrupted((path,value)=>shown.push(path,value));
  assert.ok(open);
  fx.files.set(notePath,'새 글');
  await open();
  assert.deepEqual(shown,[notePath,text]);
  assert.equal(fx.files.get(notePath),'새 글');
});

test('safe edit · two workspaces keep separate conflict drafts after a sync lock and edits with identical timestamps',async t=>{
  const before=document({mi_type:'note',mi_id:'N-0001'},'원본');
  const fx=fixture({[notePath]:before});
  t.after(fx.close);
  const one=await fx.setup(), two=await fx.setup();
  const first=new ColumnSession(one,notePath,before,()=>{});
  const second=new ColumnSession(two,notePath,before,()=>{});
  fx.intercept(path=>{if(path===notePath) throw Object.assign(Error('locked'),{code:'EBUSY'});});
  const edit=(session:ColumnSession,text:string)=>session.commit(0,'노트 편집',[{path:notePath,expected:'원본',text}]);
  await assert.rejects(edit(first,'첫 창'),/locked/);
  assert.equal(fx.files.get(notePath),before);
  fx.intercept(()=>{});
  fx.files.set(notePath,before+'1');
  fx.files.set(notePath,before+'2');
  await assert.rejects(edit(second,'둘째 창'),Conflict);
  await assert.rejects(edit(first,'첫 창'),Conflict);
  first.close();
  second.close();
  await Promise.all([one.drafts!.flush(),two.drafts!.flush()]);
  const records=Object.values(JSON.parse(fx.files.get('MI/.mi/drafts.json')!)) as {text:string}[];
  assert.deepEqual(records.map(row=>row.text).sort(),['첫 창','둘째 창'].map(s=>before.replace('원본',s)).sort());
  assert.equal(fx.files.get(notePath),before+'2');
});

test('Saving and undoing a file with a BOM keeps the BOM', async t => {
  const original = '\ufeff첫 줄\r\n';
  const setup = fixture({ [journalPath]: original });
  const data = await setup.setup();
  t.after(setup.close);
  await data.commit('일지 편집', [{ path: journalPath, text: '고친 줄\r\n', expected: sha256('첫 줄\r\n') }]);
  assert.equal(setup.files.get(journalPath), '\ufeff고친 줄\r\n');
  await data.undo();
  assert.equal(setup.files.get(journalPath), original);
});

test('Grouped writes roll back and retain the draft when an external write wins the CAS', async t => {
  const original = document(issueFields, '원문');
  const setup = fixture({ [issuePath]: original, [journalPath]: '일지' });
  const data = await setup.setup();
  t.after(setup.close);
  setup.intercept(path => { if (path === journalPath) setup.files.set(journalPath, '외부 수정'); });
  await assert.rejects(data.commit('일지와 이슈 수정', [
    { path: issuePath, fields: { status: 'doing' }, expected: original },
    { path: journalPath, text: '초안', expected: '일지' },
  ]), Conflict);
  assert.equal(setup.files.get(issuePath), original);
  assert.equal(setup.files.get(journalPath), '외부 수정');
  const recovery = setup.files.get('MI/.mi/recovery.json')!;
  assert.match(recovery, /초안/);
  assert.ok([...setup.files.entries()].some(([path, body]) => path.startsWith('MI/.mi/archive/') && body === original));
  setup.intercept(() => undefined);
  await data.commit('일지와 이슈 수정', [
    { path: issuePath, fields: { status: 'doing' } },
    { path: journalPath, text: '수정', expected: sha256('외부 수정') },
  ]);
  await data.undo();
  assert.equal(setup.files.get(issuePath), original);
  assert.equal(setup.files.get(journalPath), '외부 수정');
  await data.redo();
  assert.equal(data.issues.get('T-0001')?.status, 'doing');
  assert.equal(setup.files.get(journalPath), '수정');
  assert.match(setup.files.get('MI/.mi/recovery.json')!, /초안/);
});

test('Plan writes coalesce for 500ms, preserve the memo and reject a stale second edit', async t => {
  const path = 'MI/제품/합성/Plan.md';
  const planFields = { mi_type: 'plan', mi_id: 'PL-000001', product: 'P-000001', plan: 'Plan' };
  const body = `\n| ${PLAN_COLUMNS.join(' | ')} |\n| ${PLAN_COLUMNS.map(() => '---').join(' | ')} |\n| S-000001 | 1 | 합성 | mi |  |  |  |  | 4 |  |  |  |\n\n합성 메모\n`;
  const setup = fixture({ [path]: document(planFields, body) });
  const data = await setup.setup();
  t.after(setup.close);
  const [row] = await data.steps('PL-000001');
  let count = 0;
  setup.intercept(candidate => { if (candidate === path) count++; });
  await Promise.all([
    data.writeSteps('PL-000001', [{ ...row, name: '중간' }]),
    data.writeSteps('PL-000001', [{ ...row, name: '최종' }]),
  ]);
  assert.equal(count, 1);
  assert.equal((await data.steps('PL-000001'))[0].name, '최종');
  assert.match(setup.files.get(path)!, /\n\n합성 메모\n$/);
  assert.equal(splitDocument(setup.files.get(path)!, yaml).fields.steps_file, 'Plan.steps.tsv');
  assert.match(setup.files.get('MI/제품/합성/Plan.steps.tsv')!, /최종/);
  assert.doesNotMatch(setup.files.get(path)!, /\| id \|/);
  const stale = data.writeSteps('PL-000001', [{ ...row, name: '충돌 초안' }]);
  setup.files.set(path, setup.files.get(path)!.replace('합성 메모', '외부 메모'));
  setup.change(path);
  await assert.rejects(stale, Conflict);
  assert.match(setup.files.get(path)!, /외부 메모/);
});

test('Plan panes cannot overwrite another pending or just-saved table from a stale snapshot', async t => {
  const path = 'MI/제품/합성/Plan.md';
  const sidecar = 'MI/제품/합성/Plan.steps.tsv';
  const setup = fixture({
    [path]: document({ mi_type: 'plan', mi_id: 'PL-000001', product: 'P-000001', plan: 'Plan', steps_file: 'Plan.steps.tsv' }, ''),
    [sidecar]: PLAN_COLUMNS.join('\t') + '\nS-000001\t1\t합성\tmi\t\t\t\t\t4\t\t\t\n',
  });
  const data = await setup.setup();
  t.after(setup.close);
  const id = 'PL-000001';
  const first = await data.steps(id);
  const second = await data.steps(id);
  const edit = [{ ...first[0], name: '첫 편집' }];
  const pending = data.writeSteps(id, edit, first);
  const stale = () => data.writeSteps(id, [{ ...second[0], stage: '1' }], second);
  await assert.rejects(stale(), /다른 화면/);
  await Promise.all([pending, data.writeSteps(id, [{ ...edit[0], owner: '담당' }], edit)]);
  await assert.rejects(stale(), /다른 화면/);
  assert.match(setup.files.get(sidecar)!, /첫 편집.*담당/);
  await data.undo(sidecar);
  assert.match(setup.files.get(sidecar)!, /첫 편집/);
  assert.doesNotMatch(setup.files.get(sidecar)!, /담당/);
  await data.undo(sidecar);
  assert.doesNotMatch(setup.files.get(sidecar)!, /첫 편집/);
  await data.redo(sidecar);
  assert.match(setup.files.get(sidecar)!, /첫 편집/);
  await data.redo(sidecar);
  assert.match(setup.files.get(sidecar)!, /첫 편집.*담당/);
});

test('Attachments stay inside the vault attachment directory and keep both colliding files', async t => {
  const setup = fixture();
  const data = await setup.setup();
  t.after(setup.close);
  const first = await data.attach(new Blob(['first']), 'sample.png');
  const second = await data.attach(new Blob(['second']), 'sample.png');
  assert.equal(first, 'MI/첨부/sample.png');
  assert.equal(second, 'MI/첨부/sample 1.png');
  assert.equal(data.resource(first), `fixture:${first}`);
  await assert.rejects(data.read('MI/../external.md'), /경로/);
});

test('PPT copies preserve bytes and number around both indexed and unindexed collisions', async t => {
  const setup = fixture();
  const data = await setup.setup();
  t.after(setup.close);
  const folder = 'MI/노트/합성';
  const adapter = setup.app.vault.adapter;
  const exists = adapter.exists.bind(adapter);
  adapter.exists = async path => path.startsWith(folder+'/') ? path === folder+'/발표 1.pptx' : exists(path);
  setup.files.set(folder+'/발표.pptx','original');
  const deck = new Blob([Uint8Array.of(80,75,3,4,0,255)]);
  const copy = () => data.attach(deck,'발표.pptx',{folder});
  assert.deepEqual(await Promise.all([copy(),copy()]),[folder+'/발표 2.pptx',folder+'/발표 3.pptx']);
  assert.equal(setup.files.get(folder+'/발표.pptx'),'original');
  assert.equal(setup.files.get(folder+'/발표 2.pptx'),'504b030400ff');
  await assert.rejects(data.attach(new Blob(['protected']),'발표.pptx',{folder}),/바뀌었어요/);
  await assert.rejects(data.attach(deck,'발표.pptx',{folder:folder+'/..'}),/경로/);
});

test('A Plan declaring steps_file edits Step TSV without changing Plan Markdown', async t => {
  const path = 'MI/제품/합성/Plan.md';
  const sidecar = 'MI/제품/합성/Plan.steps.tsv';
  const original = document({
    mi_type: 'plan', mi_id: 'PL-000001', product: 'P-000001', plan: 'Plan', steps_file: 'Plan.steps.tsv',
  }, '합성 메모\n');
  const setup = fixture({
    [path]: original,
    [sidecar]: 'id\tkind\tname\tstage\textra\nS-000001\tmi\tA|B\t5\tA\\tB\\nC\n',
  });
  const data = await setup.setup();
  t.after(setup.close);
  const [step] = await data.steps('PL-000001');
  assert.equal(step.extra, 'A\tB\nC');
  await data.writeSteps('PL-000001', [{ ...step, name: '수정' }]);
  assert.equal(setup.files.get(path), original);
  assert.equal((await data.steps('PL-000001'))[0].name, '수정');
  assert.match(setup.files.get(sidecar)!, /A\\tB\\nC/);
  await data.undo();
  assert.equal((await data.steps('PL-000001'))[0].name, 'A|B');
});

test('Synthetic 6,000-file metadata index and BSP lookup', async t => {
  const paths = Object.fromEntries([
    ...Array.from({ length: 1_000 }, (_, index) => {
      const id = 'T-' + String(index + 1).padStart(4, '0');
      return [`MI/이슈/${id}.md`, document({ ...issueFields, mi_id: id, title: '합성 이슈' })];
    }),
    ...Array.from({ length: 5_000 }, (_, index) => {
      const id = 'N-' + String(index + 1).padStart(4, '0');
      const name = index === 4_999 ? 'BSP' : id;
      return [`MI/노트/${name}.md`, document({ mi_type: 'note', mi_id: id })];
    }),
  ]);
  const setup = fixture(paths);
  const start = performance.now();
  const data = await setup.setup();
  const indexMs = performance.now() - start;
  t.after(setup.close);
  assert.equal(data.issues.size, 1_000);
  assert.equal(data.notes.size, 5_000);
  const searchStart = performance.now();
  const results = searchIndex(data, 'bsp');
  const searchMs = performance.now() - searchStart;
  assert.equal(results[0].id, 'N-5000');
  t.diagnostic(`Synthetic metadata index ${indexMs.toFixed(2)} ms, search ${searchMs.toFixed(2)} ms`);
});

test('O-27 center and boundaries, body identity, collision names and cycles', () => {
  assert.deepEqual([0,.29,.3,.5,.7,.71,1].map(zone),['b','b','in','in','in','a','a']);
  assert.equal(isBody('MI/노트/A/A.md'),true);
  assert.equal(isBody('MI/노트/A/B.md'),false);
  assert.equal(isBody('MI/노트/노트.md'),false);
  assert.deepEqual(conversion('A.md',()=>undefined), {folder:'A', body:'A/A.md', created:true});
  assert.deepEqual(conversion('A.md',p=>p==='A'?'folder':undefined),{folder:'A',body:'A/A.md',created:false});
  assert.equal(conversion('A.md',p=>p==='A/A.md'?'file':undefined).body,'A (2)/A (2).md');
  assert.equal(available('A/B.md',p=>['A/B.md','A/B (2).md'].includes(p)),'A/B (3).md');
  assert.throws(()=>assertMove('A','A/B'),/자기 하위/);
  assert.throws(()=>assertMove('A','A'),/자기/);
  assert.doesNotThrow(()=>assertMove('A','AB'));
});

const prefix = 'MI/노트/';
const text = (id:string,order:number) => document({mi_type:'note',mi_id:id,mi_order:order},id+' body');
const pair = {[prefix+'A.md']:text('N-0001',1), [prefix+'B.md']:text('N-0002',2), [treePath]:'{}'};

test('tree safety · trash refuses a swapped descendant even when the count and root are unchanged',async t=>{
  const folder=prefix+'P', child=folder+'/C.md';
  const fx=fixture({...pair,[folderBody(folder)]:text('N-0003',3),[child]:text('N-0004',4)});
  t.after(fx.close);
  const data=await fx.setup(), ctx={data,refresh(){},notify(){}} as unknown as Context;
  const family=pageFamily(noteTree(data.notes.values(),{},data.tree),folder);
  fx.files.set(child,text('N-0005',5));
  fx.change(child);
  await assert.rejects(trashEntry(ctx,folder,family.files,family.notes),/바뀌/);
  assert.equal(fx.files.get(child),text('N-0005',5));
  assert.equal(fx.removed.size,0);
});

for (const op of ['trash','mixed trash','move','rename','convert']) test('tree safety · '+op+' refuses an unindexed replacement',async t=>{
  const folder=prefix+'P', child=folder+'/C.md';
  const fx=fixture({...pair,[child]:text('N-0003',3),...(op==='mixed trash' && {[folder+'/D.pdf']:'pdf'})});
  t.after(fx.close);
  const data=await fx.setup(), ctx={data,refresh(){},notify(){}} as unknown as Context;
  const outside=text('N-0004',4)+'\r\n외부';
  fx.files.set(child,outside);
  await assert.rejects(op==='move' ? moveEntry(ctx,child,prefix+'B.md','in') :
    op==='rename' ? renameEntry(ctx,child,'D') : op==='convert' ? moveEntry(ctx,prefix+'B.md',child,'in') :
    trashEntry(ctx,folder),/바뀌/);
  assert.equal(fx.files.get(child),outside);
  assert.equal(fx.files.get(prefix+'B.md'),pair[prefix+'B.md']);
  assert.equal(fx.files.get(treePath),'{}');
});

test('tree safety · reordering preserves comments, unknown fields, BOM, CRLF and the last body byte',async t=>{
  const path=prefix+'C.md';
  const original='\ufeff---\r\nmi_type: note\r\nmi_id: N-0003\r\n# keep\r\nmi_order: 3  # rank\r\ncustom: "한글"\r\n---\r\n🙂끝'.normalize('NFD');
  const parser={...simpleHeader,parse(source:string){
    const fields=simpleHeader.parse(source);
    return {...fields,mi_order:Number(fields.mi_order)};
  }};
  const fx=fixture({[path]:original,[prefix+'A.md']:original.replace('0003','0001').replace('order: 3','order: 1'),[treePath]:'{}'},parser);
  t.after(fx.close);
  const data=await fx.setup(), ctx={data,refresh(){},notify(){}} as unknown as Context;
  await moveEntry(ctx,path,prefix+'A.md','b');
  assert.equal(fx.files.get(path),original.replace('order: 3','order: 0'));
  await data.undo();
  assert.equal(fx.files.get(path),original);
  await data.redo();
  assert.equal(fx.files.get(path),original.replace('order: 3','order: 0'));
});

test('tree safety · a moved child cannot silently become the parent folder body',async t=>{
  const folder=prefix+'A';
  const fx=fixture({...pair,[folder+'/child.md']:text('N-0003',3)});
  t.after(fx.close);
  const data=await fx.setup(), ctx={data,refresh(){},notify(){}} as unknown as Context;
  const moved=await moveEntry(ctx,prefix+'A.md',folder,'in');
  assert.equal(moved,folder+'/A (2).md');
  assert.equal(noteTree(data.notes.values(),{},data.tree).get(moved)?.note?.id,'N-0001');
  await data.undo();
  assert.equal(fx.files.get(prefix+'A.md'),pair[prefix+'A.md']);
});

test('tree safety · renaming a child cannot fold it into the parent row',async t=>{
  const path=prefix+'P/C.md';
  const fx=fixture({...pair,[path]:text('N-0003',3)});
  t.after(fx.close);
  const data=await fx.setup(), ctx={data,refresh(){},notify(){}} as unknown as Context;
  await assert.rejects(renameEntry(ctx,path,'P'),/폴더/);
  assert.equal(fx.files.get(path),text('N-0003',3));
});

test('tree safety · rename cannot turn an unrelated child into its body',async t=>{
  const folder=prefix+'P', child=folder+'/C.md';
  const fx=fixture({...pair,[child]:text('N-0003',3)});
  t.after(fx.close);
  const data=await fx.setup(), ctx={data,refresh(){},notify(){}} as unknown as Context;
  const rename=t.mock.method(fx.app.fileManager,'renameFile',async()=>{});
  await assert.rejects(renameEntry(ctx,folder,'C'),/폴더/);
  assert.equal(rename.mock.callCount(),0);
});

test('tree safety · a damaged order map cannot silently lose a reorder',async t=>{
  const file=prefix+'C.pdf';
  const fx=fixture({...pair,[treePath]:'[]',[file]:'pdf'});
  t.after(fx.close);
  const data=await fx.setup(), ctx={data,refresh(){},notify(){}} as unknown as Context;
  // The damaged map is kept in the archive, then the reorder is really written.
  await moveEntry(ctx,file,prefix+'A.md','b');
  assert.ok([...fx.files].some(([path,text])=>path.startsWith(archiveRoot+'/') && text==='[]'));
  const order=JSON.parse(fx.files.get(treePath)!);
  assert.ok(Number.isFinite(order[file]),JSON.stringify(order));
});

for (const op of ['move','rename']) test('tree safety · '+op+' keeps the original selection through an async editor flush',async t=>{
  const fx=fixture(pair);
  t.after(fx.close);
  const data=await fx.setup(), ctx={data,refresh(){},notify(){}} as unknown as Context;
  const source=prefix+'B.md';
  t.after(watchNote(data,{path:()=>source,flush:async()=>{
    fx.files.set(source,text('N-0009',9));
    fx.change(source);
    return true;
  }}));
  await assert.rejects(op==='move' ? moveEntry(ctx,source,prefix+'A.md','in') : renameEntry(ctx,source,'C'),/바뀌/);
  assert.equal(fx.files.get(source),text('N-0009',9));
});

test('tree safety · tied siblings keep an outside rank that has not reached the index',async t=>{
  const paths=['A','B','C'].map(name=>prefix+name+'.md');
  const fx=fixture({...Object.fromEntries(paths.map((p,i)=>[p,text('N-000'+(i+1),0)])),[treePath]:'{}'});
  t.after(fx.close);
  const data=await fx.setup(), ctx={data,refresh(){},notify(){}} as unknown as Context;
  fx.files.set(paths[1],text('N-0002',17));
  await assert.rejects(moveEntry(ctx,paths[2],paths[1],'b'),/바뀌/);
  assert.equal(fx.files.get(paths[1]),text('N-0002',17));
  assert.equal(fx.files.get(paths[2]),text('N-0003',0));
});

test('tree safety · branch colour cannot overwrite a newer child icon from another window',async t=>{
  const folder=prefix+'P', key='noteIcon:N-0002';
  const fx=fixture({[folderBody(folder)]:text('N-0001',1),[folder+'/C.md']:text('N-0002',2),
    [iconStatePath]:JSON.stringify({[key]:{shape:'star',color:'pink'}})});
  t.after(fx.close);
  const data=await fx.setup(), other=await fx.setup();
  await other.remember(key,{shape:'heart',color:'lime'},{expected:{shape:'star',color:'pink'}});
  await assert.rejects(setBranchColor(data,'N-0001',{shape:'star',color:'blue'},null),/다른 창/);
  assert.deepEqual(JSON.parse(fx.files.get(iconStatePath)!)[key],{shape:'heart',color:'lime'});
});

async function dropFixture(t:import('node:test').TestContext, failure='',name='자료.pptx') {
  const original = Buffer.from([208,207,17,224,0,255]);
  const path = resolve('outside',name), base = resolve('vault');
  const fx = fixture({...pair,[prefix+name]:'11',['기타/'+name]:'22',['MI/첨부/'+name]:'33'});
  t.after(fx.close);
  const data = await fx.setup();
  const disk = new Map([[path,original]]);
  const calls:string[] = [];
  const check = (stage:string) => {
    calls.push(stage);
    if (stage===failure) throw Error(stage);
  };
  const ctx = {data,refresh(){},notify(){},trashItem:async (p:string)=>{
    check('trash'); assert.equal(p,path); disk.delete(p);
  }} as unknown as Context;
  const vault = fx.app.vault;
  Object.assign(vault.adapter,{getBasePath:()=>base,exists:async (p:string)=>fx.files.has(p)||fx.folders.has(p)});
  const ids = new Map();
  Object.assign(vault,{
    getFileByPath:(path:string)=>{
      if (!fx.files.has(path)) return null;
      if (!ids.has(path)) ids.set(path,{path,stat:{size:0,mtime:1}});
      return ids.get(path);
    },
    createBinary:async (p:string,bytes:ArrayBuffer)=>{
      check('create'); assert.ok(!fx.files.has(p));
      fx.files.set(p,Buffer.from(bytes).toString('hex')); fx.vaultEvents.emit('create',vault.getFileByPath(p));
      return vault.getFileByPath(p);
    },
    readBinary:async ({path:p}:{path:string})=>{
      check('readback');
      const bytes = Buffer.from(fx.files.get(p)!,'hex');
      if (failure==='hash') bytes[0]++;
      return Uint8Array.from(failure==='size'?bytes.subarray(1):bytes).buffer;
    },
  });
  if (failure==='order') fx.app.vault.adapter.process = async ()=>{throw Error('order')};
  const dropStore = new Store(fx.app,()=>{},yaml);
  const drop = fileDrop(fx.app,dropStore,{
    realpath:async p=>{check('resolve');return p},
    lstat:async ()=>({isFile:()=>failure!=='folder',size:original.length,mtimeMs:1,
      ino:failure==='replaced' && calls.includes('create') ? 2 : 1,mode:failure==='readonly'?0o444:0o644}),
    readFile:async p=>{
      check(!calls.includes('read')?'read':disk.has(p)&&!calls.includes('restore')?'recheck':'verify');
      if (failure==='changed' && calls.includes('recheck')) disk.set(p,Buffer.alloc(original.length));
      if (failure==='destination' && calls.includes('recheck')) fx.files.set(prefix+'자료 (2).pptx','00');
      return Buffer.from(disk.get(p)!);
    },
    writeFile:async (p,bytes,options)=>{
      check('restore'); assert.equal(options.flag,'wx');
      if (disk.has(p)) throw Error('occupied');
      disk.set(p,Buffer.from(bytes));
    },
  });
  const put = (copy=false,from=path,target=prefix+'A.md',zone:'a'|'in'='a') =>
    drop(ctx,{path:from,name},target,zone,copy);
  const children = () => noteTree(data.notes.values(),JSON.parse(fx.files.get(treePath)!),data.tree)
    .get('MI/노트')!.children.map(n=>n.path);
  return {fx,disk,calls,put,base,path,name,original,children,ids,ctx,dropStore};
}

for (const name of ['가.xlsx','가.xlsm','가.xls','표.ppt','표.pptx','표.potx','가.pdf','가.html','가.htm','글.md','가.png','가.zip','가.exe','자료']) {
  for (const root of [false,true]) test('drop choices '+name+(root?' at root':' on note'),async t=>{
    const f=await dropFixture(t,'',name);
    const target=root?'MI/노트':prefix+'A.md';
    for(const copy of [true,false]) {
      const result=await f.put(copy,f.path,target,'in');
      assert.equal(f.disk.has(f.path),copy);
      assert.ok(result.path.startsWith(root?prefix:prefix+'A/'));
      assert.equal(f.fx.files.get(result.path),f.original.toString('hex'));
      await result.undo();
      assert.ok(!f.fx.files.has(result.path));
      assert.deepEqual(f.disk.get(f.path),f.original);
    }
    const link=fileLink(name,f.path);
    for(const contents of [link,...(/\.(xlsx|xlsm)$/.test(name)?['표 내용']:[])]) {
      const fx=fixture({[prefix+'A.md']:'---\nmi_type: note\nmi_id: N-0001\n---\n원문'},simpleHeader);
      t.after(fx.close);
      const ctx={...f.ctx,data:await fx.setup()};
      const result=await putNoteDrop(ctx,await prepareNoteDrop(ctx.data,root?undefined:prefix+'A.md'),name,contents);
      assert.ok(fx.files.get(result.path)?.endsWith(contents+'\n'));
      if(root) assert.equal(result.path,prefix+name.replace(/\.[^.]+$/,'')+'.md');
      await result.undo();
      if(root) assert.ok(fx.removed.has(result.path));
      assert.ok(fx.files.get(prefix+'A.md')?.endsWith('원문'));
    }
  });
}

test('a dropped table redoes the exact creation, even after a conflict',async t=>{
  const fx=fixture({},simpleHeader);
  t.after(fx.close);
  const data=await fx.setup(), scope={open:[]};
  const result=await putNoteDrop({data} as Context,undefined,'합성.xlsx','표 내용');
  const saved=fx.files.get(result.path);
  await result.undo();
  assert.equal(fx.files.has(result.path),false);
  fx.files.set(result.path,'외부 변경');
  await assert.rejects(data.redo(scope),Conflict);
  assert.equal(fx.files.get(result.path),'외부 변경');
  fx.files.delete(result.path);
  await data.redo(scope);
  assert.equal(fx.files.get(result.path),saved);
  await data.undo(scope);
  assert.equal(fx.files.has(result.path),false);
});

test('a cancelled drop cannot be resurrected by redo',async t=>{
  const fx=fixture({},simpleHeader);
  t.after(fx.close);
  const data=await fx.setup();
  const result=await putNoteDrop({data} as Context,undefined,'취소.xlsx','표 내용');
  await undoDrops([result],true);
  await data.redo({open:[]});
  assert.equal(fx.files.has(result.path),false);
});

for (const list of [false,true]) test('redo during delayed vault deletion · '+(list?'board':'tree'),async t=>{
  const fx=fixture();
  t.after(fx.close);
  const data=await fx.setup(), vault=fx.app.vault;
  const path=list?issuePath:notePath, scope=list?{list:true as const}:{open:[]};
  const text=document(list?issueFields:{mi_type:'note',mi_id:'N-0001'},'합성 본문');
  const index='MI/.mi/boards/sample.json';
  await data.commit('합성 추가',[{path:index,expected:null,text:'["합성"]'},{path,expected:null,text}],
    list?{listAction:'이슈 추가'}:undefined);
  const lookup=vault.getFileByPath.bind(vault);
  let pending:ReturnType<typeof lookup>=null;
  vault.getFileByPath=key=>pending?.path===key?pending:lookup(key);
  let redo!:Promise<void>;
  fx.app.fileManager.trashFile=async file=>{
    pending=lookup(file.path);
    fx.files.delete(file.path);
    redo=data.redo(scope);
    setTimeout(()=>{
      pending=null;
      fx.vaultEvents.emit('delete',file);
    },15);
    return list ? true : undefined;
  };
  vault.adapter.exists=async key=>fx.files.has(key);
  await data.undo(scope);
  await redo;
  assert.equal(fx.files.get(path),text);
  assert.equal(fx.files.get(index),'["합성"]');
  // A late listener for the old file must not forget the replacement.
  fx.vaultEvents.emit('delete',{path});
  assert.equal((list?data.issues.get('T-0001'):data.notes.get('N-0001'))?.path,path);
});

test('redo leaves the entire board transaction alone when its issue path is occupied',async t=>{
  const board='MI/.mi/boards/sample.json', ids='MI/.mi/ids.json';
  const layout=(issueIds:string[])=>JSON.stringify({name:'합성',scope:'personal',issueIds,placements:{}});
  const fx=fixture({[board]:layout([]),[ids]:'{"T":0}'});
  t.after(fx.close);
  const data=await fx.setup(), scope={list:true as const};
  await data.commit('이슈 추가',[
    {path:board,expected:layout([]),text:layout(['T-0001'])},
    {path:ids,expected:'{"T":0}',text:'{"T":1}'},
    {path:issuePath,expected:null,text:document(issueFields)},
  ],{listAction:'이슈 추가'});
  await data.undo(scope);
  fx.files.set(issuePath,'다른 글');
  await assert.rejects(data.redo(scope),Conflict);
  assert.equal(fx.files.get(issuePath),'다른 글');
  assert.equal(fx.files.get(board),layout([]));
  assert.equal(fx.files.get(ids),'{"T":0}');
});

test('redo refuses a disk replacement that the vault has not indexed',async t=>{
  const fx=fixture();
  t.after(fx.close);
  const data=await fx.setup(), scope={open:[]};
  await data.commit('합성 추가',[{path:notePath,expected:null,text:'원문'}]);
  await data.undo(scope);
  fx.files.set(notePath,'외부 변경');
  fx.app.vault.getFileByPath=()=>null;
  let creates=0;
  fx.app.vault.create=async()=>{ creates++; throw Error('unexpected create'); };
  await assert.rejects(data.redo(scope),/바뀌|바꿨|같은 이름/);
  assert.equal(creates,0);
  assert.equal(fx.files.get(notePath),'외부 변경');
});

test('drop flushes typing and guards BOM, CRLF, changes before commit and undo',async t=>{
  const before='\ufeff'+text('N-0001',1).replaceAll('\n','\r\n'), path=prefix+'A.md';
  const fx=fixture({[path]:before});
  t.after(fx.close);
  const data=await fx.setup(),ctx={data} as Context;
  let dirty=true;
  t.after(watchNote(data,{path:()=>path,async flush(){
    if(dirty) {fx.files.set(path,before+' 입력'); dirty=false}
    return true;
  }}));
  const snapshot=await prepareNoteDrop(data,path);
  assert.equal(dirty,false);
  const session=new ColumnSession(data,path,(await data.read(path))!,()=>{});
  const old=session.frame;
  const result=await putNoteDrop(ctx,snapshot,'x.txt','링크\n두 줄');
  assert.equal(fx.files.get(path),before+' 입력\r\n링크\r\n두 줄\r\n');
  assert.ok(await session.refresh());
  assert.ok(session.undoable);
  assert.equal(session.frame.ids,old.ids);
  await result.undo();
  assert.equal(fx.files.get(path),before+' 입력');
  fx.files.set(path,before+' 외부');
  await assert.rejects(putNoteDrop(ctx,snapshot,'x.txt','링크'),/다른 곳|바뀌/);
  const next=await putNoteDrop(ctx,await prepareNoteDrop(data,path),'x.txt','링크');
  fx.files.set(path,before+' 새 글');
  await assert.rejects(next.undo());
  assert.equal(fx.files.get(path),before+' 새 글');
});

test('drop real disk when Obsidian does not index an extension, restart, move undo',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'mi-files-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const base=join(dir,'vault'),name='가 # (1)%.abc',original=join(dir,name);
  await mkdir(join(base,prefix),{recursive:true});
  await writeFile(original,'bytes');
  const f=fixture(pair);
  t.after(f.close);
  const adapter=f.app.vault.adapter;
  const {rename,stat}=await import('node:fs/promises');
  const oldExists=adapter.exists;
  Object.assign(adapter,{getBasePath:()=>base,
    exists:async(p:string)=>p.startsWith(prefix)?existsSync(join(base,p)):oldExists(p),
    stat:async(p:string)=>existsSync(join(base,p))?{...await stat(join(base,p)),type:'file'}:null});
  const data=await f.setup();
  const ctx={data,refresh(){},notify(){},trashItem:async(p:string)=>rename(p,p+'.trash')} as unknown as Context;
  const result=await data.tree!.drop(ctx,{name,path:original},'MI/노트','in',false);
  assert.ok(!existsSync(original));
  assert.ok(data.tree!.files.has(result.path));
  assert.equal(await readFile(join(base,result.path),'utf8'),'bytes');
  const reopened=await f.setup();
  assert.ok(reopened.tree!.files.has(result.path));
  await result.undo();
  assert.equal(await readFile(original,'utf8'),'bytes');
  assert.ok(!data.tree!.files.has(result.path));
});

test('drop undo owns binary and tree order together',async t=>{
  const f=await dropFixture(t);
  const result=await f.put(true);
  const ranks=f.fx.files.get(treePath);
  assert.ok(ranks?.includes(result.path));
  await f.dropStore.undo(treePath);
  assert.equal(f.fx.files.get(treePath),ranks);
  await result.undo();
  assert.ok(!f.fx.files.has(result.path));
});

test('drop refuses non-UTF-8 and does not replace an occupied new note',async t=>{
  const path=prefix+'가.md',original=text('N-0001',1)+'\ufffd';
  const f=fixture({[path]:original},simpleHeader);
  t.after(f.close);
  f.app.vault.readBinary=async()=>Uint8Array.of(0xff,0x80).buffer;
  const data=await f.setup(),ctx={data} as Context;
  await assert.rejects(putNoteDrop(ctx,await prepareNoteDrop(data,path),'가.png','새 글'),/UTF-8/);
  assert.equal(f.files.get(path),original);
  const result=await putNoteDrop(ctx,undefined,'가.png','새 글');
  assert.equal(result.path,prefix+'가 (2).md');
  await result.undo();
  assert.equal(f.files.get(path),original);
});

test('multiple successes around a rejected file share one undo',async t=>{
  const f=await dropFixture(t);
  const first=await f.put(true);
  await assert.rejects(f.put(true,resolve('outside','잘못된 이름')));
  const last=await f.put(true,f.path,first.path);
  await undoDrops([first,last]);
  assert.ok(!f.fx.files.has(first.path)&&!f.fx.files.has(last.path));
  assert.deepEqual(f.disk.get(f.path),f.original);
});

for (const stage of ['resolve','folder','read','create','readback','size','hash','order','recheck','changed','trash','readonly','destination']) {
  test('tree drop keeps the source on '+stage,async t=>{
    const f=await dropFixture(t,stage);
    if (['recheck','changed','trash','readonly','destination'].includes(stage)) {
      const result=await f.put();
      assert.ok(result.warning);
      assert.equal(f.fx.files.get(result.path),stage==='destination'?'00':f.original.toString('hex'));
    } else await assert.rejects(f.put());
    assert.equal(f.calls.includes('trash'),stage==='trash');
    assert.deepEqual(f.disk.get(f.path),stage==='changed'?Buffer.alloc(f.original.length):f.original);
  });
}
test('tree drop same vault undo refuses a replaced file',async t=>{
  const f=await dropFixture(t);
  const result=await f.put(false,resolve(f.base,'기타',f.name));
  f.ids.delete(result.path);
  f.fx.files.set(result.path,'ff');
  await assert.rejects(result.undo());
  assert.equal(f.fx.files.get(result.path),'ff');
});

test('tree safety · failed drop order write rolls back only the verified new copy',async t=>{
  const f=await dropFixture(t,'order');
  await assert.rejects(f.put(false,f.path,prefix+'A.md','in'),/order/);
  assert.ok(f.fx.files.has(prefix+'A.md'));
  assert.ok(!f.fx.files.has(prefix+'A/'+f.name));
  assert.deepEqual(f.disk.get(f.path),f.original);
  assert.ok(!f.fx.folders.has(prefix+'A'));
});

test('tree safety · stale drop undo leaves the copy in place after a later insert',async t=>{
  const f=await dropFixture(t);
  const first=await f.put(true), second=await f.put(true,f.path,first.path);
  await assert.rejects(first.undo());
  assert.equal(f.fx.files.get(first.path),f.original.toString('hex'));
  await second.undo();
  await first.undo();
  assert.ok(!f.fx.files.has(first.path));
});

test('tree safety · external tree order changes block drop undo before either file changes',async t=>{
  const f=await dropFixture(t);
  const result=await f.put();
  f.fx.files.set(treePath,JSON.stringify({[result.path]:42}));
  await assert.rejects(result.undo());
  assert.equal(f.fx.files.get(result.path),f.original.toString('hex'));
  assert.ok(!f.disk.has(f.path));
});

test('tree safety · an identical replacement at the outside path is not the file selected for trash',async t=>{
  const f=await dropFixture(t,'replaced');
  const result=await f.put();
  assert.ok(result.warning);
  assert.ok(!f.calls.includes('trash'));
  assert.deepEqual(f.disk.get(f.path),f.original);
  assert.equal(f.fx.files.get(result.path),f.original.toString('hex'));
});
test('tree drop Windows resolves case before deciding whether to rename', {skip:process.platform!=='win32'},async t=>{
  const f=await dropFixture(t);
  const result=await f.put(false,resolve(f.base.toUpperCase(),'mi','노트',f.name),prefix+'A.md','in');
  assert.ok(!f.fx.files.has(prefix+f.name));
  assert.ok(!f.calls.includes('trash'));
  await result.undo();
  assert.equal(f.fx.files.get(prefix+f.name),'11');
});
test('tree drop same vault copy leaves the source and undo refuses failed vault trash',async t=>{
  const f=await dropFixture(t);
  const from=resolve(f.base,prefix+f.name);
  f.disk.set(from,f.original);
  const result=await f.put(true,from);
  f.fx.app.vault.trash=async()=>{throw Error('trash failed')};
  await assert.rejects(result.undo());
  assert.equal(f.fx.files.get(result.path),f.original.toString('hex'));
  assert.equal(f.fx.files.get(prefix+f.name),'11');
  assert.ok(!f.calls.includes('trash'));
});
test('tree drop raw bytes, numbered names, persisted order and copy undo',async t=>{
  const f=await dropFixture(t);
  const first=await f.put(true), second=await f.put(true,f.path,first.path);
  assert.equal(first.path,prefix+'자료 (2).pptx');
  assert.equal(f.fx.files.get(prefix+f.name),'11');
  assert.deepEqual(f.children().slice(0,4),[prefix+'A.md',first.path,second.path,prefix+'B.md']);
  await second.undo();
  assert.ok(!f.fx.files.has(second.path));
  f.fx.files.set(first.path,'ff');
  await assert.rejects(first.undo());
  assert.equal(f.fx.files.get(first.path),'ff');
  assert.ok(!f.calls.includes('trash'));
});
for (const stage of ['','occupied','restore','verify','edited']) test('tree drop move undo '+stage,async t=>{
  const f=await dropFixture(t,stage);
  const result=await f.put(false,f.path,prefix+'A.md','in');
  assert.equal(result.path,prefix+'A/'+f.name);
  assert.ok(!f.disk.has(f.path));
  if (stage==='occupied') f.disk.set(f.path,Buffer.from('other'));
  if (stage==='edited') f.fx.files.set(result.path,'ab');
  if (stage) {
    await assert.rejects(result.undo());
    assert.ok(f.fx.files.has(result.path));
    if (stage==='occupied') assert.equal(f.disk.get(f.path)?.toString(),'other');
  } else {
    await result.undo();
    assert.deepEqual(f.disk.get(f.path),f.original);
    assert.ok(!f.fx.files.has(result.path));
    assert.ok(f.fx.files.has(prefix+'A.md'));
  }
});
for (const dir of [prefix,'기타/','MI/첨부/']) test('tree drop same vault rename and undo '+dir,async t=>{
  const f=await dropFixture(t);
  const from=dir+f.name;
  const result=await f.put(false,resolve(f.base,from),prefix+'A.md','in');
  assert.ok(!f.fx.files.has(from));
  assert.ok(f.fx.files.has(result.path));
  await result.undo();
  assert.ok(f.fx.files.has(from));
  assert.ok(!f.calls.some(stage=>['create','trash','read'].includes(stage)));
});

for (const folder of [false,true]) test('WP-41 moving a '+(folder?'folder':'note')+' only writes its order and tree.json',async t=>{
  const source=prefix+(folder?'C':'C.md');
  const fx=fixture({...pair,[folder?folderBody(source):source]:text('N-0003',3)});
  t.after(fx.close);
  const data=await fx.setup();
  const ctx={data,refresh(){},notify(){}} as unknown as Context;
  const paths:string[]=[];
  fx.intercept(path=>paths.push(path));
  const internal=t.mock.method(fx.app.vault.adapter,'process');
  await moveEntry(ctx,source,prefix+'B.md','b');
  assert.deepEqual(paths,folder?[]:[source]);
  assert.equal(internal.mock.calls.filter(call=>call.arguments[0]===treePath).length,1);
  const tree=noteTree(data.notes.values(),JSON.parse(fx.files.get(treePath)!));
  assert.equal(tree.get(source)?.order,1.5);
});

test('WP-41 equal neighbour orders fall back to renumbering',async t=>{
  const paths=['A','B','C'].map(name=>prefix+name+'.md');
  const fx=fixture({...Object.fromEntries(paths.map((path,i)=>[path,text('N-000'+(i+1),0)])),[treePath]:'{}'});
  t.after(fx.close);
  const data=await fx.setup();
  const ctx={data,refresh(){},notify(){}} as unknown as Context;
  await moveEntry(ctx,paths[2],paths[1],'b');
  assert.deepEqual(paths.map(path=>splitDocument(fx.files.get(path)!,yaml).fields.mi_order),[0,2,1]);
});

test('O-27 rename and order share one undo/redo entry',async t=>{
  const fx=fixture(pair);
  t.after(fx.close);
  const data=await fx.setup();
  const ctx={data,refresh(){},notify(){}} as unknown as Context;
  await moveEntry(ctx,prefix+'B.md',prefix+'A.md','in');
  const folder=prefix+'A';
  assert.equal(fx.files.get(folderBody(folder)),pair[prefix+'A.md']);
  const tree=noteTree(data.notes.values(),JSON.parse(fx.files.get(treePath)!));
  assert.equal(tree.get(folder)?.note?.id,'N-0001');
  assert.deepEqual(tree.get(folder)?.children.map(c=>c.path),[folder+'/B.md']);
  await data.undo();
  for(const [key,value] of Object.entries(pair)) assert.equal(fx.files.get(key),value);
  assert.ok(!fx.folders.has(folder));
  await data.redo();
  assert.ok(fx.files.has(folder+'/B.md'));
  await moveEntry(ctx,folder+'/B.md',folder,'a');
  assert.ok(fx.files.has(folderBody(folder)));
  assert.ok(fx.files.has(prefix+'B.md'));
});

for (const failure of ['second rename','order write']) test('O-27 rollback after '+failure,async t=>{
  const fx=fixture(pair);
  t.after(fx.close);
  const data=await fx.setup();
  const ctx={data,refresh(){},notify(){}} as unknown as Context;
  const rename=fx.app.fileManager.renameFile;
  fx.app.fileManager.renameFile=async (file,to)=>{
    if (to.endsWith('/A/B.md') && failure==='second rename') throw Error('injected failure');
    await rename(file,to);
  };
  if (failure==='order write') fx.intercept(path=>{if(path.endsWith('/A/B.md'))throw Error('injected failure')});
  await assert.rejects(moveEntry(ctx,prefix+'B.md',prefix+'A.md','in'),/injected failure/);
  for(const [key,value] of Object.entries(pair)) assert.equal(fx.files.get(key),value);
  assert.ok(!fx.folders.has(prefix+'A'));
  assert.ok(!fx.files.has(prefix+'A/B.md'));
  await data.undo();
  assert.ok(fx.files.has(prefix+'A.md'));
});

test('O-27 merge preserves an existing sibling and warns about numbering',async t=>{
  const old=prefix+'A/B.md';
  const fx=fixture({...pair,[old]:text('N-0003',0)});
  t.after(fx.close);
  const data=await fx.setup();
  const warnings:string[]=[];
  const ctx={data,refresh(){},notify:(msg:string)=>warnings.push(msg)} as unknown as Context;
  assert.equal(await moveEntry(ctx,prefix+'B.md',prefix+'A.md','in'),prefix+'A/B (2).md');
  assert.equal(fx.files.get(old),text('N-0003',0));
  assert.match(warnings[0],/B \(2\)/);
  await data.undo();
  assert.ok(fx.folders.has(prefix+'A'));
  assert.equal(fx.files.get(old),text('N-0003',0));
});

test('O-27 a move waits for the target edit and undo keeps the new body',async t=>{
  const target=prefix+'A.md', old=prefix+'A/B.md';
  const fx=fixture({...pair,[old]:text('N-0003',0)});
  t.after(fx.close);
  const data=await fx.setup();
  const ctx={data,refresh(){},notify(){}} as unknown as Context;
  const edited=pair[target]+' 즉시 보존';
  const unwatch=watchNote(data,{path:()=>target,flush:async()=>{
    await data.commit('본문 편집',[{path:target,text:edited,expected:pair[target]}]);
    return true;
  }});
  const moved=await moveEntry(ctx,prefix+'B.md',target,'in');
  unwatch();
  assert.equal(moved,prefix+'A/B (2).md');
  assert.equal(fx.files.get(prefix+'A/A.md'),edited);
  assert.equal(fx.files.get(old),text('N-0003',0));
  assert.match(fx.files.get(moved)!,/N-0002 body/);
  await data.undo();
  assert.equal(fx.files.get(target),edited);
  assert.equal(fx.files.get(old),text('N-0003',0));
  assert.equal(fx.files.get(prefix+'B.md'),pair[prefix+'B.md']);
  assert.ok(!fx.files.has(moved));
});

test('O-29 stale undo toast never rolls back a newer edit', async t => {
  const fx = fixture(pair);
  t.after(fx.close);
  const data = await fx.setup();
  const path = prefix + 'A.md';
  const first = pair[path] + 'first';
  const second = first + 'next';
  await data.commit('계획일 이동', [{path, text:first, expected:pair[path]}]);
  const undo = data.captureUndo!()!;
  assert.equal(undo.label, '계획일 이동');
  const pending = data.commit('새 편집', [{path, text:second, expected:first}]);
  await assert.rejects(undo.run(), /최근 변경/);
  await pending;
  assert.equal(fx.files.get(path), second);
  await data.captureUndo!()!.run();
  assert.equal(fx.files.get(path), first);
});

test('WP25-4 접기 대상은 모델 전체의 일반 폴더와 폴더 노트뿐이다', async () => {
  const tree = await import('../src/core/noteTree');
  const nodes = noteTree(['A.md', '상위/하위/하위.md', '상위/하위/B.md'].map((path, order) => ({
    id: 'N-' + order, title: path, path: 'MI/노트/' + path, order, issue: '', step: '',
  })), { 'MI/노트/빈 폴더': 4 }, {files:[],folders:['MI/노트/빈 폴더']});
  assert.equal(typeof tree.noteBranchPaths, 'function');
  const paths = tree.noteBranchPaths(nodes);
  assert.deepEqual(paths.sort(), ['MI/노트/상위', 'MI/노트/상위/하위', 'MI/노트/빈 폴더'].sort());
  const collapsed = new Set(['P1', 'journals', ...paths]);
  paths.forEach(path => collapsed.delete(path));
  assert.deepEqual([...collapsed].sort(), ['P1', 'journals']);
  paths.forEach(path => collapsed.add(path));
  assert.ok(paths.every(path => collapsed.has(path)));
  assert.deepEqual(tree.noteBranchPaths(noteTree([], {})), []);
});

const iconStatePath = 'MI/.mi/state.json';
const noteIconKey = 'noteIcon:N-0012';
const microscope = {shape:'microscope',color:'teal'};

// Frozen 0.8.23 noteTree reader and workspace.remember callbacks. The store loads
// the entire object and writes it back, including keys for temporarily absent IDs.
function oldWorkspace(raw:string, ids:string[]) {
  const shapes = new Set(noteIconGroups.flatMap(group=>group.items.map(item=>item.shape)));
  function readNoteIcon(value:unknown) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 2) return null;
    const {shape,color} = value as {shape:string;color:string};
    return shapes.has(shape) && typeof color === 'string' && Object.prototype.hasOwnProperty.call(noteIconColors,color)
      ? {shape,color} : null;
  }
  const notes=new Set(ids);
  function loadState() {
    // 0.8.23 repairState's state.json branch checks only named settings.
    const values={...JSON.parse(raw)};
    const object=(v:any)=>!!v && typeof v==='object' && !Array.isArray(v);
    const strings=(v:any)=>Array.isArray(v) && v.every(item=>typeof item==='string');
    const check=(key:string,valid:(value:any)=>boolean)=>{
      if (Object.prototype.hasOwnProperty.call(values,key) && !valid(values[key])) delete values[key];
    };
    for (const key of ['navigationOpen','autoPageFolders','issueColumns','removedSampleHelpers']) check(key,strings);
    for (const key of ['calendarWeekends','shortcuts','quickAddRemember']) check(key,v=>typeof v==='boolean');
    for (const key of ['structureBoards','structureView','quickAddDefaults','journalMonths','pageRootTitles','archivePaths']) check(key,object);
    check('todayScope',v=>object(v) && ['all','marked'].every(k=>!(k in v) || typeof v[k]==='boolean'));
    return values;
  }
  let state=loadState();
  return {
    own:(id:string)=>readNoteIcon(state['noteIcon:'+id]),
    remember(key:string,value:unknown,guard?:{expected:unknown}) {
      let latest=loadState();
      if (key.startsWith('noteIcon:')) {
        const id=key.slice('noteIcon:'.length);
        const icon=readNoteIcon(value);
        if (!guard || (value!==null && !icon)) throw Error('아이콘 모양과 색을 다시 선택하세요.');
        if (!notes.has(id)) throw Error('노트를 찾지 못했어요.');
        if (!isDeepStrictEqual(latest[key] ?? null,guard.expected)) throw Error('다른 창');
        if (icon===null) {
          if (!(key in latest)) return raw;
          delete latest[key];
        } else {
          if (isDeepStrictEqual(latest[key],icon)) return raw;
          latest[key]=icon;
        }
      } else latest={...latest,[key]:value};
      raw=JSON.stringify(latest);
      state=loadState();
      return raw;
    },
  };
}

test('saturation survives 0.8.23 full state saves, missing notes and icon changes',async t=>{
  const id='N-0001', key='noteIcon:'+id, sat='noteSaturation:'+id, missing='noteSaturation:N-0099';
  const fx=fixture({...pair,[iconStatePath]:JSON.stringify({[missing]:25,extra:{x:2}})});
  t.after(fx.close);
  const data=await fx.setup();
  await setBranchColor(data,id,{shape:'star',color:'teal',saturation:0},null);
  const legacy=oldWorkspace(fx.files.get(iconStatePath)!,[id,'N-0002']);
  const icon={shape:'star',color:'teal'};
  assert.deepEqual(legacy.own(id),icon);
  legacy.remember('navigationOpen',[]);
  legacy.remember(key,null,{expected:icon});
  const saved=legacy.remember(key,microscope,{expected:null});
  assert.deepEqual(JSON.parse(saved),{[missing]:25,extra:{x:2},[key]:microscope,[sat]:0,navigationOpen:[]});
  fx.files.set(iconStatePath,saved);
  assert.deepEqual(ownNoteIcon(await fx.setup(),id),{...microscope,saturation:0});
});

test('saturation rejects damaged values and repaired state still accepts an icon save',async t=>{
  for (const bad of [null,undefined,false,'25',{},[42],-1,151,1.5,NaN,Infinity]) assert.equal(readSaturation(bad),100);
  for (const raw of ['{"bad":','[]','null','{"noteSaturation:N-0001":"50"}']) {
    const fx=fixture({...pair,[iconStatePath]:raw});
    t.after(fx.close);
    const data=await fx.setup();
    await setBranchColor(data,'N-0001',{shape:'star',color:'red',saturation:150},null);
    assert.equal(ownNoteIcon(data,'N-0001')?.saturation,150);
  }
});

test('saturation · exact undo, stale picker rejection and reopening after external edits',async t=>{
  const id='N-0001', key='noteIcon:'+id, sat='noteSaturation:'+id;
  const raw=JSON.stringify({[sat]:35,[key]:microscope,unknown:7},null,4)+'\r\n';
  const fx=fixture({...pair,[iconStatePath]:raw});
  t.after(fx.close);
  const data=await fx.setup();
  await setBranchColor(data,id,null,microscope,35,false);
  assert.deepEqual(JSON.parse(fx.files.get(iconStatePath)!),{unknown:7});
  await data.undo();
  assert.equal(fx.files.get(iconStatePath),raw);
  const external=JSON.stringify({[key]:microscope,[sat]:82,unknown:7});
  fx.files.set(iconStatePath,external);
  await assert.rejects(setBranchColor(data,id,{shape:'star',color:'red',saturation:5},microscope,35),/다른 창/);
  assert.equal(fx.files.get(iconStatePath),external);
  await data.reviewNoteIcons!();
  assert.equal(ownNoteIcon(data,id)?.saturation,82);
});

test('saturation alone follows colour through branches, guarded undo, redo, reset and moves',async t=>{
  const folder=prefix+'P', parent='N-0001', child='N-0002', leaf=folder+'/C.md';
  const a='noteSaturation:'+parent, b='noteSaturation:'+child;
  const before={['noteIcon:'+parent]:microscope,['noteIcon:'+child]:{shape:'star',color:'teal'},[a]:35,[b]:60};
  const fx=fixture({[folderBody(folder)]:text(parent,1),[leaf]:text(child,2),[iconStatePath]:JSON.stringify(before)});
  t.after(fx.close);
  const data=await fx.setup(), ctx={data,refresh(){},notify(){}} as unknown as Context;
  const change=(saturation:number)=>setBranchColor(data,parent,{shape:'microscope',color:'teal',saturation},microscope);
  assert.equal(await change(0),1);
  assert.deepEqual(ancestorColor(data,leaf),{color:'teal',saturation:0});
  assert.deepEqual(ownNoteIcon(data,child),{shape:'star',color:'teal',saturation:0});
  await data.remember('extra',7);
  await data.undo();
  assert.deepEqual(JSON.parse(fx.files.get(iconStatePath)!),{...before,extra:7});
  await data.redo();
  assert.equal(data.state(b,null),0);
  await change(100);
  assert.equal(data.state(a,null),null);
  assert.equal(data.state(b,null),null);
  const top=await moveEntry(ctx,leaf,folder,'a');
  await change(150);
  await moveEntry(ctx,top,folder,'in');
  assert.equal(data.state(b,null),150);
  await data.undo();
  assert.equal(data.state(b,null),null);
  await data.redo();
  assert.equal(data.state(b,null),150);
  await data.archives?.(leaf);
  const external={...JSON.parse(fx.files.get(iconStatePath)!),[b]:20};
  fx.files.set(iconStatePath,JSON.stringify(external));
  await assert.rejects(change(55),/다른 창/);
  await assert.rejects(data.undo());
  assert.deepEqual(JSON.parse(fx.files.get(iconStatePath)!),external);
});

test('numbering a note copy carries the icon and saturation in the same undo step',async t=>{
  const copy=notePath.replace('.md','_복사.md'), source='---\nmi_type: note\nmi_id: N-0001\n---\n합성';
  const raw=JSON.stringify({'noteIcon:N-0001':microscope,'noteSaturation:N-0001':75});
  const fx=fixture({[notePath]:source,[copy]:source,[iconStatePath]:raw},simpleHeader);
  t.after(fx.close);
  const data=await fx.setup(), fresh=await assignNumber(data,copy,'N-0001');
  assert.deepEqual(ownNoteIcon(data,fresh),{...microscope,saturation:75});
  await data.undo(copy);
  assert.equal(fx.files.get(iconStatePath),raw);
  assert.equal(fx.files.get(copy),source);
});
test('Task Q · inherited destination colour applies only on a parent change',async t=>{
  const key='noteIcon:N-0002', own={shape:'star',color:'pink'};
  const parent=prefix+'부모', nested=parent+'/중간', other=prefix+'무색';
  const fx=fixture({...pair,[folderBody(parent)]:text('N-0003',3),[folderBody(nested)]:text('N-0004',4),
    [folderBody(other)]:text('N-0005',5),[iconStatePath]:JSON.stringify({'noteIcon:N-0003':microscope,[key]:own})});
  t.after(fx.close);
  const data=await fx.setup();
  const ctx={data,refresh(){},notify(){}} as unknown as Context;
  const inside=await moveEntry(ctx,prefix+'B.md',nested,'in');
  const inherited={...own,color:'teal'};
  assert.deepEqual(data.state(key,null),inherited);
  await data.remember(key,own,{expected:inherited});
  await moveEntry(ctx,inside,nested,'in');
  assert.deepEqual(data.state(key,null),own);
  const top=await moveEntry(ctx,inside,parent,'a');
  assert.deepEqual(data.state(key,null),own);
  await moveEntry(ctx,top,other,'in');
  assert.deepEqual(data.state(key,null),own);
});

test('Task Q · move and icon share guarded undo and redo without reverting other settings',async t=>{
  const key='noteIcon:N-0002', own={shape:'star',color:'pink'}, moved={...own,color:'teal'};
  const fx=fixture({...pair,[iconStatePath]:JSON.stringify({'noteIcon:N-0001':microscope,[key]:own})});
  t.after(fx.close);
  const data=await fx.setup();
  const ctx={data,refresh(){},notify(){}} as unknown as Context;
  const path=await moveEntry(ctx,prefix+'B.md',prefix+'A.md','in');
  assert.deepEqual(data.state(key,null),moved);
  await data.remember('unrelated',42);
  await data.undo();
  assert.ok(fx.files.has(prefix+'B.md'));
  assert.deepEqual(data.state(key,null),own);
  await data.redo();
  assert.ok(fx.files.has(path));
  assert.deepEqual(data.state(key,null),moved);
  assert.equal(JSON.parse(fx.files.get(iconStatePath)!).unrelated,42);
  await data.remember(key,own,{expected:moved});
  await assert.rejects(data.undo());
  assert.ok(fx.files.has(path));
  assert.deepEqual(data.state(key,null),own);
});

test('note colour covers every note below, keeps shapes and undoes in one step',async t=>{
  const parent=prefix+'부모', nested=parent+'/중간', keys=[1,2,3,4,5].map(n=>'noteIcon:N-000'+n);
  const icons={[keys[0]]:{shape:'star',color:'pink'},[keys[1]]:{shape:'heart',color:'red'},[keys[4]]:{shape:'star',color:'red'}};
  const files={[folderBody(parent)]:text('N-0001',1),[folderBody(nested)]:text('N-0002',2),[nested+'/깊은.md']:text('N-0003',3),
    [parent+'/무색.md']:text('N-0004',4),[prefix+'부모2.md']:text('N-0005',5)};
  for (const start of [{...icons,[keys[2]]:microscope},undefined]) {
    const fx=fixture({...files,...(start && {[iconStatePath]:JSON.stringify(start)})});
    t.after(fx.close);
    const data=await fx.setup();
    const all=()=>keys.map(key=>data.state(key,null));
    const before=all(), choice={shape:'star',color:'blue'} as const;
    assert.equal(await setBranchColor(data,'N-0001',choice,before[0]),start ? 2 : 0);
    const after=start ? [choice,{shape:'heart',color:'blue'},{...microscope,color:'blue'},null,icons[keys[4]]] : [choice,null,null,null,null];
    assert.deepEqual(all(),after);
    await data.remember('unrelated',42);
    await data.undo();
    assert.deepEqual(all(),before);
    assert.deepEqual(JSON.parse(fx.files.get(iconStatePath)!),{...start,unrelated:42});
    await data.redo();
    assert.deepEqual(all(),after);
    // One child may differ again. A stale undo must not overwrite it.
    if (start) {
      await data.remember(keys[1],{shape:'heart',color:'lime'},{expected:after[1]});
      await assert.rejects(data.undo());
      assert.deepEqual(data.state(keys[1],null),{shape:'heart',color:'lime'});
    }
    await assert.rejects(setBranchColor(data,'N-0001',choice,{shape:'star',color:'pink'}),/다른 창/);
  }
});

const recoveryFile='MI/.mi/recovery.json';
test('an empty, zeroed or damaged recovery record never blocks a save',async t=>{
  for (const broken of ['','\0\0\0\0','{"a":','[]','null']) {
    const f=fixture({[notePath]:'앞',[recoveryFile]:broken});
    t.after(f.close);
    const data=await f.setup();
    await data.commit('노트 편집',[{path:notePath,text:'앞뒤',expected:'앞'}]);
    assert.equal(f.files.get(notePath),'앞뒤');
    assert.deepEqual(JSON.parse(f.files.get(recoveryFile)!),{});
    assert.equal([...f.files].some(([path,text])=>path.startsWith('MI/.mi/archive/') && text===broken),/[^\0]/.test(broken));
  }
});

test('internal files are swapped in whole, also while another program holds them',async t=>{
  const base=await mkdtemp(join(tmpdir(),'mi-atomic-'));
  t.after(()=>rm(base,{recursive:true,force:true}));
  await mkdir(join(base,'MI/.mi'),{recursive:true});
  const disk=(path:string)=>join(base,path);
  const adapter={getFullPath:disk,exists:async(p:string)=>existsSync(disk(p)),read:(p:string)=>readFile(disk(p),'utf8'),
    write:()=>assert.fail('not atomic'),process:()=>assert.fail('not atomic'),mkdir:async()=>{}};
  const store=new Store({vault:{adapter,getFolderByPath:()=>({})}} as unknown as App,()=>{},yaml);
  const path='MI/.mi/state.json';
  await store.updateInternal(path,()=>({a:1}));
  await writeFile(disk(path),'\0\0\0');
  await Promise.all([1,2,3].map(n=>store.enqueueState(()=>store.updateInternal(path,old=>({...old as object,[n]:n})))));
  assert.deepEqual(JSON.parse(await readFile(disk(path),'utf8')),{1:1,2:2,3:3});
  assert.deepEqual((await readdir(join(base,'MI/.mi'))).filter(name=>name!=='archive'),['state.json']);
});

test('a save cut off by a crash is put back at the next start, later edits are not',async t=>{
  const journal='MI/일지/2026/2026-12-15.md', gone='MI/노트/새.md';
  const full='---\nmi_type: journal\n---\n첫 줄\n마지막 줄';
  const save=(path:string,before:string|null,text:string,saving=true)=>({label:'노트 편집',saving,finish:saving||undefined,before:[before],writes:[{path,text,expected:before}]});
  for (const [disk,entry,after,archived] of [
    ['',save(journal,'옛 글',full),full,false],
    ['\0\0\0',save(journal,'옛 글',full),full,false],
    ['',save(journal,'옛 글',full,false),full,false],
    [full.slice(0,20)+'\uFFFD',save(journal,'옛 글',full),full,false],
    // A save that failed earlier stays out of a note that was shortened since.
    [full.slice(0,20),save(journal,'옛 글',full,false),full.slice(0,20),true],
    // Nothing else wrote the file since, so the save is finished.
    ['옛 글',save(journal,'옛 글',full),full,false],
    // A save with a move cannot be finished.
    ['옛 글',{...save(journal,'옛 글',full),finish:undefined},'옛 글',true],
    ['새로 쓴 글',save(journal,'옛 글',full),'새로 쓴 글',true],
    [full,save(journal,'옛 글',full),full,false],
    ['',{label:'속성',before:['옛 글'],writes:[{path:journal,fields:{a:1}}]},'옛 글',false],
  ] as const) {
    const f=fixture({[journal]:disk,[recoveryFile]:JSON.stringify({old:save(journal,'','훨씬 옛 글',false),x:entry,plan:{label:'Plan 저장',draft:{planId:'P'}},new:save(gone,null,'만들다 만 글',false)})},simpleHeader);
    t.after(f.close);
    await f.setup();
    assert.equal(f.files.get(journal),after);
    assert.equal([...f.files].some(([path,text])=>path.startsWith('MI/.mi/archive/') && text===full),archived);
    assert.ok([...f.files].some(([path,text])=>path.startsWith('MI/.mi/archive/') && text==='만들다 만 글'));
    assert.deepEqual(Object.keys(JSON.parse(f.files.get(recoveryFile)!)),['plan']);
  }
});

test('a cut or shortened note is completed only with its own version kept',async t=>{
  const full='---\nmi_type: note\n---\n첫 줄\n가나다';
  const record=JSON.stringify({x:{label:'노트 편집',saving:true,finish:true,before:['옛 글'],writes:[{path:notePath,text:full,expected:'옛 글'}]}});
  // later: the file was written this long after the record.
  for (const [now,later,after,kept] of [
    [full.slice(0,-1)+'\uFFFD',60_000,full,full.slice(0,-1)+'\uFFFD'],
    [full.slice(0,-4),50,full,full.slice(0,-4)],
    [full.slice(0,-4),60_000,full.slice(0,-4),full],
  ] as const) {
    const f=fixture({[notePath]:now,[recoveryFile]:record},simpleHeader);
    t.after(f.close);
    const {vault}=f.app, find=vault.getFileByPath.bind(vault);
    Object.assign(vault,{getFileByPath:(path:string)=>{ const file=find(path); return file && Object.assign(file,{stat:{mtime:1_000_000+later}}); }});
    Object.assign(vault.adapter,{stat:async()=>({mtime:1_000_000})});
    vault.readBinary=async()=>new Uint8Array([0xea,0xb0]).buffer;
    await f.setup();
    assert.equal(f.files.get(notePath),after);
    assert.ok([...f.files].some(([path,text])=>path.startsWith(archiveRoot+'/') && text===kept));
    assert.deepEqual(JSON.parse(f.files.get(recoveryFile)!),{});
  }
});

test('a restart finishes a joint save or keeps all of it apart',async t=>{
  const issue='MI/이슈/T-0001.md', journal='MI/일지/2026/2026-12-15.md';
  const entry={label:'이슈',saving:true,finish:true,before:[null,'앞'],writes:[{path:issue,text:'이슈 글',expected:null},{path:journal,text:'앞\n이슈 줄',expected:'앞'}]};
  for (const [now,line] of [['앞','앞\n이슈 줄'],['다른 PC에서 쓴 글','다른 PC에서 쓴 글']]) for (const made of [true,false]) {
    const f=fixture({[journal]:now,...(made?{[issue]:'이슈 글'}:{}),[recoveryFile]:JSON.stringify({x:entry})},simpleHeader);
    t.after(f.close);
    await f.setup();
    assert.equal(f.files.get(journal),line);
    assert.equal(f.files.get(issue),made || now==='앞' ? '이슈 글' : undefined);
    assert.equal([...f.files].some(([path,text])=>path.startsWith('MI/.mi/archive/') && text==='앞\n이슈 줄'),now!=='앞');
    assert.deepEqual(JSON.parse(f.files.get(recoveryFile)!),{});
  }
});

test('one changed property leaves every other byte of the header alone',()=>{
  const parser={parse:(text:string)=>{
    const out:Record<string,unknown>={};
    let list:string[]|undefined;
    for (const line of text.split(/\r?\n/)) {
      if (/^\s*#|^\s*$/.test(line)) continue;
      if (/^\s*- /.test(line)) { list!.push(line.replace(/^\s*- /,'')); continue; }
      const [,key,raw]=/^([^:]+):\s*(.*?)\s*(?: #.*)?$/.exec(line)!;
      out[key]=raw==='' ? (list=[]) : raw!=='' && Number.isFinite(Number(raw)) ? Number(raw) : raw;
    }
    return out;
  },stringify:(fields:Record<string,unknown>)=>Object.entries(fields).map(([k,v])=>Array.isArray(v)?k+':\n'+v.map(x=>'  - '+x).join('\n'):k+': '+v).join('\n')+'\n'};
  for (const eol of ['\n','\r\n']) {
    const lines=['---','# 설명 줄','mi_order: 3','문서번호: 00123','버전: 1.10 # 확정','부품: 1E5','tags:','- 가','- 나','','# 끝 설명','빈값: 0x1F','---','본문 00123',''];
    const source='\ufeff'+lines.join(eol);
    const fields=splitDocument(source,parser).fields;
    assert.equal(fields['문서번호'],123);
    assert.equal(replaceFrontmatter(source,{...fields,mi_order:7},parser),source.replace('mi_order: 3','mi_order: 7'));
    assert.equal(replaceFrontmatter(source,{...fields,mi_step:'S-1'},parser),source.replace('빈값: 0x1F'+eol,'빈값: 0x1F'+eol+'mi_step: S-1'+eol));
    const {tags:_,...rest}=fields;
    assert.equal(replaceFrontmatter(source,rest,parser),source.replace(['tags:','- 가','- 나','',''].join(eol),''));
    assert.equal(replaceFrontmatter(source,{...fields,tags:['다']},parser),source.replace('- 가'+eol+'- 나','  - 다'));
    assert.equal(replaceFrontmatter(source,fields,parser),source);
  }
});

test('a file in an old Korean encoding is refused before anything is written',async t=>{
  const plain='MI/노트/옛 글.md', table='MI/제품/합성/Plan.steps.tsv', garbled='\uFFFD\uFFFD \uFFFD';
  const f=fixture({[plain]:garbled,[table]:garbled,[notePath]:'정상 \uFFFD 글자'},simpleHeader);
  t.after(f.close);
  const read=f.app.vault.readBinary.bind(f.app.vault);
  f.app.vault.readBinary=async file=>file.path===notePath ? read(file) : new Uint8Array([0xb0,0xa1,0x20,0xb3,0xaa]).buffer;
  const data=await f.setup();
  for (const path of [plain,table]) {
    await assert.rejects(data.commit('노트 편집',[{path,text:garbled+'x',expected:garbled}]),/UTF-8/);
    assert.equal(f.files.get(path),garbled);
  }
  await assert.rejects(assignNumber(data,plain),/UTF-8/);
  assert.ok(![...f.files.keys()].some(path=>path.startsWith('MI/.mi/archive/') || path.startsWith(archiveRoot+'/')));
  await data.commit('노트 편집',[{path:notePath,text:'고침',expected:'정상 \uFFFD 글자'}]);
  assert.equal(f.files.get(notePath),'고침');
});

test('a header that cannot be split keeps every other line, or is refused',()=>{
  const parse=(text:string):Record<string,unknown>=>{
    const joined=text.replace(/\[[^\]]*\]/g,list=>list.replace(/\s+/g,' '));
    if (/\[[^\]]*$/.test(joined)) throw Error('unclosed');
    return Object.fromEntries(joined.split('\n').filter(line=>line.trim()&&!/^#/.test(line)).map(line=>{
      const [,key,value]=/^([^:]+): *(.*)$/.exec(line)!;
      if (value==='*x' && !text.includes('&x')) throw Error('anchor');
      const raw=value.replace(/ #.*$/,'');
      return [key,/^\d+$/.test(raw)?Number(raw):raw];
    }));
  };
  const parser={parse,stringify:(fields:Record<string,unknown>)=>Object.entries(fields).map(([k,v])=>k+': '+v).join('\n')+'\n'};
  for (const rest of ['문서번호: 00123 # 확정\ntags: [\n  회의,\n  설계\n]\n','가: &x 001\n나: *x\n','[[링크]]: 001\n']) {
    const source='---\nmi_order: 3\n'+rest+'---\n본문';
    const {fields}=splitDocument(source,parser);
    assert.equal(replaceFrontmatter(source,{...fields,mi_order:7},parser),source.replace('mi_order: 3','mi_order: 7'));
    assert.equal(replaceFrontmatter(source,{...fields,mi_step:'S'},parser),source.replace(rest,rest+'mi_step: S\n'));
  }
  // The changed value itself spans lines in a way no single line can replace.
  const nested='---\n나: *x\n가: &x [\n 1\n]\n---\n';
  assert.throws(()=>replaceFrontmatter(nested,{...splitDocument(nested,parser).fields,가:'새'},parser),/머리말/);
});

test('trash keeps the bytes of a file in another encoding and undo never writes broken letters',async t=>{
  const path='MI/노트/옛 글.md', garbled='\uFFFD\uFFFD';
  const f=fixture({[path]:garbled,[notePath]:'[[옛 글]]'},simpleHeader);
  t.after(f.close);
  f.app.vault.readBinary=async()=>new Uint8Array([0xb0,0xa1]).buffer;
  const copies:string[]=[];
  Object.assign(f.app.vault.adapter,{copy:async(from:string,to:string)=>{ copies.push(from,to); }});
  const data=await f.setup();
  await data.commit('노트 휴지통',[{path,trash:true,expected:garbled}]);
  assert.ok(!f.files.has(path));
  assert.equal(copies[0],path); assert.match(copies[1],/^MI\/\.mi\/archive\//);
  assert.ok(![...f.files].some(([at,text])=>at.startsWith(archiveRoot+'/') && text===garbled));
  await data.undo(undefined);
  assert.ok(!f.files.has(path));
});

test('a moved note in another encoding with its own links stays, and a rename in place does not',async t=>{
  const f=fixture({[notePath]:'\uFFFD [비](../B.md)'},simpleHeader);
  t.after(f.close);
  f.app.vault.readBinary=async()=>new Uint8Array([0xb0,0xa1]).buffer;
  Object.assign(f.app.metadataCache,{resolvedLinks:{[notePath]:{'MI/B.md':1}}});
  const targets:string[]=[];
  const store=new Store(Object.assign(f.app,{fileManager:{renameFile:async(_:unknown,to:string)=>{ targets.push(to); }}}) as unknown as App,()=>{},yaml);
  await assert.rejects(store.renameEntry({path:notePath} as never,'MI/노트/모음/합성.md'),/링크가 든 이 노트/);
  await store.renameEntry({path:notePath} as never,'MI/노트/새.md');
  assert.deepEqual(targets,['MI/노트/새.md']);
});

test('a new hidden copy uses a plain write, because Obsidian does not index it',async t=>{
  const f=fixture({[notePath]:'본문'},simpleHeader);
  t.after(f.close);
  const data=await f.setup();
  const before='본문';
  await data.commit('노트 휴지통',[{path:notePath,trash:true,expected:before}]);
  assert.ok([...f.files].some(([at,text])=>at.startsWith(archiveRoot+'/') && text===before));
});

for (const update of [true,false]) test('tree history preserves delayed link rewrites and later edits, update='+update,async t=>{
  const from='MI/노트/B.md',to='MI/노트/모음.md', link='MI/노트/링크.md', other='자료/다른.md';
  const before='\ufeff[[A]] · [[B]] · [[모음]]\r\n둘째 줄\r\n';
  const after=update ? before.replace('[[B]]','[[모음]]') : before;
  const f=fixture({[from]:'B',[link]:before,[other]:before});
  t.after(f.close);
  const notices:string[]=[];
  const store=new Store(f.app,()=>{},yaml,message=>notices.push(message));
  const rename=f.app.fileManager.renameFile;
  Object.assign(f.app.vault,{rename,getConfig:()=>update});
  Object.assign(f.app.metadataCache,{resolvedLinks:{[link]:{[from]:1},[other]:{[from]:1}}});
  f.app.fileManager.renameFile=async(file,dest)=>{
    await rename(file,dest);
    if (update) setTimeout(()=>{
      for (const path of [link,other]) {
        f.files.set(path,f.files.get(path)!.replaceAll(dest===to?'[[B]]':'[[모음]]',dest===to?'[[모음]]':'[[B]]'));
        f.change(path);
      }
    },40);
  };
  await store.treeCommit([{from,to}],async()=>[]);
  await new Promise(resolve=>setTimeout(resolve,75));
  assert.equal(f.files.get(link),after);
  const edited=after+'추가\r\n';
  f.files.set(other,edited);
  await store.undo(undefined);
  await new Promise(resolve=>setTimeout(resolve,75));
  assert.equal(f.files.get(link),before);
  assert.equal(f.files.get(other),edited);
  assert.equal(notices.some(message=>message.includes(other)),update);
  await store.redo(undefined);
  assert.equal(f.files.get(link),after);
  assert.equal(f.files.get(other),edited);
});

test('a note linked from a file in another encoding is not renamed',async t=>{
  const other='자료/밖.md';
  const f=fixture({[notePath]:'본문',[other]:'\uFFFD [[합성]]'},simpleHeader);
  t.after(f.close);
  f.app.vault.readBinary=async()=>new Uint8Array([0xb0,0xa1]).buffer;
  Object.assign(f.app.metadataCache,{resolvedLinks:{[other]:{[notePath]:1}}});
  let renamed=0;
  const store=new Store(Object.assign(f.app,{fileManager:{renameFile:async()=>{ renamed++; }}}) as unknown as App,()=>{},yaml);
  await assert.rejects(store.renameEntry({path:notePath} as never,'MI/노트/새.md'),/자료\/밖\.md/);
  await assert.rejects(store.treeCommit([{from:notePath,to:'MI/노트/새.md'}],async()=>[]),/자료\/밖\.md/);
  assert.equal(renamed,0);
});

const iconNotes = {
  [notePath]: document({mi_type:'note',mi_id:'N-0012'}),
  ['MI/노트/다른.md']: document({mi_type:'note',mi_id:'N-0013'}),
};

test('WP25-5 보기 상태 호환 · 무변환, 개별 병합과 초기화, 보관, 삭제 후 새 ID', async t => {
  const base = {navigationOpen:[],structureBoards:{scope:'personal'},unknown:[3]};
  const fx = fixture({...iconNotes,[iconStatePath]:JSON.stringify(base)});
  t.after(fx.close);
  const data = await fx.setup(), other = await fx.setup();
  assert.equal(data.state(noteIconKey,null),null);
  assert.equal(fx.files.size,3);
  assert.equal(fx.files.get(iconStatePath),JSON.stringify(base));
  await Promise.all([data.remember(noteIconKey,microscope,{expected:null}),
    other.remember('noteIcon:N-0013',{shape:'star',color:'pink'},{expected:null})]);
  const restored = await fx.setup();
  assert.deepEqual(restored.state(noteIconKey,null),microscope);
  assert.equal(data.captureUndo?.(),undefined);
  await restored.remember(noteIconKey,null,{expected:microscope});
  const saved = JSON.parse(fx.files.get(iconStatePath)!);
  assert.equal(Object.hasOwn(saved,noteIconKey),false);
  assert.deepEqual(saved,{...base,'noteIcon:N-0013':{shape:'star',color:'pink'}});
  assert.ok([...fx.files].some(([path,text])=>path.startsWith('MI/.mi/archive/') && text===JSON.stringify(base)));
  fx.files.set(notePath,document({mi_type:'note',mi_id:'N-0099'}));
  fx.change(notePath);
  await assert.rejects(data.remember(noteIconKey,microscope,{expected:null}),/노트/);
  assert.equal(data.state('noteIcon:N-0099',null),null);
});

test('WP25-5 같은 키 충돌 거부와 재확인, 다른 키 CAS 재시도', async t => {
  const fx=fixture({...iconNotes,[iconStatePath]:'{}'});
  t.after(fx.close);
  const data=await fx.setup();
  const other = {shape:'book-open',color:'blue'};
  fx.files.set(iconStatePath,JSON.stringify({[noteIconKey]:other}));
  await assert.rejects(data.remember(noteIconKey,microscope,{expected:null}),/다른 창/);
  assert.deepEqual(data.state(noteIconKey,null),other);
  const adapter=fx.app.vault.adapter, process=adapter.process.bind(adapter);
  let race=true;
  adapter.process=async (path,fn)=>{
    if (path===iconStatePath && race) {
      race=false;
      fx.files.set(path,JSON.stringify({[noteIconKey]:other, external:true}));
    }
    return process(path,fn);
  };
  await data.remember(noteIconKey,microscope,{expected:other});
  assert.deepEqual(JSON.parse(fx.files.get(iconStatePath)!),{[noteIconKey]:microscope,external:true});
});

test('WP25-5 손상된 JSON, 보관 실패와 허용하지 않은 모양·색은 원본을 보존한다', async t=>{
  const fx=fixture({...iconNotes,[iconStatePath]:'{}'});
  t.after(fx.close);
  const data=await fx.setup();
  for (const text of ['{','[]','null']) {
    fx.files.set(iconStatePath,text);
    await data.remember(noteIconKey,microscope,{expected:null});
    assert.ok([...fx.files].some(([path,saved])=>path.startsWith(archiveRoot+'/') && saved===text));
    assert.deepEqual(JSON.parse(fx.files.get(iconStatePath)!),{[noteIconKey]:microscope});
  }
  fx.files.set(iconStatePath,'{}');
  for (const bad of [{...microscope,shape:'missing'}, {...microscope,shape:'<img>'}, {...microscope,color:'var(--x)'}, {...microscope,html:'<svg>'}]) {
    await assert.rejects(data.remember(noteIconKey,bad,{expected:null}));
  }
  fx.app.vault.adapter.write=async()=>{throw Error('backup failed')};
  await assert.rejects(data.remember(noteIconKey,microscope,{expected:null}),/backup failed/);
  assert.equal(fx.files.get(iconStatePath),'{}');
});

test('WP25-5 상태 파일이 없을 때도 두 창의 최초 아이콘을 병합한다',async t=>{
  const fx=fixture(iconNotes);
  t.after(fx.close);
  const a=await fx.setup(), b=await fx.setup();
  await Promise.all([a.remember(noteIconKey,microscope,{expected:null}),
    b.remember('noteIcon:N-0013',microscope,{expected:null})]);
  assert.deepEqual(JSON.parse(fx.files.get(iconStatePath)!),{[noteIconKey]:microscope,'noteIcon:N-0013':microscope});
});

test('WP25-5 보관하는 사이 삭제된 노트에는 아이콘을 쓰지 않는다',async t=>{
  const fx=fixture({...iconNotes,[iconStatePath]:'{}'});
  t.after(fx.close);
  const data=await fx.setup();
  const adapter=fx.app.vault.adapter;
  const write=adapter.write.bind(adapter);
  adapter.write=async(path,text)=>{
    await write(path,text);
    if(path.startsWith('MI/.mi/archive/')) await fx.app.fileManager.trashFile(fx.app.vault.getFileByPath(notePath)!);
  };
  await assert.rejects(data.remember(noteIconKey,microscope,{expected:null}),/노트/);
  assert.equal(fx.files.get(iconStatePath),'{}');
});

test('WP25-6 노트별 저장과 취소 · 원본 보관, 부분 실패와 50건 밖 복구',async t=>{
  const list=Array.from({length:51},(_,i)=>{
    const id='N-'+String(i+1).padStart(4,'0'), path='MI/노트/'+id+'.md';
    const before=document({mi_type:'note',mi_id:id},i?'합성':'합성 합성');
    return {id,path,before,after:before.replaceAll('합성','대체')};
  });
  const setup=fixture(Object.fromEntries(list.map(item=>[item.path,item.before])));
  t.after(setup.close);
  const data=await setup.setup(), [a,b]=list;
  const backups=()=>[...setup.files].filter(([path])=>path.startsWith('MI/.mi/archive/'));
  await saveReplacement(data,{...a,after:a.before});
  assert.equal(backups().length,0);
  for(const item of [a,b])await saveReplacement(data,item);
  assert.deepEqual(backups().map(([,text])=>text),[a.before,b.before]);
  await data.undo();
  assert.equal(setup.files.get(b.path),b.before);
  assert.equal(setup.files.get(a.path),a.after);
  await data.undo();
  assert.equal(setup.files.get(a.path),a.before);
  setup.files.set(b.path,'외부 변경');
  await assert.rejects(saveReplacement(data,b));
  assert.equal(setup.files.get(b.path),'외부 변경');
  setup.files.set(b.path,b.before);
  for(const item of list)await saveReplacement(data,item);
  const restore={...a,before:a.after,after:a.before};
  await saveReplacement(data,restore);
  assert.equal(setup.files.get(a.path),a.before);
  await assert.rejects(saveReplacement(data,restore));
  assert.equal(setup.files.get(b.path),b.after);
});

test('WP25-6 6천 노트 · 요청 전 읽기 0, 이전 세대 중단, 경로별 무효화와 재시도',async()=>{
  const notes = new Map(Array.from({length:6000},(_,i)=>[String(i),{id:String(i),path:String(i),title:'같은 제목'}]));
  let reads=0, active=0, peak=0, fail=true;
  const data={notes,read:async(path:string)=>{
    reads++; peak=Math.max(peak,++active); await Promise.resolve(); active--;
    if(fail && path==='5234')throw Error('read');
    return path==='5999'?'최종 '.repeat(55):'이전';
  }} as unknown as Context['data'];
  const search = new BodySearch(data);
  assert.equal(reads,0);
  const old=search.run('이전',false);
  const latest=await search.run('최종',false);
  assert.equal(await old,undefined);
  assert.equal(latest?.groups[0].hits.length,55);
  assert.equal(latest?.failed,1);
  assert.ok(peak<=16);
  fail=false;
  const prior=reads;
  search.invalidate('1');
  const retry=await search.run('최종',false);
  assert.equal(retry?.failed,0);
  assert.equal(reads-prior,2);
});

test('WP25-6 보관 실패 시 원본과 이력 유지',async t=>{
  const id='N-0001',before=document({mi_type:'note',mi_id:id},'원문');
  const setup=fixture({[notePath]:before});
  t.after(setup.close);
  const data=await setup.setup();
  const write=setup.app.vault.adapter.write.bind(setup.app.vault.adapter);
  setup.app.vault.adapter.write=(path,text,options)=>{
    if(path.startsWith('MI/.mi/archive/'))throw Error('백업 실패');
    return write(path,text,options);
  };
  await assert.rejects(saveReplacement(data,{id,path:notePath,before,after:before+'추가'}),/백업 실패/);
  assert.equal(setup.files.get(notePath),before);
  assert.equal(data.captureUndo?.(),undefined);
});

const ppt = prefix+'자료.pptx';
test('Task G · live folders and files share the tree without changing source bytes or creating order',async t=>{
  const folder=prefix+'그룹', body=folder+'/그룹.MD', nested=folder+'/하위/', empty=nested+'빈 폴더';
  const md=nested+'결과.md', html=nested+'결과.HTML', pdf=nested+'결과.PDF';
  const initial={ [body]:'\ufeff본문\r\n', [md]:'일반\r\n', [html]:'<p>'+'x'.repeat(800000)+'</p>', [pdf]:'\x00\xff',
    [prefix+'그림.png']:'image', [prefix+'표.xlsx']:'sheet', [prefix+'README']:'raw',
    [prefix+'숨김/.파일']:'', [prefix+'보관/보임.pdf']:'', [prefix+'하위/휴지통/보임.md']:'', [prefix+'.숨김/제외']:'',
    [prefix+'노트.md']:text('N-0001',1) };
  const fx=fixture(initial);
  fx.folders.add(empty);
  t.after(fx.close);
  const data=await fx.setup();
  const nodes=noteTree(data.notes.values(),{[prefix+'사라짐.html']:3},data.tree);
  assert.equal(nodes.get(folder)?.file,body);
  assert.ok(!nodes.has(body));
  assert.ok(noteBranchPaths(nodes).includes(empty));
  assert.deepEqual([md,html,pdf].map(p=>nodes.get(p)?.name),['결과','결과','결과']);
  assert.deepEqual([md,html,pdf,prefix+'그림.png',prefix+'표.xlsx',prefix+'README'].map(p=>nodes.get(p)?.file),[md,html,pdf,prefix+'그림.png',prefix+'표.xlsx',prefix+'README']);
  assert.ok(![...nodes.keys()].some(p=>/제외|사라짐|\.파일/.test(p)));
  // A page may carry these names. Hiding it would also hide it from the count before deletion.
  for (const path of ['보관/보임.pdf','하위/휴지통/보임.md']) assert.ok(nodes.has(prefix+path));
  assert.equal(nodes.get(prefix+'노트.md')?.note?.id,'N-0001');
  assert.equal(nodes.get('MI/노트')!.children.filter(n=>n.name==='노트').length,1);
  assert.equal(data.notes.size,1);
  assert.equal(await data.read(html),initial[html]);
  for(const [path,bytes] of Object.entries(initial)) assert.equal(fx.files.get(path),bytes);
  assert.ok(!fx.files.has(treePath));
});

test('Task G · create, modify, rename and delete are live even without Markdown metadata',async t=>{
  const fx=fixture();
  t.after(fx.close);
  const data=await fx.setup(), changed:string[]=[];
  data.subscribe(p=>changed.push(p));
  const nodes=()=>noteTree(data.notes.values(),{},data.tree);
  const dir=prefix+'새 폴더', file=dir+'/일반.md', to=dir+'/문서.HTM';
  fx.folders.add(dir);
  fx.vaultEvents.emit('create',{path:dir,children:[]});
  assert.ok(nodes().has(dir));
  fx.app.metadataCache.getFileCache=()=>null;
  const created=await fx.app.vault.create(file,'일반');
  assert.ok(nodes().has(file));
  assert.ok(changed.includes(file));
  await fx.app.fileManager.renameFile(created,to);
  assert.ok(!nodes().has(file));
  assert.equal(nodes().get(to)?.file,to);
  changed.length=0;
  fx.change(to);
  assert.ok(changed.includes(to));
  await fx.app.vault.trash(fx.app.vault.getFileByPath(to)!,false);
  assert.ok(!nodes().has(to));
  fx.folders.delete(dir);
  fx.vaultEvents.emit('delete',{path:dir,children:[]});
  assert.ok(!nodes().has(dir));
  assert.ok(changed.includes(dir));
  await data.remember('navigationOpen',[]);
  assert.ok(!fx.files.has(treePath));
});

test('Task G · external folder rename and removal replace all descendants without touching saved order',async t=>{
  const before=prefix+'이전', after=prefix+'이후', child='/하위/원본.htm', empty='/빈 폴더';
  const fx=fixture({[before+child]:'원본',[treePath]:'{}'});
  fx.folders.add(before);
  fx.folders.add(before+empty);
  t.after(fx.close);
  const data=await fx.setup();
  const write=t.mock.method(fx.app.vault.adapter,'process');
  for(const suffix of ['',empty,'/하위']) {
    fx.folders.delete(before+suffix);
    fx.folders.add(after+suffix);
  }
  fx.files.delete(before+child);
  fx.files.set(after+child,'원본');
  fx.vaultEvents.emit('rename',{path:after,children:[]},before);
  const nodes=noteTree(data.notes.values(),{},data.tree);
  assert.ok(!nodes.has(before));
  assert.ok(nodes.has(after+empty));
  assert.equal(nodes.get(after+child)?.file,after+child);
  fx.vaultEvents.emit('delete',{path:after,children:[]});
  assert.ok(!noteTree(data.notes.values(),{},data.tree).has(after));
  await data.remember('navigationOpen',[]);
  assert.ok(!write.mock.calls.some(call=>call.arguments[0]===treePath));
});

test('Task G · plain files keep bytes and extensions through rename, reorder, undo and native trash',async t=>{
  const md=prefix+'일반.md', html=prefix+'일반.HTML', pdf=prefix+'파일.PDF';
  const fx=fixture({[md]:'\ufeff일반\r\n',[html]:'<b>내용</b>',[pdf]:'\x00\xff'});
  t.after(fx.close);
  const data=await fx.setup();
  const ctx={data,refresh(){},notify(){}} as unknown as Context;
  await assert.rejects(newChild(ctx,md),/하위/);
  const renamed=await renameEntry(ctx,html,'변경.html');
  assert.equal(renamed,prefix+'변경.HTML');
  await data.undo();
  assert.equal(fx.files.get(html),'<b>내용</b>');
  assert.ok(!fx.files.has(treePath));
  assert.equal(await trashEntry(ctx,pdf,[pdf]),false);
  assert.equal(fx.removed.get(pdf),'\x00\xff');
  assert.ok(!fx.files.has(treePath));
  await moveEntry(ctx,md,html,'in');
  assert.equal(fx.files.get(md),'\ufeff일반\r\n');
  assert.ok(md in JSON.parse(fx.files.get(treePath)!));
  await data.undo();
  assert.ok(!fx.files.has(treePath));
});

test('WP-57 · only live presentations are leaves, ordered alongside notes',async t=>{
  const fx=fixture({...pair,[ppt]:'binary'});
  t.after(fx.close);
  const data=await fx.setup();
  const nodes=noteTree(data.notes.values(),{[ppt]:1.5,[prefix+'유령/없음.pptx']:1},
    {files:[ppt,'다른/외부.pptx'],folders:[]});
  assert.deepEqual(nodes.get('MI/노트')!.children.map(n=>n.name),['A','자료','B']);
  assert.equal(nodes.get(ppt)?.file,ppt);
  assert.deepEqual(noteBranchPaths(nodes),[]);
  assert.equal(nodes.has(prefix+'유령'),false);
  assert.equal(available('자료.PPTX',path=>path==='자료.PPTX'),'자료 (2).PPTX');
});

test('WP-57 · reorder, convert parent, rename, collision, undo and trash never read binary text',async t=>{
  const fx=fixture({...pair,[ppt]:'binary',[prefix+'중복.pptx']:'other'});
  t.after(fx.close);
  const data=await fx.setup();
  const ctx={data,refresh(){},notify(){}} as unknown as Context;
  const read=t.mock.method(fx.app.vault,'read');
  const order=()=>JSON.parse(fx.files.get(treePath)!);
  assert.deepEqual([...data.tree!.files].filter(p=>p.endsWith('.pptx')).sort(),[ppt,prefix+'중복.pptx'].sort());
  await moveEntry(ctx,ppt,prefix+'B.md','b');
  assert.equal(order()[ppt],1.5);
  await assert.rejects(renameEntry(ctx,ppt,'중복'),/같은 이름/);
  const to=await renameEntry(ctx,ppt,'발표.pptx');
  assert.equal(to,prefix+'발표.pptx');
  assert.equal(order()[to],1.5);
  await data.undo();
  assert.equal(fx.files.get(ppt),'binary');
  await data.redo();
  const nested=await moveEntry(ctx,to,prefix+'A.md','in');
  assert.equal(nested,prefix+'A/발표.pptx');
  assert.equal(fx.files.get(nested),'binary');
  await data.undo();
  assert.equal(fx.files.get(to),'binary');
  await data.redo();
  assert.equal(await trashEntry(ctx,prefix+'A'),false);
  assert.equal(fx.removed.get(nested),'binary');
  assert.ok(fx.removed.has(prefix+'A/A.md'));
  assert.equal(order()[nested],undefined);
  assert.equal(data.tree!.files.has(nested),false);
  assert.ok(read.mock.calls.every(c=>!c.arguments[0].path.endsWith('.pptx')));
});

test('WP-57 · dropping a note on a PPT means after, and save failure stops native operations',async t=>{
  const fx=fixture({...pair,[ppt]:'binary'});
  t.after(fx.close);
  const data=await fx.setup();
  const ctx={data,refresh(){},notify(){}} as unknown as Context;
  await moveEntry(ctx,prefix+'A.md',ppt,'in');
  const nodes=noteTree(data.notes.values(),JSON.parse(fx.files.get(treePath)!),data.tree);
  assert.deepEqual(nodes.get('MI/노트')!.children.map(n=>n.name),['B','자료','A']);
  data.tree!.setPresentationGuard(async path=>{assert.equal(path,ppt);throw Error('저장 실패');});
  await assert.rejects(renameEntry(ctx,ppt,'수정'),/저장 실패/);
  await assert.rejects(trashEntry(ctx,ppt),/저장 실패/);
  assert.equal(fx.files.get(ppt),'binary');
  data.tree!.setPresentationGuard(async ()=>{});
  assert.equal(await trashEntry(ctx,ppt),false);
  assert.equal(fx.removed.get(ppt),'binary');
  assert.equal(JSON.parse(fx.files.get(treePath)!)[ppt],undefined);
});

test('WP-57 · external creation, rename out of the tree, and deletion update paths without indexing text',async t=>{
  const fx=fixture({...pair,[treePath]:JSON.stringify({[ppt]:5})});
  t.after(fx.close);
  const data=await fx.setup();
  const changes:string[]=[];
  data.subscribe(path=>changes.push(path));
  await fx.app.vault.create(ppt,'binary');
  assert.ok(data.tree!.files.has(ppt));
  const next=prefix+'새 이름.PPTX';
  await fx.app.fileManager.renameFile(fx.app.vault.getFileByPath(ppt)!,next);
  await data.remember('navigationOpen',[]);
  assert.deepEqual([...data.tree!.files].filter(p=>/\.pptx$/i.test(p)),[next]);
  assert.deepEqual(JSON.parse(fx.files.get(treePath)!),{[next]:5});
  await fx.app.fileManager.renameFile(fx.app.vault.getFileByPath(next)!,'기타/새 이름.PPTX');
  await data.remember('navigationOpen',[]);
  assert.ok(!data.tree!.files.has(next));
  assert.deepEqual(JSON.parse(fx.files.get(treePath)!),{});
  assert.ok(changes.includes(next));
  await fx.app.vault.create(ppt,'binary');
  await fx.app.vault.trash(fx.app.vault.getFileByPath(ppt)!,false);
  assert.ok(!data.tree!.files.has(ppt));
  assert.equal(data.notes.size,2);
});

test('WP-57 · blocked undo and failed trash preserve paths, binary and sibling order',async t=>{
  const fx=fixture({...pair,[treePath]:JSON.stringify({[ppt]:1.5}),[ppt]:'binary'});
  t.after(fx.close);
  const data=await fx.setup();
  const ctx={data,refresh(){},notify(){}} as unknown as Context;
  const path=await renameEntry(ctx,ppt,'이름');
  data.tree!.setPresentationGuard(async source=>{assert.equal(source,path);throw Error('저장 실패');});
  await assert.rejects(data.undo(),/저장 실패/);
  assert.equal(fx.files.get(path),'binary');
  assert.deepEqual(JSON.parse(fx.files.get(treePath)!),{[path]:1.5});
  data.tree!.setPresentationGuard(async ()=>{});
  await data.undo();
  assert.equal(fx.files.get(ppt),'binary');
  fx.app.vault.trash=async ()=>{throw Error('권한 없음');};
  await assert.rejects(trashEntry(ctx,ppt),/권한 없음/);
  assert.equal(fx.files.get(ppt),'binary');
  assert.deepEqual(JSON.parse(fx.files.get(treePath)!),{[ppt]:1.5});
});

test('WP-57 · confirmed subtree refuses unlisted files and unconfirmed PPT additions',async t=>{
  const folder=prefix+'그룹', path=folder+'/발표.pptx', extra=folder+'/다른.txt';
  const fx=fixture({...pair,[path]:'binary'});
  t.after(fx.close);
  const data=await fx.setup();
  const ctx={data,refresh(){},notify(){}} as unknown as Context;
  fx.files.set(extra,'other'); // Added on disk before the Vault event.
  await assert.rejects(trashEntry(ctx,folder),/트리에 없는/);
  assert.ok(fx.files.has(extra));
  fx.files.delete(extra);
  await assert.rejects(trashEntry(ctx,folder,[]),/파일이 바뀌었어요/);
  assert.equal(fx.files.get(path),'binary');
});

test('WP-57 · name collisions keep the original PPT extension when moving',async t=>{
  const prior=prefix+'A/자료.pptx';
  const fx=fixture({...pair,[ppt]:'source',[prior]:'prior'});
  t.after(fx.close);
  const data=await fx.setup();
  const ctx={data,refresh(){},notify(){}} as unknown as Context;
  const moved=await moveEntry(ctx,ppt,prefix+'A','in');
  assert.equal(moved,prefix+'A/자료 (2).pptx');
  assert.equal(fx.files.get(moved),'source');
  assert.equal(fx.files.get(prior),'prior');
  await data.undo();
  assert.equal(fx.files.get(ppt),'source');
});

test('WP-57 · failed save also blocks same-folder PPT reordering',async t=>{
  const fx=fixture({...pair,[ppt]:'binary'});
  t.after(fx.close);
  const data=await fx.setup();
  const ctx={data,refresh(){},notify(){},office:{flush:async()=>{throw Error('저장 실패');}}} as unknown as Context;
  await assert.rejects(moveEntry(ctx,ppt,prefix+'B.md','b'),/저장 실패/);
  assert.equal(fx.files.get(treePath),'{}');
});

test('scoped undo cannot trash a day created by a multi-file move from a different editor',async t=>{
  const f = fixture({[journalPath]:'기존'});
  t.after(f.close);
  const data = await f.setup();
  const dest = journalPath.replace('15.md','16.md');
  await data.commit('이동',[{path:journalPath,expected:'기존',text:''},{path:dest,expected:null,text:'기존'}]);
  await data.undo(journalPath);
  assert.equal(await data.read(dest),'기존');
  await data.undo(dest);
  assert.equal(await data.read(dest),null);
  assert.equal(await data.read(journalPath),'기존');
});

test('HTML · adapter storage, draft and legacy state follow tree, undo and native folder rename',async t=>{
  const path=prefix+'자료/합성.html', initial='\ufeff<p>시작</p>\r\n';
  const fx=fixture({[path]:initial});
  t.after(fx.close);
  const data=await fx.setup();
  const ctx={data,refresh(){},notify(){}} as unknown as Context;
  const key=(p:string)=>'MI/.mi/html/'+sha256(p)+'.json';
  const draft={value:'초안',expected:sha256(initial)};
  await data.remember('html.draft.'+path,draft);
  await data.remember('html.state.'+path,{score:1});
  data.html.set(path,{x:'저장'});
  await data.html.flush();
  assert.ok(fx.files.has(key(path)));
  assert.equal(data.tree!.files.has(key(path)),false);
  const renamed=await renameEntry(ctx,path,'이동');
  assert.deepEqual(await data.html.get(renamed),{x:'저장'});
  assert.deepEqual(data.state('html.draft.'+renamed,null),draft);
  assert.equal(data.state('html.draft.'+path,null),null);
  await data.undo();
  assert.deepEqual(await data.html.get(path),{x:'저장'});
  const next=prefix+'폴더/합성.html';
  fx.files.delete(path);fx.files.set(next,initial);
  fx.vaultEvents.emit('rename',{path:prefix+'폴더',children:[]},prefix+'자료');
  fx.vaultEvents.emit('rename',{path:next},path);
  assert.deepEqual(await data.html.get(next),{x:'저장'});
  assert.deepEqual(data.state('html.state.'+next,null),{score:1});
  assert.deepEqual(data.state('html.draft.'+next,null),draft);
  assert.equal(fx.files.has(key(path)),false);
  assert.equal(fx.files.has(key(renamed)),false);
  assert.equal(sha256(await data.readHtml(next)),sha256(initial));
  await data.commit('HTML 원본 편집',[{path:next,text:initial.slice(1)+'변경',expected:sha256(initial.slice(1))}]);
  assert.ok([...fx.files].some(([file,value])=>file.startsWith('MI/.mi/archive/')&&file.endsWith('/'+next+'.bak')&&value===initial.slice(1)));
  await assert.rejects(data.commit('HTML 원본 편집',[{path:next,text:'충돌',expected:sha256(initial.slice(1))}]),Conflict);
  assert.equal(fx.files.get(next),initial+'변경');
});

test('title synchronization offers one guarded undo and a redo for all affected files',async t=>{
  const f=fixture();
  t.after(f.close);
  const notices: {message:string;label?:string;run?:()=>Promise<void>}[]=[];
  const data=await createWorkspaceData(f.app,f.plugin,yaml,(message,action)=>notices.push({message,...action}));
  await data.commit('일지 편집',[{path:journalPath,expected:null,text:'이전'}]);
  await data.commit('일지 편집',[{path:journalPath,expected:'이전',text:'수정'}],{otherTitles:2});
  assert.equal(notices[0].message,'다른 날 2곳도 바꿨어요.');
  assert.equal(notices[0].label,'되돌리기');
  await notices[0].run!();
  assert.equal(await data.read(journalPath),'이전');
  assert.equal(notices[1].label,'다시 실행');
  await notices[1].run!();
  assert.equal(await data.read(journalPath),'수정');
});

test('Plan sidecar history stays with the visible Plan, including multi-file imports and redo', async t => {
  const f = fixture();
  t.after(f.close);
  const data = await f.setup();
  const path = 'MI/제품/합성/다른 이름.steps.tsv';
  const plan = 'MI/제품/합성/Plan.md';
  await data.commit('엑셀에서 Step 가져오기', [
    { path, expected:null, text:'초안' }, { path:plan, expected:null, text:'본문' },
  ]);
  await data.undo({open:[]});
  assert.equal(await data.read(path),'초안');
  await data.undo({open:[path]});
  assert.equal(await data.read(path),null);
  await data.redo({open:[]});
  assert.equal(await data.read(path),null);
  await data.redo(path);
  assert.equal(await data.read(path),'초안');
});

test('undo on another screen leaves writing in an unseen note alone', async t => {
  const f = fixture();
  t.after(f.close);
  const data = await createWorkspaceData(f.app,f.plugin,yaml);
  await data.commit('노트',[{path:notePath,expected:null,text:'---\n{}\n---\n첫 줄'}]);
  const before = '---\n{"mi_status":"todo"}\n---\n메모', after = before.replace('todo','done');
  await data.commit('수정',[{path:issuePath,expected:null,text:before}]);
  await data.commit('수정',[{path:issuePath,expected:before,text:after}]);
  const written = '---\n{}\n---\n첫 줄\n회의 기록';
  await data.commit('노트 편집',[{path:notePath,expected:'---\n{}\n---\n첫 줄',text:written}]);
  await data.undo({open:[]});
  assert.equal(await data.read(issuePath),before);
  assert.equal(await data.read(notePath),written);
  await data.redo({open:[]});
  assert.equal(await data.read(issuePath),after);
  await data.undo({open:[notePath]});
  assert.equal(await data.read(issuePath),before);
  await data.undo({open:[notePath]});
  assert.equal(await data.read(notePath),'---\n{}\n---\n첫 줄');
});

test('undo on another screen leaves a memo, a board of Structure and says what it undid', async t => {
  const f = fixture();
  t.after(f.close);
  const messages: string[] = [];
  const data = await createWorkspaceData(f.app,f.plugin,yaml,message => { messages.push(message); });
  const fields = '---\n{"mi_status":"todo"}\n---\n', board = 'MI/.mi/boards/personal.json';
  await data.commit('추가',[{path:issuePath,expected:null,text:fields}]);
  await data.commit('T-0001 수정',[{path:issuePath,expected:fields,text:fields.replace('todo','done')}]);
  const memo = fields.replace('todo','done') + '회의 기록';
  await data.commit('메모',[{path:issuePath,expected:fields.replace('todo','done'),text:memo}]);
  await data.commit('분류 기준 변경',[{path:board,expected:null,text:'{}'}],{listAction:'개인 분류 기준 변경'});
  messages.length = 0;
  for (const screen of ['mi-kanban','mi-issues']) {
    await data.undo({open:[],screen});
    assert.equal(await data.read(issuePath),memo);
    assert.equal(await data.read(board),'{}');
    assert.equal(messages.pop(),'여기서 되돌릴 변경이 없어요.');
  }
  await data.undo({open:[],screen:'mi-structure'});
  assert.equal(await data.read(board),null);
  assert.match(messages.pop()!,/되돌렸어요/);
  await data.undo({open:[issuePath]});
  assert.equal(await data.read(issuePath),fields.replace('todo','done'));
  messages.length = 0;
  await data.undo({open:[],screen:'mi-kanban'});
  assert.equal(await data.read(issuePath),fields);
  assert.match(messages.pop()!,/T-0001 수정.*되돌렸어요/);
});

test('list history never consumes offscreen typing, skips unrelated edits and binds redo to its entry', async t => {
  const f = fixture();
  t.after(f.close);
  const messages: string[] = [];
  let redo: (() => Promise<void>) | undefined;
  const data = await createWorkspaceData(f.app,f.plugin,yaml,(message,action) => {
    messages.push(message);
    if (action) redo = action.run;
  });
  const list = {list:true} as const;
  await data.commit('일지 편집',[{path:journalPath,expected:null,text:'기록'}]);
  await data.commit('수정',[{path:issuePath,expected:null,text:'완료'}],{listAction:'할 일 완료'});
  await data.commit('노트 편집',[{path:notePath,expected:null,text:'보존'}]);
  await data.undo(list);
  assert.equal(await data.read(issuePath),null);
  assert.equal(messages.pop(),'할 일 완료를 되돌렸어요.');
  await data.undo(list);
  assert.equal(messages.pop(),'여기서 되돌릴 변경이 없어요.');
  assert.equal(await data.read(journalPath),'기록');
  assert.equal(await data.read(notePath),'보존');
  assert.ok(redo);
  await redo();
  assert.equal(await data.read(issuePath),'완료');
  await data.commit('목록 밖 수정',[{path:issuePath,expected:'완료',text:'새 값'}]);
  await data.undo(list);
  assert.equal(await data.read(issuePath),'새 값');
  await assert.rejects(redo);
});

import { EditorSave, recoverEditorDraft } from '../src/editor/save';
import { actions } from '../src/actions';

const draftFile = 'MI/.mi/drafts.json';
test('loop1 draft typed after a conflict survives a restart and resolving one pane preserves the other', async t => {
  const f = fixture({ [journalPath]: 'outside' });
  t.after(f.close);
  const data = await f.setup();
  for (const text of ['one', 'two']) {
    const slot = recoverEditorDraft(data, journalPath);
    const save = new EditorSave({initial:'start', read:()=>data.read(journalPath), commit:async()=>assert.fail(),
      apply:()=>{}, status:()=>{}, recover:slot.update});
    save.edit(text);
    await save.changedOutside();
    save.edit(text+' more');
  }
  await new Promise(resolve => setTimeout(resolve, 450));
  assert.match(f.files.get(draftFile) ?? '', /one more/);
  const next = await f.setup();
  const a = recoverEditorDraft(next,journalPath), b = recoverEditorDraft(next,journalPath);
  assert.deepEqual(new Set([a.draft?.text,b.draft?.text]), new Set(['one more','two more']));
  a.update(undefined,'saved');
  await next.drafts!.flush();
  assert.ok(!f.files.get(draftFile)!.includes(a.draft!.text));
  assert.ok(f.files.get(draftFile)!.includes(b.draft!.text));
});

test('loop1 resolved draft is removed from disk', async t => {
  const f=fixture();
  t.after(f.close);
  const data=await f.setup();
  const slot=recoverEditorDraft(data,notePath);
  slot.update({before:'base',text:'draft'},'failed');
  slot.retire();
  await data.drafts!.flush();
  assert.match(f.files.get(draftFile)!,/draft/);
  recoverEditorDraft(data,notePath).update(undefined,'saved');
  await data.drafts!.flush();
  assert.deepEqual(JSON.parse(f.files.get(draftFile)!),{});
});

test('loop1 corrupt drafts.json never blocks start and is kept in 보관', async t => {
  const f=fixture({[draftFile]:'{broken'});
  t.after(f.close);
  await f.setup();
  assert.ok([...f.files].some(([path,text])=>path.startsWith('MI/.mi/archive/') && text==='{broken'));
});

test('loop1 broken issue is listed as a problem with its path', async t => {
  const f=fixture({[issuePath]:document({...issueFields,title:32}), 'MI/이슈/bad.md':'---\nbroken: [\n---\n'});
  t.after(f.close);
  f.app.metadataCache.getFileCache = () => null;
  const data=await f.setup();
  for(const path of [issuePath,'MI/이슈/bad.md']) assert.match(data.problems?.get(path) ?? '',/\d+행/);
  f.files.set(issuePath,document(issueFields));
  f.change(issuePath);
  assert.equal(data.problems?.has(issuePath),false);
});

test('loop1 Plan problem has a physical TSV line and clears after repair', async t => {
  const path='MI/제품/합성/Plan.steps.tsv';
  const header=PLAN_COLUMNS.join('\t')+'\n';
  const f=fixture({[path]:header+'bad\n',[path.replace('.steps.tsv','.md')]:document({
    mi_type:'plan',mi_id:'PL-000001',product:'P-000001',plan:'Plan',steps_file:'Plan.steps.tsv'})});
  t.after(f.close);
  const data=await f.setup();
  await assert.rejects(data.steps('PL-000001'),/Plan.steps.tsv.*2행/);
  assert.match(data.problems?.get(path) ?? '',/2행/);
  f.files.set(path,header);
  f.change(path);
  await data.steps('PL-000001');
  assert.equal(data.problems?.has(path),false);
});

test('loop1 both backup layouts stay readable and out of link suggestions',async t=>{
  const old='MI/보관/2026-01-01/old-id/';
  const deck='MI/노트/source.pptx';
  const f=fixture({[notePath]:'one',[old+notePath]:'zero',[old+deck]:'copy',[deck]:'deck'});
  t.after(f.close);
  const data=await f.setup();
  assert.deepEqual([...data.presentationPaths!()],[deck]);
  for(const [expected,text] of [['one','two'],['two','three']]) await data.commit('edit',[{path:notePath,expected,text}]);
  const names=[...f.files.keys()].filter(path=>/^MI\/\.mi\/archive\/[^/]+\/\d{6} N-0001.md/.test(path));
  assert.equal(names.length,2);
  assert.equal(await data.read(old+notePath),'zero');
  assert.equal(await data.read(names[0]),'one');
  assert.ok(names.every(path=>!f.app.vault.getFileByPath(path)));
  const versions=await data.archives!(notePath,'');
  assert.deepEqual(new Set(versions.map(file=>file.path)),new Set([...names,old+notePath]));
  await assert.rejects(data.commit('overwrite',[{path:names[0],expected:'one',text:'replaced'}]));
  assert.equal(await data.read(names[0]),'one');
  await data.undo();
  assert.equal(f.files.get(notePath),'two');
});

import * as issueActions from '../src/actions';
import * as saves from '../src/editor/save';
import { ColumnSession } from '../src/editor/columnSession';

for (const operation of ['trash','status','journal']) test('safe records · replaced issue blocks '+operation,async t=>{
  const journal = document({mi_type:'journal',mi_id:'jr/2026-12-15'},'- [ ] 합성 BSP [[T-0001]]');
  const f=fixture({[issuePath]:document(issueFields),[journalPath]:journal});
  t.after(f.close);
  const data=await f.setup(), ctx={data,notify:assert.fail} as unknown as Context;
  const replacement=document({...issueFields,mi_id:'T-0099'},'다른 글');
  f.files.set(issuePath,replacement);
  const api=actions(ctx);
  await assert.rejects(operation==='trash' ? api.trashIssue('T-0001') :
    operation==='status' ? api.patchIssue('T-0001',{status:'done'}) :
    issueActions.commitJournal(ctx,journalPath,journal,journal.replace('[ ]','[x]')),Conflict);
  assert.equal(f.files.get(issuePath),replacement);
  assert.equal(f.files.get(journalPath),journal);
});

test('safe records · delayed metadata cannot overwrite an outside status',async t=>{
  const f=fixture({[issuePath]:document(issueFields)});
  t.after(f.close);
  const data=await f.setup(), api=actions({data,notify:assert.fail} as unknown as Context);
  const replacement=document({...issueFields,status:'hold'},'바깥 글');
  f.files.set(issuePath,replacement);
  await assert.rejects(api.patchIssue('T-0001',{status:'done'}),Conflict);
  assert.equal(f.files.get(issuePath),replacement);
});

test('safe records · rename keeps a first alias written by the user',async t=>{
  const f=fixture({[issuePath]:document({...issueFields,aliases:['별명','다른 별명']})});
  t.after(f.close);
  const data=await f.setup();
  await actions({data,notify:assert.fail} as unknown as Context).patchIssue('T-0001',{title:'새 제목'});
  assert.deepEqual(splitDocument(f.files.get(issuePath)!,yaml).fields.aliases,['새 제목','별명','다른 별명']);
});

test('safe records · change one field without reformatting the YAML or adding a final newline',()=>{
  const raw = "\ufeff---  \r\n# 유지\r\nstatus: 'todo'   # 이유\r\nextra: 001 # 숫자\r\n...";
  assert.equal(replaceFrontmatter(raw,{status:'done',extra:'001'},{...simpleHeader,
    stringify:(fields:Record<string,unknown>)=>Object.entries(fields).map(([key,value])=>key+': '+JSON.stringify(value)).join('\n')+'\n'}),raw.replace("'todo'",'"done"'));
});

test('safe records · disconnect preserves a user BOM and whitespace outside a created block',async t=>{
  const f=fixture();
  t.after(f.close);
  const agents=(await f.setup()).agents!;
  await agents.apply(await agents.preview(),'connect');
  f.files.set('AGENTS.md','\ufeff'+f.files.get('AGENTS.md')!+'  \r\n');
  await agents.apply(await agents.preview(),'disconnect');
  assert.equal(f.files.get('AGENTS.md'),'\ufeff  \r\n');
});

test('safe records · pending large text survives quit without local storage',async t=>{
  const f=fixture();
  t.after(f.close);
  const data=await f.setup(), slot=data.drafts!.open(notePath);
  const text='가'.repeat(700000)+'📝';
  slot.update({before:'old',text},'pending');
  await data.drafts!.flush();
  const recovered=(await f.setup()).drafts!.open(notePath).draft;
  assert.equal(recovered?.text.length,text.length);
  assert.ok(recovered?.text===text);
});

test('safe records · resolving a stale lease cannot delete a newer disk draft',async t=>{
  const id='00000000-0000-0000-0000-000000000001';
  const record=(text:string)=>JSON.stringify({[id]:{path:notePath,before:'old',text}});
  const f=fixture({[draftFile]:record('first')});
  t.after(f.close);
  const data=await f.setup(), slot=data.drafts!.open(notePath);
  f.files.set(draftFile,record('outside'));
  slot.update(undefined,'saved');
  await data.drafts!.flush();
  assert.equal(f.files.get(draftFile),record('outside'));
});

test('safe records · HTML rename cannot erase a destination recovery draft',async t=>{
  const from='MI/노트/가.html', to='MI/노트/나.html';
  const f=fixture({[from]:'<p>합성</p>'});
  t.after(f.close);
  const data=await f.setup(), key='html.draft.'+to;
  const draft={value:'이전 초안',expected:'old'};
  await data.remember(key,draft);
  f.files.delete(from);
  f.files.set(to,'<p>합성</p>');
  f.vaultEvents.emit('rename',{path:to},from);
  await data.html.flush();
  assert.deepEqual((await f.setup()).state(key,null),draft);
});

test('safe records · failed HTML storage write stays readable and retries on flush',async t=>{
  const f=fixture();
  t.after(f.close);
  const data=await f.setup(), adapter=f.app.vault.adapter, write=adapter.write;
  adapter.write=async()=>{throw Error('EBUSY');};
  data.html.set('N-0001',{memo:'보존'});
  await data.html.flush();
  adapter.write=write;
  assert.deepEqual(await data.html.get('N-0001'),{memo:'보존'});
  await data.html.flush();
  assert.deepEqual(await (await f.setup()).html.get('N-0001'),{memo:'보존'});
});


test('loop1 title changed outside during an edit is not overwritten',async t=>{
  const f=fixture({[issuePath]:document(issueFields)});
  t.after(f.close);
  const data=await f.setup();
  const ctx={data,notify:assert.fail} as unknown as Context;
  Object.assign(ctx,actions(ctx));
  const edit=new issueActions.IssueEdit(ctx,data.issues.get('T-0001')!);
  f.files.set(issuePath,document({...issueFields,title:'outside'},'new body'));
  let values:unknown[]=[];
  await edit.save({title:'mine'},async (mine,outside)=>{values=[mine,outside];return false;});
  assert.deepEqual(values,['mine','outside']);
  assert.equal(splitDocument(f.files.get(issuePath)!,yaml).fields.title,'outside');
  await edit.save({title:'mine'},async ()=>true);
  assert.equal(splitDocument(f.files.get(issuePath)!,yaml).fields.title,'mine');
  assert.ok(f.files.get(issuePath)!.endsWith('new body'));
});

test('IssueEdit remembers its own saves and still asks after an outside change',async t=>{
  const f=fixture({[issuePath]:document(issueFields)});
  t.after(f.close);
  const data=await f.setup();
  const ctx={data,notify:assert.fail} as unknown as Context;
  Object.assign(ctx,actions(ctx));
  const edit=new issueActions.IssueEdit(ctx,data.issues.get('T-0001')!);
  const save=(f_date:string)=>edit.save({fields:{f_date}},async ()=>assert.fail());
  await save('2026-12-23');
  await save('2026-12-24');
  await save('2026-12-24');
  await edit.save({due:'2026-12-23'},async ()=>assert.fail());
  await edit.save({due:'2026-12-24'},async ()=>assert.fail());
  const current=splitDocument(f.files.get(issuePath)!,yaml).fields;
  assert.equal(current.f_date,'2026-12-24');
  assert.equal(current.due,'2026-12-24');
  const outside=document({...current,f_date:'2026-12-25'});
  f.files.set(issuePath,outside);
  assert.equal(await edit.save({fields:{f_date:'2026-12-26'}},async (mine,value)=>{
    assert.deepEqual([mine,value],['2026-12-26','2026-12-25']);
    return false;
  }),false);
  assert.equal(f.files.get(issuePath),outside);
  await save('2026-12-25');
});

test('IssueEdit can refill a cleared custom date and detects an outside edit after clearing',async t=>{
  const f=fixture({[issuePath]:document(issueFields)});
  t.after(f.close);
  const data=await f.setup();
  const ctx={data,notify:assert.fail} as unknown as Context;
  Object.assign(ctx,actions(ctx));
  const edit=new issueActions.IssueEdit(ctx,data.issues.get('T-0001')!);
  const save=(f_date:string|null)=>edit.save({fields:{f_date}},async ()=>assert.fail('unexpected conflict'));
  await save('2026-12-23');
  await save(null);
  await save('2026-12-24');
  const fields=()=>splitDocument(f.files.get(issuePath)!,yaml).fields;
  assert.equal(fields().f_date,'2026-12-24');
  await save(null);
  const outside=document({...fields(),f_date:'2026-12-25'});
  f.files.set(issuePath,outside);
  let choices=0;
  assert.equal(await edit.save({fields:{f_date:'2026-12-26'}},async (mine,value)=>{
    choices++;
    assert.deepEqual([mine,value],['2026-12-26','2026-12-25']);
    return false;
  }),false);
  assert.equal(choices,1);
  assert.equal(f.files.get(issuePath),outside);
});

test('loop1 Esc in the title keeps title and aliases on disk',async t=>{
  for(const aliases of [undefined,['original alias','other']]) {
    const original={...issueFields,aliases};
    const f=fixture({[issuePath]:document(original)});
    t.after(f.close);
    const data=await f.setup();
    const ctx={data,notify:assert.fail} as unknown as Context;
    Object.assign(ctx,actions(ctx));
    const edit=new issueActions.IssueEdit(ctx,data.issues.get('T-0001')!);
    f.files.set(issuePath,document({...original,priority:'high'},'outside body'));
    await edit.save({title:'mine'},async ()=>assert.fail());
    assert.equal(splitDocument(f.files.get(issuePath)!,yaml).fields.title,'mine');
    await edit.save({title:'second'},async ()=>assert.fail());
    await edit.cancelTitle();
    const initial = document({...original,priority:'high'},'outside body');
    assert.equal(f.files.get(issuePath),initial);
    await data.undo(issuePath);
    await data.redo(issuePath);
    assert.equal(f.files.get(issuePath),initial);
    const result=splitDocument(f.files.get(issuePath)!,yaml);
    assert.equal(result.fields.title,original.title);
    assert.deepEqual(result.fields.aliases,aliases);
    assert.equal(result.fields.priority,'high');
    assert.equal(result.body,'outside body');
  }
});

test('loop1 status is not saved while a deck is dirty',()=>{
  assert.match(saves.saveLabel('other',[{path:'slide.pptx',state:'pending'}],'저장됨'),/저장 안 됨.*slide.pptx/);
});
test('loop1 status is not saved during a conflict',()=>{
  assert.match(saves.saveLabel(notePath,[{path:notePath,state:'conflict'}],'저장됨'),/저장 안 됨.*N-0001/);
});

test('loop1 a column conflict retains the assembled note after typing on',async t=>{
  const f=fixture({[notePath]:'outside'});
  t.after(f.close);
  const data=await f.setup();
  const session=new ColumnSession(data,notePath,'base',()=>{});
  await assert.rejects(session.commit(0,'edit',[{path:notePath,text:'first',expected:'base'}]));
  session.input(0,{before:'base',text:'latest'},'pending');
  await data.drafts!.flush();
  const next=await f.setup();
  const reopened=new ColumnSession(next,notePath,'outside',()=>{});
  assert.equal(reopened.conflict,true);
  assert.equal(reopened.text,'latest');
  await reopened.resolve('mine');
  assert.equal(f.files.get(notePath),'latest');
});

test('loop1 keep both appends only the journal body and does not overwrite outside', async t=>{
  const f=fixture({[journalPath]:'outside'});
  t.after(f.close);
  const data=await f.setup();
  const ctx={data} as Context;
  await saves.keepBoth(ctx,journalPath,'---\nmi_type: journal\n---\nmine','outside');
  assert.match(f.files.get(journalPath)!,/^outside\n내 글 \d\d:\d\d.*\nmine$/);
  await assert.rejects(saves.keepBoth(ctx,journalPath,'mine again','outside'));
});

test('loop1 duplicate ID and title find the second path and identify the actual ID line',async t=>{
  const copy='MI/이슈/copy.md';
  const text='---\nmi_type: issue\nlevel: issue\nmi_id: T-0001\nstatus: todo\ntitle: original\n---\n';
  const f=fixture({[issuePath]:text,[copy]:text.replace('original','duplicateTitle')},simpleHeader);
  t.after(f.close);
  const data=await f.setup();
  assert.match(data.problems?.get(copy) ?? '',/4행/);
  for(const query of ['T-0001','duplicateTitle']) assert.ok(searchIndex(data,query).some(r=>r.path===copy));
  f.files.delete(issuePath);
  f.vaultEvents.emit('delete',{path:issuePath});
  assert.equal(data.problems?.has(copy),false);
});

test('loop1 malformed note header is a problem even if the metadata cache returns no fields', async t=>{
  const f=fixture({[notePath]:'---\nmi_type: note\nbroken: [\n---\n','MI/노트/plain.md':'plain text'},simpleHeader);
  t.after(f.close);
  f.app.metadataCache.getFileCache = ()=>({});
  const data=await f.setup();
  assert.ok(data.problems?.has(notePath));
  assert.equal(data.problems?.has('MI/노트/plain.md'),false);
});

test('loop1 keep both creates a sibling with a fresh ID and never edits the source',async t=>{
  const text='---\nmi_type: note\nmi_id: N-0001\n---\noutside';
  const f=fixture({[notePath]:text},simpleHeader);
  t.after(f.close);
  const data=await f.setup();
  await saves.keepBoth({data,notify() {}} as Context,notePath,text.replace('outside','mine'),text);
  const other=[...data.notes.values()].find(note=>note.id!=='N-0001');
  assert.match(other?.path ?? '',/N-0001 \(내 글 \d{4}-\d\d-\d\d \d{6}\).md$/);
  assert.ok(f.files.get(other!.path)!.endsWith('mine'));
  assert.equal(f.files.get(notePath),text);
});

test('loop1 unrelated edits merge and custom field conflicts require a choice',async t=>{
  const f=fixture({[issuePath]:document({...issueFields,f_rank:2})});
  t.after(f.close);
  const data=await f.setup();
  const ctx={data,notify:assert.fail} as unknown as Context;
  Object.assign(ctx,actions(ctx));
  const edit=new issueActions.IssueEdit(ctx,data.issues.get('T-0001')!);
  f.files.set(issuePath,document({...issueFields,f_rank:3},'other'));
  assert.equal(await edit.save({fields:{f_rank:5}},async (mine,outside)=>{
    assert.deepEqual([mine,outside],[5,3]);
    return false;
  }),false);
  await edit.save({due:'2026-12-31'},async()=>assert.fail());
  assert.equal(splitDocument(f.files.get(issuePath)!,yaml).fields.f_rank,3);
  assert.ok(f.files.get(issuePath)!.endsWith('other'));
});

test('loop1 pending field edits keep status unsaved independently of the body', async t=>{
  const f=fixture();
  t.after(f.close);
  const data=await f.setup();
  const drafts=data.drafts!;
  const release=drafts.pendingField(issuePath);
  const label=()=>saves.saveLabel(issuePath,drafts.states,'저장됨');
  assert.match(label(),/저장 안 됨.*T-0001/);
  const slot=drafts.open(issuePath);
  slot.update({before:'body',text:'changed'},'pending');
  release();
  assert.match(label(),/저장 안 됨/);
  slot.update(undefined,'saved');
  assert.equal(label(),'저장됨');
  assert.equal(f.files.has(draftFile),false);
});

test('loop2 typing alone is throttled, conflicts and destructive actions keep the exact previous text', async t => {
  const f = fixture({[notePath]:'one'});
  t.after(f.close);
  const data = await f.setup();
  const write = (label:string,expected:string,text:string) => data.commit(label,[{path:notePath,expected,text}]);
  const copies = () => [...f.files].filter(([p])=>p.startsWith('MI/.mi/archive/') && p.endsWith('/'+notePath+'.bak')).map(([,text])=>text);
  await write('노트 편집','one','two');
  await write('노트 편집','two','three');
  assert.deepEqual(copies(),['one']);
  f.files.set(notePath,'outside');
  await assert.rejects(write('노트 편집','three','draft'),Conflict);
  assert.deepEqual(copies(),['one','outside']);
  for (const label of ['노트 바꾸기','이전 글 복원','가져오기']) {
    const previous = f.files.get(notePath)!;
    await write('노트 편집',previous,previous+'!');
    await write(label,previous+'!',label);
    assert.equal(copies().at(-1),previous+'!');
  }
  await data.commit('삭제',[{path:notePath,expected:'가져오기',trash:true}]);
  assert.equal(copies().at(-1),'가져오기');
  await data.undo();
  assert.equal(f.files.get(notePath),'가져오기');
});

test('I7 · global search includes journal text but keeps bulk replacement scoped to notes',async()=>{
  const path='MI/일지/2026/2026-12-29.md';
  const data={notes:new Map(),journals:new Map([['2026-12-29',path]]),read:async()=>'- 일지 검색'} as unknown as Context['data'];
  const found=await new BodySearch(data).run('일지 검색',false);
  assert.equal(found?.groups[0]?.path,path);
  assert.equal(found?.groups[0]?.hits[0].reason,'일지');
});

test('N3 · renaming an unranked sibling preserves position without rewriting neighbours',async t=>{
  const paths=['A.md','B.md','C.pdf'].map(name=>prefix+name);
  const fx=fixture(Object.fromEntries(paths.map(path=>[path,'data'])));
  t.after(fx.close);
  const data=await fx.setup();
  const ctx={data,refresh(){},notify(){}} as unknown as Context;
  const renamed=await renameEntry(ctx,paths[1],'Z');
  const ordered=()=>noteTree(data.notes.values(),JSON.parse(fx.files.get(treePath)??'{}'),data.tree)
    .get('MI/노트')!.children.map(child=>child.path);
  assert.deepEqual(ordered(),[paths[0],renamed,paths[2]]);
  assert.equal(fx.files.get(paths[0]),'data');
  await data.undo();
  assert.deepEqual(ordered(),paths);
  await data.redo();
  assert.deepEqual(ordered(),[paths[0],renamed,paths[2]]);
});

test('safe records · changing status cannot edit a note substituted for a journal',async t=>{
  const journal=document({mi_type:'journal',mi_id:'jr/2026-12-15'},'- [ ] 합성 BSP [[T-0001]]');
  const f=fixture({[issuePath]:document(issueFields),[journalPath]:journal});
  t.after(f.close);
  const data=await f.setup(), api=actions({data,notify:assert.fail} as unknown as Context);
  const outside=document({mi_type:'note',mi_id:'N-0002'},'- [ ] 합성 BSP [[T-0001]]');
  f.files.set(journalPath,outside);
  await assert.rejects(api.patchIssue('T-0001',{status:'done'}),Conflict);
  assert.equal(f.files.get(journalPath),outside);
  assert.equal(f.files.get(issuePath),document(issueFields));
});

test('safe settings · invalid state is reported and kept in the archive before work goes on',async t=>{
  const path='MI/.mi/state.json';
  for (const raw of ['{','[]']) {
    const f=fixture({[path]:raw}), notices:string[]=[];
    t.after(f.close);
    const data=await createWorkspaceData(f.app,f.plugin,yaml,message=>{notices.push(message);});
    assert.equal(notices.filter(message=>message.includes('state.json')).length,1);
    await data.remember('test',true);
    assert.deepEqual(JSON.parse(f.files.get(path)!),{test:true});
    assert.ok([...f.files].some(([at,text])=>at.startsWith(archiveRoot+'/') && text===raw));
  }
});

test('safe settings · a stale HTML pane cannot clear a newer outside draft',async t=>{
  const path='MI/.mi/state.json', key='html.draft.N-0001';
  const before={value:'이전',expected:'first'}, outside={value:'다른 창',expected:'next'};
  const f=fixture({[path]:JSON.stringify({[key]:before})});
  t.after(f.close);
  const data=await f.setup();
  f.files.set(path,JSON.stringify({[key]:outside}));
  await assert.rejects(data.remember(key,null),Conflict);
  assert.deepEqual(JSON.parse(f.files.get(path)!)[key],outside);
});

test('safe records · an unclosed header cannot be buried under a second one',()=>{
  assert.throws(()=>replaceFrontmatter('---\nmi_id: N-0001\nbroken: [',{status:'done'},simpleHeader));
});

test('safe records · note names are searchable across Hangul composition',async t=>{
  const path='MI/노트/'+'한글'.normalize('NFD')+'.md';
  const f=fixture({[path]:document({mi_type:'note',mi_id:'N-0001'})});
  t.after(f.close);
  const data=await f.setup();
  assert.equal(searchIndex(data,'한글')[0]?.path,path);
});

test('safe records · a flow header keeps untouched numeric tokens and spacing',()=>{
  const text='---\r\n{  "raw":9007199254740993, "status":"todo" }\r\n---\r\n본문';
  const {fields}=splitDocument(text,yaml);
  const next=replaceFrontmatter(text,{...fields,status:'done'},yaml);
  assert.equal(next,text.replace('"todo"','"done"'));
});

for (const occupied of [false,true]) test('files 6 · skip a stale rename before restoring the previous one, occupied='+occupied,async t=>{
  const f=fixture(pair), messages:string[]=[];
  t.after(f.close);
  const data=await createWorkspaceData(f.app,f.plugin,yaml,message=>messages.push(message));
  const ctx={data,refresh(){},notify(){}} as unknown as Context;
  const b=await renameEntry(ctx,prefix+'B.md','B1');
  const a=await renameEntry(ctx,prefix+'A.md','A1');
  if (occupied) f.files.set(prefix+'A.md','외부');
  else await f.app.fileManager.renameFile(f.app.vault.getFileByPath(a)!,prefix+'A2.md');
  await data.undo();
  assert.ok(messages.some(message=>message.includes('A1') && message.includes('건너')));
  await data.undo();
  assert.equal(f.files.get(prefix+'B.md'),pair[prefix+'B.md']);
  assert.equal(f.files.has(b),false);
  assert.equal(f.files.get(occupied?a:prefix+'A2.md'),pair[prefix+'A.md']);
  assert.equal(f.files.get(prefix+'A.md'),occupied?'외부':undefined);
  await data.redo();
  assert.equal(f.files.get(b),pair[prefix+'B.md']);
});

test('files 6 · an outside edit survives skipping a stale undo and undoing a different file',async t=>{
  const f=fixture(pair), messages:string[]=[];
  t.after(f.close);
  const data=await createWorkspaceData(f.app,f.plugin,yaml,message=>messages.push(message));
  const a=prefix+'A.md', b=prefix+'B.md';
  await data.commit('앞 작업',[{path:b,text:'앞',expected:pair[b]}]);
  await data.commit('뒤 작업',[{path:a,text:'뒤',expected:pair[a]}]);
  f.files.set(a,'외부');
  await data.undo();
  assert.ok(messages.some(message=>message.includes('뒤 작업') && message.includes('건너')));
  await data.undo();
  assert.equal(f.files.get(a),'외부');
  assert.equal(f.files.get(b),pair[b]);
});

const legacyPath = 'MI/.mi/boards/default.json';
const legacyBoard = { name:'합성', placements:{'T-0002':{parent:'T-0001',order:5}} };
test('legacy layout copies once across two windows, retains inherited placements and avoids a taken name', async t => {
  const original = JSON.stringify(legacyBoard);
  const f = fixture({
    [legacyPath]: original, [issuePath]: document({...issueFields,mi_order:8}),
    'MI/이슈/T-0003.md': document({...issueFields,mi_id:'T-0003',parent:'[[T-0001]]',mi_order:9}),
    'MI/.mi/boards/taken.json': JSON.stringify({name:'이전 자유 배치',scope:'personal',issueIds:[],placements:{}}),
  });
  t.after(f.close);
  await Promise.all([f.setup(),f.setup()]);
  const data = await f.setup();
  const ids = (await data.listBoardIds()).filter(id=>!['default','taken'].includes(id));
  assert.equal(ids.length,1);
  const copy = JSON.parse(f.files.get('MI/.mi/boards/'+ids[0]+'.json')!);
  assert.match(copy.name,/^이전 자유 배치.+/);
  assert.equal(copy.scope,'personal');
  assert.deepEqual(copy.issueIds.sort(),['T-0001','T-0002','T-0003']);
  assert.deepEqual(copy.placements['T-0002'],legacyBoard.placements['T-0002']);
  assert.deepEqual(copy.placements['T-0003'],{parent:'T-0001',order:9});
  assert.equal(f.files.get(legacyPath),original);
  assert.equal(f.removed.size,0);
});

test('legacy layout copies a named board on free without changing its membership or source', async t => {
  const path = 'MI/.mi/boards/a.json';
  const original = JSON.stringify({...legacyBoard,scope:'department',issueIds:['T-0002','T-0001']});
  const f = fixture({[path]:original,'MI/.mi/state.json':JSON.stringify({structureBoards:{byBoard:{a:{mode:'free'}}}})});
  t.after(f.close);
  await f.setup();
  const ids = (await (await f.setup()).listBoardIds()).filter(id=>!['default','a'].includes(id));
  assert.equal(ids.length,1);
  const copy = JSON.parse(f.files.get('MI/.mi/boards/'+ids[0]+'.json')!);
  assert.equal(copy.name,'이전 자유 배치');
  assert.equal(copy.scope,'department');
  assert.deepEqual(copy.issueIds,['T-0002','T-0001']);
  assert.deepEqual(copy.placements,legacyBoard.placements);
  assert.equal(f.files.get(path),original);
});

for (const [name,raw,expected] of [
  ['empty', '{"name":"합성","placements":{}}',0], ['damaged','{"placements":',1], ['blank','',1],
] as const) test('legacy layout leaves '+name+' input alone',async t=>{
  const f = fixture({[legacyPath]:raw});
  t.after(f.close);
  const notices:string[]=[];
  const data=await createWorkspaceData(f.app,f.plugin,yaml,message=>notices.push(message));
  assert.deepEqual(await data.listBoardIds(),['default']);
  assert.equal(f.files.get(legacyPath),raw);
  assert.equal(notices.length,expected);
});

test('legacy layout publishes only one complete copy across separate disk adapters',async t=>{
  const base=await mkdtemp(join(tmpdir(),'mi-board-'));
  t.after(()=>rm(base,{recursive:true,force:true}));
  const dir=join(base,'MI/.mi/boards');
  await mkdir(dir,{recursive:true});
  const windowStore=()=>new Store({vault:{adapter:{getFullPath:(path:string)=>join(base,path)}}} as unknown as App,()=>{},yaml);
  const path='MI/.mi/boards/legacy-a.json';
  const versions=['가','나'].map(name=>JSON.stringify({...legacyBoard,name}));
  await Promise.all(versions.map(text=>windowStore().createBoardCopy(path,text)));
  const original=await readFile(join(base,path),'utf8');
  assert.ok(versions.includes(original));
  await windowStore().createBoardCopy(path,'{}');
  assert.equal(await readFile(join(base,path),'utf8'),original);
  assert.deepEqual(await readdir(dir),['legacy-a.json']);
});

test('task move owns the new journal for scoped undo and redo, unless edited outside',async t=>{
  const dest=journalPath.replace('15.md','16.md');
  const original=document({...issueFields,planned:'2026-12-15'});
  const journal=document({mi_type:'journal',mi_id:'jr/2026-12-15'},'앞\n- [ ] 합성 BSP [[T-0001]]\n  - 하위 기록\n뒤');
  const f=fixture({[issuePath]:original,[journalPath]:journal},{
    ...yaml,parse:(text:string)=>text.trim().startsWith('{') ? JSON.parse(text) : simpleHeader.parse(text),
  });
  t.after(f.close);
  const data=await f.setup();
  const api=actions({data,notify:assert.fail} as unknown as Context);
  await api.patchIssue('T-0001',{planned:'2026-12-16'});
  const moved=f.files.get(dest)!;
  assert.match(moved,/하위 기록/);
  await data.undo(journalPath);
  assert.equal(f.removed.get(dest),moved);
  assert.equal(f.files.get(journalPath),journal);
  assert.equal(f.files.get(issuePath),original);
  await data.redo(journalPath);
  assert.equal(f.files.get(dest),moved);
  const source=f.files.get(journalPath), issue=f.files.get(issuePath);
  f.files.set(dest,moved+'\n외부 기록');
  await assert.rejects(data.undo(issuePath),Conflict);
  assert.equal(f.files.get(dest),moved+'\n외부 기록');
  assert.equal(f.files.get(journalPath),source);
  assert.equal(f.files.get(issuePath),issue);
});
test('a pre-upgrade ID-only copy is reused until the source changes',async t=>{
  const old='legacy-'+sha256('default').slice(0,32);
  const path='MI/.mi/boards/'+old+'.json';
  const original=JSON.stringify({...legacyBoard,name:'이전 자유 배치',scope:'personal',issueIds:['T-0002','T-0001']});
  const f=fixture({[legacyPath]:JSON.stringify(legacyBoard),[path]:original});
  t.after(f.close);
  assert.deepEqual(await (await f.setup()).listBoardIds(),['default',old]);
  f.files.set(legacyPath,JSON.stringify({...legacyBoard,placements:{'T-0002':{parent:'',order:11}}}));
  const ids=await (await f.setup()).listBoardIds();
  assert.equal(ids.length,3);
  assert.equal(f.files.get(path),original);
  const added=ids.find(id=>id!==old && id!=='default')!;
  assert.match(JSON.parse(f.files.get('MI/.mi/boards/'+added+'.json')!).name,/변경본/);
});

test('a changed legacy arrangement gets one more board, never replacing the first',async t=>{
  const f=fixture({[legacyPath]:JSON.stringify(legacyBoard)});
  t.after(f.close);
  await f.setup();
  f.files.set(legacyPath,JSON.stringify({...legacyBoard,placements:{'T-0002':{parent:'',order:9}}}));
  await f.setup();
  const ids=(await (await f.setup()).listBoardIds()).filter(id=>id!=='default');
  const copies=ids.map(id=>JSON.parse(f.files.get('MI/.mi/boards/'+id+'.json')!));
  assert.deepEqual(copies.map(b=>b.placements['T-0002'].order).sort(),[5,9]);
  assert.equal(new Set(copies.map(b=>b.name)).size,2);
});

test('conflict and CP949 layouts survive alongside a broken copy with one actionable notice',async t=>{
  const conflict='MI/.mi/boards/default (sync conflict).json';
  const bad='MI/.mi/boards/default (broken copy).json';
  const f=fixture({[legacyPath]:JSON.stringify(legacyBoard),[conflict]:'��',[bad]:'{'});
  t.after(f.close);
  const raw=JSON.stringify({...legacyBoard,name:'X',placements:{'T-0002':{parent:'',order:7}}});
  const [left,right]=raw.split('X');
  f.app.vault.adapter.readBinary=async path=>{
    assert.equal(path,conflict);
    return Uint8Array.from(Buffer.concat([Buffer.from(left),Buffer.from([0xb0,0xa1]),Buffer.from(right)])).buffer;
  };
  const notices:string[]=[];
  const data=await createWorkspaceData(f.app,f.plugin,yaml,m=>notices.push(m));
  const ids=(await data.listBoardIds()).filter(id=>id!=='default');
  assert.deepEqual(ids.map(id=>JSON.parse(f.files.get('MI/.mi/boards/'+id+'.json')!).placements['T-0002'].order).sort(),[5,7]);
  assert.equal(notices.length,1);
  assert.ok(notices[0].includes(bad.split('/').pop()!));
  assert.equal(f.files.get(conflict),'��');
  assert.equal(f.files.get(bad),'{');
});

test('an inherited parent cycle does not block the default layout copy',async t=>{
  const f=fixture({[legacyPath]:JSON.stringify(legacyBoard),
    [issuePath]:document({...issueFields,parent:'[[T-0002]]'}),
    'MI/이슈/T-0002.md':document({...issueFields,mi_id:'T-0002',parent:'[[T-0001]]'})});
  t.after(f.close);
  const data=await f.setup();
  const ids=(await data.listBoardIds()).filter(id=>id!=='default');
  assert.equal(ids.length,1);
  const board=JSON.parse(f.files.get('MI/.mi/boards/'+ids[0]+'.json')!);
  assert.equal(board.placements['T-0001'].parent,'T-0002');
  assert.equal(board.placements['T-0002'].parent,'T-0001');
});

test('named conflict copies retain membership and invalid bytes are reported together',async t=>{
  const conflict='MI/.mi/boards/a (conflict).json';
  const raw=JSON.stringify({...legacyBoard,scope:'department',issueIds:['T-0002','T-0001']});
  const f=fixture({[conflict]:raw,[legacyPath]:'�','MI/.mi/boards/b (bad).json':'{'});
  t.after(f.close);
  f.app.vault.adapter.readBinary=async()=>Uint8Array.of(0x81).buffer;
  const notices:string[]=[];
  const data=await createWorkspaceData(f.app,f.plugin,yaml,m=>notices.push(m));
  const ids=(await data.listBoardIds()).filter(id=>id!=='default');
  assert.equal(ids.length,1);
  const board=JSON.parse(f.files.get('MI/.mi/boards/'+ids[0]+'.json')!);
  assert.equal(board.scope,'department');
  assert.deepEqual(board.issueIds,['T-0002','T-0001']);
  assert.equal(notices.length,1);
  assert.match(notices[0],/default.json/);
  assert.ok(notices[0].includes('b (bad).json'));
});
