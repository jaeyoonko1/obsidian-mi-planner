import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';
import { ribbonCommands, tableCommands, type RibbonId } from '../src/core/ribbon';
import { styleTable, sumCells, tableState } from '../src/core/ribbonTable';
import { bindRibbon } from '../src/editor/ribbon';
import { barMarkup, barMenus, idleBar, ribbonMarkup, styleButtons } from '../src/editor/ribbonMarkup';
import { serializeExcelTable } from '../src/editor/excel/bridge.js';
import { keyAction, runStructural, caret } from '../src/editor/keys';
import { readDocument, writeDocument } from '../src/core/markdown/serialize';
import { promoteLine } from '../src/editor/ribbonPromote';
import { renderEditorRows } from '../src/editor/lineEditor/rows';
import { foldPlan } from '../src/editor/fold';
import { ColumnSession } from '../src/editor/columnSession';
import { EditorSave, type TableReplay } from '../src/editor/save';
import type { Context, Write } from '../src/contract';
import { assertCurrent } from '../src/data/conflict';

const ids = (markup:string) => [...markup.matchAll(/data-cmd="([^"]+)"/g)].map(m => m[1] as RibbonId);
test('promotion commits the issue and linked journal once, guarded by the unmarked original',async () => {
  const path = 'MI/일지/2026/2026-12-15.md';
  const original = '- 합성 확인 ~내일\r\n- 보존\r\n';
  const row = readDocument(original).rows[0];
  assert.equal(row.type,'line');
  const files = new Map([[path,original]]);
  const undo:Map<string,string>[] = [];
  const ctx = {today:'2026-12-15',data:{
    issues:new Map(), read:async (name:string) => files.get(name) ?? null,
    commit:async (_label:string,writes:Write[]) => {
      undo.push(new Map(files));
      for (const write of writes) {
        assert.ok('text' in write);
        assertCurrent(write.path,write.expected,files.get(write.path) ?? null);
        files.set(write.path,write.text);
      }
    },
  }} as unknown as Context;
  await promoteLine(ctx,path,0,original,row);
  assert.equal(undo.length,1);
  assert.match(files.get(path)!,/^- \[ \] 합성 확인 ~내일 \[\[T-\d+\]\]\r\n- 보존\r\n$/);
  const issue = [...files.keys()].find(k => k.startsWith('MI/이슈/'))!;
  assert.match(files.get(issue)!,/title: "합성 확인"/);
  assert.match(files.get(issue)!,/due: "2026-12-16"/);
  assert.deepEqual(undo.pop(),new Map([[path,original]]));
  await assert.rejects(promoteLine(ctx,path,0,original,row),/다시 선택/);
  assert.equal(undo.length,0);
});
test('every ribbon and native palette command dispatches exactly once, including narrow styles and table popovers', async () => {
  const calls:unknown[][] = [];
  const recorder = new Proxy({} as Parameters<typeof bindRibbon>[0], {
    get:(_,name) => (...args:unknown[]) => { calls.push([name,...args]); },
  });
  const bindings = bindRibbon(recorder);
  // Independent expectations catch a connected button invoking the wrong action.
  const expected = new Map<RibbonId, unknown[]>();
  function check(id:RibbonId, ...action: unknown[]) {
    assert.ok(!expected.has(id), 'duplicate expectation for ' + id);
    expected.set(id, action);
  }
  for (const id of ['collapse','paint','fold','promote','chart','columns','step','wide'] as const) check(id,id);
  for (const id of ['paste','cut','copy'] as const) check(id,'clipboard',id);
  for (const id of ['tools','size','color','highlight','styles','delete','sort'] as const) check(id,'popup',id);
  for (const id of ['smaller','larger','clear','bold','italic','underline','strike'] as const) check(id,'format',id);
  const colors = {default:'', red:'#e5484d', orange:'#e8890c', green:'#2f9e5b', blue:'#3b74e6', purple:'#7b1fa2'};
  for (const [id,color] of Object.entries(colors)) check(id as RibbonId,'format',{color});
  for (const id of ['date','time','link','table','image','code'] as const) check(id,'insert',id);
  for (const id of ['bullet','outdent','indent','h1','h2','h3','star','urgent'] as const) check(id,'structural',id);
  for (const id of ['row-above','row-below','col-left','col-right','left','center','right','merge','wrap','fit',
    'header','sum','graph'] as const) check(id,'table',id);
  for (const density of ['compact','normal','cozy'] as const) check(density,'update',{density});
  for (const appearance of ['system','light','dark'] as const) check(appearance,'update',{appearance});
  check('shortcuts','toggleShortcuts');
  check('undo','history',true);
  check('redo','history',false);
  check('html','child',true);
  check('child','child',false);
  check('body','structural','p');
  check('check','structural','done');
  assert.equal(expected.size,71);
  const all = new Set(ids(ribbonMarkup(false)));
  assert.deepEqual(all, new Set(Object.keys(ribbonCommands)));
  assert.deepEqual(all, new Set(Object.keys(bindings)));
  const home = ribbonMarkup(false).split('data-rp="home">').at(-1)!.split('role="tabpanel"')[0];
  assert.deepEqual(ids(ribbonMarkup(true)),ids(home));
  for (const id of all) {
    calls.length = 0;
    await bindings[id]();
    assert.equal(calls.length,1,id);
    assert.deepEqual(calls[0],expected.get(id),id);
    if (tableCommands.has(id)) assert.deepEqual(calls[0], [id==='delete'||id==='sort'?'popup':'table',id]);
  }
  calls.length = 0;
  bindings.delete('column'); bindings.sort('desc'); bindings.color('#e5484d'); bindings.highlight('');
  bindings.size('18'); bindings.check(); bindings.body(); bindings.normal(); bindings.system();
  assert.deepEqual(calls,[['table','delete','column'],['table','sort','desc'],['format',{color:'#e5484d'}],
    ['format',{highlight:''}],['format',{size:18}],['structural','done'],['structural','p'],
    ['update',{density:'normal'}],['update',{appearance:'system'}]]);
});

