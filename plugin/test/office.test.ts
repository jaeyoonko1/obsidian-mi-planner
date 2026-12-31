import "./office/clipboardImage.test";
import "./office/dragMath.test";
import "./office/findReplace.test";
import "./office/pdf.test";
import "./office/slideshow.test";

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createUnique, fileRef, registerOfficeSource, resolveOfficeSource, openOffice, ProtectedDocument } from '../src/office/source';
import { openZip, writeZip } from '../src/office/ooxml/zip';
import { blankPresentation, fromTemplate } from '../src/office/source/create';
import { PptxPackage } from '../src/office/pptx/package';

const basic = new Uint8Array(readFileSync('test/fixtures/office/basic.pptx'));
const file = { name: '연습.pptx', path: '연습.pptx', size: basic.length, mtime: 1 };
function vaultFixture(bytes = basic) {
  const files = new Map([[file.path, bytes]]);
  const vault = {
    getFileByPath: (path: string) => files.has(path) ? { ...file, path, stat: file } : null,
    getAbstractFileByPath: (path: string) => files.has(path),
    readBinary: async () => files.get(file.path)!.slice().buffer,
    createFolder: async () => {},
    createBinary: async (path: string, data: ArrayBuffer) => { assert.ok(!files.has(path)); files.set(path,new Uint8Array(data)); },
    modifyBinary: async (_: unknown, data: ArrayBuffer) => { files.set(file.path,new Uint8Array(data)); },
    adapter: {
      exists: async (path: string) => files.has(path),
      mkdir: async () => {},
      writeBinary: async (path: string, data: ArrayBuffer) => { files.set(path,new Uint8Array(data)); },
      readBinary: async (path: string) => files.get(path)!.slice().buffer,
    },
  };
  return { vault, files };
}

test('보호 문서와 누락 권한은 닫힌 상태로 유지한다', async () => {
  const { vault, files } = vaultFixture(Uint8Array.of(208,207,17,224,161,177,26,225));
  await assert.rejects(openOffice(vault,file), /보호.*손상/);
  const source = { id:'test', label:'합성', matches: (_,head) => head[0] === 208,
    open: async () => ({bytes:basic, policy:{}, revision:'A'}), save: async () => { throw Error('unexpected'); } };
  const dispose = registerOfficeSource(source);
  try {
    assert.equal(resolveOfficeSource(file,files.get(file.path)!,{...source, id:'fallback', matches:()=>true}),source);
    const opened = await openOffice(vault,file);
    assert.deepEqual(opened.policy,{edit:false,copy:false,cache:false,export:false});
    await assert.rejects(opened.save(basic), /읽기/);
  } finally { dispose(); }
  await assert.rejects(openOffice(vault,file), /보호.*손상/);
  assert.equal(files.size,1);
});

