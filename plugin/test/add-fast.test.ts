import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import type { Browser, Page } from 'playwright';

const local = createRequire(resolve('package.json'));
let browser: Browser, script: string;
before(async () => {
  const { build } = local('esbuild') as typeof import('esbuild');
  const { chromium } = local('playwright') as typeof import('playwright');
  const result = await build({stdin:{resolveDir:process.cwd(),contents:`
    export * from './src/views/issueInline';
    export { renderTasks } from './src/views/tasks';
    export { issueRow } from './src/views/today';
    export * from './src/views/inspector';
    export * from './src/views/todayTasks';
    export * from './src/views/issueFilters';
    export * from './src/views/issuePicker';
    export * from './src/editor/newNoteFocus';
    export * from './src/editor/lineEditor/journalInput';
  `},platform:'browser',bundle:true,external:['obsidian','electron','node:*','mi:sample'],globalName:'api',write:false,
    plugins:[{name:'slow-link',setup(builder){
      builder.onLoad({filter:/data[\\/]noteIssue\.ts$/},()=>({contents:
        'export const linkNoteIssue=ctx=>ctx.link(), createNoteIssue=linkNoteIssue, issueNotes=()=>[], prepareChildIssues=()=>[];'}));
    }}]});
  script = `window.require=()=>new Proxy({Scope:class{register(){}},
    parseYaml:text=>Object.fromEntries(text.trim().split('\\n').map(s=>s.split(': '))),
    realpathSync:{native(){}}, promises:{}, promisify:f=>f
  },{get:(o,k)=>o[k]||function(){}});` + result.outputFiles[0].text;
  browser = await chromium.launch(process.env.MI_BROWSER ? {executablePath:process.env.MI_BROWSER} : {channel:'msedge'});
});
after(()=>browser?.close());

function scenario(name:string, run:(p:Page)=>Promise<void>) {
  test(name, async t=>{
    const p = await browser.newPage({offline:true,reducedMotion:'reduce'});
    t.after(()=>p.close());
    const errors:string[]=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.setDefaultTimeout(3500);
    await p.setContent('<main class="mi-root"><div id="host"></div></main>');
    await p.addScriptTag({content:script});
    await p.addScriptTag({content:`
      const root=document.querySelector('#host'), calls=[], saved=[], notices=[];
      let records=null, controller, release, reject, defaults={status:'todo'};
      window.app={loadLocalStorage:()=>structuredClone(records),saveLocalStorage:(_,v)=>records=structuredClone(v)};
      const issue={id:'T-0001',path:'a.md',title:'원래',status:'doing',assignee:'처음',due:'2026-12-30',priority:'normal'};
      const data={issues:new Map([[issue.id,issue]]),drafts:{pendingField:()=>()=>{}},state:(_,v)=>v,
        read:async path=>{
          const item=[...data.issues.values()].find(i=>i.path===path);
          return item?'---\\nmi_type: issue\\nmi_id: '+item.id+'\\ntitle: '+item.title+'\\nassignee: '+item.assignee+'\\n---\\n':null;
        }};
      const wait=()=>new Promise((ok,no)=>{release=ok;reject=()=>no(Error('파일 잠김'))});
      const ctx={data,today:'2026-12-31',me:'나',notify:s=>notices.push(s),patchIssue:async(id,v)=>{
        calls.push(v); await wait(); Object.assign(issue,v);
      }};
      function mount(options={}){
        controller=new AbortController();
        root.innerHTML=api.addRow('추가')+api.editCell(issue,'assignee');
        api.bindInline(root,ctx,{...options,defaults:()=>defaults,saved:id=>saved.push(id),create:async v=>{
          calls.push(v);await wait();
          const id='T-'+(1000+calls.length), item={...issue,...v,id,path:id+'.md'};
          data.issues.set(id,item);return item;
        }},controller.signal);
      }
      mount();
    `});
    await run(p);
    assert.deepEqual(errors,[]);
  });
}
const title='[data-inline-add] [data-inline-input=title]';
const enter=async(p:Page,text:string)=>{
  await p.keyboard.insertText(text);
  await p.keyboard.press('Enter');
};
scenario('tasks dismiss suggestions first, preserve the draft and restore keyboard or button focus',async p=>{
  await p.evaluate(`
    controller.abort();
    data.subscribe=()=>()=>{}; data.notes=new Map(); data.plans=new Map(); data.journals=new Map();
    ctx.selection={}; ctx.select=()=>{}; ctx.levels=()=>[];
    Object.assign(issue,{level:'issue',mark:'',planned:'',step:'',requester:''});
    api.renderTasks(root,ctx);void 0;
  `);
  const list=p.locator('#tl2'), add=p.locator('[data-a=add]');
  await list.press('n');
  await p.fill(title,'합성 ~내일');
  await p.keyboard.press('Escape');
  assert.equal(await p.evaluate('document.activeElement.dataset.inlineInput'),'title');
  assert.doesNotMatch(await p.innerText('[data-inline-message]'),/요일/);
  await p.keyboard.press('Escape');
  assert.ok(await p.isHidden(title));
  assert.ok(await list.evaluate(box=>box===document.activeElement));
  assert.match(await p.evaluate('JSON.stringify(records)'),/합성 ~내일/);
  assert.match(await p.evaluate('notices.at(-1)'),/이슈 추가/);
  await add.click();
  assert.equal(await p.inputValue(title),'합성 ~내일');
  await p.keyboard.press('Escape');
  assert.ok(await add.evaluate(button=>button===document.activeElement));
  await add.click();
  await p.fill(title,'');
  await p.keyboard.press('Escape');
  assert.ok(await add.evaluate(button=>button===document.activeElement));
});

