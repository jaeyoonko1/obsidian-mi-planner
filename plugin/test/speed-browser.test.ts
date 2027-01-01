import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';
import { store } from './editorBrowserStore';

const local = createRequire(resolve('package.json'));
const { chromium } = local('playwright') as typeof import('playwright');
const { build } = local('esbuild') as typeof import('esbuild');

test('switching views and filtering a large Plan in Chromium', async t => {
  const bundle = await build({ stdin: { resolveDir: process.cwd(), contents: `
    export { renderTasks } from './src/views/tasks';
    export { renderJournal } from './src/views/journal';
    export { renderIssues } from './src/views/issues';
    export { renderPlan } from './src/views/plan';
    export { todayInSeoul } from './src/core/dates';
    export { DEFAULT_LEVELS } from './src/core/structure/definitions';
  ` }, bundle:true, write:false, globalName:'bundle', external:['obsidian','node:*','electron','mi:sample'] });
  const browser = await chromium.launch(process.env.MI_BROWSER ? {executablePath:process.env.MI_BROWSER} : {channel:'msedge'});
  t.after(() => browser.close());
  const p = await browser.newPage({offline:true, viewport:{width:1440,height:900}, reducedMotion:'reduce'});
  const errors:string[] = [];
  p.on('pageerror', e => errors.push(e.message));
  await p.setContent('<body class="theme-light"><main class="mi-root" style="height:880px;display:flex;flex-direction:column;overflow:hidden"></main></body>');
  const styles = readdirSync('styles').filter(s=>s.endsWith('.css')).map(s=>'styles/'+s);
  await p.addStyleTag({content:[...styles,'src/util/host.css'].map(path=>readFileSync(path,'utf8')).join('\n')});
  await p.addScriptTag({content:store+`
    crypto.randomUUID ??= ()=>'fixture';
    const original = window.require;
    window.require = k=>Object.assign(original(k),{Scope:class {register(){}},parseYaml:JSON.parse,getIconIds:()=>[],
      setIcon:el=>el.innerHTML='<svg viewBox="0 0 24 24"><path d="M2 12h20M12 2v20"/></svg>'});
    ${bundle.outputFiles[0].text}
    const root=document.querySelector('main'), today='2027-01-01', messages=[], listeners=new Set();
    const plan={id:'PL-000001',productId:'P-000001',productName:'합성',plan:'합성 계획',owner:'테스트',path:'MI/제품/합성/계획.md'};
    const steps=Array.from({length:1014},(_,i)=>({id:'S-'+i,code:'OPI'+i,name:'합성 Step '+i,kind:i?'mi':'proc',
      owner:'',stage:'2',next_lot:'',tool_group:'OP',tool:'OP-01',method:'검사',ppid:'',note:''}));
    const issues=new Map();
    const data={issues,plans:new Map([[plan.id,plan]]),steps:async()=>steps.slice(),journals:new Map(),notes:new Map(),
      state:(k,v)=>v,read:async path=>path===plan.path?'---\\n{}\\n---\\n':null,
      recentFiles:()=>[],subscribe:f=>{listeners.add(f);return ()=>listeners.delete(f)},remember:async()=>{}};
    const ctx={data,get today(){return bundle.todayInSeoul(Date.UTC(2027,0,1))},me:'테스트',selection:{},select:v=>ctx.selection=v,levels:()=>bundle.DEFAULT_LEVELS,
      notify:msg=>messages.push(msg),refresh(){},open(){}};
    const frame=()=>new Promise(requestAnimationFrame), blocks=[];
    new PerformanceObserver(list=>blocks.push(...list.getEntries().map(e=>[e.startTime,e.duration]))).observe({type:'longtask'});
    let dispose;
    async function show(name) {
      dispose?.();
      root.innerHTML='<div id="host"><div class="view"></div></div>';
      const host=root.querySelector('.view'), draw=bundle['render'+name]??bundle.renderJournal;
      dispose=await draw(host,ctx,name==='Plan'?plan.id:draw===bundle.renderJournal?name+':'+today:'');
    }
  `});
  const cdp=await p.context().newCDPSession(p);
  await cdp.send('Performance.enable');
  async function metrics() {
    return Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
  }
  for (const size of [341,3000]) {
    const report = await p.evaluate(`(async()=>{
      for(let i=issues.size;i<${size};i++){
        const id='T-'+(1000+i);
        issues.set(id,{id,title:'합성 '+id,level:'issue',priority:'normal',status:'todo',mark:'',due:'2027-01-09',order:i,
          step:'S-'+(i%1014),planned:i%3?today:'2027-01-02',requester:'',parent:'',assignee:'',fields:{},path:'MI/이슈/'+id+'.md'});
      }
      const times={}, gaps=[], mounts=[], counts={};
      listeners.forEach(fn=>fn('MI/이슈/T-1000.md'));
      for(let pass=0;pass<${process.env.MI_PROFILE ? 5 : 1};pass++){
        let prev=await frame(), running=true;
        function sample(now){gaps.push(now-prev);prev=now;if(running)requestAnimationFrame(sample)}
        requestAnimationFrame(sample);
        for(const [name,selector] of Object.entries({Tasks:'.ir',week:'.jr-day .le',Issues:'tr[data-issue]',month:'.dn',day:'.jr-day .le'})){
          const start=performance.now();
          mounts.push([start,name]);
          await show(name);
          const sync=performance.now()-start;
          for(let i=0;i<40&&!root.querySelector(selector);i++)await frame();
          await frame();await frame();
          (times[name]??=[]).push([Math.round(sync),Math.round(performance.now()-start)]);
          counts[name]=root.querySelectorAll(selector).length;
          await new Promise(r=>setTimeout(r,Math.max(0,115-(performance.now()-start))));
        }
        running=false;
        await frame();
      }
      gaps.sort((a,b)=>a-b);
      return {times,counts,p95:gaps[Math.ceil(.95*gaps.length)-1],max:gaps.at(-1),over:gaps.filter(g=>g>50.1).length,
        blocks:blocks.splice(0).filter(([start])=>start>=mounts[0][0]-2).map(([start,duration])=>[mounts.findLast(([time])=>time<=start+2)?.[1],duration]),messages};
    })()`);
    t.diagnostic(size+' '+JSON.stringify(report));
    assert.ok(Object.values(report.counts).every(Boolean));
    assert.deepEqual(report.messages,[]);
  }
  await p.evaluate('show("Plan")');
  const search=p.locator('#pq');
  await p.locator('[data-step="S-1"]').waitFor();
  if (process.env.MI_PROFILE) {
    const times:number[]=[];
    for (const code of ['OPI983','OPI611','OPI754','OPI905','OPI848']) {
      await search.click();
      await search.press('Control+a');
      const start=performance.now();
      await p.keyboard.insertText(code);
      await p.getByText(code,{exact:true}).first().waitFor({state:'visible'});
      await p.evaluate('frame().then(frame)');
      times.push(Math.round(performance.now()-start));
    }
    t.diagnostic('insertText to visible + two frames '+JSON.stringify(times));
    await search.clear();
    await p.locator('[data-step="S-1"]').waitFor();
  }
  const before=await metrics();
  const result=await p.evaluate(`(async()=>{
    const input=root.querySelector('#pq'), grid=root.querySelector('#gr'), body=root.querySelector('#grb');
    input.focus();
    const times=[];
    const set=value=>{input.value=value;input.dispatchEvent(new InputEvent('input',{bubbles:true}))};
    for(const code of ['OPI983','OPI611','OPI754','OPI905','OPI848']){
      await frame();
      const start=performance.now();
      set(code);
      const sync=performance.now()-start;
      await frame();await frame();
      if(!body.textContent.includes(code)||grid.ariaRowCount!=='3')throw Error('wrong result '+code);
      times.push([+sync.toFixed(2),Math.round(performance.now()-start)]);
    }
    set('');await frame();await frame();
    grid.scrollTop=5000;
    await frame();await frame();
    const top=grid.scrollTop;
    const summary=root.querySelector('.sum').firstElementChild;
    const changes=[];
    const observer=new MutationObserver(records=>changes.push(...records.map(r=>Array.from(r.addedNodes,n=>n.textContent).join(''))));
    observer.observe(body,{childList:true});
    set('OPI983');set('OPI611');set('OPI754');
    input.setSelectionRange(2,4);
    await frame();await frame();observer.disconnect();
    const latest=changes.length===1&&changes[0].includes('OPI754')&&!changes[0].includes('OPI611');
    const caret=document.activeElement===input&&input.selectionStart===2&&input.selectionEnd===4;
    set('');await frame();await frame();
    return {times,latest,caret,kept:summary.isConnected,top,restored:grid.scrollTop,messages};
  })()`);
  const after=await metrics();
  t.diagnostic(JSON.stringify(result)+' '+JSON.stringify(Object.fromEntries(['LayoutCount','RecalcStyleCount','Nodes','LayoutDuration','RecalcStyleDuration','ScriptDuration'].map(k=>[k,after[k]-before[k]]))));
  assert.deepEqual(errors,[]);
  assert.deepEqual(result.messages,[]);
  assert.ok(result.latest && result.caret && result.kept);
  assert.ok(result.top>0);
  assert.equal(result.restored,result.top);
  await search.fill('OPI983');
  await p.locator('[data-step="S-983"]').waitFor();
  await p.evaluate(`window.app={keymap:{pushScope(){},popScope(){}},loadLocalStorage:()=>window.drafts,saveLocalStorage:(key,value)=>window.drafts=value};
    data.writeSteps=async()=>messages.push('unexpected write')`);
  await p.locator('[data-step="S-983"] [data-col="1"]').dblclick();
  await p.locator('[data-edit]').fill('합성 초안');
  await search.fill('OPI611');
  await p.locator('[data-step="S-611"]').waitFor();
  assert.equal(await p.locator('[data-edit]').inputValue(),'합성 초안');
  assert.equal(await p.evaluate('ctx.selection.step'),'S-983');
  await p.locator('[data-edit]').press('Escape');
  assert.deepEqual(await p.evaluate('messages'),[]);
  const hidden=await p.evaluate(`(async()=>{
    await show('week');
    const days=root.querySelector('.jr-days');
    for(let i=0;i<20&&!days.querySelector('[data-iss]');i++)await frame();
    root.querySelector('[data-jr-view=month]').click();
    for(let i=0;i<20&&!days.hidden;i++)await frame();
    const count=()=>days.querySelectorAll('[data-iss]').length;
    const initial=count();
    await frame();await frame();await frame();
    return [days.hidden,initial,count()];
  })()`);
  assert.ok(hidden[0] && hidden[1]>0);
  assert.equal(hidden[1],hidden[2]);
  await p.evaluate(`(async()=>{
    delete window.app;
    const read=data.read;
    const pending=new Promise(r=>window.releaseDay=()=>r(null));
    data.read=path=>path.endsWith(today+'.md')?pending:read(path);
    root.tabIndex=-1;
    root.focus();
    await show('day');
  })()`);
  assert.equal(await p.evaluate("document.activeElement.matches('.mi-first-input')"),true);
  await p.keyboard.type('early text');
  await p.evaluate('releaseDay()');
  await p.locator('.jr-day.selected .le').waitFor();
  await p.waitForFunction(()=>document.activeElement?.matches('.jr-day.selected .le'));
  assert.equal(await p.locator('.jr-day.selected .le-t').first().textContent(),'early text');
  assert.deepEqual(errors,[]);
  await p.evaluate('dispose()');
});
