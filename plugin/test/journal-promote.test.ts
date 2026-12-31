import {commitJournal} from '../src/actions';
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import type { App, Plugin } from 'obsidian';
import type { Context } from '../src/contract';
import { journalPath, newJournal } from '../src/core/journal/link';
import { makeRow, readDocument, writeDocument } from '../src/core/markdown/serialize';
import { createWorkspaceData } from '../src/data/workspace';
import { foldPlan } from '../src/editor/fold';
import { changeJournalRows, promotionTargets, promoteRows, renderEditorRows } from '../src/editor/lineEditor/rows';

const today = '2026-12-23';
const path = journalPath(today);

test('only nonempty, unlinked journal bullets and marks have a non-editable, untabbable action', () => {
  const source = '- 가\n- [ ] 나\n- [x] 다\n- [*] 라\n1. [!] 마\n- [ ]  \n- [ ] 바 [[T-1234]]\n본문\n## 제목\n1. 번호';
  const model = readDocument(source);
  const render = (journal: boolean) => renderEditorRows({data:{issues:new Map()}} as unknown as Context, model, foldPlan(model.rows,new Set()),false,journal);
  const buttons = render(true).match(/<button [^>]*data-editor="promote"[^>]*>/g) ?? [];
  assert.equal(buttons.length,5);
  for (const button of buttons) {
    assert.match(button,/contenteditable="false"/);
    assert.match(button,/tabindex="-1"/);
    assert.match(button,/aria-label="할 일로"/);
  }
  assert.doesNotMatch(render(false),/data-editor="promote"/);
  assert.equal(writeDocument(model),source);
});

test('selection skips headings, folded children, linked, empty and read-only rows and excludes an end at column zero', () => {
  const {rows} = readDocument('## 제목\n- 상위\n  - 접힘\n- [ ] 연결 [[T-1234]]\n- [ ] \n\n| 열 |\n| --- |\n| 값 |\n\n본문\n제외');
  const shown = foldPlan(rows,new Set([rows[1].id]));
  const selection = {start:{index:0,offset:0},end:{index:rows.length-1,offset:0},backward:true};
  assert.deepEqual(promotionTargets(rows,shown,selection).map(row => row.text),['상위','본문']);
});

async function fixture(t: TestContext, source: string) {
  const files = new Map([[path,source]]);
  const read = async (p: string) => files.get(p)!;
  const write = async (p: string, text: string) => { files.set(p,text); return text; };
  const process = async (p: string, fn: (text:string) => string) => write(p,fn(files.get(p)!));
  const file = (path: string) => ({path});
  const app = {
    vault: {
      on() {}, getFolderByPath: () => ({}), getFileByPath: (p: string) => files.has(p) ? file(p) : null,
      getMarkdownFiles: () => [file(path)], read: (f: {path:string}) => read(f.path), create: write,
      process: (f: {path:string}, fn: (text:string) => string) => process(f.path,fn),
      adapter: { exists: async (p:string) => files.has(p), read, write, process, async mkdir() {},
        trashSystem: async (p: string) => files.delete(p) },
    },
    fileManager: { trashFile: async (f: {path:string}) => files.delete(f.path) },
    metadataCache: { on() {}, getFileCache: () => null },
  } as unknown as App;
  const plugin = { registerEvent() {}, register: (cleanup: () => void) => t.after(cleanup) } as unknown as Plugin;
  const data = await createWorkspaceData(app,plugin,{ stringify: fields => Object.entries(fields).map(([key,value]) => key+': '+JSON.stringify(value)).join('\n')+'\n', parse: text => text.trimStart().startsWith('{') ? JSON.parse(text) :
    Object.fromEntries(text.trim().split(/\r?\n/).map(line => {
      const i = line.indexOf(': ');
      const value = line.slice(i+2);
      return [line.slice(0,i), /^(journal|jr\/)/.test(value) ? value : JSON.parse(value)];
    })) });
  const ctx = {data,today} as Context;
  const {rows} = readDocument(source);
  const targets = promotionTargets(rows,foldPlan(rows,new Set()),{ start:{index:0,offset:0}, end:{index:rows.length-1,offset:1} });
  return { files, data, ctx, promote: (journal = true) => promoteRows(ctx,journal ? path : undefined,rows,targets,source) };
}

