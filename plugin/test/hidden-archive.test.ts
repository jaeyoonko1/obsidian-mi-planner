import { lstat, mkdir, mkdtemp, readdir, readFile, rename, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Vault } from 'obsidian';
import { ArchiveIndex, archiveVersions, backupPath, migrateBackups, hiddenArchives } from '../src/data/backup';

const root = 'MI/.mi/archive/';
const old = 'MI/보관/2026-12-31/120102 글.md/MI/노트/글.md.bak';
const dest = old.replace('MI/보관/',root);
const original = Buffer.from([0,255,128,13,10]);

test('files 8 · 246-character names fit, remain distinct and follow folder renames',async()=>{
  const source = 'MI/노트/그룹/'+'A'.repeat(246)+'.md';
  const file = {path:backupPath(source,()=>false),stat:{mtime:1,size:2}};
  assert.ok(file.path.startsWith(root));
  assert.ok(file.path.split('/').every(x=>Buffer.byteLength(x)<=255 && x.length<=255));
  assert.equal(archiveVersions(source,[file]).length,1);
  assert.equal(archiveVersions(source.replace('A','B'),[file]).length,0);
  const index=new ArchiveIndex({});
  assert.ok(index.move([file],'MI/노트/그룹','MI/노트/다른'));
  assert.equal((await index.versions([file],source.replace('그룹','다른'),'',async()=>'')).length,1);
});

function fixture(t:test.TestContext) {
  const disk = new Map([[old,original],['MI/보관/2026-12-31/개인/MI/노트/글.md.bak',original]]);
  let reads=0, stopped=false;
  const jobs:IdleRequestCallback[]=[];
  const prior=globalThis.requestIdleCallback;
  globalThis.requestIdleCallback=fn=>jobs.push(fn);
  t.after(()=>{globalThis.requestIdleCallback=prior});
  const notices:string[]=[];
  const adapter = {
    list:async(dir:string)=>{
      reads++;
      const paths=[...disk.keys()].filter(p=>p.startsWith(dir+'/'));
      return {files:paths.filter(p=>!p.slice(dir.length+1).includes('/')),
        folders:[...new Set(paths.map(p=>p.indexOf('/',dir.length+1)>0?p.slice(0,p.indexOf('/',dir.length+1)):'').filter(Boolean))]};
    },
    exists:async(p:string)=>disk.has(p)||[...disk.keys()].some(x=>x.startsWith(p+'/')),
    stat:async(p:string)=>disk.has(p)?{type:'file',size:disk.get(p)!.length,mtime:1}:null,
    mkdir:async()=>{},
    readBinary:async(p:string)=>Uint8Array.from(disk.get(p)!).buffer,
    rename:async(from:string,to:string)=>{assert.ok(!disk.has(to));disk.set(to,disk.get(from)!);disk.delete(from)},
    trashLocal:async(p:string)=>{assert.ok(p.startsWith('MI/보관/'));disk.delete(p)},
  };
  const vault={adapter,getFiles:()=>{reads++;return []}} as unknown as Vault;
  function start(){stopped=false;migrateBackups(vault,()=>stopped,(message:string)=>notices.push(message))}
  async function drain(){for(let i=0;jobs.length;i++){assert.ok(i<100);await jobs.shift()!({didTimeout:true,timeRemaining:()=>0})}}
  return {disk,start,drain,adapter,vault,notices,stop:()=>{stopped=true},reads:()=>reads};
}

