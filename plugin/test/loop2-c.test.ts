import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reportTitle, weekReport } from '../src/core/weekReport';
import { archiveVersions, BackupWindow, compareLines } from '../src/data/backup';
import type { Issue } from '../src/contract';

const date = '2027-01-01';
test('weekly report uses ISO year and leaves the first report alone', () => {
  assert.equal(reportTitle(date), '주간 보고 2026-W53 (12.28~1.3)');
  assert.equal(reportTitle(date,2), reportTitle(date)+' (2)');
  assert.equal(weekReport(date, [], new Map()), '## 한 일\n없음\n\n## 진행 중\n없음\n\n## 할 일\n없음\n\n## 막힌 일\n없음\n\n## 다음 주\n없음\n\n## 이번 주 기록\n없음\n');
});

test('weekly report includes Sunday, linked tasks once, completed, blocked and next-week work', () => {
  const issue = (id:string, status:string, extra:Partial<Issue>) =>
    ({id:'T-'+id, title:'제목'+id, status, ...extra} as Issue);
  const report = weekReport(date, [
    issue('1001','done',{updated:'2026-12-27T15:30:00Z'}),
    issue('1002','doing',{planned:date, due:'2027-01-04',step:'a'}),
    issue('1003','hold',{planned:date}),
    issue('1004','todo',{updated:date,step:'b'}),
    issue('1005','todo',{planned:'2027-01-10'}),
    issue('1006','done',{updated:'2027-01-03T15:00:00Z'}),
  ], new Map([['2027-01-03','- [x] 중복 [[T-1001]]\n- [x] 개별 작업\n일요일 기록\n']]), new Map([['a','제품 A'],['b','제품 B']]));
  const [,done,open,todo,blocked,next,log] = report.split(/^## /m);
  assert.match(done,/\[\[T-1001\]\]/);
  assert.doesNotMatch(done,/개별 작업/);
  assert.match(open,/T-1002.*진행.*2027-01-04/);
  assert.doesNotMatch(open,/T-1004/);
  assert.match(todo,/T-1004.*할 일/);
  assert.match(blocked,/T-1003/);
  assert.doesNotMatch(blocked,/###/);
  assert.match(next,/T-1002[\s\S]*T-1005/);
  assert.match(log,/### \[\[2027-01-03\]\]\n- \[x\] 중복 \[\[T-1001\]\]\n- \[x\] 개별 작업\n일요일 기록/);
  assert.equal(log.split('[[2027-01-03]]').length,2);
  assert.doesNotMatch(report,/1006/);
});

test('archive window tracks each continuous write chain and breaks on outside edits', () => {
  let now = 0;
  const policy = new BackupWindow(()=>now);
  assert.ok(policy.shouldSave('a','first'));
  policy.saved('a','second',true);
  now = 299999;
  assert.equal(policy.shouldSave('a','second'),false);
  assert.ok(policy.shouldSave('b','second'));
  assert.ok(policy.shouldSave('a','outside'));
  policy.saved('a','third',false);
  now++;
  assert.ok(policy.shouldSave('a','third'));
  policy.saved('a','fourth',true);
  policy.clear('a');
  assert.ok(policy.shouldSave('a','fourth'));
});

test('archives match exact paths in both folder formats and compare insertions without shifting the rest', () => {
  const path = 'MI/노트/자료.md';
  const files = ['old-id/'+path,'091055 자료.md/'+path,'old-id/MI/노트/다른/자료.md'].map((suffix,i)=>
    ({path:'MI/보관/2026-12-31/'+suffix,stat:{mtime:100+i,size:20+i}}));
  assert.deepEqual(archiveVersions(path,files).map(v=>v.path),[files[1].path,files[0].path]);
  assert.deepEqual(compareLines('a\nb\nc','a\nx\nb\nc'),[['a','a'],[null,'x'],['b','b'],['c','c']]);
  assert.deepEqual(compareLines('a\nb','a\nc'),[['a','a'],['b','c']]);
});
