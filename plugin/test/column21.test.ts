// Ported from MI_Planner f04aa8c, web/test/run_note_columns.mjs:1-106.
import test from 'node:test';
import assert from 'node:assert/strict';
import { joinColumns, rowsOf, splitColumns } from '../src/core/markdown/columns';
import {
  addRowBelow, appendColumn, deleteColumn, insertColumn, layoutFor, layoutMeta, mergeTarget, resizePair,
  widthsAfterDelete, widthsAfterInsert, columnDocument, columnText, moveLine, verified,
} from '../src/core/markdown/columnLayout';

test('원본 모델 · P3-03 and V-008 round trips', () => {
  const marker = "<!-- column -->";
  const original = "# 제목\r\n\r\n```md\n" + marker + "\n```\r\n> " + marker
    + "\r\n" + marker + "\r\n\r\n본문\r";
  const model = splitColumns(original);
  assert.equal(model.parts.length, 2);
  assert.equal(model.separators[0], marker + "\r\n");
  assert.equal(joinColumns(model), original);
  model.parts[1] = model.parts[1].replace("본문", "바뀐 본문");
  assert.equal(joinColumns(model), original.replace("본문", "바뀐 본문"));

  const tail = splitColumns("원본\n" + marker);
  assert.deepEqual(tail.parts, ["원본\n", ""]);
  assert.equal(joinColumns(tail), "원본\n" + marker);
  tail.parts[1] = "새 내용";
  assert.equal(joinColumns(tail), "원본\n" + marker + "\n새 내용");
  assert.equal(joinColumns(splitColumns(" \r\n\r\n")), " \r\n\r\n");
  assert.equal(appendColumn(splitColumns("```md\n열린 코드\n")), null);
  assert.equal(appendColumn(splitColumns("<!-- 열린 주석\n")), null);
  assert.equal(joinColumns(appendColumn(splitColumns("본문"))), "본문\n" + marker + "\n");

  const overflow = ("열\n" + marker + "\n").repeat(5) + "끝";
  assert.equal(splitColumns(overflow).parts.length, 4);
  assert.equal(joinColumns(splitColumns(overflow)), overflow);
  assert.deepEqual(layoutFor({ mode: "scroll", widths: [30, 70] }, 3), { mode: "scroll", rows: [[34, 33, 33]] });
  assert.deepEqual(layoutFor({ mode: "fit", widths: [20, 30, 50] }, 3).rows, [[20, 30, 50]]);
  assert.deepEqual(resizePair([25, 25, 50], 0, 99), [40, 10, 50]);
  assert.deepEqual(resizePair([1, 1, 98], 0, 99), [1, 1, 98]);


  // ---- V-008: rows, insert, delete -------------------------------------------------------------------
  const row = "<!-- row -->";
  const grid = "왼쪽\n" + marker + "\n오른쪽\n" + row + "\n아래\n";
  const two = splitColumns(grid);
  assert.deepEqual(two.parts, ["왼쪽\n", "오른쪽\n", "아래\n"]);
  assert.deepEqual(rowsOf(two.separators), [[0, 1], [2]]);
  assert.equal(joinColumns(two), grid);
  assert.equal(joinColumns(splitColumns(joinColumns(two))), grid); // original == first == second
  assert.equal(splitColumns("그냥 본문\n").parts.length, 1);
  assert.equal(splitColumns("```\n" + row + "\n```\n").parts.length, 1);
  const manyRows = ("행\n" + row + "\n").repeat(7) + "끝";
  assert.equal(splitColumns(manyRows).parts.length, 6);
  assert.equal(joinColumns(splitColumns(manyRows)), manyRows);

  const below = addRowBelow(splitColumns("A\n" + marker + "\nB\n"), 0);
  assert.deepEqual(rowsOf(below.separators), [[0, 1], [2]]);
  assert.equal(joinColumns(below), "A\n" + marker + "\nB\n" + row + "\n");
  assert.deepEqual(splitColumns(joinColumns(below)).parts, ["A\n", "B\n", ""]);
  const middle = addRowBelow(two, 0);
  assert.deepEqual(rowsOf(middle.separators), [[0, 1], [2], [3]]);
  assert.equal(addRowBelow(splitColumns("```md\n열림"), 0), null);
  let rows6 = splitColumns("x");
  for (let i = 0; i < 5; i++) rows6 = addRowBelow(rows6, i);
  assert.equal(rows6.parts.length, 6);
  assert.equal(addRowBelow(rows6, 5), null);

  const left = insertColumn(two, 1, "left");
  assert.deepEqual(left.parts, ["왼쪽\n", "", "오른쪽\n", "아래\n"]);
  assert.deepEqual(rowsOf(left.separators), [[0, 1, 2], [3]]);
  const right = insertColumn(two, 1, "right");
  assert.deepEqual(rowsOf(right.separators), [[0, 1, 2], [3]]);
  assert.deepEqual(right.parts, ["왼쪽\n", "오른쪽\n", "", "아래\n"]);
  assert.equal(joinColumns(splitColumns(joinColumns(right))), joinColumns(right));
  const first = insertColumn(splitColumns("단독"), 0, "left");
  assert.deepEqual(first.parts, ["", "단독"]);
  assert.equal(insertColumn(splitColumns(("a\n" + marker + "\n").repeat(3) + "b"), 3, "right"), null);

  const merged = deleteColumn(two, 1, "merge");
  assert.deepEqual(merged.parts, ["왼쪽\n\n오른쪽\n", "아래\n"]);
  assert.equal(merged.target, 0);
  assert.deepEqual(rowsOf(merged.separators), [[0], [1]]);
  const dropped = deleteColumn(two, 1, "drop");
  assert.deepEqual(dropped.parts, ["왼쪽\n", "아래\n"]);
  assert.equal(dropped.merged, null);
  const firstOfRow = deleteColumn(two, 0, "merge");
  assert.deepEqual(firstOfRow.parts, ["왼쪽\n\n오른쪽\n", "아래\n"]);
  assert.equal(firstOfRow.target, 1);
  const wholeRow = deleteColumn(two, 2, "merge");
  assert.deepEqual(wholeRow.parts, ["왼쪽\n", "오른쪽\n\n아래\n"]);
  assert.deepEqual(rowsOf(wholeRow.separators), [[0, 1]]);
  const topRow = deleteColumn(splitColumns("위\n" + row + "\n아래\n"), 0, "merge");
  assert.deepEqual(topRow.parts, ["위\n\n아래\n"]);
  assert.equal(joinColumns(topRow), "위\n\n아래\n");
  assert.equal(deleteColumn(splitColumns("하나"), 0, "drop"), null);
  const emptyDrop = deleteColumn(splitColumns("a\n" + marker + "\n"), 1, "merge");
  assert.equal(joinColumns(emptyDrop), "a\n");
  assert.equal(mergeTarget(two.separators, 2), 1);
  assert.equal(joinColumns(deleteColumn(right, 2, "drop")), grid);
  assert.equal(joinColumns(deleteColumn(addRowBelow(splitColumns("본문\n"), 0), 1, "drop")), "본문\n");

  assert.deepEqual(layoutFor({ mode: "fit", rows: [[40, 60], [100]] }, [2, 1]).rows, [[40, 60], [100]]);
  assert.deepEqual(layoutFor({ mode: "fit", rows: [[40, 60], [100]] }, [2, 2]).rows, [[40, 60], [50, 50]]);
  assert.deepEqual(layoutMeta(layoutFor({ mode: "scroll", rows: [[40, 60], [100]] }, [2, 1])), { mode: "scroll", rows: [[40, 60], [100]] });
  assert.deepEqual(layoutMeta({ mode: "fit", rows: [[40, 60]] }), { mode: "fit", widths: [40, 60] });
  assert.deepEqual(layoutMeta({ mode: "fit", rows: [[100]] }), { mode: "fit" });
  assert.deepEqual(widthsAfterInsert([50, 50], 0, "right"), [25, 25, 50]);
  assert.deepEqual(widthsAfterInsert([100], 0, "left"), [50, 50]);
  assert.deepEqual(widthsAfterInsert([1, 99], 0, "right"), [34, 33, 33]);
  assert.deepEqual(widthsAfterDelete([25, 25, 50], 1), [50, 50]);
  assert.deepEqual(widthsAfterDelete([30, 70], 0), [100]);
});

