import assert from 'node:assert/strict';
import test from 'node:test';
import { joinBlocks, listTree, segment } from '../src/core/markdown/blocks';
import { findBody, replaceBody } from '../src/core/markdown/bodyFind';
import { joinColumns, rowsOf, splitColumns } from '../src/core/markdown/columns';
import { parseExcelTable, readExcelBlock } from '../src/core/markdown/excelBlock';
import { inlineToHtml, plainText, styledChars } from '../src/core/markdown/inline';
import { buildLine, parseLine } from '../src/core/markdown/lines';
import { safeHref, safeImagePath } from '../src/core/markdown/sanitize';
import { physicalIndex, readDocument, writeDocument } from '../src/core/markdown/serialize';
import { formatText } from '../src/editor/format';
import { imageMarkdown, moveImageRow, parseImage, removeImageRow } from '../src/editor/images';
import { isFindKey } from '../src/editor/keys';
import { withoutCopiedIssueLinks } from '../src/editor/paste';

const excelData = JSON.stringify({
  version: 1, id: 'table1', columns: ['left', 'right'],
  rows: [
    { id: 'row1', cells: [{ displayText: '측정값', value: null, colSpan: 2 }, null] },
    { id: 'row2', cells: [{ displayText: '3.45', value: { type: 'number', raw: '3.45' } }, null] },
  ],
});
const excel = '~~~mi-excel-table\r\n' + excelData + '\r\n~~~';
const frontmatter = '\ufeff---  \r\nmi_type: note\r\nmi_id: N-0003\r\n---\r\n';
const examples = [
  '', '\n', '\n \t \r\n\r', '본문', '본문\n', '본문\r\n다음\r둘\n', frontmatter, frontmatter + '본문',
  frontmatter + '\r\n' + excel + '\n', '+ [X] 완료  [[T-0192]]  \n\t* 자식\r\n2) 번호\r\n',
  '# 제목  \n##  소제목\n#### 미지원 제목\n\n', '> 인용\n> 둘째 줄\r\n', 'a | b\r\n-- | --\r\nc | d',
  '~~~text\n<!-- column -->\n~~~\nplain', '<!-- unclosed\nanything\r\n', '---\n~~~\nleft open',
  'A\n<!-- column -->\r\nB\n<!-- row -->\r\nC', '***\n\n___\n===\n', '![그림](files/synth.png){size=orig}',
  '  ==농도== \u2009*기울임*\r<mark style="background:#fff176">형광펜</mark>',
];

for (const [i, source] of examples.entries()) {
  test('preserves Markdown bytes for synthetic document ' + (i + 1), () => {
    assert.equal(joinBlocks(segment(source)), source);
    assert.equal(writeDocument(readDocument(source)), source);
  });
}

test('editing one row preserves source spelling, gaps, headers and read-only blocks', () => {
  const prefix = frontmatter + '\r\n+ [X] 그대로 [[T-0150]]  \r\n\t+ 하위\n\n';
  const suffix = '\r\n' + excel + '\n\n> 인용\r\n\n#### 끝';
  const document = readDocument(prefix + '편집' + suffix);
  const row = document.rows.find(line => line.type === 'line' && line.text === '편집');
  assert.equal(row?.type, 'line');
  if (row?.type === 'line') row.text = '수정';
  assert.equal(writeDocument(document), prefix + '수정' + suffix);
});

test('parses numbered lists, headings and four journal marks with links', () => {
  for (const mark of [' ', 'x', '*', '!']) {
    const text = '    - [' + mark + '] 표본 [[T-0018]]';
    const line = parseLine(text);
    assert.equal(line.depth, 2);
    assert.equal(line.mark, mark);
    assert.equal(line.link, 'T-0018');
    assert.equal(buildLine(line), text);
  }
  assert.equal(parseLine('## 시험').kind, 'h2');
  assert.equal(parseLine('17) 순번').number, 17);
  assert.equal(parseLine('문장 [[T-0018]]').link, '');
  const [item] = listTree('- [*] 먼저\n  2. 나중');
  assert.equal(item.mark, '*');
  assert.equal(item.kids[0].type, 'ol');
});

