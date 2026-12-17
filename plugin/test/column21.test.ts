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
