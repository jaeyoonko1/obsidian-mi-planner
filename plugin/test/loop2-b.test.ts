import test from 'node:test';
import assert from 'node:assert/strict';
import { readDocument, writeDocument, physicalIndex } from '../src/core/markdown/serialize';
import { caret, runStructural, removeSelection } from '../src/editor/keys';
import { findBody } from '../src/core/markdown/bodyFind';
import { foldPlan } from '../src/editor/fold';
import { closeMarkup } from '../src/editor/lineEditor/typing';
import { emptyStyle, serializeInline } from '../src/core/markdown/inline';
import { completionMarkup } from '../src/editor/lineEditor/markup';
import { linkCandidates } from '../src/editor/links';
import { codeBody } from '../src/core/markdown/fence';
import type { Context } from '../src/contract';

test('nested counters restart, resume and change only in the edited list', () => {
  const doc = readDocument('7. one\n8. two\n9. a\n10. b\n11. c\n\n9) other\n9) untouched');
  for (const i of [2,3,4]) runStructural('indent',doc,caret(i));
  runStructural('outdent',doc,caret(4));
  assert.equal(writeDocument(doc),'7. one\n8. two\n\t1. a\n\t2. b\n9. c\n\n9) other\n9) untouched');
  runStructural('enter',doc,caret(0,3));
  assert.equal(writeDocument(doc),'7. one\n8. \n9. two\n\t1. a\n\t2. b\n10. c\n\n9) other\n9) untouched');
});

test('inserting before a sibling and moving the first item keep the original counter', () => {
  const doc = readDocument('7. one\n8. two\n9. three');
  runStructural('enter',doc,caret(1));
  assert.equal(writeDocument(doc),'7. one\n8. \n9. two\n10. three');
  const reordered = readDocument('7. one\n8. two\n9. three');
  runStructural('up',reordered,caret(1));
  assert.equal(writeDocument(reordered),'7. two\n8. one\n9. three');
});

test('an empty nested todo exits without a stray bullet', () => {
  const doc = readDocument('- [ ] parent\n  - [ ] child\n  - [ ] ');
  runStructural('enter',doc,caret(2));
  assert.equal(writeDocument(doc),'- [ ] parent\n  - [ ] child\n');
});

test('deleting across atomic blocks preserves both text boundaries and no issue chips', () => {
  const doc = readDocument('abc\n***\n![[a.png]]\n~~~ js\nx\n~~~\n<div>html</div>\n\n- [ ] linked [[T-0123]]\ndef');
  assert.deepEqual(removeSelection(doc,{start:caret(0,1).start,end:caret(doc.rows.length-1,2).end}),caret(0,1).start);
  assert.equal(writeDocument(doc),'af');
});

test('a mixed deletion keeps unselected code inside both fences', () => {
  const doc = readDocument('~~~js\nabc\n~~~\n***\n~~~ts\ndef\n~~~');
  removeSelection(doc,{start:caret(0,1).start,end:caret(2,2).end});
  assert.equal(writeDocument(doc),'~~~js\na\n~~~\n\n~~~ts\nf\n~~~');
});

test('quote gaps are local, invisible and counted on disk', () => {
  const doc = readDocument('> untouched\r\nold\r\n> edited\r\ntext');
  const row = doc.rows[3];
  assert.ok(row.type === 'line');
  row.text += '!';
  assert.equal(writeDocument(doc),'> untouched\r\nold\r\n> edited\r\n\r\ntext!');
  const again = readDocument(writeDocument(doc));
  assert.equal(again.rows.length,4);
  assert.equal(physicalIndex(again.rows,3),4);
  const saved = writeDocument(again);
  const hit = findBody(saved,'text',true)[0];
  assert.equal(saved.slice(hit.from,hit.to),'text');
  assert.equal(hit.line,5);
  assert.equal(writeDocument(again),writeDocument(doc));
});

test('typed closing marks, including underscores outside words', () => {
  for (const [source,expected] of [['==글==','==글=='],['_글_','*글*'],['a_b_c_','a_b_c_']]) {
    const chars = source.split('').map(ch=>({ch,style:emptyStyle}));
    closeMarkup(chars,chars.length);
    assert.equal(serializeInline(chars),expected);
  }
});

test('Enter continues tasks once without inheriting completion or a link', () => {
  const doc = readDocument('- [x] task [[T-0123]]');
  runStructural('enter',doc,caret(0,4));
  assert.equal(writeDocument(doc),'- [x] task [[T-0123]]\n- [ ] ');
  runStructural('enter',doc,caret(1));
  assert.equal(writeDocument(doc),'- [x] task [[T-0123]]\n');
});

test('expanded native callout has foldable children after reload', () => {
  const doc = readDocument('> [!note]+ 접히는 영역\n> body\n> more\n\noutside');
  const plan = foldPlan(doc.rows,new Set([doc.rows[0].id]));
  assert.deepEqual(plan.map(r=>r.hidden),[false,true,true,false]);
});

test('note candidates show the folder once and keep the disambiguating target', () => {
  const path = 'MI/노트/Folder/Mixed.md';
  const data = {notes:new Map([['id',{title:'Mixed',path}]]),issues:new Map(),journals:new Map(),
    linkInfo:()=>({duplicate:true,title:'mixed',search:'mixed',recent:0})};
  const items = linkCandidates({data} as unknown as Context,'');
  assert.equal(items[0].target,'MI/노트/Folder/Mixed');
  assert.match(completionMarkup(items,'list'),/<b>Mixed<\/b><span>MI\/노트\/Folder<\/span>/);
});

test('blocks with their own view never become an editable code block', () => {
  const code = (lang:string) => codeBody(readDocument('```' + lang + '\ntext\n```\n').rows[0]);
  for (const lang of ['mi-excel-table','mi-excel-chart','mermaid','dataviewjs']) assert.equal(code(lang), undefined, lang);
  assert.equal(code('js')!.text, 'text');
});
