import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { startupRead } from '../src/data/coldIndex';
import { bodyShortcut } from '../src/editor/keys';
import { bottomOverlap } from '../src/util/statusInset';
import type { Data, Write } from '../src/contract';
import { sha256 } from '../src/core/hash';
import { clearSample, insertSample, sampleCount } from '../src/setup/sampleFiles';
import { Store } from '../src/data/store';
import type { App } from 'obsidian';

test('sample cleanup checks ownership, content and the bundled path list, including binary changes', async () => {
  const fixed = 'MI/이슈/T-0001.md', edited = 'MI/노트/N-0001.md', existing = 'MI/일지/기존.md';
  const chart = 'MI/첨부/w03-edge-compare.png';
  const sample = {files:{[fixed]:'합성',[edited]:'기록',[existing]:'기존'},image:btoa('png')};
  const files = new Map([[existing,'기존'],['MI/_설명서.md','내 설명서']]);
  let state:Record<string,string> = {};
  let binary = '';
  const file = {path:chart,stat:{mtime:1,size:3}};
  const app = {vault:{
    getFileByPath:() => file,
    readBinary:async () => new TextEncoder().encode(binary).buffer,
    trash:async (target:unknown,system:boolean) => {
      assert.equal(target,file);
      assert.equal(system,false);
      binary = '';
    },
  }} as unknown as App;
  const store = new Store(app,() => {},{parse:JSON.parse,stringify:JSON.stringify});
  const data = {
    state:() => structuredClone(state),
    remember:async (key:string, value:typeof state) => { if (key === 'sampleFiles') state = structuredClone(value); },
    read:async (path:string) => files.get(path) ?? null,
    resource:() => binary,
    attach:async (blob:Blob) => { binary = await blob.text(); return chart; },
    attachmentMatches:store.attachmentMatches.bind(store),
    trashUnchangedAttachment:store.trashUnchangedAttachment.bind(store),
    commit:async (_label:string,writes:Write[]) => {
      for (const write of writes) {
        if ('text' in write) {
          assert.equal(files.has(write.path),false);
          files.set(write.path,write.text);
        } else {
          assert.ok('trash' in write);
          assert.equal(write.expected,sha256(files.get(write.path)!));
          files.delete(write.path);
        }
      }
    },
  } as unknown as Data;
  await insertSample(data,sample);
  assert.deepEqual(Object.keys(state).sort(),[fixed,edited,chart,'MI/.mi/schema.json'].sort());
  files.set(edited,'수정');
  files.set('MI/개인.md','합성');
  state['MI/개인.md'] = sha256('합성');
  binary = 'new';
  assert.equal(await sampleCount(data,sample),2);
  assert.equal(await clearSample(data,sample,async count => { assert.equal(count,2); return false; }),0);
  assert.equal(files.get(fixed),'합성');
  assert.equal(await clearSample(data,sample),2);
  assert.deepEqual([...files],[[existing,'기존'],['MI/_설명서.md','내 설명서'],[edited,'수정'],['MI/개인.md','합성']]);
  assert.equal(binary,'new');
  assert.equal(await clearSample(data,sample),0);
  binary = '';
  await insertSample(data,sample);
  assert.equal(await clearSample(data,sample),3);
  assert.equal(binary,'');
});

test('BODY fallback handles repeated undo and search, not composition or unrelated keys', () => {
  const key = {ctrlKey:true, metaKey:false, shiftKey:false, altKey:false, key:'z',code:'KeyZ',keyCode:90,isComposing:false};
  assert.equal(bodyShortcut(key),'undo');
  assert.equal(bodyShortcut({...key,shiftKey:true}),'redo');
  assert.equal(bodyShortcut({...key,key:'ㅏ',code:'KeyK'}),'palette');
  for (const mods of [{keyCode:229},{isComposing:true},{ctrlKey:false},{altKey:true},{key:'x',code:'KeyX'}])
    assert.equal(bodyShortcut({...key,...mods}),undefined);
});

test('status inset is the actual intersection, excluding adjacent panes and hidden bars', () => {
  const pane = {left:200, right:700, top:50, bottom:900};
  const bar = {left:650, right:1440, top:874.5, bottom:900};
  assert.equal(bottomOverlap(pane,bar),25.5);
  assert.equal(bottomOverlap({...pane,right:650},bar),0);
  assert.equal(bottomOverlap({...pane,bottom:874.5},bar),0);
  assert.equal(bottomOverlap(pane,{...bar,left:700,right:700}),0);
  assert.equal(bottomOverlap(pane,{...bar,top:900}),0);
});

