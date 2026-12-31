import assert from 'node:assert/strict';
import test from 'node:test';
import { readDocument, writeDocument } from '../src/core/markdown/serialize';
import { caret, emptyWorkspace, keyAction, runStructural, searchKey, type EditorSelection, type KeyAction } from '../src/editor/keys';
import { foldPlan } from '../src/editor/fold';

function run(source: string, action: KeyAction, selection: EditorSelection, folded?: Set<number>) {
  const doc = readDocument(source);
  const range = runStructural(action, doc, selection, folded);
  return { range, text: writeDocument(doc) };
}

test('manual numbers survive indent and move, sequential numbers follow Enter', () => {
  const manual = '101. 가\n205. 나\n310. 다';
  assert.equal(run(manual,'indent',caret(1)).text,'101. 가\n\t205. 나\n310. 다');
  assert.equal(run(manual,'down',caret(0)).text,'205. 나\n101. 가\n310. 다');
  assert.equal(run('4. 가\n5. 나','enter',caret(0,1)).text,'4. 가\n5. \n6. 나');
});

test('Tab leaves quotes editable on reopen', () => {
  const text = run('앞\n> 인용','indent',caret(1)).text;
  assert.equal(readDocument(text).rows[1].type,'line');
  assert.equal(text,'앞\n> 인용');
});

test('Tab shifts the complete subtree and preserves the selection', () => {
  const source = '- 먼저\r\n- 다음\n  - 하위\r\n- 끝';
  const selection = caret(1, 2);
  const indented = run(source, 'indent', selection);
  assert.deepEqual(indented, { range: selection, text: '- 먼저\r\n  - 다음\n    - 하위\r\n- 끝' });
  assert.equal(run(indented.text, 'outdent', selection).text, source);
  assert.equal(run(source, 'indent', caret(0, 2)).text, source);
});

test('Enter at the end of a folded line continues after the fold', () => {
  const enter = (source: string, index: number) => {
    const doc = readDocument(source);
    const folded = new Set([doc.rows[index].id]);
    const range = runStructural('enter', doc, caret(index, 99), folded);
    return { row: range.start.index, hidden: foldPlan(doc.rows, folded)[range.start.index].hidden, text: writeDocument(doc) };
  };
  assert.deepEqual(enter('- 제목\n  - 하위', 0), { row: 2, hidden: false, text: '- 제목\n  - 하위\n- ' });
  assert.deepEqual(enter('- 제목\n  - 하위\n- 끝\n', 0), { row: 2, hidden: false, text: '- 제목\n  - 하위\n- \n- 끝\n' });
  assert.deepEqual(enter('## 제목\n본문\n### 소제목\n내용', 0),
    { row: 4, hidden: false, text: '## 제목\n본문\n### 소제목\n내용\n## ' });
  assert.deepEqual(enter('## 제목\n본문\n# 다음\n', 0), { row: 2, hidden: false, text: '## 제목\n본문\n## \n# 다음\n' });
});

test('Enter splits formatting and retains list depth, while new rows have no task link', () => {
  const split = run('  - [x] **앞뒤** [[T-0002]]\n', 'enter', caret(0, 1));
  assert.equal(split.text, '  - [x] **앞** [[T-0002]]\n  - **뒤**\n');
  assert.deepEqual(split.range, caret(1));
  assert.deepEqual(run('- 제목\n  - 하위', 'enter', caret(0, 2)),
    { text: '- 제목\n  - \n  - 하위', range: caret(1) });
  assert.equal(run('- 제목\n  - 하위', 'enter', caret(0)).text, '\n- 제목\n  - 하위');
  assert.equal(run('  - \n', 'enter', caret(0)).text, '- \n');
  assert.equal(run('- \n', 'enter', caret(0)).text, '\n');
});

test('Backspace peels mark, kind and depth, then merges; read-only blocks stop a merge', () => {
  let source = '앞\n  - [!] 뒤 [[T-0123]]';
  for (const expected of ['앞\n  - 뒤', '앞\n  뒤', '앞\n뒤', '앞뒤']) {
    source = run(source, 'backspace', caret(1)).text;
    assert.equal(source, expected);
  }
  assert.equal(run('> 잠금\n뒤', 'backspace', caret(1)).text, '> 잠금\n뒤');
});

test('Alt+arrows move same-depth siblings with children and keep final newline state', () => {
  const original = '- 하나\r\n  - 하위\n- 둘';
  const moved = run(original, 'down', caret(0, 2));
  assert.equal(moved.text, '- 둘\r\n- 하나\n  - 하위');
  assert.deepEqual(moved.range, caret(1, 2));
  assert.equal(run(moved.text, 'up', moved.range).text, original);
  assert.equal(run(original, 'down', caret(1)).text, original);
});

