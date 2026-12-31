import assert from 'node:assert/strict';
import test from 'node:test';
import type { App } from 'obsidian';
import type { Context, Data, Issue, Note } from '../src/contract';
import { Store } from '../src/data/store';
import { workspaceYaml } from '../src/data/document';
import { watchNote } from '../src/data/folderNotes';
import { Conflict } from '../src/data/conflict';
import { actions, afterActions, noteContext } from '../src/actions';
import { setNoteIssue, issueIdsIn, issueChoices } from '../src/core/noteIssue';
import { createNoteIssue, linkNoteIssue, issueNotes, prepareChildIssues } from '../src/data/noteIssue';

const path = 'MI/노트/합성.md', noteId = 'N-0001', day = '2026-12-31';
const journal = 'MI/일지/2026/' + day + '.md', ids = 'MI/.mi/ids.json';
const original = '\ufeff---\r\nmi_type: note\r\nmi_id: N-0001\r\n---\r\n본문';
const issue = (id: string, title = '검토'): Issue => ({
  id,title,path:'MI/이슈/' + id + '.md',level:'epic',parent:'',order:0,status:'todo',
  priority:'normal',mark:'',planned:day,due:'',requester:'',step:'',fields:{},
});
const first = issue('T-0001');

test('only the top-level issue line changes, preserving comments, BOM and body bytes',()=>{
  for (const end of ['\n','\r\n']) {
    const header = ['\ufeff---',"name: '자료' # 유지",'meta:','  mi_issue: T-0003',''].join(end);
    const tail = '---'+end+'mi_issue: T-0004'+end+'[[T-0005]] T-0004 T-10000';
    const linked = setNoteIssue(header+tail,first.id);
    assert.equal(linked,header+'mi_issue: "T-0001"'+end+tail);
    assert.equal(setNoteIssue(linked,''),header+tail);
    assert.equal(setNoteIssue(header+'mi_issue: # 유지'+end+tail,first.id),
      header+'mi_issue: "T-0001" # 유지'+end+tail);
    for (const value of ['T-0002','"[[T-0002]]"',"'T-0002'"]) {
      assert.equal(setNoteIssue(header+'mi_issue: '+value+'  # 유지'+end+tail,first.id),
        header+'mi_issue: "T-0001"  # 유지'+end+tail);
    }
    assert.deepEqual(issueIdsIn(linked),['T-0004','T-0005','T-10000']);
  }
  for (const text of ['본문','---\nmi_issue: a\nmi_issue: b\n---','---\nmi_issue: |\n  T-0001\n---',
    '---\nmi_issue:\n  T-0001\n---','---\nmi_issue: T-0001\n  continued\n---']) {
    assert.throws(()=>setNoteIssue(text,first.id),/노트 속성을 확인한 뒤 다시 연결하세요/);
  }
});

test('choices group mentions and recents, then rank search by completion, match and recency',()=>{
  const rows = Array.from({length:9},(_,i)=>issue('T-000'+(i+1),'가 나 ABC'));
  rows[1].status='done';
  rows[2].title='중간가나ABC';
  const recent = rows.map(row=>row.id);
  const input = {issues:new Map(rows.map(row=>[row.id,row])),title:'노트',query:'',recent,
    mentioned:[recent[0],recent[2],recent[3],recent[4],recent[5]],exclude:first.id};
  const empty = issueChoices(input);
  assert.equal(empty.active,0);
  assert.equal(empty.choices[0].kind,'new');
  assert.equal(empty.choices[0].title,'노트');
  const title = '긴급! 검토 #3 #라벨 !';
  const literal = issueChoices({...input,title,query:'  '},()=>assert.fail('parsed the note title'));
  assert.deepEqual(literal.choices[0].fields,{title});
  assert.deepEqual(empty.choices.slice(1).map(c=>c.issue?.id),[2,3,4,1,5,6,7].map(i=>recent[i]));
  assert.equal(empty.choices[1].group,'이 글에 적은 이슈');
  assert.equal(empty.choices[4].group,'최근 이슈');
  assert.equal(issueChoices({...input,title:' '}).choices[0].disabled,true);
  const found = issueChoices({...input,query:'가나 aBc'.normalize('NFD')});
  assert.equal(found.active,1);
  assert.equal(found.choices[1].group,'있는 이슈');
  assert.deepEqual(found.choices.slice(1).map(c=>c.issue?.id),recent.slice(3,8));
  const few = issueChoices({...input,issues:new Map([...input.issues].slice(0,5)),query:'가 나'});
  assert.deepEqual(few.choices.slice(1).map(c=>c.issue?.id),[3,4,2,1].map(i=>recent[i]));
  assert.equal(issueChoices({...input,query:'t- 0003'}).choices[1].issue?.id,recent[2]);
  assert.equal(issueChoices({...input,query:'새 제목'}).active,0);
  assert.equal(issueChoices({...input,exclude:'[[T-0001]]',query:first.id}).active,0);
});