scenario('Escape waits for queued additions and leaves failed submissions visible',async p=>{
  await p.evaluate('controller.abort();mount({cancelAdd:dirty=>notices.push(dirty)})');
  await p.focus(title);
  await enter(p,'첫째');
  await enter(p,'둘째');
  await p.keyboard.press('Escape');
  await p.evaluate('release()');
  await p.waitForFunction('calls.length===2');
  assert.deepEqual(await p.evaluate('notices'),[]);
  await p.evaluate('reject()');
  await p.waitForFunction('document.querySelector("[data-inline-message]").textContent.includes("파일 잠김")');
  assert.deepEqual(await p.evaluate('notices'),[]);
  assert.equal(await p.inputValue(title),'둘째');
  await p.keyboard.press('Enter');
  await p.keyboard.press('Escape');
  await p.evaluate('release()');
  await p.waitForFunction('saved.length===2');
  assert.deepEqual(await p.evaluate('notices'),[false]);
});

scenario('slow adds keep order, options, live text and a checkpoint until verified',async p=>{
  await p.focus(title);
  await p.selectOption('[data-inline-input=priority]','high');
  await p.focus(title);
  await enter(p,'새 하위 하나');
  assert.equal(await p.inputValue(title),'');
  await p.selectOption('[data-inline-input=priority]','low');
  await p.focus(title);
  await enter(p,'새 하위 둘');
  await p.keyboard.insertText('셋');
  assert.equal(await p.evaluate('calls.length'),1);
  for(const word of ['새 하위 하나','새 하위 둘','셋']) assert.match(await p.evaluate('JSON.stringify(records)'),new RegExp(word));
  await p.evaluate('release()');
  await p.waitForFunction('calls.length===2');
  assert.deepEqual(await p.evaluate('calls.map(v=>[v.title,v.priority])'),[['새 하위 하나','high'],['새 하위 둘','low']]);
  await p.evaluate('release()');
  await p.waitForFunction('saved.length===2');
  assert.equal(await p.inputValue(title),'셋');
  assert.doesNotMatch(await p.evaluate('JSON.stringify(records)'),/하위/);
});
scenario('failure during composition pauses later entries and retry never merges or duplicates titles',async p=>{
  await p.focus(title);
  await enter(p,'첫째');
  await enter(p,'둘째');
  await p.dispatchEvent(title,'compositionstart');
  await p.keyboard.insertText('다음');
  await p.evaluate('reject()');
  assert.equal(await p.inputValue(title),'다음');
  await p.dispatchEvent(title,'compositionend');
  await p.waitForFunction('document.querySelector("[data-inline-message]").textContent.includes("파일 잠김")');
  assert.match(await p.inputValue(title),/첫째.*다음/);
  assert.equal(await p.evaluate('calls.length'),1);
  await p.keyboard.press('Enter');
  await p.evaluate('release()');
  await p.waitForFunction('calls.length===3');
  await p.evaluate('release()');
  await p.waitForFunction('saved.length===2');
  assert.deepEqual(await p.evaluate('calls.map(v=>v.title)'),['첫째','첫째','둘째']);
  assert.equal(await p.inputValue(title),'다음');
});
scenario('closing a row while saving retains only unsaved entries for the next mount',async p=>{
  await p.focus(title);
  await enter(p,'저장');
  await enter(p,'대기');
  await p.keyboard.insertText('작성');
  await p.evaluate('controller.abort();release()');
  await p.evaluate('mount()');
  await p.focus(title);
  assert.match(await p.inputValue(title),/대기.*작성/);
  assert.doesNotMatch(await p.inputValue(title),/저장/);
});
scenario('a changed field survives completion and can save against the new base',async p=>{
  await p.click('[data-inline-field=assignee]');
  await enter(p,'가');
  await p.waitForFunction('calls.length===1');
  await p.keyboard.insertText('나');
  await p.evaluate('release()');
  const field='[data-inline-editor] input';
  assert.equal(await p.locator(field).count(),1);
  assert.equal(await p.inputValue(field),'가나');
  await p.keyboard.press('Enter');
  await p.waitForFunction('calls.length===2');
  await p.evaluate('release()');
  assert.equal(await p.evaluate('issue.assignee'),'가나');
});

