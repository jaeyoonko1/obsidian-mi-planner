import assert from 'node:assert/strict';
import test from 'node:test';
import { linkQueueWatch } from '../src/data/linkQueue';

const queue = (files:string[], offset=0) => ({items:{offset,get:()=>files,get length(){ return files.length-this.offset; }},
  running:true,runnable:{isRunning(){ return current.running; }},added:[] as string[],addList(list:string[]){ this.added.push(...list); }});
let current:ReturnType<typeof queue>;

test('a link queue that stands still is started again with the files that are left',()=>{
  const old = current = queue(['a','b','c','d'],2);
  const cache = {linkResolverQueue:current,linkResolver(){ current = cache.linkResolverQueue = queue([]); }};
  const look = linkQueueWatch({metadataCache:cache} as never);
  look(); look();
  assert.equal(cache.linkResolverQueue,old);
  old.items.offset = 3;
  look(); look();
  assert.equal(cache.linkResolverQueue,old,'progress is no standstill');
  look();
  assert.notEqual(cache.linkResolverQueue,old);
  assert.deepEqual(cache.linkResolverQueue.added,['d']);
});

test('an idle queue stays, and a standstill after the last file lets waiting renames go on',()=>{
  current = queue([]);
  let clean = 0, started = 0;
  const cache = {linkResolverQueue:current,linkResolver(){ started++; },checkCleanCache(){ clean++; }};
  const look = linkQueueWatch({metadataCache:cache} as never);
  current.running = false;
  for (let i=0;i<5;i++) look();
  assert.equal(started,0);
  current.running = true;
  for (let i=0;i<3;i++) look();
  assert.deepEqual([started,clean],[1,1]);
  assert.doesNotThrow(linkQueueWatch({metadataCache:{}} as never));
});

test('a deleted note leaves an empty place, and the queue still starts again',()=>{
  for (const [files,added,cleaned] of [[['a',null,'b'],['b'],0],[['a',null],[],1]] as const) {
    current = queue(files as never,1);
    let clean = 0;
    const cache = {linkResolverQueue:current,linkResolver(){ current = cache.linkResolverQueue = queue([]); },checkCleanCache(){ clean++; }};
    const look = linkQueueWatch({metadataCache:cache} as never);
    look(); look(); look();
    assert.deepEqual(cache.linkResolverQueue.added,added);
    assert.equal(clean,cleaned);
  }
});