test('archive · no startup scan, binary verification, numbered collision, user file untouched',async t=>{
  const f=fixture(t);
  f.disk.set(dest,Buffer.from('other'));
  f.start();
  assert.equal(f.reads(),0);
  await f.drain();
  assert.equal(f.disk.has(old),false);
  assert.equal(f.disk.get(dest)?.toString(),'other');
  assert.equal([...f.disk.keys()].filter(p=>p.startsWith('MI/보관/')).length,1);
  const files=await hiddenArchives(f.vault);
  assert.equal(archiveVersions('MI/노트/글.md',files).length,2);
  const moved=files.find(x=>x.path!==dest)!;
  assert.match(moved.path,/ ~2\//);
  assert.deepEqual(f.disk.get(moved.path),original);
  assert.equal(f.notices.length,1);
  assert.ok(f.notices[0].includes(root.slice(0,-1)) && f.notices[0].includes('1개'));
  f.start();await f.drain();
  assert.equal(f.notices.length,1);
});

test('archive · a stop, a held file or a copy that already arrived loses nothing',async t=>{
  for (const failure of ['stop','held','same']) {
    const f=fixture(t), {mkdir,rename}=f.adapter;
    const copies=()=>[...f.disk].filter(([path,bytes])=>!path.includes('/개인/')&&bytes.equals(original)).length;
    if (failure==='stop') f.adapter.mkdir=async()=>f.stop();
    if (failure==='held') f.adapter.rename=async()=>{throw Object.assign(Error('held'),{code:'EBUSY'})};
    if (failure==='same') f.disk.set(dest,original);
    f.start();await f.drain();
    assert.equal(copies(),1);
    assert.equal(f.disk.has(old),failure!=='same');
    if (failure==='held') assert.match(f.notices[0],/다음에 다시/);
    Object.assign(f.adapter,{mkdir,rename});
    f.start();await f.drain();
    assert.equal(f.disk.has(old),false);
    assert.deepEqual(f.disk.get(dest),original);
    assert.equal(copies(),1);
  }
});

test('archive · each archive folder is read once, new ones are still found',async t=>{
  const f=fixture(t);
  for(let i=0;i<300;i++) f.disk.set(root+'2026-12-30/'+i+'/MI/노트/a.md.bak',original);
  assert.equal((await hiddenArchives(f.vault)).length,300);
  const first=f.reads();
  f.disk.set(root+'2026-12-31/new/MI/노트/a.md.bak',original);
  assert.equal((await hiddenArchives(f.vault)).length,301);
  assert.ok(f.reads()-first<10);
});

test('archive · starting with 20000 hidden copies does no archive listing',async t=>{
  const f=fixture(t);
  f.disk.clear();
  for(let i=0;i<20000;i++) f.disk.set(root+'2026-12-31/'+i+'/MI/노트/a.md.bak',original);
  f.start();
  assert.equal(f.reads(),0);
  await f.drain();
  assert.equal(f.reads(),0);
  assert.deepEqual(f.notices,[]);
});

test('archive · migration removes only empty operation directories on disk',async t=>{
  const f=fixture(t);
  const disk=await mkdtemp(join(tmpdir(),'mi-archive-'));
  t.after(()=>rm(disk,{recursive:true,force:true}));
  const full=(p:string)=>join(disk,p);
  await mkdir(dirname(full(old)),{recursive:true});
  await writeFile(full(old),original);
  const a=f.adapter;
  f.disk.clear(); f.disk.set(old,original);
  Object.assign(a,{
    getFullPath:full,
    exists:async(p:string)=>existsSync(full(p)),
    mkdir:async(p:string)=>mkdir(full(p),{recursive:true}),
    stat:async(p:string)=>({type:'file',...await stat(full(p))}),
    readBinary:async(p:string)=>Uint8Array.from(await readFile(full(p))).buffer,
    rename:async(from:string,to:string)=>rename(full(from),full(to)),
  });
  f.start();await f.drain();
  assert.deepEqual(await readFile(full(dest)),original);
  assert.equal(existsSync(full('MI/보관/2026-12-31/120102 글.md')),false);
  assert.ok(existsSync(full('MI/보관')));
});

const day='MI/보관/2026-12-31';
const operation=day+'/fc63b828-29c6-4134-b6d6-19f71d09f593';
const hidden=(path:string)=>path.replace('MI/보관/',root);
const hash=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');

async function onDisk(t:test.TestContext) {
  const dir=await mkdtemp(join(process.cwd(),'.archive-'));
  t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:3}));
  const full=(p:string)=>join(dir,p);
  const put=async(p:string,bytes=original)=>{
    await mkdir(dirname(full(p)),{recursive:true});
    await writeFile(full(p),bytes);
  };
  const renames:string[]=[], notices:string[]=[];
  const moves=new Map<string,string>();
  async function exists(path:string) {
    try { await lstat(full(path)); return true; }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code!=='ENOENT') throw error;
      return false;
    }
  }
  const adapter={
    getFullPath:full,
    exists,
    list:async(p:string)=>{
      const entries=await readdir(full(p),{withFileTypes:true});
      return {files:entries.filter(e=>e.isFile()).map(e=>p+'/'+e.name),
        folders:entries.filter(e=>e.isDirectory()||e.isSymbolicLink()).map(e=>p+'/'+e.name)};
    },
    stat:async(p:string)=>{const s=await stat(full(p));return {type:'file',mtime:s.mtimeMs,size:s.size}},
    mkdir:async(p:string)=>mkdir(full(p),{recursive:true}),
    readBinary:async(p:string)=>Uint8Array.from(await readFile(full(p))).buffer,
    rename:async(from:string,to:string)=>{
      assert.ok(!await exists(to));
      await rename(full(from),full(to));
      renames.push(from);
    },
    trashLocal:async(p:string)=>rename(full(p),full('trash')),
  };
  const vault={adapter} as unknown as Vault;
  const idle=globalThis.requestIdleCallback;
  t.after(()=>{globalThis.requestIdleCallback=idle});
  async function run(stopped=()=>false) {
    const jobs:IdleRequestCallback[]=[];
    globalThis.requestIdleCallback=fn=>jobs.push(fn);
    migrateBackups(vault,stopped,m=>notices.push(m),(from,to)=>moves.set(from,to));
    let calls=0;
    while (jobs.length) {
      await jobs.shift()!({didTimeout:true,timeRemaining:()=>0});
      calls++;
    }
    return calls;
  }
  return {put,full,run,adapter,vault,renames,moves,notices};
}

