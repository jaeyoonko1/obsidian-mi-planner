import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beginGuide, completeStep, readGuide, reopenGuide } from '../src/core/firstFive';
import { GUIDE, SCHEMA } from '../src/core/vaultGuide';

test('only the empty first run starts a guide, ignoring generated helpers and other folders', () => {
  const files = [GUIDE, SCHEMA, 'outside.md'];
  assert.deepEqual(beginGuide(false, undefined, files), { done:[], active:1, folded:false, closed:false });
  assert.equal(beginGuide(true, undefined, files), undefined);
  for (const path of ['MI/일지/2026/2026-12-31.md', 'MI/노트/합성.md', 'MI/이슈/T-0001.md', 'MI/기록.md'])
    assert.equal(beginGuide(false, undefined, [...files, path]), undefined);
});

test('out-of-order progress, selected row, fold and dismissal survive restart with content', () => {
  const first = beginGuide(false, undefined, [])!;
  const linked = completeStep(first, 3);
  assert.deepEqual(linked.done, [3]);
  assert.equal(completeStep(linked, 3), linked);
  const state = { ...linked, active:4 as const, folded:true };
  const saved = readGuide(JSON.parse(JSON.stringify(state)));
  assert.deepEqual(beginGuide(true, saved, ['MI/노트/합성.md']), state);
  const closed = { ...state, closed:true };
  assert.equal(beginGuide(false, closed, []), undefined);
  assert.equal(beginGuide(true, closed, []), undefined);
  assert.deepEqual(reopenGuide(closed), { ...state, folded:false });
  assert.equal(completeStep(closed, 2), closed);
});

test('completion skips checked rows, only manual replay resets a finished guide', () => {
  let state = reopenGuide();
  for (const step of [2, 1, 4, 3, 5] as const) state = completeStep(state, step);
  assert.equal(state.done.length, 5);
  assert.equal(state.active, null);
  assert.deepEqual(beginGuide(true, readGuide(state), []), state);
  assert.deepEqual(reopenGuide(state), reopenGuide());
  assert.equal(readGuide({ done:[1,1,2,3,5], active:0 }), undefined);
  assert.equal(readGuide({ ...state, closed:'false' }), undefined);
});


test('guide preserves the editor, waits for committed text, and follows the main tab', async t => {
  const load = createRequire(resolve('package.json'));
  const { chromium } = load('playwright') as typeof import('playwright');
  const { build } = load('esbuild') as typeof import('esbuild');
  const bundle = await build({ entryPoints:['src/setup/wizard.ts'], bundle:true, platform:'browser',
    external:['obsidian'], globalName:'wizard', write:false });
  const browser = await chromium.launch({channel:'msedge'});
  t.after(() => browser.close());
  const p = await browser.newPage({offline:true, viewport:{width:1040,height:800}});
  p.setDefaultTimeout(3000);
  await p.clock.install();
  await p.setContent('<main data-type="mi-today"><div class="jr-day" data-day="today"><div class="le" contenteditable><div class="le-t"></div></div></div><div class="jr-tools" style="position:fixed;bottom:48px;right:48px"><button data-cmd="promote">할 일로</button></div></main>');
  for (const path of ['tokens','views','ring','guide','interaction']) await p.addStyleTag({path:'styles/'+path+'.css'});
  await p.addScriptTag({content:`
    window.require = () => ({setIcon:()=>{}});
    ${bundle.outputFiles[0].text}
    window.editor = document.querySelector('.le');
    editor.focus();
    window.samples = 0;
    window.guide = new wizard.FirstFive(document, {
      today:'today', data:{issues:new Map(),state:(k,v)=>v}, notify:()=>{}
    }, () => document.querySelector('main'), s => window.saved=s, async()=>samples++);
    guide.show({active:1,done:[],folded:false,closed:false});
  `});
  const panel = p.locator('.mi-guide');
  const progress = panel.locator('[role=status]');
  const count = () => progress.textContent();
  assert.equal(await count(), '0 / 5');
  assert.equal(await p.evaluate('document.activeElement===editor'), true);
  await p.keyboard.press('Escape');
  await panel.locator('[data-step="3"]').click();
  assert.equal(await count(), '0 / 5');
  assert.equal(await p.evaluate('samples'), 0);
  await panel.locator('[data-guide=sample]').click();
  assert.equal(await p.evaluate('samples'), 1);
  await p.evaluate('guide.line(editor,()=>false,true); guide.line(editor,()=>false,false)');
  await p.clock.fastForward(1600);
  assert.equal(await count(), '0 / 5');
  await p.evaluate('guide.line(editor,()=>true,false)');
  await p.clock.fastForward(1200);
  assert.equal(await count(), '0 / 5');
  await p.evaluate("editor.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}))");
  await p.clock.fastForward(1600);
  assert.equal(await count(), '0 / 5');
  await p.evaluate("editor.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true})); guide.line(editor,()=>true,false)");
  await p.clock.fastForward(1550);
  assert.equal(await count(), '1 / 5');
  assert.equal(await p.evaluate('document.activeElement===editor'), true);
  assert.equal(await p.locator('.mi-guide-mark').getAttribute('data-point'), '2');
  const box = (await panel.boundingBox())!;
  assert.equal(box.width,324);
  assert.equal(box.x,20);
  await p.locator('[aria-label="안내 접기"]').click();
  assert.equal(await p.locator('.mi-guide-mark').count(),0);
  assert.equal(await panel.locator('button').count(), 1);
  assert.equal(await p.evaluate('saved.folded'), true);
  await p.emulateMedia({reducedMotion:'reduce'});
  await panel.locator('button').click();
  assert.equal(await p.locator('.mi-guide-mark').evaluate(el => el.getAnimations().length),0);
  await p.evaluate("document.body.classList.add('mi-dragging')");
  assert.deepEqual(await panel.evaluate(el=>[getComputedStyle(el).pointerEvents,getComputedStyle(el).opacity]),['none','0.16']);
  await p.evaluate("document.body.classList.remove('mi-dragging'); guide.complete(2); guide.complete(3); guide.complete(4); guide.complete(5)");
  assert.match(await panel.innerText(),/다 해 보셨어요/);
  await panel.getByText('닫기',{exact:true}).click();
  assert.equal(await p.evaluate('saved.closed'), true);
  assert.equal(await panel.count(),0);
  await p.evaluate('guide.reopen(); guide.line(editor,()=>true,true)');
  assert.equal(await count(), '1 / 5');
  await p.evaluate("document.querySelector('main').dataset.type='markdown'; guide.sync()");
  assert.equal(await panel.isVisible(), false);
  await p.evaluate('guide.dispose()');
  assert.equal(await p.locator('.mi-guide,.mi-guide-mark').count(), 0);
});