function fixture() {
  const files = new Map([[path,original],[ids,'{"T":1,"N":1}'],[first.path,'---\nmi_type: issue\nmi_id: T-0001\nstatus: "todo"\n---\n']]);
  const write = async (p:string, value:string) => { files.set(p,value); };
  const process = async (p:string, fn:(text:string)=>string) => {
    const value = fn(files.get(p)!);
    files.set(p,value);
    return value;
  };
  const app = {
    vault:{
      adapter:{exists:async (p:string)=>files.has(p),read:async (p:string)=>files.get(p),write,process,mkdir:async()=>{}},
      getFileByPath:(p:string)=>files.has(p) ? {path:p} : null, getFolderByPath:()=>({}),
      read:async (file:{path:string})=>files.get(file.path)!.replace(/^\ufeff/,''),
      process:(file:{path:string},fn:(text:string)=>string)=>process(file.path,fn), create:write,
    },
    fileManager:{trashFile:async (file:{path:string})=>files.delete(file.path)},
  } as unknown as App;
  const yaml = {
    parse:(text:string)=>Object.fromEntries([...text.matchAll(/^(\w+): (.+)$/gm)].map(([,k,v])=>[k,v.replace(/^"|"$/g,'')])),
    stringify:(fields:object)=>Object.entries(fields).map(([key,value])=>key+': '+JSON.stringify(value)).join('\n'),
  };
  const store = new Store(app,()=>{},yaml);
  const labels:string[] = [];
  const note:Note = {id:noteId,path,title:'합성',order:1,issue:'',step:''};
  const data = {
    notes:new Map([[noteId,note]]),issues:new Map([[first.id,first]]),journals:new Map([[day,journal]]),
    read:store.read.bind(store),undo:store.undo.bind(store),redo:store.redo.bind(store),captureUndo:store.captureUndo.bind(store),
    commit:((label,writes,detail)=>{ labels.push(label); return store.commit(label,writes,detail); }) as Data['commit'],
    state:(_:string,value:unknown)=>value, subscribe:()=>()=>{},
  } as unknown as Data;
  workspaceYaml.set(data.issues,yaml);
  const ctx = {data,today:day} as Context;
  Object.assign(ctx,actions(ctx));
  const snapshot = () => [path,ids,journal,first.path,'MI/이슈/T-0002.md'].map(p=>files.get(p));
  return {files,ctx,data,note,labels,snapshot};
}

test('skipping a note entry also protects older writes to its files',async()=>{
  const {data,files} = fixture();
  const text = (await data.read(path))!;
  await data.commit('앞선 변경',[{path,text:text+'1',expected:text}]);
  await data.commit('연결',[{path,text:text+'2',expected:text+'1'}],{note:path});
  await data.undo(path);
  assert.equal(files.get(path),original+'2');
  await data.undo({note:path});
  assert.equal(files.get(path),original+'1');
  await data.undo({note:path});
  assert.equal(files.get(path),original+'1');
});

test('creation flushes before reading, commits four files once and restores their bytes together',async()=>{
  const {ctx,data,files,snapshot,labels} = fixture();
  const before = snapshot();
  before[0] += ' 작성 중';
  watchNote(data,{path:()=>path,flush:()=>afterActions(data,async()=>{files.set(path,before[0]!); return true;})});
  const made = await createNoteIssue(ctx,noteId,{title:'확인',planned:day},'');
  assert.equal(made.id,'T-0002');
  assert.deepEqual(labels,['T-0002 만들고 연결']);
  assert.equal(files.get(path),setNoteIssue(before[0]!,made.id));
  assert.match(files.get(made.path)!,/title: "확인"/);
  assert.match(files.get(journal)!,/\[\[T-0002\]\]/);
  assert.deepEqual(JSON.parse(files.get(ids)!),{T:2,N:1});
  await data.captureUndo!()!.run();
  assert.deepEqual(snapshot(),before);
  await data.redo({note:path});
  await data.undo({open:[],note:path});
  assert.deepEqual(snapshot(),before);
});

test('only the originating note can replay links and chip changes',async()=>{
  for (const chip of [false,true]) {
    const {ctx,data,snapshot,files} = fixture();
    files.set(journal,'- [ ] 검토 [[T-0001]]\n');
    const before = snapshot();
    if (chip) await noteContext(ctx,path).patchIssue(first.id,{status:'done'});
    else await linkNoteIssue(ctx,noteId,first.id,'');
    const saved = snapshot();
    assert.notDeepEqual(saved,before);
    if (chip) assert.match(files.get(journal)!,/\[x\]/);
    await data.undo('MI/노트/다른.md');
    await data.undo(journal);
    await data.undo({list:true});
    await data.undo({open:[path,journal]});
    await data.undo({open:[path,journal],note:'다른.md'});
    await data.undo({note:'다른.md'});
    assert.deepEqual(snapshot(),saved);
    await data.undo({open:[],note:path});
    assert.deepEqual(snapshot(),before);
    await data.redo({note:path});
    assert.deepEqual(snapshot(),saved);
    await data.undo({note:path});
    assert.deepEqual(snapshot(),before);
  }
});

