import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import type { App } from 'obsidian';
import type { Context, Data, Issue } from '../src/contract';
import { readDocument, writeDocument } from '../src/core/markdown/serialize';
import { slashQuery } from '../src/core/tocSlash';
import { issueSlash, slashFields } from '../src/editor/lineEditor/issueSlash';
import { withIssueLinks } from '../src/editor/lineEditor/rows';
import { Store } from '../src/data/store';
import { ColumnSession } from '../src/editor/columnSession';
import { EditorSave } from '../src/editor/save';

const path = 'MI/노트/합성.md', issue = 'MI/이슈/T-0001.md';
const header = '---\r\nmi_type: note\r\n---\r\n';
const prefix = header + '첫 단\r\n<!-- column -->\r\n';
const body = '* [ ] 확인\r\n다음';
const edited = body.replace('확인','확인 중');
const linked = edited.replace('확인 중','확인 중 [[T-0001]]');

test('promotion appends to the exact source of each row without changing the live model',()=>{
  const model = readDocument(edited);
  const next = withIssueLinks(model,model.rows,['T-0001','T-0002']);
  assert.equal(writeDocument(next),linked+' [[T-0002]]');
  assert.equal(writeDocument(model),edited);
  assert.equal(next.rows[0].type==='line' && next.rows[0].link,'T-0001');
});

test('issue slash ranks matches, defaults to creation, parses quick fields and replaces only the range',()=>{
  const issue = {id:'T-0007',title:'외곽 검사',status:'todo'} as Issue;
  const ctx = {today:'2026-12-31',data:{issues:new Map([[issue.id,issue]]),recentFiles:()=>[]}} as unknown as Context;
  const text = '분류 /이슈 외곽';
  const query = slashQuery(text,text.length)!;
  const match = issueSlash(ctx,query.query,'');
  assert.equal(match.choices[match.active].issue?.id,issue.id);
  const quick = issueSlash(ctx,'이슈 외곽 ~금 @이름 #라벨 !','');
  assert.equal(quick.choices[quick.active].issue?.id,issue.id);
  assert.equal(quick.choices[0].title,'외곽');
  assert.deepEqual(slashFields(ctx,quick.choices[0],'none'),{
    title:'외곽',due:'2027-01-01',requester:'이름',labels:['라벨'],mark:'urgent',priority:'high',planned:'',
  });
  const invalid = issueSlash(ctx,'이슈 외곽 에픽:없음','').choices[0];
  assert.equal(invalid.disabled,true);
  assert.match(invalid.error!,/에픽을 찾을 수 없어요/);
  const model = readDocument(text+' 뒤');
  const next = withIssueLinks(model,model.rows,[issue.id],{start:query.start,end:text.length});
  assert.equal(writeDocument(next),'분류 [[T-0007]] 뒤');
  const create = issueSlash(ctx,'이슈 새 검사 ! #확인','');
  assert.equal(create.active,0);
  assert.equal(issueSlash(ctx,'이슈','').choices[0].disabled,true);
  assert.deepEqual(slashFields(ctx,create.choices[0],'tomorrow'),
    {title:'새 검사',mark:'urgent',priority:'high',labels:['확인'],planned:'2027-01-01'});
});

