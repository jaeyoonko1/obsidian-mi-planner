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
    export * from './src/editor/newNoteFocus';
    export { journalInput } from './src/editor/lineEditor/journalInput';
    export { fieldDraft } from './src/data/plans';
  `},platform:'browser',bundle:true,external:['obsidian','electron','node:*','mi:sample'],globalName:'api',write:false});
  script = `window.require=()=>new Proxy({realpathSync:{native(){}},promises:{},promisify:f=>f},{get:(o,k)=>o[k]||function(){}});` + result.outputFiles[0].text;
  browser = await chromium.launch(process.env.MI_BROWSER ? {executablePath:process.env.MI_BROWSER} : {channel:'msedge'});
});
after(()=>browser?.close());

const scenario = (name: string, run: (p: Page) => Promise<void>) => test(name, async t => {
  const p = await browser.newPage({offline:true});
  t.after(()=>p.close());
  p.setDefaultTimeout(3500);
  await p.setContent(`<div class="modal-container" id="one"><input id="title1"></div>
    <div class="modal-container" id="two"><input id="title2"></div>
    <div class="workspace-leaf"><div class="mi-root"><div class="le" id="editor" contenteditable="true"></div></div></div><div id="day"></div>`);
  await p.addScriptTag({content:script});
  await p.evaluate(`
    window.records=null; window.files=[]; window.notes=[]; window.broken=false;
    window.app={loadLocalStorage:()=>structuredClone(records),saveLocalStorage:(_,v)=>{records=structuredClone(v)}};
    window.ctx={data:{drafts:{pendingField:()=>()=>{}}},notify(){}};
    window.body=(input,name)=>api.bufferFirstInput(input,text=>notes.push(text),api.fieldDraft(document,ctx,'MI/노트',name,'newNoteBody',''),
      async(path,text)=>{ if (broken) throw Error('쓰기 실패'); files.push(path+'|'+text); });
    // Obsidian keeps the keyboard inside an open modal: a focus outside comes back to its first control a moment later.
    window.modal=()=>{ title2.value='둘째'; title2.focus();
      document.addEventListener('focusin',event=>{ if (!two.contains(event.target)) setTimeout(()=>title2.focus(),0); }); };
  `);
  await run(p);
});

scenario('앞 새 노트의 상자가 남아 있어도 다음 새 노트의 첫 글자가 제자리에 들어간다', async p => {
  await p.evaluate(`window.first=body(title1,'첫째')`);
  await p.keyboard.insertText('본문');
  await p.evaluate(`one.style.display='none'; void first.open('MI/노트/첫째.md'); modal(); window.second=body(title2,'둘째')`);
  await p.waitForTimeout(50);
  await p.keyboard.type('abcd');
  assert.equal(await p.inputValue('#title2'),'둘째');
  assert.equal(await p.evaluate(`two.querySelector('textarea')?.value ?? document.activeElement.value`),'abcd');
  assert.deepEqual(await p.evaluate('files'),['MI/노트/첫째.md|본문']);
  assert.equal(await p.locator('textarea').count(),1);
});
scenario('앞 새 노트가 아직 만들어지는 중이면 만들어진 뒤 본문을 넣고 커서를 가져가지 않는다', async p => {
  await p.evaluate(`window.first=body(title1,'첫째')`);
  await p.keyboard.insertText('본문');
  await p.evaluate(`modal(); window.second=body(title2,'둘째')`);
  await p.waitForTimeout(50);
  await p.keyboard.type('ab');
  assert.equal(await p.evaluate(`first.open('MI/노트/첫째.md')`),false);
  await p.waitForTimeout(50);
  await p.keyboard.type('cd');
  assert.equal(await p.inputValue('#title2'),'둘째');
  assert.equal(await p.evaluate(`document.activeElement.value`),'abcd');
  assert.deepEqual(await p.evaluate('files'),['MI/노트/첫째.md|본문']);
});
scenario('본문을 파일에 넣지 못해도 다른 편집기에서 치던 커서를 가져가지 않는다', async p => {
  await p.evaluate(`broken=true; window.first=body(title1,'첫째'); void first.open('MI/노트/첫째.md')`);
  await p.keyboard.insertText('본문');
  await p.click('#editor');
  await p.keyboard.type('ab');
  await p.waitForFunction(`document.querySelector('.mi-first-recovery')?.readOnly`);
  await p.keyboard.type('cd');
  assert.equal(await p.textContent('#editor'),'abcd');
  assert.equal(await p.inputValue('.mi-first-recovery'),'본문');
});
scenario('일지가 늦게 열려도 다른 편집기에서 치던 커서를 가져가지 않는다', async p => {
  await p.evaluate(`window.deliver=api.journalInput(day,{data:{},notify:text=>notes.push(text)},'MI/일지/2026/2026-12-15.md')`);
  await p.keyboard.insertText('일지 글');
  await p.click('#editor');
  await p.keyboard.type('ab');
  await p.evaluate(`deliver(()=>true)`);
  await p.keyboard.type('cd');
  assert.equal(await p.textContent('#editor'),'abcd');
  assert.equal(await p.inputValue('.mi-first-recovery'),'일지 글');
});
scenario('대조: 다른 곳에서 치고 있지 않으면 복사할 상자에 커서를 둔다', async p => {
  await p.evaluate(`window.first=body(title1,'첫째')`);
  await p.keyboard.insertText('본문');
  await p.evaluate('first.failed()');
  assert.equal(await p.evaluate(`document.activeElement.className`),'mi-first-recovery mi-root');
});