test('lost startup read resumes once, slow original can still win and late replies are ignored', async () => {
  const calls: string[] = [];
  const read = (ms:number, value:string) => async () => { calls.push(value); await delay(ms); return value; };
  assert.equal(await startupRead(() => new Promise<string>(() => {}),read(1,'retry'),undefined,5),'retry');
  assert.equal(await startupRead(read(30,'slow'),read(60,'late'),undefined,5),'slow');
  assert.equal(await startupRead(read(600,'late-original'),read(1,'fast'),undefined,5),'fast');
  await delay(610);
  assert.deepEqual(calls,['retry','slow','late','late-original','fast']);
  await assert.rejects(startupRead(async () => { throw Error('denied'); },read(1,'unexpected'),undefined,5),/denied/);
  assert.ok(!calls.includes('unexpected'));
});

test('the palette fits the native modal', async t => {
  const load = createRequire(resolve('package.json'));
  const {chromium} = load('playwright') as typeof import('playwright');
  const {build} = load('esbuild') as typeof import('esbuild');
  const browser = await chromium.launch({channel:'msedge'});
  t.after(() => browser.close());
  const p = await browser.newPage({offline:true});
  await p.setContent('<div class="mi-palette"><div class="modal" style="width:558px;overflow:auto"><div class="modal-content" style="width:526px"><div class="mi-root mi-overlay-root"><div class="pal"><input></div></div></div></div></div>');
  for (const path of ['styles/tokens.css','styles/views.css','src/util/host.css']) await p.addStyleTag({path});
  await t.test('no overflow', async () => {
    for (const selector of ['.modal','.modal-content'])
      assert.equal(await p.locator(selector).evaluate(el => el.scrollWidth-el.clientWidth),0);
  });
  await t.test('removed button routes twice, input and open modal retain their own keys', async () => {
    const keys = await build({entryPoints:['src/editor/keys.ts'],bundle:true,platform:'browser',
      external:['node:crypto'],globalName:'keys',write:false});
    await p.addScriptTag({content:keys.outputFiles[0].text});
    await p.evaluate(() => {
      document.body.innerHTML = '<button>완료</button><aside><input></aside><div contenteditable="true">본문</div>';
      const actions:string[] = (window as any).actions = [];
      window.addEventListener('keydown', event => {
        const keys = (window as any).keys;
        if (!keys.canRouteBodyKey(document,event)) return;
        const action = keys.bodyShortcut(event);
        if (action) { actions.push(action); event.preventDefault(); }
      });
      const button = document.querySelector('button')!;
      button.focus();
      button.remove();
    });
    await p.keyboard.press('Control+z');
    await p.keyboard.press('Control+z');
    await p.keyboard.press('Control+k');
    for (const selector of ['aside input','[contenteditable]']) {
      await p.locator(selector).focus();
      await p.keyboard.press('Control+z');
      await p.keyboard.press('Control+k');
    }
    await p.evaluate(() => {
      (document.activeElement as HTMLElement).blur();
      document.body.appendChild(document.createElement('div')).className='modal-container';
    });
    await p.keyboard.press('Control+k');
    assert.deepEqual(await p.evaluate('actions'),['undo','undo','palette']);
  });
  await t.test('only intersecting roots move, including sidebars and narrow note panes', async () => {
    const status = await build({entryPoints:['src/util/statusInset.ts'],bundle:true,platform:'browser',
      globalName:'statusInset',write:false});
    await p.addScriptTag({content:status.outputFiles[0].text});
    await p.evaluate(() => {
      document.body.innerHTML = '<div class="mi-host-content" style="display:flex;position:fixed;inset:0">' +
        ['side','host','insp'].map(id => '<div class="mi-root"><div id="'+id+'"></div></div>').join('') +
        '</div><div class="status-bar" style="position:fixed;right:0;bottom:0;width:20%;height:31px"></div>';
      document.querySelectorAll('.mi-root').forEach(root => (window as any).statusInset.watchStatusInset(root));
    });
    async function check(expected:number[]) {
      await p.waitForFunction(values => Array.from(document.querySelectorAll('.mi-root')).every((root,i) =>
        parseFloat(getComputedStyle(root).paddingBottom) === values[i]),expected,{timeout:2000});
    }
    const bar = p.locator('.status-bar');
    await check([0,0,31]);
    await bar.evaluate(el => {el.style.width='66%'; el.style.height='44px';});
    await check([0,44,44]);
    await p.setViewportSize({width:720,height:800});
    await bar.evaluate(el => el.style.width='100%');
    await check([44,44,44]);
    await bar.evaluate(el => el.style.visibility='hidden');
    await check([0,0,0]);
    await bar.evaluate(el => {el.style.visibility='visible'; el.style.display='none';});
    await check([0,0,0]);
  });
});

