// 새 노트를 떠난 뒤 커서와 화면. plugin/test/에 넣는다. 73aa5ac0에서 5건 중 3건 실패(첫 건과 마지막 건은 대조).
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
    export { fieldDraft } from './src/data/plans';
  `},platform:'browser',bundle:true,external:['obsidian','electron','node:*','mi:sample'],globalName:'api',write:false});
  script = `window.require=()=>new Proxy({Scope:class{register(){}},realpathSync:{native(){}},promises:{},promisify:f=>f},{get:(o,k)=>o[k]||function(){}});` + result.outputFiles[0].text;
  browser = await chromium.launch(process.env.MI_BROWSER ? {executablePath:process.env.MI_BROWSER} : {channel:'msedge'});
});
after(()=>browser?.close());

const scenario = (name: string, run: (p: Page) => Promise<void>) => test(name, async t => {
  const p = await browser.newPage({offline:true});
  t.after(()=>p.close());
  p.setDefaultTimeout(3500);
  await p.setContent(`<div class="workspace-leaf"><button id="tree" class="tr">다른 노트</button></div>
    <div class="workspace-leaf"><div class="mi-root" id="other"><div class="le" id="editor" contenteditable="true"></div></div></div>
    <div class="workspace-leaf" id="leaf"><section class="mi-note"><input id="title"><div data-editor-host></div></section></div>`);
  await p.addScriptTag({content:script});
  await p.evaluate(`
    window.records=null; window.files=[];
    window.app={loadLocalStorage:()=>structuredClone(records),saveLocalStorage:(_,v)=>{records=structuredClone(v)}};
    window.ctx={data:{drafts:{pendingField:()=>()=>{}}},notify(){}};
    window.body=()=>api.bufferFirstInput(title,()=>{},api.fieldDraft(document,ctx,'MI/노트/새 노트.md','N-1','newNoteBody',''),async(path,text)=>{files.push(path+'|'+text)});
    window.first=()=>api.bufferTitle(document,()=>{},api.fieldDraft(document,ctx,'MI/노트','t','newNoteText',''),async(title,body)=>{files.push(title+'|'+body)});
  `);
  await run(p);
});
const active = (p: Page) => p.evaluate('document.activeElement.id');

scenario('대조: 떠나지 않으면 이름을 바꾼 뒤에도 본문 칸에 이어 친다', async p => {
  await p.evaluate('window.buffer=body()');
  await p.keyboard.insertText('본');
  await p.evaluate(`void buffer.open('MI/노트/제목.md')`);
  await p.keyboard.insertText('문');
  assert.equal(await p.inputValue('textarea.mi-first-input'),'본문');
});
scenario('이름을 바꾸는 중에 다른 노트에서 치고 있으면 커서를 빼앗지 않는다', async p => {
  await p.evaluate('window.buffer=body()');
  await p.keyboard.insertText('본문');
  await p.click('#tree');
  await p.click('#editor');
  await p.keyboard.type('ab');
  await p.evaluate(`void buffer.open('MI/노트/제목.md')`);
  await p.waitForTimeout(100);
  await p.keyboard.type('cd');
  assert.equal(await active(p),'editor');
  assert.equal(await p.textContent('#editor'),'abcd');
  assert.deepEqual(await p.evaluate('files'),['MI/노트/제목.md|본문']);
});
scenario('새 노트가 만들어지기 전에 떠났으면 앞으로 띄우지 않고 제목과 본문을 파일에 쓴다', async p => {
  await p.evaluate('window.typed=first()');
  await p.keyboard.insertText('제목');
  await p.keyboard.press('Enter');
  await p.keyboard.insertText('본문');
  await p.click('#editor');
  assert.equal(await p.evaluate(`typed.made('MI/노트/새 노트.md','N-1')`),false);
  await p.waitForTimeout(50);
  assert.deepEqual(await p.evaluate('files'),['제목|본문']);
  assert.equal(await p.locator('textarea').count(),0);
  assert.equal(await p.evaluate('records'),null);
  assert.equal(await active(p),'editor');
});
scenario('대화 상자로 만든 노트도 떠났으면 앞으로 띄우지 않는다', async p => {
  await p.evaluate('window.buffer=body()');
  await p.keyboard.insertText('본문');
  await p.click('#editor');
  assert.equal(await p.evaluate(`buffer.open('MI/노트/제목.md')`),false);
});
scenario('대조: 커서가 칸에 있으면 새 노트를 띄운다', async p => {
  await p.evaluate('window.typed=first()');
  await p.keyboard.insertText('제목');
  assert.notEqual(await p.evaluate(`typed.made('MI/노트/새 노트.md','N-1')`),false);
  assert.equal(await p.inputValue('textarea.mi-first-input'),'제목');
});
