import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {agentPreview, type AgentPreview} from '../src/data/agents';

const local=createRequire(resolve('package.json'));
test('second brain · palette, source actions and connection preview in Chromium',async t=>{
  const {chromium}=local('playwright') as typeof import('playwright');
  const {build}=local('esbuild') as typeof import('esbuild');
  const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
    export * from './src/host';
    export * from './src/settings';
    export * from './src/views/palette';
    export * from './src/views/pageMenu';
    export {noteFromFrontmatter} from './src/core/model';
  `},platform:'browser',bundle:true,external:['obsidian','electron','node:*','mi:sample'],globalName:'api',write:false});
  const browser=await chromium.launch({channel:'msedge',args:['--disable-background-networking','--disable-sync']});
  t.after(()=>browser.close());
  const p=await browser.newPage({offline:true,reducedMotion:'reduce'});
  p.setDefaultTimeout(3000);
  const errors:string[]=[];
  p.on('pageerror',e=>errors.push(e.message));
  const files=new Map<string,string>();
  await p.exposeFunction('preview',()=>[agentPreview('AGENTS.md',files.get('AGENTS.md')??null),
    agentPreview('CLAUDE.md',files.get('CLAUDE.md')??null)]);
  await p.exposeFunction('apply',(rows:AgentPreview[],mode:'connect'|'disconnect')=>{
    for (const row of rows) if (row[mode]===null) files.delete(row.name); else files.set(row.name,row[mode]!);
  });
  await p.setContent('<main class="mi-root"></main><aside></aside><section></section>');
  await p.addScriptTag({content:`
    HTMLElement.prototype.createEl=function(tag,o={}) {
      const el=document.createElement(tag); el.className=o.cls||'';el.textContent=o.text||'';
      for(const [key,value] of Object.entries(o.attr||{})) el.setAttribute(key,value);
      if(o.prepend)this.prepend(el);else this.append(el);return el;
    };
    HTMLElement.prototype.createDiv=function(o){return this.createEl('div',o)};
    HTMLElement.prototype.empty=function(){this.replaceChildren()};
    class ItemView {contentEl=document.querySelector('aside')}
    class Modal {
      containerEl=document.createElement('div');modalEl=this.containerEl.createDiv();contentEl=this.modalEl.createDiv();
      scope={register(){}};setTitle(s){this.modalEl.createEl('h2',{text:s})}
      open(){document.body.append(this.containerEl)}close(){this.onClose?.();this.containerEl.remove()}
    }
    window.require=()=>new Proxy({ItemView,Modal,getIconIds:()=>[]},{get:(o,k)=>o[k]||function(){}});
  `+bundle.outputFiles[0].text+`
    const plain='MI/노트/일반글.md',copy='MI/이슈/복사.md',owner='MI/이슈/T-0001.md',note='MI/노트/원본.md';
    const raw=new Map([[plain,'일반표식'],[copy,'사본표식'],[owner,'메모표식'],[note,'정상표식']]);
    const opened=[],listeners=new Set(),root=document.querySelector('main');
    const data={notes:new Map([['N-0001',{id:'N-0001',path:note,title:'원본'}]]),
      issues:new Map([['T-0001',{id:'T-0001',title:'이슈',requester:'',status:'todo',path:owner}]]),
      tree:{files:new Set([plain,note]),folders:new Set(),duplicates:new Map([[copy,'T-0001']])},
      plans:new Map(),journals:new Map(),recentFiles:()=>[],state:(k,v)=>v,canConvert:path=>path===plain,
      read:async path=>raw.has(path)?'---\\nkey: 속성표식\\n---\\n'+raw.get(path):null,
      subscribe:fn=>{listeners.add(fn);return ()=>listeners.delete(fn)}};
    const ctx={data,openFile:path=>opened.push(path),open:(kind,id)=>opened.push(id),
      assignNumber:(...args)=>opened.push(args),notify:console.warn};
    const host=Object.assign(Object.create(api.NativeHost.prototype),{data,context:ctx,sourceLeaves:new WeakMap(),
      plugin:{app:{metadataCache:{getCache:()=>({frontmatter:{mi_type:'issue',mi_id:'T-0001'}})}}}});
    const source=path=>{const leaf={view:new ItemView(),getViewState:()=>({type:'markdown',state:{file:path}})};
      host.banner(leaf);return host.redirect(leaf,leaf.getViewState()).type};
    const palette=()=>api.openPalette({},ctx,[],'normal');
    function change(path){api.invalidatePalette(data,path);for(const fn of listeners)fn(path)}
    const row=root.createEl('button',{text:'일반글',attr:{'data-node':plain}});
    row.oncontextmenu=e=>api.showPageMenu(ctx,plain,e);
  `});
  await t.test('plain and duplicate titles and bodies open by path, issues by ID',async()=>{
    assert.deepEqual(await p.evaluate("api.noteFromFrontmatter({mi_type:'note',mi_id:'N-0001',tags:'ai, 표',mi_order:false}).tags"),['ai','표']);
    for(const [query,result] of [['일반글','MI/노트/일반글.md'],['일반표식','MI/노트/일반글.md'],['사본표식','MI/이슈/복사.md'],
      ['메모표식','T-0001'],['T-0001','T-0001'],['정상표식','N-0001']]){
      await p.evaluate('palette()');
      const input=p.locator('input[type=search]');
      await input.fill(query);
      await p.locator('.pi.on').waitFor();
      await input.press('Enter');
      assert.equal(await p.evaluate('opened.at(-1)'),result);
    }
    await p.evaluate('palette()');
    const input=p.locator('input[type=search]');
    await input.fill('속성표식');
    await p.getByText(/결과가 없습니다/).waitFor();
    await input.fill('메모표식');
    await p.locator('.pi.on').waitFor();
    await p.evaluate("raw.set(owner,'새표식');change(owner)");
    await p.getByText(/결과가 없습니다/).waitFor();
    await input.fill('새표식');
    await p.locator('.pi.on').waitFor();
    await p.evaluate("raw.delete(plain);data.tree.files.delete(plain);change(plain)");
    await input.fill('일반표식');
    await p.getByText(/결과가 없습니다/).waitFor();
    await p.evaluate("raw.set(plain,'다시표식');data.tree.files.add(plain);change(plain)");
    await input.fill('다시표식');
    await p.locator('.pi.on').waitFor();
    await p.evaluate("const moved='MI/노트/이동.md';raw.set(moved,raw.get(plain));raw.delete(plain);data.tree.files.delete(plain);data.tree.files.add(moved);change(plain);change(moved)");
    await p.locator('.pi.on').filter({hasText:'이동.md'}).waitFor();
    await input.press('Escape');
    await p.evaluate("data.tree.files.add(plain)");
  });
  await t.test('source and tree actions target the displayed file',async()=>{
    assert.equal(await p.evaluate('source(copy)'),'markdown');
    await p.getByText(/번호가 다른 이슈와 겹쳐요/).waitFor();
    await p.getByRole('button',{name:'새 번호 주기'}).click();
    assert.deepEqual(await p.evaluate('opened.at(-1)'),['MI/이슈/복사.md','T-0001']);
    assert.equal(await p.evaluate('source(plain)'),'markdown');
    await p.getByRole('button',{name:'MI 노트로 바꾸기'}).click();
    assert.equal(await p.evaluate('opened.at(-1)[0]'),'MI/노트/일반글.md');
    await p.locator('main > button').click({button:'right'});
    await p.getByRole('menuitem',{name:'MI 노트로 바꾸기'}).click();
    assert.equal(await p.evaluate('opened.at(-1)[0]'),'MI/노트/일반글.md');
  });
  await t.test('AI settings show exact preview before connecting and disconnecting',async()=>{
    await p.evaluate("api.agentSettings(document.querySelector('section'),{},{preview,apply},console.warn)");
    await p.getByText(/연결 안 됨/).first().waitFor();
    await p.getByText(/연결한 AI가 읽은 내용은 그 AI의 서버로 갑니다\. 회사 노트에는 회사가 허용한 AI만 쓰세요\./).waitFor();
    await p.getByRole('button',{name:'연결하기',exact:true}).click();
    await p.getByRole('button',{name:'취소'}).click();
    assert.equal(files.size,0);
    await p.getByRole('button',{name:'연결하기',exact:true}).click();
    const blocks=await p.locator('pre').allTextContents();
    assert.equal(files.size,0);
    assert.equal(blocks.length,2);
    await p.getByRole('button',{name:'적용'}).click();
    await p.getByText(/연결됨/).first().waitFor();
    assert.deepEqual([...files.values()],blocks);
    await p.getByRole('button',{name:'연결 해제'}).click();
    await p.getByRole('button',{name:'적용'}).click();
    await p.getByText(/연결 안 됨/).first().waitFor();
    assert.equal(files.size,0);
    files.set('CLAUDE.md','@AGENTS.md\n');
    files.set('AGENTS.md',blocks[0].replace('MI/_설명서.md','내가 쓴 문서'));
    await p.evaluate("api.agentSettings(document.querySelector('section'),{},{preview,apply},console.warn)");
    await p.getByText(/직접 고침/).waitFor();
    assert.equal(await p.locator('section button').count(),0);
  });
  assert.deepEqual(errors,[]);
});
