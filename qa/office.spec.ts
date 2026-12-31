import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { GVML_FORMAT, SLIDES_FORMAT } from '../plugin/src/office/clipboard';
import { openZip, writeZip } from '../plugin/src/office/ooxml/zip';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

const basic = new Uint8Array(readFileSync(join(repo,'plugin/test/fixtures/office/basic.pptx')));
const encode = (s:string) => new TextEncoder().encode(s);
const text = (data:Uint8Array) => new TextDecoder().decode(data);
const types = '[Content_Types].xml';
const zip = openZip(basic);
const template = writeZip(zip,new Map([[types,encode(text(zip.read(types)!).replace('presentation.main','template.main'))]]));
const note = 'MI/노트/MI 공정업무/설비사 평가/TSV Reveal 설비사 간 검출력 비교.md';
const body = '참고 [[basic.pptx]]\n\n![[basic.pptx]]\n\n![[basic.pptx#3]]\n\n끝\n';

function fiftySlides() {
  const changes = new Map<string,Uint8Array>();
  const pres = 'ppt/presentation.xml';
  const rels = 'ppt/_rels/presentation.xml.rels';
  let ids = '', links = '', content = '';
  for (let i=6;i<=50;i++) {
    ids += '<p:sldId id="'+(255+i)+'" r:id="rIdWP'+i+'"/>';
    links += '<Relationship Id="rIdWP'+i+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide'+i+'.xml"/>';
    content += '<Override PartName="/ppt/slides/slide'+i+'.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>';
    changes.set('ppt/slides/slide'+i+'.xml',zip.read('ppt/slides/slide3.xml')!);
    changes.set('ppt/slides/_rels/slide'+i+'.xml.rels',encode(text(zip.read('ppt/slides/_rels/slide3.xml.rels')!)
      .replace('image1.png','copy'+i+'.png')));
    changes.set('ppt/media/copy'+i+'.png',zip.read('ppt/media/image1.png')!);
  }
  changes.set(pres,encode(text(zip.read(pres)!).replace('</p:sldIdLst>',ids+'</p:sldIdLst>')));
  changes.set(rels,encode(text(zip.read(rels)!).replace('</Relationships>',links+'</Relationships>')));
  changes.set(types,encode(text(zip.read(types)!).replace('</Types>',content+'</Types>')));
  return writeZip(zip,changes);
}

