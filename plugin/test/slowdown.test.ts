import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';

const load = createRequire(resolve('package.json'));
const { chromium } = load('playwright') as typeof import('playwright');
const { build } = load('esbuild') as typeof import('esbuild');

test('workspace regressions in offline Edge', async t => {
  const bundle = await build({ stdin: { resolveDir: process.cwd(), contents: `
    export { renderTasks } from './src/views/tasks';
    export { renderStructure } from './src/views/structure';
    export { renderKanban } from './src/views/kanban';
    export { mountJournalList } from './src/views/journalList';
    export { DEFAULT_LEVELS } from './src/core/structure/definitions';
    export { NativeHost } from './src/host';
    export { FindController } from './src/editor/findBar';
    export { mountHtml, htmlCommand } from './src/views/htmlPage';
  ` }, bundle:true, write:false, globalName:'api', external:['obsidian','electron','node:*','mi:sample'] });
  const browser = await chromium.launch({ channel:'msedge' });
  t.after(() => browser.close());
  const page = await browser.newPage({ offline:true, reducedMotion:'reduce' });
  const errors:string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('https://fixture.invalid/',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><main class="mi-root"></main>'}));
  await page.goto('https://fixture.invalid/');
  await page.addStyleTag({ content: '.st,#tl2,.kb-list,.jr-list{height:180px;overflow:auto} .str,.ir{height:30px}' });
  await page.addScriptTag({ content:`
    crypto.randomUUID ??= () => 'fixture';
    const storage=new Map();
    window.app={loadLocalStorage:k=>storage.get(k),saveLocalStorage:(k,v)=>storage.set(k,v)};
    class Component { register(f){this.unload=f} }
    function require() { return new Proxy({Scope:class { register(){} }, Component, parseYaml:JSON.parse,
      createHash:()=>({update:text=>({digest:()=>text})})}, {get:(o,k)=>o[k] ?? function(){}}); }
    ${bundle.outputFiles[0].text}
    const root = document.querySelector('main');
    const settle = () => new Promise(r => requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const today = '2026-12-30';
    function fixture() {
      const issues = new Map(Array.from({length:24}, (_,i)=>{
        const id = 'T-'+(1000+i);
        return [id,{id,title:id,level:'issue',priority:'normal',status:'todo',mark:'',due:'2027-01-02',
          step:'',planned:today,requester:'',parent:i===1?'T-1000':'',assignee:'',fields:{},path:'MI/이슈/'+id+'.md'}];
      }));
      const listeners = new Set();
      const data = {issues, plans:new Map(), journals:new Map(), notes:new Map(), state:(k,v)=>k==='structureView'?{otherFolded:false}:v,
        subscribe:f=>{listeners.add(f);return ()=>listeners.delete(f)}, read:async()=>null, remember:async()=>{}};
      const ctx = {data,today,me:'',selection:{},select:v=>ctx.selection=v,levels:()=>api.DEFAULT_LEVELS,
        notify:msg=>{throw Error(msg)},refresh(){}};
      function change(title) {
        const old = issues.get('T-1002');
        issues.set(old.id,{...old,title});
        listeners.forEach(f=>f(old.path));
      }
      return {ctx,change};
    }
    function mount(name,ctx) {
      const pane = root.appendChild(document.createElement('section'));
      pane.className='mi-root';
      const host = pane.appendChild(document.createElement('div'));
      if(name!=='Journal') return {pane,dispose:api['render'+name](host,ctx,'')};
      const c = new AbortController();
      host.innerHTML='<header></header><div class="jr-list"></div>';
      api.mountJournalList({head:host.firstChild,list:host.lastChild,view:host,ctx,signal:c.signal,
        flush:async()=>{},report:e=>{throw e}});
      return {pane,dispose:()=>c.abort()};
    }
  ` });
  for (const name of ['Structure','Kanban','Tasks','Journal']) await t.test(name+' defers saves only in hidden panes', async () => {
    const result = await page.evaluate(`(async()=>{
      const {ctx,change}=fixture();
      const a=mount('${name}',ctx), b=mount('${name}',ctx);
      try {
        await settle();
        const scroll=a.pane.querySelector('.st,#tl2,.jr-list,.kb-list');
        if(scroll) scroll.scrollTop=60;
        const draft=a.pane.querySelector('#qa') ?? a.pane.querySelector('[data-inline-add] [data-inline-input=title]');
        draft.value='합성 초안';
        draft.dispatchEvent(new Event('input',{bubbles:true}));
        const top=scroll?.scrollTop;
        a.pane.hidden=true;
        let writes=0;
        const observer=new MutationObserver(changes=>writes+=changes.length);
        observer.observe(a.pane,{subtree:true,childList:true});
        for(const title of ['수정 중','최종 제목']) {change(title);await settle()}
        observer.disconnect();
        const fresh=p=>p.textContent.includes('최종 제목');
        const before=[writes,fresh(a.pane),fresh(b.pane)];
        a.pane.hidden=false;
        await settle();
        return [...before,fresh(a.pane),scroll?.scrollTop===top,draft.isConnected && draft.value==='합성 초안'];
      } finally {for(const v of [a,b]){v.dispose();v.pane.remove()}}
    })()`);
    assert.deepEqual(result,[0,false,true,true,true,true]);
  });
  await t.test('Kanban ignores a read that finishes after the tab is hidden',async()=>{
    const result=await page.evaluate(`(async()=>{
      const {ctx,change}=fixture(),v=mount('Kanban',ctx);
      try {
        await settle();
        let release;
        ctx.data.read=async path=>path.endsWith('kanban.json') ? new Promise(r=>release=r) : null;
        change('늦은 읽기');
        await settle();
        v.pane.hidden=true;
        await settle();
        ctx.data.read=async()=>null;
        release(null);
        await settle();
        const hidden=v.pane.textContent.includes('늦은 읽기');
        v.pane.hidden=false;
        await settle();
        return [hidden,v.pane.textContent.includes('늦은 읽기')];
      } finally {v.dispose();v.pane.remove()}
    })()`);
    assert.deepEqual(result,[false,true]);
  });
  await t.test('HTML, picture and attachment reuse only their own tab', async () => {
    const counts = await page.evaluate(async () => {
      const leaves:any[] = [], activated:string[] = [];
      const workspace = {containerEl:document.body,
        getLeavesOfType:(type:string)=>leaves.filter(l=>l.getViewState().type===type),
        iterateAllLeaves:(fn:any)=>leaves.forEach(fn),
        getMostRecentLeaf:()=>leaves.at(-1),
        getLeaf:()=>{
          let state:any;
          const leaf = {view:{containerEl:document.body},getViewState:()=>state,setViewState:(s:any)=>state=s,
            openFile:(file:any)=>state={type:'image',state:{file:file.path}}};
          leaves.push(leaf);
          return leaf;
        },
        revealLeaf(){}, setActiveLeaf:(leaf:any)=>activated.push(leaf.getViewState().state.file),
      };
      const h=Object.create((window as any).api.NativeHost.prototype);
      h.plugin={app:{workspace,vault:{getFileByPath:(path:string)=>({path,stat:{ctime:0},extension:path.split('.').pop()})}}};
      const paths=['MI/노트/합성.html','MI/노트/합성.png','MI/첨부/합성.png'];
      for(const path of [...paths,...paths]) await h.openFile(path);
      return [leaves.length,activated];
    });
    assert.deepEqual(counts,[3,['MI/노트/합성.html','MI/노트/합성.png','MI/첨부/합성.png']]);
  });
  await t.test('presentation is routed to the Office tab owner', async () => {
    assert.equal(await page.evaluate(async()=>{
      const h=Object.create((window as any).api.NativeHost.prototype);
      h.plugin={app:{workspace:{activeLeaf:{view:{containerEl:document.body}}},vault:{getFileByPath:(path:string)=>({path,stat:{ctime:0},extension:'pptx'})}}};
      h.context={office:{open:(path:string)=>path}};
      return h.openFile('MI/노트/합성.pptx');
    }),'MI/노트/합성.pptx');
  });
  await t.test('closing a find window releases its registration before plugin unload',async()=>{
    const result=await page.evaluate(()=>{
      const callbacks:Function[]=[];
      const events:any={};
      const workspace={containerEl:document.body,on:(key:string,fn:Function)=>events[key]=fn};
      const children=new Set<any>();
      const plugin={app:{workspace},register:(f:Function)=>callbacks.push(f),registerEvent(){},
        addChild(c:any){children.add(c);return c},removeChild(c:any){children.delete(c);c.unload()}};
      const find=new (window as any).api.FindController({},()=>true,()=>{});
      find.install(plugin);
      const before=callbacks.length+children.size;
      const frame=document.body.appendChild(document.createElement('iframe'));
      const popout=frame.contentWindow!;
      events['window-open']({},popout);
      find.recent={root:frame.contentDocument!.body};
      popout.dispatchEvent(new Event('pagehide'));
      frame.remove();
      const retained=callbacks.length+children.size-before;
      callbacks.forEach(fn=>fn());
      children.forEach(child=>child.unload());
      return [retained,!!find.recent];
    });
    assert.deepEqual(result,[0,false]);
  });
  await t.test('Structure preserves folded branches and selection across hidden saves',async()=>{
    const result=await page.evaluate(`(async()=>{
      const {ctx,change}=fixture(),v=mount('Structure',ctx);
      try {
        await settle();
        v.pane.querySelector('[data-issue="T-1000"] [data-action=fold]').click();
        v.pane.querySelector('[data-issue="T-1002"] .nm').click();
        v.pane.hidden=true;
        await settle();
        change('합성 수정');
        await settle();
        v.pane.hidden=false;
        await settle();
        return [!!v.pane.querySelector('.sel[data-issue="T-1002"]'),!v.pane.querySelector('[data-issue="T-1001"]'),
          v.pane.querySelector('[data-action=fold]').ariaExpanded];
      } finally {v.dispose();v.pane.remove()}
    })()`);
    assert.deepEqual(result,[true,true,'false']);
  });
  await t.test('HTML history uses a shared character budget and keeps the nearest large edit', async()=>{
    const result=await page.evaluate(async()=>{
      const {api}=window as any;
      const host=document.body.appendChild(document.createElement('div'));
      const path='MI/노트/합성.htm';
      const data={readHtml:async()=>new TextEncoder().encode('시작'),state:(_:any,v:any)=>v,
        subscribe:()=>()=>{},html:{get:async()=>({}),flush:async()=>{}},remember:async()=>{}};
      api.htmlCommand(host,path,'edit');
      const dispose=await api.mountHtml(host,{data,notify(){}},path);
      const source=host.querySelector('textarea')!;
      function type(value:string){source.value=value;source.dispatchEvent(new Event('input'))}
      function key(key='z'){source.dispatchEvent(new KeyboardEvent('keydown',{key,ctrlKey:true,bubbles:true}));return source.value.length}
      for(let i=1;i<=120;i++) type('a'.repeat(i));
      for(let i=0;i<120;i++) key();
      const original=source.value;
      for(let i=1;i<=6;i++) type('a'.repeat(500000+i));
      const sizes=[key(),key(),key(),key(),key('y')];
      type('b'.repeat(2100000)); type('마지막');
      sizes.push(key(),key(),key('y'));
      dispose();host.remove();
      return [original,...sizes];
    });
    assert.deepEqual(result,['시작',500005,500004,500003,500003,500004,2100000,2100000,3]);
  });
  await t.test('workspace history refuses unknown or hidden targets and scopes visible lists and files',async()=>{
    const result=await page.evaluate(async()=>{
      const h=Object.create((window as any).api.NativeHost.prototype);
      const el=document.body.appendChild(document.createElement('section'));
      el.className='workspace-leaf';
      el.tabIndex=0;
      let type='empty', file='';
      const leaf={view:{containerEl:el},getViewState:()=>({type,state:{file}}),getRoot:()=>document};
      const workspace={containerEl:document.body,activeLeaf:leaf,rootSplit:document,getMostRecentLeaf:()=>leaf,
        getLeavesOfType:()=>[leaf],iterateAllLeaves:(f:any)=>f(leaf)};
      const calls:any[]=[];
      let job:Promise<void>|undefined;
      h.plugin={app:{workspace}};
      h.context={selection:{},data:{notes:new Map(),journals:new Map(),undo:(s:any)=>calls.push(['undo',s]),redo:(s:any)=>calls.push(['redo',s]),
        subscribe:()=>()=>{}},refresh(){},notify:(s:string)=>calls.push(s?'refused':'silent')};
      h.data=h.context.data;h.run=(p:Promise<void>)=>job=p;
      async function act(action='undo'){ el.focus();h.action(action);await job }
      await act();
      type='mi-tasks';el.hidden=true;await act('redo');el.hidden=false;
      for(type of ['mi-tasks','mi-kanban','mi-issues','mi-structure']) await act('redo');
      type='mi-today';el.innerHTML='<div class="mi-jr" data-ref="day:2026-12-30">일지</div>';await act();
      el.firstElementChild!.setAttribute('data-history','list');await act();
      type='mi-note';file='MI/노트/합성.md';el.innerHTML='<div class="mi-note">합성</div>';await act();
      type='mi-plan';el.innerHTML='<div class="mi-plan" data-step-file="MI/제품/합성.steps.tsv">표</div>';await act();
      type='mi-structure';el.innerHTML='구조';h.action('undo');el.hidden=true;await job;
      el.remove();
      return calls;
    });
    assert.deepEqual(result,['refused','refused',['redo',{list:true}],...['mi-kanban','mi-issues','mi-structure'].map(screen=>['redo',{open:[],screen}]),
      ['undo','MI/일지/2026/2026-12-30.md'],['undo',{list:true}],
      ['undo',{open:[],note:'MI/노트/합성.md'}],['undo','MI/제품/합성.steps.tsv'],'refused']);
  });
  await t.test('Structure separates completion from the status picker',async()=>{
    assert.deepEqual(await page.evaluate(`(async()=>{
      const {ctx}=fixture(), v=mount('Structure',ctx);
      await settle();
      try {
        const row=v.pane.querySelector('[data-issue="T-1002"]');
        const toggle=row.querySelector('[data-action=status]');
        const picker=row.querySelector('[data-inline-field=status]');
        const values=[!!toggle.querySelector('.mi-status-ring'),toggle.textContent.trim(),picker.textContent.trim()];
        picker.click();
        return [...values,!!row.querySelector('select[data-inline-input=status]')];
      } finally {v.dispose();v.pane.remove()}
    })()`),[true,'','할 일 ▾',true]);
  });
  await t.test('Structure preserves the date before the countdown at default, legacy and narrow custom widths',async()=>{
    for(const name of ['tokens','views','structure-extra','structure-boards','issue-inline'])
      await page.addStyleTag({path:'styles/'+name+'.css'});
    const sizes=await page.evaluate(`(async()=>{
      const sizes=[];
      for(const width of [undefined,72,52,130]){
        const {ctx}=fixture();
        ctx.data.state=(k,v)=>k==='structureView' ? {otherFolded:false,widths:width?[220,50,96,130,116,54,width]:undefined} : v;
        const v=mount('Structure',ctx);
        await settle();
        try {
          const cell=v.pane.querySelector('.str .mi-structure-due');
          const label=cell.querySelector('.due');
          const date=label.firstElementChild, extra=label.querySelector('.today-left');
          sizes.push([Math.round(cell.getBoundingClientRect().width),label.textContent,
            date.getBoundingClientRect().right<=cell.getBoundingClientRect().right+1,
            extra.getBoundingClientRect().top<label.getBoundingClientRect().bottom]);
        } finally {v.dispose();v.pane.remove()}
      }
      return sizes;
    })()`);
    assert.ok(sizes[0][0]>=88);
    assert.deepEqual(sizes[0],sizes[1]);
    assert.deepEqual(sizes.map(row=>row.slice(1,3)),Array(4).fill(['1/2 · D-3',true]));
    assert.deepEqual(sizes[3],[130,'1/2 · D-3',true,true]);
    assert.equal(sizes[2][0],88);
    assert.equal(sizes[0][3],true);
  });
  assert.deepEqual(errors,[]);
});
