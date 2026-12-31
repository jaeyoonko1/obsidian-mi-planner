import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { createUnique, fileRef, openOffice } from '../src/office/source';
import { blankPresentation } from '../src/office/source/create';
import { openZip, writeZip } from '../src/office/ooxml/zip';
import { PptxPackage } from '../src/office/pptx/package';
import { DeckEditor } from '../src/office/edit/DeckEditor';
import { ensureRelationship, relsPathFor } from '../src/office/ooxml/rels';

const original = blankPresentation();
const part = 'ppt/media/test.png';
const edited = writeZip(openZip(original), new Map([[part, Uint8Array.of(1)]]));
function fixture() {
  const path = '연습.pptx';
  const files = new Map([[path, original]]);
  const vault = {
    adapter: {
      exists: async (name: string) => files.has(name),
      readBinary: async (name: string) => files.get(name)!.slice().buffer,
      mkdir: async () => {},
      writeBinary: async (name: string, bytes: ArrayBuffer) => { files.set(name, new Uint8Array(bytes)); },
    },
    getFileByPath: (name: string) => entries.get(name) ?? null,
    getAbstractFileByPath: (name: string) => entries.get(name) ?? null,
    readBinary: async (target: {path:string}) => vault.adapter.readBinary(target.path),
    createFolder: async () => {},
    createBinary: async (name: string, bytes: ArrayBuffer) => {
      files.set(name, new Uint8Array(bytes));
      const created = {...file, path:name, name:name.split('/').pop()!};
      entries.set(name, created);
      return created;
    },
    modifyBinary: async (target: {path:string}, bytes: ArrayBuffer) => {
      files.set(target.path, new Uint8Array(bytes));
    },
  };
  const file = {path, name:path, stat:{size:original.length,mtime:1}, vault};
  const entries = new Map([[path,file]]);
  return {vault, file, files, entries, path};
}

test('same bytes at a reused path do not belong to the deleted deck', async () => {
  const {vault,file,entries,path} = fixture();
  const deck = await openOffice(vault,fileRef(file));
  entries.set(path,{...file});
  await assert.rejects(deck.save(edited), /이동|변경/);
});

test('rename during backup cannot redirect a save to a replacement', async () => {
  const {vault,file,entries,path} = fixture();
  const deck = await openOffice(vault,fileRef(file));
  const create = vault.adapter.writeBinary;
  vault.adapter.writeBinary = async (name,bytes) => {
    entries.set(path,{...file});
    file.path = '이동.pptx';
    entries.set(file.path,file);
    return create(name,bytes);
  };
  await assert.rejects(deck.save(edited), /이동|변경/);
});

test('undo cannot overwrite a replacement with identical saved bytes', async () => {
  const {vault,file,entries,path} = fixture();
  const deck = await openOffice(vault,fileRef(file));
  const undo = await deck.save(edited);
  entries.set(path,{...file});
  await assert.rejects(undo!(), /이동|변경/);
});

test('truncated backup prevents overwriting the original', async () => {
  const {vault,file,files,path} = fixture();
  const deck = await openOffice(vault,fileRef(file));
  const create = vault.adapter.writeBinary;
  vault.adapter.writeBinary = (name,bytes) => create(name,bytes.slice(0,30));
  await assert.rejects(deck.save(edited));
  assert.deepEqual(files.get(path),original);
});

test('a missing first backup is recreated before the next write', async () => {
  const {vault,file,files,entries,path} = fixture();
  const deck = await openOffice(vault,fileRef(file));
  await deck.save(edited);
  for (const name of files.keys()) if (name !== path) { files.delete(name); entries.delete(name); }
  await deck.save(original);
  assert.ok([...files].some(([name,data]) => name.endsWith('.bak') && Buffer.from(data).equals(edited)));
});

test('a short write is never acknowledged as saved', async () => {
  const {vault,file} = fixture();
  const deck = await openOffice(vault,fileRef(file));
  const modify = vault.modifyBinary;
  vault.modifyBinary = (target,bytes) => modify(target,bytes.slice(0,30));
  await assert.rejects(deck.save(edited));
});

