import test from 'node:test';
import assert from 'node:assert/strict';
import type { Context, Data, Issue, Write } from '../src/contract';
import { createReport, readWeek, reportsForWeek } from '../src/views/reportFiles';
import { reportFolder, reportTitle, reportInfo } from '../src/core/weekReport';
import { journalPath } from '../src/core/journal/link';
import { registerFindEditor, type FindEditor } from '../src/editor/findDocuments';
import { ColumnSession } from '../src/editor/columnSession';
import { insertItem } from '../src/core/reportJournal';

const date = '2026-12-31', at = '2026-12-31 19:59:00';
const file = reportFolder+'/'+reportTitle(date)+'.md';

function fixture() {
  const files = new Map<string,string>();
  const data = {
    issues:new Map(), notes:new Map(), journals:new Map(), state:(_:string,fallback:unknown)=>fallback,
    linkInfo:()=>undefined, read:async (path:string)=>files.get(path) ?? null,
    commit:async (_label:string,writes:Write[])=>{
      for (const change of writes) {
        assert.ok('text' in change);
        assert.ok(!change.path.startsWith('MI/일지/'));
        files.set(change.path,change.text);
      }
    },
  } as unknown as Data;
  const notices:string[] = [];
  const ctx = {data,today:date,notify:(text:string)=>notices.push(text)} as Context;
  return {ctx,data,files,notices};
}

for (const legacy of [true,false]) test('collect again keeps hand edits, finds '+(legacy?'legacy':'current')+' scope and rejects collisions',async ()=>{
  const {ctx,data,files} = fixture();
  const {id} = await createReport(ctx,date,'나',1,false,at);
  data.notes.set(id,{id,path:file,title:reportTitle(date),order:0,step:'',issue:''});
  const original = (legacy ? '---\nmi_id: "'+id+'"\n---\n보고 범위 · 내 일 · 작성 '+at+'\n\n## 진행 중\n' :
    files.get(file)!.replace('mi_type:', 'custom: [1, 2] # 메모\nmi_type:')+'## 묶음\n### 진행 중\n')+'- 손으로 고친 값 03.00  \r\n';
  files.set(file,original);
  const reports = await reportsForWeek(data,date);
  assert.equal(reports.length,1);
  assert.equal(reports[0].scope,'내 일');
  assert.equal(reports[0].time,at);
  await assert.rejects(createReport(ctx,date,'나',1,false,at),/같은 이름/);
  await createReport(ctx,date,'',2,false,at);
  assert.equal(files.get(file),original);
  assert.equal(reportInfo(files.get(file.replace('.md',' (2).md'))!)?.scope,'모두');
});

test('bounded reads leave failed memo out, keep filtered counts, and never flush an open journal draft',async ()=>{
  const {ctx,data,files,notices} = fixture();
  const path = journalPath(date);
  files.set(path,'- 저장된 글');
  registerFindEditor(data,{path,root:{isConnected:true},text:()=>'- [ ] 초안 [[T-2000]]'} as FindEditor,new AbortController().signal);
  assert.equal((await readWeek(data,date)).get(date),'- [ ] 초안 [[T-2000]]');
  for(let i=0;i<40;i++){
    const id = 'T-'+(2000+i);
    data.issues.set(id,{id,path:id,title:'항목'+i,status:i?'doing':'todo',planned:i?date:'',assignee:i===2?'동료':''} as Issue);
  }
  const read = data.read;
  let active = 0, max = 0;
  data.read = async path=>{
    if (!path.startsWith('T-')) return read(path);
    assert.notEqual(path,'T-2000');
    max = Math.max(max,++active);
    await Promise.resolve();
    active--;
    if(path==='T-2001') throw Error('읽기 실패');
    return '---\nmi_type: issue\n---\n메모 '+path.slice(2)+'\n둘째 줄';
  };
  await createReport(ctx,date,'나',1,false,at);
  const mine = files.get(file)!;
  assert.deepEqual(reportInfo(mine),{scope:'내 일',time:at,excluded:40});
  assert.doesNotMatch(mine,/T-20\d\d/);
  assert.equal(max,0);
  await createReport(ctx,date,'나',2,true,at);
  const result = files.get(reportFolder+'/'+reportTitle(date,2)+'.md')!;
  assert.deepEqual(reportInfo(result),{scope:'나와 미지정',time:at,excluded:1});
  assert.match(result,/항목1 \[\[T-2001\]\]/);
  assert.match(result,/메모 2003/);
  assert.match(result,/T-2000/);
  assert.doesNotMatch(result,/메모 2001|둘째 줄|보고 범위|T-2002/);
  assert.ok(max>0 && max<=8);
  assert.ok(notices.some(n=>n.includes('메모')));
  assert.equal(files.get(path),'- 저장된 글');
});

test('one column edit and one undo restore the exact report including previous typing',async ()=>{
  const {data,files} = fixture();
  const original = '---\nmi_id: "N-0001"\nother: 3 # 원본\n---\n본문';
  files.set(file,original);
  const session = new ColumnSession(data,file,original,()=>{});
  const draft = original+' 입력 중';
  await session.replace(original,draft);
  const after = insertItem(draft,'- 기록\n  - 값\n  ![[합성.png]]');
  await session.replace(draft,after);
  assert.equal(files.get(file),after);
  assert.ok(await session.replay(true));
  assert.equal(files.get(file),draft);
  assert.ok(await session.replay(false));
  assert.equal(files.get(file),after);
});

test('a mounted journal wins even when it opens during a disk read',async ()=>{
  const {data} = fixture();
  const path = journalPath(date);
  const signal = new AbortController().signal;
  data.read = async file=>{
    if(file!==path) return null;
    registerFindEditor(data,{path,root:{isConnected:true},text:()=>'- 열린 초안'} as FindEditor,signal);
    return '- 디스크';
  };
  assert.equal((await readWeek(data,date)).get(date),'- 열린 초안');
  registerFindEditor(data,{path,root:{isConnected:true},text:()=>'- 다른 초안'} as FindEditor,signal);
  await assert.rejects(readWeek(data,date),/두 창/);
});
