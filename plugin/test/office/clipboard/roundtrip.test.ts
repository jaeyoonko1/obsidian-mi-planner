// From plugin: npx esbuild test/office/clipboard/roundtrip.test.ts --bundle --platform=node --outfile=dist/test/clip-roundtrip.cjs && node --test dist/test/clip-roundtrip.cjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { openZip } from '../../../src/office/ooxml/zip';
import { writeZip } from '../../../src/import/zip';
import { GVML_FORMAT, SLIDES_FORMAT, TABLE_FORMAT, readGvml, readSlidesPackage, writeSlidesPackage } from '../../../src/office/clipboard';

const fixture = (file: string) => readFileSync('test/fixtures/office/' + file);
const basic = fixture('basic.pptx');
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const types = '[Content_Types].xml';
const main = 'ppt/slides/slide1.xml';
const local = createRequire(resolve('package.json'));

test('only the clipboard presentation uses the PowerPoint slides package content type', () => {
  const { archive, slides } = readSlidesPackage(basic);
  const clip = readSlidesPackage(writeSlidesPackage(archive, [slides[0]]));
  assert.match(text(clip.archive.read(types)!), /application\/vnd\.ms-powerpoint\.presentation\.macroEnabled\.main\+xml/);
  assert.match(text(archive.read(types)!), /presentationml\.presentation\.main\+xml/);
  assert.deepEqual(clip.slides, [slides[0]]);
});