test('archive · a locked date stays for the next start without blocking the next date',async t=>{
  const f=await onDisk(t);
  const first=old.replace('12-31','12-30');
  await f.put(first);
  await f.put(old);
  const rename=f.adapter.rename;
  f.adapter.rename=async(from,to)=>{
    if (from==='MI/보관/2026-12-30') throw Object.assign(Error('held'),{code:'EPERM'});
    await rename(from,to);
  };
  await f.run();
  assert.deepEqual(await readFile(f.full(first)),original);
  assert.deepEqual(await readFile(f.full(dest)),original);
  assert.match(f.notices[0],/다음에 다시/);
  f.adapter.rename=rename;
  await f.run();
  assert.deepEqual(await readFile(f.full(hidden(first))),original);
  assert.equal(existsSync(f.full(first)),false);
});

test('archive · one day rename reports every copy, preserves renamed history and removes the day',async t=>{
  const f=await onDisk(t);
  const a=operation+'/MI/노트/a.md.bak', b=operation+'/MI/노트/하위/b.md.bak';
  await f.put(a); await f.put(b,Buffer.from('second'));
  const index=new ArchiveIndex({});
  index.move([{path:a,stat:{size:5,mtime:1}}],'MI/노트/a.md','MI/노트/new.md');
  assert.equal(await f.run(),1);
  assert.deepEqual(f.renames,[day]);
  assert.deepEqual(f.moves,new Map([[a,hidden(a)],[b,hidden(b)]]));
  assert.equal(existsSync(f.full(day)),false);
  const files=await hiddenArchives(f.vault);
  assert.equal((await index.versions(files,'MI/노트/new.md','',async()=>'')).length,1);
  assert.equal(archiveVersions('MI/노트/하위/b.md',files).length,1);
  await f.run();
  assert.equal(f.notices.length,1);
  assert.match(f.notices[0],/2개/);
});

test('archive · mixed suffixes, hidden personal files, existing cached folder and long names use file moves',async t=>{
  const f=await onDisk(t);
  const a=operation+'/MI/a.md.bak', b=operation+'/MI/b.md', personal=operation+'/.keep';
  const existing=dest.replace('노트','다른');
  const longName='x'.repeat(196)+'.md', long=day+'/010203 '+longName+'/MI/'+longName+'.bak';
  const unknown=day+'/010204 c.md', c=unknown+'/MI/c.md.bak';
  for (const path of [a,b,personal,existing,old,long,c,unknown+'/.hidden']) await f.put(path);
  assert.equal((await hiddenArchives(f.vault)).length,1);
  await f.run();
  assert.deepEqual(f.renames.sort(),[a,b,old,long,c].sort());
  assert.deepEqual(await readFile(f.full(personal)),original);
  assert.deepEqual(await readFile(f.full(unknown+'/.hidden')),original);
  assert.equal(f.moves.get(b),hidden(b)+'.bak');
  assert.equal(f.moves.get(old),dest);
  const files=await hiddenArchives(f.vault);
  assert.equal(files.length,6);
  assert.equal(archiveVersions('MI/'+longName,files)[0].path,f.moves.get(long));
  assert.ok(f.moves.get(long)!.split('/').every(part=>part.length<128));
  for (const path of f.moves.values()) assert.deepEqual(await readFile(f.full(path)),original);
});

test('archive · junctions inside an operation and on the target path are never traversed',async t=>{
  const f=await onDisk(t);
  const a=operation+'/MI/a.md.bak', outside='outside/x.md.bak';
  await f.put(a); await f.put(outside); await f.put(old);
  await symlink(f.full('outside'),f.full(operation+'/MI/link'),'junction');
  await mkdir(dirname(f.full(dest.split('/MI/')[0])),{recursive:true});
  await symlink(f.full('outside'),f.full(dest.split('/MI/')[0]),'junction');
  await f.run();
  assert.deepEqual(f.renames,[a]);
  assert.deepEqual(await readFile(f.full(old)),original);
  assert.deepEqual(await readdir(f.full('outside')),['x.md.bak']);
  assert.ok(existsSync(f.full(operation+'/MI/link')));
  assert.deepEqual((await hiddenArchives(f.vault)).map(x=>x.path),[hidden(a)]);
});

