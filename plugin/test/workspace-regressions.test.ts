import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { keyAction } from '../src/editor/keys';
import { editorKeys, shortcutHelp } from '../src/ui/shortcutHelp';

const load = createRequire(resolve('package.json'));
const { chromium } = load('playwright') as typeof import('playwright');
const { build } = load('esbuild') as typeof import('esbuild');

test('workspace controls and focus', async t => {
  const browser = await chromium.launch({ channel: 'msedge' });
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true, reducedMotion: 'reduce' });
  page.setDefaultTimeout(3000);
  await page.setContent('<body class="theme-light"><main class="mi-root" tabindex="-1"></main></body>');
  const root = page.locator('main');
  for (const name of ['tokens','aurora','editor-extra','journal','column','board-nav','excel'])
    await page.addStyleTag({ path: 'styles/' + name + '.css' });
  await root.evaluate(el => {
    el.innerHTML = '<div id="side"><div class="mi-board-nav-scopes"><button>개인</button></div></div>' +
      '<div class="mi-note"><div class="col-head"><button>열</button></div></div>' +
      '<div class="mi-jr"><div data-layout="week"><div class="jr-day past"><div class="jr-editor mi-editor">' +
      '<div class="le"><div class="le-l"><span class="mi-ring" data-status="done"></span>' +
      '<span class="le-t">합성</span></div></div></div></div></div></div>';
  });
  await t.test('board scope radius and note column controls keep their own sizes', async () => {
    for (const [density, height] of Object.entries({compact:26,normal:28,cozy:30})) {
      const sizes = await root.evaluate((el,density) => {
        el.setAttribute('data-density',density);
        const css = (s: string) => getComputedStyle(el.querySelector(s)!);
        return [css('#side button').borderRadius,css('.col-head button').height];
      },density);
      assert.deepEqual(sizes,['6px',height+'px']);
    }
  });
  for (const theme of ['Aurora','Graphite']) {
    const style = await page.addStyleTag({path:'../theme/MI '+theme+'/theme.css'});
    for (const mode of ['light','dark']) await t.test(theme+' '+mode+' past and selected text contrast', async () => {
      const ratios = await page.evaluate(mode => {
        document.body.className = 'theme-'+mode;
        const day = document.querySelector<HTMLElement>('.jr-day')!;
        const text = day.querySelector('.le-t')!;
        const context = document.createElement('canvas').getContext('2d')!;
        function luminance(...layers:string[]) {
          for (const color of layers) {
            context.fillStyle = color;
            context.fillRect(0,0,1,1);
          }
          const [r,g,b] = Array.from(context.getImageData(0,0,1,1).data,x => x/255)
            .map(x => x <= .04045 ? x/12.92 : ((x+.055)/1.055)**2.4);
          return .2126*r + .7152*g + .0722*b + .05;
        }
        return ['past','past selected','past drop-in'].map(state => {
          day.className = 'jr-day '+state;
          const surface = getComputedStyle(day).getPropertyValue('--mi-bg');
          const bg = luminance(surface,getComputedStyle(day).backgroundColor);
          const fg = luminance(getComputedStyle(text).color);
          return Math.max(bg,fg)/Math.min(bg,fg);
        });
      },mode);
      t.diagnostic(theme+' '+mode+' '+ratios.map(x => x.toFixed(3)).join(', '));
      assert.ok(ratios.every(x => x >= 4.5));
    });
    await style.evaluate(el => el.remove());
  }

  const bundle = await build({
    stdin: { contents: `
      export {excelGridHtml} from './src/editor/excel/excel-render.js';
      export {mountNoteExcel} from './src/editor/excel/note-excel.js';
      export {NativeHost} from './src/host';
      export {bindInline,editCell} from './src/views/issueInline';
    `, resolveDir: process.cwd() },
    external:['obsidian','electron','node:*','mi:sample'], platform:'browser', bundle:true, globalName:'api', write:false,
  });
  const errors: string[] = [];
  page.on('pageerror',error=>errors.push(error.stack ?? error.message));
  await page.addScriptTag({content:`
    window.require = () => new Proxy({parseYaml:JSON.parse, Scope:class {register(){}}},
      {get:(obj,k)=>obj[k] || function(){}});
    `+bundle.outputFiles[0].text+`
    const host = Object.create(api.NativeHost.prototype);
    host.plugin = {app:{metadataCache:{getCache:()=>null},keymap:{pushScope(){},popScope(){}}}};
    host.data = {notes:new Map([['N-0001',{path:'MI/노트/합성.md'}]]),issues:new Map()};
    const root = document.querySelector('main');
  `});
  assert.deepEqual(errors,[]);
  await t.test('missing issue closes the peek once on automatic selection but allows explicit opening', async () => {
    assert.deepEqual(await page.evaluate(async () => {
      const h = Object.create((window as any).api.NativeHost.prototype);
      const leaf = { getRoot: () => document, getViewState: () => ({}), view: { containerEl: document.body } };
      h.plugin = { app: { workspace: { activeLeaf: leaf, rootSplit: document } } };
      h.context = { data: { issues: new Map([['T-0503', {}]]) } };
      h.mounts = new Set();
      h.history = [];
      const events: string[] = [];
      h.refresh = () => events.push(h.selection.issue ?? 'empty');
      h.closePeek = () => events.push('close');
      h.peek = { leaf, current: () => true, panel: document.body, mount: { focus: () => events.push('focus') } };
      h.selection = { issue: 'T-0509' };
      await h.showPeek('T-0503');
      h.selection = { issue: 'T-0509' };
      h.select({ issue: 'T-0503' });
      h.select({});
      return events;
    }), ['T-0503', 'focus', 'close', 'T-0503', 'empty']);
  });
  await t.test('a note can open before native metadata arrives', async () => {
    assert.deepEqual(await page.evaluate(`['합성','기타'].map(name=>host.refForPath('note','MI/노트/'+name+'.md'))`),
      ['N-0001','MI/노트/기타.md']);
  });
  await t.test('MI history uses native back and forward, skipping composition and dialogs', async () => {
    assert.deepEqual(await page.evaluate(() => {
      const w = window as any, seen:string[] = [];
      const h = Object.create(w.api.NativeHost.prototype);
      h.plugin={app:{commands:{executeCommandById:(id:string)=>{seen.push(id);return true;}},keymap:{pushScope(){},popScope(){}}}};
      const pane = document.querySelector<HTMLElement>('main')!;
      const unbind = h.bindKeys(pane,'note');
      pane.focus();
      const press=(key:string,isComposing=false)=>document.activeElement!.dispatchEvent(new KeyboardEvent('keydown',{key,altKey:true,isComposing,bubbles:true,cancelable:true}));
      press('ArrowLeft'); press('ArrowRight'); press('ArrowLeft',true);
      pane.setAttribute('role','dialog'); press('ArrowRight'); pane.removeAttribute('role');
      pane.innerHTML='<div class="col-root"><div class="col-cell" tabindex="0"></div><div class="col-cell"></div></div>';
      const column = pane.querySelector<HTMLElement>('.col-cell')!;
      column.addEventListener('keydown',event=>event.preventDefault());
      column.focus();
      press('ArrowLeft'); press('ArrowRight');
      unbind();
      const release=h.bindKeys(pane,'structure');
      pane.innerHTML='<div class="st" tabindex="0"><div class="cur" data-issue="T-0001"></div></div>';
      const tree = pane.querySelector<HTMLElement>('.st')!;
      tree.addEventListener('keydown',event=>event.preventDefault());
      tree.focus();
      press('ArrowLeft'); press('ArrowRight');
      release();
      pane.replaceChildren();
      return seen;
    }),['app:go-back','app:go-forward']);
  });
  await t.test('a focused tree still owns redo while the deleted leaf is gone',async()=>{
    assert.deepEqual(await page.evaluate(async()=>{
      const h=Object.create((window as any).api.NativeHost.prototype);
      const dock=document.body.appendChild(document.createElement('div'));
      dock.className='mod-left-split';
      dock.innerHTML='<div data-type="mi-nav"><button>오늘</button></div>';
      const calls:unknown[]=[];
      const data={redo:async(scope:unknown)=>calls.push(scope)};
      h.plugin={app:{keymap:{pushScope(){},popScope(){}},
        workspace:{containerEl:document.body,activeLeaf:null,getMostRecentLeaf:()=>null,iterateAllLeaves(){}}}};
      h.data=data;
      h.context={data,selection:{},refresh(){},notify:(text:string)=>calls.push(text)};
      h.options={settings:()=>({})};
      h.activeKind=()=>undefined;
      let done:Promise<void>|undefined;
      h.run=(job:Promise<void>)=>{done=job};
      const release=h.bindKeys(dock,'navigator');
      const button=dock.querySelector('button')!;
      button.focus();
      for (const key of ['y','z']) {
        button.dispatchEvent(new KeyboardEvent('keydown',{key,ctrlKey:true,shiftKey:key==='z',bubbles:true,cancelable:true}));
        await done;
      }
      release();
      dock.remove();
      return calls;
    }),[{open:[],screen:undefined},{open:[],screen:undefined}]);
  });
  await t.test('a note request before startup wins over the saved tab', async () => {
    assert.deepEqual(await page.evaluate(async()=>{
      const h = Object.create((window as any).api.NativeHost.prototype);
      const seen:string[] = [];
      h.plugin={app:{workspace:{containerEl:document.body,getMostRecentLeaf:()=>null,ensureSideLeaf:async()=>{}}}};
      h.options={settings:()=>({})};
      await h.open('note','N-0001');
      h.data={notes:new Map([['N-0001',{}]]),issues:new Map(),state:(_:string,v:unknown)=>v};
      h.context={data:h.data,today:'2026-12-30'}; h.selection={};
      h.open=async (kind:string,ref:string)=>seen.push(kind,ref);
      await h.showStart();
      return seen;
    }),['note','N-0001']);
  });
  await t.test('journal root handles history once even without the native scope', async () => {
    const actions = await page.evaluate(`
      const seen = [];
      host.action = value=>seen.push(value);
      const unbind = host.bindKeys(root,'week');
      root.focus();
      for (const options of [{key:'z'},{key:'y'},{key:'z',isComposing:true},{key:'z',keyCode:229},{key:'z',handled:true}]) {
        const event = new KeyboardEvent('keydown',{ctrlKey:true,bubbles:true,cancelable:true,...options});
        if (options.handled) event.preventDefault();
        root.dispatchEvent(event);
      }
      unbind();
      seen`);
    assert.deepEqual(actions,['undo','redo']);
  });
  await t.test('structure title editor returns keyboard control to the tree', async () => {
    await page.evaluate(`
      const issue = {id:'T-0001',path:'MI/이슈/T-0001.md',title:'합성'};
      const data = {issues:new Map([[issue.id,issue]]), read:async()=>null};
      root.innerHTML = '<div class="st" tabindex="0">'+api.editCell(issue,'title')+'</div>';
      api.bindInline(root,{data},{titleFocus:root.firstChild},new AbortController().signal);
    `);
    for (const key of ['Enter','Escape']) {
      await root.locator('[data-inline-field]').click();
      await root.locator('[data-title-input]').press(key);
      assert.ok(await root.locator('.st').evaluate(el => el === document.activeElement));
    }
  });
  await t.test('large table rows defer layout and remain editable at both ends', async () => {
    await page.evaluate(`
      let table = {version:1,id:'big',columns:Array.from({length:20},(_,x)=>'c'+x),
        rows:Array.from({length:1000},(_,y)=>({id:'r'+y,cells:Array.from({length:20},()=>({displayText:'0'}))}))};
      root.innerHTML = '<div class="mi-editor"><div data-excel-visible data-excel-id="big"></div></div>';
      const block = root.querySelector('[data-excel-id]');
      block.innerHTML = api.excelGridHtml(table);
      block._source = ['\`\`\`mi-excel-table',JSON.stringify(table),'\`\`\`'].join(String.fromCharCode(10));
      api.mountNoteExcel(block,{current:()=>table,update:value=>table=value,registerContext(){},changed(){}});
    `);
    const rows = root.locator('tbody tr');
    assert.equal(await rows.count(),1000);
    assert.equal(await rows.first().evaluate(el=>getComputedStyle(el).contentVisibility),'auto');
    for (const row of [0,999]) {
      const cell = rows.nth(row).locator('td').first();
      await cell.focus();
      await cell.press('F2');
      await cell.locator('textarea').fill('value-'+row);
      await cell.locator('textarea').press('Enter');
      assert.equal(await cell.innerText(),'value-'+row);
    }
    const saved = await page.evaluate(`JSON.parse(root.querySelector('[data-excel-id]')._source.split(String.fromCharCode(10))[1]).rows` +
      '.filter((_,i)=>i===0||i===999).map(row=>row.cells[0].displayText)');
    assert.deepEqual(saved,['value-0','value-999']);
  });
  assert.deepEqual(errors,[]);
});