test('제한 · preserve the parent BOM, header, mixed separators and untouched bytes', () => {
  const header = '\ufeff---\r\nmi_type: note\r\n<!-- column -->\r\n---\r\n';
  const sample = header + 'A\r\n<!-- column -->\nB\r<!-- row -->\r\nC';
  const note = columnDocument(sample);
  assert.equal(note.header, header);
  assert.equal(columnText(header, note.columns), sample);
  assert.equal(note.columns.parts.length, 3);
  assert.equal(columnText('---\r\n---', appendColumn(columnDocument('---\r\n---').columns)!),
    '---\r\n---\r\n<!-- column -->\r\n');
  for (const value of ['~~~', '<!-- open', 'a\n<!-- row -->', '<!-- column -->']) {
    assert.equal(verified({ ...note.columns, parts: [value, 'B', 'C'] }), null);
  }
});

test('이동 · preserve source bytes, tables, links, indentation and blank columns', () => {
  const link = '  - [ ] left [[T-0001]]\r\n';
  const note = splitColumns(link + '|a|b|\r\n<!-- column -->\r\nright');
  assert.equal(joinColumns(moveLine(note, 0, 0, 1, 0)!), '|a|b|\r\n<!-- column -->\r\n' + link + 'right');
  assert.equal(joinColumns(moveLine(note, 1, 0, 0)!), link + '|a|b|\r\nright\r\n<!-- column -->\r\n');
  assert.equal(moveLine(note, 0, 1, 1), null);
  assert.equal(moveLine(note, 0, 0, 0), null);
  assert.equal(moveLine(note, 0, 5, 1), null);
  assert.equal(moveLine(note, 1, 0, 0, -1), null);
});

