import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

// 구조 화면의 제목 너비(px). 0.8.27을 이 시험의 화면에서 잰 값이며, 같은 폭에서 이보다 좁아지면 안 된다.
const titleWidth0827 = new Map<number,number>([[430,258],[460,282],[461,180],[600,290],[601,219],[680,272],[760,312],[761,133],[766,137],[800,159],[850,179],[880,191],[920,207],[921,168],[960,181],[1440,341]]);

test('responsive tables use only visible tracks', async t => {
  const load = createRequire(resolve('package.json'));
  const { chromium } = load('playwright') as typeof import('playwright');
  const { build } = load('esbuild') as typeof import('esbuild');
  const bundle = await build({
    stdin:{resolveDir:process.cwd(),contents:`
      export {renderStructure} from './src/views/structure';
      export {renderIssues} from './src/views/issues';
      export {renderPlan} from './src/views/plan';
      export {dateLabel} from './src/views/issueInline';
    `},bundle:true,platform:'browser',globalName:'mi',write:false,
    external:['obsidian','electron','node:*','mi:sample'],
  });
  const browser = await chromium.launch({channel:'msedge'});
  t.after(()=>browser.close());
  const css = ['styles/tokens.css', ...readdirSync('styles').sort()
    .filter(name=>name.endsWith('.css') && !['tokens.css','interaction.css'].includes(name))
    .map(name=>'styles/'+name),'src/util/host.css','styles/interaction.css']
    .map(path=>readFileSync(path,'utf8')).join('\n');
  for (const kind of ['Structure','Plan','Issues','Journal']) for (const custom of [false,true]) {
    if (custom && kind === 'Journal') continue;
    await t.test(kind + (custom ? ' saved' : ' default'),async t=>{
      const p = await browser.newPage({offline:true,viewport:{width:1440,height:900}});
      t.after(()=>p.close());
      const errors:string[]=[];
      p.on('pageerror',e=>errors.push(e.message));
      await p.setContent('<body class="theme-light" style="margin:0"><div class="mi-root" style="height:900px"><main id="host"><div class="view"></div></main></div></body>');
      await p.addStyleTag({content:css});
      await p.addScriptTag({content:`
        crypto.randomUUID ??= ()=>'fixture-id';
        window.require=()=>new Proxy({setIcon(){},parseYaml:()=>({}),realpathSync:{native(){}},promisify:f=>f},
          {get:(o,k)=>o[k]||function(){}});
        ${bundle.outputFiles[0].text}
      `});
      assert.deepEqual(errors,[]);
      await p.evaluate(`
        const pane=document.querySelector('.view'), custom=${custom};
        pane.style.width='680px';
        const issue={id:'T-1',title:'시험 제목 '.repeat(30),path:'test.md',parent:'',order:1,level:'issue',
          status:'todo',priority:'normal',mark:'',step:'',due:'2027-12-25',planned:'',requester:'',assignee:'',
          project:'시험 프로젝트',product:'시험 제품',labels:[],fields:{},created:'',updated:''};
        const saved=custom?{structureBoards:{lastBoardId:'default',byBoard:{default:{
          columns:[0,3,2,4,5,6,8],fixed:[3],widths:[220,50,96,185]}}},
          'planWidths:P':{3:185},issueWidths:{1:380},issueColumns:['-project','created']}:{};
        const data={issues:new Map([[issue.id,issue]]),notes:new Map(),journals:new Map(),
          plans:new Map([['P',{id:'P',path:'P.md',productId:'A',productName:'시험',plan:'P',owner:'',packVer:1}]]),
          steps:async()=>[{id:'1',code:'001001',name:'시험',kind:'mi',stage:'1',owner:'',next_lot:'',
            tool_group:'시험',method:'test',tool:'',ppid:'',note:''}],
          state:(key,d)=>saved[key]??d,remember:async(k,v)=>{saved[k]=v},read:async path=>path==='P.md'?'':null,
          subscribe:()=>()=>{}};
        const ctx={data,me:'',today:'2027-01-01',selection:{},levels:()=>[],select(){},notify:m=>{throw Error(m)}};
        if ('${kind}'==='Journal') {
          pane.classList.add('mi-jr');
          pane.innerHTML='<div class="jr-list"><span class="today-when">'+mi.dateLabel(issue.due,ctx.today)+'</span></div>';
        } else mi.render${kind}(pane,ctx,'${kind==='Plan'?'P':''}');
      `);
      const widthOf = (selector:string)=>p.locator(selector).first().evaluate(el=>el.getBoundingClientRect().width);
      let dragged = 0;
      const widths = [680,800,850,960,1000,1440];
      if (kind==='Structure' && !custom) widths.splice(-1,1,...[...titleWidth0827.keys()].filter(w=>!widths.includes(w)),1440,680,1440);
      for (const width of widths) {
        await p.locator('.view').evaluate((view,w)=>{view.style.width=w+'px'},width);
        await p.evaluate(()=>new Promise<void>(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())))));
        assert.deepEqual(errors,[]);
        if (kind==='Journal') {
          assert.ok(await p.locator('.mi-date').evaluate(el=>getComputedStyle(el).fontSize===getComputedStyle(el.parentElement!).fontSize));
          break;
        }
        if (kind==='Structure' || kind==='Plan') {
          const structure=kind==='Structure';
          const count=structure ? (custom || width>920 ? 7 : width>760 ? 6 : width>600 ? 4 : width>460 ? 3 : 2) : (width>840 ? 9 : 8);
          if (!dragged && width===680 && (!structure || !custom)) {
            const hidden=structure ? '.sth .cpath' : '.grh .c-tool';
            assert.equal(await p.locator(hidden+' [data-resize-column]').count(),0);
          }
          for (const selector of structure?['.sth','.str[data-issue]']:['.grh','.grr[data-step]']) {
            const row=p.locator(selector).first();
            assert.ok(await row.count(),await p.locator('.view').innerText());
            assert.equal(await row.locator(':scope > div:visible').count(),count,selector+' '+width);
            assert.equal(await row.evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),count);
          }
          if (structure && !custom) {
            const title=p.locator('.str .mi-structure-title').first();
            const was=titleWidth0827.get(width), now=Math.round(await widthOf('.str .mi-structure-title'));
            if (was && !dragged) assert.ok(now>=was,`title at ${width}: ${now}, 0.8.27 ${was}`);
            if (width<=920) {
              assert.ok(await title.evaluate(el=>el.title.includes(el.textContent!) && getComputedStyle(el).whiteSpace==='nowrap'));
              await p.locator('.st').focus();
              await p.keyboard.press('Home');
              const preview=p.locator('.mi-structure [role=tooltip]:visible');
              await preview.waitFor({timeout:1500});
              assert.equal(await preview.textContent(),await title.textContent());
              await p.locator('[data-board-search]').focus();
              assert.ok(await preview.isHidden());
            }
          }
          if (structure && !custom && width===1440) {
            const handle=p.locator('.sth .cpath [data-resize-column]');
            if (!dragged) {
              const box=(await handle.boundingBox())!;
              const start=await widthOf('.sth .cpath');
              await p.mouse.move(box.x+3,box.y+5);
              await p.mouse.down();
              await p.mouse.move(box.x+43,box.y+5);
              await p.mouse.up();
              dragged=await widthOf('.sth .cpath');
              assert.equal(dragged,Math.round(start+40));
            } else {
              assert.equal(await widthOf('.sth .cpath'),dragged);
              await handle.dblclick();
              assert.ok(await widthOf('.sth .cpath')<dragged);
            }
          }
          if (structure && custom) assert.equal(await widthOf('.sth .cpath'),185);
          if (!structure) {
            assert.equal(await p.locator('.grh .c-tool').isVisible(),width>840);
            if (width<=840) {
              assert.ok(await p.locator('.gr').evaluate(el=>el.scrollWidth-el.clientWidth<=1),'Plan overflow at '+width);
              assert.equal(await p.locator('.mtx:visible,.packmeta:visible,.grr .c-tool:visible').count(),0);
              await p.locator('.grr[data-step] .c-meth').first().click();
              await p.keyboard.press('Tab');
              assert.ok(await p.locator('.grr .c-ppid.act').isVisible());
              await p.keyboard.press('Shift+Tab');
              assert.ok(await p.locator('.grr .c-meth.act').isVisible());
            }
            else if (custom) assert.equal(await widthOf('.grh .c-tool'),185);
          }
        } else {
          const scroll=p.locator('.mi-issues-scroll');
          assert.equal(await scroll.locator('tr[data-issue]').count(),1,await scroll.innerText());
          if (!custom && width>=1440) assert.ok(await scroll.evaluate(el=>el.scrollWidth-el.clientWidth<=1));
          if (custom) {
            assert.equal(await widthOf('col[data-field=title]'),380);
            assert.equal(await widthOf('col[data-field=project]'),0);
            assert.ok(await widthOf('col[data-field=created]')>0);
          }
          assert.ok(await scroll.locator('td .mi-date').evaluate(el=>el.firstElementChild!.getBoundingClientRect().width<=el.clientWidth+1));
          for (const field of ['assignee','requester']) {
            const size=await widthOf('col[data-field='+field+']');
            assert.ok(size>=48 && size<=60,field+' '+size);
            assert.ok(await scroll.locator('th[data-issue-head='+field+'] [data-issue-sort]').evaluate(el=>
              el.getBoundingClientRect().right<=el.parentElement!.getBoundingClientRect().right+1),field+' header');
          }
          assert.ok(await scroll.locator('td :is([data-inline-field=due],[data-inline-field=status])').evaluateAll(cells=>
            cells.length===2 && cells.every(cell=>cell.scrollWidth<=cell.clientWidth+1)));
        }
      }
    });
  }
});