test('cycles all marks and toggles checkboxes', () => {
  let source = '샘플';
  for (const expected of ['- [ ] 샘플', '- [x] 샘플', '- [*] 샘플', '- [!] 샘플', '- 샘플']) {
    source = run(source, 'cycle', caret(0, 2)).text;
    assert.equal(source, expected);
  }
  assert.equal(run('- [x] 샘플', 'done', caret(0)).text, '- [ ] 샘플');
  assert.equal(run('- [ ] 샘플', 'done', caret(0)).text, '- [x] 샘플');
});

test('selected rows exclude the next row if the selection stops at its start', () => {
  const range = { start: { index: 0, offset: 1 }, end: { index: 2, offset: 0 }, backward: true };
  assert.equal(run('하나\n둘\n셋', 'bullet', range).text, '- 하나\n- 둘\n셋');
  assert.equal(run('하나\n둘\n셋', 'h2', range).text, '## 하나\n## 둘\n셋');
});

test('folded descendants are hidden and line bytes are unaffected', () => {
  const doc = readDocument('- 하나\n  - [" child\n    - 손자\n- 끝');
  const before = writeDocument(doc);
  const folded = new Set([doc.rows[0].id, doc.rows[1].id]);
  assert.deepEqual(foldPlan(doc.rows, folded), [
    { hidden: false, count: 2, closed: true },
    { hidden: true, count: 1, closed: true },
    { hidden: true, count: 0, closed: false },
    { hidden: false, count: 0, closed: false },
  ]);
  assert.equal(writeDocument(doc), before);
});

type Key = Parameters<typeof keyAction>[0];
const event = (key: string, modifiers: Partial<Key> = {}): Key => ({
  key, code: '', keyCode: 0, isComposing: false, shiftKey: false, ctrlKey: false,
  altKey: false, metaKey: false, ...modifiers,
});
const key = (name: string, modifiers?: Partial<Key>, enabled = true) => keyAction(event(name, modifiers), enabled);

test('Ctrl+Y and Korean KeyY redo except during IME composition', () => {
  assert.equal(key('y',{ctrlKey:true}),'redo');
  assert.equal(key('ㅛ',{ctrlKey:true,code:'KeyY'}),'redo');
  assert.equal(key('y',{ctrlKey:true,keyCode:229}),undefined);
  assert.equal(key('y',{ctrlKey:true,isComposing:true}),undefined);
});

test('WP25-3 팔레트 키 판정', () => {
  const ctrl = {ctrlKey:true};
  const space = event(' ', {...ctrl, code:'Space'});
  assert.notEqual(key(' ', space), 'clear');
  assert.equal(key('\\', {...ctrl, code:'Backslash'}), 'clear');
  assert.equal(key('n', {...ctrl, shiftKey:true}), 'clear');
  for (const e of [event('k', ctrl), event('K', {metaKey:true}), event('ㅏ', {...ctrl, code:'KeyK'}), space]) {
    assert.equal(searchKey(e), 'palette');
    for (const mods of [{altKey:true}, {shiftKey:true}, {isComposing:true}, {keyCode:229}])
      assert.equal(searchKey({...e,...mods}), undefined);
  }
  for (const e of [event(' '), event(' ', {metaKey:true}), event('k'), event('f', ctrl), event('p', ctrl)])
    assert.equal(searchKey(e), undefined);
});

test('WP25-3B 빈 리프와 실제 탭 구분', () => {
  assert.equal(emptyWorkspace([]), true);
  assert.equal(emptyWorkspace(['empty']), true);
  assert.equal(emptyWorkspace(['empty', 'markdown']), false);
  assert.equal(emptyWorkspace(['mi-note']), false);
});

test('IME, modifier precedence and approved shortcuts are mapped without a DOM', () => {
  assert.equal(key('Enter', { isComposing: true }), undefined);
  assert.equal(key('Tab', { keyCode: 229 }), undefined);
  assert.equal(key('1', { ctrlKey: true, altKey: true }), 'h1');
  assert.equal(key('0', { ctrlKey: true, altKey: true }), 'p');
  assert.equal(key('1', { altKey: true }), 'cycle');
  assert.equal(key('Enter', { ctrlKey: true, shiftKey: true }), 'promote');
  assert.equal(key('Enter', { ctrlKey: true }), 'done');
  assert.equal(key('T', { altKey: true, shiftKey: true }), 'time');
  assert.equal(key('D', { altKey: true, shiftKey: true }), 'date');
  assert.equal(key('Tab', { shiftKey: true }, false), 'outdent');
  assert.equal(key('.', { ctrlKey: true }, false), undefined);
});

test('marking prose with a trailing issue link immediately identifies the linked task', () => {
  const doc = readDocument('회신: 재측정 필요 [[T-1205]]');
  runStructural('cycle',doc,caret(0));
  assert.equal(writeDocument(doc),'- [ ] 회신: 재측정 필요 [[T-1205]]');
  const row = doc.rows[0];
  assert.ok(row.type === 'line');
  assert.equal(row.link,'T-1205');
  assert.equal(row.text,'회신: 재측정 필요');
});