function fixture() {
  const files = new Map([[path,prefix+body]]);
  const write = async (p:string,text:string) => { files.set(p,text); };
  const process = async (p:string,fn:(value:string)=>string) => {
    const next = fn(files.get(p)!);
    files.set(p,next);
    return next;
  };
  const app = {
    vault:{
      adapter:{exists:async (p:string)=>files.has(p),read:async (p:string)=>files.get(p),write,process,mkdir:async()=>{}},
      getFileByPath:(p:string)=>files.has(p) ? {path:p} : null,getFolderByPath:()=>({}),
      read:async (f:{path:string})=>files.get(f.path),create:write,
      process:(f:{path:string},fn:(s:string)=>string)=>process(f.path,fn),
    },
    fileManager:{trashFile:async (f:{path:string})=>files.delete(f.path)},
  } as unknown as App;
  const store = new Store(app,()=>{},{parse:JSON.parse,stringify:JSON.stringify});
  const data = {notes:new Map(),state:()=>null,read:store.read.bind(store),commit:store.commit.bind(store),
    undo:store.undo.bind(store),redo:store.redo.bind(store)} as unknown as Data;
  const session = new ColumnSession(data,path,files.get(path)!,()=>{});
  const edit = (expected:string,text:string) => session.commit(1,'노트 편집',[{path,expected,text}]);
  const promote = () => session.commit(1,'T-0001 할 일로 만들기',[
    {path,expected:edited,text:linked},{path:issue,expected:null,text:'확인 중'},
  ],undefined,{note:path});
  const connect = async () => {
    const expected = files.get(path)!;
    await store.commit('T-0009 연결',[{path,expected,text:expected.replace('mi_type: note','mi_type: note\r\nmi_issue: T-0009')}],{note:path});
    assert.equal(await session.refresh(),false);
  };
  return {files,store,data,session,edit,promote,connect};
}

test('joint undo never replays a later link or a status change',async()=>{
  const {session,files,edit,promote,connect,store} = fixture();
  await edit(body,edited);
  await promote();
  await connect();
  const before = new Map(files);
  await assert.rejects(session.replay(true),/이 뒤에 이슈 연결을 바꿨어요\. 연결부터 확인하세요\./);
  assert.deepEqual(files,before);
  await store.captureUndo()!.run();
  await session.refresh();
  const other = 'MI/이슈/T-0009.md';
  await store.commit('상태 변경',[{path:other,expected:null,text:'진행'}],{note:path});
  assert.equal(await session.replay(true),true);
  assert.equal(files.get(other),'진행');
  assert.equal(files.has(issue),false);
  assert.equal(await session.replay(false),true);
  assert.equal(files.get(issue),'확인 중');
});

test('typing before a link replays locally on both sides of a joint frame',async()=>{
  const {session,files,edit,promote,connect} = fixture();
  await edit(body,edited);
  await promote();
  await edit(linked,linked+'!');
  await connect();
  const before = files.get(path)!;
  assert.equal(await session.replay(true),true);
  assert.equal(files.get(path),before.slice(0,-1));
  assert.equal(files.get(issue),'확인 중');
  assert.equal(await session.replay(false),true);
  assert.equal(files.get(path),before);
  await edit(linked+'!',linked+'!!');
  assert.equal(await session.replay(true),true);
  assert.equal(files.get(path),before);
});

test('joint redo cannot reconnect a note when the original frame is no longer available',async()=>{
  const {session,files,edit,promote,connect,store} = fixture();
  await edit(body,edited);
  await promote();
  assert.equal(await session.replay(true),true);
  await connect();
  await store.captureUndo()!.run();
  await session.refresh();
  const before = new Map(files);
  await assert.rejects(session.replay(false),/연결부터 확인하세요/);
  assert.deepEqual(files,before);
});

test('a header-only refresh preserves unsaved input, failed drafts and undo history',async()=>{
  const {session,files,edit,data} = fixture();
  await edit(body,edited);
  session.input(0,{before:'첫 단\r\n',text:'작성 중\r\n'},'pending');
  const changed = prefix.replace('mi_type: note','mi_type: note\r\nmi_issue: T-0009');
  files.set(path,changed+edited);
  assert.equal(await session.refresh(),false);
  assert.equal(session.text,changed.replace('첫 단','작성 중')+edited);
  session.input(0,undefined,'saved');
  assert.equal(await session.replay(true),true);
  assert.equal(files.get(path),changed+body);
  data.commit = async()=>{throw Error('거절');};
  await assert.rejects(edit(body,edited),/거절/);
  files.set(path,prefix+body);
  assert.equal(await session.refresh(),false);
  assert.equal(session.failed,true);
  assert.equal(session.text,prefix+edited);
});

