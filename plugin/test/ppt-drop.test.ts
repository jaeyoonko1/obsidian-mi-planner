import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import test from 'node:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { presentationPath, presentationUrl } from '../src/core/markdown/fileLink';
import { inlineToHtml, serializeInline, styledChars } from '../src/core/markdown/inline';
import { safeHref } from '../src/core/markdown/sanitize';
import { openExternalLink } from '../src/editor/links';
import { attachNoteFiles, inspectPpt } from '../src/editor/paste';
import { copyWithPowerPoint, type PowerPointRunner } from '../src/office/source/powerpoint';
import { isZip } from '../src/office/source/signature';

test('Local presentation links round trip as Markdown atoms, never through openExternal', async () => {
  for (const path of ['C:\\자료 모음\\발표 (1)#20%.pptx','\\\\서버\\공유 폴더\\가(나)%23#.PPT','/자료/원본.potx']) {
    const url = presentationUrl(path);
    assert.ok(url.startsWith('file://'));
    assert.doesNotMatch(url, /[()#\s]/);
    assert.equal(presentationPath(url), path);
    assert.equal(safeHref(url), '');
    const md = '[발표](' + url + ')';
    assert.equal(serializeInline(styledChars(md)), md);
    assert.ok(inlineToHtml(md).includes('data-link="' + url + '"'));
    assert.ok(!inlineToHtml(md).includes('data-office-embed'));
    let called = '';
    await openExternalLink(url,{openExternal:assert.fail,async openPath(value) { called = value; return ''; }});
    assert.equal(called,path);
    await assert.rejects(openExternalLink(url,{openExternal:assert.fail,async openPath() {return '연결 없음';}}), /연결 없음/);
  }
});

test('Reject ambiguous paths, executable suffixes, device paths and alternate streams', async () => {
  for (const url of ['file:///C:/a.pptx.exe','file:///C:/a.exe#.pptx','file:///a?b.pptx','file://./a.pptx',
    'file:///C:/a.exe:b.pptx','file:///a%00.pptx','file://user@host/share/a.pptx','file:///a%2fb.pptx',
    'file:///C:/../x.pptx','file:relative.pptx','file:///a%zz.pptx','file:///a.docx','file:////server/share/a.pptx']) {
    assert.equal(presentationPath(url),'',url);
    if (url === 'file:///C:/a.pptx.exe' || url === 'file:///a.docx') {
      const calls:string[] = [];
      await openExternalLink(url,{openExternal:assert.fail,async openPath(){calls.push('open');return ''},showItemInFolder(){calls.push('show')}});
      assert.deepEqual(calls,[url.endsWith('.exe')?'show':'open']);
    } else await assert.rejects(openExternalLink(url,{openExternal:assert.fail,openPath:assert.fail}),/지원하지/);
  }
});

const zip = Uint8Array.of(80,75,3,4,1,2);
test('Task Q · child decks use both copy paths and insert only accompanying images',async()=>{
  const files = [new File([zip],'가.pptx'),new File(['protected'],'나.pptx')];
  const decks = await inspectPpt(files,file=>join(tmpdir(),file.name));
  const folder = 'MI/노트/부모';
  const calls:unknown[] = [];
  const data = {async attach(_:Blob,name:string,options?:{folder:string;powerPointSource?:string}) {
    calls.push(options);
    return (options?.folder ?? 'MI/첨부')+'/'+name;
  }};
  const children:string[] = [];
  const choice = {decks,folder,onChild:(path:string)=>children.push(path)};
  assert.equal(await attachNoteFiles(data,files,choice),'');
  assert.deepEqual(children,[folder+'/가.pptx',folder+'/나.pptx']);
  assert.deepEqual(calls,[{folder,powerPointSource:undefined},{folder,powerPointSource:decks[1].path}]);
  const image = new File(['image'],'그림.png',{type:'image/png'});
  assert.equal(await attachNoteFiles(data,[...files,image],choice),await attachNoteFiles(data,[image],{decks:[]}));
});

test('A single choice covers the whole batch and linking never invokes the attachment writer', async () => {
  const files = [new File([zip],'일반 (1).pptx'),new File(['protected'],'보호#%.pptx')];
  const dir = 'D:\\합성\\';
  const decks = await inspectPpt(files,file=>dir+file.name);
  assert.deepEqual(decks.map(deck=>deck.protected),[false,true]);
  const links = await attachNoteFiles({attach:assert.fail},files,{decks});
  assert.equal(links,'[일반 (1)]('+decks[0].url+')\n[보호#%]('+decks[1].url+')');
  const folder = 'MI/노트/발표';
  const calls:unknown[] = [];
  await attachNoteFiles({async attach(_,name,options) {
    calls.push(options);
    return folder+'/'+name;
  }},files,{decks,folder});
  assert.deepEqual(calls,[{folder,powerPointSource:undefined},{folder,powerPointSource:dir+files[1].name}]);
  const missing = await inspectPpt(files);
  await assert.rejects(attachNoteFiles({attach:assert.fail},files,{decks:missing}),/파일 탐색기/);
});

test('Only the ZIP local header is eligible for direct copying', () => {
  assert.ok(isZip(zip));
  for (const bytes of [[],[80,75],[80,75,1,2],[208,207,17,224]]) assert.ok(!isZip(Uint8Array.from(bytes)));
});

test('An explicit header read denial permits linking but no copy attempt', async t => {
  const file = new File(['blocked'],'권한.pptx');
  t.mock.method(file,'slice',()=>({arrayBuffer:async()=>{ throw new DOMException('blocked','NotAllowedError'); }}));
  const decks = await inspectPpt([file],()=> 'D:\\합성\\권한.pptx');
  assert.equal(decks[0].denied,true);
  assert.match(await attachNoteFiles({attach:assert.fail},[file],{decks}),/file:\/\//);
  await assert.rejects(attachNoteFiles({attach:assert.fail},[file],{decks,folder:'MI/첨부'}),/권한/);
});

test('Timeout reports the last PowerPoint stage without a second invocation', async t => {
  const dir = await mkdtemp(join(tmpdir(),'mi-ppt-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const exec = t.mock.method(childProcess,'execFile',(_exe:string,_args:string[],_options:unknown,
    callback:(error:unknown,stdout:string,stderr:string)=>void)=>{
    callback({killed:true},'open\r\nsave\r\n','');
  });
  await assert.rejects(copyWithPowerPoint(join(dir,'원본.pptx'),join(dir,'결과.pptx')),/저장 \(TIMEOUT\).*180초/);
  assert.equal(exec.mock.callCount(),1);
});

test('PowerPoint receives paths only via env and cannot replace an existing file', async t => {
  const dir = await mkdtemp(join(tmpdir(),'mi-ppt-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const source = join(dir,"합성 '$()#.pptx"), target = join(dir,'대상.pptx');
  await writeFile(source,'protected');
  let calls = 0;
  const run:PowerPointRunner = async (exe,args,options) => {
    calls++;
    assert.equal(exe,'powershell.exe');
    assert.deepEqual(args.slice(0,4),['-NoProfile','-NonInteractive','-STA','-Command']);
    assert.equal(args.length,5);
    assert.ok(!args[4].includes(source) && !args[4].includes(target));
    assert.match(args[4],/\.Open\(\$source,\s*-1,\s*0,\s*0\)/);
    assert.match(args[4],/\.SaveAs\(\$target,\s*24\)/);
    assert.equal(options.env.MI_PPT_SOURCE,source);
    assert.equal(options.env.MI_PPT_TARGET,target);
    assert.equal(options.timeout,180000);
    assert.equal(options.windowsHide,true);
    await writeFile(target,zip,{flag:'wx'});
    return {ok:true};
  };
  await assert.rejects(copyWithPowerPoint(source,source,run));
  await copyWithPowerPoint(source,target,run);
  await assert.rejects(copyWithPowerPoint(source,target,run));
  assert.equal(calls,1);
  assert.deepEqual(await readFile(target),Buffer.from(zip));
  assert.equal(await readFile(source,'utf8'),'protected');
});

test('PowerPoint reports each failure once and removes only its own still-protected output', async t => {
  const dir = await mkdtemp(join(tmpdir(),'mi-ppt-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const source = join(dir,'원본.pptx'), target = join(dir,'대상.pptx');
  await writeFile(source,'protected');
  for (const [stage,label] of [['start','시작'],['open','열기'],['copy','복사'],['paste','붙여넣기'],['save','저장']] as const) {
    let calls = 0;
    await assert.rejects(copyWithPowerPoint(source,target,async () => {
      calls++;
      return {ok:false,stage,code:'0x80004005',message:'합성 오류'};
    }),new RegExp(label+'.*0x80004005.*합성 오류'));
    assert.equal(calls,1);
  }
  await assert.rejects(copyWithPowerPoint(source,target,async () => ({
    ok:false,stage:'start',code:'0x80040154',message:'COM'
  })),/설치/);
  await assert.rejects(copyWithPowerPoint(source,target,async () => ({ok:true})),/저장 \(ENOENT\)/);
  await assert.rejects(copyWithPowerPoint(source,target,async () => {
    await writeFile(target,'still protected');
    return {ok:true};
  }),/복사본도 보호되어 있어요/);
  await assert.rejects(readFile(target),{code:'ENOENT'});
  await assert.rejects(copyWithPowerPoint(source,target,async () => {
    await writeFile(target,'other writer');
    return {ok:false,stage:'save',code:'EEXIST',message:'충돌'};
  }),/충돌/);
  assert.equal(await readFile(target,'utf8'),'other writer');
});