const filters = async (p:Page) => p.evaluate(`
  controller.abort();
  crypto.randomUUID ??= ()=>'12345678-1234-4123-8123-123456789abc';
  root.innerHTML='';
  controller=new AbortController();
  data.commit=async(_,writes)=>{calls.push(writes[0].text);await wait()};
  const results=document.createElement('div');
  root.after(results);
  api.mountFilters(root,ctx,{initial:{where:null,order:[]},results,rows:()=>[],apply(){}},controller.signal);
  void 0;
`);
scenario('filter name remains editable during save and a second save renames the same filter',async p=>{
  await filters(p);
  await p.click('[data-if=new]');
  await enter(p,'이름');
  await p.waitForFunction('calls.length===1');
  await p.keyboard.insertText('수정');
  await p.evaluate('release()');
  assert.equal(await p.inputValue('dialog input'),'이름수정');
  await p.keyboard.press('Enter');
  await p.waitForFunction('calls.length===2');
  await p.evaluate('release()');
  assert.deepEqual(await p.evaluate('JSON.parse(calls[1]).filters.map(f=>f.name)'),['이름수정']);
});
scenario('today quick add accepts the next title during a failed journal flush',async p=>{
  await p.evaluate(`
    controller.abort();controller=new AbortController();
    root.innerHTML='<button data-a="scope"><span></span></button><div class="today-scroll" data-tasks></div>';
    data.issues.clear(); ctx.selection={};
    api.mountTodayTasks(root,ctx,controller.signal,wait,e=>notices.push(e.message));void 0;
  `);
  await p.focus('#qa');
  await enter(p,'하나');
  await p.keyboard.insertText('둘');
  assert.equal(await p.inputValue('#qa'),'둘');
  await p.evaluate('reject()');
  assert.match(await p.inputValue('#qa'),/하나.*둘/);
});
scenario('picker keeps a new search typed while linking',async p=>{
  await p.evaluate(`
    data.notes=new Map([['N-1',{path:'n.md',issue:'',title:'연습'}]]);
    data.recentFiles=()=>[issue];
    ctx.link=wait;
    api.openIssuePicker(ctx,'N-1',root);
  `);
  const search='.mi-issue-picker input';
  await p.fill(search,'원래');
  await p.click('.mi-issue-option:has-text("T-0001"), [data-option]:has-text("T-0001")');
  await p.keyboard.insertText('계속');
  await p.evaluate('release()');
  assert.equal(await p.inputValue(search),'원래계속');
  assert.ok(await p.isVisible(search));
});
scenario('journal and new note keep the native IME buffer until delivery or recovery',async p=>{
  await p.evaluate(`window.app.keymap??={pushScope(){},popScope(){}}`);
  await p.evaluate(`window.deliver=api.journalInput(root,{...ctx,data:{notes:new Map()}},'MI/일지/2026/2026-12-15.md')`);
  const buffer='.mi-first-input';
  await p.dispatchEvent(buffer,'compositionstart');
  await p.keyboard.insertText('한');
  await p.evaluate('void deliver(text=>{calls.push(text);return true})');
  assert.equal(await p.evaluate('calls.length'),0);
  await p.dispatchEvent(buffer,'compositionend');
  // The next syllable may start right after this one, so the text is handed over a moment later.
  await p.waitForFunction('calls.length');
  assert.deepEqual(await p.evaluate('calls'),['한']);
  await p.evaluate('window.first=api.bufferFirstInput(root.querySelector("input"),ctx.notify)');
  await p.keyboard.insertText('복구');
  await p.evaluate('first.failed()');
  assert.equal(await p.inputValue('.mi-first-recovery'),'복구');
});

