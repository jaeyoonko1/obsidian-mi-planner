import assert from 'node:assert/strict';
import test from 'node:test';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';

const local = createRequire(resolve('package.json'));

test('journal editor uses its own history, accessible name and viewport link list', async t => {
  const {build} = local('esbuild') as typeof import('esbuild');
  const {chromium} = local('playwright') as typeof import('playwright');
  const bundle = await build({entryPoints:['src/editor/LineEditor.ts'],globalName:'editor',write:false,
    platform:'browser',bundle:true,external:['obsidian','node:*']});
  const browser = await chromium.launch({channel:'msedge',args:['--disable-background-networking','--disable-sync']});
  t.after(()=>browser.close());
  const p = await browser.newPage({offline:true,viewport:{width:960,height:720}});
  p.setDefaultTimeout(3000);
  const errors: string[] = [];
  p.on('pageerror', e=>errors.push(e.message));
  await p.setContent('<main class="mi-root"><div id="bar"></div><div id="scroll" style="height:660px;overflow:auto;transform:translateZ(0)"><div style="height:580px"></div><div class="mi-month-edit" style="height:38px;overflow:hidden"><div id="host"></div></div><div style="height:500px"></div></div></main>');
  for (const name of ['tokens','views','editor-extra']) await p.addStyleTag({content:readFileSync('styles/'+name+'.css','utf8')});
  await p.addScriptTag({content:`
    window.commands = [];
    class Menu {
      addItem(fn){fn(this);return this}
      setTitle(title){commands.push(title.textContent || title);return this}
      setDisabled(){return this} setChecked(){return this} onClick(){return this}
      setWarning(){return this} setIcon(){return this} setSection(){return this} setSubmenu(){return this}
      addSeparator(){} onHide(){} showAtMouseEvent(){} showAtPosition(){}
    }
    window.require=()=>new Proxy({Menu},{get:(obj,k)=>obj[k] || function(){}});
  ` + bundle.outputFiles[0].text});
  const path = 'MI/일지/2026/2026-12-22.md';
  await p.evaluate(async path=>{
    const win = window as any;
    win.calls = [];
    const notes = new Map(Array.from({length:8},(_,i)=>[i,{title:'합성'+i,path:'n'+i}]));
    const data = {issues:new Map(),plans:new Map(),notes,journals:new Map(),linkInfo:()=>({recent:1,search:'',title:''}),
      read:async()=>'- [ ] 합성 [[T-1207]]\n- [ ] 내용',subscribe:()=>()=>{},state:(_:string,v:unknown)=>v,
      undo:async (p:string)=>win.calls.push(['undo',p]),redo:async (p:string)=>win.calls.push(['redo',p])};
    const ctx = {data,notify:console.warn,today:'2026-12-27',officeEnabled:false};
    win.closeEditor = await win.editor.mountEditor(document.getElementById('host'),ctx,path,ctx,undefined,{host:document.getElementById('bar'),activate(){}});
  },path);
  const editor = p.getByRole('textbox',{name:'MI 편집기'});
  await editor.locator('.le-t').nth(1).click();
  await editor.press('Control+Home');
  await editor.press('Shift+ArrowRight');
  await p.locator('.ftb:visible').waitFor();
  await editor.press('ArrowRight');
  await editor.press('Control+z');
  await editor.press('Control+Shift+z');
  await editor.press('Control+y');
  await p.locator('#bar [data-cmd=undo]').click();
  const calls = await p.evaluate(()=>(window as any).calls);
  await editor.locator('.le-t').first().click({button:'right'});
  const commands = await p.evaluate(()=>(window as any).commands);
  await editor.locator('.le-t').nth(1).click();
  await editor.press('End');
  await p.keyboard.insertText('[[');
  const list = p.getByRole('listbox',{name:'링크 후보'});
  await list.waitFor();
  const layout = () => list.evaluate(el=>{
    const box = el.getBoundingClientRect();
    const caret = document.getSelection()!.getRangeAt(0).getBoundingClientRect();
    return {visible:[...el.querySelectorAll('button')].filter(b=>b.getBoundingClientRect().bottom<=box.bottom).length,
      above:box.bottom<=caret.top,top:box.top,bottom:box.bottom};
  });
  const lower = await layout();
  await p.locator('#scroll').evaluate(el=>el.scrollTop=530);
  await p.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  const upper = await layout();
  assert.deepEqual({calls,open:commands.includes('T-1207 열기'),tooltip:await editor.getAttribute('aria-label'),
    lower:lower.visible>=6 && lower.above && lower.top>=0,upper:upper.visible>=6 && !upper.above && upper.bottom<=720},
    {calls:[['undo',path],['redo',path],['redo',path],['undo',path]],open:true,tooltip:null,lower:true,upper:true});
  await list.getByRole('option').first().click();
  assert.match(await editor.innerText(),/합성0/);
  await editor.press('End');
  await p.keyboard.insertText(' [[T-1205]]');
  assert.equal(await editor.locator('[data-issue="T-1205"]').count(),1);
  assert.deepEqual(errors,[]);
});