test('Aurora inspector undo stays centered during entrance and wraps at the panel width', async t => {
  const browser = await chromium.launch({channel:'msedge'});
  t.after(()=>browser.close());
  const page = await browser.newPage({offline:true,viewport:{width:1440,height:900}});
  await page.setContent('<html class="mi-aurora"><body class="theme-dark"><div class="mi-root" data-native-inspector style="width:300px">' +
    '<div class="mi-native-inspector"></div><div class="toast show" popover="manual"><span>이슈를 저장했어요.</span>' +
    '<button>되돌리기</button></div></div></body></html>');
  for (const path of ['../theme/MI Aurora/theme.css','styles/tokens.css','styles/aurora.css','styles/views.css','styles/undo.css'])
    await page.addStyleTag({path});
  const result = await page.locator('.toast').evaluate(el=>{
    el.showPopover();
    const box = el.getBoundingClientRect();
    const short = el.querySelector('span')!.offsetHeight;
    el.querySelector('span')!.textContent='T-0512 할 날 12/14 → 12/17 · 줄도 옮김 · 납기 그대로';
    return {center:Math.round(box.left+box.width/2),width:el.offsetWidth,wrap:el.querySelector('span')!.offsetHeight>short};
  });
  assert.equal(result.center,720);
  assert.ok(result.width<=300 && result.wrap);
});