test('counts physical body lines through blanks, fenced blocks and frontmatter', () => {
  const source = frontmatter + '\r\n- 앞\r\n~~~text\r\n- 안\r\n~~~\r\n<!-- comment -->\n\n- [ ] 작업';
  const document = readDocument(source);
  assert.equal(physicalIndex(document.rows, document.rows.length - 1), 7);
});

test('splits columns outside fences and preserves mixed separators', () => {
  const source = '~~~\n<!-- column -->\n~~~\r\nx\n<!-- column -->\ry\r\n<!-- row -->\nlast';
  const layout = splitColumns(source);
  assert.deepEqual(rowsOf(layout.separators), [[0, 1], [2]]);
  assert.equal(joinColumns(layout), source);
  assert.equal(readDocument(source).rows[0].type, 'raw');
});

test('reads versioned Excel cells and rejects an overlapping merge without rewriting source', () => {
  const parsed = readExcelBlock(segment(excel).blocks[0])!;
  assert.equal(parsed.rows[0][0]?.displayText, '측정값');
  assert.equal(parsed.rows[0][0]?.colSpan, 2);
  assert.equal(parsed.rows[0].length, 1);
  const overlap = JSON.parse(excelData);
  overlap.rows[0].cells[1] = { displayText: '겹침', value: null };
  assert.equal(parseExcelTable(JSON.stringify(overlap)), null);
  assert.equal(parseExcelTable(excelData.replace('"version":1', '"version":2')), null);
});

test('supports old image widths and writes safe local Obsidian syntax', () => {
  assert.equal(parseImage('![샘플](files/a.png){size=small}')?.width, 240);
  assert.equal(parseImage('![샘플](files/a.png){size=orig}')?.width, 'orig');
  assert.equal(parseImage('![[MI/첨부/synth 1.png|480]]')?.width, 480);
  assert.equal(imageMarkdown('MI/첨부/synth 1.png', 2900), '![[MI/첨부/synth 1.png|2400]]');
  for (const path of ['/a.png', 'MI/../secret.png', 'MI/a.svg', 'https://e.invalid/r.png', 'MI/a.png|x']) {
    assert.equal(safeImagePath(path), false);
    assert.throws(() => imageMarkdown(path));
  }
});

test('font steps start at the rendered journal size and respect explicit sizes', () => {
  const larger = formatText('예시',0,2,'larger',16);
  assert.equal(styledChars(larger)[0].style.size,18);
  assert.equal(styledChars(formatText(larger,0,2,'larger',16))[0].style.size,22);
  assert.equal(styledChars(formatText('예시',0,2,'smaller',16))[0].style.size,15);
  assert.equal(styledChars(formatText('예시',0,2,'larger',13.5))[0].style.size,15);
  assert.equal(styledChars(formatText('예시',0,2,'larger',12.5))[0].style.size,15);
  assert.equal(styledChars(formatText('예시',0,2,'smaller',12.5))[0].style.size,11);
});

test('eight formats, selection-free whole-line fallback and nested runs', () => {
  const selected = ['bold', 'italic', 'underline', 'strike', 'highlight', 'color:#3b74e6', 'larger'];
  let line = '표본 [[Alpha]]';
  for (const action of selected) line = formatText(line, 0, 0, action);
  assert.equal(plainText(line), '표본 Alpha');
  assert.match(line, /==/);
  assert.match(line, /\[\[Alpha\]\]/);
  assert.deepEqual(styledChars(line)[0].style, {
    bold: true, italic: true, underline: true, strike: true,
    highlight: '#fff176', color: '#3b74e6', size: 15,
  });
  assert.equal(formatText(line, 0, 0, 'clear'), '표본 [[Alpha]]');
  line = formatText('**abcde**', 1, 4, 'italic');
  assert.equal(plainText(line), 'abcde');
  assert.equal(styledChars(line).map(char => Number(char.style.bold)).join(''), '11111');
  assert.equal(styledChars(line).map(char => Number(char.style.italic)).join(''), '01110');
});

test('exposes only allowed generated HTML and link targets', () => {
  for (const value of ['javascript:alert(1)', 'data:text/html,x', 'file:///test', 'https://e.invalid/\nfoo']) {
    assert.equal(safeHref(value), '');
  }
  assert.equal(safeHref('onenote:sample'), 'onenote:sample');
  const rendered = inlineToHtml('<img src="https://e.invalid/a.png" onerror=alert(1)>' +
    '<span style="color:#3b74e6;background-image:url(remote)">표시</span> [합성](https://e.invalid)');
  assert.doesNotMatch(rendered, /<img|<span style|href=/);
  assert.match(rendered, /&lt;img/);
  assert.match(rendered, /data-link="https:\/\/e.invalid"/);
});