import type { Data, Write } from '../src/contract';
import { ColumnSession } from '../src/editor/columnSession';

function fixture() {
  const path = 'MI/노트/합성.md';
  const header = '---\nmi_type: note\n---\n';
  const initial = header + 'A\n<!-- column -->\nB';
  const file = { text: initial, writes: 0, failures: 0, layouts: 0, layoutErrors: 0, state: null as unknown };
  const data = {
    notes: new Map(),
    read: async () => file.text,
    commit: async (_: string, writes: Write[]) => {
      assert.equal(writes.length, 1);
      const [write] = writes;
      assert.equal(write.path, path);
      assert.equal(write.expected, file.text, 'conflict');
      if (file.failures > 0) { file.failures--; throw Error('disk'); }
      if ('text' in write) { file.text = write.text; file.writes++; }
    },
    state: () => file.state,
    remember: async (_: string, value: unknown) => {
      if (file.layoutErrors > 0) { file.layoutErrors--; throw Error('layout'); }
      file.layouts++;
      file.state = value;
    },
  } as unknown as Data;
  const open = () => new ColumnSession(data, path, file.text, () => {});
  const edit = (session: ColumnSession, id: number, expected: string, text: string) =>
    session.commit(id, '노트 편집', [{ path, expected, text }]);
  return { initial, file, open, edit };
}

test('저장 · concurrent edits share one serialized full-note queue and isolated history', async () => {
  const { file, open, edit, initial } = fixture();
  const session = open();
  await Promise.all([edit(session, 0, 'A\n', 'C'), edit(session, 1, 'B', 'D')]);
  assert.equal(file.text, initial.replace('A', 'C').replace('B', 'D'));
  assert.equal(file.writes, 2);
  await session.replay(true);
  assert.equal(file.text, initial.replace('A', 'C'));
  await session.replay(false);
  assert.equal(file.text, initial.replace('A', 'C').replace('B', 'D'));
  for (let i = 0; i < 21; i++) await edit(session, 1, i ? String(i - 1) : 'D', String(i));
  for (let i = 0; i < 20; i++) assert.equal(await session.replay(true), true);
  assert.equal(await session.replay(true), false);
  assert.equal(file.text, initial.replace('A', 'C').replace('B', '0'));
});