test('conflict copy avoids an unindexed disk file', async () => {
  const {vault,files} = fixture();
  const name = '수정본.pptx';
  files.set(name,original);
  const copy = await createUnique(vault,name,edited);
  assert.equal(copy.name,'수정본 (2).pptx');
  assert.deepEqual(files.get(name),original);
});

test('save as rejects incomplete copies before switching tabs', async () => {
  const {vault} = fixture();
  const create = vault.createBinary;
  vault.createBinary = (name,bytes) => create(name,bytes.slice(0,30));
  await assert.rejects(createUnique(vault,'사본.pptx',edited,true));
});

test('adding a link never replaces unreadable existing relationships', () => {
  const pkg = PptxPackage.open(original);
  const slide = 'ppt/slides/slide1.xml';
  const rels = relsPathFor(slide);
  const broken = new TextEncoder().encode('<Relationships><Relationship');
  pkg.replacePart(rels,broken);
  assert.throws(() => ensureRelationship(pkg,slide,'image',part));
  assert.deepEqual(openZip(pkg.toZip()).read(rels),broken);
});

test('adding an absolute part name cannot overwrite an existing ZIP member', () => {
  const pkg = PptxPackage.open(edited);
  assert.throws(()=>pkg.addPart('/'+part,Uint8Array.of(9)),/already exists/);
  assert.deepEqual(openZip(pkg.toZip()).read(part),Uint8Array.of(1));
});

test('two equivalent part names cannot bypass an earlier deletion', () => {
  const pkg = PptxPackage.open(edited);
  pkg.replacePart('/'+part,null);
  assert.equal(pkg.has(part),false);
  assert.equal(pkg.bytes(part),null);
  pkg.addPart(part,Uint8Array.of(2));
  assert.deepEqual(openZip(pkg.toZip()).read(part),Uint8Array.of(2));
});

// Exercise the real view's save/close methods without starting a host or a browser.
const local = createRequire(resolve('package.json'));
const bundle = local('esbuild').buildSync({
  entryPoints:['src/office/view/PptxView.ts'], bundle:true, write:false, platform:'node',
  format:'cjs', external:['obsidian','electron','*/ui/notice','*/source/documents'],
}).outputFiles[0].text;
const mod = {exports:{}};
new Function('module','require','window',bundle)(mod,(id:string) => {
  if (id === 'obsidian') return new Proxy({}, {get:()=>class {}});
  if (id.endsWith('/source/documents')) return {loadDeck:(_app,file)=>file.deck};
  if (id.endsWith('/ui/notice')) return {miNotice:()=>({hide(){}})};
  return local(id);
},{setTimeout,clearTimeout});
function editor() {
  const {vault,file,files} = fixture();
  const pkg = PptxPackage.open(original);
  const deckEditor = new DeckEditor(pkg,{onChanged(){}});
  const writes: Uint8Array[] = [];
  const loaded = {pkg,path:file.path,policy:{edit:true,copy:true,export:true,cache:true},
    async save(bytes:Uint8Array) { writes.push(bytes); }};
  const view = Object.assign(Object.create(mod.exports.PptxView.prototype),{
    loaded,deckEditor,app:{vault},savedPosition:deckEditor.history.position,
    contentEl:{empty(){}},publishStatus(){},scheduleUi(){},teardown(){ pkg.dispose(); this.loaded=null; },
  });
  const edit = (n:number) => deckEditor.transact('edit',[part],()=>{
    pkg.replacePart(part,Uint8Array.of(n));
    return true;
  });
  return {view,loaded,edit,writes,files,vault};
}

test('close drains an edit made while its final write runs', async () => {
  const {view,edit,writes} = editor();
  edit(1);
  const closing = view.closeDeck();
  edit(2);
  await closing;
  assert.equal(openZip(writes.at(-1)!).read(part)![0],2);
});