test('pasted lines drop only issue ownership tails and preserve ordinary references', () => {
  assert.equal(withoutCopiedIssueLinks('- [ ] 제목 [[T-0001]]\r\n  + [*] 아래 [[T-0002]]\n- 글 [[T-0003]]'),
    '- [ ] 제목\r\n  + [*] 아래\n- 글 [[T-0003]]');
  assert.equal(withoutCopiedIssueLinks('- \\[ \\] 제목 \\[\\[T-0001\\]\\]'), '- \\[ \\] 제목');
});

test('WP25-2 한 행 삭제 · 같은 파일의 다른 임베드와 원문 바이트 보존', () => {
  const secondEmbed = '![둘째](MI/첨부/test.png){width=480}';
  const before = frontmatter + ['본문', '![첫째](MI/첨부/test.png){width=240}', secondEmbed,
    '', excel, '', '> 원문', ''].join('\r\n');
  const doc = readDocument(before);
  const id = doc.rows.find(row => row.src === secondEmbed)!.id;
  for (const invalid of [-1, doc.rows[0].id, doc.rows.find(row => row.type === 'raw')!.id]) {
    assert.equal(removeImageRow(doc, invalid), false);
    assert.equal(writeDocument(doc), before);
  }
  assert.equal(removeImageRow(doc, id), true);
  assert.equal(removeImageRow(doc, id), false);
  assert.equal(writeDocument(doc), before.replace(secondEmbed + '\r\n', ''));
});

test('WP25-2 한 행 삭제 · 할 일 링크와 하위 줄은 남기고 마지막 단독 이미지는 제거', () => {
  for (const [before, after] of [
    ['- [ ] ![[a.png]] [[T-0001]]\n', '- [ ] [[T-0001]]\n'],
    ['![[a.png]]\n  자식\n', '\n  자식\n'],
    ['- ![[a.png]]\n', '- \n'],
    ['![[a.png]]', ''],
  ]) {
    const doc = readDocument(before);
    assert.equal(removeImageRow(doc, doc.rows[0].id), true);
    assert.equal(writeDocument(doc), after);
  }
});

test('WP25-7 이미지 이동 · 같은 첨부, 양방향, 끝 개행과 원문 보존', () => {
  const image = '![둘째](MI/첨부/test.png){width=480}';
  const lines = ['![[MI/첨부/test.png]]', image, '본문', '끝'];
  const doc = readDocument(frontmatter + lines.join('\r\n'));
  const id = doc.rows[1].id;
  for (const gap of [-1, 1, 2, 5]) assert.equal(moveImageRow(doc, id, gap), false);
  assert.equal(moveImageRow(doc, -1, 0), false);
  assert.equal(moveImageRow(doc, doc.rows[2].id, 0), false);
  assert.equal(writeDocument(doc), frontmatter + lines.join('\r\n'));
  assert.equal(moveImageRow(doc, id, 4), true);
  assert.equal(writeDocument(doc), frontmatter + [lines[0], '본문', '끝', image].join('\r\n'));
  assert.equal(moveImageRow(doc, id, 1), true);
  assert.equal(writeDocument(doc), frontmatter + lines.join('\r\n'));
});

test('WP25-7 이미지 이동 · 할 일과 하위 줄의 소유권은 원래 자리에 유지', () => {
  const doc = readDocument('- [ ] ![[a.png]] [[T-0001]]\n  자식\n끝\n');
  assert.equal(moveImageRow(doc, doc.rows[0].id, 3), true);
  assert.equal(writeDocument(doc), '- [ ] [[T-0001]]\n  자식\n끝\n![[a.png]]\n');
});