test('충돌 · retry failed writes, restore the complete draft after closing and reload latest', async () => {
  const { file, open, edit, initial } = fixture();
  const session = open();
  file.failures++;
  await assert.rejects(edit(session, 0, 'A\n', 'C'), /disk/);
  assert.equal(file.text, initial);
  assert.equal(session.text, initial.replace('A', 'C'));
  await edit(session, 0, 'A\n', 'C');
  assert.equal(session.failed, false);
  file.text = initial + 'external';
  await assert.rejects(edit(session, 1, 'B', 'draft'), /conflict/);
  assert.equal(session.conflict, true);
  session.close();
  const recovered = open();
  assert.equal(recovered.conflict, true);
  assert.equal(recovered.text, initial.replace('A', 'C').replace('B', 'draft'));
  assert.equal(await recovered.refresh(), false);
  assert.equal(await recovered.refresh(true), true);
  assert.equal(recovered.text, initial + 'external');
  assert.equal(file.writes, 1);
});

test('너비 · failed layout retry, no duplicate writes, metadata restoration and undo', async () => {
  const { file, open } = fixture();
  const session = open();
  await session.apply({ ...session.frame, layout: { mode: 'scroll', rows: [[25, 75]] } }, '배치');
  file.layoutErrors++;
  await session.persist();
  assert.equal(session.layoutFailed, true);
  await session.persist();
  await session.persist();
  assert.equal(session.layoutFailed, false);
  assert.equal(file.layouts, 1);
  assert.deepEqual(open().frame.layout, { mode: 'scroll', rows: [[25, 75]] });
  await session.replay(true);
  assert.deepEqual(session.frame.layout, { mode: 'fit', rows: [[50, 50]] });
  assert.equal(file.writes, 0);
});

test('동기화 · a slow read must not roll back a local commit', async () => {
  const path = 'MI/노트/합성.md';
  let resume!: (text: string) => void;
  let started!: () => void;
  const reading = new Promise<void>(resolve => { started = resolve; });
  const data = {
    notes: new Map(), state: () => null,
    read: () => new Promise<string>(resolve => { resume = resolve; started(); }),
    commit: async (_: string, writes: Write[]) => {
      assert.deepEqual(writes, [{ path, expected: 'A', text: 'B' }]);
    },
  } as unknown as Data;
  const session = new ColumnSession(data, path, 'A', () => {});
  const pending = session.refresh();
  await reading;
  await session.commit(0, '노트 편집', [{ path, expected: 'A', text: 'B' }]);
  resume('A');
  assert.equal(await pending, false);
  assert.equal(session.text, 'B');
  assert.equal(await session.settled(true), true);
});

test('WP25-6 노트별 저장과 취소 · 두 단과 직전 입력', async () => {
  const {file,open,edit} = fixture();
  const session = open();
  await edit(session,0,'A\n','A 입력\n');
  const before = file.text, after = before.replace('A 입력','C 입력').replace('B','D');
  await session.replace(before,after);
  assert.equal(file.text,after);
  assert.equal(file.writes,2);
  await assert.rejects(session.replace(before,after));
  await session.replay(true);
  assert.equal(file.text,before);
  await session.replay(false);
  assert.equal(file.text,after);
});

function movingNote() {
  const id = 'N-0123', path = 'MI/노트/A.md', next = 'MI/노트/새/A.md';
  const initial = '---\nmi_type: note\nmi_id: '+id+'\n---\n본문';
  const files = new Map([[path,initial]]);
  const notes = new Map([[id,{id,path}]]);
  const data = {
    notes, state: (_:string,fallback:unknown)=>fallback,
    read: async (p:string)=>files.get(p) ?? null,
    commit: async (_:string,[w]:{path:string;text:string;expected:string}[])=>{
      assert.equal(files.get(w.path),w.expected);
      files.set(w.path,w.text);
    },
  } as unknown as Data;
  const session = new ColumnSession(data,path,initial,()=>{});
  const edit = () => session.commit(0,'edit',[{path,expected:'본문',text:'본문 입력'}]);
  return {data,session,edit,notes,files,id,path,next,initial};
}

import { EditorSave } from '../src/editor/save';
import { Drafts } from '../src/data/drafts';