for (const toast of [false,true]) test('joint history preserves earlier typing and redo, toast='+toast,async()=>{
  const {session,files,edit,promote,store} = fixture();
  await edit(body,edited);
  await promote();
  assert.equal(files.get(path),prefix+linked);
  assert.equal(files.get(issue),'확인 중');
  await store.undo('MI/노트/다른.md');
  assert.equal(files.get(path),prefix+linked);
  if (toast) {
    await store.captureUndo()!.run();
    assert.equal(await session.refresh(),true);
  } else assert.equal(await session.replay(true),true);
  assert.equal(files.has(issue),false);
  assert.equal(session.text,prefix+edited);
  assert.equal(await session.replay(true),true);
  assert.equal(files.get(path),prefix+body);
  assert.equal(await session.replay(false),true);
  assert.equal(await session.replay(false),true);
  assert.equal(files.get(issue),'확인 중');
  assert.equal(files.get(path),prefix+linked);
  await edit(linked,linked+'!');
  assert.equal(await session.replay(true),true);
  assert.equal(await session.replay(true),true);
  assert.equal(files.has(issue),false);
});

test('refused replay keeps the joint frame, and a refused creation leaves no link draft',async()=>{
  const {session,files,edit,promote,data} = fixture();
  await edit(body,edited);
  const commit = data.commit;
  data.commit = async()=>{throw Error('거절');};
  await assert.rejects(promote(),/거절/);
  assert.equal(session.text,prefix+edited);
  assert.equal(session.failed,false);
  data.commit = commit;
  await promote();
  const undo = data.undo;
  data.undo = async()=>{};
  assert.equal(await session.replay(true),false);
  assert.equal(session.text,prefix+linked);
  data.undo = undo;
  files.set(issue,'다른 글');
  await assert.rejects(session.replay(true));
  assert.equal(files.get(path),prefix+linked);
  files.set(issue,'확인 중');
  assert.equal(await session.replay(true),true);
  assert.equal(files.has(issue),false);
});

test('a chip edit racing the next save preserves both changes, but a changed body rejects promotion',async()=>{
  const {session,files,edit,promote} = fixture();
  const changed = prefix.replace('mi_type: note','mi_type: note\r\nmi_issue: T-0009');
  files.set(path,changed+body);
  await edit(body,edited);
  assert.equal(files.get(path),changed+edited);
  assert.equal(session.text,changed+edited);
  files.set(path,changed+edited+' 바깥 글');
  await assert.rejects(promote(),/다른 곳/);
  assert.equal(files.get(path),changed+edited+' 바깥 글');
  assert.equal(files.has(issue),false);
  assert.equal(session.text,changed+edited);
});

test('typing during a joint write uses the newly committed column as its base',async()=>{
  const {session,files,edit,promote} = fixture();
  await edit(body,edited);
  const save = new EditorSave({
    initial:edited,read:async()=>session.frame.columns.parts[1],
    commit:(before,after)=>edit(before!,after),status:()=>{},recover:(draft,state)=>session.input(1,draft,state!),
    apply:()=>assert.fail('unexpected reload'),
  });
  const pending = save.commitTogether(linked,promote,()=>linked+'!');
  save.edit(edited+'!');
  await pending;
  assert.equal(await save.flush(),true);
  assert.equal(save.state,'saved');
  assert.equal(save.draft,linked+'!');
  assert.equal(session.text,prefix+linked+'!');
  assert.equal(files.get(path),session.text);
});