test('archive · a different file arriving while creating a legacy destination is not overwritten',async t=>{
  const f=await onDisk(t);
  const legacy=old.slice(0,-4);
  await f.put(legacy);
  const make=f.adapter.mkdir;
  f.adapter.mkdir=async p=>{
    const result=await make(p);
    if (dest===p+'/글.md.bak') await f.put(dest,Buffer.from('arrived'));
    return result;
  };
  await f.run();
  assert.equal(await readFile(f.full(dest),'utf8'),'arrived');
  assert.deepEqual(await readFile(f.full(dest.replace('글.md/MI','글.md ~2/MI'))),original);
});

test('archive · recent input slows work without waiting for a second idle slot',async t=>{
  const f=fixture(t);
  const doc=new EventTarget();
  const prior=globalThis.document;
  Object.defineProperty(globalThis,'document',{value:doc,configurable:true});
  t.after(()=>{if (prior) Object.defineProperty(globalThis,'document',{value:prior,configurable:true});
    else Reflect.deleteProperty(globalThis,'document')});
  let now=0;
  const waits:number[]=[];
  t.mock.method(performance,'now',()=>now);
  t.mock.method(globalThis,'setTimeout',(fn:()=>void,ms:number)=>{waits.push(ms);fn()});
  const list=f.adapter.list;
  f.adapter.list=async dir=>{
    if (dir==='MI/보관') doc.dispatchEvent(new Event('input'));
    now+=5;
    return list(dir);
  };
  f.start(); await f.drain();
  assert.ok(waits.some(ms=>ms>0));
  assert.deepEqual(f.disk.get(dest),original);
});

test('archive · stopping at every checkpoint leaves exactly one intact copy and resumes cleanup',async t=>{
  const f=await onDisk(t);
  const legacy=operation+'/MI/b.md';
  for (let stop=1;stop<=200;stop++) {
    await f.put(old); await f.put(legacy);
    let steps=0;
    await f.run(()=>++steps>=stop);
    for (const [from,to] of [[old,dest],[legacy,hidden(legacy)+'.bak']]) {
      const paths=[from,to].filter(path=>existsSync(f.full(path)));
      assert.equal(paths.length,1);
      assert.equal(hash(await readFile(f.full(paths[0]))),hash(original));
    }
    await f.run();
    assert.ok(!existsSync(f.full(day)));
    for (const path of [dest,hidden(legacy)+'.bak']) assert.deepEqual(await readFile(f.full(path)),original);
    if (steps<stop) return;
    await rm(f.full(root),{recursive:true});
  }
  assert.fail('migration did not finish');
});

test('archive · 20000 real files over 100 days keep their SHA-256 hashes with no idle budget',async t=>{
  const f=await onDisk(t);
  const hashes=new Map<string,string>();
  async function each(work:(path:string,i:number)=>Promise<void>) {
    let next=0;
    await Promise.all(Array.from({length:12},async()=>{
      while (next<20000) {
        const i=next++;
        const date=new Date(Date.UTC(2026,0,1+Math.floor(i/200))).toISOString().slice(0,10);
        const name=i+'.md';
        await work('MI/보관/'+date+'/120000 '+name+'/MI/노트/'+name+'.bak',i);
      }
    }));
  }
  await each(async(path,i)=>{
    const bytes=Buffer.from('synthetic '+i+'\r\n');
    await f.put(path,bytes);
    hashes.set(path,hash(bytes));
  });
  const delay=monitorEventLoopDelay({resolution:10});
  delay.enable();
  const start=performance.now();
  const idleCalls=await f.run();
  const elapsed=performance.now()-start;
  delay.disable();
  t.diagnostic('20000 files, 100 days: '+(elapsed/1000).toFixed(2)+' s, idle callbacks: '+idleCalls+
    ', max event loop interval: '+(delay.max/1e6).toFixed(1)+' ms');
  assert.equal(idleCalls,1);
  assert.equal(f.renames.length,100);
  assert.ok(f.renames.every(path=>path.split('/').length===3));
  assert.equal(f.moves.size,20000);
  assert.equal(f.notices.length,1);
  assert.match(f.notices[0],/20000개/);
  assert.deepEqual(await readdir(f.full('MI/보관')),[]);
  await each(async path=>{
    assert.equal(f.moves.get(path),hidden(path));
    assert.equal(hash(await readFile(f.full(hidden(path)))),hashes.get(path));
  });
});
