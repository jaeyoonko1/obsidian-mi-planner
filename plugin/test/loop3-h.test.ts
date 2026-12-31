import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Issue } from '../src/contract';
import { weekReport } from '../src/core/weekReport';
import { parseTaskTokens } from '../src/core/journal/promote';
import { todayCounts } from '../src/core/today';

const date = '2026-12-31';
const issue = (id:string, assignee:string, status = 'todo') => ({
  id, title:'제목'+id, status, assignee, level:'issue', planned:'2026-12-29', due:'2026-12-30',
} as Issue);
const people = [issue('T-1001','나'), issue('T-1002','수연','doing'), issue('T-1003','')];

test('H1 keeps journal Markdown together with a single day link', () => {
  const lines = ['- 첫째','  - [x] 하위','    1. 번호','> 인용','','| 값 |','| --- |','| 730 µm |','','![[합성.png]]'];
  const report = weekReport(date, [], new Map([[date,lines.join('\n')]]));
  assert.ok(report.includes('### [[' + date + ']]\n' + lines.join('\n')));
  assert.equal(report.split(date).length,2);
  assert.equal(report.split('하위').length,2);
});

test('P4 keeps personal journal lines, counts only relevant omissions and lists next-week tasks once', () => {
  const linked = '- [ ] 내 기록 [[T-1002]]\n  - ![[사진.png]]';
  const issues = [{...people[0],planned:'2027-01-04',updated:date},people[1],
    {...issue('T-1004','다른 사람'),planned:'2026-12-01',due:''}];
  const journals = new Map([[date,linked]]);
  const mine = weekReport(date,issues,journals,new Map(),'나');
  assert.ok(mine.includes(linked));
  assert.match(mine,/다른 담당자 이슈 1개 제외/);
  assert.equal(mine.match(/\[\[T-1001\]\]/g)?.length,1);
  assert.match(mine,/## 다음 주\n[^#]*T-1001/);
  const all = weekReport(date,issues,journals);
  assert.doesNotMatch(all,/제외/);
  assert.equal(all.match(/\[\[T-1001\]\]/g)?.length,1);
});

test('H1 scopes work and separates untouched tasks from progress', () => {
  const mine = weekReport(date,people,new Map(),new Map(),'나');
  assert.doesNotMatch(mine,/수연|1002/);
  assert.match(mine,/1003.*미지정/);
  const all = weekReport(date,people,new Map());
  assert.match(all,/## 할 일\n[^#]*1001.*나/);
  assert.match(all,/1003.*미지정/);
  assert.match(all,/## 진행 중\n[^#]*1002.*수연/);
  assert.doesNotMatch(all,/## 진행 중\n[^#]*1001/);
});

test('H2 counts use the list scope, including unassigned and marked work', () => {
  const scope = {all:false,marked:false};
  assert.deepEqual(todayCounts(people,date,'나',scope),{tasks:2,carry:2,overdue:2,today:0});
  assert.equal(todayCounts(people,date,'나',{...scope,marked:true}).tasks,0);
  assert.equal(todayCounts(people,date,'나',{...scope,all:true}).carry,3);
});

test('H5 weekday marks cross a year, keep title numbers and collect labels once', () => {
  assert.deepEqual(parseTaskTokens('계측 #31 ~금 @수연 ! #합성 #시험 #합성',date),
    {title:'계측 #31',due:'2027-01-01',requester:'수연',urgent:true,labels:['합성','시험']});
  assert.equal(parseTaskTokens('오늘 ~목',date).due,date);
});
