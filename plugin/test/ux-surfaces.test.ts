import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';

const load = createRequire(resolve('package.json'));
const { chromium } = load('playwright') as typeof import('playwright');
const { build } = load('esbuild') as typeof import('esbuild');

test('MI desktop controls in offline Chromium', async t => {
  const bundle = await build({
    stdin: { resolveDir: process.cwd(), contents: `
      export { MiSettingTab, readSettings } from './src/settings';
      export { showPageMenu } from './src/views/pageMenu';
      export { ribbonMarkup } from './src/editor/ribbonMarkup';
      export { renderHelp } from './src/ui/shortcutHelp';
      export { placeNotice, placeUndo } from './src/ui/noticeLayout';
      export { renderStatusbar } from './src/views/statusbar';
      export { mountJournalList } from './src/views/journalList';
    ` },
    bundle: true, globalName: 'mi', write: false, platform: 'browser',
    external: ['obsidian','node:*','electron','mi:sample','./eval/evalToday','./todayTasks'],
  });
  const browser = await chromium.launch({channel:'msedge'});
  t.after(() => browser.close());
  const p = await browser.newPage({offline:true, reducedMotion:'reduce', viewport:{width:1366,height:768}});
  p.setDefaultTimeout(3000);
  await p.setContent('<div class="mod-root"><main class="mi-root" style="height:700px"></main></div>');
  for (const name of ['tokens','views','page','ribbon','undo','ring','interaction'])
    await p.addStyleTag({path:'styles/'+name+'.css'});
  await p.addScriptTag({content: `
    const root = document.querySelector('main');
    HTMLElement.prototype.createEl = function(tag,props={}) {
      const el = this.appendChild(document.createElement(tag));
      for (const [key,value] of Object.entries(props.attr || {})) el.setAttribute(key,value);
      if (props.text) el.textContent = props.text;
      if (props.cls) el.className = props.cls;
      return el;
    };
    HTMLElement.prototype.createDiv = function(props){return this.createEl('div',props)};
    HTMLElement.prototype.empty = function(){this.replaceChildren()};
    class Setting {
      constructor(parent) {
        this.settingEl = parent.createDiv({cls:'setting-item'});
        this.descEl = this.settingEl.createDiv();
        this.controlEl = this.settingEl.createDiv();
      }
      setName(name){this.settingEl.dataset.name=name; return this}
      setHeading(){this.settingEl.classList.add('setting-item-heading'); return this}
      setDesc(){return this}
      addText(fn){
        const control = new Proxy({inputEl:this.controlEl.createEl('input')},
          {get:(obj,key)=>obj[key] || (()=>control)});
        fn(control); return this;
      }
      addSlider(fn){return this.addText(fn)}
      addToggle(fn){return this.addText(fn)}
      addButton(fn){return this.addText(fn)}
    }
    window.require = () => new Proxy({Setting, setIcon(){}, getIconIds:()=>[],
      mountStalled(){}, mountTodayTasks:()=>({names(){},focus(){}}),
      PluginSettingTab:class {constructor(app){this.app=app; this.containerEl=document.body.createDiv()}},
    }, {get:(obj,key)=>obj[key] || function(){}});
  ` + bundle.outputFiles[0].text});

  for (const theme of ['Aurora','Graphite']) await t.test('16 one card per settings section · '+theme,async()=>{
    const native = await p.addStyleTag({content:'.setting-item {background:red; border:1px solid}'});
    const style = await p.addStyleTag({path:'../theme/MI '+theme+'/theme.css'});
    const result = await p.evaluate(`(()=>{
      const tab = new mi.MiSettingTab({app:{vault:{adapter:{},getName:()=>''}},manifest:{}},
        {settings:()=>mi.readSettings({}),updates:{},agents:()=>null,conflicts:()=>[],sampleCount:()=>0,usedSample:()=>false});
      tab.display();
      const settings = tab.containerEl;
      const headings = [...settings.querySelectorAll('.setting-item-heading')];
      const result = headings.map(el=>[el.dataset.name,getComputedStyle(el).borderTopWidth,
        getComputedStyle(el).backgroundColor,!!el.nextElementSibling?.matches('.setting-items:has(> .setting-item)')]);
      result.push(settings.querySelectorAll('.setting-item:not(.setting-item-heading):not(.setting-items *)').length);
      settings.remove();
      return result;
    })()`);
    await style.evaluate(el=>el.remove());
    await native.evaluate(el=>el.remove());
    assert.deepEqual(result,[...['시작','화면','편집','이슈와 일지','자료와 업데이트'].map(name=>
      [name,'0px','rgba(0, 0, 0, 0)',true]),0]);
  });

  await t.test('25 ribbon hint has no footer rule',async()=>{
    await p.evaluate(`root.innerHTML='<div class="mi-ribbon">'+mi.ribbonMarkup(false)+'</div><div class="hint">키</div>'`);
    assert.deepEqual(await p.locator('.rtabs span').filter({hasText:'다음 입력'}).evaluateAll(els=>
      els.map(el=>getComputedStyle(el).borderTopWidth)),['0px']);
    assert.equal(await p.locator('main > .hint').evaluate(el=>getComputedStyle(el).borderTopWidth),'1px');
  });
  await t.test('26 F2 overlays just the row and starts at the label',async()=>{
    const geometry = await p.evaluate(`(()=>{
      root.innerHTML='<button data-node="MI/노트/합성.md" style="height:24px;width:220px"><span class="lb">합성</span></button>';
      const row=root.firstChild;
      row.focus();
      mi.showPageMenu({data:{notes:new Map()}},row.dataset.node,new KeyboardEvent('keydown',{key:'F2'}),row);
      const field=document.activeElement, rect=field.getBoundingClientRect(), label=row.firstChild.getBoundingClientRect();
      return [rect.top-row.getBoundingClientRect().top,rect.height,rect.left+parseFloat(getComputedStyle(field).paddingLeft)-label.left];
    })()`);
    await p.keyboard.press('Escape');
    assert.deepEqual(geometry,[0,24,0]);
  });
  await t.test('27 shortcut help starts with this view, separates keys and preserves advice',async()=>{
    await p.evaluate(`root.innerHTML='<aside class="mi-shortcut-help"></aside>';mi.renderHelp(root.firstChild,'tasks')`);
    assert.equal(await p.locator('h3').first().textContent(),'할 일과 이슈');
    const row=p.locator('li').first();
    assert.equal(await row.locator('kbd').textContent(),'T');
    assert.ok(await row.evaluate(el=>el.firstElementChild!.getBoundingClientRect().right<=el.lastElementChild!.getBoundingClientRect().left));
    await p.locator('aside input').fill('고급 애니메이션');
    assert.equal(await p.locator('li:visible').count(),1);
    assert.equal(await p.locator('li:visible kbd').count(),0);
  });
  await t.test('30 undo and ordinary notice clear the bottom entry even with focus elsewhere',async()=>{
    assert.equal(await p.evaluate(`(()=>{
      root.innerHTML='<button>완료</button><div data-structure-inline style="position:fixed;bottom:24px;height:64px;width:100%"><div data-inline-add><input></div></div>';
      root.firstChild.focus();
      const toast=root.createDiv({cls:'toast show'}); toast.textContent='되돌리기';
      mi.placeUndo(toast);
      mi.placeNotice(document.body.createDiv({cls:'notice',text:'안내'}));
      const stack=document.querySelector('.mi-notices');
      const clear=stack.getBoundingClientRect().bottom<=toast.getBoundingClientRect().top &&
        toast.getBoundingClientRect().bottom<=root.querySelector('[data-structure-inline]').getBoundingClientRect().top;
      stack.remove();toast.remove();return clear;
    })()`),true);
  });
  await t.test('32 no orphan separator when the status bar wraps before density',async()=>{
    const label = await p.evaluate(`(()=>{
      const bar=document.body.createDiv({cls:'mi-root mi-status'});
      mi.renderStatusbar(bar,{data:{state:(_,v)=>v,issues:new Map([['T-1',{level:'issue',status:'todo',due:'2026-12-30'}]])},today:'2026-12-31'},'compact','저장됨');
      const button=bar.querySelector('button');
      return button.previousElementSibling.textContent;
    })()`);
    assert.equal(label,'지남 1');
  });
  await t.test('journal setup uses shared rings without losing the stage and formats next Lot',async()=>{
    await p.evaluate(`(()=>{
      root.innerHTML='<div class="jr-list-head"></div><div class="jr-list"></div>';
      const ctx={me:'나',today:'2026-12-31',data:{subscribe:()=>()=>{},plans:new Map([['P',{id:'P',plan:'합성'}]]),
        steps:async()=>[{id:'S',name:'합성',stage:3,kind:'mi',owner:'나',next_lot:'2027-01-03'}]}};
      mi.mountJournalList({view:root,head:root.firstChild,list:root.lastChild,ctx,signal:new AbortController().signal,
        report:e=>{throw e}});
    })()`);
    const step=p.locator('.today-step');
    assert.equal(await step.locator('.today-when').textContent(),'1/3 · D-3');
    assert.equal(await step.locator('.mi-ring').getAttribute('data-stage'),'3');
  });
});

test('32 native command names retain MI and all four ribbon icons are MI-specific',()=>{
  const host=readFileSync('src/host.ts','utf8');
  assert.match(host,/item.name = .MI: /);
  const icons=[...host.matchAll(/plugin.addRibbonIcon\('([^']+)'/g)].map(m=>m[1]);
  assert.equal(new Set(icons).size,4);
  assert.ok(icons.every(id=>id.startsWith('mi-')));
});

test('13 note actions name the actual operation',()=>{
  const menu=readFileSync('src/views/pageMenu.ts','utf8');
  const nav=readFileSync('src/views/navigator.ts','utf8');
  assert.ok(nav.includes("section('boards','구조')"));
  assert.ok(nav.includes('title="다른 형식으로 만들기…"'));
  assert.ok(readFileSync('src/views/journalList.ts','utf8').includes('aria-label="이슈 추가 (N)"'));
  for (const name of ['이름 바꾸기','휴지통으로 옮기기','다른 형식으로 만들기…'])
    assert.ok(menu.includes("'"+name+"'"),name);
});