test('a journal move toast and its redo require a visible source day',async t=>{
  const source = newJournal(today)+'보존';
  const {files,ctx,data}=await fixture(t,source);
  let visible = true;
  await changeJournalRows(ctx,path,readDocument(source),0,0,'move',()=>visible);
  const moved = new Map(files);
  const toast = data.captureUndo!()!;
  visible = false;
  await toast.run();
  assert.deepEqual(files,moved);
  visible = true;
  await toast.run();
  assert.equal(files.get(path),source);
  visible = false;
  await data.redo();
  assert.equal(files.get(path),source);
  visible = true;
  await data.redo();
  for (const [file,bytes] of moved) assert.equal(files.get(file),bytes);
});

test('a promoted task is undoable on its journal or the list showing that issue',async t=>{
  const source = '- 만든 일';
  const {files,ctx,data}=await fixture(t,source);
  const {rows}=readDocument(source);
  const row=rows[0];
  assert.ok(row.type==='line');
  let visible = '';
  await promoteRows(ctx,path,rows,[row],source,undefined,ids=>!!ids?.includes(visible));
  const linked=files.get(path)!;
  const entry=data.captureUndo!()!;
  await entry.run();
  assert.equal(files.get(path),linked);
  visible=[...data.issues.keys()][0];
  await entry.run();
  assert.equal(files.get(path),source);
  assert.equal(data.issues.size,0);
});

test('a detached issue trash remains undoable from the source journal after a blocked toast',async t=>{
  const {ctx,data,files,promote}=await fixture(t,'- 휴지통');
  await promote();
  const [issue]=[...data.issues.values()];
  await commitJournal(ctx,path,files.get(path)!,'- 휴지통');
  const bytes=files.get(issue.path)!;
  const {actions}=await import('../src/actions');
  await actions({...ctx,refresh:()=>{}}).trashIssue(issue.id);
  const entry=data.captureUndo!()!;
  let visible=false;
  entry.requireSource!(()=>visible,path);
  await entry.run();
  assert.ok(!files.has(issue.path));
  visible=true;
  await data.undo(path);
  assert.equal(files.get(issue.path),bytes);
  assert.equal(files.get(path),'- 휴지통');
  await data.redo(path);
  assert.ok(!files.has(issue.path));
});

test('a captured journal menu action can guard undo and redo after navigation',async t=>{
  const {data,files}=await fixture(t,'첫 글');
  let open=false;
  await data.commit('수정',[{path,text:'다음 글',expected:'첫 글'}]);
  const entry=data.captureUndo!()!;
  entry.requireSource!(()=>open);
  await entry.run();
  assert.equal(files.get(path),'다음 글');
  open=true;
  await entry.run();
  assert.equal(files.get(path),'첫 글');
  open=false;
  await data.redo();
  assert.equal(files.get(path),'첫 글');
});

test('a repeated single check promotion cannot create a second issue or overwrite the linked row',async t => {
  const source = '- [ ] 확인';
  const {files,data,promote} = await fixture(t,source);
  const results = await Promise.allSettled([promote(),promote()]);
  assert.deepEqual(results.map(r => r.status),['fulfilled','rejected']);
  assert.equal(data.issues.size,1);
  assert.match(data.captureUndo!()!.label,/^T-\d+ 할 일로 만들기$/);
  await data.undo();
  assert.equal(files.get(path),source);
});