test('every documented key has a handler', async () => {
  const read = (file:string)=>readFileSync(file,'utf8');
  const help = Object.values(shortcutHelp).flat().join('\n');
  for (const [chord,,expected] of editorKeys) {
    const parts = chord.split('+');
    const key = parts.pop()!;
    const code = /^[0-9]$/.test(key) ? 'Digit'+key : ({'↑':'ArrowUp','↓':'ArrowDown','.':'Period',
      ',':'Comma',';':'Semicolon','\\':'Backslash'} as Record<string,string>)[key] ?? 'Key'+key;
    assert.equal(keyAction({key:key==='↑'||key==='↓'?code:key,code,ctrlKey:parts.includes('Ctrl'),
      altKey:parts.includes('Alt'),shiftKey:parts.includes('Shift'),metaKey:false,isComposing:false,keyCode:0}),expected,chord);
  }
  const readme = read('../README.md');
  for (const [key,file,handler] of [
    ...['1','2','3'].map(n => ['Alt+'+n,'journal',"digit === '"+n+"'"]),
    ['PageUp','journal','PageUp'],['PageDown','journal','PageDown'],['T','journal','KeyT'],
    ['V','month','KeyV'],['F2','month','F2'],['Shift+F10','todayTasks',"'f10'"],
    ['J','tasks',"'j'"],['K','tasks',"'k'"],['X','tasks',"'x'"],['Space','kanban',"' '"],
    ['Alt+←','../ui/shortcutHelp','app:go-back'],['Alt+→','../ui/shortcutHelp','app:go-forward'],
    ['Ctrl+F','../editor/keys','KeyF'],['F3','../editor/findBar',"'F3'"]
  ]) {
    assert.ok(read('src/views/'+file+'.ts').includes(handler),key);
    assert.ok(help.includes(key),key+' missing from help');
    assert.ok(readme.includes(key),key+' missing from README');
  }
});