test('failed close and failed conflict copy retain the dirty package for retry', async () => {
  const {view,loaded,edit,vault} = editor();
  edit(1);
  loaded.save = async () => { throw Error('locked'); };
  vault.createBinary = async () => { throw Error('full'); };
  await view.closeDeck().catch(()=>{});
  assert.equal(view.hasUnsavedChanges,true);
  assert.equal(loaded.pkg.bytes(part)![0],1);
});

test('close after a failed manual write saves the latest pending notes', async () => {
  const {view,loaded,edit,files} = editor();
  edit(1);
  loaded.save = async () => { throw Error('locked'); };
  const pending = view.save();
  view.viewer = {hasNotesInput:true,commitNotes(){ edit(2); this.hasNotesInput=false; }};
  await Promise.all([pending,view.closeDeck()]);
  const recovery = [...files].find(([name])=>name.includes('수정본'))!;
  assert.equal(openZip(recovery[1]).read(part)![0],2);
});

test('save as commits speaker notes into the copy', async () => {
  const {view,loaded,edit,files} = editor();
  view.viewer = {hasNotesInput:true,commitNotes(){ edit(2); this.hasNotesInput=false; }};
  view.leaf = {openFile:async()=>{}};
  await view.saveAs(loaded,'사본.pptx');
  assert.equal(openZip(files.get('사본.pptx')!).read(part)?.[0],2);
});

test('save as leaves the current tab open for notes typed during the copy', async () => {
  const {view,loaded,files} = editor();
  let switched = false;
  view.leaf = {openFile:async()=>{ switched=true; }};
  view.viewer = {hasNotesInput:false,commitNotes(){}};
  const saving = view.saveAs(loaded,'사본.pptx');
  view.viewer.hasNotesInput=true;
  await saving;
  assert.ok(files.has('사본.pptx'));
  assert.equal(switched,false);
});

test('move waits for notes typed during a save', async () => {
  const {view,edit} = editor();
  edit(1);
  view.viewer = {hasNotesInput:false,commitNotes(){},setDirty(){}};
  const moving = view.flushForMove();
  view.viewer.hasNotesInput=true;
  assert.equal(await moving,false);
});

test('two manual saves keep the later snapshot', async () => {
  const {view,edit,writes} = editor();
  edit(1);
  const first = view.save();
  edit(2);
  await Promise.all([first,view.save()]);
  assert.deepEqual(writes.map(bytes=>openZip(bytes).read(part)![0]),[1,2]);
});

test('two loads awaiting the same close cannot install a stale deck', async () => {
  const {view,edit} = editor();
  edit(1);
  view.settings = {};
  view.generation = 0;
  view.build = ()=>{};
  Object.assign(view.contentEl,{addClass(){},toggleClass(){},addEventListener(){}});
  const first = editor().loaded;
  const second = editor().loaded;
  const slow = Promise.withResolvers();
  const replacing = view.onLoadFile({extension:'pptx',deck:slow.promise});
  await view.onLoadFile({extension:'pptx',deck:second});
  slow.resolve(first);
  await replacing;
  assert.ok(view.loaded === second);
});

test('close catches notes typed after its first write started', async () => {
  const {view,edit,writes} = editor();
  edit(1);
  view.viewer = {hasNotesInput:false,setDirty(){},commitNotes(){
    if (this.hasNotesInput) { edit(2); this.hasNotesInput=false; }
  }};
  const closing = view.closeDeck();
  view.viewer.hasNotesInput=true;
  await closing;
  assert.equal(openZip(writes.at(-1)!).read(part)![0],2);
});

test('close retains notes that the editor could not commit', async () => {
  const {view} = editor();
  view.viewer = {hasNotesInput:true,commitNotes(){}};
  await view.closeDeck().catch(()=>{});
  assert.equal(view.saveStatus?.state,'pending');
});