test('cleanup prunes only sample-created empty folders, deepest first, never personal files', async () => {
  const path = 'MI/노트/함께/아래/예시.md';
  const other = 'MI/제품/기존/예시.md';
  const sample = {files:{[path]:'예시',[other]:'기존'},image:''};
  const files = new Map<string,string>(), state = new Map<string,unknown>();
  const folders = new Set(['MI','MI/제품','MI/제품/기존','MI/노트']);
  const visited:string[]=[];
  const data = {
    state:(key:string,fallback:unknown)=>state.get(key) ?? fallback,
    remember:async (key:string,value:unknown)=>state.set(key,structuredClone(value)),
    tree:{kind:(p:string)=>folders.has(p)?'folder':undefined},
    read:async (p:string)=>files.get(p)??null, resource:()=> 'existing',
    commit:async (_label:string,writes:Write[])=>{
      for(const w of writes) {
        if ('text' in w) {files.set(w.path,w.text);folders.add('MI/노트/함께');folders.add('MI/노트/함께/아래');}
        else files.delete(w.path);
      }
    },
    trashEmptySampleFolder:async (p:string)=>{
      visited.push(p);
      if([...files.keys(),...folders].some(f=>f.startsWith(p+'/'))) return false;
      return folders.delete(p);
    },
  } as unknown as Data;
  assert.equal(await insertSample(data,sample),4);
  assert.equal(await insertSample(data,sample),0);
  files.set('MI/노트/함께/내 글.md','내 글');
  assert.equal(await clearSample(data,sample),5);
  assert.deepEqual(visited,['MI/노트/함께/아래','MI/노트/함께']);
  assert.ok(folders.has('MI/노트/함께') && folders.has('MI/제품/기존'));
  assert.equal(files.get('MI/노트/함께/내 글.md'),'내 글');
});

test('sample IDs avoid personal IDs and reserved sample IDs across reinsertion and cleanup',async()=>{
  const note='MI/노트/예시.md', other='MI/노트/다음.md', issue='MI/이슈/T-0001.md';
  const sample={image:'',files:{
    [note]:'---\nmi_id: "N-0001"\nmi_issue: "T-0001"\n---\n[[T-0001]]',
    [other]:'---\nmi_id: "N-0002"\n---\n[[N-0001]]',
    [issue]:'---\nmi_id: "T-0001"\n---\n[[N-0001]]',
  }};
  const files=new Map([[issue,'개인 기록']]), state=new Map<string,unknown>();
  const data={
    notes:new Map([['N-0001',{path:'MI/노트/내 글.md'}]]),issues:new Map([['T-0001',{path:issue}]]),
    state:(key:string,fallback:unknown)=>state.get(key) ?? fallback,
    remember:async(key:string,value:unknown)=>state.set(key,structuredClone(value)),
    read:async(p:string)=>files.get(p)??null,resource:()=>'existing',
    commit:async(_label:string,writes:Write[])=>{
      for(const w of writes) if('text' in w) files.set(w.path,w.text); else files.delete(w.path);
    },
    trashEmptySampleFolder:async()=>false,
  } as unknown as Data;
  await insertSample(data,sample);
  assert.match(files.get(note)!,/mi_id: "N-0003"\nmi_issue: "T-0002"\n---\n\[\[T-0002\]\]/);
  assert.match(files.get(other)!,/\[\[N-0003\]\]/);
  assert.match(files.get('MI/이슈/T-0002.md')!,/mi_id: "T-0002"\n---\n\[\[N-0003\]\]/);
  assert.equal(await insertSample(data,sample),0);
  files.set(other,'직접 수정');
  await clearSample(data,sample);
  assert.deepEqual(files,new Map([[issue,'개인 기록'],[other,'직접 수정']]));
});

test('sample dates move to the day it is added and still clean up completely', async () => {
  const sample = {image:'', files:{
    'MI/일지/2026/2026-12-15.md':'mi_id: jr/2026-12-15\n12/22 도착',
    'MI/이슈/T-0501.md':'due: "2026-12-30"\ncreated: "2026-12-15T09:00:00+09:00"',
  }};
  const files = new Map<string,string>(), state = new Map<string,unknown>();
  const data = {
    state:(key:string,fallback:unknown)=>state.get(key) ?? fallback,
    remember:async (key:string,value:unknown)=>state.set(key,structuredClone(value)),
    read:async (p:string)=>files.get(p)??null, resource:()=>'existing',
    commit:async (_label:string,writes:Write[])=>{
      for (const w of writes) if ('text' in w) files.set(w.path,w.text); else files.delete(w.path);
    },
    trashEmptySampleFolder:async ()=>false,
  } as unknown as Data;
  await insertSample(data,sample,'2026-12-31');
  assert.equal(files.get('MI/일지/2026/2026-12-31.md'),'mi_id: jr/2026-12-31\n1/7 도착');
  assert.equal(files.get('MI/이슈/T-0501.md'),'due: "2027-01-15"\ncreated: "2026-12-31T09:00:00+09:00"');
  files.delete('MI/이슈/T-0501.md');
  assert.equal(await insertSample(data,sample,'2027-01-02'),1);
  assert.ok(files.has('MI/일지/2026/2026-12-31.md') && !files.has('MI/일지/2027/2027-01-02.md'));
  await clearSample(data,sample);
  assert.equal(files.size,0);
  await insertSample(data,sample,'2027-01-02');
  assert.ok(files.has('MI/일지/2027/2027-01-02.md'));
});
