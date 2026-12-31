// 0.8.20과 0.8.22(565bcdd0)에서 실패하는 시험. plugin/test/ 에 넣고 npm test 로 실행한다. 모든 글은 지어낸 것이다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readDocument, writeDocument } from '../src/core/markdown/serialize';
import { caret, runStructural } from '../src/editor/keys';
import { parseNoteTable, writeNoteTable, insertTableColumns, deleteTableColumns, toggleTableHeader } from '../src/core/markdown/excel/note-table-model.js';

const shown = (source: string) => readDocument(source).rows.map(row => row.type === 'line' ? row.text : row.src).join('\n');

for (const [name, source] of [
  ['머리말 바로 뒤', '---\nmi_id: N-1\n---\n---\n중요한 글\n---\n끝\n'],
  ['본문만 있을 때', '---\n중요한 글\n---\n끝\n'],
] as const) {
  test('문제 2: 가로줄 두 개 사이의 글이 편집기 줄에 있다 (' + name + ')', () => {
    // 편집기는 머리말을 뗀 본문을 readDocument 로 다시 읽는다.
    const body = source.replace(/^---\nmi_id: N-1\n---\n/, '');
    assert.match(shown(body), /중요한 글/);
    assert.equal(writeDocument(readDocument(body)), body);
  });
}

test('문제 4: 번호 목록에서 Enter를 눌러도 아래 줄이 이미 가진 번호는 그대로다', () => {
  const doc = readDocument('101. 회의실\n205. 창고\n310. 사무실\n');
  runStructural('enter', doc, caret(0, 3));
  const text = writeDocument(doc);
  assert.match(text, /^205\. 창고$/m);
  assert.match(text, /^310\. 사무실$/m);
});

const wide = '| 이름 | 값 |\n| --- | --- |\n| 가 | 1 | 넘친메모 |\n| 나 | 2 |';
for (const [name, run] of [
  ['열 삽입', (t: any) => insertTableColumns(t, 1)],
  ['다른 열 삭제', (t: any) => deleteTableColumns(t, 0)],
] as const) {
  test('문제 9: 머리글보다 많은 칸의 글이 남는다 (' + name + ')', () => {
    const table = parseNoteTable(wide)!;
    run(table);
    assert.match(writeNoteTable(table), /넘친메모/);
  });
}
test('문제 9: 머리글보다 많은 칸의 글이 남는다 (머리글 켜기)', () => {
  const table = parseNoteTable('|  |  |\n| --- | --- |\n| 가 | 1 | 넘친메모 |')!;
  toggleTableHeader(table);
  assert.match(writeNoteTable(table), /넘친메모/);
});
