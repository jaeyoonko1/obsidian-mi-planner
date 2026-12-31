import { DeckEditor } from '../../src/office/edit/DeckEditor';
import "./dom";
import "../bugs-office-edit.test";
export { scatterPixels } from "./wp72e.test";
import "./animation.test";
import "./bullet.test";
import "./chartLimits.test";
import "./color.test";
import "./comboChart.test";
import "./duplicateSlide.test";
import "./emptyTextBody.test";
import "./geometry.test";
import "./presentButton.test";
import "./selectionOverlay.test";
import "./slideModel.test";
import "./slideRef.test";
import "./transition.test";
import "./xml.test";
import "./hyperlinks.test";
import "./hiddenSlides.test";
import "./lookupKeys.test";
import "./presenter.test";
import "./slides.test";
import { PptxPackage } from '../../src/office/pptx/package';
import { rebuildDeck, rebuildSlideAt } from '../../src/office/pptx/parse';
import { renderSlide } from '../../src/office/render/renderSlide';
import { writeZip } from '../../src/import/zip';
import { blankPresentation } from '../../src/office/source/create';
import { Selection } from '../../src/office/edit/Selection';
import { insertTextBox } from '../../src/office/edit/insertCommands';
export { applyTextFormat, textState, alignParagraph, stepFontSize, clearTextFormat } from '../../src/office/edit/formatCommands';
export { insertTable } from '../../src/office/edit/insertCommands';
import { newSlide, duplicateCurrentSlide } from '../../src/office/edit/slideCommands';
import { runTests } from './browserSuite';

export function run(parts: [string,number[]][]) {
  const bytes = writeZip(new Map(parts.map(([path,data])=>[path,new Uint8Array(data)])));
  const pkg = PptxPackage.open(bytes);
  const seen = new Set<string>();
  const xml = pkg.xml.bind(pkg);
  pkg.xml = path => { seen.add(path); return xml(path); };
  const deck = rebuildDeck(pkg,'시험');
  renderSlide(deck,deck.slides[0]);
  if (!seen.has('ppt/slides/slide1.xml') || [...seen].some(path=>/slides\/slide[2-9]|notesSlides|docProps/.test(path)))
    throw Error('첫 화면 파싱 범위 ' + [...seen]);
  const next = deck.slides[1];
  const editor = new DeckEditor(pkg,{onChanged(){}});
  const main = 'ppt/presentation.xml';
  editor.transact('제목 편집', [main,deck.slides[0].partPath], () => {
    pkg.xml(deck.slides[0].partPath)!.documentElement.setAttribute('draft','true');
    return true;
  });
  if (pkg.dirtyPartPaths.includes(main)) throw Error('변경하지 않은 파트가 저장 대상에 포함됨');
  const path = deck.slides[0].partPath;
  const doc = pkg.xml(path)!;
  doc.documentElement.setAttribute('unknown','kept');
  doc.getElementsByTagNameNS('*','t')[0].textContent='합성 수정';
  pkg.markDirty(path);
  if (!rebuildSlideAt(pkg,deck,0) || deck.slides[1] !== next) throw Error('다른 장 변경');
  const reopened = PptxPackage.open(pkg.toZip());
  const first = reopened.xml(path)!;
  if (first.documentElement.getAttribute('unknown') !== 'kept' || first.getElementsByTagNameNS('*','t')[0].textContent !== '합성 수정')
    throw Error('저장 실패');
  reopened.dispose();
  pkg.dispose();
  const blank = PptxPackage.open(blankPresentation());
  const fresh = rebuildDeck(blank,'새 프레젠테이션');
  const context = {deck:fresh,slide:fresh.slides[0],pkg:blank,selection:new Selection(),editor:new DeckEditor(blank,{onChanged(){}})};
  if (!insertTextBox(context) || newSlide(context)!==1) throw Error('새 문서 편집 실패');
  const copy = PptxPackage.open(blank.toZip());
  const saved = rebuildDeck(copy,'다시 열기');
  if (saved.slides.length!==2 || saved.slides[0].shapes.length!==1) throw Error('새 문서 왕복 실패');
  copy.dispose();
  blank.dispose();
  return runTests();
}

