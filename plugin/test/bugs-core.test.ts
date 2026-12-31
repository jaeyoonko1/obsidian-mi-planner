import test from 'node:test';
import assert from 'node:assert/strict';
import { joinBlocks, segment } from '../src/core/markdown/blocks';
import { readDocument, writeDocument } from '../src/core/markdown/serialize';
import { joinColumns, splitColumns } from '../src/core/markdown/columns';
import { codeBody, replaceCode } from '../src/core/markdown/fence';
import { findBody, replaceBody } from '../src/core/markdown/bodyFind';
import { setNoteIssue } from '../src/core/noteIssue';
import { appendLines, linkedText, joinDocument, splitDocument, taskLines } from '../src/core/journal/link';
import { takeLinks, addIssueLink, rewriteLinks } from '../src/core/journal/sync';
import { parseTaskTokens } from '../src/core/journal/promote';
import type { Issue } from '../src/contract';
import { parseKanban, serializeKanban } from '../src/core/kanban';
import { parseFilters, parseQuery, runQuery, serializeFilters } from '../src/core/query';
import { parseJournalRef } from '../src/core/journal/view';
import { parseBoard } from '../src/core/structure/boards';
import { buildTree } from '../src/core/structure/tree';
import { planMove } from '../src/core/structure/move';
import { isoWeek, todayInSeoul } from '../src/core/dates';
import { moveLine } from '../src/core/markdown/columnLayout';

test('seed 83d: unchanged Markdown round trips byte for byte', () => {
  let state = 0x83d;
  const pick = (items: string[]) => items[(state = (Math.imul(state, 1664525) + 1013904223) >>> 0) % items.length];
  const rows = ['','\t','  ','\t+ [X] 글  [[T-0001]]  ','  1) 하위','> [!info]- 제목','> 말',
    '~~~js','~~~','    ~~~','<!--','-->','<!-- column -->','<!-- row -->','<div>','</div>',
    '| 가 | 나 |','| --- | --- |','---','# 제목','일반  ','\t글', '***', '%%', '...'];
  for (let n = 0; n < 200; n++) {
    let text = pick(['','\ufeff','\ufeff---\r\nname: "a: b"\r\nextra: |\r\n  a\r\nlist:\r\n  - x\r\n---\r\n']);
    for (let i = 0; i < 12; i++) text += pick(rows) + pick(['\r','\n','\r\n']);
    text += pick(rows);
    assert.equal(joinBlocks(segment(text)), text);
    assert.equal(joinColumns(splitColumns(text)), text);
    assert.equal(writeDocument(readDocument(text)), text);
    assert.equal(joinDocument(splitDocument(text)), text);
  }
});

test('unlink keeps the YAML comment and unknown fields', () => {
  const text = '\ufeff---\r\nmi_issue: "T-0001"  # 참고: 유지\r\nextra: |\r\n  a: b\r\n---\r\n본문';
  assert.equal(setNoteIssue(text, ''), text.replace('mi_issue: "T-0001"  ', ''));
});

test('pasting a closing fence keeps the rest inside the code block', () => {
  const doc = readDocument('~~~ts\r\nold\r\nkeep\r\n~~~  ');
  const row = doc.rows[0];
  assert.ok(row.type === 'raw');
  replaceCode(row, codeBody(row)!, 0, 3, '~~~\n- [ ] 예시 [[T-0001]]');
  const saved = writeDocument(doc);
  const rows = readDocument(saved).rows;
  assert.equal(rows.length, 1);
  assert.equal(codeBody(rows[0])?.text, '~~~\n- [ ] 예시 [[T-0001]]\nkeep');
});

test('empty code no-op preserves adjacent fences', () => {
  const text = '~~~ts\r\n~~~';
  const doc = readDocument(text);
  const row = doc.rows[0];
  assert.ok(row.type === 'raw');
  replaceCode(row, codeBody(row)!, 0, 0, '');
  assert.equal(writeDocument(doc), text);
});

const issue = { id: 'T-0001', title: '작업', status: 'todo', mark: '' } as Issue;

test('moving a task keeps the complete nested fenced block', () => {
  const text = '- [ ] 작업 [[T-0001]]\n  ~~~\n내용\n  ~~~\n';
  const src = splitDocument(text + '다음');
  const dest = splitDocument('');
  addIssueLink(dest, issue, takeLinks(src, issue, false));
  assert.equal(joinDocument(dest), text);
  assert.equal(joinDocument(src), '다음');
});