test('journal deadlines preserve authored words and group the notice, issue and undo',async t => {
  const source = newJournal(today,'\r\n') + '- 확인  자료 금요일까지 @합성  \r\n  - [*] 하위 내일까지\r\n12/30까지 검토\r\n';
  const {files,data,promote} = await fixture(t,source);
  const commit = data.commit;
  const notices: string[] = [];
  data.commit = (name,writes,detail) => {
    notices.push(detail?.notice ?? '');
    return commit(name,writes,detail);
  };
  await promote();
  assert.deepEqual([...data.issues.values()].map(i=>[i.title,i.due]),[
    ['확인  자료','2026-12-25'],['하위','2026-12-24'],['검토','2026-12-30']]);
  const linked = files.get(path)!;
  assert.ok(linked.includes('확인  자료 금요일까지 @합성 [['));
  assert.ok(linked.includes('하위 내일까지 [['));
  assert.ok(linked.includes('12/30까지 검토 [['));
  assert.equal(notices.length,1);
  assert.match(notices[0],/납기 12\/25\(금\).*12\/24\(목\).*12\/30\(수\)/);
  await data.undo(path);
  assert.equal(files.get(path),source);
  assert.equal(data.issues.size,0);
  await data.redo(path);
  assert.equal(files.get(path),linked);
  assert.equal(data.issues.size,3);
});

test('one undo restores journal, IDs and issues including nested tasks and parsed tokens',async t => {
  const source = newJournal(today,'\r\n') + '- 상위 ~내일\r\n  - [*] 하위\r\n- [x] 완료\r\n';
  const {files,data,promote} = await fixture(t,source);
  await promote();
  assert.equal(data.issues.size,3);
  const [parent,child,done] = [...data.issues.values()];
  assert.equal(parent.due,'2026-12-24');
  assert.equal(child.parent,parent.id);
  assert.equal(child.mark,'star');
  assert.equal(done.status,'done');
  assert.equal(done.order,parent.order+1);
  assert.match(files.get(path)!,/\[\[T-\d+\]\]\r\n  - \[\*\] 하위/);
  await data.undo();
  assert.equal(files.get(path),source);
  assert.equal(data.issues.size,0);
  assert.ok(!files.has('MI/.mi/ids.json'));
});

test('an invalid later task or a concurrent edit leaves no partial issues',async t => {
  for (const last of ['오류 ~2/30','정상']) {
    const source = '- 처음\n- ' + last;
    const {files,data,promote} = await fixture(t,source);
    if (last === '정상') files.set(path,'외부 수정');
    await assert.rejects(promote(),/날짜|바뀌|바꿨/);
    assert.equal(files.get(path),last === '정상' ? '외부 수정' : source);
    assert.equal(data.issues.size,0);
    assert.ok(!files.has('MI/.mi/ids.json'));
  }
});

test('note selection keeps literal titles and appends to today in one undo',async t => {
  const source = '- [!] **첫째** ~내일\n- [x] 둘째';
  const {files,data,promote} = await fixture(t,source);
  await promote(false);
  assert.deepEqual([...data.issues.values()].map(i => [i.title,i.mark,i.status,i.planned]),
    [['첫째 ~내일','urgent','todo',today],['둘째','','done',today]]);
  assert.ok(files.get(path)!.startsWith(source+'\n'));
  await data.undo();
  assert.equal(files.get(path),source);
  assert.equal(data.issues.size,0);
});

