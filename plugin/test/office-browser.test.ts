import { inflateSync } from 'node:zlib';
import { scatterFixture } from './office/scatterFixture';
import { buildPdf, pointSize } from '../src/office/export/pdf';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeZip as store } from '../src/import/zip';
import { openZip } from '../src/office/ooxml/zip';
import { caretFixture, measureCaretClick } from './office/caretFixture';
import { pptMergeCases } from './office/ppt-merge.test';
import { pptTextCases } from './office/pptText';

const local = createRequire(resolve('package.json'));
async function officeBundle() {
  const { build } = local('esbuild');
  return build({
    entryPoints:['test/office/browser.ts'], bundle:true, write:false, platform:'browser',
    format:'iife',globalName:'officeTest',
    plugins:[{name:'browser-host', setup(b) {
      b.onResolve({filter:/^(obsidian|node:zlib|node:crypto|node:fs)$/}, ({path})=>({path,namespace:'test'}));
      b.onLoad({filter:/.*/,namespace:'test'}, ({path})=>({ contents:path === 'obsidian'
        ? [
          'export function setIcon(el,name){el.dataset.icon=name} export function setTooltip(){}',
          'export class Scope { register(){} }',
          'export class Notice { constructor(message){window.lastNotice=message} }',
          'export class FileView { constructor(leaf){this.leaf=leaf;this.app=leaf.app;this.contentEl=document.body.createDiv();window.officeView=this} }',
          'export class Menu {} export class FuzzySuggestModal {} export class SuggestModal {} export class Setting {} export class Modal {}',
        ].join('\n')
        : path === 'node:fs' ? 'export function readFileSync(){throw Error("Unexpected file read")}'
        : path === 'node:crypto' ? 'export const randomUUID = () => crypto.randomUUID(); export function createHash(){throw Error("Unexpected vault fallback")}'
        : 'export function deflateRawSync(bytes){return bytes} export function inflateRawSync(){throw Error("unexpected compression")} export function deflateSync(){throw Error("unexpected PDF")}' }));
    }}],
  });
}
test('Chromium · 첫 장 지연 파싱, 단일 장 편집, 미지 XML 보존과 원본 단위 시험', async () => {
  const { chromium } = local('playwright');
  const bundle = await officeBundle();
  const browser = await chromium.launch({channel:'chrome',args:['--disable-background-networking','--disable-sync','--no-first-run']});
  try {
    const page = await browser.newPage({offline:true,viewport:{width:1440,height:900}});
    page.setDefaultTimeout(5000);
    const errors:string[] = [];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*', route=>route.abort());
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    const zip = openZip(readFileSync('test/fixtures/office/basic.pptx'));
    const parts = zip.names().map(name=>[name,Array.from(zip.read(name)!)]);
    await page.addStyleTag({content:['tokens','office'].map(name=>readFileSync('styles/'+name+'.css','utf8')).join('\n')+
      'body{margin:0}.pptx-view{height:100vh}.pptx-view *{box-sizing:border-box}button{font:inherit}'});
    const first = await page.evaluate(async parts=>{
      const layout = new Promise((resolve,reject)=>{
        const timeout = setTimeout(()=>reject(Error('Slide layout timed out')),5000);
        const observer = new ResizeObserver(()=>{
          const slide = document.querySelector('.pptx-canvas .pptx-slide');
          if (!slide?.style.transform || !slide.getBoundingClientRect().width) return;
          clearTimeout(timeout);
          observer.disconnect();
          resolve({rect:slide.getBoundingClientRect().toJSON(),chrome:!!document.querySelector('.pptx-thumb, .pptx-ribbon-tab')});
        });
        const mounted = new MutationObserver(()=>{
          const canvas = document.querySelector('.pptx-canvas');
          if (canvas) { mounted.disconnect(); observer.observe(canvas); }
        });
        mounted.observe(document.body,{childList:true,subtree:true});
      });
      await window.officeTest.mount(parts);
      return layout;
    },parts);
    const slide = page.locator('.pptx-canvas .pptx-slide');
    assert.equal(await slide.count(),1,await page.locator('body').innerText());
    await page.waitForFunction(()=>performance.getEntriesByName('mi-office:first-slide').length);
    assert.equal(await page.evaluate(()=>window.officeTest.blocked()),true);
    await page.waitForSelector('.pptx-ribbon-tab');
    assert.equal(await page.locator('.pptx-ruler').count(),0);
    assert.equal(await page.locator('.pptx-thumb').count(),5);
    assert.equal(first.chrome,false);
    assert.deepEqual(await slide.evaluate(el=>el.getBoundingClientRect().toJSON()),first.rect);
    const stage = await page.locator('.pptx-stage').boundingBox();
    const gaps = [first.rect.left-stage.x,stage.x+stage.width-first.rect.right,
      first.rect.top-stage.y,stage.y+stage.height-first.rect.bottom];
    assert.ok(Math.abs(Math.min(...gaps)-24)<1,JSON.stringify(gaps));
    const groups = await page.locator('.pptx-ribbon-group').count();
    await page.setViewportSize({width:620,height:700});
    const more = page.locator('.pptx-ribbon-more');
    await more.click();
    assert.ok(await page.locator('.pptx-ribbon-overflow .pptx-ribbon-group:visible').count()>0);
    await page.setViewportSize({width:2200,height:900});
    await more.waitFor({state:'hidden'});
    assert.equal(await page.locator('.pptx-ribbon-body .pptx-ribbon-group').count(),groups);
    await page.setViewportSize({width:1440,height:900});
    assert.deepEqual(await page.evaluate(()=>performance.getEntriesByType('measure')
      .map(m=>m.name).filter(n=>n.startsWith('mi-office:')).sort()),
      ['layout','next-frame','parse','read','ribbon','slide-dom','zip'].map(n=>'mi-office:'+n));
    assert.equal(await page.evaluate(()=>!document.querySelector('.pptx-view').dispatchEvent(
      new Event('dragstart',{cancelable:true}))),true);
    await page.evaluate(()=>window.officeTest.blockedExports());
    assert.match(await page.evaluate(()=>window.lastNotice),/내보내기/);
    if (process.env.MI_OFFICE_SCREENS === '1') for (const theme of ['light','dark']) {
      await page.evaluate(theme=>document.body.className='theme-'+theme,theme);
      await page.evaluate(async () => { await Promise.all(document.getAnimations().filter(a=>a instanceof CSSTransition).map(a=>a.finished)); });
      await page.screenshot({path:'../qa/screens/WP-48/chromium-'+theme+'.png'});
    }
    await slide.click({position:{x:5,y:5}});
    await page.keyboard.press('Alt+Equal');
    const input = page.locator('.pptx-equation textarea');
    await input.fill('x^2');
    assert.equal(await page.locator('.pptx-equation math msup').count(),1);
    await page.locator('.pptx-equation [data-confirm]').click();
    assert.equal(await slide.locator('math msup').count(),1);
    await page.keyboard.press('Control+z');
    assert.equal(await slide.locator('math').count(),0);
    await slide.locator('[data-editable="1"]').first().dblclick();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText('편집 왕복');
    await page.keyboard.press('Control+s');
    await page.waitForFunction(()=>window.lastNotice==='저장했어요.');
    await page.evaluate(()=>window.officeTest.reopen());
    assert.match(await slide.innerText(),/편집 왕복/);
    assert.equal(await page.locator('.pptx-ribbon').count(),0);
    assert.equal(await page.locator('.pptx-toolbar').textContent(),'읽기 전용찾기' , '읽기 전용');
    assert.deepEqual(errors,[]);
    assert.equal(await page.evaluate(()=>!document.querySelector('.pptx-view').dispatchEvent(
      new ClipboardEvent('paste',{cancelable:true}))),true,'read-only paste');
    await page.evaluate(async ()=>{
      await window.officeTest.changePolicy(true,true);
      const clip = window.clip = {
        bytes:new Map(), html:'', text:'', writes:0,
        has(f){return this.bytes.has(f)}, readBuffer(f){return this.bytes.get(f) ?? new Uint8Array()},
        writeBuffer(f,b){this.writes++;this.bytes.clear();this.bytes.set(f,b)},
        readImage(){return {isEmpty:()=>true}},readText(){return this.text},readHTML(){return this.html}
      };
      window.require = name=>name==='electron'?{clipboard:clip}:{Buffer:Uint8Array};
      window.Buffer=Uint8Array;
    });
    await slide.click({position:{x:4,y:4}});
    const results = '../qa/results/office/';
    mkdirSync(results,{recursive:true});
    const title = slide.locator('[data-editable="1"]').first();
    await title.dblclick();
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Alt+Equal');
    await input.fill('\\frac{1}{2}');
    await page.locator('.pptx-equation [data-confirm]').click();
    assert.equal(await title.locator('mfrac').count(),1);
    assert.match(await title.textContent(),/편12집 왕복/);
    await title.locator('[data-run]').last().dblclick();
    await page.keyboard.press('End');
    await page.keyboard.insertText('끝');
    await page.keyboard.press('Control+s');
    await page.evaluate(()=>window.officeTest.changePolicy(true,true));
    assert.match(await title.textContent(),/편12집 왕복끝/);
    writeFileSync(results+'inline.pptx',Buffer.from(await page.evaluate(()=>window.officeTest.saved()),'base64'));
    await slide.click({position:{x:4,y:4}});
    const gvml = 'Art::GVML ClipFormat', slides = 'PowerPoint 14.0 Slides Package';
    assert.deepEqual(await page.evaluate(()=>window.officeTest.priority()),[gvml,slides,'입력',gvml]);
    const original = await page.evaluate(()=>window.officeTest.saved());
    for (const kind of ['shapes','group','picture','excel-chart','slides']) {
      await page.evaluate(data=>window.officeTest.restore(data),original);
      await slide.click({position:{x:4,y:4}});
      if (kind==='shapes') {
        await page.keyboard.press('Alt+Equal');
        await input.fill('\\frac{x}{2}');
        await page.locator('.pptx-equation [data-confirm]').click();
        assert.ok(await page.locator('.pptx-viewer').evaluate(el=>el===document.activeElement));
      }
      const before = await slide.locator('[data-selectable="1"]').count();
      const src = openZip(readFileSync('test/fixtures/office/clip-'+kind+'.zip'));
      const bytes = store(new Map(src.names().map(name=>[name,src.read(name)!])));
      if (kind==='slides') {
        const foreign = Buffer.from(await page.evaluate(data=>window.officeTest.foreignSlides(data),Buffer.from(bytes).toString('base64')),'base64');
        validatePackage(openZip(foreign));
        writeFileSync(results+'foreign-slides.pptx',foreign);
      }
      const format = kind==='slides'?slides:gvml;
      await page.evaluate(([format,data])=>window.clip.writeBuffer(format,Uint8Array.from(atob(data),c=>c.charCodeAt(0))),[format,Buffer.from(bytes).toString("base64")]);
      await page.keyboard.press('Control+v');
      await page.waitForSelector('.pptx-paste-options');
      if (kind==='shapes') {
        const count = await slide.locator('[data-selectable="1"]').count();
        assert.equal(count,before+3);
        assert.equal(await slide.locator('mfrac').count(),2);
        await page.keyboard.press('Control+v');
        assert.equal(await slide.locator('[data-selectable="1"]').count(),count+3);
        await page.keyboard.press('Control+z');
        assert.equal(await slide.locator('[data-selectable="1"]').count(),count);
        await page.keyboard.press('Control+z');
        await page.keyboard.press('Control+v');
        await page.locator('.pptx-paste-options > button').click();
        await page.locator('.pptx-paste-options').getByText('대상 테마 사용').click();
        assert.equal(await slide.locator('[data-selectable="1"]').count(),count);
      }
      await page.keyboard.press('Control+c');
      assert.equal(await page.evaluate(()=>window.clip.writes),2,kind+' copied exactly once');
      const copied = await page.evaluate(format=>window.officeTest.base64(window.clip.readBuffer(format)),format);
      const output = Buffer.from(copied,'base64');
      assert.ok(openZip(output).has('[Content_Types].xml'));
      writeFileSync(results+'chromium-copy-'+kind+'.zip',output);
      await page.evaluate(()=>window.clip.writes=0);
      await page.keyboard.press('Control+s');
      await page.waitForFunction(()=>window.lastNotice==='저장했어요.');
      const saved = Buffer.from(await page.evaluate(()=>window.officeTest.saved()),'base64');
      const reopened = openZip(saved);
      validatePackage(reopened);
      writeFileSync(results+'paste-'+kind+'.pptx',saved);
      await page.evaluate(()=>window.officeTest.changePolicy(true,true));
      await slide.click({position:{x:4,y:4}});
    }
    assert.equal(await page.locator('.pptx-thumb').count(),7);
    const multi = openZip(readFileSync('test/fixtures/office/clip-slides.zip'));
    const slidePackage = store(new Map(multi.names().map(name=>[name,multi.read(name)!])));
    await page.evaluate(([format,data])=>window.clip.writeBuffer(format,Uint8Array.from(atob(data),c=>c.charCodeAt(0))),
      [slides,Buffer.from(slidePackage).toString('base64')]);
    await page.keyboard.press('Control+v');
    assert.equal(await page.locator('.pptx-thumb').count(),9);
    await page.locator('.pptx-paste-options > button').click();
    await page.locator('.pptx-paste-options').getByText('그림',{exact:true}).click();
    await page.waitForFunction(()=>!document.querySelector('.pptx-paste-options'));
    assert.equal(await page.locator('.pptx-thumb').count(),7);
    await page.waitForFunction(()=>document.querySelector('.pptx-canvas img')?.naturalWidth);
    const dimensions = await slide.locator('img').evaluateAll(images=>images.map(img=>[img.naturalWidth,img.naturalHeight,img.dataset.mediaPath]));
    assert.ok(dimensions.some(([w,h])=>h>w),'two-slide picture '+JSON.stringify(dimensions));
    await page.evaluate(data=>window.officeTest.restore(data),original);
    await slide.click({position:{x:4,y:4}});
    await page.evaluate(()=>{window.clip.bytes.clear(); window.clip.html='<table><tr><td colspan="2" style="background-color:#ffcc00;text-align:center;color:#336699;font-weight:bold">표</td></tr><tr><td>A</td><td>B</td></tr></table>';});
    await page.keyboard.press('Control+v');
    await page.keyboard.press('Control+s');
    const table = Buffer.from(await page.evaluate(()=>window.officeTest.saved()),'base64');
    const xml = new TextDecoder().decode(openZip(table).read('ppt/slides/slide1.xml')!);
    for (const pattern of [/gridSpan="2"/,/FFCC00/i,/336699/,/algn="ctr"/,/b="1"/]) assert.match(xml,pattern);
    writeFileSync(results+'paste-table.pptx',table);
    await page.evaluate(()=>{window.clip.html=''; window.clip.text='';});
    await page.locator('.pptx-thumb').nth(4).click();
    assert.equal(await page.locator('.pptx-paste-options').count(),0,'options dismissed on navigation');
    const math = slide.locator('.pptx-math');
    await math.dblclick();
    assert.match(await input.inputValue(),/^E=mc\^/);
    await input.fill('\\begin{aligned}x&=1\\\\y&=2\\end{aligned}');
    if (process.env.MI_OFFICE_SCREENS === '1') for (const theme of ['light','dark']) {
      await page.evaluate(theme=>document.body.className='theme-'+theme,theme);
      await page.screenshot({path:'../qa/screens/WP-48/equation-'+theme+'.png'});
    }
    await page.locator('.pptx-equation [data-confirm]').click();
    await page.keyboard.press('Control+s');
    const equations = Buffer.from(await page.evaluate(()=>window.officeTest.saved()),'base64');
    const eqXml = decode(openZip(equations).read('ppt/slides/slide5.xml')!);
    assert.doesNotMatch(eqXml,/<mc:Fallback/);
    assert.match(eqXml,/<m:t>&amp;<\/m:t>/);
    writeFileSync(results+'equation.pptx',equations);
    await page.locator('.pptx-thumb').first().click();
    await page.evaluate(()=>window.officeTest.roundTripNotes());
    await page.evaluate(()=>window.officeTest.changePolicy(false,true));
    await page.locator('.pptx-thumb').first().click();
    await page.evaluate(()=>window.clip.bytes.clear());
    await page.keyboard.press('Control+c');
    assert.ok(await page.evaluate(format=>window.clip.has(format),slides),'read-only slide copy');
    await page.keyboard.press('Control+Shift+s');
    assert.match(await page.evaluate(()=>window.lastNotice),/다른 이름/);
    const xy = openZip(scatterFixture());
    const raster = await page.evaluate(parts=>window.officeTest.scatterPixels(parts,window.officeTest.base64),
      xy.names().map(path=>[path,new TextDecoder().decode(xy.read(path)!)]));
    const rgb = Buffer.from(raster.data,'base64');
    const size = pointSize(raster.width,raster.height);
    const pdf = Buffer.from(buildPdf([{width:raster.width,height:raster.height,pointWidth:size.width,pointHeight:size.height,rgb}]));
    const imageOffset = pdf.indexOf('stream\n',pdf.indexOf('/Subtype /Image'))+7;
    assert.ok(inflateSync(pdf.subarray(imageOffset)).equals(rgb));
    const result = await page.evaluate(parts=>window.officeTest.run(parts),parts);
    assert.deepEqual(result.errors,[]);
    assert.equal(result.count,273);
    assert.deepEqual(errors,[]);
    console.log('PPT Chromium cases',result.count);
  } finally { await browser.close(); }
});