test('WP25-6 본문 범위와 원문 보존', () => {
  const nfd = '한글'.normalize('NFD');
  const body = frontmatter + '## Ab ab AB\r\n- 한글 **' + nfd + '** 😀.\r\n<!-- column -->\r\n' +
    '한글 [[한글|한글]] [한글](https://example.invalid) T-0001 S-AB12 https://한글.test\r\n' +
    '- [ ] 한글 [[T-0001]]\r\n~~~txt\r\n한글\r\n~~~\r\n' + excel;
  const hits = (q: string, sensitive = false) => findBody(body,q,sensitive);
  assert.equal(hits('ab').filter(h => !h.reason).length,3);
  assert.equal(hits('ab',true).length,1);
  assert.equal(hits('').length,0);
  assert.equal(hits('한글').length,8);
  assert.deepEqual(hits(nfd).filter(h=>!h.reason).map(h=>h.column),[0,0,1]);
  assert.equal(replaceBody(body,hits('한글'),'한글날'),body.replace('한글','한글날').replace(nfd,'한글날').replace('\r\n한글 [[','\r\n한글날 [['));
  assert.equal(replaceBody(body,hits('😀.'),'$&'),body.replace('😀.',()=>'$&'));
  assert.equal(replaceBody(body,hits('😀.'),''),body.replace('😀.',''));
  assert.equal(replaceBody(body,hits('0001'),'3'),body);
  assert.equal(replaceBody(body,hits('S-AB12'),'3'),body);
  assert.ok(hits('측정값')[0].reason);
  assert.equal(hits('displayText').length,0);
  assert.equal(hits('mi_type').length,0);
  assert.equal(replaceBody('일반',findBody('일반','일반',false),'**글**'),'\\*\\*글\\*\\*');
  assert.throws(()=>replaceBody('가',findBody('가','가',false),'가\n나'));
  for(const text of ['[[대상|가]]','[가](file:///private)','\x60가\x60','<div>가</div>','![[가.png]]','[[가']) {
    assert.equal(replaceBody(text,findBody(text,'가',false),'나'),text);
  }
  assert.equal(isFindKey({key:'f',ctrlKey:true} as KeyboardEvent),true);
  assert.equal(isFindKey({key:'F',code:'KeyF',ctrlKey:true,shiftKey:true} as KeyboardEvent),false);
  assert.equal(isFindKey({key:'ㄹ',code:'KeyF',ctrlKey:true} as KeyboardEvent),true);
  assert.equal(isFindKey({key:'f',ctrlKey:true,keyCode:229} as KeyboardEvent),false);
  assert.equal(isFindKey({key:'f',ctrlKey:true,isComposing:true} as KeyboardEvent),false);
});

test('WP25-6 모호한 문법과 들여쓴 코드, 여러 줄 HTML 보호',()=>{
  for (const text of ['    합성','\t합성','<p>\n합성\n</p>','<span>\n합성\n</span>','---\n제목: 합성\n','onenote:합성','[[링크|앞]]합성']) {
    const hits=findBody(text,'합성',false);
    if (text.startsWith('[[')) assert.equal(replaceBody(text,hits,'뒤'),'[[링크|앞]]뒤');
    else assert.equal(replaceBody(text,hits,'뒤'),text);
  }
});

test('WP25-6 빈 대체어로 마지막 문단과 서식 단어 삭제',()=>{
  for (const [source,expected] of [['한글',''],['문장\r\n한글','문장\r\n'],['문장 **한글** 끝','문장  끝'],['**한글**','']]) {
    assert.equal(replaceBody(source,findBody(source,'한글',false),''),expected);
  }
});

test('WP25-6 서식과 링크 경계의 이슈 및 Step ID 보호',()=>{
  for (const source of ['앞 **T-0001**x','[[대상|x]]T-0001','x**S-0001**']) {
    const hits = findBody(source,'0001',false);
    assert.equal(hits.length,1);
    assert.ok(hits[0].reason,source);
    assert.equal(replaceBody(source,hits,'0002'),source);
  }
});

test('WP25-6 빈 줄과 중첩 태그가 있어도 HTML 안쪽만 보호',()=>{
  for (const block of ['<script>\n\nconst label = "합성";\n\n</script>',
    '<div>\n<p>\n\n합성\n\n</p>\n</div>', '<span>문장\n합성\n</span>']) {
    const source = block+'\n\n합성';
    const hits = findBody(source,'합성',false);
    assert.deepEqual(hits.map(h=>!!h.reason),[true,false],block);
    assert.equal(replaceBody(source,hits,'변경'),block+'\n\n변경');
  }
});