test('a draft whose late save arrives after reopening is no longer a conflict', async () => {
  const {data,files,path,initial} = movingNote();
  const local = new Map<string,unknown>();
  const drafts = data.drafts = new Drafts({enqueueState:async(run:()=>Promise<void>)=>run(),
    updateInternal:async()=>{}} as never,assert.fail,{
    loadLocalStorage:key=>local.get(key),saveLocalStorage:(key,value)=>local.set(key,value),
  });
  const typed = initial+' 늦게';
  const slot = drafts.open(path,'N-0123');
  slot.update({before:'앞선 글',text:typed},'pending');
  slot.retire();
  const session = new ColumnSession(data,path,initial,()=>{});
  assert.equal(session.conflict,true);
  assert.equal(await session.refresh(),false);
  assert.equal(session.text,typed);
  files.set(path,typed);
  assert.equal(await session.refresh(),true);
  assert.equal(session.conflict,false);
  assert.equal(session.text,typed);
  assert.equal([...drafts.states].filter(item=>item.draft).length,0);
});

test('a draft cut off after its own write reached the file goes on, and a foreign text still asks', async () => {
  const {data,files,path,initial} = movingNote();
  const local = new Map<string,unknown>();
  const store = {loadLocalStorage:(key:string)=>local.get(key),saveLocalStorage:(key:string,value:unknown)=>{local.set(key,value);}};
  const open = () => new Drafts({enqueueState:async(run:()=>Promise<void>)=>run(),updateInternal:async()=>{},
    read:async()=>null} as never,()=>{},store as never);
  data.drafts = open();
  const first = initial+' 하나', typed = initial+' 하나 둘';
  const commit = data.commit.bind(data);
  let reached!:()=>void;
  const written = new Promise<void>(done=>{reached=done;});
  data.commit = async()=>{files.set(path,first);reached();await new Promise(()=>{});};
  const cut = new ColumnSession(data,path,initial,()=>{});
  const id = cut.frame.ids[0];
  const body = cut.frame.columns.parts[0];
  cut.input(id,{before:body,text:body+' 하나'},'pending');
  void cut.commit(id,'노트 편집',[{path,text:body+' 하나',expected:body}]);
  await written;
  cut.input(id,{before:body,text:body+' 하나 둘'},'saving');
  const left = structuredClone(local.get('mi-planner.pending-drafts'));
  for (const foreign of [false,true]) {
    local.set('mi-planner.pending-drafts',structuredClone(left));
    files.set(path,foreign ? initial+' 남의 글' : first);
    data.commit = commit;
    data.drafts = open();
    await data.drafts.load();
    const next = new ColumnSession(data,path,files.get(path)!,()=>{});
    assert.equal(next.conflict,foreign);
    assert.equal(next.text,typed);
    await next.drain();
    assert.equal(files.get(path),foreign ? initial+' 남의 글' : typed);
  }
});

test('a draft cut off before its save goes on to the file without a question', async () => {
  for (const broken of [false,true]) {
    const {data,files,path,initial} = movingNote();
    const local = new Map<string,unknown>();
    const drafts = data.drafts = new Drafts({enqueueState:async(run:()=>Promise<void>)=>run(),
      updateInternal:async()=>{}} as never,()=>{},{
      loadLocalStorage:key=>local.get(key),saveLocalStorage:(key,value)=>local.set(key,value),
    });
    const typed = initial+' 꺼지기 전';
    const slot = drafts.open(path,'N-0123');
    slot.update({before:initial,text:typed},'pending');
    slot.retire();
    if (broken) data.commit = async()=>{throw Error('disk')};
    const session = new ColumnSession(data,path,initial,()=>{});
    assert.equal(session.conflict,false);
    assert.equal(session.text,typed);
    assert.equal([...drafts.states].filter(item=>item.draft).length,1);
    await session.drain();
    assert.equal(session.conflict,broken);
    assert.equal(session.text,typed);
    assert.equal(files.get(path),broken ? initial : typed);
    assert.equal([...drafts.states].filter(item=>item.draft).length,broken ? 1 : 0);
  }
});

