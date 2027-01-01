import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import test from 'node:test';
import type { Issue } from '../src/contract';
import { todayCounts } from '../src/core/today';

const local = createRequire(resolve('package.json'));

test('carry-over excludes parents, done and due-only tasks', () => {
  const today = '2026-12-30';
  const issues = new Map<string, Partial<Issue>>();
  for (const id of ['T-0006', 'T-0007']) issues.set(id, { level: 'issue', status: 'todo', planned: '2026-12-29', due: '' });
  issues.set('done', { level: 'issue', status: 'done', planned: today });
  issues.set('deadline', { level: 'issue', status: 'todo', planned: '', due: today });
  issues.set('parent', { level: 'epic', status: 'todo', planned: today });
  const counts = () => todayCounts(issues.values() as Iterable<Issue>, today);
  assert.deepEqual(counts(), { carry: 2, today: 0, tasks: 3, overdue: 0 });
  issues.set('both', { level: 'issue', status: 'doing', planned: today, due: '2026-12-29' });
  assert.deepEqual(counts(), { carry: 2, today: 1, tasks: 4, overdue: 1 });
});

test('date labels use 할 날 and 납기 throughout the UI and guide', () => {
  const files = readdirSync('src', { recursive: true }).map(String)
    .filter(f => /\.[jt]s$/.test(f)).map(f => join('src', f));
  const old = /마감일|하기로 한 날|계획일|오늘 계획|마감 · 납기|계획 \$\{|['"]계획['"]/;
  const stale = [...files, '../README.md'].flatMap(file => readFileSync(file, 'utf8').split('\n')
    .filter(line => old.test(line) && !line.includes("'계획',") && !line.includes("1: '계획'"))
    .map(line => file + ' ' + line.trim()));
  assert.deepEqual(stale, []);
});

test('journal and keyboard navigation in Chromium', async t => {
  const { chromium } = local('playwright') as typeof import('playwright');
  const { build } = local('esbuild') as typeof import('esbuild');
  const bundle = await build({ stdin: { resolveDir: process.cwd(), contents: `
    export { NativeHost } from './src/host';
    export { renderJournal } from './src/views/journal';
    export { counts } from './src/views/statusbar';
    export { renderTasks } from './src/views/tasks';
    export { renderIssues } from './src/views/issues';
    export { keyAction } from './src/editor/keys';
  ` }, bundle: true, globalName: 'api', external: ['obsidian', 'electron', 'node:*', 'mi:sample'], write: false });
  const browser = await chromium.launch({ channel: 'msedge' });
  t.after(() => browser.close());
  const p = await browser.newPage({ offline: true, reducedMotion: 'reduce' });
  p.setDefaultTimeout(3000);
  const errors: string[] = [];
  p.on('pageerror', e => errors.push(e.message));
  await p.setContent('<div role="dialog" popover="manual"></div><div class="mi-root" tabindex="-1" style="height:650px;width:548px"><div id="host"></div></div>');
  for (const name of ['tokens', 'views', 'journal', 'today', 'issues', 'editor-extra', 'excel'])
    await p.addStyleTag({ path: 'styles/' + name + '.css' });
  await p.addScriptTag({ content: `
    crypto.randomUUID ??= () => "fixture";
    class Scope {register(){} unregister(){}}
    window.require = () => new Proxy({Scope}, {get: (obj,key) => obj[key] ?? function(){}});
    ` + bundle.outputFiles[0].text + `
    const root = document.querySelector('.mi-root'), host = root.firstChild;
    const today = '2026-12-30', files = new Map(), journals = new Map(), issues = new Map();
    for (let i = 27; i <= 30; i++) {
      const date = '2026-12-' + i, path = 'MI/일지/2026/' + date + '.md';
      journals.set(date, path);
      files.set(path, '- 부모\\n  - 자식\\n' + '합성 기록\\n'.repeat(18) + '| A | B |\\n| --- | --- |\\n| 1 | 2 |\\n마지막');
    }
    for (let i = 0; i < 320; i++) {
      const id = 'T-' + (1000+i);
      issues.set(id, {id,title:id,level:'issue',priority:'normal',status:'todo',mark:'',due:'',step:'',
        planned:i<2?'2026-12-29':'',requester:'',parent:'',fields:{},path:'MI/이슈/'+id+'.md'});
    }
    const data = {issues, journals, plans:new Map(), notes:new Map(), state:(_,v)=>v, read:async f=>files.get(f)??null,
      subscribe:()=>()=>{}, remember:async()=>{}, commit:async()=>{throw Error('Unexpected write')}};
    const ctx = {today,data,me:'',selection:{},select:v=>ctx.selection=v,notify:console.warn,officeEnabled:false};
    const views = {};
    const workspace = {containerEl:document.body, on(){}, onLayoutReady(){}, iterateRootLeaves(){},
      leftSplit:{collapse(){}},rightSplit:{collapse(){}}};
    const plugin = {app:{workspace,scope:new Scope(),keymap:{pushScope(){},popScope(){}}},
      register(){},registerEvent(){},registerInterval(){},addRibbonIcon(){},
      registerView:(type,make)=>views[type]=make,registerDomEvent:(el,...args)=>el.addEventListener(...args)};
    const native = Object.assign(Object.create(api.NativeHost.prototype),
      {plugin,data,context:ctx,finder:{install(){}},commands:()=>[],options:{settings:()=>({})}});
    native.register();
    const view = views['mi-today']({});
    view.containerEl = root;
    view.mount.root = root;
    workspace.activeLeaf = {view,getRoot:()=>workspace.rootSplit};
    window.context=ctx; root.focus();
    let dispose = api.renderJournal(host,ctx,today);
  ` });
  await t.test('narrowing restores only the tree folded by width',async()=>{
    await p.evaluate("Object.assign(workspace.leftSplit,{collapsed:false,collapse(){this.collapsed=true},expand(){this.collapsed=false}})");
    for(const manual of [false,true]){
      await p.evaluate("workspace.leftSplit.collapsed="+manual);
      for (const width of [725,1440]) {
        await p.setViewportSize({width,height:900});
        await p.evaluate(()=>window.dispatchEvent(new Event('resize')));
        assert.equal(await p.evaluate('workspace.leftSplit.collapsed'),manual || width===725);
      }
    }
  });
  await t.test('two unfinished tasks planned yesterday count as carry-over even without a due date', async () => {
    const testCounts = await p.evaluate(() => (window as any).api.counts((window as any).context));
    assert.deepEqual(testCounts, {carry:2,today:0,tasks:320,overdue:0});
  });
  const selected = p.locator('.jr-days:not(.mi-ghost) .jr-day.selected .le');
  await selected.waitFor();
  await t.test('opening today puts the caret after the last record', async () => {
    assert.ok(await selected.evaluate(el => document.activeElement === el &&
      !!el.lastElementChild?.querySelector('.le-t:empty, .le-t:has(br)')?.contains(getSelection()?.anchorNode ?? null)));
  });
  await t.test('Esc and detached controls restore the active pane without stealing a dialog or another field', async () => {
    await p.keyboard.press('Escape');
    assert.equal(await p.evaluate(() => document.activeElement?.className), 'mi-root');
    assert.deepEqual(await p.evaluate(async () => {
      const root = document.querySelector('.mi-root')!;
      const button = root.appendChild(document.createElement('button'));
      button.focus();
      button.blur();
      await Promise.resolve();
      const blurred = document.activeElement === root;
      button.focus();
      button.remove();
      await Promise.resolve();
      const recovered = document.activeElement === root;
      const dialog = document.body.appendChild(document.createElement('dialog'));
      dialog.showModal();
      (document.activeElement as HTMLElement).blur();
      await Promise.resolve();
      const blocked = document.activeElement !== root;
      dialog.close();
      dialog.remove();
      await Promise.resolve();
      const closed = document.activeElement === root;
      const outside = document.body.appendChild(document.createElement('input'));
      outside.focus();
      root.appendChild(document.createElement('div')).remove();
      await Promise.resolve();
      const preserved = document.activeElement === outside;
      outside.remove();
      return [blurred, recovered, blocked, closed, preserved];
    }), [true, true, true, true, true]);
  });
  await t.test('a click inside HTML keeps keyboard focus in the frame', async () => {
    await p.evaluate(() => {
      const root = document.querySelector<HTMLElement>('.mi-root')!;
      const preview = root.appendChild(document.createElement('div'));
      preview.className = 'mi-html';
      const frame = preview.appendChild(document.createElement('iframe'));
      frame.srcdoc = '<input>';
      root.focus();
    });
    const input = p.frameLocator('.mi-html iframe').locator('input');
    await input.click();
    await p.keyboard.type('abc');
    assert.equal(await input.inputValue(), 'abc');
    await p.locator('.mi-html').evaluate(el => el.remove());
  });
  await t.test('stacked dates and the open task pane never cover one another', async () => {
    await p.locator('.first-past .le').waitFor();
    const gap = () => p.evaluate(() => {
      const bottom = document.querySelector('.jr-day.selected .le')!.getBoundingClientRect().bottom;
      return document.querySelector('.first-past')!.getBoundingClientRect().top - bottom;
    });
    assert.ok(await gap() >= 0, 'past day starts before today ends: ' + await gap());
    for (const width of [360, 548, 740, 1100, 1440]) {
      await p.locator('.mi-root').evaluate((el, width) => { el.style.width = width + 'px'; }, width);
      const intersections = await p.locator('.jr-day:not([hidden])').evaluateAll(async days => {
        await new Promise(requestAnimationFrame);
        const boxes = days.map(day => day.getBoundingClientRect());
        return boxes.some((a, i) => boxes.slice(i+1).some(b => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top));
      });
      assert.equal(intersections, false, 'width ' + width);
    }
    await p.locator('.mi-root').evaluate(el => { el.style.width = '548px'; });
    await selected.locator('[data-editor=fold]').first().click();
    assert.ok(await gap() >= 0);
    await p.locator('[data-jr-todo]').click();
    assert.ok(await p.evaluate(() => document.querySelector('.jr-main')!.getBoundingClientRect().bottom <=
      document.querySelector('.jr-pane')!.getBoundingClientRect().top));
    await p.locator('[data-jr-todo]').click();
  });
  await t.test('journal owns Alt+1 before the editor scope, notes keep marking', async () => {
    await selected.focus();
    assert.deepEqual(await selected.evaluate(target => {
      const action = (target: Element, altKey: boolean) => (window as any).api.keyAction({
        target, key: '1', code: 'Digit1', ctrlKey: !altKey, altKey, shiftKey: false, metaKey: false });
      return [action(target, true), action(target, false), action(document.createElement('div'), true)];
    }), [undefined, 'cycle', 'cycle']);
    await p.keyboard.press('Escape');
    await p.keyboard.press('Alt+2');
    await p.locator('[data-view=week]').waitFor();
    assert.ok(await selected.evaluate(el=>el===document.activeElement && el.contains(getSelection()?.anchorNode ?? null)));
    await p.keyboard.press('Alt+1');
    await p.locator('[data-view=day]').waitFor();
  });
  await t.test('a date change from the editor lands in the new blank line', async () => {
    await selected.focus();
    await p.keyboard.press('Alt+PageDown');
    await p.locator('[data-ref="day:2026-12-31"]').waitFor();
    await selected.waitFor();
    assert.ok(await selected.evaluate(el => el === document.activeElement && el.contains(getSelection()?.anchorNode ?? null)));
  });
  await t.test('an open request does not take focus away from quick input', async () => {
    await p.locator('[data-jr-todo]').click();
    const input = p.locator('#qa');
    await input.focus();
    await p.locator('.mi-jr').evaluate(el => el.dispatchEvent(new CustomEvent('mi-journal-go', {detail:'day:2026-12-30'})));
    await p.locator('[data-ref="day:2026-12-30"]').waitFor();
    assert.ok(await input.evaluate(el => document.activeElement === el));
  });
  await t.test('the journal task list moves selection without rebuilding rows', async () => {
    if (!await p.locator('.jr-pane').isVisible()) await p.locator('[data-jr-todo]').click();
    const rows = p.locator('.jr-pane [data-iss]');
    await rows.first().focus();
    assert.deepEqual(await rows.first().evaluate(row => {
      const observer = new MutationObserver(() => {});
      observer.observe(row.parentElement!, { attributes: true, childList: true, subtree: true });
      row.dispatchEvent(new KeyboardEvent('keydown', { key:'j', bubbles:true, cancelable:true }));
      const changed = new Set(observer.takeRecords().map(record => record.target));
      observer.disconnect();
      return [changed.size, changed.has(row), changed.has(row.nextElementSibling!), document.activeElement === row.nextElementSibling];
    }), [2, true, true, true]);
  });
  for (const [render, container, active] of [
    ['renderTasks', '#tl2', '.ir.sel'], ['renderIssues', '.mi-issues-scroll', 'tr[aria-current=true]'],
  ]) await t.test('moving the selection touches two rows · ' + render, async () => {
    await p.evaluate('dispose(); ctx.selection={}; dispose=api.' + render + '(host,ctx,"")');
    const box = p.locator(container);
    await box.locator('[data-iss], tr[data-issue]').first().waitFor();
    await box.focus();
    await p.keyboard.press('j');
    assert.equal(await box.locator(active).count(), 1);
    for (const key of ['ArrowDown', 'k', 'j', 'ArrowUp']) {
      const result = await box.evaluate((el, { active, key }) => {
        const before = el.querySelector(active)!;
        const observer = new MutationObserver(() => {});
        observer.observe(el, { subtree: true, attributes: true, childList: true });
        el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        const mutations = observer.takeRecords();
        observer.disconnect();
        const after = el.querySelector(active);
        return [before !== after, before.isConnected, new Set(mutations.map(m => m.target)).size,
          mutations.every(m => m.target === before || m.target === after)];
      }, { active, key });
      assert.deepEqual(result, [true, true, 2, true]);
    }
  });
  await t.test('workspace routes keys from the focused MI file only, before the editor handles them',async()=>{
    const results = await p.evaluate(`(() => {
      const field=document.body.appendChild(document.createElement('div'));
      field.contentEditable='true';
      const seen=[];
      let file='MI/노트/합성.pdf';
      plugin.manifest={id:'mi-planner'};
      plugin.app.hotkeyManager={customKeys:{}};
      plugin.app.commands={executeCommandById:id=>{seen.push(id);return true}};
      workspace.activeLeaf={view:{containerEl:field},getRoot:()=>workspace.rootSplit,getViewState:()=>({state:{file}})};
      ctx.action=name=>seen.push(name);
      field.addEventListener('keydown',event=>{if(!event.defaultPrevented)seen.push('native')});
      field.focus();
      const key=options=>field.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,...options}));
      const k={key:'k',code:'KeyK',ctrlKey:true};
      key(k);
      file='MI/노트/합성.md';
      key(k);
      key({...k,isComposing:true});
      key({...k,keyCode:229});
      key({key:'ArrowLeft',altKey:true});
      key({key:'ArrowRight',altKey:true});
      plugin.app.hotkeyManager.customKeys['mi-planner:palette']=[{key:'P',modifiers:['Mod']}];
      key(k);
      plugin.app.hotkeyManager.customKeys={};
      file='일반.md';
      key(k);
      return seen;
    })()`);
    assert.deepEqual(results,['palette','palette','native','native','app:go-back','app:go-forward','native','native']);
  });
  assert.deepEqual(errors, []);
});
