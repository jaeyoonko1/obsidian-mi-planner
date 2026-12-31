import test from 'node:test';
import assert from 'node:assert/strict';
import type { Issue } from '../src/contract';
import { columnSizes, savedWidth } from '../src/views/tableWidths';
import { boardView, splitRoots } from '../src/views/structureBoards';
import { buildTree, visibleRows } from '../src/core/structure/tree';
import { issueDate, dateParts } from '../src/core/issueDate';
import { moveRanks } from '../src/core/kanban';
import { quickNoteTarget } from '../src/views/pageModel';

test('share spare space, keep explicit widths and overflow below minima', () => {
  assert.deepEqual(columnSizes([100,80,90],[2,1,0],330),[140,100,90]);
  assert.deepEqual(columnSizes([100,80,90],[2,1,0],150),[100,80,90]);
  assert.equal(savedWidth(175,1.25),140);
  assert.equal(savedWidth(20,1),48);
  assert.equal(savedWidth(1001,1),800);
  const legacy = boardView({widths:[321,65,104,150,116,54,72]});
  assert.deepEqual(legacy.widths.slice(0,7),[321,65,104,150,116,54,72]);
  assert.deepEqual(legacy.fixed,[0,1,2,3]);
});

test('unclassified roots keep their subtrees, board parents and source order', () => {
  const issues = ['one','child','top','two'].map((id,i)=>({id,order:i,level:i===2?'project':'issue',parent:i===1?'one':''} as Issue));
  const tree = buildTree(issues);
  const rows = visibleRows(tree,new Set());
  const group = splitRoots(rows,tree,'issue');
  assert.deepEqual(group.regular.map(r=>r.issue.id),['top']);
  assert.deepEqual(group.other.map(r=>r.issue.id),['one','child','two']);
  assert.equal(group.count,2);
  assert.deepEqual(rows.map(r=>r.issue.id),['one','child','top','two']);
  const board = buildTree(issues,{name:'test',placements:{one:{parent:'top',order:1}}});
  assert.equal(splitRoots(visibleRows(board,new Set()),board,'issue').count,1);
  assert.equal(issues[0].parent,'');
});

test('dates retain a whole label when the countdown is hidden and done is neutral', () => {
  const today='2026-12-31';
  assert.equal(issueDate('2027-01-02',today),'1/2 · D-2');
  assert.deepEqual(dateParts('2027-01-02',today),{label:'1/2',extra:' · D-2',tone:'soon'});
  assert.equal(dateParts('2026-12-30',today).tone,'over');
  assert.deepEqual(dateParts('2026-12-30',today,'done'),{label:'12/30',extra:'',tone:''});
  assert.equal(issueDate('2027-01-01',today),'내일');
  assert.equal(issueDate('2026-12-31',today),'오늘');
  assert.equal(issueDate('2026-12-30',today,'planned'),'12/30');
  assert.equal(issueDate('bad',today),'bad');
});

test('new note uses a free sibling name including folder notes', () => {
  const occupied=new Set(['MI/노트/A/새 노트.md','MI/노트/A/새 노트 2']);
  assert.deepEqual(quickNoteTarget('MI/노트/A/B.md',p=>occupied.has(p)),{folder:'MI/노트/A',title:'새 노트 3'});
  assert.equal(quickNoteTarget('',()=>false).folder,'MI/노트');
  assert.equal(quickNoteTarget('MI/노트/새 노트/A.md',()=>false).title,'새 노트 2');
});

test('a dragged set keeps its displayed order and never drops onto itself', () => {
  const rank=['a','b','c','d','e'];
  assert.deepEqual(moveRanks(rank,['b','d'],'e','after'),['a','c','e','b','d']);
  assert.deepEqual(moveRanks(rank,['b','d'],'b','before'),rank);
  assert.deepEqual(moveRanks(rank,['b','d'],null,'after'),['a','c','e','b','d']);
  assert.deepEqual(rank,['a','b','c','d','e']);
});
