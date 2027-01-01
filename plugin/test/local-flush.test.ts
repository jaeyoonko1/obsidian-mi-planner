import assert from 'node:assert/strict';
import test from 'node:test';
import { flushLocalSoon } from '../src/data/localFlush';

test('a draft is flushed at once and every later write gets a flush after it',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let flushed = 0;
  const g = globalThis as {require?:unknown};
  const before = g.require;
  g.require = ()=>({remote:{getCurrentWebContents:()=>({session:{flushStorageData(){ flushed++; }}})}});
  try {
    flushLocalSoon();
    t.mock.timers.tick(0);
    assert.equal(flushed,1);
    t.mock.timers.tick(400);
    flushLocalSoon(); flushLocalSoon();
    t.mock.timers.tick(100);
    assert.equal(flushed,2);
    t.mock.timers.tick(500);
    assert.equal(flushed,3,'the write during the wait');
    t.mock.timers.tick(5000);
    assert.equal(flushed,3,'then it rests');
  } finally { g.require = before; }
});