test('journal exposes every command, both table types and only undo while idle', () => {
  const bar = barMarkup();
  assert.deepEqual(new Set(ids(bar + styleButtons + Object.values(barMenus).join(''))),new Set(Object.keys(ribbonCommands)));
  assert.deepEqual(new Set(ids(barMenus.grid)),tableCommands);
  assert.deepEqual(ids(barMenus.tables),['table','table']);
  assert.match(barMenus.tables,/일반 표/);
  assert.deepEqual(ids(bar),['bold','italic','underline','strike','highlight','color','outdent','indent','promote','table','undo']);
  const idle = idleBar().match(/<button[^>]*>/g)!;
  assert.equal(idle.length,4);
  assert.deepEqual(idle.filter(b=>!b.includes('disabled')), [idle[3]]);
  assert.match(idle[3],/data-jr-undo/);
});

test('shared journal bar keeps selection, targets the active day and fits the month panel', async t => {
  const load = createRequire(resolve('package.json'));
  const {chromium} = load('playwright') as typeof import('playwright');
  const {build} = load('esbuild') as typeof import('esbuild');
  const bundle = await build({entryPoints:['src/editor/ribbon.ts'],bundle:true,globalName:'ribbon',write:false});
  const browser = await chromium.launch({channel:'msedge'});
  t.after(() => browser.close());
  const page = await browser.newPage({offline:true,reducedMotion:'reduce'});
  page.setDefaultTimeout(2500);
  await page.setContent('<div class="mi-root" data-density="compact"><div class="mi-jr"><div class="jr-tools"></div>'+
    '<div class="jr-tools"></div><article contenteditable>first</article><article contenteditable>second</article>'+
    '<article contenteditable>month</article></div></div>');
  for (const path of ['styles/tokens.css','styles/journal-bar.css','styles/ribbon.css','styles/views.css']) await page.addStyleTag({path});
  await page.addScriptTag({content:bundle.outputFiles[0].text+`
    const hosts = document.querySelectorAll('.jr-tools');
    const state = {};
    const ctx = {data:{state:(k,v)=>state[k] ?? v,remember:async(k,v)=>{state[k]=v}}};
    ribbon.registerRibbon(ctx,()=>({}),async()=>{});
    document.querySelectorAll('article').forEach((root,i) => {
      const host = hosts[Number(i===2)];
      ribbon.mountRibbon(root.parentElement,root,ctx,{
        enabled:()=>true, shortcuts:()=>{}, style:()=>({style:{},pressed:{}}),
        format:op=>root.dataset.op = op, insert:op=>root.dataset.op = op,
      },new AbortController().signal,{host,activate(el){
        for (const child of host.children) child.hidden = child !== el;
      }});
    });
  `});
  const day = page.locator('.jr-tools').first();
  const month = page.locator('.jr-tools').last();
  const editor = page.locator('article').nth(1);
  await editor.selectText();
  assert.equal(await day.locator('button:visible').count(),4);
  await day.getByRole('button',{name:'서식 펼치기'}).click();
  assert.equal(await month.locator('[data-cmd=bold]').isVisible(),true);
  assert.equal(await page.locator('.jr-fmt:not([hidden])').count(),3);
  await day.locator('[data-cmd=bold]:visible').click();
  assert.equal(await editor.getAttribute('data-op'),'bold');
  assert.equal(await page.evaluate(() => getSelection()?.toString()),'second');
  const size = await day.locator('[data-cmd=undo]:visible').evaluate(b => {
    const u = parseFloat(getComputedStyle(b).fontSize) / 14;
    return [b,b.querySelector('svg')!].flatMap(el=>{
      const r=el.getBoundingClientRect();
      return [Math.round(r.width/u), Math.round(r.height/u)];
    });
  });
  assert.deepEqual(size,[32,30,17,17]);
  const row = day.locator('.mi-ribbon:visible');
  for (const [label,op] of [['Excel 표','table'],['일반 표','plain']]) {
    await row.locator('button[data-menu=tables]').click();
    await row.getByRole('button',{name:label,exact:true}).click();
    assert.equal(await editor.getAttribute('data-op'),op);
  }
  const more = row.locator('button[data-cmd=table][data-menu]');
  const initial = await more.boundingBox();
  await editor.evaluate(root => root.insertAdjacentHTML('beforeend',
    '<div class="note-table" contenteditable="false"><div class="note-table-tools">'+
      '<button class="chip" onclick="this.dataset.copied=1">선택 복사</button>'+
      '<button aria-expanded="false" aria-label="표 단축키 보기"></button></div><button>cell</button></div>'));
  await editor.getByText('cell').click();
  await row.getByRole('button',{name:'표 도구',exact:true}).click();
  assert.deepEqual(await more.boundingBox(),initial);
  assert.equal(await row.getByRole('button',{name:'표 단축키 보기'}).isVisible(),true);
  await row.getByRole('button',{name:'선택 복사'}).click();
  assert.equal(await editor.locator('.chip').getAttribute('data-copied'),'1');
  await more.click();
  await row.getByRole('button',{name:'정렬',exact:true}).click();
  assert.ok(await row.getByText('내림차순').isVisible());
  await month.locator('[data-more]').click();
  await month.getByRole('button',{name:'링크',exact:true}).click();
  assert.equal(await page.locator('article').last().getAttribute('data-op'),'link');
  await month.evaluate(host => host.style.width = '230px');
  assert.equal(await month.locator('[data-cmd=bold]').isVisible(),false);
  await month.locator('[data-more]').click();
  await month.locator('.mi-ribbon-pop [data-cmd=bold]').click();
  assert.equal(await page.locator('article').last().getAttribute('data-op'),'bold');
  await month.getByRole('button',{name:'서식 접기'}).click();
  assert.equal(await page.locator('.jr-fmt:not([hidden])').count(),0);

  for (const path of ['styles/ring.css','styles/editor-extra.css']) await page.addStyleTag({path});
  const model = readDocument('- **합성**\n  - 하위\n- [ ] 연결 [[T-0001]]');
  const ctx = {data:{issues:new Map([['T-0001',{status:'doing'}]])}} as unknown as Context;
  const rows = renderEditorRows(ctx,model,foldPlan(model.rows,new Set()),false,true,()=>2);
  await page.locator('.mi-jr').evaluate((el,html)=>{
    el.setAttribute('data-view','week');
    el.insertAdjacentHTML('beforeend','<section class="mi-editor"><div class="le" style="font-size:16px">'+html+'</div></section>');
  },rows);
  const lines = page.locator('section .le');
  assert.deepEqual(await lines.evaluate(el=>{
    const rect = (s:string)=>el.querySelector(s)!.getBoundingClientRect();
    return [rect('.le-t').left-rect('.le-l').left,rect('.le-l').height,rect('.mi-ring').width,
      Number(getComputedStyle(el.querySelector('b')!).fontWeight)].map(Math.round);
  }),[28,24,18,650]);
  await lines.evaluate(el=>el.style.width='calc(var(--jr-u) * 160)');
  assert.deepEqual(await lines.evaluate(el=>{
    const box = el.getBoundingClientRect();
    return [...el.querySelectorAll('.le-t')].map(text =>
      Math.round((text.getBoundingClientRect().x - box.x) / box.width * 160));
  }),[21,34,21]);
});