test('offline column editor keeps the slash range, composition, Esc and in-flight typing separate',async t=>{
  const local = createRequire(resolve('package.json'));
  const { chromium } = local('playwright') as typeof import('playwright');
  const { build } = local('esbuild') as typeof import('esbuild');
  const bundle = await build({stdin:{resolveDir:process.cwd(),contents:`
    export * from './src/editor/columnEditor';
    export {afterActions} from './src/actions';
  `},platform:'browser',bundle:true,external:['obsidian','electron','node:*','mi:sample'],globalName:'api',write:false});
  const browser = await chromium.launch({channel:'msedge',args:['--disable-background-networking','--disable-sync']});
  t.after(()=>browser.close());
  const p = await browser.newPage({offline:true,reducedMotion:'reduce'});
  p.setDefaultTimeout(5000);
  const errors:string[] = [];
  p.on('pageerror',error=>errors.push(error.message));
  await p.setContent('<main class="mi-root"><div id="host"></div></main>');
  await p.addScriptTag({content:`
    window.require=()=>new Proxy({},{get:()=>function(){}});
    `+bundle.outputFiles[0].text+`
    const host=document.querySelector('#host'),path='MI/노트/합성.md';
    let bytes='첫 단\\n<!-- column -->\\n분류', release, label, refused=false, unblock;
    const issue={id:'T-0007',title:'외곽 검토',path:'MI/이슈/T-0007.md',status:'todo',order:0};
    const data={issues:new Map([[issue.id,issue]]),journals:new Map(),notes:new Map(),plans:new Map(),
      state:(_,v)=>v,subscribe:()=>()=>{},read:async f=>f===path?bytes:null,remember:async()=>{},recentFiles:()=>[],
      commit:async (name,writes,detail)=>{
        if (writes[0].expected!==bytes) throw Error('stale');
        if (writes.length>1) {
          if (detail.note!==path || writes[0].path!==path) throw Error('scope');
          label=name;
          if (refused) throw Error('거절');
          await new Promise(resolve=>release=resolve);
        }
        bytes=writes[0].text;
      }};
    const ctx={data,today:'2026-12-31',selection:{},select(){},refresh(){},open(){},action(){},
      notify:message=>window.message=message,officeEnabled:false};
  `});
  await p.evaluate('api.mountColumnEditor(host,ctx,path).then(()=>true)');
  const editor = p.locator('.le').last();
  const list = p.locator('.mi-issue-list:visible');
  const press = (key:string)=>p.keyboard.press(key);
  const disk = ()=>p.evaluate('api.flushColumnEditor(host).then(()=>bytes)');
  await editor.locator('.le-t').click();
  await press('End');
  await p.keyboard.insertText(' /이슈 외곽');
  assert.equal(await list.locator('[aria-selected=true]').getAttribute('data-option'),'1');
  for (const init of [{isComposing:true},{keyCode:229}]) {
    await editor.dispatchEvent('keydown',{key:'Enter',...init});
    assert.equal(await list.count(),1);
  }
  await press('Enter');
  assert.equal(await disk(),'첫 단\n<!-- column -->\n분류 [[T-0007]]');
  await press('Enter');
  await p.keyboard.insertText('/이슈 보류');
  await press('Escape');
  await p.keyboard.insertText(' 계속');
  assert.equal(await list.count(),0);
  await press('Enter');
  await p.keyboard.insertText('/이슈 새 항목');
  assert.equal(await list.locator('[aria-selected=true]').getAttribute('data-option'),'0');
  await p.evaluate('void api.afterActions(data,()=>new Promise(resolve=>unblock=resolve))');
  await press('Enter');
  assert.equal(await p.evaluate('typeof release'),'undefined');
  await p.evaluate('unblock()');
  await p.waitForFunction('!!release');
  await p.keyboard.insertText(' 뒷글');
  await p.evaluate('release()');
  assert.equal(await disk(),'첫 단\n<!-- column -->\n분류 [[T-0007]]\n/이슈 보류 계속\n[[T-0008]] 뒷글');
  assert.equal(await p.evaluate('label'),'T-0008 만들고 넣기');
  await press('Enter');
  await p.keyboard.insertText('거절 확인');
  await p.evaluate('refused=true');
  await p.evaluate('void api.afterActions(data,()=>new Promise(resolve=>unblock=resolve))');
  await press('Control+Shift+Enter');
  assert.equal(await p.evaluate('label'),'T-0008 만들고 넣기');
  await p.evaluate('unblock()');
  await p.waitForFunction('window.message==="거절"');
  assert.equal(await p.evaluate('label'),'T-0008 할 일로 만들기');
  assert.equal(await editor.locator('.le-t').last().textContent(),'거절 확인');
  assert.match(String(await disk()),/\n거절 확인$/);
  assert.deepEqual(errors,[]);
});