test('rename during autosave follows the ID through a missing acknowledgement and more typing', async () => {
  const {data,notes,files,id,path,initial} = movingNote();
  const next = 'MI/노트/'+'새/이름.md'.normalize('NFD');
  const local = new Map<string,unknown>();
  const drafts = data.drafts = new Drafts({enqueueState:async(run:()=>Promise<void>)=>run(),
    updateInternal:async()=>{}} as never,assert.fail,{
    loadLocalStorage:key=>local.get(key),saveLocalStorage:(key,value)=>local.set(key,value),
  });
  const labels:string[] = [];
  drafts.changed = () => labels.push([...drafts.states][0]?.path ?? '');
  const session = new ColumnSession(data,path,initial,()=>{});
  const commit = data.commit;
  const save = new EditorSave({
    initial:'본문',read:async()=>session.frame.columns.parts[0],
    commit:(expected,text)=>session.commit(0,'노트 편집',[{path,expected,text}]),
    recover:(draft,state)=>session.input(0,draft,state!),status:()=>{},apply:()=>assert.fail(),
  });
  data.commit = async (label,writes) => {
    await commit(label,writes);
    if (writes[0].path !== path) return;
    files.set(next,files.get(path)!);
    files.delete(path);
    notes.delete(id);
    save.edit('본문 전 중');
    throw Error('moved before readback');
  };
  save.edit('본문 전');
  assert.equal(await save.flush(),false);
  notes.set(id,{id,path:next});
  assert.equal(session.path,next);
  const movedLabel = labels.at(-1);
  save.edit('본문 전 중 후');
  assert.ok(await save.close());
  assert.equal(movedLabel,next);
  assert.equal(files.get(next),initial+' 전 중 후');
  assert.equal(files.has(path),false);
  assert.deepEqual([...drafts.states],[]);
});

test('an outside edit during conflict resolution cannot discard newer input', async () => {
  const {session,edit,data,files,path,initial} = movingNote();
  files.set(path,initial+' 외부');
  await assert.rejects(edit());
  const read=data.read;
  let reads=0;
  data.read=async file=>{
    if (++reads===2) session.input(0,{before:'본문',text:'본문 마지막'},'pending');
    return read(file);
  };
  await assert.rejects(session.resolve('outside'));
  assert.equal(session.text,initial+' 마지막');
  assert.equal(files.get(path),initial+' 외부');
});

test('a second pane cannot undo text it has not seen after an outside edit',async()=>{
  const {data,session,files,path,initial}=movingNote();
  const second=new ColumnSession(data,path,initial,()=>{});
  await session.commit(0,'노트 편집',[{path,expected:'본문',text:'첫 창'}]);
  await assert.rejects(second.commit(0,'노트 편집',[{path,expected:'본문',text:'둘째 창'}]));
  assert.equal(second.text,initial.replace('본문','둘째 창'));
  files.set(path,initial+' 외부');
  files.set(path,initial+' 새 외부');
  await assert.rejects(session.replay(true));
  assert.equal(files.get(path),initial+' 새 외부');
  assert.equal(session.text,initial.replace('본문','첫 창'));
  assert.equal(second.text,initial.replace('본문','둘째 창'));
});

test('queued retry after rename never writes another cell over unacknowledged text',async()=>{
  const {data,id,path,notes,next,files,initial}=movingNote();
  const before=initial+'\n<!-- column -->\n오른쪽';
  files.set(path,before);
  const session=new ColumnSession(data,path,before,()=>{});
  const commit=data.commit;
  data.commit=async(label,writes)=>{
    await commit(label,writes);
    if(writes[0].path===path) {
      files.set(next,files.get(path)!);
      files.delete(path);
      notes.delete(id);
      throw Error('moved');
    }
  };
  await assert.rejects(session.commit(1,'노트 편집',[{path,expected:'오른쪽',text:'오른쪽 입력'}]));
  notes.set(id,{id,path:next});
  const left=session.commit(0,'노트 편집',[{path,expected:'본문\n',text:'왼쪽 입력\n'}]);
  await assert.rejects(left,/이동한 노트/);
  assert.ok(files.get(next)!.endsWith('오른쪽 입력'));
  await session.commit(1,'노트 편집',[{path,expected:'오른쪽',text:'오른쪽 입력'}]);
  await session.commit(0,'노트 편집',[{path,expected:'본문\n',text:'왼쪽 입력\n'}]);
  assert.equal(files.get(next),before.replace('본문','왼쪽 입력')+' 입력');
});