test('container boundaries use strict less-than at 900 and 720 CSS pixels', () => {
  const css = readFileSync('styles/ribbon.css','utf8');
  const rule = (selector:string) => {
    const body = css.split('@container mi-ribbon').slice(1).find(section => section.includes(selector))!;
    assert.ok(body,selector);
    return Number(/^\s*\(width < (\d+)px\)/.exec(body)![1]);
  };
  const compact = rule('.big .lbl');
  const optional = rule('.grp.opt');
  assert.equal(rule('.stylegrid'),900);
  for (const width of [719,719.9,720,721,899,899.9,900,901,1024,1280,1440]) {
    assert.deepEqual({compact:width<compact, optional:width>=optional},{compact:width<900, optional:width>=720});
  }
});

const sheet = {
  version:1 as const, id:'t1', columns:['a','b'],
  rows:[{id:'header',cells:[{displayText:'항목',value:null},{displayText:'값',value:null}]},
    {id:'first',cells:[null,{displayText:'1,200',value:{type:'number' as const,raw:'1200'}}]},
    {id:'second',cells:[null,{displayText:'-3.5',value:null}]},
    {id:'third',cells:[null,{displayText:'300',value:{type:'text' as const,raw:'300'}}]}],
};
test('table style and merge round-trip with stable IDs, protected data and covered coordinates', () => {
  const area = {r0:1,r1:3,c0:0,c1:0};
  const merged = styleTable(sheet,area,'merge');
  assert.equal(merged.rows[1].cells[0]?.rowSpan,3);
  const wrapped = styleTable(styleTable(styleTable(merged,area,'right'),area,'wrap'),area,'header');
  const state = tableState(wrapped,area);
  assert.ok(state.wrap && state.header && state.right && state.merge);
  assert.equal(wrapped.rows[2].cells[0],null);
  assert.ok(serializeExcelTable(wrapped,'\n'));
  const split = styleTable(wrapped,area,'merge');
  assert.equal(split.rows[1].cells[0]?.rowSpan,undefined);
  assert.deepEqual(split.rows.map(r => r.id),sheet.rows.map(r => r.id));
  assert.throws(() => styleTable(sheet,{...area,c1:1},'merge'),/보존/);
  assert.equal(sheet.rows[1].cells[0],null);
});

