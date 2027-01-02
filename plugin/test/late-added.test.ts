import assert from 'node:assert/strict';
import test from 'node:test';
import { writtenTexts } from '../src/editor/newNoteRecovery';

const size = (text: string) => Buffer.byteLength(text);
const one = (now: string | null, before: number | undefined, text: string) =>
  writtenTexts(now,[{id:'1.9400' + (before === undefined ? '' : '.' + before) + '-7',text}])[0];

test('a late text counts as written only when it was added behind the old size', () => {
  const old = '처음 글\n한\n';
  assert.equal(one(old + '한\n',size(old),'한'),true);
  // The same word at the old end is not ours.
  assert.equal(one(old,size(old),'한'),false);
  assert.equal(one(old + '한글\n',size(old),'한'),false);
  assert.equal(one('처음 글\r\n하나\r\n둘\r\n',size('처음 글'),'하나\n둘'),true);
  // A new day, a missing file and a draft of an older version.
  assert.equal(one('---\na: 1\n---\n한\n',0,'한'),true);
  assert.equal(one(null,0,'한'),false);
  assert.equal(one(old,undefined,'한'),false);
});

test('the same text waiting twice is dropped only as often as the file got it', () => {
  const old = '처음 글\n', first = old + '한\n', both = first + '한\n';
  const two = (now: string, a: string, b: string) => writtenTexts(now,[{id:'1..' + a,text:'한'},{id:'2..' + b,text:'한'}]);
  const S = size(old) + '-7', later = size(first) + '-8';
  assert.deepEqual(two(old,S,S),[false,false]);
  assert.equal(two(first,S,S).filter(Boolean).length,1);
  assert.deepEqual(two(both,S,S),[true,true]);
  // The second began after the first was in.
  assert.deepEqual(two(first,S,later),[true,false]);
  assert.deepEqual(two(both,S,later),[true,true]);
  // Quitting counted the copies before each write.
  assert.deepEqual(two(first,S + '-0',S + '-1'),[true,false]);
  assert.deepEqual(two(both,S + '-0',S + '-1'),[true,true]);
});
