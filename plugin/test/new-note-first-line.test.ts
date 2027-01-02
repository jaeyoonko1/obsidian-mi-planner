// Typed name, Enter and body before the new note opens. Written with the cloud tester's cases.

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

// 노트 화면의 제목 칸은 note.ts처럼 Enter를 받으면 본문 칸(초안 포함)을 연다.
async function start(p: Page) {
  p.setDefaultTimeout(3500);
  await p.setContent('<main class="mi-root"><button id="tree">다른 노트</button><div id="leaf" class="mi-root" tabindex="-1"></div></main>');
  await p.addScriptTag({content:script});
  await p.evaluate(`
    window.records=null; window.notices=[];
    window.app={loadLocalStorage:()=>structuredClone(records),saveLocalStorage:(_,v)=>{records=structuredClone(v)}};
    window.ctx={data:{drafts:{pendingField:()=>()=>{}}},notify:s=>notices.push(s)};
    window.openNote=()=>{
      leaf.innerHTML='<section class="mi-note"><input id="title"><div data-editor-host></div></section>';
      const input=leaf.querySelector('input');
      input.addEventListener('keydown',e=>{ if(e.key!=='Enter') return; e.preventDefault();
        api.bufferFirstInput(input,s=>notices.push(s),api.fieldDraft(document,ctx,'MI/노트/새 노트.md','N-1','newNoteBody','')); });
      return input;
    };
    api.bufferTitle(document,s=>notices.push(s),api.fieldDraft(document,ctx,'MI/노트','t','newNoteText',''),async(title,body)=>{files.push(title+'|'+body)}); window.files=[];
  `);
}
const type = async (p: Page, body: string) => {
  await p.keyboard.insertText('회의록');
  await p.keyboard.press('Enter');
  await p.keyboard.insertText(body);
};
// 본문은 글 칸이나 파일 가운데 꼭 한 곳에 있다. 초안은 세지 않는다.
const fields = (p: Page) => p.evaluate(`[...document.querySelectorAll('textarea')].map(x=>x.value).filter(x=>x.includes('첫 줄')).length`) as Promise<number>;
const written = (p: Page) => p.evaluate(`files.filter(x=>x.split('|')[1].includes('첫 줄')).length`) as Promise<number>;
const once = async (p: Page) => assert.equal(await fields(p) + await written(p),1);
const inField = async (p: Page) => assert.equal(await fields(p),1);
// 조합이 끝난 글자는 다음 글자가 이어지는지 40 ms를 본 뒤에 제목 칸으로 간다.
const opened = async (p: Page) => {
  await p.waitForFunction("document.querySelector('#title').value || files.length",undefined,{timeout:1000}).catch(()=>{});
  assert.equal(await p.inputValue('#title'),'회의록');
};

const scenario = (name: string, run: (p: Page) => Promise<void>) => test(name, async t => {
  const p = await browser.newPage({offline:true});
  t.after(()=>p.close());
  await start(p);
  await run(p);
});

scenario('대조: 커서가 그대로면 먼저 친 본문이 본문 칸으로 간다', async p => {
  await type(p,'첫 줄');
  await p.evaluate('api.adoptTitle(openNote())');
  await opened(p).catch(async error=>{ if (!(await p.evaluate('files.length'))) throw error; });
  await inField(p);
});
scenario('노트가 열리기 전에 트리의 다른 곳을 눌러도 먼저 친 본문이 남는다', async p => {
  await type(p,'첫 줄');
  await p.click('#tree');
  await p.evaluate('api.adoptTitle(openNote())');
  await opened(p).catch(async error=>{ if (!(await p.evaluate('files.length'))) throw error; });
  await once(p);
});
scenario('조합 중에 열리는 노트가 커서를 가져가도 먼저 친 본문이 남는다', async p => {
  await type(p,'첫 ');
  const c = await p.context().newCDPSession(p);
  await c.send('Input.imeSetComposition',{text:'줄',selectionStart:1,selectionEnd:1});
  // note.ts: 제목 칸이 준비되고, 이어서 잎의 바탕이 커서를 받는다.
  await p.evaluate('api.adoptTitle(openNote()); leaf.focus()');
  await p.waitForTimeout(100);
  await opened(p).catch(async error=>{ if (!(await p.evaluate('files.length'))) throw error; });
  await once(p);
});
scenario('조합 중에 다른 곳을 눌러도 먼저 친 본문이 남는다', async p => {
  await type(p,'첫 ');
  const c = await p.context().newCDPSession(p);
  await c.send('Input.imeSetComposition',{text:'줄',selectionStart:1,selectionEnd:1});
  await p.evaluate('api.adoptTitle(openNote())');
  await p.click('#tree');
  await p.waitForTimeout(100);
  await opened(p).catch(async error=>{ if (!(await p.evaluate('files.length'))) throw error; });
  await once(p);
});
scenario('대조: 조합을 마친 뒤 열리면 본문이 남는다', async p => {
  await type(p,'첫 ');
  const c = await p.context().newCDPSession(p);
  await c.send('Input.imeSetComposition',{text:'줄',selectionStart:1,selectionEnd:1});
  await c.send('Input.insertText',{text:'줄'});
  await p.evaluate('api.adoptTitle(openNote())');
  await opened(p).catch(async error=>{ if (!(await p.evaluate('files.length'))) throw error; });
  await inField(p);
});
