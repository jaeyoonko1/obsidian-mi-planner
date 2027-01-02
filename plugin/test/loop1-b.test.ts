import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { escapePlain, plainText } from '../src/core/markdown/inline';
import { readDocument, writeDocument } from '../src/core/markdown/serialize';

test('literal Markdown is minimal and editing a different row preserves the original bytes', () => {
  for (const text of ['[긴급]', '2026. 12. 30', 'C:\\폴더\\', 'a_b', '3 * 4']) {
    assert.equal(escapePlain(text),text);
    const row = readDocument(text).rows[0];
    assert.ok(row.type === 'line' && row.kind === 'p' && row.text === text);
  }
  const doc = readDocument('\\[기존\\]\r\n끝');
  const last = doc.rows[1];
  assert.ok(last.type === 'line');
  last.text = '수정';
  assert.equal(writeDocument(doc),'\\[기존\\]\r\n수정');
});

test('random Markdown punctuation survives a literal write and read', () => {
  let seed = 733;
  const random = () => (seed = Math.imul(seed,1664525) + 1013904223 >>> 0) / 2**32;
  const alphabet = '가a 1#-+.*~=_)!<>[]()|\\`$';
  for (let i = 0; i < 4000; i++) {
    const text = Array.from({length: 1 + Math.floor(random()*36)},()=>alphabet[Math.floor(random()*alphabet.length)]).join('');
    const bytes = escapePlain(text);
    const doc = readDocument(bytes);
    const row = doc.rows[0];
    assert.equal(writeDocument(doc),bytes);
    assert.ok(row?.type === 'line' && row.kind === 'p' && !row.depth,JSON.stringify({text,bytes}));
    assert.equal(plainText(row.text),text,JSON.stringify({text,bytes}));
  }
});

