import test from 'node:test';
import assert from 'node:assert/strict';
import { readDocument, writeDocument } from '../src/core/markdown/serialize';
import { headingsOf, isToc, tocSource, slashQuery, slashMatches, rememberCommand } from '../src/core/tocSlash';

test('outline uses visible heading text and stable row ids, skipping fences, empty and deep headings', () => {
  const doc = readDocument('---\ntitle: X\n---\n# **첫째**\n~~~\n## 숨김\n~~~\n## 둘째\n#### 깊음\n### 둘째\n# \n```ts\n# hidden\n```');
  const heads = headingsOf(doc.rows);
  assert.deepEqual(heads.map(h => [h.level,h.text]), [[1,'첫째'],[2,'둘째'],[3,'둘째']]);
  assert.equal(heads[0].id, doc.rows[0].id);
  assert.notEqual(heads[1].id, heads[2].id);
});

test('mi-toc round trips LF and CRLF, preserving nonempty and unrelated code verbatim', () => {
  for (const eol of ['\n','\r\n']) {
    const src = tocSource(eol);
    assert.equal(src, ['```mi-toc','','```'].join(eol));
    const doc = readDocument(src + eol + '# 끝');
    assert.ok(isToc(doc.rows[0]));
    assert.equal(writeDocument(doc), src + eol + '# 끝');
    for (const other of [src.replace('toc','toc-extra'), src.replace(eol+eol,eol+'x'+eol), '```mi-toc']) {
      assert.equal(isToc(readDocument(other).rows[0]), false);
    }
  }
});

test('slash needs a line boundary or whitespace and editable prose at the caret', () => {
  assert.deepEqual(slashQuery('/',1), {start:0,query:''});
  assert.deepEqual(slashQuery('앞 /제목 2 뒤',7), {start:2,query:'제목 2'});
  assert.deepEqual(slashQuery('\t/표',3), {start:1,query:'표'});
  for (const s of ['a/b','https://','//','/a/b','/표\n',' / ']) assert.equal(slashQuery(s,s.length),null);
  for (const context of ['table','code'] as const) assert.equal(slashQuery('/',1,context),null);
});

test('slash matches Korean and English by quality, then recency and default order', () => {
  const ids = (query:string, recent:string[] = []) => slashMatches(query,recent).map(c => c.id);
  assert.equal(ids('').length,20);
  for (const q of ['ppt','PPT','슬라이드','파워포인트']) assert.equal(ids(q)[0],'ppt');
  assert.equal(ids('수식')[0],'math');
  assert.deepEqual(ids('', ['table','h3']).slice(0,4), ['table','h3','h1','h2']);
  for (const q of ['표','TaBlE']) assert.equal(ids(q)[0], 'table');
  for (const q of ['엑셀','excel']) assert.equal(ids(q)[0], 'excel');
  for (const q of ['제목1','제목 1','H1']) assert.deepEqual(ids(q), ['h1']);
  for (const q of ['할일','todo','check']) assert.equal(ids(q)[0], 'check');
  assert.deepEqual(ids('링크',['issue','note']), ['link','issue','note']);
  assert.deepEqual(ids('없는명령'), []);
  assert.deepEqual(ids('목',['bullet','number']).slice(0,3), ['toc','bullet','number']);
});

test('command history is unique, bounded, and tolerates malformed settings', () => {
  assert.deepEqual(rememberCommand('table',['h2','table','h2',null]), ['table','h2']);
  assert.deepEqual(rememberCommand('table',false), ['table']);
  assert.equal(rememberCommand('table',Array.from({length:25},(_,i)=>String(i))).length,20);
});