test('WP-54 · Chromium 편집과 닫기', async t => {
  const { chromium } = local('playwright');
  const browser = await chromium.launch({channel:'chrome',args:['--disable-background-networking','--disable-sync','--no-first-run']});
  try {
    const page = await browser.newPage({offline:true,viewport:{width:1440,height:900}});
    page.setDefaultTimeout(3000);
    await page.route('**/*',route=>route.abort());
    await page.addScriptTag({content:(await officeBundle()).outputFiles[0].text});
    await page.addStyleTag({content:['tokens','office'].map(name=>readFileSync('styles/'+name+'.css','utf8')).join('\n')+
      'body{margin:0}.pptx-view{height:100vh}.pptx-view *{box-sizing:border-box}'});
    const original = openZip(readFileSync('test/fixtures/office/basic.pptx'));
    const parts = new Map(original.names().map(name=>[name,original.read(name)!]));
    const path = 'ppt/slides/slide1.xml';
    parts.set(path,new TextEncoder().encode(decode(parts.get(path)!).replace('<a:p><a:r><a:rPr lang="ko-KR" altLang="en-US"/><a:t>합성 공정 보고</a:t></a:r></a:p>',
      '<a:p><a:pPr algn="l"/><a:r><a:rPr b="1"/><a:t>abc</a:t></a:r><a:r><a:rPr i="1"/><a:t>def</a:t></a:r></a:p><a:p><a:r><a:t>ghi</a:t></a:r></a:p>')));
    const data = Buffer.from(store(parts)).toString('base64');
    await page.evaluate(parts=>window.officeTest.mount(parts),[...parts].map(([name,bytes])=>[name,[...bytes]]));
    const slide = page.locator('.pptx-canvas .pptx-slide');
    const title = slide.locator('[data-editable="1"]').first();
    const key = (key:string)=>page.keyboard.press(key);
    const saved = async (n=1) => {
      const zip = openZip(Buffer.from(await page.evaluate(()=>window.officeTest.saved()),'base64'));
      assert.deepEqual(zip.read('ppt/slides/slide2.xml'),original.read('ppt/slides/slide2.xml'));
      return decode(zip.read('ppt/slides/slide'+n+'.xml')!);
    };
    const firstBody = async () => (await saved()).match(/<p:txBody>[\s\S]*?<\/p:txBody>/)![0];
    const lines = async () => Array.from((await firstBody()).matchAll(/<a:p(?:\/>|>[\s\S]*?<\/a:p>)/g),
      m=>Array.from(m[0].matchAll(/<a:t[^>]*>([^<]*)<\/a:t>/g),t=>t[1]).join(''));
    const check = (label:string, run:()=>Promise<void>) => t.test(label,async ()=>{
      await page.evaluate(data=>window.officeTest.restore(data),data);
      await page.waitForSelector('.pptx-ribbon');
      await page.locator('.pptx-viewer').focus();
      await run();
    });
    await pptTextCases(page,check,saved);
    await pptMergeCases(page,check);
    await check('WP-72 E · 서식 붙여넣기 옵션과 커서에서 실행 취소',async ()=>{
      await title.locator('[data-run]').first().click();
      await key('Control+Home');
      await key('ArrowRight');
      const paste = () => title.evaluate(box=>{
        const dt = new DataTransfer();
        dt.setData('text/html','<b style="font-size:19pt">m<sup>2</sup></b>');
        dt.setData('text/plain','m2');
        box.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:dt}));
      });
      await paste();
      assert.equal(await title.textContent(),'am2bcdefghi');
      await key('Control+z');
      assert.equal(await title.textContent(),'abcdefghi');
      await key('Control+y');
      assert.equal(await title.textContent(),'am2bcdefghi');
      await key('Control+z');
      assert.equal(await title.textContent(),'abcdefghi');
      await paste();
      await page.locator('.pptx-paste-options button').first().click();
      if (process.env.MI_OFFICE_SCREENS === '1') for (const theme of ['light','dark']) {
        await page.evaluate(theme=>document.body.className='theme-'+theme,theme);
        await page.screenshot({path:'../qa/screens/WP-72/chromium-paste-'+theme+'.png'});
      }
      await page.locator('.pptx-paste-options button').filter({hasText:'원본 서식 유지'}).click();
      assert.equal(await title.getAttribute('contenteditable'),'true');
      await key('Escape');
      await key('Control+s');
      const xml = await firstBody();
      assert.match(xml,/baseline="30000"/);
      assert.match(xml,/sz="1900"/);
      assert.deepEqual(await lines(),['am2bcdef','ghi']);
      await key('Control+z');
      assert.equal(await title.textContent(),'abcdefghi');
    });
    await check('WP-70A · 한 번 누른 글자에 커서를 놓고 Esc로 나와도 슬라이드와 이력을 유지한다',async ()=>{
      const run = title.locator('[data-run]').first();
      const original = await run.elementHandle();
      const point = await run.evaluate(el=>{
        const range = document.createRange();
        range.setStart(el.firstChild!,1);
        range.setEnd(el.firstChild!,2);
        const r = range.getBoundingClientRect();
        return {x:r.left+r.width/4,y:r.top+r.height/2};
      });
      await page.mouse.click(point.x,point.y);
      assert.equal(await title.getAttribute('contenteditable'),'true');
      assert.deepEqual(await run.evaluate(el=>{
        const s = getSelection()!;
        return [s.isCollapsed,s.anchorNode===el.firstChild,s.anchorOffset];
      }),[true,true,1]);
      assert.equal(await page.locator('.pptx-caret:visible').count(),1);
      await key('Control+Home');
      await page.keyboard.down('Shift');
      await page.mouse.click(point.x,point.y);
      await page.keyboard.up('Shift');
      assert.equal(await page.evaluate(()=>getSelection()!.toString()),'a');
      await key('Escape');
      assert.equal(await original.evaluate(el=>el.isConnected),true);
      assert.deepEqual(await page.evaluate(()=>{
        const view = window.officeView;
        return [view.selection.size,view.deckEditor.history.canUndo,view.loaded.pkg.isDirty,view.hasUnsavedChanges];
      }),[1,false,false,false]);
      await page.mouse.dblclick(point.x,point.y);
      assert.equal(await page.evaluate(()=>getSelection()!.toString()),'abcdef');
      await key('Escape');
      await page.mouse.click(point.x,point.y,{clickCount:3});
      assert.equal(await page.evaluate(()=>getSelection()!.toString().trim()),'abcdef');
    });
    await check('WP-70A · 글자 끌기는 이동하고 복수 선택 뒤 클릭은 한 도형만 고른다',async ()=>{
      const run = title.locator('[data-run]').first();
      const r = await run.boundingBox();
      const x = r.x+r.width/2, y = r.y+r.height/2;
      const bounds = await title.boundingBox();
      await page.mouse.click(bounds.x+bounds.width-30,y);
      assert.equal(await slide.locator('.is-editing').count(),0);
      assert.equal(await page.evaluate(()=>window.officeView.selection.size),1);
      await key('Control+a');
      assert.ok(await page.evaluate(()=>window.officeView.selection.size)>1);
      await page.mouse.click(x,y);
      assert.equal(await page.evaluate(()=>window.officeView.selection.size),1);
      assert.equal(await slide.locator('.is-editing').count(),0);
      await page.mouse.move(x,y); await page.mouse.down();
      await page.mouse.move(x+40,y+25); await page.mouse.up();
      assert.equal(await slide.locator('.is-editing').count(),0);
      assert.ok((await run.boundingBox()).x>r.x+20);
    });
    await check('WP-70A · 셀 클릭, Shift 범위와 끌기',async ()=>{
      await page.locator('.pptx-thumb').nth(3).click();
      const cell = (i:number)=>slide.locator('[data-cell-row="0"][data-cell-col="'+i+'"]');
      await cell(0).click();
      assert.equal(await cell(0).locator('[contenteditable=true]').count(),1);
      await cell(2).click({modifiers:['Shift']});
      assert.equal(await slide.locator('.pptx-cell-selected').count(),3);
      assert.equal(await slide.locator('.is-editing').count(),0);
      await cell(2).dragTo(cell(1));
      assert.equal(await slide.locator('.pptx-cell-selected').count(),2);
      assert.equal(await page.evaluate(()=>window.officeView.deckEditor.history.canUndo),false);
    });
    await check('WP-72 B · 502개 도형에서 단어 서식 적용 시간',async ()=>{
      const zip = openZip(caretFixture(readFileSync('test/fixtures/office/basic.pptx')));
      const bytes = store(new Map(zip.names().map(name=>[name,zip.read(name)!])));
      await page.evaluate(data=>window.officeTest.restore(data),Buffer.from(bytes).toString('base64'));
      await page.waitForSelector('.pptx-ribbon');
      await title.locator('[data-run]').first().click();
      await key('Control+Home'); await key('ArrowRight');
      const elapsed = await page.evaluate(()=>{
        const start = performance.now();
        document.activeElement!.dispatchEvent(new KeyboardEvent('keydown',{key:'b',code:'KeyB',ctrlKey:true,bubbles:true,cancelable:true}));
        return performance.now()-start;
      });
      console.log('WP-72 B · 502 shapes format (ms)',elapsed);
      assert.ok(elapsed<=100);
      assert.equal(await page.evaluate(()=>window.officeView.deckEditor.canUndo),true);
    });
    await check('WP-70A · 큰 슬라이드에서 빈 개체 틀과 표의 빈 칸을 그대로 닫는다',async ()=>{
      const fixture = caretFixture(readFileSync('test/fixtures/office/basic.pptx'));
      const zip = openZip(fixture);
      const bytes = store(new Map(zip.names().map(name=>[name,zip.read(name)!])));
      await page.evaluate(data=>window.officeTest.restore(data),Buffer.from(bytes).toString('base64'));
      await page.waitForSelector('.pptx-ribbon');
      assert.equal(await slide.locator('[data-selectable]').count(),502);
      const body = slide.locator('[data-placeholder=body] .pptx-text');
      assert.equal(await body.textContent(),'');
      const before = await body.elementHandle();
      await body.click({position:{x:40,y:60}});
      assert.equal(await page.locator('.pptx-caret:visible').count(),1);
      await key('Escape');
      assert.equal(await before.evaluate(el=>el.isConnected && !el.querySelector('br')),true);
      const run = title.locator('[data-run]').first();
      await run.evaluate(measureCaretClick);
      await run.click();
      await page.waitForFunction(()=>performance.getEntriesByName('wp70a:caret').length);
      const ms = await page.evaluate(()=>(performance.getEntriesByName('wp70a:caret')[0] as PerformanceMark).detail);
      console.log('WP-70A · 502 shapes (ms)',ms);
      assert.ok(ms<=100);
      await key('Control+a');
      assert.equal(await page.evaluate(()=>getSelection()!.toString().trim()),'Alpha Bravo Charlie');
      const pasteMs = await title.evaluate(box=>{
        const data = new DataTransfer();
        data.setData('text/html','<p><b>측정</b> m<sup>2</sup></p>');
        const start = performance.now();
        box.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
        box.getBoundingClientRect();
        return performance.now()-start;
      });
      console.log('WP-72 E · rich paste, 502 shapes (ms)',pasteMs);
      assert.ok(pasteMs<=100);
      assert.equal(await title.textContent(),'측정 m2');
      await key('Control+z');
      assert.equal(await title.textContent(),'Alpha Bravo Charlie');
      await key('Escape');
      assert.equal(await page.evaluate(()=>getSelection()!.toString()),'');
      await run.dblclick();
      assert.equal(await page.evaluate(()=>getSelection()!.toString().trim()),'Bravo');
      await key('Escape');
      await run.click({clickCount:3});
      assert.equal(await page.evaluate(()=>getSelection()!.toString().trim()),'Alpha Bravo Charlie');
      await key('Escape');
      await page.locator('.pptx-thumb').nth(3).click();
      const cell = slide.locator('[data-cell-row="0"][data-cell-col="1"]');
      assert.equal(await cell.textContent(),'');
      await cell.click();
      assert.equal(await page.locator('.pptx-caret:visible').count(),1);
      await key('Escape');
      assert.equal(await page.evaluate(()=>window.officeView.deckEditor.history.canUndo || window.officeView.loaded.pkg.isDirty),false);
    });
    await check('WP-70A · 편집에서 다른 글자로 한 번에 이동하고 Esc 다음 도형 이동과 삭제를 처리한다',async ()=>{
      await title.locator('[data-run]').first().click();
      const cdp = await page.context().newCDPSession(page);
      try {
        await cdp.send('Input.imeSetComposition',{text:'하',selectionStart:1,selectionEnd:1});
        await title.evaluate(box=>box.dispatchEvent(new KeyboardEvent('keydown',
          {key:'Escape',isComposing:true,keyCode:229,bubbles:true})));
        assert.equal(await title.getAttribute('contenteditable'),'true');
        await cdp.send('Input.insertText',{text:'한'});
      } finally { await cdp.detach(); }
      const list = slide.locator('[data-editable="1"]').nth(1);
      await list.locator('[data-run]').first().click();
      assert.equal(await list.getAttribute('contenteditable'),'true');
      assert.ok((await title.textContent()).includes('한'));
      await key('Escape');
      const x = (await list.boundingBox()).x;
      await key('ArrowRight');
      assert.ok((await list.boundingBox()).x>x);
      await key('Delete');
      assert.equal(await list.count(),0);
    });
    await check('바로 입력은 첫 문단과 첫 서식을 유지한다',async ()=>{
      await title.click({position:{x:2,y:10}});
      await page.keyboard.type('XYZ');
      await key('Control+s');
      assert.deepEqual(await lines(),['XYZ']);
      assert.match(await firstBody(),/algn="l".*b="1".*XYZ/);
    });
    await check('문장 중간 Enter와 문단 병합은 서로 다른 서식을 유지한다',async ()=>{
      await title.dblclick();
      await key('Control+Home'); await key('ArrowRight'); await key('Enter');
      await page.keyboard.insertText('한');
      await key('Control+s');
      assert.deepEqual(await lines(),['a','한bcdef','ghi']);
      assert.match(await firstBody(),/b="1".*한bc.*i="1".*def/);
      await title.dblclick();
      await key('Control+Home'); await key('ArrowRight'); await key('Delete');
      await key('Control+s');
      assert.deepEqual(await lines(),['a한bcdef','ghi']);
    });
    await check('run 밖의 글자, 바로 아래 글자와 전체 삭제',async ()=>{
      await title.dblclick();
      await title.evaluate(box=>{
        box.querySelector('[data-run]')!.after('사이');
        box.append('끝');
      });
      await key('Control+s');
      assert.deepEqual(await lines(),['abc사이def','ghi','끝']);
      await title.dblclick(); await key('Control+a'); await key('Backspace'); await key('Control+s');
      assert.deepEqual(await lines(),['']);
    });
    await check('연속 Enter는 빈 문단을 하나 더 남긴다',async ()=>{
      await title.dblclick(); await key('Control+Home'); await key('ArrowRight');
      await key('Enter'); await key('Enter'); await key('Control+s');
      assert.deepEqual(await lines(),['a','','bcdef','ghi']);
    });
    await check('글머리표 문단 중간을 나눠도 본문과 서식이 남는다',async ()=>{
      const list = slide.locator('[data-editable="1"]').nth(1);
      await list.locator('[data-run]').first().dblclick();
      await key('Control+Home'); await key('ArrowRight'); await key('Enter');
      await page.keyboard.insertText('새'); await key('Control+s');
      assert.deepEqual(await list.locator('.pptx-runs').allTextContents(),['첫','새째 항목','둘째 항목 Bold','셋째 x2']);
      assert.equal(await list.locator('.pptx-bullet').count(),4);
      assert.match(await saved(),/lvl="1"/);
    });
    await check('수식 앞에서 문단을 나눠도 수식과 글자가 한 번씩 남는다',async ()=>{
      await title.dblclick(); await key('Control+Home'); await key('ArrowRight'); await key('ArrowRight');
      await key('Alt+Equal');
      await page.locator('.pptx-equation textarea').fill('x^2');
      await page.locator('.pptx-equation [data-confirm]').click();
      await title.locator('[data-run]').first().dblclick();
      await key('Control+Home'); await key('ArrowRight'); await key('Enter'); await key('Control+s');
      assert.equal((await firstBody()).match(/<a14:m\b/g)?.length,1);
      assert.deepEqual(await lines(),['a','bcdef','ghi']);
      assert.equal(await title.locator('.pptx-para').nth(1).locator('msup').count(),1);
    });
    await check('표만 선택한 상태에서는 첫 칸을 열지 않는다',async ()=>{
      await page.locator('.pptx-thumb').nth(3).click();
      await key('Tab');
      assert.equal(await page.evaluate(()=>window.officeView.selection.size),1);
      for (const k of ['F2','Enter','y']) {
        await key(k);
        assert.equal(await slide.locator('[contenteditable=true]').count(),0);
      }
    });
    await check('표의 선택 칸과 병합 칸을 편집한다',async ()=>{
      await page.locator('.pptx-thumb').nth(3).click();
      const cell = slide.locator('[data-cell-row="0"][data-cell-col="2"]');
      for (const k of ['F2','Enter']) {
        await cell.click(); await key('Escape'); await key(k);
        assert.equal(await cell.locator('[contenteditable=true]').count(),1);
        await key('z'); await key('Escape');
      }
      await slide.locator('td[rowspan="2"]').click();
      await key('Escape');
      await page.keyboard.type('merged');
      await key('Control+s');
      const xml = await saved(4);
      for (const value of ['1-1','1-3zz','merged']) assert.ok(xml.includes('<a:t>'+value+'</a:t>'),value);
    });
    await check('새 표의 빈 칸을 두 번 눌러 입력한다',async ()=>{
      await page.locator('.pptx-ribbon-tab').filter({hasText:'삽입'}).click();
      await page.evaluate(()=>window.officeView.run(ctx=>window.officeTest.insertTable(ctx,3,3)));
      const cell = slide.locator('[data-cell-row="1"][data-cell-col="1"]');
      await cell.dblclick();
      assert.equal(await cell.locator('[contenteditable=true]').count(),1);
      await page.keyboard.insertText('셀');
      assert.equal(await cell.textContent(),'셀',await cell.innerHTML());
      await key('Control+s');
      assert.match((await saved()).match(/<a:tc\b[^>]*>[\s\S]*?<\/a:tc>/g)![4],/<a:t>셀<\/a:t>/);
    });
    await check('입력 중 상태와 닫기 저장',async ()=>{
      await title.dblclick(); await key('Control+a'); await page.keyboard.insertText('닫기');
      const status = await page.locator('.pptx-statusbar').innerText();
      await page.evaluate(()=>window.officeView.onUnloadFile(window.officeView.file));
      assert.deepEqual(await lines(),['닫기']);
      assert.match(status,/저장하지/);
    });
    await check('저장 중 중복 닫기는 한 번만 쓰고 저장 완료 후 해제한다',async ()=>{
      await title.dblclick(); await key('Control+a'); await page.keyboard.insertText('한 번');
      const result = await page.evaluate(async ()=>{
        const view = window.officeView, loaded = view.loaded;
        let release, count = 0;
        const delay = new Promise(resolve=>release=resolve);
        const save = loaded.save;
        loaded.save = async bytes=>{ count++; await delay; return save(bytes); };
        const pending = view.save();
        const closing = view.onUnloadFile(view.file);
        view.onunload();
        const live = loaded.pkg.has('ppt/presentation.xml');
        release();
        await Promise.all([pending,closing]);
        return [count,live,loaded.pkg.has('ppt/presentation.xml')];
      });
      assert.deepEqual(result,[1,true,false]);
      assert.deepEqual(await lines(),['한 번']);
    });
    await check('수동 저장 중 닫고 충돌하면 한 번만 거절되고 수정본도 하나다',async ()=>{
      await title.dblclick(); await key('Control+a'); await page.keyboard.insertText('기존');
      const result = await page.evaluate(async ()=>{
        const view = window.officeView;
        let saves = 0;
        const copies = [];
        view.loaded.protected = false;
        view.loaded.policy = {...view.loaded.policy,export:true};
        view.app.vault.getAbstractFileByPath = ()=>null;
        view.app.vault.createBinary = async (name,bytes)=>{ copies.push(window.officeTest.base64(new Uint8Array(bytes))); return {name}; };
        view.loaded.save = async ()=>{ saves++; throw Error('conflict'); };
        await Promise.all([view.save(),view.onUnloadFile(view.file)]);
        return {saves,copies};
      });
      assert.equal(result.saves,1);
      assert.equal(result.copies.length,1);
      assert.match(decode(openZip(Buffer.from(result.copies[0],'base64')).read(path)!),/기존/);
    });
    await check('보호 문서 저장 거절은 사본을 남기지 않고 알린다',async ()=>{
      await title.dblclick(); await key('Control+a'); await page.keyboard.insertText('보호');
      const result = await page.evaluate(async ()=>{
        const view = window.officeView;
        let copies = 0;
        view.app.vault.createBinary = async ()=>{ copies++; };
        view.loaded.save = async ()=>{ throw Error('denied'); };
        window.lastNotice = '';
        await view.onUnloadFile(view.file);
        const kept = view.hasUnsavedChanges;
        // The refused edit stays in memory; drop it so the next check starts clean.
        view.teardown();
        return {copies,kept,message:window.lastNotice};
      });
      assert.equal(result.copies,0);
      assert.equal(result.kept,true);
      assert.match(result.message,/저장하지 못/);
    });
    await check('색 선택 직후 실행 취소하면 수정 전 상태이며 닫아도 쓰지 않는다',async ()=>{
      await title.click({position:{x:2,y:10}});
      const color = () => title.locator('[data-run]').first().evaluate(el=>getComputedStyle(el).color);
      const before = await color();
      await page.locator('.pptx-ribbon-tab').filter({hasText:'홈'}).click();
      await page.locator('.pptx-ribbon-color[aria-label="글자색"]:visible').click();
      await page.locator('.pptx-color-cell[aria-label="#c92a2a"]').click();
      assert.notEqual(await color(),before);
      await key('Control+z');
      assert.equal(await color(),before);
      assert.equal(await page.evaluate(()=>window.officeView.hasUnsavedChanges),false);
    });
  } finally { await browser.close(); }
});