test('기본 소스는 첫 저장만 보관하고 동일 크기·시각의 충돌도 거절한다', async () => {
  const { vault, files } = vaultFixture();
  const a = await openOffice(vault,file);
  const b = await openOffice(vault,file);
  const updated = writeZip(openZip(basic),new Map([['extra.xml',Uint8Array.of(1)]]));
  await a.save(updated);
  await assert.rejects(b.save(basic), /변경/);
  await a.save(basic);
  assert.equal(files.size,2);
  const backup = [...files.keys()].find(x=>x.startsWith('MI/.mi/archive/'))!;
  assert.match(backup,/archive\/\d{4}-\d{2}-\d{2}\//);
  assert.ok(backup.endsWith('/'+file.path+'.bak'));
  assert.deepEqual(files.get(backup),basic);
  const outside = basic.slice();
  outside[100] ^= 1;
  files.set(file.path,outside);
  await assert.rejects(a.save(updated), /변경/);
  assert.equal(files.get(file.path),outside);
});

test('WP-54 · 닫기 저장 취소는 마지막 수동 저장본으로 복구하고 이후 변경을 거절한다', async () => {
  const {vault,files} = vaultFixture();
  const deck = await openOffice(vault,file);
  const manual = writeZip(openZip(basic),new Map([['manual.xml',Uint8Array.of(1)]]));
  const closing = writeZip(openZip(basic),new Map([['closing.xml',Uint8Array.of(2)]]));
  await deck.save(manual);
  const undo = await deck.save(closing);
  assert.equal(typeof undo,'function');
  await undo!();
  assert.deepEqual(files.get(file.path),manual);
  const other = await openOffice(vault,file);
  const stale = await other.save(closing);
  files.set(file.path,basic);
  await assert.rejects(stale!(),/변경/);
  assert.deepEqual(files.get(file.path),basic);
});

test('패키지는 변경한 파트만 저장하고 연속 저장과 삭제를 보존한다', () => {
  const pkg = PptxPackage.open(basic);
  const part = 'ppt/slides/slide1.xml';
  const original = pkg.bytes(part);
  pkg.addPart('unknown.xml',Uint8Array.of(7));
  const saved = pkg.toZip();
  pkg.clearDirty();
  assert.equal(pkg.isDirty,false);
  pkg.replacePart(part,null);
  const second = openZip(pkg.toZip());
  assert.deepEqual(openZip(saved).read(part),original);
  assert.deepEqual([...second.read('unknown.xml')!],[7]);
  assert.equal(second.has(part),false);
  pkg.dispose();
});

test('새 문서와 템플릿 사본은 발표 형식과 첫 장을 갖는다', () => {
  const blank = blankPresentation();
  const type = '[Content_Types].xml';
  const original = openZip(blank);
  const xml = new TextDecoder().decode(original.read(type)!);
  assert.match(xml,/presentationml.presentation.main/);
  const template = writeZip(original,new Map([[type,new TextEncoder().encode(xml.replace('presentation.main','template.main'))]]));
  const copy = openZip(fromTemplate(template));
  assert.equal(new TextDecoder().decode(copy.read(type)!),xml);
  assert.ok(copy.has('ppt/slides/slide1.xml'));
  assert.ok(copy.has('ppt/slideMasters/slideMaster1.xml'));
  assert.throws(()=>openZip(basic.slice(0,100)));
});

import { inlineToHtml, styledChars, serializeInline } from '../src/core/markdown/inline';
test('MI 노트의 삽입 카드와 일반 링크는 분리되고 원문을 유지한다', () => {
  const text = '발표 ![[자료.pptx#3|세 번째]] [[자료.pptx]]';
  const html = inlineToHtml(text);
  assert.equal(html.match(/data-office-embed/g)?.length,1);
  assert.match(html,/data-link="자료.pptx#3"/);
  assert.equal(serializeInline(styledChars(text)),text);
  assert.doesNotMatch(inlineToHtml('![[연습.png]]'),/data-office-embed/);
});

test('사내 소스를 해제해도 열린 세션은 그 소스에만 갱신한 revision으로 저장한다', async () => {
  const { vault, files } = vaultFixture(Uint8Array.of(1,2,3,4));
  const seen: string[] = [];
  const remove = registerOfficeSource({
    id:'internal', label:'합성', matches:()=>true,
    open:async()=>({bytes:basic,revision:'v0',policy:{edit:true,copy:false,export:false,cache:false}}),
    async save(_,bytes,revision) {
      assert.equal(bytes,basic);
      seen.push(revision);
      return {revision:'v'+seen.length};
    },
  });
  const opened = await openOffice(vault,file);
  remove();
  await opened.save(basic);
  await opened.save(basic);
  assert.deepEqual(seen,['v0','v1']);
  assert.equal(files.size,1);
  assert.equal(files.get(file.path)!.length,4);
});

test('동시 저장에서 먼저 저장한 버전을 덮어쓰지 않는다', async () => {
  const { vault,files } = vaultFixture();
  const [a,b] = await Promise.all([openOffice(vault,file),openOffice(vault,file)]);
  const update = writeZip(openZip(basic),new Map([['other.xml',Uint8Array.of(1)]]));
  const results = await Promise.allSettled([a.save(update),b.save(basic)]);
  assert.deepEqual(results.map(r=>r.status),['fulfilled','rejected']);
  assert.deepEqual(files.get(file.path),update);
  assert.equal(files.size,2);
});

test('원본 보관은 날짜와 작업 ID 아래에서 같은 이름의 하위 경로를 구분한다', async()=>{
  const nested = {...file, path:'노트/연습.pptx'};
  const {vault,files} = vaultFixture();
  files.set(nested.path,basic);
  const opened = await openOffice(vault,nested);
  await opened.save(basic);
  assert.ok([...files.keys()].some(path=>/^MI\/\.mi\/archive\/\d{4}-\d{2}-\d{2}\/[^/]+\/노트\/연습\.pptx\.bak$/.test(path)));
});

test('WP-57 · a live Office file follows rename and exact creation rejects duplicate names',async()=>{
  const {vault,files}=vaultFixture();
  const live={...file,stat:file};
  vault.readBinary=async target=>files.get(target.path)!.slice().buffer;
  vault.modifyBinary=async (target,bytes)=>{files.set(target.path,new Uint8Array(bytes));};
  const session=await openOffice(vault,fileRef(live));
  files.delete(live.path);
  live.path='옮김/발표.pptx';
  live.name='발표.pptx';
  files.set(live.path,basic);
  const next=blankPresentation();
  await session.save(next);
  assert.deepEqual(files.get(live.path),next);
  assert.ok(!files.has(file.path));
  await assert.rejects(createUnique(vault,live.path,basic,true),/같은 이름/);
  assert.ok(!files.has('옮김/발표 (2).pptx'));
});

test('WP-57 · exact PPT creation rejects an on-disk collision before the vault event arrives',async()=>{
  const {vault,files}=vaultFixture();
  const path='미등록.pptx';
  vault.adapter={exists:async name=>name===path};
  await assert.rejects(createUnique(vault,path,basic,true),/같은 이름/);
  assert.ok(!files.has(path));
});

test('loop1 a non-container PPTX reports corruption, not protection',async()=>{
  const {vault}=vaultFixture(new TextEncoder().encode('bad pptx'));
  await assert.rejects(openOffice(vault,file), /파일이 깨졌어요. 원본을 다시 복사하세요./);
});
test('loop2 a bare OLE signature alone cannot prove protection',async()=>{
  const {vault}=vaultFixture(Uint8Array.of(208,207,17,224,161,177,26,225));
  await assert.rejects(openOffice(vault,file),/보호.*손상/);
});

test('loop1 truncated OLE signature is damaged',async()=>{
  const {vault}=vaultFixture(Uint8Array.of(208,207,17,224,0,0,0,0));
  await assert.rejects(openOffice(vault,file), /파일이 깨졌어요/);
});
test('loop1 encrypted ZIP is protected',async()=>{
  const bytes=basic.slice();
  bytes[6] |= 1;
  const central = Buffer.from(bytes).indexOf(Buffer.from([80,75,1,2]));
  bytes[central+8] |= 1;
  await assert.rejects(openOffice(vaultFixture(bytes).vault,file),ProtectedDocument);
});

test('loop2 truncated ZIP is broken even when byte six looks like an encryption flag',async()=>{
  for (const flags of [0,1]) {
    const bytes=Uint8Array.of(80,75,3,4,20,0,flags,0,0,0,0,0);
    await assert.rejects(openOffice(vaultFixture(bytes).vault,file),/파일이 깨졌어요/);
  }
});

test('loop2 mismatched local encryption flag is damaged', async()=>{
  const bytes=basic.slice();
  bytes[6] |= 1;
  await assert.rejects(openOffice(vaultFixture(bytes).vault,file),/파일이 깨졌어요/);
});
test('loop2 known encrypted Office streams are protected', async()=>{
  const bytes=Buffer.alloc(1024);
  bytes.set([208,207,17,224,161,177,26,225]);
  bytes.write('EncryptionInfo\0',512,'utf16le');
  bytes.write('EncryptedPackage\0',640,'utf16le');
  await assert.rejects(openOffice(vaultFixture(bytes).vault,file),ProtectedDocument);
});
