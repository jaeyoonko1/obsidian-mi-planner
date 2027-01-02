import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';

test('issue screens with synthetic rows', { timeout: 60000 }, async t => {
  const load = createRequire(resolve('package.json'));
  const { chromium } = load('playwright') as typeof import('playwright');
  const { build } = load('esbuild') as typeof import('esbuild');
  const bundle = await build({
    stdin: { contents: `
      export { renderKanban } from './src/views/kanban';
      export { renderIssues } from './src/views/issues';
      export { renderInspector } from './src/views/inspector';
      export { renderStructure } from './src/views/structure';
      export { renderTasks } from './src/views/tasks';
      export { renderEvaluation } from './src/views/evaluation';
      export { previewLink } from './src/editor/links';
      export { mountTodayTasks } from './src/views/todayTasks';
      export { DEFAULT_LEVELS } from './src/core/structure/definitions';
      export { renderPlan } from './src/views/plan';
    `, resolveDir: process.cwd() },
    bundle: true, platform: 'browser', external: ['obsidian','node:*','electron','@codemirror/view','mi:sample'],
    globalName: 'mi', write: false,
  });
  const browser = await chromium.launch({ channel: 'msedge' });
  t.after(() => browser.close());
  const p = await browser.newPage({ offline: true, viewport: { width: 1440, height: 900 } });
  p.setDefaultTimeout(2500);
  const errors: string[] = [];
  p.on('pageerror', error => errors.push(error.stack ?? error.message));
  await p.setContent('<body class="theme-light"><div class="mi-root" style="height:860px"><div id="host"></div></div></body>');
  const styles = (await readdir('styles')).filter(f => f.endsWith('.css') && !['tokens.css','interaction.css'].includes(f)).sort();
  const sources = await Promise.all(['tokens.css', ...styles, '../src/util/host.css', 'interaction.css'].map(f => readFile('styles/' + f, 'utf8')));
  await p.addStyleTag({ content: sources.join('\n') });
  await p.addScriptTag({ content: `
    let sequence=0;
    crypto.randomUUID ??= ()=>String(++sequence);
    window.require = () => ({
      realpath:{native(){}}, promisify:fn=>fn,
      PluginSettingTab: class {}, Modal: class {}, Notice: class {}, setIcon() {}, getIconIds:()=>[],
      Menu: class {
        items = [];
        addItem(build) {
          const item = {setIcon(){return this}, setTitle(name){this.name=name;return this}, setDisabled(){return this},
            setChecked(value){this.checked=value;return this}, onClick(run){this.run=run;return this}};
          build(item); this.items.push(item);
        }
        onHide(callback){ this.hidden=callback }
        hide(){ this.hidden?.() }
        addSeparator() {}
        showAtMouseEvent(){ window.items=this.items }
        showAtPosition(){ window.items=this.items }
      }
    });
    ${bundle.outputFiles[0].text}
    const state = {issueColumns:['created']};
    const today = '2026-12-31';
    const data = {issues:new Map(), plans:new Map(), notes:new Map(), journals:new Map(), steps:async()=>[],
      read:async()=>null, subscribe:()=>()=>{}, state:(key,fallback)=>state[key]??fallback,
      remember:async(key,value)=>{state[key]=value}};
    const ctx = {data, today, me:'', selection:{}, levels:()=>mi.DEFAULT_LEVELS,
      select(){}, refresh(){}, notify(message){throw Error(message)}};
    window.linkPreview = id => mi.previewLink(ctx,id).detail;
    window.renameFirst = title => { data.issues.get('T-0001').title = title; };
    let dispose;
    window.show = async (name, count=6) => {
      dispose?.();
      document.querySelector('#host').style.maxWidth='';
      const host = document.createElement('div');
      host.className='view';
      document.querySelector('#host').replaceChildren(host);
      data.issues.clear();
      for(let i=0;i<count;i++){
        const id='T-'+String(i+1).padStart(4,'0');
        data.issues.set(id,{id, title:'합성 '+id, level:mi.DEFAULT_LEVELS[Math.min(i,3)].key,
          parent:i===1?'T-0001':'',status:i===5?'done':'todo',path:id+'.md',priority:'normal',
          planned:today,due:i===3?'2028-01-03':i%2?'2027-01-03':'',assignee:'',requester:'',mark:'',step:'',labels:[],order:i});
      }
      data.plans.clear();
      if(name==='Inspector'){
        host.id='insp';
        ctx.selection={issue:'T-0004'};
        data.listBoardIds=async()=>['sample'];
        const board={name:'합성',scope:'personal',issueIds:['T-0001','T-0002','T-0004'],placements:{}};
        window.boardParent=parent=>{
          state.structureBoards={lastBoardId:'sample'};
          board.placements['T-0004']={parent,order:0};
          document.dispatchEvent(new CustomEvent('mi-boards-changed',{detail:{id:'sample'}}));
        };
        const fields=[{key:'f_old',name:'에픽',type:'text'},{key:'f_other',name:'에픽',type:'text'},{key:'f_kind',name:'유형',type:'text'}];
        data.read=async path=>path.endsWith('structure.json')?JSON.stringify({fields}):
          path.endsWith('sample.json')?JSON.stringify(board):'';
        const listeners=new Set();
        data.subscribe=fn=>{listeners.add(fn);return ()=>listeners.delete(fn)};
        for(const row of data.issues.values()){
          row.fields={};
          row.path='MI/이슈/'+row.id+'.md';
        }
        Object.assign(data.issues.get('T-0004'),{parent:'T-0002',fields:{f_old:'직접 입력'}});
        window.update=(id,patch)=>{
          const next={...data.issues.get(id),...patch};
          data.issues.set(id,next);
          for(const fn of listeners)fn(next.path);
        };
      }
      if(name==='Evaluation') data.plans.set('P',{id:'P',productName:'합성',productId:'A',plan:'계획'});
      if(name==='Plan'){
        data.plans.set('PL-000001',{id:'PL-000001',path:'MI/제품/합성/계획.md',productName:'합성',productId:'P-000001',plan:'계획'});
        data.read=async path=>path.endsWith('계획.md')?'합성 계획':null;
        data.steps=async()=>[{id:'S-1',code:'1',name:'합성 검사',kind:'mi',owner:'',stage:'2',next_lot:'2026-12-28',tool_group:'',tool:'',method:'',ppid:'',note:''}];
        dispose=mi.renderPlan(host,ctx,'PL-000001');
      } else if(name==='Today'){
        data.issues.get('T-0004').title = '긴 합성 제목 '.repeat(10);
        host.style.width = '310px';
        host.innerHTML='<button data-a="scope"><span></span></button><div class="jr-list today-scroll" data-tasks></div>';
        const controller=new AbortController();
        mi.mountTodayTasks(host,ctx,controller.signal,async()=>{},e=>{throw e});
        dispose=()=>controller.abort();
      } else dispose=await mi['render'+name](host,ctx,'');
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    };
  ` });
  assert.deepEqual(errors,[]);
  const show = (name: string, n = 6) => p.evaluate(([name,n]) => (window as any).show(name,n), [name,n]);
  const el = (selector: string) => p.locator(selector).first();
  const size = (selector: string) => el(selector).evaluate(e => ({ w:e.getBoundingClientRect().width, h:e.getBoundingClientRect().height }));
  await t.test('index refresh keeps a focused issue button until rendered data changes', async () => {
    await show('Issues');
    const button = el('[data-issue-detail="T-0001"]');
    await button.focus();
    const refresh = (title?:string) => button.evaluate(async (node,title) => {
      if (title) (window as any).renameFirst(title);
      window.dispatchEvent(new Event('focus'));
      for (let i=0;i<4;i++) await new Promise(requestAnimationFrame);
      return node.isConnected && node === document.activeElement;
    },title);
    assert.equal(await refresh(),true);
    await refresh('Changed title');
    assert.match(await el('tr[data-issue="T-0001"]').innerText(),/Changed title/);
  });
  await t.test('17 cards omit a missing metadata row and mark higher levels', async () => {
    await show('Kanban', 230);
    const cards = p.locator('[data-kb-column=todo] .kb-card');
    await cards.first().waitFor();
    const full = (await size('.kb-card:has(.kb-meta)')).h;
    const compact = (await size('.kb-card:not(:has(.kb-meta))')).h;
    assert.ok(full > compact);
    const total = await el('[data-kb-column=todo] .kb-list').evaluate(e=>e.scrollHeight);
    assert.ok(Math.abs(total - 115 * compact - 114 * full) <= 1);
    assert.deepEqual(await cards.locator('[data-mi-level-icon]').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('data-mi-level-icon'))), ['layers','flag','user']);
    assert.equal(await el('.kb-filters + .tb').evaluate(e=>getComputedStyle(e).paddingTop), '8px');
    assert.equal(await el('[data-kb-lane]').evaluate(e=>getComputedStyle(e).cursor), 'pointer');
    await el('[data-kb-column=todo] .kb-list').evaluate(e=>{e.scrollTop=e.scrollHeight});
    await el('[data-kb-card=T-0230]').waitFor();
    assert.ok(await cards.count()<40);
    await el('[data-kb-card=T-0230] [data-kb-grip]').press('Home');
    assert.equal(await p.evaluate(()=>document.activeElement?.closest('[data-kb-card]')?.getAttribute('data-kb-card')),'T-0001');
    await el('[data-kb-card=T-0001] [data-kb-grip]').press('End');
    assert.equal(await p.evaluate(()=>document.activeElement?.closest('[data-kb-card]')?.getAttribute('data-kb-card')),'T-0230');
  });
  await t.test('18 legacy dates, every column, restored choices and 120px fields', async () => {
    await show('Issues');
    const open = () => el('[data-issues=columns]').click();
    await open();
    const names = await p.evaluate(()=>(window as any).items.map((i:any)=>i.name));
    assert.deepEqual(names,['번호','제목','상태','납기','담당자','요청자','우선순위','표시','라벨','프로젝트','제품','생성','수정']);
    assert.equal(await el('th[data-issue-head=created]').isVisible(),true);
    assert.equal(await el('th[data-issue-head=updated]').isVisible(),false);
    for(const field of ['project','product']) assert.ok((await size('th[data-issue-head='+field+']')).w>=120);
    await el('#host').evaluate(e=>{e.style.maxWidth='900px'});
    assert.ok((await size('th[data-issue-head=title]')).w>=320);
    await p.evaluate(()=>(window as any).items.find((item:any)=>item.name==='담당자').run());
    await show('Issues',230);
    assert.equal(await el('th[data-issue-head=assignee]').isVisible(),false);
    assert.equal(await el('tbody [data-inline-field=assignee]').isVisible(),false);
    assert.equal(await el('.mi-issues-spacer td').getAttribute('colspan'),'12');
    assert.ok(await el('th[data-issue-head=created]').isVisible());
    await open();
    await p.evaluate(()=>(window as any).items.find((item:any)=>item.name==='담당자').run());
    assert.ok(await el('tbody [data-inline-field=assignee]').isVisible());
    assert.equal(await el('.mi-issues-spacer td').getAttribute('colspan'),'13');
  });
  await t.test('20 status labels have 6px inside and 16px between them', async () => {
    await show('Kanban');
    await el('[data-kb=settings]').click();
    assert.deepEqual(await el('[data-kb-config] input[type=checkbox]').evaluate(e=>{
      const label=e.parentElement!;
      return [getComputedStyle(label).gap,getComputedStyle(label.parentElement!).columnGap];
    }),['6px','16px']);
  });
  await t.test('21 width heading and first input share the other input positions', async () => {
    await show('Structure');
    await el('[data-action=columns]').click();
    const left = await p.locator('[data-column] input[type=number]').evaluateAll(nodes=>nodes.map(e=>e.getBoundingClientRect().left));
    assert.ok(left.length>2);
    assert.equal(new Set(left).size,1);
    assert.ok(await p.getByText('너비(px)',{exact:true}).isVisible());
    assert.equal(await el('[name=descending]').evaluate(e=>getComputedStyle(e.parentElement!).alignItems),'center');
    await el('[data-column="1"] [data-up]').click();
    assert.equal(await el('[data-column]').getAttribute('data-column'),'0');
    await el('[data-column="2"] [data-up]').click();
    assert.deepEqual(await p.locator('[data-column]').evaluateAll(ns=>ns.slice(0,3).map(e=>e.getAttribute('data-column'))),['0','2','1']);
  });
  await t.test('13 issue actions and filter title', async () => {
    await show('Issues');
    assert.equal(await el('[data-inline-open]').textContent(),'+ 이슈 추가');
    assert.equal(await el('[data-issue-sort=key]').textContent(),'번호');
    await el('[data-if=new]').click();
    assert.equal(await el('dialog[open] h2').textContent(),'필터 저장');
  });
  await t.test('29 empty evaluation can start the same wizard', async () => {
    await show('Evaluation');
    assert.equal(await p.getByRole('button',{name:'평가 만들기',exact:true}).count(),2);
    await el('.estate button').click();
    await el('.sheet').waitFor();
  });
  await t.test('32 open count and individual completion names', async () => {
    await show('Tasks');
    assert.match(await el('.vh .sub').innerText(),/열림 2개 · 전체 3개/);
    assert.equal(await el('[data-iss=T-0004] [data-a=toggle]').getAttribute('aria-label'),'T-0004 완료');
    await el('[data-f=done]').click();
    assert.equal(await el('[data-iss=T-0006] [data-a=toggle]').getAttribute('aria-label'),'T-0006 완료 해제');
    await el('[data-f=open]').click();
  });
  await t.test('32 journal controls identify their issue',async()=>{
    await show('Today');
    assert.equal(await el('[data-iss=T-0004] [data-a=toggle]').getAttribute('aria-label'),'T-0004 완료');
  });
  await t.test('Narrow journal retains the title and the same countdown as link previews',async()=>{
    await show('Today');
    await p.mouse.move(1200,850);
    const row = el('[data-iss=T-0004]');
    const title = row.locator('.today-title');
    assert.equal(await title.getAttribute('title'),'긴 합성 제목 '.repeat(10));
    assert.equal(await title.evaluate(e=>getComputedStyle(e).webkitLineClamp),'2');
    assert.equal(await row.locator('.due').textContent(),'2028/1/3 · D-368');
    assert.ok(await row.locator('.today-left').isVisible());
    assert.equal(await p.evaluate(()=> (window as any).linkPreview('T-0004')),
      'T-0004 · 납기 2028/1/3 · D-368');
  });
  await t.test('32 fold target includes the 24px square',async()=>{
    await show('Structure');
    assert.ok(await el('button.tw').evaluate(e=>{
      const r=e.getBoundingClientRect();
      return [-11,11].every(dx=>[-11,11].every(dy=>document.elementFromPoint(r.x+r.width/2+dx,r.y+r.height/2+dy)?.closest('button')===e));
    }));
  });
  await t.test('Structure queues redo while the previous undo is still settling',async()=>{
    await show('Structure');
    await p.evaluate(`{
      window.historyCalls=[];
      data.undo=scope=>new Promise(resolve=>{
        historyCalls.push(['undo',scope]);
        window.finishUndo=resolve;
      });
      data.redo=async scope=>historyCalls.push(['redo',scope]);
    }`);
    await el('.st').focus();
    await p.keyboard.press('Control+z');
    await p.waitForFunction('window.finishUndo !== undefined');
    await p.keyboard.press('Control+Shift+z');
    assert.deepEqual(await p.evaluate('historyCalls'),[['undo',{list:true}]]);
    await p.evaluate('finishUndo()');
    await p.waitForFunction('!document.querySelector(".st[aria-busy]")');
    assert.deepEqual(await p.evaluate('historyCalls'),[['undo',{list:true}],['redo',{list:true}]]);
    await p.evaluate('delete data.undo; delete data.redo');
  });
  await t.test('32 status controls have separate 24px targets',async()=>{
    await show('Structure');
    for(const selector of ['.stc','.mi-structure-status [data-inline-field=status]']){
      const hit = await el(selector).evaluate(e=>{
        const r=e.getBoundingClientRect();
        const cx=r.x+r.width/2, cy=r.y+r.height/2;
        return [-11,11].every(dx=>[-11,11].every(dy=>document.elementFromPoint(cx+dx,cy+dy)?.closest('button')===e));
      });
      assert.ok(hit,selector);
    }
  });
  await t.test('14 evaluation title uses the list title size',async()=>{
    await show('Tasks');
    const title = await el('.vh h1').evaluate(e=>getComputedStyle(e).fontSize);
    await show('Evaluation');
    assert.equal(await el('.eval-hero h1').evaluate(e=>getComputedStyle(e).fontSize),title);
  });
  await t.test('22 narrow pane retains shortcut disclosure and controls',async()=>{
    await show('Structure');
    await el('#host').evaluate(e=>{e.style.maxWidth='650px'});
    assert.ok(await el('.mi-structure > .hint').isHidden());
    await el('[data-structure-help]').click();
    assert.ok(await el('.mi-structure > .hint').isVisible());
    assert.ok(await el('[data-action=delete]').isVisible());
  });
  await t.test('Task due dates retain the year when far away',async()=>{
    await show('Tasks');
    assert.equal(await el('[data-iss=T-0004] .due').textContent(),'2028/1/3 · D-368');
  });
  await t.test('Tasks use the shared completion ring', async()=>{
    await show('Tasks');
    assert.ok(await el('.ck .mi-ring[data-status=todo]').isVisible());
    assert.equal(await p.locator('[data-iss=T-0004] .mi-ring').count(),1);
  });
  await t.test('Structure offers branch focus and move by menu with a visible filter exit', async()=>{
    await show('Structure');
    assert.equal(await p.locator('.tb [data-action=focus],.tb [data-action=move]').count(),0);
    await el('.str[data-issue=T-0001]').click({button:'right'});
    const names = await p.evaluate(()=>(window as any).items.map((i:any)=>i.name));
    assert.ok(names.includes('하위 이슈만 보기'));
    assert.ok(names.some((name:string)=>name.startsWith('이동')));
    await p.evaluate(()=>(window as any).items.find((i:any)=>i.name==='하위 이슈만 보기').run());
    assert.equal(await p.locator('.str[data-issue]').count(),1);
    await el('.tb [data-action=focus]').click();
    assert.equal(await p.locator('.str[data-issue]').count(),6);
  });
  await t.test('Structure, search and cards keep the same dates and countdown',async()=>{
    await show('Structure');
    assert.equal(await el('[data-issue=T-0002] .due').textContent(),'1/3 · D-3');
    await show('Issues');
    assert.equal(await el('[data-issue=T-0002] .due').textContent(),'1/3 · D-3');
    await show('Kanban');
    assert.equal(await el('[data-kb-card=T-0002] .due').textContent(),'1/3 · D-3');
  });
  await t.test('Structure uses the shared ring', async()=>{
    await show('Structure');
    assert.ok(await el('.stc .mi-ring[data-status=todo]').isVisible());
    assert.ok(await el('.stc .mi-ring[data-status=done]').isVisible());
  });
  await t.test('Kanban uses the shared ring', async()=>{
    await show('Kanban');
    assert.equal(await p.locator('[data-kb-head] .mi-ring').count(),4);
  });
  await t.test('Plan uses the same overdue label as the inspector',async()=>{
    await show('Plan');
    assert.equal(await el('[data-step=S-1] .due').textContent(),'3일 지남');
  });
  await t.test('unclassified is folded above ten, searchable, and can be expanded',async()=>{
    await show('Structure',14);
    const group = el('[data-group=":unclassified"] button');
    assert.equal(await group.getAttribute('aria-expanded'),'false');
    assert.match(await group.textContent() ?? '',/미분류11/);
    await el('[data-board-search]').fill('T-0013');
    assert.equal(await el('[data-issue=T-0013]').isVisible(),true);
    await el('[data-board-search]').fill('');
    await group.click();
    assert.equal(await p.locator('.str[data-issue]').count(),14);
  });
  await t.test('resize, fit and restore per table without sorting',async()=>{
    for (const [name,selector] of [['Structure','.sth'],['Issues','thead'],['Plan','.grh']]) {
      await show(name);
      const handle = el(selector+' [data-resize-column="0"]');
      await handle.scrollIntoViewIfNeeded();
      const width = () => handle.evaluate(b=>b.parentElement!.getBoundingClientRect().width);
      const before = await width();
      const box = (await handle.boundingBox())!;
      const x = box.x+box.width/2, y = box.y+box.height/2;
      await p.mouse.move(x,y);
      await p.mouse.down();
      await p.mouse.move(x+50,y,{steps:4});
      await p.mouse.up();
      assert.ok(Math.abs(await width()-before-50)<2,name+' resize');
      await show(name);
      assert.ok(Math.abs(await width()-before-50)<2,name+' restore');
      await handle.dblclick();
      assert.ok(await width()<before+49,name+' fit');
      assert.equal(await p.locator('[aria-sort=ascending], [aria-sort=descending]').count(),0);
    }
  });
  await t.test('selected cards follow the pointer and Escape clears the lift',async()=>{
    await show('Kanban');
    const grip = el('[data-kb-card=T-0001] [data-kb-grip]');
    await grip.click({modifiers:['Control']});
    await el('[data-kb-card=T-0002] [data-kb-grip]').click({modifiers:['Control']});
    const box = (await grip.boundingBox())!;
    await p.mouse.move(box.x+4,box.y+4);
    await p.mouse.down();
    try {
      await p.mouse.move(box.x+60,box.y+50,{steps:4});
      assert.equal(await el('.kb-lift .kb-drag-count').textContent(),'2개');
      const first=(await el('.kb-lift').boundingBox())!;
      await p.mouse.move(box.x+80,box.y+80);
      const last=(await el('.kb-lift').boundingBox())!;
      assert.equal(last.x-first.x,20);
      assert.equal(last.y-first.y,30);
      await p.keyboard.press('Escape');
      assert.equal(await p.locator('.kb-lift,.kb-source,[data-drop]').count(),0);
    } finally { await p.mouse.up(); }
  });
  await t.test('ten thousand rows keep a bounded DOM and reuse width samples on scroll',async()=>{
    await p.evaluate(`window.measureCalls=0;
      const measure=CanvasRenderingContext2D.prototype.measureText;
      CanvasRenderingContext2D.prototype.measureText=function(text){measureCalls++;return measure.call(this,text)}`);
    await show('Structure',10000);
    const group = el('[data-group=":unclassified"] button');
    if (await group.getAttribute('aria-expanded') === 'false') await group.click();
    await el('.mi-structure-spacer').first().waitFor({state:'attached'});
    const table = el('.mi-structure .st');
    const before = await p.evaluate('measureCalls');
    assert.ok(Number(before)>0 && Number(before)<500);
    await table.evaluate(e=>{e.scrollTop=e.scrollHeight});
    await el('[data-issue=T-10000]').waitFor({state:'attached'});
    assert.ok(await p.locator('.str[data-issue]').count()<64);
    assert.equal(await p.evaluate('measureCalls'),before);
  });
  await t.test('open detail follows moves, renames and levels without replacing a field being edited',async()=>{
    await show('Inspector');
    const parent = p.locator('.mi-issue-props [data-action=issue]');
    assert.deepEqual(await parent.allTextContents(),['구조: 합성 T-0001','합성 T-0002']);
    assert.equal(await p.locator('.mi-prop > span[title="에픽"]').count(),1);
    assert.equal(await p.locator('.mi-custom-fields [data-input]').count(),3);
    assert.ok(await el('[data-input=f_kind]').isHidden());
    await el('[data-action=edit-own]').click();
    assert.ok(await el('[data-input=f_kind]').evaluate(input=>document.activeElement===input));
    assert.equal(await el('[data-input=f_old]').inputValue(),'직접 입력');
    await el('[data-input=f_old]').fill('입력 중');
    const update = (id:string,patch:object) => p.evaluate(([id,patch])=>(window as any).update(id,patch),[id,patch]);
    await update('T-0002',{title:'새 이름'});
    assert.equal(await parent.last().textContent(),'새 이름');
    await update('T-0002',{level:'project'});
    assert.equal(await el('[data-input=f_kind]').isVisible(),true);
    assert.deepEqual(await parent.allTextContents(),['구조: 합성 T-0001','새 이름']);
    await update('T-0004',{parent:'T-0001'});
    assert.deepEqual(await parent.allTextContents(),['구조: 합성 T-0001']);
    assert.equal(await el('[data-input=f_old]').inputValue(),'입력 중');
    assert.ok(await el('[data-input=f_old]').evaluate(input=>document.activeElement===input));
    await update('T-0001',{title:'직접 입력'});
    assert.equal(await p.locator('.mi-issue-props').getByText(/^구조:/).count(),0);
    await update('T-0001',{parent:'T-0004'});
    await update('T-0004',{parent:'missing'});
    assert.equal(await parent.count(),0);
    await p.evaluate(()=>(window as any).boardParent('T-0002'));
    await parent.first().waitFor();
    assert.deepEqual(await parent.allTextContents(),['새 이름']);
    await p.evaluate(()=>(window as any).boardParent(''));
    await parent.first().waitFor({state:'detached'});
    assert.equal(await el('[data-input=f_old]').inputValue(),'입력 중');
    // Leaving now saves what was typed (qa/quit-fields.spec.ts). This fixture has no file to save to.
    await el('[data-input=f_old]').press('Escape');
  });
  await t.test('search and kanban independently restore queries, sort and scroll',async()=>{
    await p.evaluate('data.read=async()=>null');
    const search = '.mi-filter-basic input[type=search]';
    await show('Issues',230);
    await el(search).fill('합성');
    await el('[data-issue-sort=title]').click();
    await el('.mi-issues-scroll').evaluate(e=>{e.scrollTop=420});
    await show('Kanban',230);
    await el('[data-quick="1"]').click();
    const list = '[data-kb-column=todo] .kb-list';
    await el(list).evaluate(e=>{e.scrollTop=372});
    await show('Issues',230);
    assert.equal(await el(search).inputValue(),'합성');
    assert.equal(await el('[data-issue-head=title]').getAttribute('aria-sort'),'ascending');
    assert.equal(await el('.mi-issues-scroll').evaluate(e=>e.scrollTop),420);
    await el('[data-if=reset]').click();
    await show('Kanban',230);
    assert.equal(await el('[data-quick="1"]').getAttribute('aria-pressed'),'true');
    assert.equal(await el(list).evaluate(e=>e.scrollTop),372);
    await el('[data-if=reset]').click();
    await show('Issues');
    assert.equal(await el(search).inputValue(),'');
  });
  await t.test('mine includes only my issues on both screens',async()=>{
    await p.evaluate("ctx.me='나';data.read=async()=>null");
    await show('Kanban');
    await p.evaluate("data.issues.get('T-0001').assignee='나';data.issues.get('T-0002').assignee='팀원'");
    await el('[data-quick="0"]').click();
    assert.deepEqual(await p.locator('[data-kb-card]').evaluateAll(cards=>cards.map(c=>c.getAttribute('data-kb-card'))),['T-0001']);
    await el('[data-if=reset]').click();
  });
  await t.test('library names the load dialog',async()=>{
    await el('[data-if=library]').click();
    assert.equal(await el('dialog[open] h2').textContent(),'필터 불러오기');
    await p.keyboard.press('Escape');
  });
  assert.deepEqual(errors,[]);
});
