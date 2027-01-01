import test from 'node:test';
import assert from 'node:assert/strict';
import type { Issue } from '../src/contract';
import { reportTitle, reportDate, reportInfo, planReport, weekReport, reportCopy, memoLine } from '../src/core/weekReport';
import { journalItems, remainingItems, insertItem } from '../src/core/reportJournal';
import { readDocument, writeDocument } from '../src/core/markdown/serialize';

const date = '2026-12-31';
const issue = (id:number, parent = 0, level = 'issue', fields:Partial<Issue> = {}) => ({
  id:'T-'+id, path:'MI/이슈/T-'+id+'.md', title:'합성'+id, status:'doing', planned:date,
  due:'', parent:parent ? 'T-'+parent : '', level, order:id, ...fields,
} as Issue);

test('Structure order, nested projects, nearest fallback, duplicate titles, missing parents and leaf projects', () => {
  const result = weekReport(date, [
    issue(1008,9999), issue(1007,0,'project'), issue(1006,1004), issue(1005,1003),
    issue(1004,1003,'project',{title:'같은 이름'}), issue(1003,1002,'project',{title:'같은 이름'}),
    issue(1002,1001,'type'), issue(1001,0,'epic'), issue(1009,1002), issue(1010,1001),
  ],new Map());
  assert.deepEqual(result.match(/^## .+$/gm),['## 합성1001','## 합성1002','## 같은 이름','## 같은 이름','## 그 밖의 일']);
  assert.deepEqual(result.match(/T-\d+/g),['T-1010','T-1009','T-1005','T-1006','T-1007','T-1008']);
  const cycle = weekReport(date,[issue(1011,1012,'project'),issue(1012,1011,'type'),issue(1013,1012)],new Map());
  assert.match(cycle,/## 합성1011\n### 진행 중\n- 합성1013/);
  assert.equal(cycle.match(/T-/g)?.length,1);
});

test('W53 uses Seoul cutoffs, one column, carry, overdue and scope', () => {
  const rows = [
    issue(1001,0,'issue',{status:'done',updated:'2026-12-27T15:00:00Z',due:'2027-01-02'}),
    issue(1002,0,'issue',{status:'doing',due:'2027-01-04',assignee:'나',requester:'가'}),
    issue(1003,0,'issue',{status:'todo',due:'2027-01-03',planned:''}),
    issue(1004,0,'issue',{status:'hold',due:'2026-12-28',requester:'가',assignee:'동료'}),
    issue(1005,0,'issue',{status:'done',updated:'2027-01-03T15:00:00Z'}),
    issue(1006,0,'issue',{status:'todo',planned:'',updated:date}),
    issue(1007,0,'issue',{status:'todo',planned:'2027-01-11'}),
  ];
  const memos = new Map(rows.map(i=>[i.id,'메모'+i.id.slice(2)]));
  const result = weekReport(date,rows,new Map(),memos);
  assert.deepEqual(result.split('\n').filter(Boolean),[
    '## 그 밖의 일','### 한 일','- 합성1001 [[T-1001]] · 1월 2일까지','  - 메모1001',
    '### 진행 중','- 합성1002 [[T-1002]] · 나 · 1월 4일까지','  - 메모1002',
    '### 다음 주','- 합성1003 [[T-1003]] · 1월 3일까지 · 이월',
    '### 막힌 일','- 합성1004 [[T-1004]] · 동료 · 가 요청 · 납기 12월 28일 지남','  - 메모1004',
  ]);
  assert.equal(planReport(date,rows,new Map(),'나').excluded,1);
  assert.doesNotMatch(weekReport(date,rows,new Map(),memos,'나'),/동료| · 나|1004/);
  assert.equal(memoLine('---\nmi_type: issue\n---\n\n첫 줄\r\n둘째'), '첫 줄');
  assert.equal(reportDate(reportTitle('2027-01-01',2)), '2026-12-28');
});

test('copy the edited body only, keeping literal Markdown titles and escaping unsafe HTML', () => {
  const title = '[x] **글** <b> & [[문자]]';
  const body = weekReport(date,[issue(1001,0,'issue',{title,due:'2026-12-28'})],new Map());
  assert.equal(writeDocument(readDocument(body)),body);
  const {plain,html} = reportCopy('---\nprivate: 99\n---\n'+body+'  - [참고](https://example.invalid) [[노트|별칭]]\n직접 쓴 글 <script>\n');
  assert.ok(plain.includes('- '+title+' · 납기 12월 28일 지남'),plain);
  assert.match(plain,/    - 참고 별칭\n직접 쓴 글/);
  assert.match(html,/<h2\b.*그 밖의 일/);
  assert.match(html,/<ul>.*<li>.*&lt;b&gt; &amp;.*<ul>.*<li>참고 별칭/s);
  assert.doesNotMatch(html+plain,/private|T-1001|https:|노트\|/);
  assert.doesNotMatch(html,/<script>|<a\b/);
  assert.deepEqual(reportCopy(''),{plain:'',html:''});
});

const header = '---\r\nmi_id: "N-1001"\r\ncustom: [a, b] # 설명\r\n';
const time = '2026-12-31 19:59:00';
for (const legacy of [false,true]) test('recognize hand-edited '+(legacy?'legacy':'current')+' report and preserve all bytes on insertion', () => {
  const before = header + (legacy ? '---\r\n보고 범위 · 내 일 · 작성 '+time+'\r\n' :
    'mi_report_scope: "내 일"\r\nmi_report_at: "'+time+'"\r\nmi_report_excluded: 2\r\n---\r\n') +
    '내 글  \r\n~~~\r\n## 그 밖의 일\r\n~~~\r\n## 그 밖의 일\r\n### 다음 주\r\n- 수정한 값  ';
  assert.deepEqual(reportInfo(before),{scope:'내 일',time,excluded:legacy?0:2});
  const after = insertItem(before,'- 기록');
  assert.equal(after,before.replace('### 다음 주','### 한 일\r\n- 기록\r\n### 다음 주'));
  assert.equal(writeDocument(readDocument(after)),after);
});

test('journal subtrees retain indentation, tables, images, duplicate occurrences and original endings', () => {
  const first = '- 반복  \r\n  - 자식\r\n\r\n  | 값 |\r\n  | --- |\r\n  | 0003 |\r\n  ![[합성.png]]';
  const second = '- 반복\n  - 다른 값';
  const journal = [first,second,'- [ ] 연결 [[T-1001]]','  - 딸림','- 설명 [[T-1002]] · 끝','본문'].join('\n');
  const items = journalItems(date,new Map([[date,journal],['2027-01-04','범위 밖']]));
  assert.deepEqual(items.map(i=>i.source),[first,second,'본문']);
  const once = insertItem('',second);
  assert.deepEqual(remainingItems(items,once).map(i=>i.source),[first,'본문']);
  assert.equal(insertItem(once,first),'## 그 밖의 일\n### 한 일\n'+second+'\n'+first+'\n');
  assert.equal(remainingItems(items,'- 반복\n본문').length,1);
  assert.equal(remainingItems(items,insertItem(once,first)).length,1);
  assert.equal(remainingItems(items,'').length,3);
});

test('5,000 issues in under 100 ms', t => {
  const rows = Array.from({length:5000},(_,i)=>issue(1000+i,i%10 ? 1000+i-i%10 : 0,i%10?'issue':'project'));
  const start = performance.now();
  const body = weekReport(date,rows,new Map());
  const elapsed = performance.now()-start;
  t.diagnostic(elapsed.toFixed(1)+' ms');
  assert.equal(body.match(/\[\[T-/g)?.length,4500);
  assert.ok(elapsed<100,elapsed+' ms');
});

test('unlinked rows reserve their entire source, including flush-left attachments and later children',()=>{
  const source = '- 값\n  - 메모\n\n| id |\n| --- |\n| 0003 |\n\n![[합성.png]]\n  - 사진 설명';
  const journal = source+'\n- 다음\n- [ ] 연결 [[T-1001]]\n  - 하위';
  const entries = journalItems(date,new Map([[date,journal]]));
  assert.deepEqual(entries.map(item=>item.source),[source,'- 다음']);
  const report = insertItem('## 그 밖의 일\n### 한 일\n- 수기\n### 막힌 일\n- 별도',source);
  assert.ok(report.includes('- 수기\n'+source+'\n### 막힌 일'));
  assert.equal(writeDocument(readDocument(report)),report);
  assert.deepEqual(remainingItems(entries,'- 값 [[T-1003]] · 1월 3일까지').map(i=>i.text),['다음']);
});

test('an unclosed fence cannot hide an added entry or swallow the following report section',()=>{
  assert.throws(()=>insertItem('글\n~~~\n내용','- 추가'),/닫/);
  assert.throws(()=>insertItem('## 그 밖의 일\n### 다음 주\n- 값','- 항목\n  ~~~\n  코드'),/닫/);
});

test('linked todos include inline journal references, excluding code and other weeks',()=>{
  const journal = '내용 [[T-1001|관련]]\n~~~\n- [ ] 코드 [[T-1002]]\n~~~';
  const rows = [1001,1002,1003].map(id=>issue(id,0,'issue',{status:'todo',planned:''}));
  const body = weekReport(date,rows,new Map([[date,journal],['2027-01-04','- [ ] 제외 [[T-1003]]']]));
  assert.match(body,/### 다음 주\n.*T-1001/);
  assert.doesNotMatch(body,/T-1002|T-1003/);
});

test('copy preserves user values and checkbox marks, omitting all issue link targets',()=>{
  const result = reportCopy('- [x] **0003** [[MI/이슈/T-1001|상세]]\n  - [ ] 하위 [[T-1002]]\n');
  assert.equal(result.plain,'- [x] 0003 상세\n    - [ ] 하위');
  assert.doesNotMatch(result.html,/T-100|href|MI\//);
});

test('same title with a longer subtree matches the selected source first',()=>{
  const entries = journalItems(date,new Map([[date,'- 반복\n- 반복\n  - 하위']]));
  const after = insertItem('',entries[1].source);
  assert.deepEqual(remainingItems(entries,after).map(i=>i.source),['- 반복']);
});

test('an open checkbox goes to next week, and a memo that is a list keeps one mark',()=>{
  assert.equal(insertItem('','- [ ] 남은 일'),'## 그 밖의 일\n### 다음 주\n- [ ] 남은 일\n');
  assert.equal(insertItem('','- [x] 끝난 일'),'## 그 밖의 일\n### 한 일\n- [x] 끝난 일\n');
  const both = '## 그 밖의 일\n### 한 일\n- 값\n### 막힌 일\n- 별도\n';
  assert.equal(insertItem(both,'- [!] 급한 일'),both.replace('### 막힌','### 다음 주\n- [!] 급한 일\n### 막힌'));
  assert.equal(insertItem('## 그 밖의 일\n### 한 일\n- 값\n## 다른 일\n- 글\n','- [ ] 남은 일'),
    '## 그 밖의 일\n### 한 일\n- 값\n### 다음 주\n- [ ] 남은 일\n## 다른 일\n- 글\n');
  const rows = [issue(1001,0,'issue',{status:'done',updated:date+'T10:00:00+09:00'})];
  const body = weekReport(date,rows,new Map(),new Map([['T-1001','- 배경']]));
  assert.match(body,/\n  - 배경\n/);
});
