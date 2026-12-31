import test from 'node:test';
import assert from 'node:assert/strict';
import { fileUrl, localPath, fileLink } from '../src/core/markdown/fileLink';
import { styledChars } from '../src/core/markdown/inline';
import { safeHref } from '../src/core/markdown/sanitize';
import { openExternalLink } from '../src/editor/links';
import { dropTables, tableChoice } from '../src/import/dropTables';
import { parseXlsx, type Sheet } from '../src/import/xlsx';
import { readZip, writeZip } from '../src/import/zip';

test('workbook range reads skip large embedded media',async()=>{
  const bytes=writeZip(new Map([['xl/media/image.png',new Uint8Array(256*1024)],['xl/workbook.xml',Uint8Array.of(7)]]));
  const entries=await readZip({length:bytes.length,async read(start:number,end:number){
    assert.ok(end-start<=65557); return bytes.slice(start,end);
  }});
  assert.deepEqual([...entries.keys()],['xl/workbook.xml']);
  assert.equal(entries.get('xl/workbook.xml')![0],7);
});

const allowed = 'pptx ppt potx xlsx xlsm xls docx doc pdf html htm txt csv md png jpg jpeg gif bmp webp svg mp3 wav mp4 zip'.split(' ');
for (const ext of [...allowed,'exe','cmd','ps1','msi','bat','js','vbs','lnk','unknown','']) {
  test('local file link dispatch · '+(ext||'no extension'),async()=>{
    const name='가 #20% (1)'+(ext?'.'+ext:'');
    for (const dir of ['C:\\자료\\','\\\\합성\\공유 폴더\\']) {
      const path=dir+name, url=fileUrl(path);
      assert.equal(localPath(url),path);
      assert.doesNotMatch(url,/[()#\s가]/);
      assert.equal(safeHref(url),'');
      assert.equal(styledChars(fileLink(name,path))[0].atom?.target,url);
      assert.equal(fileLink(name,path,'MI/자료/'+name),'[[MI/자료/'+name+']]');
      const calls:string[]=[];
      await openExternalLink(url,{openExternal:assert.fail,async openPath(p){calls.push('open '+p);return ''},
        showItemInFolder(p){calls.push('show '+p)}});
      assert.deepEqual(calls,[(allowed.includes(ext)?'open ':'show ')+path]);
    }
  });
}
test('workbook values, hidden and empty sheets, merged cells, cached formulas and headings',async()=>{
  const el=(localName:string,attrs:Record<string,string>={},children:unknown[]=[],textContent='')=>
    ({localName,attrs,children,textContent,attributes:[{localName:'id',namespaceURI:'rel',value:attrs.id}]});
  const sheets=['첫 표','숨김','빈 표','끝'].map((name,i)=>el('sheet',{name,id:String(i),state:i===1?'veryHidden':'visible'}));
  const parts=new Map<string,Uint8Array>();
  const put=(path:string,x:unknown)=>parts.set('xl/'+path,new TextEncoder().encode(JSON.stringify(x)));
  put('workbook.xml',el('workbook',{},[el('sheets',{},sheets)]));
  put('_rels/workbook.xml.rels',el('Relationships',{},sheets.map((_,i)=>el('Relationship',{Id:String(i),Type:'rel/worksheet',Target:i+'.xml'}))));
  for(const i of [0,2,3]) put(i+'.xml',el('worksheet',{},[
    el('sheetData',{},[el('row',{},i===2?[]:[el('c',{},[el('f',{},[],'1+2'),el('v',{},[],'3')])])]),
    el('mergeCells',{},[el('mergeCell',{ref:'A1:B1'})])]));
  const parser={parseFromString(s:string){return {documentElement:JSON.parse(s,(_,x)=>x?.attrs?
    {...x,getAttribute:(key:string)=>x.attrs[key]??null}:x),getElementsByTagNameNS:()=>[]}}} as unknown as DOMParser;
  const parsed=await parseXlsx(writeZip(parts),parser);
  parsed[0].display={0:['003']};
  const result=dropTables(parsed);
  assert.match(result,/### 첫 표/);
  assert.match(result,/### 끝/);
  assert.doesNotMatch(result,/숨김|빈 표|1\+2/);
  assert.match(result,/"displayText":\s*"003"/);
  assert.match(result,/"colSpan":\s*2/);
  assert.equal(result.match(/mi-excel-table/g)?.length,2);
  assert.doesNotMatch(dropTables([parsed[0]]),/###/);
  assert.match(dropTables([parsed[2]]),/"displayText":\s*"3"/);
  put('workbook.xml',el('workbook',{},[el('workbookProtection',{lockStructure:'true'}),el('sheets',{},sheets)]));
  assert.match((await tableChoice('책.xlsm',()=>parseXlsx(writeZip(parts),parser))).reason!,/보호/);
});
test('too large or unreadable sheets refuse the operation and offer copy',async()=>{
  for(const [rows,cols] of [[1,61],[1001,1],[201,50]]) {
    const sheet:Sheet={name:'넓은 표',rows:Array.from({length:rows},()=>Array(cols).fill('값')),rowNumbers:[]};
    assert.throws(()=>dropTables([sheet]),new RegExp('넓은 표.*'+rows+'.*'+cols+'.*복사'));
  }
  assert.match((await tableChoice('구형.xls',assert.fail)).reason!,/xls/);
  assert.match((await tableChoice('깨짐.xlsx',()=>parseXlsx(new Uint8Array(),{} as DOMParser))).reason!,/손상/);
  assert.match((await tableChoice('보호.xlsm',async()=>{throw Error('보호')})).reason!,/보호/);
});