test('linked journal rows use live issue status and product tone without changing note markers',async t => {
  const {files,data,ctx,promote} = await fixture(t,'- [*] 합성');
  await promote();
  const issue = [...data.issues.values()][0];
  const model = readDocument(files.get(path)!);
  const render = (journal:boolean) => renderEditorRows(ctx,model,foldPlan(model.rows,new Set()),false,journal,()=>3);
  issue.status = 'doing';
  assert.match(render(true),/mi-ring" data-status="doing" data-tone="3"/);
  issue.status = 'done';
  assert.match(render(true),/aria-label="완료 해제"/);
  assert.doesNotMatch(render(false),/mi-ring/);
});

test('move includes descendants, appends to tomorrow and undoes both files and plans together',async t => {
  const {files,data,ctx,promote} = await fixture(t,newJournal(today,'\r\n')+'- 상위 ~모레\r\n  - [*] 하위\r\n- 보존');
  await promote();
  const before = files.get(path)!;
  const next = journalPath('2026-12-24');
  files.set(next,'- 원래 글');
  await changeJournalRows(ctx,path,readDocument(before),0,0,'move');
  assert.equal(files.get(path),newJournal(today,'\r\n')+before.split('\r\n').at(-1));
  assert.equal(files.get(next),'- 원래 글\n'+before.split('\r\n').slice(4,6).join('\r\n')+'\r\n');
  const state = () => [...data.issues.values()].sort((a,b)=>a.id.localeCompare(b.id)).map(i=>[i.planned,i.due]);
  assert.deepEqual(state(),[['2026-12-24','2026-12-25'],['2026-12-24',''],[today,'']]);
  await data.undo();
  assert.equal(files.get(path),before);
  assert.equal(files.get(next),'- 원래 글');
  assert.deepEqual(state(),[[today,'2026-12-25'],[today,''],[today,'']]);
});

test('moving a nested line starts a new branch below existing entries',async t => {
  const before = '- 상위\n  - 하위\n    - 내용\n  - 보존';
  const {files,ctx} = await fixture(t,before);
  const next = journalPath('2026-12-24');
  files.set(next,'- 다른 상위\n');
  await changeJournalRows(ctx,path,readDocument(before),1,1,'move');
  assert.equal(files.get(path),'- 상위\n  - 보존');
  assert.equal(files.get(next),'- 다른 상위\n- 하위\n  - 내용\n');
});

test('a focus-only writing row is not part of a saved journal operation',async t=>{
  for (const action of ['move','duplicate','delete'] as const) {
    const before = newJournal(today,'\r\n')+'원문\r\n대상';
    const {files,ctx,data}=await fixture(t,before);
    const model=readDocument(before);
    model.rows.push(makeRow());
    await changeJournalRows(ctx,path,model,1,1,action);
    assert.equal(files.get(path),action==='duplicate'?before+'\r\n대상':newJournal(today,'\r\n')+'원문\r\n');
    if(action==='move') assert.equal(files.get(journalPath('2026-12-24')),newJournal('2026-12-24','\r\n')+'대상');
    await data.undo();
    assert.equal(files.get(path),before);
  }
});

test('unrelated journal properties survive a move but a different file identity refuses',async t=>{
  const source = newJournal(today)+'한 줄';
  const {files,ctx}=await fixture(t,source);
  const model=readDocument(source);
  files.set(path,source.replace(today,'2026-12-21'));
  await assert.rejects(changeJournalRows(ctx,path,model,0,0,'move'),/바뀌/);
  const metadata = newJournal(today).replace('mi_type:', 'custom: 42\nmi_type:');
  files.set(path,metadata+'한 줄');
  await changeJournalRows(ctx,path,model,0,0,'move');
  assert.equal(files.get(path),metadata);
});

test('journal file errors name the next step without exposing a file path',async()=>{
  const {journalFileMessage}=await import('../src/editor/lineEditor/rows');
  for (const code of ['EACCES','EPERM','ENOENT','ENOSPC']) {
    const error=Object.assign(Error(code+' /private/file'),{code});
    assert.match(journalFileMessage(error)!,/확인|비운/);
    assert.doesNotMatch(journalFileMessage(error)!,/private/);
  }
  assert.equal(journalFileMessage(Error('다른 오류')),undefined);
});

test('move checks the selected branch on disk and keeps unrelated outside edits',async t=>{
  const source='앞\n- 대상\n  - 하위\n뒤';
  const {files,ctx}=await fixture(t,source);
  const model=readDocument(source);
  for (const edited of ['앞\n- 다른 글\n  - 하위\n뒤','앞\n- 대상\n  - 변경\n뒤','앞\n- 대상\n  - 하위\n  - 추가\n뒤']) {
    files.set(path,edited);
    await assert.rejects(changeJournalRows(ctx,path,model,1,1,'move'),/바뀌/);
    assert.equal(files.get(path),edited);
    assert.ok(!files.has(journalPath('2026-12-24')));
  }
  files.set(path,'추가\n'+source.replace('뒤','외부'));
  await changeJournalRows(ctx,path,model,1,1,'move');
  assert.equal(files.get(path),'추가\n앞\n외부');
});

test('duplicate strips task links, delete includes folded children, stale move writes nothing',async t => {
  const {files,data,ctx,promote} = await fixture(t,'- 상위\n  - 하위');
  await promote();
  const before = files.get(path)!;
  const model = readDocument(before);
  await changeJournalRows(ctx,path,model,0,0,'duplicate');
  assert.equal(files.get(path),before+'\n- 상위\n  - 하위');
  const duplicate=files.get(path)!;
  files.set(path,duplicate.replace('상위','수정'));
  await assert.rejects(changeJournalRows(ctx,path,model,0,0,'move'));
  files.set(path,duplicate);
  assert.equal(files.has(journalPath('2026-12-24')),false);
  await data.undo();
  await changeJournalRows(ctx,path,model,0,0,'delete');
  assert.equal(files.get(path),'');
  assert.deepEqual([...data.issues.values()].map(i=>i.planned),['','']);
  await data.undo();
  assert.equal(files.get(path),before);
});

test('moving a historical mention does not move the active plan or overwrite a destination link', async t => {
  const {files,data,ctx,promote} = await fixture(t,newJournal(today)+'- 확인');
  await promote();
  const issue = [...data.issues.values()][0];
  const previous = journalPath('2026-12-21');
  const mention = '- [ ] 지난 기록 [['+issue.id+']]';
  files.set(previous,mention);
  const dest = journalPath('2026-12-22');
  await changeJournalRows(ctx,previous,readDocument(mention),0,0,'move');
  assert.equal(data.issues.get(issue.id)?.planned,today);
  assert.ok(files.get(dest)?.includes(mention));
  const plan = files.get(path);
  await assert.rejects(changeJournalRows(ctx,dest,readDocument(files.get(dest)!),0,0,'move'),/중복/);
  assert.equal(files.get(path),plan);
});

test('journal redraws do not create an empty file or invalidate redo after undo', async t => {
  const {files,data,ctx} = await fixture(t,newJournal(today));
  const other = '2026-12-22';
  const target = journalPath(other);
  const text = newJournal(other) + '- 내용';
  await data.commit('일지 편집',[{path:target,expected:null,text}]);
  await data.undo(target);
  await commitJournal(ctx,target,null,newJournal(other));
  assert.equal(files.has(target),false);
  await data.redo(target);
  assert.equal(files.get(target),text);
});

test('detaching and re-promoting a journal line reuses its own issue, including across a reload', async t=>{
  const {ctx,data,files,promote}=await fixture(t,'- 한 줄');
  await promote();
  const linked=files.get(path)!;
  const id=[...data.issues.keys()][0];
  const plain='- 한 줄';
  await commitJournal(ctx,path,linked,plain);
  const { rememberDetached, restoreDetached }=await import('../src/editor/lineEditor/detached');
  const model=readDocument(plain);
  const line=model.rows[0];
  assert.ok(line.type==='line');
  await rememberDetached(data,path,model.rows,new Map([[line,id]]));
  const rows=readDocument(files.get(path)!).rows;
  const targets=promotionTargets(rows,foldPlan(rows,new Set()),{start:{index:0,offset:0},end:{index:0,offset:0}});
  const links=restoreDetached(data,path,rows);
  assert.equal(links.get(targets[0]),id);
  assert.equal(restoreDetached(data,path,readDocument('- 다른 글').rows).size,0);
  let open = true;
  await promoteRows(ctx,path,rows,targets,plain,links,()=>open);
  const entry = data.captureUndo!()!;
  assert.equal(entry.label,id+' 다시 연결');
  open = false;
  await entry.run();
  assert.equal(files.get(path),linked);
  open = true;
  assert.equal(data.issues.size,1);
  assert.equal(files.get(path),linked);
  assert.equal(data.issues.get(id)?.planned,today);
  await data.undo();
  assert.equal(files.get(path),plain);
  assert.equal(data.issues.get(id)?.planned,'');
});

test('four rapid marker keys do not save intermediate status or urgency on a retained issue',async t=>{
  const {ctx,data,files,promote}=await fixture(t,'- 빠른 입력');
  await promote();
  const {EditorSave}=await import('../src/editor/save');
  const {TypingHistory}=await import('../src/editor/lineEditor/typing');
  const {caret,runStructural}=await import('../src/editor/keys');
  const model=readDocument(files.get(path)!);
  const save=new EditorSave({initial:files.get(path)!,read:()=>data.read(path),
    commit:(before,after)=>commitJournal(ctx,path,before,after),apply(){},status(){},recover(){}});
  const typing=new TypingHistory();
  const point=caret(0);
  for(let i=0;i<4;i++){
    runStructural('cycle',model,point);
    typing.edit(save,writeDocument(model),point,point,undefined,true);
  }
  assert.ok(await save.flush());
  const [issue]=[...data.issues.values()];
  assert.deepEqual([issue.status,issue.mark,issue.planned],['todo','','']);
  assert.equal(files.get(path),'- 빠른 입력');
});

test('a surviving duplicate at the same offset is not the deleted branch', async t=>{
  const source = '- A\n  - XX\n- B\n  - XX\n';
  const {files,ctx}=await fixture(t,source);
  files.set(path,'- B\n  - XX\n');
  await assert.rejects(changeJournalRows(ctx,path,readDocument(source),1,1,'delete'),/바뀌/);
  assert.equal(files.get(path),'- B\n  - XX\n');
});
for (const side of ['source','target']) test('journal move rejects a note at the '+side,async t=>{
  const note = '---\nmi_type: "note"\nmi_id: "N-0001"\n---\n- A\n';
  const source = side==='source' ? note : newJournal(today)+'- A\n';
  const {files,ctx}=await fixture(t,source);
  const next = journalPath('2026-12-24');
  if (side==='target') files.set(next,note);
  await assert.rejects(changeJournalRows(ctx,path,readDocument(source),0,0,'move'),/바뀌/);
  assert.equal(files.get(path),source);
  assert.equal(files.get(next),side==='target' ? note : undefined);
});

test('scoped undo owns tomorrow when moving a journal task into a missing day',async t=>{
  const {files,data,ctx,promote} = await fixture(t,newJournal(today)+'- 합성 작업\n  - 하위 기록');
  await promote();
  const before = files.get(path)!;
  const next = journalPath('2026-12-24');
  assert.equal(files.has(next),false);
  await changeJournalRows(ctx,path,readDocument(before),0,0,'move',()=>true);
  const moved = files.get(next)!;
  assert.match(moved,/하위 기록/);
  await data.undo(path);
  assert.equal(files.get(path),before);
  assert.equal(files.has(next),false);
  await data.redo(path);
  assert.equal(files.get(next),moved);
  const after = files.get(path);
  files.set(next,moved+'\n추가 글');
  await assert.rejects(data.undo(path));
  assert.equal(files.get(next),moved+'\n추가 글');
  assert.equal(files.get(path),after);
});

test('journal promotion reads tomorrow from the entry while quick add uses today', async t => {
  const {ctx,data,promote} = await fixture(t,'- 내일까지 정리\n- 다음 주 금요일까지 검토');
  Object.assign(ctx,{today:'2027-01-01'});
  await promote();
  assert.deepEqual([...data.issues.values()].map(issue=>issue.due).sort(),['2026-12-24','2027-01-01']);
  const {quickFields} = await import('../src/actions');
  assert.equal(quickFields(ctx,'내일까지 정리').due,'2027-01-02');
});
