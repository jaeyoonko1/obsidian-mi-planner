import test from 'node:test';
import assert from 'node:assert/strict';
import { pptShortcut, saveAsPath, cycleCase } from '../src/office/edit/commands';

const key = (code: string, modifiers: Partial<KeyboardEvent> = {}, editing = false, text = editing) =>
  pptShortcut({ code, ctrlKey: true, ...modifiers } as KeyboardEvent, editing, text);

test('physical keys match exact modifiers, including Korean layouts and IME', () => {
  assert.equal(key('KeyC', { key: 'ㅊ', shiftKey: true }), 'copyFormat');
  assert.equal(key('KeyC'), 'copy');
  assert.equal(key('KeyV', { shiftKey: true }, true), 'pasteFormat');
  assert.equal(key('KeyV', { altKey: true }), 'pasteSpecial');
  assert.equal(key('KeyV', { shiftKey: true, altKey: true }), undefined);
  assert.equal(key('KeyC', { metaKey: true }), undefined);
  assert.equal(key('KeyJ', { key: 'ㅓ' }, true), 'justify');
  assert.equal(key('KeyK', {}, true), 'link');
  assert.equal(key('KeyK'), undefined);
  assert.equal(key('KeyK', {shiftKey:true}, true), undefined);
  assert.equal(key('KeyM', {}, true), 'newSlide');
  assert.equal(key('KeyZ', {}, true), 'undo');
  assert.equal(key('KeyG', {}, true), undefined);
  assert.equal(key('KeyC', {}, true), undefined);
  assert.equal(key('KeyD', { shiftKey: true }), 'duplicateSlide');
  assert.equal(key('KeyM', { keyCode: 229 }), undefined);
  assert.equal(key('KeyM', { isComposing: true }), undefined);
  assert.equal(key('F5', { ctrlKey: false, shiftKey: true }), 'presentCurrent');
  assert.equal(key('F5'), undefined);
});

test('shape and view commands cannot leak into a text edit', () => {
  for (const [code, modifiers, action] of [
    ['KeyG', {}, 'group'], ['KeyG', {shiftKey:true}, 'ungroup'],
    ['ArrowLeft', {ctrlKey:false,altKey:true}, 'rotateLeft'],
    ['ArrowRight', {ctrlKey:false,altKey:true}, 'rotateRight'],
    ['F9', {ctrlKey:false,altKey:true}, 'guides'], ['F10', {ctrlKey:false,altKey:true}, 'selectionPane'],
    ['KeyD', {shiftKey:true}, 'duplicateSlide'],
  ] as const) {
    assert.equal(key(code,modifiers), action);
    assert.equal(key(code,modifiers,true), undefined);
  }
  assert.equal(key('KeyO',{altKey:true},true), 'fit');
  assert.equal(key('F5',{ctrlKey:false,shiftKey:true},true), 'presentCurrent');
  assert.equal(key('ArrowUp'), undefined);
  assert.equal(key('KeyJ', {shiftKey:true}), undefined);
  assert.equal(key('KeyK', {altKey:true}), undefined);
});

test('brackets and equals distinguish formatting, order and zoom', () => {
  assert.equal(key('BracketRight'), 'grow');
  assert.equal(key('BracketRight', { shiftKey: true }), 'forward');
  assert.equal(key('Period', { shiftKey: true }, true), 'grow');
  assert.equal(key('Equal', {}, true), 'subscript');
  assert.equal(key('Equal', { shiftKey: true }, false, true), 'superscript');
  assert.equal(key('Equal', { shiftKey: true }), 'zoomIn');
  assert.equal(key('NumpadAdd', {}, false, true), 'zoomIn');
});

test('Save As accepts a leaf name only, preserving the original folder', () => {
  assert.equal(saveAsPath('작업/a.pptx', '초안'), '작업/초안.pptx');
  assert.equal(saveAsPath('a.pptx', '새 파일.PPTX'), '새 파일.PPTX');
  for (const name of ['../b', 'x\\y', 'C:stream', '.pptx', '..', 'aux', 'A.PPTX', 'a.', '']) {
    assert.equal(saveAsPath('a.pptx', name), null, name);
  }
});

test('case cycling leaves Korean text and punctuation alone', () => {
  assert.equal(cycleCase('abc test 7 한글'), 'Abc Test 7 한글');
  assert.equal(cycleCase('Abc Test 7 한글'), 'ABC TEST 7 한글');
  assert.equal(cycleCase('ABC TEST 7 한글'), 'abc test 7 한글');
});
