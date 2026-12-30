import assert from 'node:assert/strict';
import test from 'node:test';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';

const local = createRequire(resolve('package.json'));

test('journal release regressions in Chromium',async t=>{
  const {chromium} = local('playwright') as typeof import('playwright');
  const {build} = local('esbuild') as typeof import('esbuild');
  const bundle = await build({stdin:{resolveDir:process.cwd(),contents:`
    export * from './src/host';
    export * from './src/views/eval/eval-panel.js';
    export {renderJournal} from './src/views/journal';
    export {mountEditor,flushEditor} from './src/editor/LineEditor';
    export {offerUndo} from './src/views/structure/dialogs';
    export {taskMarker} from './src/editor/lineEditor/rows';
  `},platform:'browser',bundle:true,external:['obsidian','electron','node:*','mi:sample'],globalName:'api',write:false});
  const browser = await chromium.launch({channel:'msedge',args:['--disable-background-networking','--disable-sync']});
  t.after(()=>browser.close());
  const p = await browser.newPage({offline:true,reducedMotion:'reduce',viewport:{width:1920,height:900}});
  p.setDefaultTimeout(2500);
  const errors:string[]=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.setContent('<main class="mi-root" tabindex="-1" style="height:880px"></main>');
  for(const name of ['tokens','views','journal','excel','editor-extra','undo']) await p.addStyleTag({path:'styles/'+name+'.css'});
  await p.addScriptTag({content:`
    const actions=[], menus=[], scopes=[];
    class Scope {constructor(parent){this.parent=parent;this.keys=[]} register(mod,key,run){this.keys.push({mod,key,run})}}
    class Menu {
      addItem(fn){fn(this);return this} setTitle(s){menus.push(s.textContent||s);return this}
      setDisabled(){return this} setChecked(){return this} onClick(){return this} setWarning(){return this}
      setIcon(){return this} setSection(){return this} setSubmenu(){return this} addSeparator(){} hide(){this.dismiss?.()} onHide(fn){this.dismiss=fn} showAtMouseEvent(){this.hide()} showAtPosition(){}
    }
    window.require=()=>new Proxy({Menu,Scope,createHash:()=>({update:()=>({digest:()=>''})})},{get:(o,k)=>o[k]||function(){}});
    `+bundle.outputFiles[0].text+`
    const root=document.querySelector('main'), date='2026-12-22', path='MI/일지/2026/'+date+'.md';
    let bytes, past=[], close;
    const data={issues:new Map(),journals:new Map([[date,path]]),plans:new Map(),notes:new Map(),
      state:(_,v)=>v,subscribe:()=>()=>{},read:async f=>f===path?bytes:null,remember:async()=>{},
      commit:async (_,writes)=>{past.push(bytes);bytes=writes[0].text},undo:async()=>{if(past.length) bytes=past.pop()}};
    const ctx={data,today:date,me:'',selection:{},select(){},refresh(){},open:(...a)=>actions.push(a),
      action:a=>actions.push(a),notify:console.warn,officeEnabled:false};
    async function editor(value){
      if(close){await flush();close()} root.innerHTML='<div class="mi-jr"><div id="editor"></div></div>';
      past=[]; bytes=value; close=await api.mountEditor(document.querySelector('#editor'),ctx,path);
    }
    const flush=()=>api.flushEditor(document.querySelector('#editor'));
  `});
  const line = p.locator('.le-t').first();
  await t.test('1 Esc restores cell source even after input without keydown and autosave',async()=>{
    const table='| 머리 | B |\n| --- | --- |\n|  **A**  | 42 |\n';
    await p.evaluate('editor('+JSON.stringify(table)+')');
    const cell=p.locator('td textarea').first();
    await cell.click();
    const old=await cell.inputValue();
    await p.keyboard.press('Control+a');
    await p.keyboard.insertText('변경');
    await p.evaluate('flush()');
    assert.match(await p.evaluate('bytes') as string,/변경/);
    await cell.press('Escape');
    await p.evaluate('flush()');
    assert.deepEqual([await cell.inputValue(),await p.evaluate('bytes')],[old,table]);
  });
  await t.test('13 status does not displace grid and cells have padding and borders',async()=>{
    const cell=p.locator('td textarea').first();
    const y=await cell.evaluate(el=>el.getBoundingClientRect().y);
    await cell.press('F2');
    assert.ok(await cell.evaluate((el,y)=>el.getBoundingClientRect().y===y &&
      parseFloat(getComputedStyle(el).paddingLeft)>0 && parseFloat(getComputedStyle(el.closest('td')!).borderRightWidth)>0,y));
  });
  for(const [prefix,kind] of [['- ','k-b'],['* ','k-b'],['- [ ] ','m-todo'],['1. ','k-n']]) {
    await t.test('7 typed marker '+prefix+' is a separate undo step',async()=>{
      await p.evaluate("editor('시작')");
      await line.click();
      await p.keyboard.press('End');
      await p.keyboard.press('Enter');
      await p.keyboard.type(prefix);
      const last=p.locator('.le-l').last();
      assert.match(await last.getAttribute('class')??'',new RegExp(kind));
      await p.keyboard.press('Control+z');
      await p.waitForFunction(()=>[...document.querySelectorAll('.le-t')].at(-1)?.textContent!== '');
      assert.equal(await last.locator('.le-t').textContent(),prefix);
    });
  }
  await t.test('7 existing, middle and composing input stay literal',async()=>{
    await p.evaluate("editor('기존')");
    await line.click();
    await p.keyboard.press('Home');
    await p.keyboard.type('- ');
    assert.equal(await line.textContent(),'- 기존');
    await p.evaluate("editor('\\\\-')");
    await line.click();
    await p.keyboard.press('End');
    await p.keyboard.press('Space');
    assert.equal(await line.textContent(),'- ');
    await p.evaluate("editor('시작')");
    await line.click();
    await p.keyboard.press('End');
    await p.keyboard.press('Enter');
    const le=p.locator('.le');
    await le.evaluate(el=>{
      el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
      el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'- '}));
    });
    assert.equal(await p.locator('.le-t').last().textContent(),'- ');
  });
  await t.test('a composition without its end neither breaks Enter nor loses text',async()=>{
    const cdp=await p.context().newCDPSession(p);
    const compose=(text:string)=>cdp.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
    const state=()=>p.evaluate(`flush().then(()=>({bytes,rows:[...document.querySelectorAll('.le > *')].map(el=>el.querySelectorAll('.le-t').length+':'+el.querySelector('.le-t')?.textContent)}))`);
    // Committed as plain text, with no compositionend.
    await p.evaluate("editor('- 앞\\n- 뒤')");
    await line.click(); await p.keyboard.press('End');
    await compose('가'); await p.keyboard.insertText('각');
    await p.keyboard.press('Enter'); await p.keyboard.type('x');
    assert.deepEqual(await state(),{bytes:'- 앞각\n- x\n- 뒤',rows:['1:앞각','1:x','1:뒤']});
    // Enter arrives while the composition is still open.
    await p.evaluate("editor('- 앞\\n- 뒤')");
    await line.click(); await p.keyboard.press('End');
    await compose('다'); await p.keyboard.press('Enter'); await p.keyboard.type('y');
    assert.deepEqual(await state(),{bytes:'- 앞다\n- y\n- 뒤',rows:['1:앞다','1:y','1:뒤']});
    // A normal composition, then leaving the editor.
    await p.evaluate("document.querySelector('.mi-jr').insertAdjacentHTML('beforeend','<input id=other>')");
    await compose('라'); await p.locator('#other').click();
    assert.equal((await state() as {bytes:string}).bytes,'- 앞다\n- y라\n- 뒤');
    assert.equal(await p.evaluate("document.activeElement.id==='other'"),true);
    await cdp.detach();
  });
  await t.test('8 inline issue without a checkbox opens from the menu and the shortcut',async()=>{
    await p.evaluate("editor('- 합성 [[T-1111]]')");
    await line.click({button:'right'});
    await line.click();
    await p.keyboard.press('Control+Shift+Enter');
    assert.ok(await p.evaluate("menus.includes('T-1111 열기') && !menus.some(s=>s.startsWith('할 일로 만들기'))"));
    assert.equal(await p.locator('.le-promote').count(),0);
    assert.deepEqual(await p.evaluate('actions.splice(0)'),[['inspector','T-1111']]);
  });
  await t.test('8 linked checkbox keeps a single draggable open button',async()=>{
    await p.evaluate("editor('- [ ] 합성 [[T-1111]]')");
    await line.hover();
    const button=p.locator('[data-editor=issue]');
    assert.equal(await button.count(),1);
    assert.equal(await button.getAttribute('draggable'),'true');
    assert.equal(await button.textContent(),'T-1111');
  });
  await t.test('9 deferred metadata belongs to the outer state and preserves the file',async()=>{
    const state={type:'mi-html-file',state:{file:'MI/노트/합성.html'},icon:'lucide-ghost',title:'mi-html-file'};
    assert.deepEqual(await p.evaluate('api.restoredTab('+JSON.stringify(state)+')'),{...state,icon:'code',title:'합성'});
    const ppt={type:'mi-office-pptx',state:{file:'MI/노트/합성.pptx'},icon:'lucide-ghost',title:'mi-office-pptx'};
    assert.deepEqual(await p.evaluate('api.restoredTab('+JSON.stringify(ppt)+')'),{...ppt,icon:'presentation',title:'합성'});
    for(const type of ['mi-month','mi-today']) assert.deepEqual(await p.evaluate('api.restoredTab('+JSON.stringify({type})+')'),{type,icon:'calendar',title:'일지'});
  });
  await t.test('11 circle tooltip stays beside the row',async()=>{
    assert.match(await p.evaluate("api.taskMarker({status:'done'},0)") as string,/data-tooltip-position="(?:left|right)"/);
  });
  await t.test('12 completion stays at viewport centre inside an offset transformed pane',async()=>{
    await p.evaluate('flush()');
    await p.evaluate(`
      close(); close=null; root.innerHTML='<div id="pane" style="margin-left:330px;transform:translateZ(0)"></div>';
      api.offerUndo(document.querySelector('#pane'),ctx,'완료했어요');
    `);
    const box=await p.locator('.toast').boundingBox();
    assert.ok(box && Math.abs(box.x+box.width/2-960)<1);
  });
  await t.test('1 evaluation memo Escape restores the focus snapshot after autosave',async()=>{
    assert.deepEqual(await p.evaluate(async()=>{
      const area=document.body.appendChild(document.createElement('textarea'));
      const cell={note:'  원문  '};
      const commit=(window as any).api.bindCellNote(area,cell,async (value:string)=>{cell.note=value},()=>area.blur(),()=>{});
      area.focus();
      area.value='변경';
      await commit();
      const saved=cell.note;
      area.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',cancelable:true}));
      await commit();
      return [saved,cell.note,area.value];
    }),['변경','  원문  ','  원문  ']);
  });
  await p.evaluate(`
    window.app={scope:new Scope(),keymap:{pushScope:s=>scopes.push(s),popScope:s=>scopes.splice(scopes.indexOf(s),1)}};
    window.host=Object.create(api.NativeHost.prototype);
    host.plugin={app};host.context=ctx;host.action=ctx.action;
    host.bindKeys(root,'today');
    bytes='첫 줄\\n\\n';actions.length=0;
    api.renderJournal(root,ctx,'week:'+date);
  `);
  await t.test('2 host scopes list undo independently from the selected day',async()=>{
    assert.deepEqual(await p.evaluate(`
      (async()=>{
        const calls=[];
        data.undo=async scope=>calls.push(scope);
        app.workspace={containerEl:document.body,getMostRecentLeaf:()=>({view:{containerEl:root},getViewState:()=>({type:'mi-today'})})};
        host.data=data; host.run=p=>p;host.options={settings:()=>({})};
        const row=root.querySelector('.jr-pane button');
        row.focus();
        api.NativeHost.prototype.action.call(host,'undo');
        await new Promise(r=>setTimeout(r));
        root.querySelector('[data-jr-view=week]').focus();
        api.NativeHost.prototype.action.call(host,'undo');
        await new Promise(r=>setTimeout(r));
        return calls;
      })()`),[{list:true},'MI/일지/2026/2026-12-22.md']);
  });
  await t.test('6 seven days share the width including empty days',async()=>{
    for(const width of [1366,1920,3840]){
      await p.setViewportSize({width,height:900});
      const widths=await p.locator('.jr-days .jr-day:visible').evaluateAll(els=>els.map(el=>el.getBoundingClientRect().width));
      assert.equal(widths.length,7);
      assert.ok(Math.max(...widths)/Math.min(...widths)<=1.15,JSON.stringify(widths));
    }
  });
  await t.test('10 clicking a week number focuses a trailing blank before typing',async()=>{
    const day=p.locator('.jr-days:not(.mi-ghost) .jr-day[data-day="2026-12-22"]');
    await day.locator('[data-jr-open]').click();
    await p.keyboard.insertText('즉시');
    assert.equal(await day.locator('.le-t').last().textContent(),'즉시');
  });
  await t.test('10 typing immediately on another empty day writes to that day',async()=>{
    await p.locator('[data-jr-view=week]').click();
    const day=p.locator('.jr-days:not(.mi-ghost) .jr-day[data-day="2026-12-23"]');
    await day.locator('[data-jr-open]').click();
    await p.keyboard.insertText('빈 날');
    assert.equal(await day.locator('.le-t').first().textContent(),'빈 날');
  });
  await t.test('5 calendar focus keeps the pane scope and Alt+1 returns to day',async()=>{
    await p.locator('[data-jr-view=month]').evaluate(el=>(el as HTMLElement).click());
    await p.waitForFunction(()=>document.activeElement?.hasAttribute('data-day-open'));
    const keys=await p.evaluate("scopes.at(-1).keys.map(k=>k.key)") as (string|null)[];
    for(const key of ['/','?',null,'F2']) assert.ok(keys.includes(key),JSON.stringify(keys));
    await p.keyboard.press('Shift+/');
    assert.equal(await p.evaluate('actions.at(-1)'),'help');
    await p.keyboard.press('Alt+1');
    await p.locator('.mi-jr[data-view=day]').waitFor();
  });
  assert.deepEqual(errors,[]);
});