test('local table undo then note undo removes the inserted table and both redo steps survive', async () => {
  const path = 'MI/노트/합성.md';
  const initial = '원문\n';
  const inserted = initial + serializeExcelTable(sheet,'\n') + '\n';
  const merged = initial + serializeExcelTable(styleTable(sheet,{r0:1,r1:3,c0:0,c1:0},'merge'),'\n') + '\n';
  let file = initial;
  const session = new ColumnSession({
    notes:new Map(), state:() => null, read:async () => file,
    commit:async (_:string, [write]:Write[]) => {
      assert.ok('text' in write);
      assert.equal(write.expected,file);
      file = write.text;
    },
  } as unknown as Context['data'],path,file,() => {});
  const save = new EditorSave({
    initial, read:async () => file, apply:() => {}, recover:() => {}, status:() => {},
    commit:(expected,text,replay) => session.commit(0,'노트 편집',[{path,expected,text}],replay),
  });
  async function edit(text:string, replay?:TableReplay) {
    save.edit(text,replay);
    assert.equal(await save.flush(),true);
    assert.equal(file,text);
  }
  async function replay(undo:boolean, expected:string) {
    assert.equal(await session.replay(undo),true);
    await save.changedOutside();
    assert.equal(file,expected);
  }
  await edit(inserted);
  await replay(true,initial);
  await replay(false,inserted);
  await edit(merged);
  await edit(inserted,'undo');
  await edit(merged,'redo');
  await edit(inserted,'undo');
  await replay(true,initial);
  assert.equal(session.undoable,false);
  await replay(false,inserted);
  await replay(false,merged);
  // Typing back the previous bytes is an edit, even if a local undo was pending.
  save.edit(inserted,'undo');
  save.edit(merged);
  await edit(inserted);
  await replay(true,merged);
  const wrapped = initial + serializeExcelTable(styleTable(sheet,{r0:1,r1:3,c0:0,c1:0},'wrap'),'\n') + '\n';
  await edit(wrapped);
  save.edit(merged,'undo');
  await edit(inserted,'undo');
  await replay(true,initial);
  await replay(false,inserted);
  await replay(false,merged);
  await replay(false,wrapped);
  session.close();
});

test('sum uses numeric raw values, skips text and totals only the requested rows', () => {
  const area = {r0:1,r1:1,c0:1,c1:1};
  assert.equal(sumCells(sheet,area)[1]?.value?.raw,'1196.5');
  assert.equal(sumCells(sheet,{...area,r0:2,r1:3})[1]?.displayText,'-3.5');
  assert.throws(() => sumCells(sheet,{...area,c0:0,c1:0}),/숫자/);
});

test('shortcut aliases observe IME and preserve existing mark and issue links', () => {
  const event = { key:'8',code:'Digit8',altKey:true,ctrlKey:false,metaKey:false,shiftKey:false,keyCode:56,isComposing:false };
  assert.equal(keyAction(event),'star');
  assert.equal(keyAction({...event,key:'1',code:'Digit1'}),'cycle');
  assert.equal(keyAction({...event,isComposing:true}),undefined);
  assert.equal(keyAction({...event,keyCode:229}),undefined);
  assert.equal(keyAction(event,false),undefined);
  const doc = readDocument('- [ ] 연결 [[T-0001]]');
  runStructural('urgent',doc,caret(0));
  assert.equal(writeDocument(doc),'- [!] 연결 [[T-0001]]');
  runStructural('urgent',doc,caret(0));
  assert.equal(writeDocument(doc),'- [ ] 연결 [[T-0001]]');
});
