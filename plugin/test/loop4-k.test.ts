import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { ArchiveIndex } from '../src/data/backup';
import { stale, undoReplacements } from '../src/editor/findDocuments';
import { isFindKey } from '../src/editor/keys';
import { closeMarkup } from '../src/editor/lineEditor/typing';
import { emptyStyle, serializeInline } from '../src/core/markdown/inline';
import { cellText, parseNoteTable, setTableCell, writeNoteTable } from '../src/core/markdown/excel/note-table-model.js';
import { cellHtml, cellPlain } from '../src/core/markdown/excel/note-table-range.js';

test('K1 · history follows IDs and moves, never a reused name', async () => {
  const a='MI/노트/a.md', b='MI/노트/f/b.md', c='MI/노트/g/b.md';
  const file=(path:string,n:number)=>({path:'MI/보관/2026-12-31/12000'+n+' x/'+path+'.bak',stat:{mtime:n,size:7}});
  const files=[file(a,1),file(a,2),file(a,3)];
  const ids=['N-0101','N-0102','',''];
  const read=async (path:string)=>ids[files.findIndex(f=>f.path===path)];
  const index=new ArchiveIndex({});
  index.move(files,a,b);
  index.move(files,'MI/노트/f','MI/노트/g');
  files.push(file(a,4));
  const reopened=new ArchiveIndex(JSON.parse(JSON.stringify(index.paths)));
  for (const [path,id,n] of [[c,'N-0101',0],[a,'N-0102',1],[c,'',2],[a,'',3]] as const) {
    assert.deepEqual((await reopened.versions(files,path,id,read)).map(v=>v.path),[files[n].path]);
  }
  reopened.move(files,c,'');
  assert.deepEqual(await reopened.versions(files,c,'',read),[]);
});

test('K2 · undo continues past a changed note and reports it by name', async () => {
  const changes=Array.from({length:100},(_,i)=>({id:'N-'+i,path:'MI/노트/n'+i+'.md',before:'before',after:'after'}));
  const disk=new Map(changes.map(c=>[c.path,c.after]));
  disk.set(changes[30].path,'new');
  const result=await undoReplacements(changes,async c=>{
    assert.equal(c.before,'after');
    if (disk.get(c.path)!==c.before) throw Error(stale);
    disk.set(c.path,c.after);
  });
  assert.deepEqual(result.skipped,['MI/노트/n30.md']);
  assert.equal(result.restored,99);
  assert.equal(disk.get(changes[30].path),'new');
  assert.equal([...disk.values()].filter(v=>v==='before').length,99);
});

test('K3 · Ctrl+H includes Korean layouts, excludes composition and other modifiers',()=>{
  const key={key:'ㅗ',code:'KeyH',ctrlKey:true} as KeyboardEvent;
  assert.ok(isFindKey(key));
  for (const extra of [{isComposing:true},{keyCode:229},{altKey:true},{shiftKey:true}])
    assert.equal(isFindKey({...key,...extra}),false);
});

test('K6 · typed safe links close at the caret and preserve surrounding characters',()=>{
  const text='see [문서](https://example.test/path?q=1)';
  const chars=(value:string)=>value.split('').map(ch=>({ch,style:emptyStyle}));
  const value=chars(text+'!');
  assert.equal(closeMarkup(value,text.length),6);
  assert.equal(serializeInline(value),text+'!');
  for(const rejected of ['[x](javascript:alert)','\\[x](https://example.test)','[x](https://bad url)'])
    assert.equal(closeMarkup(chars(rejected),rejected.length),undefined);
});

test('K7 · UNC paths survive cell editing, Markdown and rich display',()=>{
  const unc=String.raw`\\server\share`;
  const table=parseNoteTable('| A | B |\r\n| --- | --- |\r\n| old | x |');
  setTableCell(table,1,0,unc);
  const bytes=writeNoteTable(table);
  const src=parseNoteTable(bytes).rows[1].cells[0];
  assert.equal(cellPlain(src),unc);
  assert.equal(cellText(src),unc);
  assert.equal(cellHtml(src),unc);
  assert.equal(cellPlain(unc),unc);
  assert.match(src,/^(?:\\{4}|&#92;&#92;)/);
  assert.equal(writeNoteTable(parseNoteTable(bytes)),bytes);
});
