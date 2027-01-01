import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';

const load = createRequire(resolve('package.json'));

test('screen switches retain task rows, focused controls and icon instances', async t => {
  const { chromium } = load('playwright') as typeof import('playwright');
  const { build } = load('esbuild') as typeof import('esbuild');
  const bundle = await build({ stdin: { resolveDir: process.cwd(), contents: `
    export { renderTasks } from './src/views/tasks';
    export { renderInspector } from './src/views/inspector';
    export { workspaceYaml } from './src/data/document';
    export { bindInline, addRow } from './src/views/issueInline';
    export { renderStructure } from './src/views/structure';
    export { DEFAULT_LEVELS } from './src/core/structure/definitions';
    export { drawDayTasks } from './src/views/journalDayTasks';
    export { watchStatusInset } from './src/util/statusInset';
    export { setMiIcon } from './src/ui/icons';
  ` }, bundle: true, write: false, globalName: 'api', external: ['obsidian', 'node:*', 'electron'] });
  const browser = await chromium.launch({ channel: 'msedge' });
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true });
  await page.setContent('<main class="mi-root"><div id="host"></div></main>');
  await page.addStyleTag({ path: 'styles/calendar-extra.css' });
  await page.addStyleTag({ content: '.mi-root { --mi-row:30px } #tl2 { height:300px; overflow:auto } .ir { height:30px }' });
  await page.addScriptTag({ content: `
    let calls = 0;
    function require() { return new Proxy({ parseYaml:JSON.parse, isDeepStrictEqual:(a,b)=>JSON.stringify(a)===JSON.stringify(b), setIcon(el, id) {
      calls++; el.innerHTML = '<svg class="' + id + '"></svg>';
    } }, { get: (obj, key) => obj[key] ?? function(){} }); }
    ${bundle.outputFiles[0].text}
    const makeIssues = length => new Map(Array.from({length}, (_, i) => {
      const id = 'T-' + (1000+i);
      return [id,{id,title:id,level:'issue',priority:'normal',status:'todo',mark:'',due:'',step:'',planned:'',requester:''}];
    }));
    const issues = makeIssues(179);
    const data = {issues, plans:new Map(), state:(_,v)=>v, subscribe:()=>()=>{}, read:async()=>null, remember:async()=>{}};
    const ctx = {data, today:'2026-12-30', selection:{}, select:v=>ctx.selection=v, levels:()=>api.DEFAULT_LEVELS};
    let dispose = api.renderTasks(document.querySelector('#host'),ctx,'');
  ` });
  await t.test('inset changes leave the viewport intact and all titles findable', async () => {
    const result = await page.evaluate(async () => {
      const list = document.querySelector<HTMLElement>('#tl2')!;
      list.scrollTop = 600;
      const button = list.querySelector<HTMLButtonElement>('[data-iss="T-1021"] .tt')!;
      button.focus({preventScroll:true});
      document.querySelector<HTMLElement>('main')!.style.setProperty('--mi-status-inset', '18px');
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return [button.isConnected, document.activeElement === button, list.scrollTop, list.querySelectorAll('.tt').length];
    });
    assert.deepEqual(result, [true,true,600,179]);
    const last = page.locator('#tl2 .ir').last();
    assert.equal(await last.evaluate(el => getComputedStyle(el).contentVisibility), 'auto');
    await page.emulateMedia({ media: 'print' });
    assert.equal(await last.evaluate(el => getComputedStyle(el).contentVisibility), 'visible');
    await page.emulateMedia({ media: 'screen' });
  });
  await t.test('inline validation can overflow a row while editing', async () => {
    const visibility = await page.locator('#tl2 .ir').first().evaluate(row => {
      const editor = document.createElement('span');
      editor.dataset.inlineEditor = '';
      row.append(editor);
      const value = getComputedStyle(row).contentVisibility;
      editor.remove();
      return value;
    });
    assert.equal(visibility, 'visible');
  });
  await t.test('the same leaf restores the last key and scroll after another view selects a different issue', async () => {
    const list = page.locator('#tl2');
    await list.focus();
    for (let i=0; i<35; i++) await page.keyboard.press('j');
    const top = await list.evaluate(el => el.scrollTop);
    assert.ok(top > 0);
    assert.equal(await list.locator('.ir.sel').getAttribute('data-iss'), 'T-1034');
    await page.evaluate(`(() => {
      dispose();
      ctx.select({issue:'T-1012'});
      dispose = api.renderTasks(document.querySelector('#host'),ctx,'');
    })()`);
    assert.equal(await list.locator('.ir.sel').getAttribute('data-iss'), 'T-1034');
    assert.equal(await list.evaluate(el => el.scrollTop), top);
    assert.equal(await page.evaluate('ctx.selection.issue'), 'T-1034');
  });
  await t.test('an optional field is a draft before the title is entered', async () => {
    await page.evaluate(`(() => {
      const footer = document.body.appendChild(document.createElement('footer'));
      footer.innerHTML = api.addRow('추가',{});
      api.bindInline(footer,ctx,{},new AbortController().signal);
    })()`);
    const footer = page.locator('footer');
    await footer.locator('[data-inline-open]').click();
    await footer.locator('[data-inline-option=assignee]').click();
    const assignee = footer.locator('input[data-inline-input=assignee]');
    await assignee.fill('합성 담당');
    await assignee.blur();
    assert.equal(await assignee.inputValue(), '합성 담당');
    await footer.locator('[data-inline-option=due]').click();
    assert.ok(await footer.locator('input[type=date]').isVisible());
    await page.keyboard.press('Escape');
    assert.ok(await footer.locator('[data-inline-open]').isVisible());
  });
  await t.test('a short month scrolls in its parent without squeezing the weekday header', async () => {
    await page.addStyleTag({path:'styles/month.css'});
    const result = await page.evaluate(() => {
      const month = document.createElement('section');
      month.className = 'mi-month';
      month.style.cssText = 'width:710px;height:330px;--jr-u:1px;--mi-month-weeks:5;--mi-month-days:7';
      month.innerHTML = '<div class="mo"><div class="mog across"><div class="wd" style="--d:0">월</div></div></div>';
      document.querySelector('main')!.append(month);
      const grid = month.querySelector('.mog')!, header = grid.firstElementChild!;
      const sizes = [grid.scrollWidth <= grid.clientWidth, grid.scrollHeight <= grid.clientHeight,
        header.clientHeight >= header.scrollHeight, grid.parentElement!.scrollHeight > grid.parentElement!.clientHeight];
      month.remove();
      return sizes;
    });
    assert.deepEqual(result, [true,true,true,true]);
  });
  await t.test('zero-height tab does not replace the scrolled window of a large list', async () => {
    await page.evaluate(`(() => {
      dispose();
      data.issues = makeIssues(320);
      data.state = (key,value)=>key==='structureView'?{otherFolded:false}:value;
      dispose = api.renderTasks(document.querySelector('#host'),ctx,'');
    })()`);
    const result = await page.evaluate(async () => {
      const list = document.querySelector<HTMLElement>('#tl2')!;
      const settle = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      list.scrollTop = 3000;
      await settle();
      const row = list.querySelector('[data-iss="T-1101"]')!;
      const count = list.querySelectorAll('.ir').length;
      list.hidden = true;
      await settle();
      list.hidden = false;
      await settle();
      return [count, row.isConnected, list.scrollTop, list.querySelectorAll('.ir').length];
    });
    assert.deepEqual(result, [22,true,3000,22]);
  });
  await t.test('large Structure mounts only a visible window and retains it while hidden', async () => {
    await page.addStyleTag({ content: '.st { height:300px; overflow:auto } .str { height:30px } .mi-structure { --mi-srh:30px }' });
    await page.evaluate(`(() => {
      dispose();
      data.issues = makeIssues(320);
      const host = document.querySelector('#host');
      host.hidden = true;
      dispose = api.renderStructure(host,ctx,'');
    })()`);
    const result = await page.evaluate(async () => {
      const host = document.querySelector<HTMLElement>('#host')!;
      const settle = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await settle();
      const empty = !host.querySelector('.str');
      host.hidden = false;
      await settle();
      const first = host.querySelector<HTMLElement>('.str')!;
      const count = host.querySelectorAll('.str').length;
      host.hidden = true;
      await settle();
      host.hidden = false;
      await settle();
      return [empty, count > 10 && count < 30, first.dataset.issue, first === host.querySelector('.str')];
    });
    assert.deepEqual(result, [true,true,'T-1000',true]);
  });
  await t.test('one template per icon and size, independently mutable copies', async () => {
    const result = await page.evaluate(`(() => {
      const a = document.createElement('span'), b = document.createElement('span'), start = calls;
      api.setMiIcon(a,'wave','xs');
      const original = a.firstChild;
      api.setMiIcon(a,'wave','xs');
      api.setMiIcon(b,'wave','xs');
      const same = original === a.firstChild && original !== b.firstChild;
      api.setMiIcon(b,'box','s');
      return [same, calls-start, !!a.querySelector('.lucide-activity.xs'), !!b.querySelector('.lucide-box.s')];
    })()`);
    assert.deepEqual(result, [true,2,true,true]);
  });
  for (const order of ['before','after','unchanged']) {
    await t.test('inspector read failure with rename '+order, async () => {
      const result = await page.evaluate(`(async () => {
        const host = document.body.appendChild(document.createElement('aside'));
        const id='T-1000', path='MI/이슈/old.md', next='MI/이슈/new.md';
        const items = new Map([[id,{...issues.get(id),path,fields:{},labels:[]}]]);
        api.workspaceYaml.set(items,{parse:JSON.parse,stringify:JSON.stringify});
        let notify, fail;
        const reads=[];
        const model = {...data, issues:items, notes:new Map(), journals:new Map(), listBoardIds:async()=>[],
          subscribe:callback=>{notify=callback;return ()=>{}},
          read:async f=>{
            if (f!==path && f!==next) return null;
            reads.push(f);
            if (reads.length===1) return new Promise((_,reject)=>fail=reject);
            return ['---',JSON.stringify({mi_type:'issue',mi_id:id}),'---',''].join(String.fromCharCode(10));
          }};
        const disposeInspector=api.renderInspector(host,{...ctx,data:model,selection:{issue:id},notify:console.warn},'');
        const rename=()=>{
          items.set(id,{...items.get(id),path:next,title:'renamed'});
          notify(next);
        };
        const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
        if ('${order}'==='before') rename();
        fail(new Error('ENOENT'));
        await frame();
        const alert=()=>host.querySelector('[role=alert]')?.textContent;
        const initial=alert();
        if ('${order}'==='after') rename();
        if ('${order}'==='unchanged') notify(path);
        await frame();
        // The memo editor also reads the issue after the inspector renders.
        const paths=reads.filter((path,index)=>index===0 || path!==next || reads[index-1]!==next);
        const result=[initial,alert(),host.querySelector('[data-input=title]')?.value,paths];
        disposeInspector();
        host.remove();
        return result;
      })()`);
      const old='MI/이슈/old.md';
      assert.deepEqual(result,order==='unchanged' ? ['ENOENT','ENOENT',undefined,[old]] :
        [order==='after' ? 'ENOENT' : undefined,undefined,'renamed',[old,'MI/이슈/new.md']]);
    });
  }
  async function issuePanel(nextLot = '', status = 'todo') {
    await page.evaluate(`(() => {
      const host = document.body.appendChild(document.createElement('aside'));
      host.id = 'issue-test';
      const items = makeIssues(4), id = 'T-1000', path = id+'.md';
      for (const item of items.values()) Object.assign(item,{parent:id,order:item.id==='T-1001'?2:1,fields:{},labels:[]});
      Object.assign(items.get(id),{parent:'',path,step:'S-1',status:'${status}'});
      api.workspaceYaml.set(items,{parse:JSON.parse,stringify:JSON.stringify});
      const model = {...data, issues:items, notes:new Map(), journals:new Map([['2026-12-30','journal']]),
        plans:new Map([['P',{id:'P'}]]), steps:async()=>[{id:'S-1',name:'검사',next_lot:'${nextLot}'}],
        listBoardIds:async()=>[], read:async f=>f==='journal' ? '- [*] A [[T-1000]]\\n- B [[T-1000]]' :
          f===path ? ['---',JSON.stringify({mi_type:'issue',mi_id:id}),'---',''].join(String.fromCharCode(10)) : null};
      const cleanup = api.renderInspector(host,{...ctx,data:model,selection:{issue:id},notify:console.warn},'');
      window.reindex = () => {
        const first = items.get('T-1002');
        items.delete(first.id);
        items.set(first.id,{...first,due:'2027-01-01'});
        host.dispatchEvent(new Event('mi-inline-idle'));
      };
      window.closeTestPanel = () => { cleanup(); host.remove(); };
    })()`);
    const panel = page.locator('#issue-test');
    await panel.locator('.mi-child-row').first().waitFor({timeout:2000});
    return panel;
  }
  await t.test('inline refresh preserves mi_order and id after reindexing', async () => {
    const panel = await issuePanel();
    try {
      const ids = () => panel.locator('.mi-child-row [data-action=issue]').allTextContents();
      const expected = ['T-1002','T-1003','T-1001'];
      assert.deepEqual(await ids(), expected);
      await page.evaluate('reindex()');
      assert.deepEqual(await ids(), expected);
    } finally { await page.evaluate('closeTestPanel()'); }
  });
  await t.test('issue lists both mentions from the same journal', async () => {
    const panel = await issuePanel();
    try { assert.match(await panel.locator('[data-section=journal]').innerText(), /A[\s\S]*B/); }
    finally { await page.evaluate('closeTestPanel()'); }
  });
  for (const [date, label, tone, status] of [
    ['2027-01-02','1/2 · D-3',''], ['2027-01-01','1/1 · D-2','soon'], ['2026-12-30','오늘','today'],
    ['2026-12-29','1일 지남','over'], ['2026-12-29','','','done'],
  ]) await t.test('next Lot '+date+' '+(status ?? 'todo'), async () => {
    const panel = await issuePanel(date,status);
    try {
      const detail = panel.locator('[data-action=step] small');
      assert.equal(await detail.textContent(), '검사'+(label ? ' · '+label : ''));
      assert.deepEqual(await detail.locator('.mi-date:is(.over,.soon,.today)').evaluateAll(nodes => nodes.map(n=>[n.classList.item(2),n.textContent])),
        tone ? [[tone,label]] : []);
    } finally { await page.evaluate('closeTestPanel()'); }
  });
  await t.test('inspector keeps sequential labels, guards child shortcuts and queues mark toggles', async () => {
    await page.evaluate(`(() => {
      const host = document.body.appendChild(document.createElement('aside'));
      const id='T-1000', path=id+'.md';
      const items = new Map([[id,{...issues.get(id),path,fields:{},labels:[],assignee:''}]]);
      api.workspaceYaml.set(items,{parse:JSON.parse,stringify:JSON.stringify});
      const model = {...data, issues:items, notes:new Map(), journals:new Map(), listBoardIds:async()=>[],
        read:async f=>f===path ? ['---',JSON.stringify({mi_type:'issue',mi_id:id,labels:items.get(id).labels,mark:items.get(id).mark,assignee:items.get(id).assignee}),'---',''].join(String.fromCharCode(10)) : null};
      window.savedMarks = [];
      window.savedNames = [];
      items.set('T-1001',{...items.get(id),id:'T-1001',assignee:'합성 담당'});
      items.set('T-1002',{...items.get(id),id:'T-1002',assignee:'다른 이름'});
      api.renderInspector(host,{...ctx,data:model,selection:{issue:id},notify:console.warn,
        patchIssue:async (key,change)=>{
          if ('mark' in change) window.savedMarks.push(change.mark);
          if ('assignee' in change) window.savedNames.push(change.assignee);
          Object.assign(items.get(key),change);
        }},'');
    })()`);
    const inspector = page.locator('.mi-native-inspector');
    for (const label of ['검토','대기']) {
      await inspector.locator('[data-action=open-label]').click({timeout:2000});
      await page.keyboard.insertText(label);
      await page.keyboard.press('Enter');
      assert.equal(await inspector.locator('dialog[open]').count(), 0);
      assert.ok(await inspector.getByRole('button',{name:label+' 라벨 제거'}).isVisible());
    }
    await inspector.getByRole('button',{name:'검토 라벨 제거'}).click();
    assert.equal(await inspector.locator('[data-action=remove-label]').count(),1);
    assert.ok(await inspector.getByRole('button',{name:'대기 라벨 제거'}).isVisible());
    const more = inspector.locator('[data-panel-open=more]');
    const child = inspector.locator('[data-inline-add] [data-inline-input=title]');
    await more.press('Shift+n');
    await more.dispatchEvent('keydown', { key:'ㅜ', code:'KeyN', isComposing:true });
    assert.ok(await child.isHidden());
    await more.dispatchEvent('keydown', { key:'ㅜ', code:'KeyN' });
    assert.ok(await child.evaluate(input => input === document.activeElement));
    await child.press('Escape');
    const star = inspector.locator('[data-field=mark][data-value=star]');
    await star.evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
    await page.waitForSelector('.mi-native-inspector[aria-busy=true]', { state:'detached', timeout:2000 });
    assert.deepEqual(await page.evaluate('window.savedMarks'), ['star', '']);
    const open = inspector.locator('[data-panel-open=assignee]');
    const pop = inspector.locator('[data-panel-pop=assignee]');
    const input = pop.locator('input');
    await open.click();
    assert.ok(await input.evaluate(el=>el===document.activeElement));
    await input.evaluate((el:HTMLInputElement)=>{
      el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
      el.value='합성';
      el.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true}));
      el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,isComposing:true}));
      el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));
    });
    assert.equal(await pop.getByText('다른 이름',{exact:true}).isVisible(),false);
    assert.ok(await pop.getByText('합성 담당',{exact:true}).isVisible());
    await input.press('Escape');
    assert.ok(await pop.isHidden());
    assert.deepEqual(await page.evaluate('window.savedNames'),[]);
    await open.click();
    await input.fill('합');
    await pop.getByText('합성 담당',{exact:true}).click();
    await page.waitForSelector('.mi-native-inspector[aria-busy=true]', {state:'detached'});
    assert.deepEqual(await page.evaluate('window.savedNames'),['합성 담당']);
    await open.click();
    await input.fill('새 이름');
    await pop.locator('[data-value="새 이름"]').click();
    await page.waitForSelector('.mi-native-inspector[aria-busy=true]', {state:'detached'});
    assert.deepEqual(await page.evaluate('window.savedNames'),['합성 담당','새 이름']);
  });
  await t.test('weekly task refresh preserves identical buttons and removes linked tasks', async () => {
    const result = await page.evaluate(`(() => {
      const host = document.createElement('div');
      const item = {...issues.get('T-1000'), planned:ctx.today};
      const draw = (...linked) => api.drawDayTasks(host, ctx, ctx.today, new Set(linked), [item]);
      draw();
      const first = host.querySelector('button');
      draw();
      const kept = first !== null && first === host.querySelector('button');
      item.title = 'changed';
      draw();
      const changed = host.textContent.includes('changed');
      draw(item.id);
      return [kept,changed,host.hidden,host.childElementCount];
    })()`);
    assert.deepEqual(result, [true,true,true,0]);
  });
  await t.test('a new tab starts with the last measured inset in its own split', async () => {
    const result = await page.evaluate(`(async () => {
      const bar = document.body.appendChild(document.createElement('div'));
      bar.className = 'status-bar';
      bar.style.cssText = 'position:fixed;inset:auto 0 0;height:28px';
      const group = () => {
        const el = document.body.appendChild(document.createElement('div'));
        el.className = 'workspace-tab-container';
        return el;
      };
      const tabs = group();
      const add = home => {
        const el = home.appendChild(document.createElement('div'));
        el.style.cssText = 'position:fixed;inset:0';
        const stop = api.watchStatusInset(el);
        return {stop, el, inset:()=>el.style.getPropertyValue('--mi-status-inset')};
      };
      const first = add(tabs);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      first.el.hidden = true;
      const second = add(tabs), other = add(group());
      const initial = [first.inset(),second.inset(),other.inset()];
      bar.style.height = '10px';
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const after = [first.inset(),second.inset(),other.inset()];
      for (const item of [first,second,other]) item.stop();
      return [...initial,...after];
    })()`);
    assert.deepEqual(result, ['28px','28px','','28px','10px','10px']);
  });
});
