import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reportTitle, weekReport } from '../src/core/weekReport';
import { archiveVersions, BackupWindow, compareLines } from '../src/data/backup';
import type { Issue } from '../src/contract';

const date = '2027-01-01';
test('weekly report uses ISO year and leaves the first report alone', () => {
  assert.equal(reportTitle(date), '주간 보고 2026-W53 (12.28~1.3)');
  assert.equal(reportTitle(date,2), reportTitle(date)+' (2)');
  assert.equal(weekReport(date, [], new Map()), '');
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
  ], new Map([['2027-01-03','- [x] 중복 [[T-1001]]\n- [x] 개별 작업\n일요일 기록\n']]));
  const [group,done,open,next,blocked] = report.split(/^### /m);
  assert.equal(group,'## 그 밖의 일\n');
  assert.match(done,/한 일\n.*\[\[T-1001\]\]/);
  assert.match(open,/진행 중\n.*T-1002.*1월 4일까지/);
  assert.match(next,/다음 주\n.*T-1005/);
  assert.match(blocked,/막힌 일\n.*T-1003/);
  assert.equal(report.match(/T-100[12]/g)?.length,2);
  assert.doesNotMatch(report,/1004|1006|개별 작업|일요일 기록|제품 A|제품 B/);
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