scenario('detail history stays inside the detail even for a field outside its content host',async p=>{
  await p.evaluate(`
    controller.abort();
    const state=root.parentElement;
    state.classList.add('mi-peek');
    data.subscribe=()=>()=>{}; data.notes=new Map(); data.plans=new Map(); data.journals=new Map();
    ctx.selection={};ctx.levels=()=>[];
    api.renderInspector(root,ctx);
    state.insertAdjacentHTML('beforeend','<input id="detail">');
  `);
  await p.focus('#detail');
  await p.keyboard.insertText('안');
  assert.equal(await p.evaluate(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'z',ctrlKey:true}))`),false);
  assert.equal(await p.inputValue('#detail'),'');
  assert.equal(await p.evaluate('document.activeElement.id'),'detail');
});

const styles=async(p:Page)=>{
  for(const name of ['tokens','views','issue-inline','issues','issue-filters','interaction','calendar-extra','today','ring'])
    await p.addStyleTag({path:'styles/'+name+'.css'});
};
scenario('floating status, date and people controls leave table geometry intact at the right edge',async p=>{
  await styles(p);
  for (const [key,min] of [['status',96],['due',140],['assignee',160]] as const) {
    await p.evaluate(`root.className='mi-issues'; root.innerHTML='<table style="table-layout:fixed;width:100%"><tbody><tr><td>제목</td><td style="width:54px">'+api.editCell(issue,"${key}")+'</td></tr></tbody></table>'`);
    const box=()=>p.locator('td').first().boundingBox();
    const before=await box();
    await p.click('[data-inline-field]');
    const editor=await p.locator('[data-inline-input]').boundingBox();
    assert.deepEqual(await box(),before);
    assert.ok(editor && editor.width>=min && editor.x+editor.width<=p.viewportSize()!.width,JSON.stringify(editor));
    await p.keyboard.press('Escape');
  }
});
scenario('narrow journal keeps a single overdue label and exposes planned date on hover',async p=>{
  await styles(p);
  await p.evaluate(`
    controller.abort();controller=new AbortController();
    root.innerHTML='<button data-a="scope"><span></span></button><div class="today-scroll jr-list" style="width:276px;--jr-u:1px" data-tasks></div>';
    Object.assign(issue,{level:'issue',planned:'2026-12-21',title:'아주 긴 합성 제목을 읽을 수 있어야 합니다'});
    ctx.me='';ctx.selection={};
    api.mountTodayTasks(root,ctx,controller.signal,wait,ctx.notify);void 0;
  `);
  const row=p.locator('.today-task').first();
  assert.match(await row.getAttribute('title')??'',/할 날.*12\/21/);
  assert.equal(await row.locator('.today-when:visible').count(),1);
  const widths = await row.evaluate(el=>[el,...el.children].map(child=>[child.className,child.getBoundingClientRect().width,getComputedStyle(child).minWidth]));
  assert.ok((await row.locator('.today-text').boundingBox())!.width >= .6*(await row.boundingBox())!.width,JSON.stringify(widths));
});
scenario('overdue search cells stand out and completed ones stay neutral',async p=>{
  await styles(p);
  await p.evaluate(`root.className='mi-issues';root.innerHTML=api.editCell({...issue,due:'2000-01-01'},'due')+api.editCell({...issue,due:'2000-01-01',status:'done'},'due')`);
  const colors=await p.locator('[data-inline-field=due]').evaluateAll(cells=>cells.map(cell=>getComputedStyle(cell).color));
  assert.notEqual(colors[0],colors[1]);
});
scenario('task metadata aligns across rows and defaults appear on focus',async p=>{
  await styles(p);
  await p.evaluate(`ctx.selection={};root.id='tl2';root.innerHTML=api.issueRow(ctx,issue)+api.issueRow(ctx,{...issue,assignee:'',due:'',status:'todo'})`);
  for(const field of ['status','assignee','priority','due']){
    const left=await p.locator('[data-inline-field='+field+']').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().left));
    assert.equal(left[0],left[1],field);
  }
  const cell=p.locator('[data-inline-field=priority]').last();
  assert.equal(await cell.evaluate(e=>getComputedStyle(e).opacity),'0');
  await cell.focus();
  assert.equal(await cell.evaluate(e=>getComputedStyle(e).opacity),'1');
});
scenario('status facet follows work order and indicates multiple selection',async p=>{
  await styles(p);
  await filters(p);
  await p.click('[data-filter-facet=status]');
  assert.deepEqual(await p.locator('[data-if-value]').evaluateAll(items=>items.map(i=>(i as HTMLInputElement).value)),['todo','doing','hold','done']);
  assert.notEqual(await p.locator('[data-filter-facet=status]').evaluate(e=>getComputedStyle(e,'::after').content),'none');
});
scenario('invalid advanced dates show a correction and identify stale results',async p=>{
  await filters(p);
  await p.click('[data-if-mode=advanced]');
  await p.fill('textarea','due > 내일');
  await p.click('[data-if=apply]');
  const message=await p.innerText('.mi-filter-message');
  assert.match(message,/내일.*\d{4}-\d\d-\d\d/);
  assert.match(message,/이전 조건의 결과/);
  assert.equal(await p.locator('textarea').evaluate(e=>e.value.slice(e.selectionStart,e.selectionEnd)),'내일');
});

scenario('shared status rings and due labels agree across the list, search and picker',async p=>{
  await styles(p);
  await p.evaluate(`
    ctx.selection={};
    root.innerHTML='<div class="mi-issues">'+api.editCell(issue,'status')+api.editCell({...issue,due:'2027-01-02'},'due',undefined,false,ctx)+'</div>'+
      api.issueRow(ctx,issue)+api.pickerRows([{issue,title:issue.title}],0,'id-',ctx.today,()=>0);
  `);
  assert.equal(await p.locator('.mi-issues .mi-ring[data-status=doing]').count(),1);
  assert.equal(await p.locator('.ir .mi-ring[data-status=doing]').count(),1);
  assert.equal(await p.locator('.mi-issues [data-inline-field=due]').textContent(),'1/2 · D-2');
  assert.match(await p.locator('[data-option]').innerText(),/1일 지남/);
});
scenario('journal task due uses the same relative date as the task list',async p=>{
  await p.evaluate(`
    controller.abort();controller=new AbortController();
    root.innerHTML='<button data-a="scope"><span></span></button><div class="today-scroll jr-list" data-tasks></div>';
    Object.assign(issue,{level:'issue',planned:ctx.today,due:'2027-01-02'});
    ctx.me='';ctx.selection={};
    api.mountTodayTasks(root,ctx,controller.signal,wait,ctx.notify);
    root.insertAdjacentHTML('beforeend',api.issueRow(ctx,issue));
  `);
  assert.equal(await p.innerText('.today-task .today-when'),'납기 '+await p.innerText('.ir .due'));
});

scenario('a failed readback retries verification without making a second issue',async p=>{
  await p.evaluate('window.originalRead=data.read;data.read=async()=>null');
  await p.focus(title);
  await enter(p,'하나');
  await p.evaluate('release()');
  assert.equal(await p.inputValue(title),'하나');
  await p.evaluate('data.read=window.originalRead');
  await p.keyboard.press('Enter');
  assert.equal(await p.evaluate('calls.length'),1);
  assert.equal(await p.evaluate('saved.length'),1);
});
scenario('failed add retries its snapshot without parsing unfinished quick tokens in the suffix',async p=>{
  await p.focus(title);
  await enter(p,'하나');
  await p.keyboard.insertText('다음 ~99/99');
  await p.evaluate('reject()');
  await p.keyboard.press('Enter');
  assert.equal(await p.evaluate('calls.length'),2);
  assert.equal(await p.inputValue(title),'다음 ~99/99');
  await p.evaluate('release()');
});
scenario('a changed field can submit again before its first write returns',async p=>{
  await p.click('[data-inline-field=assignee]');
  await enter(p,'첫');
  await p.waitForFunction('calls.length===1');
  await enter(p,'째');
  await p.evaluate('release()');
  assert.equal(await p.evaluate('calls.length'),2);
  await p.evaluate('release()');
  assert.equal(await p.evaluate('issue.assignee'),'첫째');
});
