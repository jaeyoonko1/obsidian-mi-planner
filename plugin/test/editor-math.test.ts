import assert from 'node:assert/strict';
import test from 'node:test';
import { inlineMath, mathBlocks } from '../src/core/markdown/math';
import { plainText, serializeInline, styledChars } from '../src/core/markdown/inline';
import { readDocument, writeDocument } from '../src/core/markdown/serialize';
import { clipboardMarkdown } from '../src/editor/paste';
import { caret, insertMathBlock } from '../src/editor/keys';

const rate = 'RepRate = \\frac{1000}{27.5} = 36.364\\ \\mathrm{kHz}';
const block = '$$\r\n' + rate + '\r\n$$';

test('inline math respects dollar boundaries, escaping, currency and inline code', () => {
  const text = '앞 $x^2$ + $a\\$b$ 끝';
  assert.deepEqual(inlineMath(text).map(m => text.slice(m.start, m.end)), ['$x^2$', '$a\\$b$']);
  for (const literal of ['$ x$', '$x $', '$5 and $6', '$5-$6', '\\$x$', '$x\\$', '$$x$$',
    '\x60$x$\x60', '\x60\x60a \x60 $x$ \x60\x60', '$x', '$x$2']) {
    assert.deepEqual(inlineMath(literal), [], literal);
  }
  assert.equal(inlineMath('\\\\$x$ and \x60$y$\x60 $z$').length, 2);
  assert.equal(inlineMath('$5 and $6, then $x$')[0].source, 'x');
});

test('display math spans editable lines only, including pasted and fenced code', () => {
  const lines = ['~~~tex', '$$a$$', '~~~', '$$', rate, '$$', '$$ b $$', '$$', null, '$$'];
  assert.deepEqual(mathBlocks(lines), [
    { start: 3, end: 5, source: '\n' + rate + '\n' },
    { start: 6, end: 6, source: ' b ' },
  ]);
  assert.deepEqual(mathBlocks(['\x60\x60\x60', '$$', 'x', '$$', '\x60\x60\x60', '\\$$x$$']), []);
});

test('preview discovery and adjacent edits preserve original TeX, separators, code and frontmatter', () => {
  const line = '**값** $a*b*c + \\frac{1}{2} + \\$ + \\\\ + \\[x\\]$';
  const source = '\ufeff---\r\nkey: test\r\n---\r\n' + line + '\n' + block + '\r\n~~~\n$x$\n~~~\n끝';
  const doc = readDocument(source);
  const rows = doc.rows.map(row => row.type === 'line' ? row.text : null);
  assert.equal(mathBlocks(rows).length, 1);
  assert.equal(plainText(line), line.replace('**값**', '값'));
  assert.equal(serializeInline(styledChars(line)), line);
  assert.equal(writeDocument(doc), source);
  const last = doc.rows.at(-1)!;
  if (last.type === 'line') last.text += '!';
  assert.equal(writeDocument(doc), source + '!');
});

test('plain clipboard keeps TeX verbatim without disabling Markdown escaping outside math', () => {
  const md = '*밖* $\\frac{1}{2}$\r\n' + block;
  const data = { getData: (type: string) => type === 'text/plain' ? md : '' } as DataTransfer;
  assert.equal(clipboardMarkdown({} as Document, data, true), '\\*밖\\* ' + md.slice(4));
});

test('single-line display math and a partially edited inline expression retain literal TeX', () => {
  for (const raw of ['$$ \\frac{1}{2} = a*b*c $$', '$\\frac{1}{2}$', '가격 \\$5 및 $x$']) {
    assert.equal(plainText(raw), raw);
    assert.equal(serializeInline(styledChars(raw)), raw);
  }
  const chars = styledChars('값 $\\frac{1}{2}$');
  chars.splice(4, 0, { ch: 'a', style: chars[4].style });
  assert.equal(serializeInline(chars), '값 $\\afrac{1}{2}$');
});

test('block insertion replaces a slash selection, preserving surrounding text and line endings', () => {
  const doc = readDocument('시작\r\n앞/수식뒤\r\n끝');
  assert.deepEqual(insertMathBlock(doc, { start: { index: 1, offset: 1 }, end: { index: 1, offset: 4 } }), caret(3));
  assert.equal(writeDocument(doc), '시작\r\n앞\r\n$$\r\n\r\n$$\r\n뒤\r\n끝');
  const empty = readDocument('이전\n/\n다음');
  assert.deepEqual(insertMathBlock(empty, { start: { index: 1, offset: 0 }, end: { index: 1, offset: 1 } }), caret(2));
  assert.equal(writeDocument(empty), '이전\n$$\n\n$$\n다음');
});