import { PptxView } from '../../src/office/view/PptxView';
import { registerOfficeSource } from '../../src/office/source';
import { preview } from '../../src/office/view/preview';

const file = { path:'합성.pptx', name:'합성.pptx',basename:'합성',extension:'pptx',stat:{size:4,mtime:1} };
const app = { vault:{getFileByPath:()=>file,readBinary:async()=>Uint8Array.of(1,2,3,4).buffer} };
let view:PptxView;
let editable = true, canCopy = false;
let savedBytes:Uint8Array;
let bytes:Uint8Array;
export async function restore(data:string) {
  // Closing now saves pending edits. Finish it before installing the next fixture.
  await view.onUnloadFile(file);
  bytes = Uint8Array.from(atob(data),c=>c.charCodeAt(0));
  editable = canCopy = true;
  await view.onLoadFile(file);
}
export async function changePolicy(edit:boolean, copy:boolean) {
  await view.onUnloadFile(file);
  editable = edit;
  canCopy = copy;
  await view.onLoadFile(file);
}
export function base64(bytes:Uint8Array) {
  let result='';
  for(let i=0;i<bytes.length;i+=32768) result+=String.fromCharCode(...bytes.subarray(i,i+32768));
  return btoa(result);
}
export function saved() { return base64(savedBytes); }
export async function mount(parts:[string,number[]][]) {
  bytes = writeZip(new Map(parts.map(([path,data])=>[path,new Uint8Array(data)])));
  registerOfficeSource({
    id:'fixture',label:'합성',matches:()=>true,
    open:async()=>({bytes,revision:'test',policy:{edit:editable,copy:canCopy,export:false,cache:false}}),
    save:async(_,data)=>{savedBytes=bytes=data;return {revision:'saved'};},
  });
  view = new PptxView({app});
  view.file = file;
  await view.onLoadFile(file);
  const card = await preview(app,file,'3');
  if (card.dataset.slideIndex !== '3' || !card.width) throw Error('미리 보기 실패');
}
export function blocked() {
  return !view.contentEl.dispatchEvent(new ClipboardEvent('copy',{cancelable:true})) &&
    !view.contentEl.dispatchEvent(new ClipboardEvent('cut',{cancelable:true}));
}
export async function reopen() {
  await view.onUnloadFile(file);
  editable = false;
  await view.onLoadFile(file);
}

export async function blockedExports() {
  await view.exportCurrentSlide();
}

import { importSlides } from '../../src/office/clipboard/importSlides';
import { readClipboard, writeClipboard, clearClipboard } from '../../src/office/clipboard/system';
import { GVML_FORMAT, SLIDES_FORMAT } from '../../src/office/clipboard';
export function priority() {
  const native = window.require, clip = window.clip;
  const bytes = Uint8Array.of(1,2);
  writeClipboard({ format:GVML_FORMAT, bytes });
  clip.bytes.set(SLIDES_FORMAT, Uint8Array.of(3));
  const results = [readClipboard(false).office?.format];
  clip.bytes.set(GVML_FORMAT,Uint8Array.of(4));
  results.push(readClipboard(false).office?.format);
  clip.text='입력';
  results.push(readClipboard(true).text);
  window.require = () => {throw Error('no bridge')};
  writeClipboard({format:GVML_FORMAT,bytes});
  results.push(readClipboard(false).office?.format);
  window.require=native;
  clearClipboard();
  clip.bytes.clear();
  clip.writes=0;
  clip.text='';
  return results;
}