test('a conflict copy stays a pptx after an extension change', async () => {
  const {view,loaded,edit,files} = editor();
  edit(1);
  loaded.path = '이동.zip';
  loaded.save = async () => { throw Error('extension'); };
  await view.closeDeck();
  assert.ok([...files.keys()].some(name=>name.includes('수정본') && name.endsWith('.pptx')));
});

test('a failed second write preserves the last good manual save', async () => {
  const {vault,file,files,path} = fixture();
  const deck = await openOffice(vault,fileRef(file));
  await deck.save(edited);
  vault.modifyBinary = async () => {
    files.set(path,original.slice(0,30));
    throw Error('short write');
  };
  await assert.rejects(deck.save(original));
  assert.ok([...files].some(([name,bytes])=>name.endsWith('.bak') && Buffer.from(bytes).equals(edited)));
});

test('a valid large numeric relationship id cannot be reused by rounding', () => {
  const existing = 'rId9007199254740992';
  const attrs = {Id:existing,Type:'layout',Target:'layout.xml'};
  const root = {getElementsByTagName:()=>[{localName:'Relationship',getAttribute:(k:string)=>attrs[k]??null}],appendChild(){}};
  const pkg = {xml:()=>({documentElement:root,createElementNS:()=>({setAttribute(){}})}),markDirty(){},invalidateRels(){}};
  assert.notEqual(ensureRelationship(pkg,'ppt/slides/slide1.xml','image',part),existing);
});

test('two conflict copies reserve distinct names before vault events', async () => {
  const {vault,files} = fixture();
  const create = vault.createBinary;
  vault.createBinary = async (name,bytes) => {
    await new Promise(resolve=>setImmediate(resolve));
    return create(name,bytes);
  };
  const copies = await Promise.all([original,edited].map(bytes=>createUnique(vault,'수정본.pptx',bytes)));
  assert.notEqual(copies[0].path,copies[1].path);
  assert.deepEqual(files.get(copies[0].path),original);
  assert.deepEqual(files.get(copies[1].path),edited);
});

test('denied protected close resolves without exporting plaintext', async () => {
  const {view,loaded,edit,files} = editor();
  edit(1);
  loaded.protected=true;
  loaded.save = async () => { throw Error('denied'); };
  await view.onUnloadFile();
  assert.equal(files.size,1);
  assert.equal(view.hasUnsavedChanges,true);
});

test('quit guard includes uncommitted notes and in-flight saves', () => {
  const code = local('esbuild').buildSync({
    entryPoints:['src/office/register.ts'], bundle:true, write:false, platform:'node',
    format:'cjs', packages:'external', external:['./view/PptxView','../ui/*','../editor/*','../views/*','./source/*','./source','./view/preview'],
  }).outputFiles[0].text;
  const registration = {exports:{}};
  const {view} = editor();
  view.register = ()=>{};
  const bindings = new Map();
  const plugin = {
    app:{workspace:{on:(name,fn)=>bindings.set(name,fn)}},
    registerDomEvent:(win,name,fn)=>bindings.set(win,fn),
    registerView:(_name,create)=>create({}),register(){},registerEvent(){},registerExtensions(){},
    addCommand:()=>({}),registerMarkdownPostProcessor(){},registerEditorExtension(){},
  };
  const win = {};
  new Function('module','require','window','IntersectionObserver',code)(registration,(id:string) => {
    if (id === './view/PptxView') return {PptxView:class {constructor(){return view;}}};
    if (id === '@codemirror/view') return {WidgetType:class {},ViewPlugin:{fromClass(){}}};
    return {};
  },win,class {});
  registration.exports.installOffice(plugin,{});
  const guarded = (w:object) => {
    const event = new Event('beforeunload',{cancelable:true});
    bindings.get(w)?.({preventDefault:()=>event.preventDefault()});
    return event.defaultPrevented;
  };
  assert.equal(guarded(win),false);
  view.viewer={hasNotesInput:true};
  assert.equal(guarded(win),true,'notes');
  view.viewer.hasNotesInput=false;
  view.saving=Promise.resolve(true);
  assert.equal(guarded(win),true,'save after undo');
});
