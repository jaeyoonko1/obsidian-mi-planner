import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { archiveVersions, backupPath, legacyBackup, migrateBackups } from '../src/data/backup';
import { Drafts } from '../src/data/drafts';
import type { Store } from '../src/data/store';
import { physicalIndex, readDocument, writeDocument } from '../src/core/markdown/serialize';
import { propertyLocation } from '../src/data/document';

const path = 'MI/노트/원본.md';
test('G1 · only known archive layouts migrate, both suffixes stay readable', () => {
  const prefix = 'MI/보관/2026-12-31/';
  for (const file of [path,'a.html','b.pptx','dir/c.xlsx']) {
    const old = prefix + '130102 ' + file.split('/').pop() + ' (2)/' + file;
    assert.ok(backupPath(file,()=>false).endsWith('/'+file+'.bak'));
    assert.ok(legacyBackup(old));
    assert.ok(legacyBackup(prefix+'fc63b828-29c6-4134-b6d6-19f71d09f593/'+file));
    for (const skip of [old+'.bak',old.slice(3),prefix+'personal/'+file,prefix+'130102 other.md/'+file,
      old.replace('2026-12-31','2026-02-30')]) assert.equal(legacyBackup(skip),false);
    const files = [old,old+'.bak',old+'.bak.bak'].map(path=>({path,stat:{size:2,mtime:0}}));
    assert.equal(archiveVersions(file,files).length,2);
  }
});

test('G1 · a stopped migration resumes without replacing a collision or touching unrelated files', async t => {
  const prefix = 'MI/보관/2026-12-31/120000 ';
  const old = (name:string)=>prefix+name+'/MI/노트/'+name;
  const files = new Map([old('a.md'),old('b.md'),old('c.md'),old('c.md')+'.bak',prefix+'other/u.md']
    .map(path=>[path,{path}]));
  const calls:string[] = [];
  const jobs:IdleRequestCallback[] = [];
  const idle = globalThis.requestIdleCallback;
  globalThis.requestIdleCallback = cb=>jobs.push(cb);
  t.after(()=>{ globalThis.requestIdleCallback = idle; });
  let stopped = false;
  const vault = {
    getFiles:()=>[...files.values()],
    getAbstractFileByPath:(key:string)=>files.get(key),
    getFileByPath:(key:string)=>files.get(key),
    adapter:{exists:async(key:string)=>files.has(key)},
    rename:async(file:{path:string},target:string)=>{
      calls.push(file.path);
      files.delete(file.path);
      file.path=target;
      files.set(target,file);
    },
  } as unknown as Parameters<typeof migrateBackups>[0];
  const run = async()=>{ await jobs.shift()!({didTimeout:true,timeRemaining:()=>0}); };
  migrateBackups(vault,()=>stopped);
  await run();
  stopped = true;
  await run();
  assert.deepEqual(calls,[old('a.md')]);
  stopped = false;
  migrateBackups(vault,()=>stopped);
  while (jobs.length) await run();
  assert.deepEqual(calls,[old('a.md'),old('b.md')]);
  assert.equal(files.size,5);
});

test('G3 · extra blank lines and mixed endings around a table stay byte exact',()=>{
  for (const prefix of ['> quote\n\n\n','text\r\n\n\r\n','text\n\n']) {
    const source = prefix+'| a | b |\n| --- | --- |\n| x | y |\r\n\nend';
    assert.equal(writeDocument(readDocument(source)),source);
  }
});

test('G3 · inserted and edited blocks separate both neighbours without visible spacer rows', () => {
  for (const eol of ['\n','\r\n']) for (const src of ['| a | b |\n| --- | --- |\n| x | y |','~~~mi-excel-table\n{}\n~~~']) {
    const block = src.replaceAll('\n',eol);
    const doc = readDocument('first'+eol+'last');
    doc.rows.splice(1,0,readDocument(block).rows[0]);
    const expected = ['first','',block,'','last'].join(eol);
    assert.equal(writeDocument(doc),expected);
    assert.equal(physicalIndex(doc.rows,2),6);
    const again = readDocument(expected);
    assert.equal(again.rows.length,3);
    assert.equal(writeDocument(again),expected);
    assert.equal(physicalIndex(again.rows,2),6);
    const old = ['first',block,'last'].join(eol);
    const edit = readDocument(old);
    assert.equal(writeDocument(edit),old);
    edit.rows[1].src = block.replace(/\bx\b|\{\}/,'new');
    assert.equal(writeDocument(edit),expected.replace(/\bx\b|\{\}/,'new'));
  }
});

test('G4 · synchronous recovery survives reload, independent panes and clears on save', async () => {
  const values = new Map<string,unknown>();
  const local = {saveLocalStorage:(key:string,value:unknown)=>values.set(key,structuredClone(value)),
    loadLocalStorage:(key:string)=>values.get(key)};
  const store = {read:async()=>null,enqueueState:async()=>{}} as unknown as Store;
  const create = () => new Drafts(store,assert.fail,local);
  const first = create(), a = first.open(path), b = first.open(path);
  a.update({before:'a',text:'one'},'pending');
  b.update({before:'a',text:'two'},'pending');
  a.update(undefined,'saved');
  const second = create();
  await second.load();
  const pane = second.open(path);
  assert.equal(pane.draft?.text,'two');
  pane.update(undefined,'saved');
  const third = create();
  await third.load();
  assert.deepEqual(third.paths,[]);
});

test('G5 · range excludes delimiters and body, duplicate points to mi_id', () => {
  const input = '---\r\nmi_type: issue\r\nmi_id: T-2000\r\ntitle: [oops\r\nstatus: todo\r\nlevel: issue\r\n---\r\nbody';
  assert.equal(propertyLocation(input),'2~6행');
  assert.equal(propertyLocation(input,'mi_id'),'3행');
});

test('safe drafts · simultaneous windows cannot erase another window checkpoint',async()=>{
  let saved:unknown=null;
  const local={saveLocalStorage:(_key:string,value:unknown)=>{saved=structuredClone(value);},loadLocalStorage:()=>saved};
  const store={read:async()=>null} as unknown as Store;
  const create=()=>new Drafts(store,assert.fail,local);
  const a=create(), b=create();
  await Promise.all([a.load(),b.load()]);
  a.open(path).update({before:'base',text:'first'},'pending');
  b.open(path).update({before:'base',text:'second'},'pending');
  const next=create();
  await next.load();
  assert.deepEqual(new Set([next.open(path).draft?.text,next.open(path).draft?.text]),new Set(['first','second']));
});

test('safe drafts · a draft the previous instance already removed settles without a storage warning',async()=>{
  let saved:unknown=null;
  const local={saveLocalStorage:(_key:string,value:unknown)=>{saved=structuredClone(value);},loadLocalStorage:()=>saved};
  const store={read:async()=>null} as unknown as Store;
  const old=new Drafts(store,assert.fail,local);
  await old.load();
  const slot=old.open(path);
  slot.update({before:'base',text:'typed'},'pending');
  const next=new Drafts(store,assert.fail,local);
  await next.load();
  slot.update(undefined,'saved');
  next.settle(path,'typed');
  assert.equal(next.open(path).draft,undefined);
  assert.equal(saved,null);
});
