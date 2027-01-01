import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';
import { documentFrame } from '../src/views/htmlPage';

test('Task G · large HTML files run offline in independent opaque frames',async t=>{
  const local=createRequire(resolve('package.json'));
  const browser=await local('playwright').chromium.launch({channel:'msedge'});
  t.after(()=>browser.close());
  const page=await browser.newPage({offline:true});
  await page.route('https://fixture.invalid/',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><body>'}));
  await page.goto('https://fixture.invalid/');
  const requests:string[]=[];
  await page.route('**/*',route=>{requests.push(route.request().url());return route.abort();});
  for(const value of ['첫째','둘째']) {
    const source='<!--'+'x'.repeat(800000)+'--><body><script>'+
      'const previous=localStorage.getItem("key");localStorage.setItem("key","'+value+'");'+
      'document.body.textContent=[previous,localStorage.key(0),localStorage.getItem("key"),origin].join("|");'+
      'fetch("https://example.invalid/").catch(()=>{});</script>';
    await page.evaluate(srcdoc=>{
      const frame=document.createElement('iframe');
      frame.setAttribute('sandbox','allow-scripts');
      frame.srcdoc=srcdoc;
      document.body.append(frame);
    },documentFrame(source,true));
  }
  for(const [index,value] of ['첫째','둘째'].entries()) {
    const outer=page.locator('iframe').nth(index);
    assert.equal(await outer.getAttribute('sandbox'),'allow-scripts');
    const inner=outer.contentFrame().locator('iframe');
    assert.equal(await inner.getAttribute('sandbox'),'allow-scripts');
    await inner.contentFrame().getByText('|key|'+value+'|null',{exact:true}).waitFor({timeout:5000});
  }
  assert.deepEqual(requests,[]);
});

test('HTML storage is synchronous, safely seeded and private to each nested frame',async t=>{
  const browser=await createRequire(resolve('package.json'))('playwright').chromium.launch({channel:'msedge'});
  t.after(()=>browser.close());
  const page=await browser.newPage({offline:true});
  await page.route('https://fixture.invalid/',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><body>'}));
  await page.goto('https://fixture.invalid/');
  const value='</script><!--\u2028\u2029<script>throw 1</script>';
  const errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.evaluate(()=>{
    window.addEventListener('message', e=>{
      if(e.source===document.querySelector('iframe')?.contentWindow)
        document.body.dataset[e.data.miPlanner]=JSON.stringify(e.data.values??true);
    });
  });
  for (const seed of [{first:value},{}]) {
    await page.evaluate(srcdoc=>{
      const frame=document.createElement('iframe');
      frame.sandbox.add('allow-scripts'); frame.srcdoc=srcdoc; document.body.append(frame);
    },documentFrame('<body><button>활성화</button><output></output><script>document.querySelector("output").value=localStorage.first??"empty"</script>',seed));
  }
  const inner=page.frameLocator('iframe').first().frameLocator('iframe');
  await inner.locator('output').waitFor({timeout:3000});
  assert.equal(await inner.locator('output').textContent(),value);
  assert.equal(await page.frameLocator('iframe').last().frameLocator('iframe').locator('output').textContent(),'empty');
  assert.deepEqual(await inner.locator('body').evaluate(()=>{
    const s=localStorage;
    s.foo=1; s.setItem('bar',false); delete s.first;
    const result=[s.length,s.key(0),s.foo,s.getItem('bar'),'foo' in s,Object.keys(s),sessionStorage.foo];
    s.removeItem('bar'); s.clear();
    s.x='a'.repeat(5*1024*1024/2-1);
    try {s.setItem('x',s.x+'a');}catch(e){result.push(e.name);}
    result.push(s.x.length); s.clear(); s.__proto__='safe'; s.end=42;
    return result;
  }),[2,'foo','1','false',true,['foo','bar'],undefined,'QuotaExceededError',2621439]);
  await page.waitForFunction(()=>document.body.dataset.storage?.includes('"end":"42"'),null,{timeout:3000});
  assert.deepEqual(JSON.parse(await page.locator('body').getAttribute('data-storage')),JSON.parse('{"__proto__":"safe","end":"42"}'));
  await inner.locator('button').click();
  await page.keyboard.press('F11');
  await page.waitForFunction(()=>document.body.dataset.fullscreen==='true',null,{timeout:3000});
  assert.deepEqual(errors,[]);
});

import { decodeHtml, encodeBody, HtmlStorage, validStorage } from '../src/data/html';
import { ownFrame } from '../src/views/htmlFrame';
import { sha256 } from '../src/core/hash';

test('HTML source uses strict UTF-8 before meta, preserves BOM and line breaks',()=>{
  const bytes=(text:string)=>new TextEncoder().encode(text);
  const original='\ufeff<meta charset=euc-kr>\r\n합성\r\n';
  assert.deepEqual(decodeHtml(bytes(original)),{text:original,readOnly:false});
  assert.equal(encodeBody('a\nb\nc\n','a\r\nb\rc\n'), 'a\r\nb\rc\n');
  assert.equal(encodeBody('a\nB\nc\n','a\r\nb\r\nc\r\n'),'a\r\nB\r\nc\r\n');
  assert.deepEqual(decodeHtml(Uint8Array.of(0xb0,0xa1)),{text:'가',readOnly:true});
  assert.equal(decodeHtml(Uint8Array.of(...bytes('<meta charset="shift_jis">'),0x82,0xa0)).text,'<meta charset="shift_jis">あ');
  assert.equal(decodeHtml(Uint8Array.of(...bytes('<meta charset="bogus">'),0xb0,0xa1)).text.endsWith('가'),true);
});

test('HTML messages reject foreign or detached frames and invalid storage snapshots',()=>{
  const sender={};
  assert.ok(ownFrame({contentWindow:sender},{source:sender}));
  assert.ok(!ownFrame({contentWindow:sender},{source:{}}));
  assert.ok(!ownFrame({contentWindow:null},{source:null}));
  for(const bad of [null,[],new Date(),{a:1},{a:{}},{x:'a'.repeat(2621440)}])assert.equal(validStorage(bad),false);
  assert.ok(validStorage({x:'a'.repeat(2621439)}));
});

test('HTML storage follows file and folder renames including pending writes, without sharing values',async()=>{
  const disk=new Map<string,unknown>();
  const store={
    enqueue:async fn=>fn(),
    loadInternal:async (path,fallback)=>disk.get(path)??fallback,
    saveInternal:async (path,value)=>disk.set(path,value),
    moveInternal:async (from,to)=>{if(disk.has(from)){disk.set(to,disk.get(from));disk.delete(from);}},
  };
  const storage=new HtmlStorage(store);
  const a='MI/노트/A/하위/합성.html', b='MI/노트/A/하위/변경.htm', c=b.replace('/A/','/B/');
  storage.set('N-1',{key:'note'});
  storage.set(a,{key:'first'}); storage.set(a,{key:'last'});
  await storage.rename(a,b);
  await storage.rename('MI/노트/A','MI/노트/B',[b,'MI/노트/AA/다른.html']);
  await storage.flush();
  assert.deepEqual(await storage.get(c),{key:'last'});
  assert.deepEqual(await storage.get(a),{});
  assert.deepEqual(await storage.get(b),{});
  assert.deepEqual(await storage.get('N-1'),{key:'note'});
  assert.deepEqual([...disk.keys()].sort(),['N-1',c].map(id=>'MI/.mi/html/'+sha256(id)+'.json').sort());
});

test('quit waits for a storage write already started by a closing tab',async()=>{
  let release!:()=>void;
  const wait=new Promise<void>(resolve=>release=resolve);
  const storage=new HtmlStorage({enqueue:fn=>fn(),saveInternal:()=>wait});
  storage.set('N-2',{progress:'1'});
  const close=storage.flush('N-2');
  let finished=false;
  const quit=storage.flush().then(()=>finished=true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(finished,false);
  release();
  await Promise.all([close,quit]);
  assert.equal(finished,true);
});

test('HTML mounted frame handles trusted F11, key routing, escape and conflicting drafts',async t=>{
  const local=createRequire(resolve('package.json'));
  const result=await local('esbuild').build({
    entryPoints:['src/views/htmlPage.ts'],bundle:true,write:false,platform:'browser',globalName:'htmlTest',
    plugins:[{name:'fixture',setup(plugin){
      plugin.onResolve({filter:/^node:crypto$/},()=>({path:'crypto',namespace:'fixture'}));
      plugin.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:
        'export const createHash=()=>({update:text=>({digest:()=>text})});'}));
    }}],
  });
  const browser=await local('playwright').chromium.launch({channel:'msedge'});
  t.after(()=>browser.close());
  const page=await browser.newPage({offline:true});
  page.setDefaultTimeout(5000);
  await page.route('https://fixture.invalid/',route=>route.fulfill({contentType:'text/html',
    body:'<!doctype html><body><section class="workspace-leaf-content" data-type="mi-note">'+
      '<div class="view-content mi-host-content" style="height:80vh"><div class="mi-root" style="--mi-status-inset:24px">'+
      '<div id="host"><div class="view mi-note"><main></main></div></div></div></div></section>'}));
  await page.goto('https://fixture.invalid/');
  for (const path of ['styles/tokens.css','styles/html.css','styles/secondary.css','styles/views.css','src/util/host.css'])
    await page.addStyleTag({content:await readFile(path,'utf8')});
  await page.addScriptTag({content:result.outputFiles[0].text});
  await page.evaluate(async()=>{
    const state=new Map(), host=document.querySelector('main');
    const ctx={activeHtml:()=>true,action:name=>document.body.dataset.action=name,
      htmlTab:previous=>document.body.dataset.previous=String(previous),
      notify:message=>document.body.dataset.notice=message,
      data:{readHtml:async()=>window.file instanceof Uint8Array?window.file:new TextEncoder().encode(window.file),
        state:(key,fallback)=>state.get(key)??fallback,remember:async(k,v)=>state.set(k,v),subscribe:()=>()=>{},
        commit:async(_label,[change])=>{
          // Same as the store: compare without the BOM and keep it on disk.
          const bom=window.file.startsWith('\ufeff')?'\ufeff':'';
          if(change.expected!==window.file.slice(bom.length))throw Error('conflict');
          window.file=bom+change.text;
        },html:{flush:async()=>{},set(){},get:async()=>({})}}};
    window.file='\ufeff<button>본문</button>\r\n';
    window.mount=async()=>window.dispose=await htmlTest.mountHtml(host,ctx,'MI/노트/합성.htm');
    await window.mount();
  });
  const inner=page.frameLocator('iframe').frameLocator('iframe');
  for(const width of [1440,3840,460]){
    await page.setViewportSize({width,height:900});
    assert.deepEqual(await page.locator('iframe').boundingBox(),await page.locator('.view-content').boundingBox());
  }
  await inner.locator('button').click();
  await page.keyboard.press('F11');
  await page.waitForFunction(()=>document.fullscreenElement===document.querySelector('main'));
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>!document.fullscreenElement && document.activeElement?.tagName==='IFRAME');
  await page.keyboard.press('F11');
  await page.waitForFunction(()=>!!document.fullscreenElement);
  await page.keyboard.press('F11');
  await page.waitForFunction(()=>!document.fullscreenElement);
  await inner.locator('button').click();
  await page.keyboard.press('Control+k');
  await page.waitForFunction(()=>document.body.dataset.action==='palette');
  await page.evaluate(()=>delete document.body.dataset.action);
  await page.keyboard.press('Control+Space');
  await page.waitForFunction(()=>document.body.dataset.action==='palette');
  await page.keyboard.press('Control+Shift+Tab');
  await page.waitForFunction(()=>document.body.dataset.previous==='true');
  for (const [key,action] of [['ArrowLeft','html-back'],['ArrowRight','html-forward']]) {
    await page.keyboard.press('Alt+'+key);
    await page.waitForFunction(value=>document.body.dataset.action===value,action);
  }
  await page.evaluate(()=>htmlTest.htmlCommand(document.querySelector('.view-content'),'MI/노트/합성.htm','edit'));
  const textarea=page.locator('textarea');
  await textarea.press('Control+s');
  assert.equal(await page.evaluate(()=>window.file),'\ufeff<button>본문</button>\r\n');
  await textarea.fill('편집\n');
  await page.evaluate(async()=>{window.dispose();window.file='외부 변경';await window.mount();});
  assert.equal(await textarea.inputValue(),'편집\n');
  await page.locator('[data-html="완료"]').click();
  await page.waitForFunction(()=>document.body.dataset.notice==='conflict');
  assert.equal(await page.evaluate(()=>window.file),'외부 변경');
  assert.equal(await textarea.inputValue(),'편집\n');
  await page.evaluate(async()=>{window.dispose();window.file='\ufeff<button>본문</button>\r\n';await window.mount();});
  await page.locator('[data-html="완료"]').click();
  await page.waitForFunction(()=>window.file==='\ufeff편집\r\n');
  await page.locator('iframe').waitFor();
  await page.evaluate(async()=>{
    window.dispose();window.file=Uint8Array.of(0xb0,0xa1);await window.mount();
    htmlTest.htmlCommand(document.querySelector('.view-content'),'MI/노트/합성.htm','edit');
  });
  assert.equal(await textarea.inputValue(),'가');
  assert.equal(await textarea.isEditable(),false);
  assert.equal(await page.locator('[data-html="status"]').textContent(),'UTF-8이 아니라서 수정할 수 없어요.');
  await page.locator('[data-html="완료"]').click();
  await page.locator('iframe').waitFor();
  assert.deepEqual(await page.evaluate(()=>Array.from(window.file)),[0xb0,0xa1]);
});
