import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { openZip } from '../src/office/ooxml/zip';
import { writeZip } from '../src/import/zip';

const local = createRequire(resolve('package.json'));
function fixture(name: string, change?: (path: string, xml: string) => string) {
  const zip = openZip(readFileSync('test/fixtures/office/' + name + '.pptx'));
  const parts = new Map<string, Uint8Array>();
  for (const path of zip.names()) {
    const bytes = zip.read(path)!;
    if (change && path.endsWith('.xml')) {
      const xml = change(path, new TextDecoder().decode(bytes));
      if (xml) parts.set(path, new TextEncoder().encode(xml));
    } else parts.set(path, bytes);
  }
  return Buffer.from(writeZip(parts)).toString('base64');
}

test('PowerPoint · 합성 원본의 읽기와 Chromium 표시', async t => {
  const { chromium } = local('playwright');
  const bundle = await local('esbuild').build({
    stdin: {resolveDir:process.cwd(), contents: [
      'import "./test/office/dom";',
      'export {parseDeck} from "./src/office/pptx/parse";',
      'export {renderSlide} from "./src/office/render/renderSlide";',
    ].join('\n')},
    bundle:true, write:false, globalName:'ppt', platform:'browser',
    plugins:[{name:'stored-only', setup(b) {
      b.onResolve({filter:/^node:zlib$/}, () => ({path:'zlib',namespace:'stub'}));
      b.onLoad({filter:/.*/,namespace:'stub'}, () => ({contents:
        'export function inflateRawSync(){throw Error("Expected stored ZIP")} export const deflateRawSync=inflateRawSync;'}));
    }}],
  });
  const browser = await chromium.launch({channel:'chrome', args:['--disable-background-networking','--disable-sync','--no-first-run']});
  try {
    const page = await browser.newPage({offline:true,viewport:{width:1280,height:720}});
    await page.route('**/*', route => route.abort());
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    await page.addStyleTag({content:readFileSync('styles/office.css','utf8') + '\nbody{margin:0}'});
    const source = fixture('source'), basic = fixture('basic');
    const draw = (data:string, index=0, samples=1) => page.evaluate(async ({data,index,samples}) => {
      const bytes = Uint8Array.from(atob(data), c=>c.charCodeAt(0));
      const times = [];
      for (let i=0; i<samples; i++) {
        window.model?.pkg.dispose();
        const start = performance.now();
        const {deck} = window.model = window.ppt.parseDeck(bytes, 'fixture');
        document.body.replaceChildren(window.ppt.renderSlide(deck,deck.slides[index]));
        times.push(performance.now()-start);
      }
      await Promise.all(Array.from(document.images, img=>img.decode()));
      await document.fonts.ready;
      return {count:window.model.deck.slides.length,median:times.sort((a,b)=>a-b)[Math.floor(samples/2)]};
    },{data,index,samples});
    const styles = () => page.locator('td').evaluateAll(cells=>cells.map(td=>{
      const run = td.querySelector('[data-run]');
      return [td.style.backgroundColor,td.style.borderBottomWidth,run?.style.color,run?.style.fontWeight,run?.style.fontSize];
    }));
    await t.test('일반 도형은 본문 글머리표 없이 fontRef 색과 18pt를 쓴다',async()=>{
      await draw(basic,1);
      const shape = page.locator('[data-shape-id="2"]');
      assert.equal(await shape.textContent(),'단계 A');
      assert.deepEqual(await shape.locator('[data-run]').first().evaluate(el=>[el.style.color,el.style.fontSize]),['rgb(255, 255, 255)','24px']);
    });
    await t.test('제목은 마스터 세로 정렬을, 본문은 글머리표를 유지한다',async()=>{
      await draw(source);
      assert.equal(await page.locator('[data-placeholder="title"] .pptx-text').evaluate(el=>el.style.justifyContent),'center');
      await draw(basic);
      assert.match(await page.locator('[data-placeholder="body"]').textContent(),/•/);
    });
    await t.test('꺾임과 삼각 화살촉, 직접 지정 및 테마 두께',async()=>{
      for (const [data,index,width] of [[basic,1,'2'],[source,0,'4']] as const) {
        await draw(data,index);
        const attrs = await page.locator('.pptx-line svg > path').evaluateAll(paths=>paths.map(p=>[p.getAttribute('d'),p.getAttribute('stroke-width'),p.getAttribute('marker-end')]));
        assert.equal(attrs.length,1);
        assert.match(attrs[0][0],/^M0 0 H[\d.]+ V[\d.]+$/);
        assert.equal(attrs[0][1],width);
        assert.ok(attrs[0][2]);
      }
    });
    await t.test('곡선 조절점, 회전·반전, 점선과 양끝 화살촉 크기',async()=>{
      await draw(fixture('source',(path,s)=>path.endsWith('/slide1.xml') ? s
        .replace('bentConnector2"><a:avLst/>','curvedConnector3"><a:avLst><a:gd name="adj1" fmla="val 30000"/></a:avLst>')
        .replace('<a:xfrm><a:off x="3302000"','<a:xfrm rot="5400000" flipV="1"><a:off x="3302000"')
        .replace('<a:tailEnd type="triangle"/>','<a:prstDash val="dashDot"/><a:headEnd type="oval" w="lg"/><a:tailEnd type="stealth" len="sm"/>') : s));
      const line = page.locator('.pptx-line');
      assert.equal(await line.evaluate(el=>el.style.transform),'rotate(90deg) scaleY(-1)');
      assert.equal(await line.locator('marker').count(),2);
      const d = await line.locator('svg > path').getAttribute('d');
      const segments = d.split(" C");
      assert.equal(segments.length,3);
      assert.ok(Math.abs(Number(segments[1].split(" ")[4])-100) < 1e-6);
      assert.equal(await line.locator('svg > path').getAttribute('stroke-dasharray'),'16 12 4 12');
      assert.equal(await line.locator('marker ellipse').count(),1);
      assert.ok(await line.locator('marker').first().evaluate(m=>+m.getAttribute('markerHeight') > +m.nextElementSibling.getAttribute('markerHeight')));
    });
    await t.test('다이아몬드 외곽선과 직접 또는 테마 그림자',async()=>{
      for (const data of [source,fixture('source',(path,s)=>path.endsWith('/slide1.xml') ? s
        .replace(/<a:effectLst>.*?<\/a:effectLst>/,'').replaceAll('effectRef idx="0"','effectRef idx="3"') : s)]) {
        await draw(data);
        const diamond = page.locator('[data-shape-id="4"]');
        assert.equal(await diamond.locator('polygon[stroke]').count(),1);
        assert.match(await diamond.evaluate(el=>el.style.filter),/drop-shadow/);
      }
    });
    await t.test('표의 머리글, 줄무늬와 정의가 생략된 기본 스타일',async()=>{
      await draw(source);
      const cells = await styles();
      assert.deepEqual(cells[0],['rgb(255, 107, 47)','4px','rgb(255, 255, 255)','700','24px']);
      assert.equal(cells[3][0],'rgb(255, 212, 205)');
      assert.equal(cells[6][0],'rgb(255, 235, 232)');
      await draw(fixture('source',(path,s)=>path.endsWith('tableStyles.xml')?'':s));
      assert.deepEqual(await styles(),cells);
    });
    await t.test('사용자 표 스타일의 열 줄무늬, 양끝 열, 마지막 행과 셀 우선순위',async()=>{
      await draw(fixture('basic',(path,s)=>path.endsWith('/slide4.xml') ? s
        .replace('firstRow="1" bandRow="1"','firstCol="1" lastCol="1" lastRow="1" bandCol="1"')
        .replace('<a:tcPr/>','<a:tcPr><a:noFill/></a:tcPr>') :
        path.endsWith('tableStyles.xml') ? s.replaceAll('accent1','accent2') : s),3);
      const cells = await styles();
      assert.equal(cells[0][0],'transparent');
      assert.notEqual(cells[1][0],cells[2][0]);
      assert.equal(cells[3][3],'700');
      assert.equal(cells[4][0],cells[3][0]);
      assert.equal(cells.at(-2)[3],'700');
    });
    await t.test('직접 지정한 텍스트 색과 선 없음이 테마보다 우선한다',async()=>{
      await draw(fixture('source',(path,s)=>path.endsWith('/slide1.xml') ? s
        .replace('</a:gradFill>','</a:gradFill><a:ln><a:noFill/></a:ln>')
        .replace('/><a:t>Step A','><a:solidFill><a:srgbClr val="336699"/></a:solidFill></a:rPr><a:t>Step A') : s));
      const box = page.locator('[data-shape-id="3"]');
      assert.equal(await box.evaluate(el=>el.style.border),'');
      assert.equal(await box.locator('[data-run]').evaluate(el=>el.style.color),'rgb(51, 102, 153)');
    });
    await t.test('차트 글자 크기, 축 연결 서식 및 이름 없는 계열',async()=>{
      for (const linked of [true,false]) {
        await draw(fixture('source',(path,s)=>path.includes('/charts/chart') ? s
          .replace(/<c:tx>.*?<\/c:tx>/,'')
          .replace('<c:formatCode>General','<c:formatCode>0.0%')
          .replaceAll('formatCode="General" sourceLinked="1"',linked?'formatCode="General" sourceLinked="1"':'formatCode="#,##0.00" sourceLinked="0"') : s),1);
        const labels = await page.locator('svg text').allTextContents();
        assert.ok(labels.includes('계열 1'));
        assert.ok(labels.includes(linked?'100.0%':'1.00'),labels.join(' '));
        assert.ok(Math.abs(Number(await page.locator('svg text').first().getAttribute('font-size'))-15.96)<0.01);
      }
    });
    await t.test('Excel 원본 캐시의 0.0%와 기본 한국어 계열명',async()=>{
      const zip = openZip(readFileSync('test/fixtures/office/clip-excel-chart.zip'));
      const chart = new TextDecoder().decode(zip.read('clipboard/charts/chart1.xml')!);
      await draw(fixture('source',(path,s)=>path==='ppt/charts/chart1.xml'?chart:s),1);
      const labels = await page.locator('svg text').allTextContents();
      assert.ok(labels.includes('계열 1') && labels.includes('20.0%'),labels.join(' '));
    });
    if (process.env.MI_OFFICE_RENDER === '1') for (const [name,data] of Object.entries({basic,source})) {
      const {count,median} = await draw(data,0,21);
      console.log(name,'first slide median (stored ZIP + parse + DOM)',median,'ms');
      for (let i=0;i<count;i++) {
        await draw(data,i);
        assert.ok(await page.locator('[data-selectable]').count());
        await page.screenshot({path:'../qa/results/office-render/'+name+'-'+(i+1)+'.png'});
      }
    }
  } finally { await browser.close(); }
});