export function foreignSlides(data:string) {
  const bytes = Uint8Array.from(atob(data),c=>c.charCodeAt(0));
  const pkg = PptxPackage.open(blankPresentation());
  const deck = rebuildDeck(pkg,'빈 문서');
  const editor = new DeckEditor(pkg,{onChanged(){}});
  const ctx = {deck,slide:deck.slides[0],pkg,selection:new Selection(),editor,policy:{edit:true,copy:true,cache:false,export:false}};
  const count = () => pkg.xml('ppt/presentation.xml')!.querySelectorAll('sldMasterId').length;
  const initial = pkg.partPaths().length;
  importSlides(ctx,bytes,true);
  if (count()!==1 || !editor.undo() || initial!==pkg.partPaths().length) throw Error('대상 테마 또는 취소 실패');
  importSlides(ctx,bytes);
  if (count()!==2) throw Error('원본 테마 없음');
  importSlides(ctx,bytes);
  if (count()!==2) throw Error('마스터가 중복됨');
  const saved = pkg.toZip();
  const reopened = PptxPackage.open(saved);
  const result = rebuildDeck(reopened,'다시 열기');
  if (result.slides.length!==5 || !result.slides[1].shapes.length) throw Error('슬라이드 가져오기 실패');
  pkg.dispose();
  reopened.dispose();
  return base64(saved);
}

import { miniDeckParts, REL } from './miniDeck';
import { encodeSelection } from '../../src/office/clipboard/copy';
import { copySelection, cutSelection, duplicateSelection } from '../../src/office/edit/commands';
import { paste } from '../../src/office/clipboard/paste';

export function roundTripNotes() {
  const parts = miniDeckParts([{notes:'합성 노트'},{}]);
  const file = 'ppt/slides/_rels/slide1.xml.rels';
  parts[file] = parts[file].replace('</Relationships>',
    '<Relationship Id="rId3" Type="'+REL+'/slide" Target="slide2.xml"/>'+
    '<Relationship Id="rId4" Type="'+REL+'/hyperlink" TargetMode="External" Target="#example"/></Relationships>');
  parts['ppt/slides/slide1.xml'] = parts['ppt/slides/slide1.xml'].replace('<a:t>',
    '<a:rPr><a:hlinkClick r:id="rId3"/><a:hlinkMouseOver r:id="rId4"/></a:rPr><a:t>');
  const pkg = PptxPackage.open(writeZip(new Map(Object.entries(parts).map(([key,value])=>[key,new TextEncoder().encode(value)]))));
  const deck = rebuildDeck(pkg,'합성');
  const editor = new DeckEditor(pkg,{onChanged(){}});
  const ctx = {pkg,deck,editor,slide:deck.slides[0],selection:new Selection(),policy:{edit:true,copy:true,cache:false,export:false}};
  const data = encodeSelection(ctx)!;
  ctx.policy.copy=false;
  for (const ids of [[],['2']]) {
    ctx.selection.set(0,ids);
    if (copySelection(ctx) || cutSelection(ctx) || duplicateSelection(ctx) || duplicateCurrentSlide(ctx)>=0 || encodeSelection(ctx)) throw Error('복사 권한');
  }
  ctx.policy.copy=true;
  const native=window.require;
  window.require=()=>{throw Error('no bridge')};
  if (cutSelection(ctx) || editor.canUndo) throw Error('임시 복사 데이터 손실');
  window.require=native;
  clearClipboard();
  ctx.selection.clear();
  const other={...ctx,slide:deck.slides[1]};
  if (!cutSelection(other) || pkg.rels(deck.slides[0].partPath).has('rId3')) throw Error('잘라낸 슬라이드의 링크가 남음');
  if (!editor.undo() || !pkg.rels(deck.slides[0].partPath).has('rId3')) throw Error('링크 복원 실패');
  ctx.policy.edit=false;
  if (paste(ctx,{office:data},'source',0,()=>{})) throw Error('편집 권한');
  ctx.policy.edit=true;
  importSlides(ctx,data.bytes);
  const saved = PptxPackage.open(pkg.toZip());
  const reopened = rebuildDeck(saved,'저장');
  const slide = reopened.slides[1].partPath;
  const notes = saved.relByKind(slide,'notesSlide')!.target;
  if (reopened.slides[1].notes!=='합성 노트' || saved.relByKind(notes,'slide')?.target!==slide ||
    saved.xml(slide)!.querySelector('hlinkClick') || saved.relByKind(slide,'hyperlink')?.target!=='#example') throw Error('노트 또는 링크 연결');
  saved.dispose();
  pkg.dispose();
}
