import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeZip as store } from '../src/import/zip';
import { openZip } from '../src/office/ooxml/zip';

const local = createRequire(resolve('package.json'));
test('Chromium · 첫 장 지연 파싱, 단일 장 편집, 미지 XML 보존과 원본 단위 시험', async () => {
  const { chromium } = local('playwright');
  const { build } = local('esbuild');
  const bundle = await build({
    entryPoints:['test/office/browser.ts'], bundle:true, write:false, platform:'browser',
    format:'iife',globalName:'officeTest',
    plugins:[{name:'browser-host', setup(b) {
      b.onResolve({filter:/^(obsidian|node:zlib|node:crypto|node:fs)$/}, ({path})=>({path,namespace:'test'}));
      b.onLoad({filter:/.*/,namespace:'test'}, ({path})=>({ contents:path === 'obsidian'
        ? [
          'export function setIcon(el,name){el.dataset.icon=name} export function setTooltip(){}',
          'export class Scope { register(){} }',
          'export class Notice { constructor(message){window.lastNotice=message} }',
          'export class FileView { constructor(leaf){this.leaf=leaf;this.app=leaf.app;this.contentEl=document.body.createDiv()} }',
          'export class Menu {} export class FuzzySuggestModal {} export class SuggestModal {} export class Setting {} export class Modal {}',
        ].join('\n')
        : path === 'node:fs' ? 'export function readFileSync(){throw Error("Unexpected file read")}'
        : path === 'node:crypto' ? 'export const randomUUID = () => crypto.randomUUID(); export function createHash(){throw Error("Unexpected vault fallback")}'
        : 'export function deflateRawSync(bytes){return bytes} export function inflateRawSync(){throw Error("unexpected compression")} export function deflateSync(){throw Error("unexpected PDF")}' }));
    }}],
  });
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
    const result = await page.evaluate(parts=>window.officeTest.run(parts),parts);
    assert.deepEqual(result.errors,[]);
    assert.equal(result.count,218);
    assert.deepEqual(errors,[]);
    console.log('PPT Chromium cases',result.count);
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