test('linking compares wiki IDs and unlinking a missing issue leaves its original bytes recoverable',async()=>{
  const {ctx,data,files,labels} = fixture();
  const text = setNoteIssue(original,first.id).replace(first.id,'[[T-0001]]');
  files.set(path,text);
  data.issues.clear();
  await linkNoteIssue(ctx,noteId,'',first.id);
  assert.equal(files.get(path),original);
  assert.deepEqual(labels,['T-0001 연결 해제']);
  await data.undo({note:path});
  assert.equal(files.get(path),text);
});

test('link undo preserves an external edit',async()=>{
  const {ctx,files,data} = fixture();
  await linkNoteIssue(ctx,noteId,first.id,'');
  files.set(path,'외부 글');
  await assert.rejects(data.captureUndo!()!.run(),Conflict);
  assert.equal(files.get(path),'외부 글');
});

test('stale link, missing issue, wrong identity and failed flush never commit',async()=>{
  const {ctx,data,files,labels} = fixture();
  const before = new Map(files);
  await assert.rejects(linkNoteIssue(ctx,noteId,first.id,'T-0003'),/다른 곳에서 연결/);
  await assert.rejects(createNoteIssue(ctx,noteId,{title:'확인'},first.id),/다른 곳에서 연결/);
  await assert.rejects(linkNoteIssue(ctx,noteId,'T-0003',''),/이슈가 없어졌어요/);
  files.set(first.path,files.get(first.path)!.replace(first.id,'T-0002'));
  await assert.rejects(linkNoteIssue(ctx,noteId,first.id,''),/이슈가 없어졌어요/);
  files.set(first.path,before.get(first.path)!);
  files.set(path,original.replace(noteId,'N-0002'));
  await assert.rejects(linkNoteIssue(ctx,noteId,first.id,''));
  files.set(path,original);
  watchNote(data,{path:()=>path,flush:async()=>false});
  await assert.rejects(createNoteIssue(ctx,noteId,{title:'확인'},''),/먼저 저장/);
  await assert.rejects(linkNoteIssue(ctx,noteId,first.id,''),/먼저 저장/);
  assert.deepEqual(labels,[]);
  assert.deepEqual(files,before);
});

test('link, create and chip patch wait for the original action queue',async()=>{
  const {ctx,data,labels} = fixture();
  let release!:()=>void;
  const gate = new Promise<void>(resolve=>{release=resolve;});
  const blocked = afterActions(data,()=>gate);
  const scoped = noteContext(ctx,path);
  const tasks = [blocked,scoped.patchIssue(first.id,{status:'done'}),linkNoteIssue(scoped,noteId,first.id,''),
    createNoteIssue(scoped,noteId,{title:'새 이슈'},'[[T-0001]]')];
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(labels,[]);
  release();
  await Promise.all(tasks);
  assert.deepEqual(labels,['T-0001 수정','T-0001 연결','T-0002 만들고 연결']);
  assert.equal((await ctx.createIssue({title:'다음'})).id,'T-0003');
});

test('staged children share the counter, parent, level and journal without committing',async()=>{
  const {ctx,data,labels,note,files} = fixture();
  note.issue='[[T-0001]]';
  files.set(path,setNoteIssue(original,first.id));
  files.set(journal,'기존\n');
  const prepared = await afterActions(data,()=>prepareChildIssues(ctx,path,['가','나'].map(title=>({title,planned:day}))));
  assert.deepEqual(prepared.issues.map(i=>[i.id,i.parent,i.level,i.order]),
    [['T-0002',first.id,'type',0],['T-0003',first.id,'type',1]]);
  assert.deepEqual(labels,[]);
  assert.equal(data.issues.size,1);
  assert.equal(prepared.writes.length,4);
  await data.commit('두 줄',prepared.writes,{note:path});
  assert.match(files.get(journal)!,/^기존\n.*\[\[T-0002\]\]\n.*\[\[T-0003\]\]/);
  assert.equal(JSON.parse(files.get(ids)!).T,3);
  data.issues.clear();
  assert.equal((await prepareChildIssues(ctx,path,[{title:'다'}])).issues[0].parent,'');
});

test('issue notes are ordered by order and then ID, including wiki links',()=>{
  const {data,note} = fixture();
  note.issue='[[T-0001]]';
  for (const [id,order] of [['N-0003',1],['N-0002',0]] as const) data.notes.set(id,{...note,id,order,issue:first.id});
  assert.deepEqual(issueNotes(data,first.id).map(n=>n.id),['N-0002',noteId,'N-0003']);
});

test('safe records · staged child issues can append to an existing dated journal',async()=>{
  const {ctx,files}=fixture();
  const before='---\nmi_type: journal\nmi_id: jr/'+day+'\n---\n기존\n';
  files.set(journal,before);
  const staged=await prepareChildIssues(ctx,path,[{title:'새 일',planned:day}]);
  assert.ok(staged.writes.some(write=>write.path===journal && 'text' in write && write.text.startsWith(before)));
});