import { relationships, targetPath, contentTypes, decode } from '../src/office/clipboard/opc';
function validatePackage(zip:ReturnType<typeof openZip>) {
  const type = contentTypes(zip);
  const reserved = new Set<number>();
  for (const path of ['',...zip.names()]) {
    if (path.endsWith('.rels') || path==='[Content_Types].xml') continue;
    if (path) assert.notEqual(type(path),'application/octet-stream',path);
    for (const rel of relationships(zip,path)) {
      if (!rel.external) assert.ok(zip.has(targetPath(path,rel.target)),path+' -> '+rel.target);
    }
    if (!path.endsWith('.xml')) continue;
    const xml = decode(zip.read(path)!);
    if (path==='ppt/presentation.xml') {
      const slideIds = Array.from(xml.matchAll(/<p:sldId\b[^>]*\sid="(\d+)"/g),m=>Number(m[1]));
      assert.ok(slideIds.length && slideIds.every(n=>n>=256 && n<2147483648));
      assert.equal(slideIds.length,new Set(slideIds).size);
    }
    for (const m of xml.matchAll(/<p:sld(?:Master|Layout)Id\b[^>]*\sid="(\d+)"/g)) {
      const id=Number(m[1]); assert.ok(id>=2147483648 && !reserved.has(id), path+' '+id); reserved.add(id);
    }
    if (/^ppt\/slides\/slide\d+.xml$/.test(path)) {
      const ids = Array.from(xml.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g,'').matchAll(/<p:cNvPr\s+id="(\d+)"/g),m=>m[1]);
      assert.equal(ids.length,new Set(ids).size,path);
      for (const m of xml.matchAll(/<a:(?:st|end)Cxn id="(\d+)"/g)) assert.ok(ids.includes(m[1]));
    }
  }
  assert.ok(reserved.size>1);
}