test('queued column save follows a moved ID even if the old name was reused',async()=>{
  const {edit,notes,files,id,path,next,initial}=movingNote();
  const save=edit();
  files.set(next,initial);
  files.set(path,initial.replace(id,'N-0999'));
  notes.set(id,{id,path:next});
  await save;
  assert.equal(files.get(next),initial+' 입력');
  assert.equal(files.get(path),initial.replace(id,'N-0999'));
});
test('a delete/create gap keeps the live draft and resumes at the new path',async()=>{
  const {session,edit,notes,files,id,path,next,initial}=movingNote();
  files.delete(path); notes.delete(id);
  await assert.rejects(edit());
  assert.equal(session.text,initial+' 입력');
  assert.equal(session.conflict,true);
  files.set(next,initial); notes.set(id,{id,path:next});
  await edit();
  assert.equal(files.get(next),initial+' 입력');
  assert.equal(files.has(path),false);
});
test('a moved note with different external content does not accept the local edit',async()=>{
  const {session,edit,notes,files,id,path,next,initial}=movingNote();
  files.delete(path);
  files.set(next,initial+' 외부'); notes.set(id,{id,path:next});
  await assert.rejects(edit());
  assert.equal(session.outside,initial+' 외부');
  assert.equal(files.get(next),initial+' 외부');
  assert.equal(session.text,initial+' 입력');
});

test('the retry itself follows a second rename and never writes to either replacement', async()=>{
  const {data,files,notes,id,initial,path,next,edit,session}=movingNote();
  const end='MI/노트/끝.md', commit=data.commit;
  const replacement=initial.replace(id,'N-0900');
  data.commit=async(label,writes)=>{
    const from=writes[0].path;
    if (from===end) return commit(label,writes);
    const to=from===path ? next : end;
    files.set(to,files.get(from)!);
    files.set(from,replacement);
    notes.set(id,{id,path:to});
    throw Error('renamed');
  };
  await edit();
  assert.equal(files.get(end),initial+' 입력');
  assert.equal(files.get(path),replacement);
  assert.equal(files.get(next),replacement);
  assert.equal(await session.replay(true),true);
  assert.equal(files.get(end),initial);
});

test('a rename after entering the write queue retries only at the same ID',async()=>{
  const {data,edit,notes,files,id,path,next,initial}=movingNote();
  const commit=data.commit;
  data.commit=async(label,writes)=>{
    if (writes[0].path===path) {
      notes.set(id,{id,path:next});
      files.delete(path); files.set(next,initial);
      throw Error('renamed');
    }
    await commit(label,writes);
  };
  await edit();
  assert.equal(files.get(next),initial+' 입력');
  assert.equal(files.has(path),false);
});

test('same body under a different ID cannot be adopted as a header update before indexing',async()=>{
  const {session,edit,files,id,path,initial}=movingNote();
  const replacement=initial.replace(id,'N-0999');
  files.set(path,replacement);
  await assert.rejects(edit());
  assert.equal(files.get(path),replacement);
  assert.equal(session.text,initial+' 입력');
  await assert.rejects(session.resolve('mine'));
  assert.equal(files.get(path),replacement);
});

test('a delayed notification read cannot resurrect our own pre-undo bytes',async()=>{
  const path='MI/노트/합성.md';
  let disk='원본', resume!:(text:string)=>void;
  const data={notes:new Map(),state:()=>null,
    read:()=>new Promise<string>(resolve=>{resume=resolve;}),
    commit:async(_:string,[write]:{expected:string;text:string}[])=>{
      assert.equal(write.expected,disk);
      disk=write.text;
    }} as unknown as Data;
  const session=new ColumnSession(data,path,disk,()=>{});
  await session.commit(0,'형광펜',[{path,expected:disk,text:'==원본=='}]);
  const old=disk, reading=session.refresh();
  while (!resume) await Promise.resolve();
  await session.replay(true);
  resume(old);
  assert.equal(await reading,false);
  assert.equal(session.text,disk);
  await session.commit(0,'입력',[{path,expected:disk,text:'원본 다음'}]);
  assert.equal(session.conflict,false);
});