test('renaming a linked issue keeps tabs and hard breaks', () => {
  const text = '\t+ [ ]\t작업\t  [[T-0001]]  \r\n';
  const doc = splitDocument(text);
  rewriteLinks(doc, {...issue, title:'수정'}, '작업');
  assert.equal(joinDocument(doc), text.replace('작업','수정'));
});

test('promotion preserves the title spacing around non-token words', () => {
  assert.equal(parseTaskTokens('비교  A\tB ~내일', '2026-12-31').title, '비교  A\tB');
});

test('promotion retains original task spacing and trailing Markdown break', () => {
  const task = taskLines(splitDocument('+ [ ]\t작업  ').lines).get(0)!;
  assert.equal(linkedText(task, issue), '+ [ ]\t작업 [[T-0001]]  ');
});

test('append refuses to hide moved text inside unfinished raw blocks', () => {
  for (const source of ['~~~md\nexample', '<!--\nexample', '<pre>\n\nexample']) {
    const doc = splitDocument(source);
    assert.throws(() => appendLines(doc, [{text:'- [ ] 작업 [[T-0001]]', end:''}]), /일지/);
    assert.equal(joinDocument(doc), source);
  }
});

test('task appended after HTML remains linked', () => {
  const doc = splitDocument('<div>합성</div>');
  addIssueLink(doc, issue, []);
  assert.equal([...taskLines(doc.lines).values()][0]?.id, issue.id);
});

test('find and replace leaves multi-line HTML comments untouched', () => {
  const source = '글 <!-- 시작\n예시\n끝 -->\n예시';
  assert.equal(replaceBody(source, findBody(source, '예시', true), '수정'), '글 <!-- 시작\n예시\n끝 -->\n수정');
});

test('an unclosed comment marker in prose does not lock the rest of the note', () => {
  for (const text of ['글 <!-- 시작\n둘째\n\n- [ ] 할 일', '글 <!-- 시작\n\n끝 --> 셋째']) {
    const doc = readDocument(text);
    assert.ok(doc.rows.every(row => row.type !== 'raw'));
    assert.equal(writeDocument(doc), text);
  }
});

test('kanban round trip retains extension data', () => {
  const base = parseKanban(null);
  assert.ok(base.ok);
  const parsed = parseKanban(JSON.stringify({...base.value,extra:{order:2}}));
  assert.ok(parsed.ok);
  const saved = serializeKanban({...parsed.value,lane:'priority'});
  assert.ok(saved.ok);
  assert.deepEqual(JSON.parse(saved.value).extra, {order:2});
});

test('saving filters retains unedited entry data', () => {
  const parsed = parseFilters(JSON.stringify({v:1,filters:[{id:'one',name:'예시',query:'',extra:{color:'blue'}}]}));
  assert.ok(parsed.ok);
  const saved = serializeFilters(parsed.value);
  assert.ok(saved.ok);
  assert.deepEqual(JSON.parse(saved.value).filters[0].extra, {color:'blue'});
});

test('journal reference does not silently ignore a different trailing day', () => {
  assert.equal(parseJournalRef('day:2026-12-31:2027-01-01'), null);
});

test('append after HTML keeps physical indices aligned for the next sync', () => {
  const doc = splitDocument('<div>합성</div>');
  addIssueLink(doc, issue, []);
  rewriteLinks(doc, {...issue, status:'done'});
  assert.equal(joinDocument(doc), '<div>합성</div>\n\n- [x] 작업 [[T-0001]]\n');
});

test('scheduling an external multiline title cannot inject another linked task', () => {
  const doc = splitDocument('본문');
  assert.throws(() => addIssueLink(doc, {...issue, title:'작업\n- [ ] 다른 작업'}, []), /제목/);
  assert.equal(joinDocument(doc), '본문');
});

test('unrelated board edits preserve unknown placement and board data', () => {
  const file = {name:'기존', extra:42, placements:{'T-0001':{order:0,parent:'',color:'blue'}}};
  const board = parseBoard(JSON.stringify(file), 'default');
  assert.deepEqual({...board,name:'새 이름'}, {...file,name:'새 이름'});
});

test('saved filters preserve file-level data on round trip', () => {
  const parsed = parseFilters('{"v":1,"filters":[],"extra":42}');
  assert.ok(parsed.ok);
  const saved = serializeFilters(parsed.value);
  assert.ok(saved.ok);
  assert.equal(JSON.parse(saved.value).extra,42);
});