test('offline clipboard round trips', async t => {
  const { build } = local('esbuild');
  const { chromium } = local('playwright');
  const bundle = await build({
    stdin: { resolveDir: process.cwd(), contents: `
      export * from './test/office/browser';
      export { readClipboard } from './src/office/clipboard/system';
      export { PptxPackage } from './src/office/pptx/package';
    ` }, bundle: true, write: false, globalName: 'officeTest',
    plugins: [{name:'host', setup(b) {
      b.onResolve({filter:/^(obsidian|node:zlib|node:crypto|node:fs)$/}, ({path}) => ({path,namespace:'host'}));
      b.onLoad({filter:/.*/,namespace:'host'}, ({path}) => ({contents: path === 'obsidian'
        ? 'export function setIcon(){} export function setTooltip(){} export class Scope{register(){}}' +
          'export class FileView{constructor(leaf){this.leaf=leaf;this.app=leaf.app;this.contentEl=document.body.createDiv()}}' +
          'export class Menu{} export class Modal{} export class Setting{} export class Notice{constructor(m){window.notice=m}}' +
          'export class SuggestModal{} export class FuzzySuggestModal{}'
        : 'export const deflateRawSync=x=>x, randomUUID=()=>crypto.randomUUID();' +
          'export function inflateRawSync(){throw Error("compressed fixture")} export function deflateSync(){}' +
          'export function createHash(){} export function readFileSync(){}'}));
    }}],
  });
  const browser = await chromium.launch({channel:'chrome',args:['--disable-background-networking','--disable-sync','--no-first-run']});
  t.after(() => browser.close());
  const page = await browser.newPage({offline:true,viewport:{width:1440,height:900}});
  page.setDefaultTimeout(4000);
  await page.route('**/*', route => route.abort());
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  await page.evaluate(()=>{
    const proto = window.officeTest.PptxPackage.prototype;
    const toZip = proto.toZip;
    proto.toZip = function() {
      window.invalidColors = this.dirtyPartPaths.filter(path=>path.endsWith('.xml')).flatMap(path=>{
        const colors = this.xml(path).getElementsByTagNameNS('*','srgbClr');
        return [...colors].map(c=>c.getAttribute('val')).filter(val=>!/^[a-f\d]{6}$/i.test(val));
      });
      return toZip.call(this);
    };
  });
  await page.addStyleTag({content:['tokens','office'].map(name=>readFileSync('styles/'+name+'.css','utf8')).join('\n')+
    'body{margin:0}.pptx-view{height:100vh}.pptx-view *{box-sizing:border-box}button{font:inherit}'});
  const zip = openZip(basic);
  const original = Buffer.from(writeZip(new Map(zip.names().map(name=>[name,zip.read(name)!])))).toString('base64');
  await page.evaluate(parts=>window.officeTest.mount(parts), zip.names().map(name=>[name,Array.from(zip.read(name)!)]));
  const slide = page.locator('.pptx-canvas .pptx-slide');
  const title = slide.locator('[data-editable="1"]').first();
  const reset = async () => {
    await page.evaluate(async original => {
      await window.officeTest.restore(original);
      window.invalidColors = undefined;
      window.Buffer = Uint8Array;
      const clip = window.clip = {
        bytes:new Map(), html:'', image:false, has(f){return this.bytes.has(f)},
        readBuffer(f){return this.bytes.get(f) ?? new Uint8Array()},
        writeBuffer(f,b){this.bytes.clear();this.bytes.set(f,b)},
        readImage(){return {isEmpty:()=>!this.image,toPNG:()=>Uint8Array.of(1),getSize:()=>({width:2,height:2})}},
        readText(){return ''}, readHTML(){return this.html}
      };
      window.require = () => ({clipboard:clip});
    }, original);
    await slide.click({position:{x:4,y:4}});
  };
  const save = async () => {
    await page.keyboard.press('Control+s');
    assert.deepEqual(await page.evaluate(()=>window.invalidColors),[]);
    const saved = openZip(Buffer.from(await page.evaluate(()=>window.officeTest.saved()),'base64'));
    assert.match(text(saved.read(types)!),/presentationml\.presentation\.main\+xml/);
    return text(saved.read(main)!);
  };
  const paste = async (kind:string, html='', theme=false) => {
    await reset();
    const formats: [string,string][] = [];
    if (kind === 'range') formats.push(['HTML Format',fixture('excel-range.html').toString('base64')]);
    if (kind === 'table' || kind === 'excel-chart' || kind === 'picture') {
      const src = openZip(fixture('clip-'+kind+'.zip'));
      const parts = new Map(src.names().map(name=>[name,src.read(name)!]));
      const drawing = 'clipboard/drawings/drawing1.xml';
      if (kind === 'picture') {
        const xml = text(parts.get(drawing)!).replaceAll('x="965171" y="762000"', 'x="0" y="0"');
        parts.set(drawing,new TextEncoder().encode(xml));
      }
      if (theme) {
        parts.set(drawing,new TextEncoder().encode(text(parts.get(drawing)!).replace('<a:tcPr/>',
          '<a:tcPr><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></a:tcPr>')));
      }
      formats.push([kind==='table'?TABLE_FORMAT:GVML_FORMAT,Buffer.from(writeZip(parts)).toString('base64')]);
    }
    await page.evaluate(({formats,html,kind})=>{
      for(const [f,data] of formats) window.clip.bytes.set(f,Uint8Array.from(atob(data),c=>c.charCodeAt(0)));
      window.clip.html=html;
      window.clip.image=kind==='range';
    },{formats,html,kind});
    await page.keyboard.press('Control+v');
    await page.locator('.pptx-paste-options').waitFor();
    return save();
  };
  await t.test('system priority is slides, drawing, table, full HTML, bitmap',async ()=>{
    await reset();
    const formats=[SLIDES_FORMAT,GVML_FORMAT,TABLE_FORMAT];
    assert.deepEqual(await page.evaluate(formats=>{
      for(const f of formats) window.clip.bytes.set(f,Uint8Array.of(1));
      return formats.map(f=>{
        const chosen=window.officeTest.readClipboard(false).office?.format;
        window.clip.bytes.delete(f);
        return chosen;
      });
    },formats),formats);
  });
  await t.test('unusable native HTML still falls back to the host table',async ()=>{
    await reset();
    assert.equal(await page.evaluate(()=>{
      window.clip.bytes.set('HTML Format',Uint8Array.of(0));
      window.clip.html='<table><tr><td>값</td></tr></table>';
      window.clip.image=true;
      return window.officeTest.readClipboard(false).table?.rows[0][0].text;
    }),'값');
  });
  await t.test('PowerPoint table wins over HTML and retains grid, style and extension IDs', async ()=>{
    const xml=await paste('table','<table><tr><td>fallback</td></tr></table>');
    assert.match(xml,/cx="4572000" cy="1143000"/);
    assert.match(xml,/5C22544A-7EE6-4342-B048-85BDC9FD1C3A/);
    assert.match(xml,/3560520015/);
    assert.match(xml,/T33/);
    assert.doesNotMatch(xml,/fallback/);
  });
  await t.test('source table colors resolve through the clipboard theme',async ()=>{
    assert.match(await paste('table','',true),/<a:tcPr><a:solidFill><a:srgbClr val="FF6B2F"/);
    await page.locator('.pptx-paste-options > button').click();
    await page.locator('.pptx-paste-options').getByText('대상 테마 사용').click();
    assert.match(await save(),/<a:tcPr><a:solidFill><a:schemeClr val="accent1"/);
  });
  await t.test('whole CF_HTML precedes the Excel fragment and bitmap', async ()=>{
    const xml=await paste('range','<tr><td>fragment</td></tr>');
    assert.match(xml,/gridSpan="3"/);
    assert.match(xml,/합성 수율/);
    assert.match(xml,/99CCFF/i);
    assert.match(xml,/algn="r"[^]*20\.0%/);
    assert.doesNotMatch(xml,/<p:pic>/);
    const cell = slide.locator('td[data-cell-row="1"][data-cell-col="0"] [data-editable="1"]');
    await cell.dblclick();
    await page.keyboard.press('End');
    await page.keyboard.insertText('수정');
    assert.match(await save(),/L2수정/);
    await page.evaluate(()=>window.officeTest.changePolicy(true,true));
    assert.equal(await cell.innerText(),'L2수정');
  });
  await t.test('CSS colors become valid DrawingML on save', async ()=>{
    const xml=await paste('html','<table><tr><td style="color:white;background:#abc;font-weight:bold">A</td>' +
      '<td style="color:rgb(12, 34, 56);background:navy">B</td><td style="color:windowtext;background:transparent">C</td></tr></table>');
    for (const value of ['FFFFFF','AABBCC','0C2238','000080']) assert.ok(xml.includes(value),value);
    assert.match(xml,/b="1"/);
  });
  await t.test('Excel chart is centered in slide EMUs',async ()=>{
    assert.match(await paste('excel-chart'),/<p:xfrm><a:off x="4191000" y="2159000"/);
  });
  await t.test('a standalone drawing with no slide offset is centered as well',async ()=>{
    assert.match(await paste('picture'),/<a:off x="3149586" y="1714500"/);
  });
  await t.test('copy materializes inherited title geometry and text on the clone',async ()=>{
    await reset();
    await title.locator('[data-run]').first().click();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+c');
    const encoded=await page.evaluate(f=>window.officeTest.base64(window.clip.readBuffer(f)),GVML_FORMAT);
    const xml=readGvml(Buffer.from(encoded,'base64')).shapes[0];
    for (const property of ['x="838200"', 'cy="1325563"', 'sz="4400"', 'algn="l"', 'typeface="맑은 고딕"', 'val="000000"'])
      assert.ok(xml.includes(property),property+' '+xml);
  });
  await t.test('toolbar follows its view and selection',async ()=>{
    await reset();
    await page.locator('.pptx-view').evaluate(el=>el.style.marginLeft='120px');
    await title.click({position:{x:2,y:10}});
    const bar=page.locator('.pptx-context-toolbar:not(.is-hidden)');
    await bar.waitFor();
    assert.equal(await bar.evaluate(el=>!!el.closest('.pptx-view')),true);
    const box=await bar.boundingBox(), target=await title.boundingBox();
    assert.ok(Math.abs(box.x+box.width/2-target.x-target.width/2)<2);
    await page.locator('.pptx-view').evaluate(el=>el.style.display='none');
    assert.equal(await bar.isVisible(),false);
    await page.locator('.pptx-view').evaluate(el=>el.style.display='');
    await slide.click({position:{x:4,y:4}});
    await bar.waitFor({state:'hidden'});
    await page.evaluate(()=>window.officeTest.reopen());
    assert.equal(await page.locator('.pptx-context-toolbar').count(),0);
  });
  if (process.env.MI_OFFICE_SCREENS === '1') {
    await reset();
    await page.locator('.pptx-view').evaluate(el=>el.style.marginLeft='');
    await title.click({position:{x:2,y:10}});
    await page.locator('.pptx-context-toolbar:not(.is-hidden)').waitFor();
    for (const theme of ['light','dark']) {
      await page.evaluate(theme=>document.body.className='theme-'+theme,theme);
      await page.evaluate(async()=>Promise.all(document.getAnimations().filter(a=>a instanceof CSSTransition).map(a=>a.finished)));
      await page.screenshot({path:'../qa/screens/WP-48/clipboard/toolbar-'+theme+'.png'});
    }
  }
});
