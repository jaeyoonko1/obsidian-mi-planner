import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile, symlink, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Engine, safePath, SafetyStop } from '../src/backup/engine';
import { disk, type IO } from '../src/backup/io';

const hash = (s:string) => createHash('sha256').update(s).digest('hex');
const failure = (code:string) => Object.assign(Error(code),{code});

function fixture() {
  const files = new Map<string,{text:string,time:number}>();
  const dirs = new Set<string>(['v','b']);
  let clock=0;
  function put(p:string,text:string,time=++clock) {
    files.set(p,{text,time});
    for (let i=p.indexOf('/');i>0;i=p.indexOf('/',i+1)) dirs.add(p.slice(0,i));
  }
  const io:IO = {
    async stat(p) {
      const f=files.get(p);
      if (f) return {kind:'file',size:Buffer.byteLength(f.text),time:f.time,change:f.time};
      if (dirs.has(p)) return {kind:'dir',size:0,time:0,change:0};
    },
    async list(p) {
      if (!dirs.has(p)) throw failure('ENOENT');
      return [...dirs,...files.keys()].filter(q=>q.startsWith(p+'/')&&!q.slice(p.length+1).includes('/')).map(q=>q.slice(p.length+1));
    },
    async mkdir(p,exclusive) { if(exclusive && dirs.has(p)) throw failure('EEXIST'); dirs.add(p); },
    async header(p) { return files.get(p)!.text.split('\n')[0]; },
    async read(p) { return files.get(p)!.text; },
    async hash(p) { return hash(files.get(p)!.text); },
    async write(p,s) { if(files.has(p)) throw failure('EEXIST'); put(p,s); },
    async copy(a,b) { if(files.has(b)) throw failure('EEXIST'); put(b,files.get(a)!.text); },
    async link(a,b) { files.set(b,files.get(a)!); },
    async rename(a,b) { files.set(b,files.get(a)!); files.delete(a); },
    async remove(p) { files.delete(p); },
    async rmdir(p) { if((await io.list(p)).length) throw failure('ENOTEMPTY'); dirs.delete(p); },
    async time(p,t) { files.get(p)!.time=t; },
  };
  const engine=new Engine(io,'v','b');
  return {files,dirs,put,io,engine};
}
test('moves, twins, no reread, changed during copy, blocked files and safety stop',async()=>{
  const {put,io,files,engine}=fixture();
  put('v/a','first'); put('v/b','first');
  assert.equal((await engine.run()).linked,1);
  const digest=io.hash;
  io.hash=async()=>{throw Error('unnecessary read')};
  assert.equal((await engine.run()).created,false);
  io.hash=digest;
  files.delete('v/a'); put('v/A','first');
  assert.equal((await engine.run()).moved,1);
  put('v/b','second');
  const copy=io.copy;
  io.copy=async(a,b)=>{await copy(a,b); if(a==='v/b') put(a,'third')};
  const changed=await engine.run();
  assert.ok(changed.skipped.includes('b'));
  assert.equal(files.get('b/최신/b')?.text,'first');
  io.copy=copy;
  let tries=0;
  io.hash=async p=>{if(p==='v/b'){tries++;throw failure('EBUSY')} return digest(p)};
  put('v/c','ok');
  assert.deepEqual((await engine.run()).skipped,['b']);
  assert.ok(tries>1);
  io.hash=digest;
  for(let i=0;i<24;i++) put('v/n'+i,'n'+i);
  await engine.run();
  for(let i=0;i<24;i++) files.delete('v/n'+i);
  await assert.rejects(engine.run(),SafetyStop);
  assert.ok(files.has('b/최신/n0'));
});
test('latest-only never substitutes newer bytes, deletion stays available, corrupt dates prevent pruning',async()=>{
  const {engine,put,files}=fixture();
  put('v/big','abcd');
  const opts={bigAt:4};
  const first=await engine.run(opts);
  put('v/big','efgh');
  const second=await engine.run(opts);
  files.delete('v/big');
  await engine.run(opts);
  assert.deepEqual(await engine.extract(first.id,'out'),['big']);
  assert.deepEqual(await engine.extract(second.id,'out2'),[]);
  assert.equal(files.get('out2/big')?.text,'efgh');
  put('v/a','ok');await engine.run();
  put('b/최신/a','bad');
  await assert.rejects(engine.prune(Infinity));
  assert.equal((await engine.lists()).length,4);
});
test('disk full or unplugged before publication preserves every published byte',async()=>{
  for (const code of ['ENOSPC','ENODEV']) {
    const {engine,io,put,files}=fixture();
    put('v/a','old');const one=await engine.run();put('v/a','new');
    const write=io.write;
    io.write=async()=>{throw failure(code)};
    await assert.rejects(engine.run(),new RegExp(code));
    assert.deepEqual(await engine.extract(one.id,'out'),[]);
    assert.equal(files.get('out/a')?.text,'old');
    io.write=write;await engine.run();
    assert.deepEqual(await engine.verify(),[]);
  }
});
test('real disk, long paths, hidden files, readonly, junctions and unsafe names',async t=>{
  for (const p of ['../x','C:/x','a\\b','NUL.txt','x.','com1','a:b','/x']) assert.equal(safePath(p),false);
  const root=await mkdtemp(join(tmpdir(),'mi-vault-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const v=join(root,'vault'),b=join(root,'backup'),out=join(root,'out');
  await mkdir(b);
  for(const path of ['.git','.trash','MI/.mi/cache','.obsidian','MI/.mi', 'long/'.repeat(55)+'dir']) {
    await mkdir(join(v,path),{recursive:true});await writeFile(join(v,path,'a'),Buffer.from([0,255,1]));
  }
  await chmod(join(v,'.obsidian/a'),0o444);
  await symlink(b,join(v,'shortcut'),'junction');
  const e=new Engine(disk,v,b);
  const result=await e.run();
  assert.equal(result.count,3);
  assert.deepEqual(await e.extract(result.id,out),[]);
  assert.deepEqual(await readFile(join(out,'.obsidian/a')),Buffer.from([0,255,1]));
  await assert.rejects(e.extract(result.id,out));
});
test('reserved source names remain reportable when reloading lists',async()=>{
  const {engine,io,put}=fixture();
  put('v/CON.txt','bad');put('v/good','ok');
  const result=await engine.run();
  assert.deepEqual(result.skipped,['CON.txt']);
  const [row]=await new Engine(io,'v','b').lists();
  assert.deepEqual(row.skipped,['CON.txt']);
});
test('a mirror changed from outside is repaired, and a version that is gone is published as gone',async()=>{
  const {engine,put,files}=fixture();
  put('v/a','old');put('v/b','same');put('v/c','busy');
  const first=await engine.run();
  // Opening the mirror in Obsidian rewrites its workspace file.
  put('b/최신/b','external');put('b/최신/extra','new there');
  const repaired=await engine.run();
  assert.equal(repaired.lost,0);
  assert.equal(files.get('b/최신/b')?.text,'same');
  assert.equal(files.has('b/최신/extra'),false);
  assert.ok([...files].some(([p,f])=>p.startsWith('b/이전/')&&f.text==='external'));
  put('b/최신/a','external 2');put('v/a','new');files.delete('b/최신/c');
  const {io}=engine,read=io.hash;
  put('v/c','busy now');
  io.hash=async p=>{if(p==='v/c')throw failure('EBUSY');return read(p)};
  const result=await engine.run();
  assert.equal(result.lost,2);
  assert.deepEqual(result.skipped,['c']);
  assert.equal(files.get('b/최신/a')?.text,'new');
  assert.deepEqual((await engine.verify()).sort(),['a','c']);
  assert.deepEqual((await engine.extract(first.id,'out')).sort(),['a','c']);
  assert.equal(files.get('out/b')?.text,'same');
  io.hash=read;
  assert.equal((await engine.run()).lost,0);
  assert.equal(files.get('b/최신/c')?.text,'busy now');
});
test('blocked directories do not count as deletions',async()=>{
  const {engine,io,put,files}=fixture();
  put('v/f/a','old');await engine.run();
  const stat=io.stat;
  io.stat=async p=>{if(p==='v/f')throw failure('EPERM');return stat(p)};
  const result=await engine.run();
  assert.ok(result.skipped.includes('f'));
  assert.equal(files.get('b/최신/f/a')?.text,'old');
});
test('date summaries do not retain file maps, missing entries in a valid JSON list fail closed',async()=>{
  const {engine,io,put,files}=fixture();
  put('v/a','a');put('v/b','b');
  const {id}=await engine.run();
  const summary=(await engine.summaries())[0];
  assert.ok(!('files' in summary));
  const list='b/목록/'+id+'.json';
  const lines=files.get(list)!.text.split('\n');
  lines.splice(1,1);
  put(list,lines.join('\n'));
  await assert.rejects(new Engine(io,'v','b').extract(id,'out'));
});
test('seeded 60-day edits, duplicates, moves, stops, resume and retained snapshots',async t=>{
  let stops=0,checks=0;
  for(let seed=1;seed<=Number(process.env.MI_BACKUP_SEEDS||8);seed++){
    let state=seed;
    const rnd=(n:number)=>(state=state*48271%2147483647)%n;
    const {put,io,engine,files,dirs}=fixture();
    const live=new Map<string,string>(), snapshots=new Map<string,Map<string,string>>();
    if(seed%2)io.link=async()=>{throw failure('ENOTSUP')};
    const save=(p:string,s:string)=>{put('v/'+p,s);live.set(p,s)};
    const del=(p:string)=>{files.delete('v/'+p);live.delete(p)};
    for(let day=1;day<=60;day++){
      for(let i=0;i<12;i++){
        const names=[...live.keys()],p=names[rnd(names.length||1)],k=rnd(20),q='노트/'+rnd(18)+'.md';
        if(!p||k<8)save(q,'a'+state);
        else if(k<16)save(p,'b'+state);
        else if(k===16)del(p);
        else if(q!==p){save(q,live.get(p)!);if(rnd(3))del(p)}
      }
      if(!rnd(3)){
        let left=1+rnd(18);
        const broken=new Proxy(io,{get(obj,k:keyof IO){
          return (...args:unknown[])=>{if(['rename','remove','link','copy','write','time'].includes(k)&&!--left)throw Error('stop');
            return Reflect.apply(obj[k],obj,args)};
        }});
        try{const r=await new Engine(broken,'v','b').run();snapshots.set(r.id,new Map(live))}
        catch(err){assert.match(String(err),/stop/);stops++;
          assert.deepEqual(await engine.verify(),[]);
          if(rnd(2))save('노트/0.md','after'+state);
        }
      }
      const r=await engine.run();snapshots.set(r.id,new Map(live));
      if(day%10===0)await engine.prune((await engine.lists()).slice(-25)[0]?.finished??0);
      if(day%6===0)for(const date of await engine.lists()){
        assert.deepEqual(await engine.extract(date.id,'out'),[]);
        const got=new Map<string,string>();
        for(const [path,f] of files)if(path.startsWith('out/')){got.set(path.slice(4),f.text);files.delete(path)}
        for(const path of dirs)if(path==='out'||path.startsWith('out/'))dirs.delete(path);
        assert.deepEqual(got,snapshots.get(date.id),'seed '+seed+' day '+day);checks++;
      }
    }
  }
  t.diagnostic(stops+' stops, '+checks+' whole-date comparisons');
});
