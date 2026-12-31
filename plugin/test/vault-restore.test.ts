import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir,mkdtemp,readFile,rm,writeFile,symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { disk } from '../src/backup/io';
import { applyBytes, differences } from '../src/backup/restore';
import { Engine } from '../src/backup/engine';

async function setup(t:any){
  const root=await mkdtemp(join(tmpdir(),'restore-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const vault=join(root,'v'),backup=join(root,'b');
  await mkdir(vault);await mkdir(backup);
  const old=Buffer.from([0,255,172,254]),now=Buffer.from([1,2,3,4]);
  const path='글.md',target=join(vault,path),source=join(backup,'source');
  await writeFile(target,now);await writeFile(source,old);
  const request={path,source,hash:await disk.hash(source),expected:await disk.hash(target)};
  return {vault,backup,target,old,now,request};
}
test('non UTF-8 restores archive exact bytes, undo and redo, refuse external edits',async t=>{
  const {vault,target,old,now,request}=await setup(t);
  const apply=(r:any)=>applyBytes(vault,r,()=>{},async p=>{throw Error(p)});
  const undo=await apply(request);
  assert.deepEqual(await readFile(target),old);
  assert.deepEqual(await readFile(join(vault,undo.source!)),now);
  const redo=await apply({...undo,source:join(vault,undo.source!)});
  assert.deepEqual(await readFile(target),now);
  await apply({...redo,source:join(vault,redo.source!)});
  await writeFile(target,'outside');
  await assert.rejects(apply(request));
  assert.equal(await readFile(target,'utf8'),'outside');
});
test('reject dirty, changed during staging, corrupt source, unsafe paths and junctions',async t=>{
  const {vault,backup,target,request,now}=await setup(t);
  const trash=async()=>assert.fail();
  await assert.rejects(applyBytes(vault,request,()=>{throw Error('dirty')},trash),/dirty/);
  for(const path of ['../x','MI/.mi/recovery.json','MI/.mi/archive/x','link/source']){
    if(path.startsWith('link'))await symlink(backup,join(vault,'link'),'junction');
    await assert.rejects(applyBytes(vault,{...request,path,expected:null},()=>{},trash));
  }
  await assert.rejects(applyBytes(vault,{...request,hash:'0'.repeat(64)},()=>{},trash));
  assert.deepEqual(await readFile(target),now);
  let n=0;
  await assert.rejects(applyBytes(vault,request,async()=>{if(++n===2)await writeFile(target,'newer')},trash));
  assert.equal(await readFile(target,'utf8'),'newer');
});
test('comparison marks moves, changes, missing and ignores new files. Undo creation goes to trash',async t=>{
  const {vault,backup,target,request}=await setup(t);
  const engine=new Engine(disk,vault,backup);
  await writeFile(join(vault,'move'),'same');
  await writeFile(join(vault,'gone'),'was');
  await engine.run();
  await writeFile(target,'changed');await rm(join(vault,'gone'));await rm(join(vault,'move'));
  await writeFile(join(vault,'new'),'same');
  const [date]=await engine.lists();
  const diff=await differences(engine,date);
  assert.deepEqual(diff.map(x=>x.kind).sort(),['바뀜','옮김','지워짐'].sort());
  const undo=await applyBytes(vault,{...request,path:'missing',expected:null},()=>{},async()=>assert.fail());
  let trashed='';
  await applyBytes(vault,undo,()=>{},async p=>{trashed=p;await rm(join(vault,p))});
  assert.equal(trashed,'missing');
});
test('without hard links the restored file is renamed into place, never copied onto it',async t=>{
  const {vault,target,old,request}=await setup(t);
  const {link,copy}=disk;
  t.after(()=>{disk.link=link;disk.copy=copy});
  disk.link=async()=>{throw Object.assign(Error('EISDIR'),{code:'EISDIR'})};
  disk.copy=async(a,b)=>{assert.notEqual(b,target);return copy(a,b)};
  await applyBytes(vault,request,()=>{},async()=>assert.fail());
  assert.deepEqual(await readFile(target),old);
});