test('yearless February 29 selects the nearest valid leap day', () => {
  assert.equal(parseTaskTokens('작업 ~2/29','2026-12-31').due,'2028-02-29');
  assert.equal(parseTaskTokens('작업 ~2/29','2026-01-01').due,'2024-02-29');
  assert.throws(() => parseTaskTokens('작업 ~2/30','2026-01-01'), /날짜/);
});

test('Seoul New Year and leap day preserve query and ISO week boundaries', () => {
  const nowMs = Date.parse('2026-12-31T15:00:00Z');
  assert.equal(todayInSeoul(nowMs-1), '2026-12-31');
  assert.equal(todayInSeoul(nowMs), '2027-01-01');
  assert.deepEqual(isoWeek('2027-01-01'), {year:2026,week:53,monday:'2026-12-28',sunday:'2027-01-03'});
  const q = parseQuery('due = startOfWeek() AND created = 2027-01-01 AND updated = 2024-02-29');
  assert.ok(q.ok);
  const row = {issue:{...issue,due:'2026-12-28',created:'2026-12-31T15:00:00Z',updated:'2024-02-28T15:00:00Z'},projectId:'',projectName:''};
  assert.deepEqual(runQuery([row],q.value,{me:'',nowMs}),[row]);
});

test('structure cycles and duplicate IDs are refused without changing placement', () => {
  const tree = buildTree([{...issue,parent:'',order:0},{...issue,id:'T-0002',parent:issue.id,order:1}]);
  assert.throws(()=>planMove(tree,issue.id,'T-0002','inside'),/하위/);
  assert.equal(tree.placement.get(issue.id)?.parent,'');
  assert.throws(()=>parseBoard(JSON.stringify({name:'예시',scope:'personal',issueIds:[issue.id,issue.id],placements:{}}),'sample'),/중복/);
});

test('moving a line into an unfinished final column cannot swallow it', () => {
  for (const end of ['~~~ts\nexample','<!-- open']) {
    const text = '이동\n<!-- column -->\n' + end;
    const columns = splitColumns(text);
    assert.equal(moveLine(columns,0,0,1), null);
    assert.equal(joinColumns(columns),text);
  }
});

test('journal sync skips task examples inside raw HTML across blank lines', () => {
  for (const tag of ['pre','script','style','textarea']) {
    const text = '<' + tag + '>\n\n- [ ] 작업 [[T-0001]]\n</' + tag + '>\n';
    const task = '- [ ] 작업 [[T-0001]]';
    const doc = splitDocument(text + task);
    rewriteLinks(doc, {...issue, status:'done'});
    assert.equal(joinDocument(doc), text + task.replace('[ ]','[x]'));
  }
});

test('journal sync ignores tasks in a comment after prose', () => {
  const text = '시작 <!-- 예시\n- [ ] 작업 [[T-0001]]\n-->\n';
  const doc = splitDocument(text + '- [ ] 작업 [[T-0001]]');
  rewriteLinks(doc, {...issue, status:'done'});
  assert.equal(joinDocument(doc), text + '- [x] 작업 [[T-0001]]');
});

test('a task move cannot split a child comment or move its sibling', () => {
  const text = '- [ ] 작업 [[T-0001]]\r\n  <!--\r\n내용\r\n  -->\r\n';
  const doc = splitDocument(text + '- 다음');
  const dest = splitDocument('기존');
  addIssueLink(dest,issue,takeLinks(doc,issue,false));
  assert.equal(joinDocument(doc), '- 다음');
  assert.equal(joinDocument(dest), '기존\n' + text);
});

test('the prose before a multiline comment stays editable', () => {
  const text = '글 <!-- 시작\n숨김\n-->\n뒤';
  const doc = readDocument(text);
  assert.equal(doc.rows[0].type, 'line');
  assert.equal(writeDocument(doc), text);
});

test('moving a task keeps raw preformatted text together', () => {
  const text = '- [ ] 작업 [[T-0001]]\n  <pre>\n\n예시\n  </pre>\n';
  const src = splitDocument(text + '다음');
  const dest = splitDocument('');
  addIssueLink(dest, issue, takeLinks(src, issue, false));
  assert.equal(joinDocument(dest), text);
  assert.equal(joinDocument(src), '다음');
});
