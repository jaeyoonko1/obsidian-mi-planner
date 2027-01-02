import test from 'node:test';
import assert from 'node:assert/strict';
import { readDocument } from '../src/core/markdown/serialize';
import { foldPlan } from '../src/editor/fold';
import { notePlace } from '../src/editor/lineEditor/inputPlace';

test('resume and preview share the visible caret, including a folded child and a stale row', () => {
  const {rows} = readDocument('## 제목\n가나다\n- [ ] 확인\n');
  const shown = foldPlan(rows,new Set());
  assert.deepEqual(notePlace(rows,shown,{index:1,offset:1}), {index:1,offset:1});
  assert.deepEqual(notePlace(rows,shown,{index:9,offset:1}), {index:2,offset:2});
  const folded = foldPlan(rows,new Set([rows[0].id]));
  assert.deepEqual(notePlace(rows,folded,{index:1,offset:1}), {index:0,offset:2});
});

test('empty and atomic endings need a temporary line, editable code does not', () => {
  for (const text of ['', '| 가 | 나 |\n| --- | --- |\n| 1 | 2 |', '![[picture.png]]', '$$\nx\n$$']) {
    const {rows} = readDocument(text);
    assert.deepEqual(notePlace(rows,foldPlan(rows,new Set()),undefined,text.endsWith('$$')), {edge:rows.length});
  }
  const {rows} = readDocument('```ts\nabc\n```');
  assert.deepEqual(notePlace(rows,foldPlan(rows,new Set())), {index:0,offset:3});
});
