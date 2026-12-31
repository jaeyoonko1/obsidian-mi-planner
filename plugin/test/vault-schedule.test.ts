import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,mkdir,readdir,symlink,rm,rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Scheduler, due, shiftMonths, defaults, IDLE } from '../src/backup/schedule';
import { location, connect, overlap } from '../src/backup/location';

test('manual and calendar timing, idle, flush first, shared lock, pause and one catchup',async()=>{
  const jan=new Date(2024,0,31).getTime(),day=86400000;
  assert.equal(new Date(shiftMonths(jan,1)).getDate(),29);
  assert.equal(due('manual',0,jan),false);
  assert.equal(due('daily',jan,jan+day),true);
  assert.equal(due('weekly',jan,jan+day),false);
  assert.equal(due('monthly',jan,jan+29*day),true);
  let now=jan,locked=false;
  const options=defaults('v','b');
  const log:string[]=[];
  const create=()=>new Scheduler(()=>options,()=>now,async work=>{
    if(locked)return;
    locked=true;try{await work()}finally{locked=false}
  },async()=>{log.push('flush')},async step=>{
    log.push('file');runner.input();await step();log.push('next');
    options.checked=now;
  });
  const runner=create(),second=create();
  now+=IDLE;await runner.tick();assert.deepEqual(log,[]);
  options.enabled=true;runner.input();await runner.tick();assert.deepEqual(log,[]);
  now+=IDLE;
  const work=runner.tick();await new Promise(r=>setTimeout(r,5));
  await second.tick();assert.deepEqual(log,['flush','file']);
  now+=IDLE;runner.wake();await work;await runner.tick();
  assert.deepEqual(log,['flush','file','next']);
  now+=day*30;const interrupted=runner.tick();await new Promise(r=>setTimeout(r,5));
  runner.stop();await interrupted;
  assert.equal(log.at(-1),'file');
});
test('location rejects ancestors, aliases, descendants and missing drives, preserves another vault',async t=>{
  const base=await mkdtemp(join(tmpdir(),'vault-folder-'));
  t.after(()=>rm(base,{recursive:true,force:true}));
  const v=join(base,'vault'),b=join(base,'backup');
  await mkdir(v);await symlink(v,join(base,'shortcut'),'junction');
  for(const path of [base,v,join(v,'sub'),join(base,'shortcut','sub')]) await assert.rejects(location(v,path));
  const settings=defaults('one',b);
  await location(v,b);assert.deepEqual((await readdir(base)).sort(),['shortcut','vault']);
  const root=await connect(v,settings);
  settings.root=root;
  const other=await connect(v,defaults('two',b));
  assert.notEqual(other,root);assert.equal(await connect(v,settings),root);
  await rename(b,b+'-away');
  await assert.rejects(connect(v,settings));
  assert.equal(overlap('\\\\server\\share\\Vault','\\\\server\\share\\vault\\nested',true),true);
});
