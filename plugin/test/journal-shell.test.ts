import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';

const load = createRequire(resolve('package.json'));
const { chromium } = load('playwright') as typeof import('playwright');
const { build } = load('esbuild') as typeof import('esbuild');

test('journal shell keeps the selected date, controls and calendar geometry across scales', async t => {
  const bundle = await build({
    stdin: { contents: `
      export {placeUndo} from './src/ui/noticeLayout';
      export {miNotice} from './src/ui/notice';
      export {mountTodayTasks} from './src/views/todayTasks';
      export {renderJournal} from './src/views/journal';
      export {barMarkup} from './src/editor/ribbonMarkup';
    `, resolveDir: process.cwd() },
    external: ['obsidian', 'node:*', '../editor/LineEditor', './journalList', '../ui/tones', '../actions', './statusbar'],
    bundle: true, globalName: 'mi', write: false,
  });
  const browser = await chromium.launch({ channel: 'msedge' });
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true, viewport: { width: 1366, height: 900 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(3500);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setContent('<body class="theme-light" style="margin:0"><div class="mi-root" style="height:100vh;margin-left:260px;width:auto"><div id="host"></div></div>');
  for (const name of ['tokens','today','editor-extra','journal-bar','journal','month','ribbon','ring','undo','views'])
    await page.addStyleTag({ path: 'styles/' + name + '.css' });
  await page.addScriptTag({ content: `
    window.require = () => ({
      Notice: class {
        constructor(content) {
          const doc = window.activeWindow?.document ?? document;
          this.containerEl = doc.body.appendChild(doc.createElement('div'));
          this.containerEl.className = 'notice';
          this.messageEl = this.containerEl.appendChild(document.createElement('div'));
          this.messageEl.className = 'notice-message';
          this.messageEl.append(content);
        }
      },
      setIcon(){}, Modal: class {}, issueTone:()=>0, loadTones:async()=>{},
      listContext:ctx=>ctx, mountJournalList:()=>({refresh(){}}), editorBookmark(){}, flushEditor:async host=>{
        if (host.dataset.committed !== undefined) window.flushed = host.dataset.committed;
        return true;
      },
      async mountEditor(editor,ctx,path,view,unused,bar){
        editor.innerHTML='<div class="le" contenteditable="true"><div class="le-l"><div class="le-t">첫 줄</div></div></div>';
        bar.host.innerHTML='<div class="mi-ribbon jr-ribbon">'+mi.barMarkup()+'</div>';
        return ()=>{};
      }
    });
    ` + bundle.outputFiles[0].text + `
    const issues = new Map(['2026-12-30','2027-01-01'].map((due,i)=>['T-000'+i,{
      id:'T-000'+i,planned:'2026-12-31',due,status:'todo',title:'합성 '+i
    }]));
    issues.set('T-0002', {id:'T-0002',planned:'2026-12-31',due:'2027-01-02',status:'done',title:'합성 완료'});
    const ctx = {today:'2027-01-03',selection:{},notify:msg=>{throw Error(msg)},
      async patchIssue(id,fields) {
        Object.assign(issues.get(id),fields);
        document.querySelector('.mi-jr').dispatchEvent(new CustomEvent('mi-journal-refresh'));
      },data:{
      state:(k,v)=>v, subscribe:()=>()=>{}, journals:new Map(), issues,
      read:async()=>'- [*] 첫 기록 [[T-0012]]\\n- 둘째 기록\\n- 셋째 기록\\n- 넷째 기록'
    }};
    mi.renderJournal(document.querySelector('#host'),ctx,'week:2026-12-28');
  ` });
  const view = page.locator('.mi-jr');
  const select = async (mode: string) => {
    await page.locator('[data-jr-view=' + mode + ']').click();
    await page.locator('.mi-jr[data-view=' + mode + ']').waitFor();
  };
  // Native composition can run a microtask checkpoint between capture and target listeners.
  const editor = view.locator('.jr-day.selected .le');
  await editor.focus();
  await editor.evaluate(el => {
    const host = el.closest<HTMLElement>('.jr-editor')!;
    host.dataset.committed = '';
    el.addEventListener('compositionend', event => {
      queueMicrotask(() => { host.dataset.committed = (event as CompositionEvent).data; });
    }, {once:true});
  });
  const session = await page.context().newCDPSession(page);
  await session.send('Input.imeSetComposition', {text:'한글',selectionStart:2,selectionEnd:2});
  await view.locator('[data-jr-view=day]').dispatchEvent('click');
  assert.equal(await view.getAttribute('data-view'), 'week');
  await session.send('Input.insertText', {text:'한글'});
  await page.locator('.mi-jr[data-view=day]').waitFor();
  assert.equal(await page.evaluate(() => (window as any).flushed), '한글');
  await session.detach();
  await select('week');
  await view.locator('.jr-sheet.mi-ghost').first().waitFor({state:'detached'});
  const x = () => page.locator('.jr-seg').evaluate(el => el.getBoundingClientRect().x);
  await t.test('opening week focuses the selected editor',async()=>{
    assert.ok(await editor.evaluate(el=>el===document.activeElement));
  });
  const initial = await x();
  await page.locator('.jr-fmt').evaluateAll(nodes => nodes.forEach(n => n.removeAttribute('hidden')));
  assert.equal(await x(), initial);
  assert.ok(await page.locator('.jr-day:not(.selected)').evaluateAll(cols => cols.length === 6 && cols.every(c => c.clientWidth >= 110)));
  await t.test('24 five equal weekdays fit beside the open pane whatever is written',async()=>{
    const ends = await page.locator('.jr-days:not(.mi-ghost)').evaluate(el=>{
      const cols=[...el.querySelectorAll<HTMLElement>('.jr-day')];
      cols.forEach((col,i)=>col.classList.toggle('empty-day',i%2>0));
      const box=el.getBoundingClientRect(), rects=cols.map(col=>col.getBoundingClientRect());
      return {right:box.right, friday:rects[4].right, widths:rects.map(r=>r.width)};
    });
    assert.ok(await page.locator('.jr-days:not(.mi-ghost)').evaluate(el=>el.scrollWidth<=el.clientWidth+1),JSON.stringify(ends));
    assert.ok(ends.friday<=ends.right+1,JSON.stringify(ends));
    assert.ok(Math.max(...ends.widths)/Math.min(...ends.widths)<=1.15,JSON.stringify(ends));
  });
  await t.test('seven days stack with the pane, keep the caret visible and cross day boundaries',async()=>{
    const sheet = view.locator('.jr-days:not(.mi-ghost)');
    const direction = () => sheet.evaluate(el => getComputedStyle(el).flexDirection);
    const resize = async (width:number) => {
      await page.locator('.mi-root').evaluate((el,w)=>{el.style.width=w+'px'},width);
      await page.evaluate(()=>new Promise<void>(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
    };
    assert.equal(await direction(),'row');
    await resize(840);
    assert.equal(await direction(),'row');
    assert.ok(await sheet.locator('.jr-day:not(.selected) .le').evaluateAll(els=>els.length===6 && els.every(el=>el.clientWidth>=96)));
    await sheet.locator('[data-day="2027-01-03"] .le').focus();
    await resize(766);
    assert.equal(await direction(),'column');
    assert.ok(await editor.evaluate(el=>el.clientWidth>600 && el.getBoundingClientRect().bottom<=el.closest('.jr-days')!.getBoundingClientRect().bottom+1));
    await editor.press('Home');
    await page.keyboard.press('ArrowUp');
    assert.equal(await editor.evaluate(el=>el.closest<HTMLElement>('[data-day]')!.dataset.day),'2027-01-02');
    await page.keyboard.press('ArrowDown');
    assert.ok(await editor.evaluate(el=>el===document.activeElement && el.closest<HTMLElement>('[data-day]')!.dataset.day==='2027-01-03'));
    assert.ok(await sheet.locator('[data-jr-check] [data-status=done]').count());
    const task=sheet.locator('[data-iss="T-0001"]');
    const mark=task.locator('[data-jr-check]');
    await mark.click();
    await mark.locator('[data-status=done]').waitFor();
    await mark.click();
    await mark.locator('[data-status=todo]').waitFor();
    for (const date of ['2027-01-01','2026-12-31']) {
      const destination=sheet.locator('[data-day="'+date+'"]');
      await task.dragTo(destination.locator('.jr-day-head'));
      await destination.locator('[data-iss="T-0001"]').waitFor();
    }
  });
  await t.test('a linked journal title drags its issue without moving the editable text',async()=>{
    const row=page.locator('.jr-day[data-day="2026-12-31"] .le-l').first();
    await row.evaluate(el=>{
      el.insertAdjacentHTML('beforeend','<button class="tchip" contenteditable="false" draggable="true" data-issue="T-0000">T-0000</button>');
      document.addEventListener('dragstart',event=>{
        (window as any).dragIssue=event.dataTransfer?.getData('application/x-mi-issue');
        event.preventDefault();
      },{once:true});
    });
    const line=row.locator('.le-t');
    const before=await line.textContent();
    await line.dragTo(page.locator('.jr-day[data-day="2027-01-01"] .jr-day-head'));
    assert.equal(await page.evaluate(()=>(window as any).dragIssue),'T-0000');
    assert.equal(await line.textContent(),before);
    await page.locator('.jr-day[data-day="2026-12-28"] .le').focus();
    await page.locator('.mi-root').evaluate(el=>el.style.width='auto');
  });
  await select('month');
  assert.equal(await x(), initial);
  await t.test('23 short month uses the height above the measured status inset',async()=>{
    await page.setViewportSize({width:1366,height:768});
    await page.evaluate(()=>{
      // The real workspace has a collapsed right dock.
      const root=document.querySelector('.mi-root')!;
      const shell=document.body.appendChild(document.createElement('div'));
      shell.className='mod-root';
      root.before(shell);
      shell.append(root);
      const dock=document.body.appendChild(document.createElement('div'));
      dock.className='mod-right-split is-sidedock-collapsed';
    });
    const last = page.locator('.jr-month:not(.mi-ghost) .mog .c').last();
    const gap=await last.evaluate(el=>el.closest('.jr-month')!.getBoundingClientRect().bottom-el.getBoundingClientRect().bottom);
    await page.setViewportSize({width:1366,height:900});
    assert.ok(gap>=0 && gap<=14, String(gap));
  });
  assert.equal(await view.getAttribute('data-ref'), 'month:2026-12-28');
  await select('week');
  await page.locator('.jr-days:not(.mi-ghost) [data-day="2027-01-01"] .le-t').click();
  await select('month');
  assert.equal(await view.getAttribute('data-ref'), 'month:2027-01-01');
  assert.equal(await page.locator('.jr-head h1').textContent(), '1월 2027년');
  for (const day of ['2026-12-28','2026-12-31','2027-01-03']) {
    const cell = page.locator('.jr-month:not(.mi-ghost) .mog [data-day="' + day + '"]');
    await cell.locator('[data-day-open]').click();
    const panel = page.locator('[data-day-panel]');
    await panel.waitFor();
    await page.evaluate(() => document.getAnimations().forEach(a => a.finish()));
    if (day==='2026-12-31') await t.test('month keeps the shared ring and formats deadlines without changing editable dates',async()=>{
      const task=panel.locator('[data-iss="T-0001"]');
      assert.equal(await task.locator('.mi-ring').getAttribute('data-status'),'todo');
      const due=task.locator('[data-inline-field=due]');
      assert.equal(await due.getAttribute('data-inline-value'),'2027-01-01');
      assert.equal(await due.textContent(),'2일 지남');
      assert.equal(await panel.locator('[data-iss="T-0002"] [data-inline-field=due]').textContent(),'1/2');
    });
    const a = (await cell.boundingBox())!, b = (await panel.boundingBox())!;
    assert.ok(b.width >= 280 && b.width <= a.width * 3 + 2);
    assert.ok(Math.abs(b.width - Math.round(b.width / a.width) * a.width) < 2);
    assert.ok(b.x + b.width <= a.x || b.x >= a.x + a.width);
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'detached' });
  }
  const adjacent = page.locator('.jr-month:not(.mi-ghost) .mog [data-day="2026-12-28"] [data-day-open]');
  await adjacent.focus();
  await page.locator('[data-jr-nav=prev]').click();
  await page.locator('.jr-head h1').getByText('2026년').waitFor();
  assert.equal(await page.locator('.jr-head h1').textContent(), '12월 2026년');
  assert.ok(await adjacent.evaluate(el => el === document.activeElement));
  const date = page.locator('.jr-month:not(.mi-ghost) .mog [data-day="2027-01-01"] [data-day-open]');
  await date.press('PageDown');
  await page.locator('.jr-head h1').getByText('2027년').waitFor();
  assert.equal(await page.locator('.jr-head h1').textContent(), '1월 2027년');
  assert.ok(await date.evaluate(el => el === document.activeElement));
  await date.press('Enter');
  await page.locator('.mi-jr[data-view=day] .jr-day.selected .le:focus').waitFor();
  assert.equal(await page.evaluate(() => getSelection()?.anchorNode?.textContent), '첫 줄');
  await page.keyboard.press('Escape');
  await page.locator('.mi-jr[data-view=month]').waitFor();
  assert.ok(await date.evaluate(el => el === document.activeElement));
  await page.setViewportSize({ width: 3840, height: 2160 });
  const list = page.locator('.jr-month:not(.mi-ghost) .mog [data-day="2027-01-01"] .ls');
  await list.locator('.jl').nth(2).waitFor();
  assert.deepEqual(await list.locator('.jl').allTextContents(), ['첫 기록','둘째 기록','셋째 기록']);
  const fonts = await page.locator('.jr-month:not(.mi-ghost) .mog .ls :is(.jl,.mi-month-title,[data-issues-expand])').evaluateAll(nodes =>
    nodes.map(n => parseFloat(getComputedStyle(n).fontSize)));
  assert.ok(fonts.length && fonts.every(size => size >= 20 && size === fonts[0]));
  const completed = page.locator('.jr-month:not(.mi-ghost) .mog [data-day="2027-01-02"] .it.due.done[data-iss="T-0002"]');
  assert.equal(await completed.count(), 1);
  assert.equal(await completed.locator('[data-cal-icon=flag]').count(), 0);
  const overdue = list.getByRole('button', { name: /납기.*지남/ });
  assert.equal(await overdue.locator('[data-cal-icon=flag]').count(), 1);
  assert.ok(await overdue.evaluate(button => {
    const token = (name: string) => getComputedStyle(button).getPropertyValue(name);
    const probe = document.createElement('span');
    button.append(probe);
    probe.style.color = token('--mi-red');
    const red = getComputedStyle(probe).color;
    probe.remove();
    return getComputedStyle(button.querySelector('.mi-month-title')!).color !== red &&
      getComputedStyle(button.querySelector('[data-cal-icon=flag]')!).color === red;
  }));
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const minimum = await page.evaluate(async () => {
    document.getAnimations().forEach(a => a.finish());
    document.querySelector<HTMLButtonElement>('[data-jr-view=week]')!.click();
    await new Promise(requestAnimationFrame);
    const sheets = [...document.querySelectorAll<HTMLElement>('.jr-main > .jr-sheet')];
    const animations = sheets.flatMap(el => el.getAnimations());
    if (!animations.length || !document.querySelector('.jr-leaving')) return 0;
    animations.forEach(a => a.pause());
    let min = 1;
    for (let ms = 0; ms <= 220; ms += 5) {
      animations.forEach(a => a.currentTime = ms);
      min = Math.min(min, Math.max(...sheets.map(el => Number(getComputedStyle(el).opacity))));
    }
    return min;
  });
  assert.ok(minimum >= .6);
  const notices = await page.evaluate(() => {
    const api = (window as unknown as Window & { mi: typeof import('../src/ui/notice') }).mi;
    const other = document.body.appendChild(document.createElement('div'));
    other.className = 'notice';
    const settings = document.body.appendChild(document.createElement('iframe'));
    const win = window as Window & {activeWindow?:Window};
    win.activeWindow = settings.contentWindow!;
    api.miNotice('저장했어요.');
    if (!document.querySelector('.mi-notices .notice') || win.activeWindow !== settings.contentWindow)
      throw Error('A stale settings window took the workspace notice');
    delete win.activeWindow;
    settings.remove();
    const undo = document.createElement('span');
    undo.className = 'mi-undo-toast';
    undo.innerHTML = '<span>옮겼어요.</span><button>되돌리기</button>';
    api.miNotice(undo);
    const stack = document.querySelector('.mi-notices')!;
    api.miNotice('다음 작업');
    const latest = undo.cloneNode(true) as HTMLElement;
    latest.querySelector('span')!.textContent = '새 작업';
    api.miNotice(latest);
    const rect = stack.getBoundingClientRect();
    return {
      count: stack.children.length, latest: !undo.isConnected && latest.isConnected, untouched: other.parentElement === document.body,
      centered: Math.abs(rect.x + rect.width / 2 - innerWidth / 2) < 1 && rect.y > innerHeight / 2,
      sizes: [...stack.querySelectorAll('.notice-message,button')].map(el => getComputedStyle(el).fontSize),
      underline: getComputedStyle(latest.querySelector('button')!).textDecorationLine,
    };
  });
  assert.equal(notices.count, 2);
  assert.ok(notices.latest);
  assert.ok(notices.untouched && notices.centered);
  assert.equal(new Set(notices.sizes).size, 1);
  assert.equal(notices.underline, 'none');
  const clear = await page.evaluate(()=>{
    const api = (window as any).mi;
    const row = document.body.appendChild(document.createElement('button'));
    row.dataset.iss = 'T-0001';
    row.style.cssText = 'position:fixed;bottom:48px;height:24px';
    row.focus();
    const bar = document.body.appendChild(document.createElement('div'));
    bar.className='status-bar';
    bar.style.cssText='position:fixed;bottom:0;height:32px';
    const pane = document.body.appendChild(document.createElement('div'));
    pane.className='mi-root';
    const toast = pane.appendChild(document.createElement('div'));
    toast.className='toast show';
    toast.textContent='되돌리기';
    api.placeUndo(toast);
    api.miNotice('새 알림');
    const stack = document.querySelector('.mi-notices')!;
    const ok = stack.children.length===1 && !stack.querySelector('.mi-undo-toast') &&
      stack.getBoundingClientRect().bottom<=toast.getBoundingClientRect().top &&
      toast.getBoundingClientRect().bottom<=row.getBoundingClientRect().top;
    pane.remove(); bar.remove(); row.remove();
    return ok;
  });
  assert.ok(clear);
  await page.setViewportSize({width: 960, height: 720});
  await page.locator('.jr-overlay').waitFor();
  await page.evaluate(() => {
    const view = document.querySelector('.mi-jr')!;
    view.querySelector('.jr-list')!.classList.add('today-scroll');
    view.querySelector('.jr-list')!.innerHTML = '<button data-a="scope"><span></span></button><div data-tasks></div>' +
      '<button class="today-step today-row"><span class="today-text"><span>합성 검사</span><small>합성 계획 · 샘플 대기</small></span><span class="today-when">12월 29일</span></button>';
    const data = {state: (_:string, fallback:unknown) => fallback, issues:new Map()};
    (window as any).mi.mountTodayTasks(view, {data, today:'2027-01-03'}, new AbortController().signal, async()=>{}, (e:Error)=>{ throw e; });
  });
  const toggle = page.locator('[data-jr-todo]');
  await toggle.click();
  const input = page.locator('#qa');
  await input.fill('합성 초안');
  await input.press('Escape');
  assert.equal(await input.inputValue(), '');
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  assert.ok(await input.evaluate(el => el === document.activeElement));
  await page.keyboard.press('Escape');
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  assert.ok(await toggle.evaluate(el => el === document.activeElement));
  await toggle.click();
  assert.ok(await page.locator('.today-step .today-text').evaluate(el => el.scrollWidth <= el.clientWidth));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await select('day');
  const previous = await view.getAttribute('data-ref');
  const advance = (date: string) => page.evaluate(`ctx.today = "${date}";
    document.querySelector('.mi-jr').dispatchEvent(new Event('mi-journal-refresh'))`);
  await advance('2027-01-04');
  assert.equal(await view.getAttribute('data-ref'), previous);
  await page.locator('[data-jr-nav=today]').click();
  await page.locator('[data-ref="day:2027-01-04"]').waitFor();
  await advance('2027-01-05');
  await page.locator('[data-ref="day:2027-01-05"]').waitFor();
  assert.deepEqual(errors, []);
});