test('WP-48 · 열기, 수정, 노트, 템플릿, 보호와 충돌', async ({},info)=>{
  test.setTimeout(180_000);
  const large = fiftySlides();
  const shots = join(repo,'qa/screens/WP-48');
  await mkdir(shots,{recursive:true});
  let root = '';
  await withIsolatedVault('MI-Office',info,async vault=>{
    root = vault;
    await cp(join(repo,'sample-vault'),vault,{recursive:true});
    await copyBuiltPlugin(vault);
    await writeFile(join(vault,'.obsidian/plugins/mi-planner/data.json'),JSON.stringify({firstRunDone:true,officeEnabled:true,updateCheck:false}));
    const header = (await readFile(join(vault,note),'utf8')).match(/^---\r?\n[\s\S]*?\r?\n---\r?\n/)![0];
    await writeFile(join(vault,note),header+body);
    await writeFile(join(vault,'일반.md'),body);
    await writeFile(join(vault,'basic.pptx'),basic);
    await writeFile(join(vault,'large.pptx'),large);
    await writeFile(join(vault,'통합.pptx'),basic);
    await writeFile(join(vault,'연습.potx'),template);
    await writeFile(join(vault,'보호.pptx'),Uint8Array.of(208,207,17,224,161,177,26,225));
  },async page=>{
    await page.setViewportSize({width:1440,height:900});
    await page.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    await expect(page.locator('[data-type=mi-nav]:visible [data-nav=today]')).toBeAttached({ timeout: 30_000 });
    await closeTrustSettings(page);
    const open = (name:string) => page.evaluate(async name=>{
      const app = window.app!;
      const file = app.vault.getFileByPath(name)!;
      await app.workspace.getLeaf('tab').openFile(file,{active:true});
    },name);
    const close = () => page.evaluate(()=>window.app!.workspace.activeLeaf!.detach());
    const tab = page.locator('.mod-root .pptx-view:visible').last();
    const slide = tab.locator('.pptx-canvas .pptx-slide');
    const edit = async (value:string)=>{
      await slide.locator('[data-editable="1"]').first().dblclick();
      await page.keyboard.press('Control+a');
      await page.keyboard.insertText(value);
    };
    for (const [name,bytes,count] of [['basic.pptx',basic,5],['large.pptx',large,50]] as const) {
      const phases = ['read','zip','parse','slide-dom','ribbon','layout','next-frame'];
      const samples = new Map<string,number[]>();
      const times:number[] = [];
      for (let n=0;n<7;n++) {
        await page.evaluate(phases=>{
          performance.clearMarks('mi-office:open-start');
          performance.clearMarks('mi-office:first-slide');
          for (const phase of phases) performance.clearMeasures('mi-office:'+phase);
        },phases);
        await open(name);
        await expect(slide).toBeVisible();
        await page.waitForFunction(()=>performance.getEntriesByName('mi-office:first-slide').length>0);
        times.push(await page.evaluate(()=>performance.getEntriesByName('mi-office:first-slide')[0].startTime-
          performance.getEntriesByName('mi-office:open-start')[0].startTime));
        await expect(tab.locator('.pptx-thumb')).toHaveCount(count);
        const durations = await page.evaluate(phases=>phases.map(phase=>
          performance.getEntriesByName('mi-office:'+phase,'measure').map(entry=>entry.duration)),phases);
        phases.forEach((phase,i)=>{
          expect(durations[i],phase).toHaveLength(1);
          const values = samples.get(phase) ?? [];
          values.push(durations[i][0]);
          samples.set(phase,values);
        });
        if (count===50) expect(await tab.locator('.pptx-thumb .pptx-slide').count()).toBeLessThan(50);
        await close();
      }
      console.log('mi-office:phase medians (ms)',name,Object.fromEntries(
        [...samples].map(([phase,values])=>[phase,Number(values.sort((a,b)=>a-b)[3].toFixed(2))])));
      console.log('mi-office:first-slide',name,bytes.length,'bytes',times.sort((a,b)=>a-b)[3],'ms median',times);
    }
    await open('basic.pptx');
    await expect(slide).toContainText('합성');
    await expect(tab.locator('.pptx-ribbon-tab.is-active')).toBeVisible();
    await expect(tab.locator('.pptx-thumb .pptx-slide')).toHaveCount(5);
    await expect(tab.locator('.pptx-ruler')).toHaveCount(0);
    for (const theme of ['light','dark']) {
      await page.evaluate(theme=>{
        document.body.classList.toggle('theme-dark',theme==='dark');
        document.body.classList.toggle('theme-light',theme==='light');
      },theme);
      await page.evaluate(async ()=>{
        await document.fonts.ready;
        await Promise.allSettled(document.getAnimations().filter(a=>a instanceof CSSTransition).map(a=>a.finished));
      });
      expect(await slide.evaluate(el=>getComputedStyle(el).backgroundColor)).toBe('rgb(255, 255, 255)');
      await page.screenshot({path:join(shots,'office-'+theme+'.png')});
    }
    await expect(tab.locator('.pptx-ribbon-more')).toBeVisible();
    await tab.locator('.pptx-ribbon-more').click();
    await expect(tab.locator('.pptx-ribbon-overflow .pptx-ribbon-group').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(tab.locator('.pptx-ribbon-overflow')).toBeHidden();
    await tab.locator('[data-tab=view]').click();
    const rulers = tab.getByRole('button',{name:'눈금자 표시'});
    await rulers.click();
    await expect(tab.locator('.pptx-ruler-h')).toContainText('cm');
    await rulers.click();
    await expect(tab.locator('.pptx-ruler')).toHaveCount(0);
    await tab.locator('[data-tab=home]').click();
    const sampleLatency = async (kind:'switch'|'input',key:string) => {
      await tab.evaluate((root,kind)=>{
        const name = 'mi-office:'+kind;
        performance.clearMarks(name);
        const current = () => kind==='switch'
          ? root.querySelector('.pptx-canvas .pptx-slide')?.getAttribute('data-slide-index')
          : root.querySelector('[contenteditable=true]')?.textContent;
        const before = current();
        // The editor's key scope consumes the event on window, before it reaches the view.
        window.addEventListener('keydown',event=>{
          const start = event.timeStamp;
          // The task posted from rAF runs after that frame's rendering steps.
          requestAnimationFrame(()=>setTimeout(()=>{
            if (current() && current()!==before) performance.mark(name,{detail:performance.now()-start});
          },0));
        },{once:true,capture:true});
      },kind);
      await page.keyboard.press(key);
      const result = await page.waitForFunction(kind=>performance.getEntriesByName('mi-office:'+kind,'mark')[0],kind,{timeout:3000});
      try { return await result.evaluate(entry=>(entry as PerformanceMark).detail as number); }
      finally { await result.dispose(); }
    };
    const switches:number[] = [], inputs:number[] = [];
    await tab.locator('.pptx-viewer').focus();
    for (let i=0;i<24;i++) switches.push(await sampleLatency('switch',i%8<4?'PageDown':'PageUp'));
    await expect(slide).toHaveAttribute('data-slide-index','1');
    await slide.locator('[data-editable="1"]').first().dblclick();
    for (let i=0;i<24;i++) inputs.push(await sampleLatency('input','a'));
    const p95 = (values:number[])=>Number(values.sort((a,b)=>a-b)[Math.ceil(values.length*0.95)-1].toFixed(2));
    console.log('mi-office:p95 (ms)',{switch:p95(switches),input:p95(inputs)});
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText('합성 편집 확인');
    await expect(slide.locator('[contenteditable=true]')).toContainText('합성 편집 확인');
    await page.keyboard.press('Control+s');
    await expect(page.locator('.notice').filter({hasText:'저장했어요.'}).last()).toBeVisible();
    await close();
    await open('basic.pptx');
    await expect(slide).toContainText('합성 편집 확인');
    const archive = join(root,'MI/.mi/archive');
    const backups = (await readdir(archive,{recursive:true})).filter(f=>f.endsWith('basic.pptx.bak'));
    expect(backups).toHaveLength(1);
    expect(await readFile(join(archive,backups[0]))).toEqual(Buffer.from(basic));
    await edit('충돌 시 유지');
    await writeFile(join(root,'basic.pptx'),basic);
    await page.keyboard.press('Control+s');
    await expect(page.locator('.notice').filter({hasText:'다른 곳에서 파일이 변경'})).toBeVisible();
    expect(await readFile(join(root,'basic.pptx'))).toEqual(Buffer.from(basic));
    await close();
    const results = join(repo,'qa/results/office');
    await mkdir(results,{recursive:true});
    await open('통합.pptx');
    await slide.click({position:{x:4,y:4}});
    await page.keyboard.press('Alt+Equal');
    const equation = tab.locator('.pptx-equation');
    await equation.locator('textarea').fill('\\frac{x}{2}');
    await expect(equation.locator('mfrac')).toHaveCount(1);
    await equation.locator('[data-confirm]').click();
    await expect(slide.locator('mfrac')).toHaveCount(1);
    await expect(tab.locator('.pptx-viewer')).toBeFocused();
    for (const kind of ['shapes','group','picture','excel-chart','slides']) {
      const format = kind === 'slides' ? SLIDES_FORMAT : GVML_FORMAT;
      const fixture = await readFile(join(repo,'plugin/test/fixtures/office/clip-'+kind+'.zip'));
      const ready = await page.evaluate(({format,base64})=>{
        const load = (window as any).require;
        const clipboard = load('electron').clipboard;
        const bytes = load('node:buffer').Buffer.from(base64,'base64');
        clipboard.writeBuffer(format,bytes);
        return clipboard.has(format) && clipboard.readBuffer(format).equals(bytes);
      },{format,base64:fixture.toString('base64')});
      expect(ready, kind + ' fixture must reach the system clipboard before paste').toBe(true);
      const before = await slide.locator('[data-selectable="1"]').count();
      if (kind === 'slides') await tab.locator('.pptx-thumb').first().click();
      await page.keyboard.press('Control+v');
      if (kind === 'slides') await expect(tab.locator('.pptx-thumb')).toHaveCount(7);
      else await expect.poll(()=>slide.locator('[data-selectable="1"]').count()).toBeGreaterThan(before);
      await expect(tab.locator('.pptx-paste-options')).toBeVisible();
      await page.keyboard.press('Control+c');
      const copied = await page.evaluate(format=>(window as any).require('electron').clipboard.readBuffer(format).toString('base64'),format);
      const packageBytes = Buffer.from(copied,'base64');
      expect(packageBytes.equals(fixture)).toBe(false);
      expect(openZip(packageBytes).has('[Content_Types].xml')).toBe(true);
      await writeFile(join(results,'copy-'+kind+'.zip'),packageBytes);
    }
    await page.keyboard.press('Control+s');
    await expect.poll(async () => text(openZip(await readFile(join(root,'통합.pptx'))).read('ppt/presentation.xml')!)
      .match(/<p:sldId /g)?.length).toBe(7);
    await close();
    await open('통합.pptx');
    await expect(slide.locator('mfrac')).toHaveCount(1);
    await close();
    await cp(join(root,'통합.pptx'),join(results,'obsidian.pptx'));
    await open('보호.pptx');
    await expect(tab).toContainText(/보호.*손상/);
    await expect(tab.locator('.pptx-ribbon')).toHaveCount(0);
    await close();
    await open('연습.potx');
    await expect(slide).toBeVisible();
    await expect.poll(()=>page.evaluate(()=>window.app!.workspace.getActiveFile()?.name)).toBe('연습.pptx');
    expect(text(openZip(await readFile(join(root,'연습.pptx'))).read(types)!)).toContain('presentationml.presentation.main');
    expect(await readFile(join(root,'연습.potx'))).toEqual(Buffer.from(template));
    await close();
    await page.evaluate(async file=>{
      await window.app!.workspace.getLeaf('tab').setViewState({type:'mi-note',active:true,state:{file,ref:'N-0001'}});
    },note);
    const mi = page.locator('.mod-root [data-type=mi-note]:visible').last();
    await mi.locator('[data-link="basic.pptx"]:not([data-office-embed])').first().click();
    await expect(slide).toHaveAttribute('data-slide-index','1');
    await close();
    await expect(mi.locator('[data-office-embed] canvas[data-slide-index="1"]')).toBeVisible();
    await mi.locator('[data-office-embed][data-link="basic.pptx#3"]').click();
    await expect(slide).toHaveAttribute('data-slide-index','3');
    await close();
    for (const mode of ['preview','source']) {
      await page.evaluate(async mode=>{
        await window.app!.workspace.getLeaf('tab').setViewState({type:'markdown',active:true,state:{file:'일반.md',mode,source:false}});
      },mode);
      const card = page.locator('.markdown-source-view:visible, .markdown-reading-view:visible')
        .locator('.mi-office-card[data-link="basic.pptx#3"]').first();
      await expect(card.locator('canvas')).toBeVisible();
      await card.click();
      await expect(slide).toHaveAttribute('data-slide-index','3');
      await close();
      await close();
    }
  });
});
