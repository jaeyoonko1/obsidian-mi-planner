import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';

test('palette, journal navigation and in-editor find in the same window', async t => {
  const load = createRequire(resolve('package.json'));
  const { chromium } = load('playwright') as typeof import('playwright');
  const { build } = load('esbuild') as typeof import('esbuild');
  const bundle = await build({
    stdin:{contents:`
      export { watchWordCount,renderStatusbar } from './src/views/statusbar';
      export { renderHelp } from './src/ui/shortcutHelp';
      export { routePaletteKey } from './src/editor/keys';
      export { trackTitles } from './src/data/vaultTitles';
      export { renderStructure, structureJumps } from './src/views/structure';
      export { openPalette } from './src/views/palette';
      export { FindController } from './src/editor/findBar';
      export { registerFindEditor } from './src/editor/findDocuments';
      export { bindTopLayerMotion, openWithMotion, closeWithMotion } from './src/ui/motion';
      export { applyMotion } from './src/ui/spring';
    `,resolveDir:process.cwd()},
    bundle:true, platform:'browser', external:['obsidian','node:*','../editor/LineEditor'], globalName:'mi', write:false,
  });
  const browser = await chromium.launch({channel:'msedge'});
  t.after(()=>browser.close());
  const p = await browser.newPage({offline:true,viewport:{width:1440,height:900}});
  p.setDefaultTimeout(10000);
  const errors:string[] = [];
  p.on('pageerror', e=>errors.push(e.message));
  await p.setContent('<body class="theme-light"><div class="mi-root"><main class="view mi-jr" data-view="day" data-ref="day:2026-12-23"><div class="jr-main"><div class="jr-days"><div class="le" contenteditable>합성 기록</div></div></div></main></div></body>');
  for (const path of ['styles/tokens.css','styles/find.css','styles/secondary.css','styles/views.css','src/util/host.css','styles/interaction.css'])
    await p.addStyleTag({path});
  await p.addScriptTag({content:`
    window.require = () => ({
      PluginSettingTab: class {}, setIcon(){}, editorBookmark(){}, createHash:()=>({ update:value=>({digest:()=>value}) }),
      Scope: class { register(){} },
      Modal: class {
        scope = { register(){} };
        containerEl = document.createElement('div');
        constructor() {
          this.containerEl.className = 'modal-container';
          this.containerEl.innerHTML = '<div class="modal"><div class="modal-content"></div></div>';
          this.modalEl = this.containerEl.firstChild;
          this.contentEl = this.modalEl.firstChild;
          this.contentEl.createDiv = ({cls})=>this.contentEl.appendChild(Object.assign(document.createElement('div'),{className:cls}));
        }
        setTitle(){}
        open(){document.body.append(this.containerEl)}
        close(){this.onClose();this.containerEl.remove()}
      }
    });
    ${bundle.outputFiles[0].text}
    const root = document.querySelector('.le'), path = 'MI/일지/2026-12-23.md';
    const data = {issues:new Map(), plans:new Map(), notes:new Map([['N-1',{id:'N-1',title:'합성 노트',path:'MI/노트/합성.md'}]]),
      journals:new Map([['2026-12-23',path]]), recentFiles:()=>[], read:async()=>{window.reads++; return root.textContent}, state:()=>null, subscribe:()=>()=>{}};
    window.reads = 0;
    const ctx = { data, action(name){ if(name==='palette') openSearch(); }, open(kind,date) {
      window.destination = [kind,date];
      window.moving = root.parentElement.animate([{transform:'translateX(20px)'},{transform:'none'}],300);
    }};
    mi.registerFindEditor(data,{root,path,text:()=>root.textContent,bookmark:()=>()=>root.focus(),
      async flush(){return true},async replace(before,after){root.textContent=after},
      reveal(){},range(hit){ const r = new Range(); r.setStart(root.firstChild,hit.start); r.setEnd(root.firstChild,hit.end); return r; }
    },new AbortController().signal);
    new mi.FindController(ctx,()=>true,async()=>{}).install({app:{workspace:{containerEl:document.body,on(){}},
      keymap:{pushScope(){},popScope(){}}},register(){},registerEvent(){}});
    window.openSearch = ()=>mi.openPalette({},ctx,[],'normal');
    window.flashes = [];
    new MutationObserver(records=>{
      for (const record of records) for (const node of record.addedNodes)
        if (node.classList?.contains('mi-flash')) flashes.push([node.textContent,window.moving?.playState]);
    }).observe(document.body,{childList:true});
  `});
  assert.deepEqual(errors,[]);
  await t.test('exact numbers and titles survive pagination and late journal hits', async () => {
    await p.evaluate(`(() => {
      const group = (prefix, count) => new Map(Array.from({length:count},(_,i)=>{
        const id = prefix+'-'+(1000+i);
        const title = i===46 ? '합성 제목' : '1046 합성 제목 포함';
        return [id,{id,title,requester:'',status:'todo',path:'MI/노트/'+id+'.md'}];
      }));
      const local = {...data,issues:group('T',3000),notes:group('N',2000),
        read:async file=>file===path?'합성 제목':''};
      mi.openPalette({}, {...ctx,data:local,today:'2026-12-24'},[],'normal');
    })()`);
    const input = p.locator('.mi-palette input');
    const rows = p.locator('.mi-palette .pi');
    await input.fill('1046');
    const ids = await rows.evaluateAll(nodes=>nodes.slice(0,2).map(n=>n.textContent?.match(/[TN]-\d+/)?.[0]));
    await input.fill('합성 제목');
    await p.locator('.mi-palette [role=status]').waitFor({state:'hidden'});
    const titles = await rows.locator('.tt').allTextContents();
    await input.press('Escape');
    assert.deepEqual(ids,['T-1046','N-1046']);
    assert.deepEqual(titles.slice(0,2).sort(),['T-1046 합성 제목','합성 제목']);
  });
  await t.test('a day query opens the day once, even without a journal', async () => {
    for (const [query,date] of [['어제','2026-12-23'],['2026-12-23','2026-12-23'],['내일','2026-12-25']]) {
      await p.evaluate("mi.openPalette({}, {...ctx,data:{...data,read:async()=>''},today:'2026-12-24'},[],'normal')");
      const input = p.locator('.mi-palette input');
      await input.fill(query);
      const count = await p.locator('.mi-palette .pi .tt').filter({hasText:date}).count();
      await input.press('Enter');
      if (await input.count()) await input.press('Escape');
      assert.equal(count,1);
      assert.deepEqual(await p.evaluate('window.destination'),['day',date]);
    }
  });
  await t.test('issue reveal shortcut leaves Enter, Ctrl+click, notes and commands alone', async () => {
    await p.evaluate(`window.pick = () => {
      const issue = {id:'T-7777',title:'합성',status:'todo',requester:'',path:'MI/이슈/T-7777.md'};
      mi.openPalette({}, {...ctx,data:{...data,read:async path=>path===issue.path?'합성본문표식':'',issues:new Map([[issue.id,issue]])}},
        [{id:'sample',title:'명령시험',glyph:'tree',run:()=>ctx.open('command','sample')}],'normal');
    }`);
    for (const [text,key,kind,id] of [
      ['T-7777','Enter','inspector','T-7777'], ['T-7777','Control+Enter','structure','reveal:T-7777'],
      ['합성본문표식','Enter','note','T-7777'], ['합성본문표식','Control+Enter','structure','reveal:T-7777'],
      ['T-7777','click','inspector','T-7777'], ['N-1','Control+Enter','note','N-1'],
      ['명령시험','Control+Enter','command','sample'],
    ]) {
      await p.evaluate('pick()');
      const input = p.locator('.mi-palette input');
      await input.fill(text);
      const row = p.locator('.mi-palette .pi.on');
      await row.waitFor();
      assert.equal((await row.innerText()).includes('구조에서 보기'),id.endsWith('T-7777'));
      if (key==='click') await row.click({modifiers:['Control']});
      else await input.press(key);
      assert.deepEqual(await p.evaluate('window.destination'),[kind,id]);
    }
  });
  await t.test('Ctrl+Enter advances the guide once after revealing an issue', async()=>{
    await p.evaluate(`(()=>{
      window.guide=[];
      const issue={id:'T-7777',title:'합성',status:'todo',requester:'',path:'MI/이슈/T-7777.md'};
      const app={workspace:{getActiveFile:()=>null,activeLeaf:{view:{getViewType:()=>'mi-structure'}}}};
      mi.openPalette(app,{...ctx,guideStep:step=>guide.push(step),data:{...data,read:async()=>'',issues:new Map([[issue.id,issue]])}},[],'normal');
    })()`);
    const input=p.locator('.mi-palette input');
    await input.fill('T-7777');
    await p.locator('.mi-palette .pi.on').waitFor();
    await input.press('Control+Enter');
    assert.deepEqual(await p.evaluate('[destination,guide]'),[['structure','reveal:T-7777'],[5]]);
  });
  await t.test('structure reveal handles folds, scope, completed rows, groups and virtual scrolling', async () => {
    await p.addStyleTag({content:'.mi-structure .st{height:240px;overflow:auto}.mi-structure .str,.mi-structure .sth{height:26px}.mi-structure .mi-structure-spacer{height:calc(var(--mi-count) * 26px)}.mi-structure{--mi-srh:26px}'});
    await p.evaluate(`window.grid = (view,id='T-4',board='default',count=6) => {
      window.removeGrid?.();
      const pane=document.body.appendChild(document.createElement('div'));
      pane.className='mi-root'; pane.tabIndex=-1;
      const host=pane.appendChild(document.createElement('div'));
      const issues=new Map();
      for(let n=1;n<=count;n++){
        const id='T-'+n;
        issues.set(id,{id,title:id,parent:[2,3,4,6].includes(n)?'T-'+(n-1):'',order:n,
          level:'issue',status:n===4?'done':'todo',priority:'normal',mark:'',step:'',due:'',requester:'',fields:{}});
      }
      window.notices=[]; window.saved=null; window.destination=null;
      const boardData={...data,issues,read:async path=>path.includes('/boards/')?
        JSON.stringify({name:'개인',scope:'personal',issueIds:['T-1'],placements:{}}):null,
        state:(key,d)=>key==='structureBoards'?{lastBoardId:board,byBoard:{[board]:view}}:d,
        remember:async (key,value)=>{if(key==='structureBoards')window.saved=value.byBoard[board]}};
      const context={...ctx,data:boardData,selection:{},today:'2026-12-31',levels:()=>[],
        select(value){this.selection=value},notify:msg=>notices.push(msg)};
      pane.focus();
      const off=mi.renderStructure(host,context,id?'reveal:'+id:'');
      window.jumpTo=key=>mi.structureJumps.get(host)(key);
      window.reopen=()=>grid(saved,'','default',count);
      window.removeGrid=()=>{off();pane.remove()};
    }`);
    const selected = p.locator('.mi-structure .str.sel.cur');
    await p.evaluate("grid({query:'없는 글',folded:{tree:['T-1','T-2','T-3','T-5']}})");
    assert.deepEqual(await p.evaluate('notices'),['T-4을 보여 주려고 검색을 지웠어요.']);
    assert.deepEqual(await p.evaluate('saved.folded.tree'),['T-1','T-2','T-3','T-5']);
    assert.equal(await p.locator('.mi-structure [data-issue=T-6]').count(),0);
    assert.equal(await selected.getAttribute('data-issue'),'T-4');
    assert.ok(await selected.evaluate(row=>row===document.activeElement && row.hasAttribute('data-new-issue')));
    await p.keyboard.press('ArrowDown');
    assert.equal(await selected.getAttribute('data-issue'),'T-5');
    await p.locator('.mi-structure [data-issue=T-5] [data-action=fold]').click();
    assert.equal(await p.locator('.mi-structure [data-issue=T-4]').count(),1);
    await p.evaluate('reopen()');
    assert.equal(await p.locator('.mi-structure [data-issue=T-4]').count(),0);
    assert.equal(await p.locator('.mi-structure [data-issue=T-6]').count(),1);
    await p.evaluate("grid({incomplete:true,focus:'T-5'})");
    assert.equal(await selected.getAttribute('data-issue'),'T-4');
    assert.equal(await p.evaluate('saved.incomplete'),true);
    assert.deepEqual(await p.evaluate('notices'),['T-4을 보여 주려고 하위 이슈 필터와 미완료 필터를 해제했어요.']);
    await p.evaluate('reopen()');
    assert.equal(await p.locator('.mi-structure [data-issue=T-4]').count(),0);
    await p.evaluate("grid({mode:'class',folded:{class:['done','todo']}})");
    assert.equal(await selected.getAttribute('data-issue'),'T-4');
    assert.equal(await p.locator('.mi-structure .str').count(),1);
    assert.deepEqual(await p.evaluate('saved.folded.class'),['done','todo']);
    await p.evaluate("grid({},'T-4','personal')");
    assert.deepEqual(await p.evaluate('destination'),['structure','board:default:T-4']);
    await p.evaluate("grid({mode:'free'},'T-3000','default',3000)");
    assert.equal(await p.evaluate('saved.mode'),'tree');
    assert.equal(await selected.getAttribute('data-issue'),'T-3000');
    assert.ok(await selected.evaluate(row=>row.getBoundingClientRect().bottom<=row.closest('.st')!.getBoundingClientRect().bottom+1));
    assert.ok(await p.locator('.mi-structure .str').count()<40);
    await p.evaluate("jumpTo('T-1')");
    assert.ok(await selected.evaluate(row=>row===document.activeElement && row.getAttribute('data-issue')==='T-1'));
    await p.keyboard.press('F2');
    assert.equal(await p.locator('.mi-structure [data-title-input]:focus').count(),1);
    await p.keyboard.press('Escape');
    await p.evaluate('removeGrid()');
  });
  await t.test('palette accepts MI fields and ignores composition and modal dialogs',async()=>{
    assert.deepEqual(await p.evaluate(() => {
      const field = document.body.appendChild(document.createElement('input'));
      const calls:string[] = [];
      field.onkeydown = event=>{ (window as any).mi.routePaletteKey(event,{action:(a:string)=>calls.push(a)}); };
      const key = (extra:KeyboardEventInit={})=>field.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true,...extra}));
      field.focus();
      key(); key({isComposing:true}); key({keyCode:229});
      const dialog = document.body.appendChild(document.createElement('dialog'));
      dialog.append(field); dialog.showModal(); field.focus(); key();
      dialog.close(); dialog.remove();
      return calls;
    }),['palette']);
  });
  await t.test('the next palette honors motion changes without restarting',async()=>{
    await p.emulateMedia({reducedMotion:'no-preference'});
    for (const enabled of [false,true]) {
      const running = await p.evaluate(`(() => {
        mi.applyMotion(document,${enabled});
        openSearch();
        const panel = document.querySelector('.mi-palette .mi-palette-panel');
        return panel.getAnimations().some(a=>a.playState==='running' && a.effect.getTiming().duration>0);
      })()`);
      assert.equal(running,enabled);
      await p.keyboard.press('Escape');
      await p.locator('.mi-palette-panel').waitFor({state:'detached'});
    }
  });
  await t.test('focus and row identity survive arrows, composition and asynchronous navigation',async()=>{
    await p.evaluate('openSearch()');
    const input = p.locator('.pal input');
    assert.ok(await input.evaluate(el=>document.activeElement===el));
    assert.equal(await input.getAttribute('aria-label'),null);
    assert.equal(await p.getByRole('searchbox',{name:'찾기'}).count(),1);
    assert.equal(await p.evaluate('window.reads'),0);
    await input.fill('합성');
    await p.locator('.pi').nth(1).waitFor();
    await p.evaluate('window.first = document.querySelector(".pi")');
    await input.dispatchEvent('keydown',{key:'ArrowDown',isComposing:true});
    assert.equal(await p.locator('.pi.on').getAttribute('data-result'),'0');
    await input.press('ArrowDown');
    assert.equal(await p.evaluate('window.first === document.querySelector(".pi")'),true);
    assert.deepEqual(await p.locator('.pg').allTextContents(),['노트','기록']);
    await input.press('Enter');
    assert.deepEqual(await p.evaluate('window.destination'),['day','2026-12-23']);
    await p.waitForFunction('moving.playState === \'finished\'');
    await p.locator('.mi-palette-hit').waitFor();
    assert.equal(await p.evaluate('getSelection().toString()'),'합성');
    assert.equal(await p.locator('.mi-palette-hit').count(),1);
    assert.deepEqual(await p.evaluate('flashes'),[]);
  });
  await t.test('palette and selection scale together at desktop and wide widths',async()=>{
    await p.emulateMedia({reducedMotion:'reduce'});
    await p.evaluate('openSearch()');
    await p.locator('.pal input').fill('합성');
    await p.locator('.pi').nth(1).waitFor();
    await p.keyboard.press('ArrowDown');
    for (const [width,height,scale] of [[1366,768,1],[2560,1440,1.25],[3840,2160,1.6]]) {
      await p.setViewportSize({width,height});
      await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      const metrics = await p.evaluate(()=>{
        const box = (selector:string)=>document.querySelector(selector)!.getBoundingClientRect();
        const font = (selector:string)=>parseFloat(getComputedStyle(document.querySelector(selector)!).fontSize);
        return [box('.pal').width,box('.pal').top,box('.pi.on').height,font('.pi.on'),font('.pq input'),box('.hl').top-box('.pi.on').top];
      });
      [640*scale,height*.17,40*scale,14*scale,21*scale,0].forEach((want,i)=>
        assert.ok(Math.abs(metrics[i]-want)<.6,JSON.stringify(metrics)));
    }
    await p.keyboard.press('Escape');
    await p.setViewportSize({width:1440,height:900});
    await p.emulateMedia({reducedMotion:'no-preference'});
  });
  await t.test('compact bar, options, highlights and Escape',async()=>{
    await p.locator('.le').focus();
    await p.keyboard.press('Control+f');
    const bar = p.locator('.mi-find');
    assert.deepEqual(await bar.evaluate(el=>[el.offsetWidth,el.offsetHeight]),[372,48]);
    await bar.locator('input').first().fill('기록');
    await p.waitForFunction("CSS.highlights.get('mi-current')?.size===1");
    assert.equal(await p.evaluate('flashes.at(-1)[0]'),'기록');
    await p.keyboard.press('Enter');
    await bar.locator('[data-find=options]').click();
    assert.ok(await bar.locator('[data-find=global]').isVisible());
    await p.keyboard.press('Control+Space');
    assert.ok(await p.locator('.mi-palette input').evaluate(el=>document.activeElement===el));
    await p.keyboard.press('Control+k');
    assert.ok(await bar.locator('input').first().evaluate(el=>document.activeElement===el));
    await p.keyboard.press('Escape');
    assert.ok(await p.evaluate("document.activeElement.matches('.le') && !CSS.highlights.has('mi-match')"));
    assert.ok(await p.evaluate("getSelection().isCollapsed && getSelection().anchorNode===root.firstChild && getSelection().anchorOffset===3"));
  });
  await t.test('a closing native dialog cannot compete with its replacement',async()=>{
    await p.evaluate(`
      for (let i=0; i<2; i++) {
        const dialog = document.body.appendChild(document.createElement('dialog'));
        dialog.setAttribute('aria-label','합성');
        dialog.innerHTML = '<input type="search">';
        mi.bindTopLayerMotion(dialog);
        dialog.showModal();
        if (i===0) {
          dialog.close();
          if (!dialog.inert || dialog.ariaHidden!=='true') throw Error('Accessible closing dialog');
          dialog.querySelector('input').focus();
          if (dialog.contains(document.activeElement)) throw Error('Closing dialog took focus');
        }
      }
    `);
    const live = p.getByRole('dialog',{name:'합성'});
    assert.equal(await live.count(),1);
    assert.ok(await live.getByRole('searchbox').evaluate(el=>document.activeElement===el));
    await live.evaluate(el=>(el as HTMLDialogElement).close());
  });
  await t.test('interrupted exits do not remove a reopened surface',async()=>{
    assert.deepEqual(await p.evaluate(`(async()=>{
      const el = document.body.appendChild(document.createElement('div'));
      mi.openWithMotion(el); mi.closeWithMotion(el);
      if (!el.inert || el.getAttribute('aria-hidden') !== 'true') throw Error('Accessible closing surface');
      mi.openWithMotion(el);
      if (el.hasAttribute('aria-hidden')) throw Error('Reopened surface is hidden');
      await Promise.allSettled(el.getAnimations().map(a=>a.finished));
      await new Promise(requestAnimationFrame);
      return [el.isConnected,el.inert,document.querySelectorAll('.mi-ghost').length];
    })()`),[true,false,0]);
  });
  await t.test('replace reports the next location and completed all, even when no matches remain',async()=>{
    await p.locator('.le').fill('합성 합성 합성');
    await p.keyboard.press('Control+f');
    const bar = p.locator('.mi-find');
    await bar.locator('input').first().fill('합성');
    if (!await bar.locator('[data-find=all]').isVisible()) await bar.locator('[data-find=options]').click();
    await bar.locator('input').last().fill('변경');
    await bar.locator('[data-find=one]').click();
    await bar.locator('.find-status').filter({hasText:/1곳을 바꿨어요.*2곳 남음.*다음/}).waitFor();
    await bar.locator('[data-find=all]').click();
    await bar.locator('.find-status').filter({hasText:'2곳을 바꿨어요.'}).waitFor();
    assert.equal(await p.locator('.le').innerText(),'변경 변경 변경');
    await p.keyboard.press('Escape');
  });
  await t.test('31 both finder surfaces use 92 percent opacity in either theme',async()=>{
    for (const theme of ['theme-light','theme-dark']) {
      const alphas = await p.evaluate(theme=>{
        document.body.className=theme;
        return ['mi-find','mi-palette-panel'].map(cls=>{
          const probe=document.body.appendChild(document.createElement('div'));
          probe.className='mi-root '+cls;
          const color=getComputedStyle(probe).backgroundColor;
          probe.remove();
          return Number(color.match(/[ /,]+([.\d]+)\)$/)?.[1]);
        });
      },theme);
      await p.evaluate(()=>document.body.className='theme-light');
      assert.deepEqual(alphas,[.92,.92]);
    }
  });
  await t.test('31 command labels omit MI while the prefixed query still works',async()=>{
    await p.evaluate(`mi.openPalette({},ctx,[{id:'help',title:'단축키 도움말',glyph:'help',run(){}}],'normal')`);
    const panel=p.locator('.mi-palette-panel').last();
    await panel.locator('input').first().fill('MI: 단축키');
    const title=await panel.locator('.pi .tt').first().textContent();
    await p.keyboard.press('Escape');
    assert.equal(title,'단축키 도움말');
  });
  await t.test('status tracks the selected day, edits and new notes without counting buttons',async()=>{
    await p.evaluate(`
      window.pane = document.body.appendChild(document.createElement('section'));
      window.statusHost = document.body.appendChild(document.createElement('div'));
      statusHost.className = 'mi-root mi-status';
      window.watch = mi.watchWordCount(statusHost);
      pane.innerHTML = '<div class="mi-jr"><div class="jr-sheet"><div class="jr-day"><div class="jr-editor"><div class="le"><span class="le-t">이전</span></div></div></div><div class="jr-day selected"><div class="jr-editor"><div class="le"><button>무시</button><span class="le-t">합성 기록</span></div></div></div></div></div>';
      mi.renderStatusbar(statusHost,ctx,'normal','저장 안 됨');
      watch.update(pane);
    `);
    const words = p.locator('.mi-status [data-words]');
    assert.match(await words.innerText(),/^2개 단어/);
    const color = await p.locator('.mi-status .dot').evaluate(el=>getComputedStyle(el).backgroundColor);
    await p.evaluate(`mi.renderStatusbar(statusHost,ctx,'normal','저장됨'); watch.update(pane);
      pane.innerHTML = '<div class="mi-note"><div data-editor-host><div class="le"><div class="le-t" contenteditable><br></div></div></div></div>'`);
    assert.notEqual(await p.locator('.mi-status .dot').evaluate(el=>getComputedStyle(el).backgroundColor),color);
    await p.locator('.mi-note .le-t').fill('첫 노트 편집');
    await p.waitForFunction("document.querySelector('[data-words]').textContent.startsWith('3개 단어')");
    await p.evaluate('watch.update(); watch.dispose(); pane.remove(); statusHost.remove()');
  });
  await t.test('help finds a single contextual chord and the animation setting',async()=>{
    await p.evaluate(`
      HTMLElement.prototype.createEl = function(tag,props={}) {
        const el = this.appendChild(document.createElement(tag));
        for(const [name,value] of Object.entries(props.attr || {})) el.setAttribute(name,value);
        if(props.text) el.textContent = props.text;
        return el;
      };
      const help = document.body.appendChild(document.createElement('aside'));
      mi.renderHelp(help);
    `);
    const field = p.locator('aside input');
    for (const [q,label] of [['Ctrl+Shift+.','밀도 바꾸기'],['애니메이션','설정'],['ctrl+k','링크 삽입']]) {
      await field.fill(q);
      const rows = p.locator('aside li:visible');
      const labels = await rows.allInnerTexts();
      assert.equal(labels.filter(text=>text.includes(label)).length,1);
      if (q==='ctrl+k') assert.ok(labels.some(text=>text.includes('찾기 팔레트')));
    }
  });
  await t.test('Ctrl+K · 5000 outside titles, first paint and key medians, source by full path',async t=>{
    const result=await p.evaluate(async()=>{
      const w=window as any;
      const notes=new Map();
      const index=w.mi.trackTitles(notes,(path:string)=>path.startsWith('제외/'));
      index.indexTitle('제외/기록4999.md');
      for(let i=0;i<5000;i++) index.indexTitle('폴더/기록'+i+'.md');
      let opened='';
      const data={notes,plans:new Map(),issues:new Map(),journals:new Map(),read:async()=>null,
        recentFiles:()=>[],state:(_:string,v:unknown)=>v,subscribe:()=>()=>{}};
      const ctx={data,source:(path:string)=>{opened=path}};
      const samples:Record<string,number[]>={};
      for (let i=0;i<15;i++) {
        const time=performance.now();
        w.mi.openPalette({},ctx,[],'normal');
        const panel=document.querySelector<HTMLElement>('.mi-palette-panel:not(.mi-ghost)')!;
        const input=panel.querySelector('input')!;
        void panel.offsetHeight;
        (samples.open??=[]).push(performance.now()-time);
        for (const query of ['기','기록','기록4','기록49','기록499','기록4999']) {
          const start=performance.now();
          input.value=query;
          input.dispatchEvent(new Event('input',{bubbles:true}));
          await Promise.resolve();
          void panel.offsetHeight;
          (samples[query]??=[]).push(performance.now()-start);
        }
        const result=panel.querySelectorAll<HTMLButtonElement>('[data-result]');
        if(result.length!==1) throw Error('Unexpected results: '+panel.innerText);
        result[0].click();
      }
      return {opened,ms:Object.fromEntries(Object.entries(samples).map(([name,values])=>[name,values.sort((a,b)=>a-b)[7]]))};
    });
    t.diagnostic('median ms '+JSON.stringify(result.ms));
    assert.equal(result.opened,'폴더/기록4999.md');
    for (const [key,ms] of Object.entries(result.ms)) assert.ok(ms<10,key+' '+ms+' ms');
  });
  assert.deepEqual(errors,[]);
});