const local = createRequire(resolve('package.json'));
test('loop 1 editor in offline Chromium', async t => {
  const { chromium } = local('playwright') as typeof import('playwright');
  const { build } = local('esbuild') as typeof import('esbuild');
  const bundle = await build({stdin:{resolveDir:process.cwd(),contents:`
    export * from './src/editor/LineEditor';
    export * from './src/editor/columnEditor';
    export { bufferFirstInput, readyForFirstInput } from './src/editor/newNoteFocus';
  `},platform:'browser',bundle:true,external:['obsidian','electron','node:*','mi:sample'],globalName:'api',write:false});
  const browser = await chromium.launch({channel:'msedge',args:['--disable-background-networking','--disable-sync']});
  t.after(()=>browser.close());
  const p = await browser.newPage({offline:true,reducedMotion:'reduce'});
  p.setDefaultTimeout(1800);
  const errors:string[]=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.setContent('<main class="mi-root"><div id="host" style="height:310px;overflow:auto"></div></main>');
  for (const name of ['tokens','views','column','ribbon','excel','journal','editor-extra','interaction']) await p.addStyleTag({path:'styles/'+name+'.css'});
  await p.addScriptTag({content:`
    window.require=()=>new Proxy({},{get:()=>function(){}});
    `+bundle.outputFiles[0].text+`
    const host=document.querySelector('#host'),path='MI/노트/시험.md';
    let bytes, close, past=[], future=[];
    const data={issues:new Map(),journals:new Map(),plans:new Map(),notes:new Map(),
      state:(_,v)=>v,subscribe:()=>()=>{},read:async f=>f===path?bytes:null,remember:async()=>{},
      commit:async (_,writes)=>{past.push(bytes);bytes=writes[0].text;future=[]},
      undo:async()=>{if(past.length){future.push(bytes);bytes=past.pop()}},
      redo:async()=>{if(future.length){past.push(bytes);bytes=future.pop()}}};
    const ctx={data,today:'2026-12-30',selection:{},select(){},refresh(){},open(){},action(){},notify:console.warn,officeEnabled:false};
    async function editor(value,column=false){
      if(close) {await flush();close()}
      past=[];future=[];bytes=value;
      close=await (column?api.mountColumnEditor:api.mountEditor)(host,ctx,path);
    }
    const flush=()=>host.querySelector('.col-root')?api.flushColumnEditor(host):api.flushEditor(host);
  `});
  const press = (key:string)=>p.keyboard.press(key);
  const start = async (value:string,column=false)=>{
    await p.evaluate('editor('+JSON.stringify(value)+','+column+')');
    await p.locator('.le-t').first().click();
    await press('End');
  };
  const disk = async()=>p.evaluate('flush().then(()=>bytes)');
  const rows = p.locator('.le-t');
  await t.test('code edits keep the original fences and language',async()=>{
    await start('above\r\n  ~~~~ js  \r\nlet x\r\n ~~~~~  \r\nbelow',true);
    await press('ArrowDown'); await press('End'); await press('Enter'); await press('Tab');
    await p.keyboard.type('**raw**');
    await press('ArrowDown'); await press('End'); await p.keyboard.type('!');
    assert.equal(await disk(),'above\r\n  ~~~~ js  \r\nlet x\r\n  **raw**\r\n ~~~~~  \r\nbelow!');
  });
  await t.test('typed paragraphs, table separators and inline style switches',async()=>{
    await start('word',true);
    for (const key of ['b','i','u']) {
      await press('Control+'+key); await p.keyboard.type(key); await press('Control+'+key); await p.keyboard.type('.');
    }
    await press('Enter'); await p.keyboard.type(' lead'); await press('Enter'); await p.keyboard.type('| A | B |');
    assert.equal(await disk(),'word**b**.*i*.<u>u</u>.\n lead\n| A | B |');
  });
  await t.test('select all and cut includes edge blocks, undo restores their bytes',async()=>{
    const source = '***\ntext\n~~~\nraw\n~~~\n<div>html</div>';
    await start(source,true);
    await press('Control+a');
    const cut = await p.locator('.le').evaluate(el=>{
      const data = new DataTransfer();
      el.dispatchEvent(new ClipboardEvent('cut',{bubbles:true,clipboardData:data,cancelable:true}));
      return data.getData('text/plain');
    });
    assert.equal(cut,source);
    assert.equal(await disk(),'');
    await press('Control+z');
    assert.equal(await disk(),source);
  });
  await t.test('file drops attach copies and add links in order',async()=>{
    await p.evaluate("data.attach = async (_,name) => 'MI/첨부/'+name");
    await start('body',true);
    await rows.first().evaluate(el=>{
      const dataTransfer = new DataTransfer();
      for (const name of ['file.pdf','notes.txt']) dataTransfer.items.add(new File(['test'],name));
      el.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer}));
    });
    assert.match(String(await disk()),/\[\[MI\/첨부\/file.pdf\]\]\n\[\[MI\/첨부\/notes.txt\]\]/);
  });
  await t.test('undo after two lines removes only the second line',async()=>{
    await start('시작',true);
    await p.keyboard.insertText('유지');
    await press('Enter');
    await p.keyboard.insertText('철회');
    await press('Control+z');
    await p.waitForFunction("bytes !== '시작유지\\n철회'");
    assert.equal(await disk(),'시작유지');
    assert.equal(await p.evaluate(()=>getSelection()?.focusOffset),4);
    await press('Control+Shift+z');
    assert.equal(await disk(),'시작유지\n철회');
    assert.equal(await p.evaluate(()=>getSelection()?.focusOffset),2);
  });
  await t.test('caret tracks held arrows and empty lines under the sticky ribbon',async()=>{
    await start(Array.from({length:55},(_,i)=>'행'+i).join('\n'),true);
    for(let i=0;i<45;i++) await press('ArrowDown');
    await p.evaluate(()=>new Promise(requestAnimationFrame));
    assert.ok(await rows.nth(45).evaluate(el=>el.getBoundingClientRect().bottom < document.querySelector('#host')!.getBoundingClientRect().bottom-25));
    await press('Control+Home');
    await p.evaluate(()=>new Promise(requestAnimationFrame));
    assert.ok(await rows.first().evaluate(el=>el.getBoundingClientRect().top >= document.querySelector('.mi-ribbon')!.getBoundingClientRect().bottom));
  });
  for (const column of [true,false]) await t.test('reopening before a slow save lands shows the saved text · '+(column?'note':'journal'),async()=>{
    await start('처음',column);
    await p.keyboard.insertText(' 나중');
    await p.evaluate(`
      window.fastCommit = data.commit;
      data.commit = async (...args)=>{ await new Promise(r=>setTimeout(r,150)); return fastCommit(...args); };
    `);
    try {
      assert.equal(await p.evaluate('bytes'),'처음');
      await p.evaluate(`(async()=>{ close(); close=await (${column}?api.mountColumnEditor:api.mountEditor)(host,ctx,path); })()`);
      assert.equal(await rows.first().textContent(),'처음 나중');
      assert.equal(await p.locator('.le-conflict:visible').count(),0);
      assert.equal(await p.evaluate('bytes'),'처음 나중');
    } finally { await p.evaluate('data.commit = fastCommit'); }
  });
  await t.test('editing inside a quote keeps its list, task, number and heading markers',async()=>{
    await start(['> - 하나','> - [ ] 둘째','> 1. 셋','> # 제목','> > 겹','> \\- 글자 그대로'].join('\n'),true);
    for (let i=0;i<6;i++) { await rows.nth(i).click(); await press('End'); await p.keyboard.insertText('+'); }
    assert.equal(await disk(),['> - 하나+','> - [ ] 둘째+','> 1. 셋+','> # 제목+','> > 겹+','> \\- 글자 그대로+'].join('\n'));
  });
  await t.test('a save from another pane leaves this caret on its own line',async()=>{
    await start('123.45 nm\n온도 22\n값9.50 nm',true);
    await p.evaluate('window.listeners=[];data.subscribe=f=>{listeners.push(f);return ()=>{}}');
    try {
      await p.evaluate('editor(bytes,true)');
      await rows.nth(2).click();
      await press('Home');
      await press('ArrowRight');
      await p.evaluate("bytes='123.45 nm\\n온도 22\\n새 줄\\n값9.50 nm';listeners.forEach(f=>f(path))");
      await rows.nth(3).waitFor();
      await press('Delete');
      assert.equal(await disk(),'123.45 nm\n온도 22\n새 줄\n값.50 nm');
    } finally { await p.evaluate('data.subscribe=()=>()=>{}'); }
  });
  await t.test('text entered while the caret stayed here without focus is saved',async()=>{
    await start('기준',true);
    await p.evaluate(`
      const main=document.querySelector('main');
      main.tabIndex=-1;
      const range=getSelection().getRangeAt(0).cloneRange();
      main.focus();
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      main.focus();
    `);
    await p.keyboard.insertText(' 추가');
    assert.equal(await disk(),'기준 추가');
  });
  await t.test('journal end has room for two lines below the caret',async()=>{
    await start(Array.from({length:42},(_,i)=>'일지 '+i).join('\n'));
    await p.evaluate(`
      const wrap=document.createElement('section');
      wrap.className='mi-jr';
      host.before(wrap);
      const day=document.createElement('section');
      day.className='jr-day selected';
      wrap.append(day);
      day.append(host);
      host.className='jr-editor';
    `);
    try {
      await rows.last().click();
      await press('Control+End');
      await p.evaluate(()=>new Promise(requestAnimationFrame));
      const {gap,line}=await rows.last().evaluate(el=>({
        gap:document.querySelector('#host')!.getBoundingClientRect().bottom-getSelection()!.getRangeAt(0).getBoundingClientRect().bottom,
        line:parseFloat(getComputedStyle(el).lineHeight),
      }));
      assert.ok(gap>=line*2-1,'gap='+gap+' line='+line);
    } finally {
      await p.evaluate("host.className='';host.closest('.mi-jr').replaceWith(host)");
    }
  });
  await t.test('cell navigation scrolls the editor alone and preserves a two-line margin',async()=>{
    const table = ['| 값 | B |','| --- | --- |',...Array.from({length:50},(_,i)=>'| '+i+' |  |')].join('\n');
    await p.evaluate('editor('+JSON.stringify(table)+',true)');
    const cell = p.locator('tbody textarea').first();
    await cell.click();
    for(let i=0;i<26;i++) await press('ArrowDown');
    await p.evaluate(()=>new Promise(requestAnimationFrame));
    const state = await p.evaluate(()=>{
      const active = document.activeElement!;
      return {tag:active.tagName,outline:getComputedStyle(active).outlineStyle,top:window.scrollY,
        gap:document.querySelector('#host')!.getBoundingClientRect().bottom-active.getBoundingClientRect().bottom};
    });
    assert.equal(state.tag,'TEXTAREA');
    assert.equal(state.outline,'none');
    assert.equal(state.top,0);
    assert.ok(state.gap >= 24);
  });
  await t.test('promotion keeps the editor focused while its content is locked',async()=>{
    await start('합성 둘째');
    await press('Home');
    await press('Shift+ArrowRight');
    await p.evaluate("ctx.createIssue=()=>new Promise(resolve=>window.finishIssue=()=>resolve({id:'T-0001'}))");
    await press('Control+Shift+Enter');
    await p.waitForFunction('!!window.finishIssue');
    const focused = await p.locator('.le').evaluate(el=>el===document.activeElement);
    await p.evaluate('finishIssue()');
    await p.locator('.le[contenteditable=true]').waitFor();
    assert.equal(focused,true);
    assert.equal(await p.evaluate(()=>getSelection()?.toString()),'합');
  });
  await t.test('focusStart before the first paint accepts text without a click',async()=>{
    await p.evaluate("editor('').then(()=>api.focusStart(host))");
    await p.keyboard.insertText('첫 글자');
    assert.equal(await disk(),'첫 글자');
  });
  await t.test('new note buffers native input across modal close and async column mount',async()=>{
    await p.evaluate(`
      window.modal = document.createElement('dialog');
      modal.innerHTML='<input>';
      document.body.append(modal);
      modal.showModal();
      window.firstInput=api.bufferFirstInput(modal.querySelector('input'),console.warn);
    `);
    await p.keyboard.type('early ');
    await p.evaluate("modal.close();firstInput.open(path);api.readyForFirstInput(host,'other.md')");
    await p.keyboard.insertText('한글');
    await p.evaluate("editor('',true)");
    await p.keyboard.type(' after');
    assert.equal(await disk(),'early 한글 after');
    assert.equal(await p.locator('.mi-first-input').count(),0);
  });
  await t.test('focus returned to the opening button is not a user move',async()=>{
    await p.evaluate(`
      window.opener2 = document.body.appendChild(document.createElement('button'));
      opener2.className='workspace-leaf';
      opener2.focus();
      modal.showModal();
      window.firstInput=api.bufferFirstInput(modal.querySelector('input'),console.warn);
      modal.close();
      firstInput.open(path);
    `);
    await p.evaluate("editor('',true)");
    // The empty field keeps the keyboard for the first syllable, then the editor has it.
    assert.equal(await p.evaluate('document.activeElement.matches(".mi-first-input")'),true);
    await p.waitForFunction('host.contains(document.activeElement)',undefined,{timeout:3000});
    await p.evaluate('opener2.remove()');
  });
  await t.test('a late child mount respects focus moved to the navigator',async()=>{
    await p.evaluate(`
      window.navButton = document.body.appendChild(document.createElement('button'));
      navButton.textContent='일지';
      modal.showModal();
      window.firstInput=api.bufferFirstInput(modal.querySelector('input'),console.warn);
      modal.close();
      firstInput.open(path);
    `);
    await p.getByRole('button',{name:'일지',exact:true}).click();
    await p.evaluate("editor('',true)");
    assert.equal(await p.evaluate('document.activeElement === navButton'),true);
    assert.equal(await p.locator('.mi-first-input').count(),0);
    await p.evaluate('navButton.remove()');
  });
  await t.test('a TOC jump keeps its heading active until the user scrolls',async()=>{
    await p.evaluate("host.classList.add('pscroll')");
    try {
      await start(['# 기록','## 배경','본문','### 측정 범위',...Array(35).fill('결과'),'## 다음 단계'].join('\n'),true);
      const rail = p.locator('.mi-toc-rail');
      await rail.getByText('측정 범위').click();
      await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      assert.equal(await rail.locator('[aria-current]').textContent(),'측정 범위');
      await p.evaluate('host.scrollTop = host.scrollHeight');
      await p.waitForFunction("document.querySelector('.mi-toc-rail [aria-current]')?.textContent==='다음 단계'");
    } finally { await p.evaluate("host.classList.remove('pscroll')"); }
  });
  await t.test('copy and paste preserve just the plain tail of mixed formatting in a column',async()=>{
    await start('**굵은 글** 보통 글\n붙일 곳\n<!-- column -->\n둘째 단 글',true);
    for (let i=0;i<4;i++) await press('Shift+ArrowLeft');
    const clipboard = await p.evaluateHandle(()=>{
      const clipboardData = new DataTransfer();
      document.activeElement!.dispatchEvent(new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData}));
      return clipboardData;
    });
    assert.equal(await clipboard.evaluate(data=>data.getData('text/plain')),'보통 글');
    await rows.nth(1).click();
    await press('End');
    await clipboard.evaluate(clipboardData=>document.activeElement!.dispatchEvent(
      new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData})));
    await clipboard.dispose();
    assert.match(String(await disk()),/붙일 곳보통 글/);
  });
  await t.test('paste and commands are independent of adjacent typing',async()=>{
    await start('시험');
    await p.keyboard.type(' a');
    await p.locator('.le').evaluate(el=>{
      const data = new DataTransfer();
      data.setData('text/plain','붙임');
      el.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,clipboardData:data,cancelable:true}));
    });
    await p.keyboard.type('b');
    await press('Control+z'); assert.equal(await disk(),'시험 a붙임');
    await press('Control+z'); assert.equal(await disk(),'시험 a');
    await press('Home'); await press('Shift+End');
    await press('Control+b'); await press('Control+z'); assert.equal(await disk(),'시험 a');
  });
  await t.test('a pause or a long phrase splits typing history',async()=>{
    await start('앞 ');
    await p.keyboard.type('first');
    await p.waitForTimeout(750);
    await p.keyboard.type(' second');
    await press('Control+z'); assert.equal(await disk(),'앞 first');
    await p.keyboard.type(' word'.repeat(10));
    await press('Control+z'); assert.match(String(await disk()),/^앞 first( word){6,8}$/);
  });
  for (const [prefix,kind] of [['[] ','m-todo'],['[ ] ','m-todo'],['# ','k-h1'],['## ','k-h2'],['### ','k-h3'],['> ','k-quote']]) {
    await t.test('typed prefix '+prefix,async()=>{
      await start('시작');
      await press('Enter');
      await p.keyboard.type(prefix);
      assert.equal(await p.locator('.'+kind).count(),1);
      await press('Control+z');
      assert.equal(await rows.last().textContent(),prefix);
    });
  }
  for(const [text,tag] of [['**굵게**','b'],['*기울임*','i'],['`코드`','code'],['~~취소~~','s']]) {
    await t.test('closing mark formats and one undo restores '+text,async()=>{
      await start('앞 ');
      await p.keyboard.type(text);
      assert.equal(await rows.locator(tag).count(),1);
      assert.equal(await disk(),'앞 '+text);
      await press('Control+z');
      assert.equal(await rows.textContent(),'앞 '+text);
    });
  }
  await t.test('divider on Enter and Backspace',async()=>{
    await start('앞');
    await press('Enter'); await p.keyboard.type('---'); await press('Enter');
    assert.equal(await p.locator('.le hr').count(),1);
    await press('Backspace');
    assert.equal(await p.locator('.le hr').count(),0);
    assert.equal(await disk(),'앞\n');
  });
  await t.test('slash and ribbon default to Markdown and keep Excel available',async()=>{
    for(const slash of [true,false]){
      await start('앞 ');
      if(slash){await p.keyboard.insertText('/표');await press('Enter')}
      else {await p.locator('button[data-rp=insert]').click();await p.getByRole('button',{name:'일반 표',exact:true}).click()}
      assert.match(String(await disk()),/\| --- \|/);
      assert.equal(await p.locator('.note-table').count(),1);
    }
  });
  await t.test('editing surface has no focus ring, buttons retain it',async()=>{
    await start('시험');
    await press('ArrowLeft');
    assert.equal(await p.locator('.le').evaluate(el=>getComputedStyle(el).outlineStyle),'none');
    const button=p.locator('.mi-ribbon button:visible').first();
    await button.focus();
    assert.equal(await button.evaluate(el=>getComputedStyle(el).outlineStyle),'solid');
  });
  await t.test('dragging a bullet moves its branch in one step',async()=>{
    const original='- 처음\n- 둘\n  - 자식\n- 끝';
    await start(original);
    const a=(await p.locator('.bul').nth(1).boundingBox())!, b=(await rows.first().boundingBox())!;
    await p.mouse.move(a.x+a.width/2,a.y+a.height/2); await p.mouse.down();
    await p.mouse.move(b.x+5,b.y+2,{steps:6}); await p.mouse.up();
    assert.equal(await disk(),'- 둘\n  - 자식\n- 처음\n- 끝');
    await press('Control+z');
    assert.equal(await disk(),original);
    await press('Alt+ArrowUp');
    assert.equal(await disk(),'- 둘\n  - 자식\n- 처음\n- 끝');
  });
  assert.deepEqual(errors,[]);
});
