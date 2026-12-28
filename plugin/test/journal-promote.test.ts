import {commitJournal} from '../src/actions';
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import type { App, Plugin } from 'obsidian';
import type { Context } from '../src/contract';
import { journalPath, newJournal } from '../src/core/journal/link';
import { readDocument, writeDocument } from '../src/core/markdown/serialize';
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
  const data = await createWorkspaceData(app,plugin,{ stringify: JSON.stringify, parse: text => text.trimStart().startsWith('{') ? JSON.parse(text) :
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

test('duplicate strips task links, delete includes folded children, stale move writes nothing',async t => {
  const {files,data,ctx,promote} = await fixture(t,'- 상위\n  - 하위');
  await promote();
  const before = files.get(path)!;
  const model = readDocument(before);
  await changeJournalRows(ctx,path,model,0,0,'duplicate');
  assert.equal(files.get(path),before+'\n- 상위\n  - 하위');
  await assert.rejects(changeJournalRows(ctx,path,model,0,0,'move'));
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
