import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test, { type TestContext } from 'node:test';

const load = createRequire(resolve('package.json'));

async function fixture(t: TestContext, entry: string) {
  const { chromium } = load('playwright') as typeof import('playwright');
  const { build } = load('esbuild') as typeof import('esbuild');
  const bundle = await build({ entryPoints: [entry], bundle: true, write: false, globalName: 'ui',
    external: ['obsidian', 'node:*'] });
  const browser = await chromium.launch({ channel: 'msedge', args: ['--disable-background-networking', '--disable-sync'] });
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true, viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(3000);
  page.on('pageerror', error => { throw error; });
  await page.setContent('<main class="mi-root" style="width:228px;height:800px"><aside id="side"></aside></main>');
  await page.addScriptTag({ content: `
    function require() { return { isDeepStrictEqual: (a,b) => JSON.stringify(a) === JSON.stringify(b), realpath: {}, promisify: fn => fn, Modal: class {}, Menu: class {}, getIconIds: () => ['lucide-star'], setIcon(el) { el.innerHTML = '<svg></svg>'; } }; }
    ${bundle.outputFiles[0].text}` });
  return page;
}

test('saturation · all twelve icon colours keep 3:1 on the tree, hover and selection',async t=>{
  const page=await fixture(t,'src/ui/icons.ts');
  for (const name of ['tokens','navigator','interaction']) await page.addStyleTag({path:'styles/'+name+'.css'});
  const theme=await page.addStyleTag({path:'../theme/MI Aurora/theme.css'});
  for (const skin of ['Aurora','Graphite']) {
    if (skin==='Graphite') {
      await theme.evaluate(el=>el.remove());
      await page.addStyleTag({path:'../theme/MI Graphite/theme.css'});
    }
    for (const mode of ['light','dark']) {
      const ratios=await page.evaluate(mode=>{
        document.body.className='is-focused theme-'+mode;
        const side=document.querySelector('#side')!;
        side.innerHTML='<div id="lbody"><button class="tr" aria-current="page"><span data-note-icon="N"></span></button></div>';
        const row=side.querySelector('button')!, marker=row.firstElementChild as HTMLElement;
        const css=getComputedStyle(row), canvas=document.createElement('canvas').getContext('2d')!;
        function luminance(...colors:string[]) {
          canvas.clearRect(0,0,1,1);
          for (const color of colors) { canvas.fillStyle=color; canvas.fillRect(0,0,1,1); }
          const [r,g,b]=[...canvas.getImageData(0,0,1,1).data].map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
          return .2126*r+.7152*g+.0722*b;
        }
        const bg=css.getPropertyValue('--mi-bg-side');
        const backgrounds=[luminance(bg),luminance(bg,css.getPropertyValue('--mi-hover')),luminance(bg,getComputedStyle(row,'::before').backgroundColor)];
        const ratios:number[]=[];
        for (const color of ['red','orange','amber','lime','green','teal','sky','blue','indigo','violet','fuchsia','pink']) {
          const paint=(saturation:number)=>{
            (window as any).ui.paintNoteIcon(marker,{shape:'star',color,saturation});
            return getComputedStyle(marker).color;
          };
          const original=paint(100);
          for (const end of [0,150]) {
            const ink=paint(end);
            if (ink===original) throw Error('No change at '+end+' for '+color);
            const value=luminance(ink);
            for (const base of backgrounds) ratios.push((Math.max(base,value)+.05)/(Math.min(base,value)+.05));
          }
          if (original!==paint(100)) throw Error('Default colour changed');
        }
        return ratios;
      },mode);
      assert.equal(ratios.length,72);
      console.log(skin,mode,Math.min(...ratios));
      assert.ok(Math.min(...ratios)>=3);
    }
  }
});

test('saturation · live preview, one write per drag or held key, reset and Escape',async t=>{
  const page=await fixture(t,'src/views/note.ts');
  for (const name of ['tokens','panel','views']) await page.addStyleTag({path:'styles/'+name+'.css'});
  await page.evaluate(()=>{
    const win=window as any, anchor=document.querySelector('#side')!;
    anchor.innerHTML='<button class="tr"><span data-note-icon="N"></span></button>';
    const state={'noteIcon:N':{shape:'star',color:'teal'}} as Record<string,unknown>;
    win.writes=[];
    const data={notes:new Map([['N',{title:'합성',path:'MI/노트/A.md'}]]),
      state:(key:string,defaultValue:unknown)=>state[key]??defaultValue,read:async()=>JSON.stringify(state),
      commit:async (_:string,[write]:any[])=>{
        if (win.locked) throw Error('권한을 확인하세요.');
        win.writes.push(JSON.parse(write.text));
        for (const key of write.iconKeys) state[key]=win.writes.at(-1)[key];
      }};
    win.ui.openNoteIconPicker({data,action(){}},'N',anchor.firstElementChild);
  });
  const range=page.getByRole('slider',{name:'채도'}), row=page.locator('.tr span');
  const count=()=>page.evaluate(()=>(window as any).writes.length);
  assert.equal(await range.getAttribute('aria-valuetext'),'100%');
  const rect=(await range.boundingBox())!;
  await page.mouse.move(rect.x+rect.width*.65,rect.y+rect.height/2);
  await page.mouse.down();
  await page.mouse.move(rect.x+rect.width*.2,rect.y+rect.height/2,{steps:6});
  assert.equal(await count(),0);
  assert.equal(await row.getAttribute('data-saturation'),await range.inputValue());
  assert.equal(await page.locator('[data-preview] span').getAttribute('data-saturation'),await range.inputValue());
  await page.mouse.up();
  assert.equal(await count(),1);
  await range.focus();
  for (let i=0;i<3;i++) await page.keyboard.down('ArrowRight');
  assert.equal(await count(),1);
  await page.keyboard.up('ArrowRight');
  assert.equal(await count(),2);
  await page.getByRole('button',{name:'기본',exact:true}).click();
  assert.equal(await count(),3);
  assert.equal(await range.inputValue(),'100');
  assert.equal(await page.evaluate(()=>(window as any).writes.at(-1)['noteSaturation:N']),undefined);
  await page.evaluate(()=>{ (window as any).locked=true; });
  await range.press('End');
  await page.getByRole('alert').waitFor();
  assert.equal(await row.getAttribute('data-saturation'),'100');
  assert.equal(await range.inputValue(),'100');
  assert.equal(await count(),3);
  await page.evaluate(()=>{ (window as any).locked=false; });
  await page.mouse.move(rect.x+rect.width*.4,rect.y+rect.height/2);
  await page.mouse.down();
  await page.keyboard.press('Escape');
  await page.mouse.up();
  assert.equal(await count(),3);
  assert.equal(await row.getAttribute('data-saturation'),'100');
  assert.equal(await page.locator('.tr:focus').count(),1);
});

test('Task Q · hidden virtual navigator follows files, respects collapse and repaints inherited icons', async t => {
  const page = await fixture(t, 'src/views/navigator.ts');
  for (const name of ['tokens','navigator','views','interaction']) await page.addStyleTag({path:'styles/'+name+'.css'});
  await page.addStyleTag({path:'src/util/host.css'});
  await page.evaluate(async () => {
    const win = window as any, side = document.querySelector<HTMLElement>('#side')!;
    const folder = 'MI/노트/부모', path = folder+'/부모.md';
    const files = Array.from({length:350},(_,i)=>'MI/노트/'+i+'.pdf');
    files.push(folder+'/하위/자료.pptx','MI/노트/별도/가.md','MI/노트/표.xlsx','MI/노트/새 파일.html');
    win.current=folder+'/하위/자료.pptx';
    win.color='teal';
    win.saved=[];
    side.style.display='none';
    document.body.appendChild(document.createElement('input')).focus();
    const data = {notes:new Map([['P',{id:'P',title:'부모',path,order:Number.MAX_SAFE_INTEGER}]]),
      noteIdAt:(file:string)=>file===path?'P':undefined, tree:{files,folders:[]},
      plans:new Map(),issues:new Map(),journals:new Map([['2026-12-15','journal']]),
      state:(key:string,v:unknown)=>key==='navigationOpen'?[]:key==='noteIcon:P'?{shape:'star',color:win.color}:
        key==='noteSaturation:P'?win.saturation:v,
      remember:async (_:string,v:unknown)=>win.saved.push(v), read:async()=>'',listBoardIds:async()=>[]};
    win.sync=()=>win.ui.updateNavigator(side,new Set());
    await win.ui.renderNavigator(side,{selection:{},data,activeTreeItem:()=>win.current},'');
    side.style.display='';
  });
  const current = page.locator('.tr[aria-current=page]');
  await page.waitForFunction(()=> {
    const box=document.querySelector('.tr[aria-current=page]')?.getBoundingClientRect();
    return box && box.height && box.bottom <= document.querySelector('#lbody')!.getBoundingClientRect().bottom+1;
  });
  assert.equal(await current.getAttribute('data-node'),'MI/노트/부모/하위/자료.pptx');
  assert.equal(await current.locator('[data-color=teal][data-shape=presentation]').count(),1);
  await page.evaluate(()=>{
    (window as any).saturation=0;
    document.dispatchEvent(new CustomEvent('mi-note-icon-changed',{detail:{noteId:'P'}}));
  });
  assert.equal(await current.locator('[data-color=teal][data-shape=presentation][data-saturation="0"]').count(),1);
  assert.equal(await page.locator('input:focus').count(),1);
  assert.deepEqual(await page.evaluate(()=>(window as any).saved),[]);
  await page.evaluate(()=>{
    (window as any).color='pink';
    document.dispatchEvent(new CustomEvent('mi-note-icon-changed',{detail:{noteId:'P'}}));
  });
  assert.equal(await current.locator('[data-color=pink]').count(),1);
  await page.locator('[data-node="MI/노트/부모/하위"] .tw').click();
  await page.evaluate(()=>(window as any).sync());
  assert.equal(await current.getAttribute('data-node'),'MI/노트/부모/하위');
  assert.deepEqual(await page.evaluate(()=>(window as any).saved),[[]]);
  const add = current.locator('..').locator('.mi-tree-add');
  await page.mouse.move(1,1);
  await page.locator('input').focus();
  const paint = () => add.evaluate(el=>[getComputedStyle(el).opacity,getComputedStyle(el).color]);
  const [opacity, ink] = await paint();
  assert.equal(opacity,'0');
  await current.hover();
  assert.deepEqual(await paint(),['1',ink]);
  await add.focus();
  await page.mouse.move(1,1);
  assert.deepEqual(await paint(),['1',ink]);
  await page.evaluate(()=>{const w=window as any;w.current='2026-12-15';w.sync();});
  assert.equal(await current.count(),0);
  await page.locator('[data-toggle=journals]').click();
  assert.equal(await current.getAttribute('data-date'),'2026-12-15');
  for (const file of ['표.xlsx','새 파일.html','표.xlsx','']) {
    const path = file && 'MI/노트/' + file;
    await page.evaluate(value=>{ const w=window as any; w.current=value; w.sync(); },path);
    await page.waitForFunction(value => {
      const row=document.querySelector<HTMLElement>('.tr[aria-current=page]');
      return value ? row?.dataset.node===value && row.classList.contains('on') : !row;
    },path,{timeout:2000});
    assert.equal(await page.locator('[data-node].on').count(),Number(!!file));
  }
});

test('Explorer files share the tree zones, restrictions, dialog and keyboard focus', async t => {
  const page = await fixture(t, 'src/views/navigator.ts');
  const zones = await page.evaluate(async () => {
    const path = 'MI/노트/가.md';
    const notices:string[] = [];
    const data = { notes:new Map([['N-1',{id:'N-1',title:'가',path,order:1}]]),
      tree:{files:new Set(['MI/노트/나.pdf']),folders:new Set(),
        inspectDrop:async (source:object)=>({...source,size:4})}, plans:new Map(), issues:new Map(),
      journals:new Map(), read:async()=>'', state:(_:string,v:unknown)=>v, listBoardIds:async()=>[] };
    await (window as any).ui.renderNavigator(document.querySelector('#side'), {
      selection:{}, data, filePath:(file:File)=>file.name, notify:(text:string)=>notices.push(text),
      action:(name:string)=>((window as any).actions ??= []).push(name)
    }, 'today');
    const [note,pdf] = document.querySelectorAll<HTMLElement>('[data-node]');
    const transfer = new DataTransfer();
    for (const name of ['가.htm','자료.txt','묶음.zip']) transfer.items.add(new File(['test'],name));
    function drag(row:HTMLElement,fraction:number,type='dragover') {
      const rect = row.getBoundingClientRect();
      row.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:transfer,
        clientY:rect.top+rect.height*fraction}));
      return [...row.classList].find(value=>value.startsWith('drop-'));
    }
    const zones = [drag(note,.1),drag(note,.5),drag(note,.9),drag(pdf,.5),drag(note,.5,'drop')];
    await new Promise<void>(done=>requestAnimationFrame(()=>done()));
    return [...zones,notices];
  });
  assert.deepEqual(zones.slice(0,5), ['drop-b','drop-in','drop-a','drop-a',undefined]);
  assert.deepEqual(zones[5],[]);
  const dialog = page.getByRole('dialog',{name:'파일 넣기'});
  assert.match(await dialog.innerText(),/‹가› 아래에 넣어요/);
  assert.match(await dialog.innerText(),/가\.htm \(4 B\).*자료\.txt \(4 B\).*묶음\.zip \(4 B\)/);
  assert.deepEqual(await dialog.locator('[type=submit]').allTextContents(),['복사하기','옮기기','노트에 링크만']);
  assert.equal(await dialog.locator(':focus').innerText(),'복사하기');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.mi-file-drop',{state:'detached'});
  await page.waitForSelector('[data-node]:focus');
  assert.equal(await page.locator('[data-node].on').count(),0);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+y');
  await page.evaluate(()=>document.activeElement!.dispatchEvent(new KeyboardEvent('keydown',
    {key:'z',ctrlKey:true,isComposing:true,bubbles:true})));
  assert.deepEqual(await page.evaluate(()=>(window as any).actions),['undo','redo']);
});

test('resizing virtual note rows does not resize the observed pane during delivery',async t=>{
  const page=await fixture(t,'src/views/navigator.ts');
  await page.addStyleTag({content:'#lbody { height:160px; overflow:auto } .nv,.tr { display:block; height:var(--pitch) } #side { --pitch:20px }'});
  const errors=await page.evaluate(async()=>{
    const errors:string[]=[];
    window.addEventListener('error',event=>errors.push(event.message));
    const side=document.querySelector<HTMLElement>('#side')!;
    window.ResizeObserver=class extends ResizeObserver {
      constructor(callback:ResizeObserverCallback) {
        super((entries,observer)=>{
          const list=side.querySelector<HTMLElement>('.mi-note-rows')!;
          const before=list.style.paddingBottom;
          callback(entries,observer);
          if (list.style.paddingBottom!==before) errors.push('virtual height changed during resize');
        });
      }
    };
    const files=Array.from({length:300},(_,i)=>'MI/노트/'+i+'.pdf');
    const data={notes:new Map(),plans:new Map(),issues:new Map(),journals:new Map(),tree:{files,folders:[]},
      state:(_:string,v:unknown)=>v,read:async()=>null,listBoardIds:async()=>[]};
    const dispose=await (window as any).ui.renderNavigator(side,{selection:{},data},'today');
    const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
    await frame(); await frame();
    const list=side.querySelector<HTMLElement>('.mi-note-rows')!;
    const previous=list.style.paddingBottom;
    side.style.setProperty('--pitch','28px');
    await frame(); await frame(); await frame();
    if (list.style.paddingBottom===previous) errors.push('virtual height did not update');
    dispose();
    return errors;
  });
  assert.deepEqual(errors,[]);
});

test('a quick drop on a note at the scroll edge keeps the indicated child placement', async t => {
  const page = await fixture(t, 'src/views/navigator.ts');
  await page.addStyleTag({content:'#lbody { height:160px; overflow:auto } .nv, .tr { display:block; height:24px } .mi-tree-line {height:24px}'});
  const result = await page.evaluate(async () => {
    const side = document.querySelector<HTMLElement>('#side')!;
    const notes = new Map(Array.from({length:20}, (_,i) => {
      const id = 'N-' + i;
      return [id,{id,title:id,path:'MI/노트/'+id+'.md',order:i}];
    }));
    const data = {notes, plans:new Map(),issues:new Map(),journals:new Map(),state:(_:string,v:unknown)=>v,
      read:async()=>'',listBoardIds:async()=>[],tree:{files:new Set(),folders:new Set(),
        inspectDrop:async (source:object)=>({...source,size:4})}};
    await (window as any).ui.renderNavigator(side,{selection:{},data,filePath:(file:File)=>file.name},'today');
    const target = side.querySelectorAll<HTMLElement>('[data-node]')[3];
    const body = side.querySelector<HTMLElement>('#lbody')!;
    body.scrollTop = target.getBoundingClientRect().top - body.getBoundingClientRect().top;
    const transfer = new DataTransfer();
    transfer.items.add(new File(['test'],'자료.htm'));
    const clientY = target.getBoundingClientRect().top + 12;
    const drag = (type:string) => target.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:transfer,clientY}));
    drag('dragover');
    const inside = target.classList.contains('drop-in');
    drag('drop');
    return inside;
  });
  assert.equal(result,true);
  const dialog = page.getByRole('dialog',{name:'파일 넣기'});
  assert.match(await dialog.innerText(),/아래에 넣어요/);
  assert.equal(await dialog.locator(':focus').innerText(),'HTML 페이지로 복사하기');
});

test('page motion snapshots only visible rows, accepts input immediately and retires interrupted pictures', async t => {
  const page = await fixture(t, 'src/ui/pageMotion.ts');
  await page.setContent('<main><div class="view" style="height:40px;overflow:auto">' +
    '<div style="height:40px">above</div><div id="edit" contenteditable style="height:40px">visible</div>' +
    '<div style="height:40px">below</div></div></main><main><div class="view"><input></div></main>');
  const frames = await page.evaluate(() => {
    const [a, b] = document.querySelectorAll<HTMLElement>('.view');
    a.scrollTop = 40;
    const { pageMotion } = (window as any).ui;
    pageMotion(a, 'today', 'tasks')(b);
    const ghost = document.querySelector<HTMLElement>('.mi-ghost')!;
    b.querySelector('input')!.focus();
    const result = [ghost.textContent, ghost.inert, ghost.querySelectorAll('[id],[contenteditable]').length,
      document.activeElement?.tagName, (b.getAnimations()[0].effect as KeyframeEffect).getKeyframes()[0].transform];
    pageMotion(b, 'tasks', 'today')(a);
    return [...result, (a.getAnimations()[0].effect as KeyframeEffect).getKeyframes()[0].transform];
  });
  assert.deepEqual(frames, ['visible', true, 0, 'INPUT', 'translateY(24px)', 'translateY(-24px)']);
  await page.waitForFunction(() => !document.querySelector('.mi-ghost') && !document.getAnimations().length);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const quiet = await page.evaluate(() => {
    const [a, b] = document.querySelectorAll<HTMLElement>('.view');
    const { pageMotion } = (window as any).ui;
    pageMotion(a, 'note', 'note')?.(b);
    const same = document.getAnimations().length;
    a.innerHTML = '<span></span>'.repeat(3001);
    pageMotion(a, 'note', 'issues')(b);
    const effect = b.getAnimations()[0].effect as KeyframeEffect;
    return [same, document.querySelectorAll('.mi-ghost').length, effect.getTiming().duration,
      effect.getKeyframes().some(frame => 'transform' in frame)];
  });
  assert.deepEqual(quiet, [0, 0, 120, false]);
});

test('navigator keeps menu order, product colours and virtual note positions across window scales', async t => {
  const page = await fixture(t, 'src/views/navigator.ts');
  for (const name of ['tokens', 'board-nav', 'navigator', 'panel', 'ring', 'views', 'interaction']) {
    await page.addStyleTag({ path: 'styles/' + name + '.css' });
  }
  await page.addStyleTag({ path: 'src/util/host.css' });
  await page.evaluate(async () => {
    const notes = new Map(Array.from({ length: 500 }, (_, order) => {
      const id = String(order);
      return [id, { id, title: id, path: 'MI/노트/' + id + '.md', order }];
    }));
    const plans = new Map(['Z', 'A'].map((id, i) => [id, { id, productId: id, productName: 'DEMO-' + i, plan: id,owner:i?'나':'팀원' }]));
    await (window as any).ui.renderNavigator(document.querySelector('#side'), {
      selection: {}, me:'나', data: { notes, plans, issues: new Map(), journals: new Map(), read: async () => '',
        state: (_: string, value: unknown) => value, listBoardIds: async () => [],
        steps: async () => [{ kind: 'mi', stage: '5' }, { kind: 'mi', stage: '1' }] },
    }, 'today');
  });
  assert.deepEqual(await page.locator('[data-nav],.mi-board-nav,.mi-products,.mi-note-rows,[data-action=settings]')
    .evaluateAll(nodes => nodes.map(n => n.getAttribute('data-nav') || n.getAttribute('data-action') || n.className)),
    ['today', 'tasks', 'issues', 'kanban', 'structure', 'evaluation', 'mi-board-nav', 'mi-products', 'mi-note-rows', 'settings']);
  for (const id of ['Z','A','']) {
    await page.evaluate(plan=>{
      const host=document.querySelector<HTMLElement>('#side')!;
      host.dataset.activePlan=plan;
      (window as any).ui.updateNavigator(host,new Set());
    },id);
    const button=page.locator('[data-action=import]');
    assert.equal(await button.isDisabled(),id==='Z');
    if (id==='Z') assert.match(await button.getAttribute('title') ?? '',/읽기 전용.*팩 가져오기/);
  }
  assert.equal(await page.locator('[data-toggle=Z] [data-tone]').getAttribute('data-tone'), '2');
  assert.equal(await page.locator('[data-toggle=Z] .rt').textContent(), '50%');
  assert.equal(await page.locator('[data-nav=today] .ct').textContent(),'이월 0 · 오늘 0');
  assert.equal(await page.locator('[data-nav=today]').evaluate(el => getComputedStyle(el).fontWeight), '600');
  assert.deepEqual(await page.locator('.find').evaluate(el => {
    const side = el.closest('#side')!.getBoundingClientRect();
    const row = el.getBoundingClientRect();
    return [row.x - side.x, row.y - side.y, row.width, row.height];
  }), [10, 10, 207, 32]);
  for (const [width, pitch] of [[1440, 24], [2400, 30], [3300, 38.4], [1366, 24]]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForFunction(h => Math.abs(document.querySelector('[data-node]')!.getBoundingClientRect().height - h) < .02, pitch);
    const rows = page.locator('[data-node]');
    assert.ok(await rows.count() < 100);
    await rows.first().press('End');
    await page.waitForFunction(text => document.querySelector('[data-node]:focus .lb')?.textContent === text, '499', {timeout:3000});
    assert.ok(Math.abs(await page.evaluate(() => [...document.querySelectorAll('[data-node]')].at(-1)!.getBoundingClientRect().height) - pitch) < .02);
    await rows.last().press('Home');
    await page.waitForFunction(text => document.querySelector('[data-node]:focus .lb')?.textContent === text, '0', {timeout:3000});
  }
});

test('Task Q · PPT choices follow keyboard order and exclude children in a journal',async t=>{
  const page = await fixture(t,'src/views/pptDrop.ts');
  for (const name of ['tokens','structure-extra','views','interaction']) await page.addStyleTag({path:'styles/'+name+'.css'});
  const open = (note:boolean) => page.evaluate(note=>{
    const win = window as any;
    const file = new File(['test'],'발표.pptx');
    win.ui.showPptDrop(document.querySelector('main'),[{file,url:'original'}],note,
      async (mode:string)=>()=>{win.result=mode;});
  },note);
  await open(true);
  const dialog = page.getByRole('dialog',{name:'PPT 넣기'});
  const choices = dialog.locator('[type=submit]');
  assert.deepEqual(await choices.evaluateAll(all=>all.map(b=>b.getAttribute('aria-label'))),
    ['원본에 링크만 연결','노트에 복사하고 링크 연결','노트에 복사하고 하위 PPT로 만들기']);
  assert.equal(await choices.locator('small').count(),3);
  assert.equal(await choices.first().evaluate(b=>b.matches(':focus')),true);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  assert.equal(await choices.last().evaluate(b=>b.matches(':focus')),true);
  await page.keyboard.press('Enter');
  await page.waitForFunction(()=>(window as any).result==='child');
  await open(false);
  assert.equal(await choices.count(),2);
  await page.keyboard.press('Enter');
  await page.waitForFunction(()=>(window as any).result==='link');
});

test('journal months keep seven dates, the active day and remembered folds', async t => {
  const page = await fixture(t,'src/views/navigator.ts');
  await page.evaluate(async () => {
    const w = window as any, side = document.querySelector('#side');
    const dates = Array.from({length:12},(_,i)=>'2026-12-'+(10+i)).concat('2026-11-01','2026-11-02');
    const data = {notes:new Map(),plans:new Map(),issues:new Map(),journals:new Map(dates.map(d=>[d,d])),
      state:(key:string,v:unknown)=>w[key]??v,remember:async (key:string,v:unknown)=>w[key]=v,read:async()=>'',listBoardIds:async()=>[]};
    w.mount=()=>w.ui.renderNavigator(side,{today:'2026-12-21',selection:{},data,activeTreeItem:()=>w.currentDate??'2026-11-01'},'today');
    await w.mount();
  });
  assert.equal(await page.locator('.mi-journals [data-date]').count(),8);
  assert.equal(await page.locator('[data-date="2026-11-01"][aria-current=page]').count(),1);
  await page.getByText('더 보기',{exact:true}).click();
  assert.equal(await page.locator('.mi-journals [data-date]').count(),13);
  await page.locator('[data-month="2026-12"]').click();
  await page.evaluate(()=>(window as any).mount());
  assert.equal(await page.locator('.mi-journals [data-date]').count(),1);
  await page.evaluate(()=>{
    const w = window as any;
    w.currentDate='2026-12-22';
    w.ui.updateNavigator(document.querySelector('#side'),new Set());
  });
  assert.equal(await page.locator('[data-date="2026-12-22"][aria-current=page]').count(),1);
});

test('opening a created page focuses the first editable line after it mounts', async t => {
  const page = await fixture(t,'src/views/pageDialog.ts');
  const focus = await page.evaluate(async()=>{
    const w = window as any;
    const ctx = {data:{},open:()=>{document.body.insertAdjacentHTML('beforeend',
      '<div class="mi-note" data-note-id="N-1"><div class="le" contenteditable="true"><div class="le-t"><br></div></div></div>');}};
    await w.ui.focusCreatedNote(document.querySelector('.mi-root'),ctx,'N-1');
    return document.activeElement?.className;
  });
  assert.equal(focus,'le');
});

test('second request reuses the open dialog', async t => {
  const page = await fixture(t,'src/views/pageDialog.ts');
  await page.evaluate(async () => {
    const w = window as any;
    document.querySelector('main')!.classList.add('mi-host-content');
    document.querySelector('aside')!.classList.add('mi-root');
    document.querySelector('aside')!.setAttribute('style','height:400px');
    const data = {notes:new Map(),issues:new Map(),plans:new Map(),read:async()=>null,state:(_:string,v:unknown)=>v};
    w.requestPage=()=>w.ui.showNewPage({today:'2026-12-21',data,notify:console.error});
    w.requestPage(); w.requestPage();
  });
  await page.locator('dialog[open]').first().waitFor();
  assert.equal(await page.locator('dialog[open]').count(),1);
  await page.locator('[name=title]').fill('draft');
  await page.locator('[data-close]').first().focus();
  await page.evaluate(()=>(window as any).requestPage());
  assert.equal(await page.locator('[name=title]:focus').inputValue(),'draft');
  assert.equal(await page.locator('dialog[open]').count(),1);
});

async function twoNotes(t:TestContext) {
  const page=await fixture(t,'src/views/navigator.ts');
  for (const name of ['tokens','views','navigator','page','board-nav']) await page.addStyleTag({path:'styles/'+name+'.css'});
  await page.evaluate(async()=>{
    const w=window as any, side=document.querySelector('#side'), saved=new Map();
    const notes=['첫 글','두 번째'].map((title,i)=>({id:'N-000'+i,title,path:'MI/노트/'+title+'.md',order:i}));
    const data={notes:new Map(notes.map(n=>[n.id,n])),issues:new Map(),plans:new Map(),journals:new Map(),
      listBoardIds:async()=>[], read:async()=>null, state:(key:string,v:unknown)=>saved.get(key)??v,
      remember:async(key:string,v:unknown)=>saved.set(key,v)};
    const ctx={data,selection:{},activeTreeItem:()=>notes[0].path,notify:(text:string)=>{throw Error(text)}};
    w.render=async()=>{w.dispose?.();w.dispose=await w.ui.renderNavigator(side,ctx,'today')};
    await w.render();
  });
  return page;
}

test('ux 2 · context target survives a repaint and clears on Escape and outside click',async t=>{
  const page=await twoNotes(t);
  const row=page.locator('[data-node="MI/노트/두 번째.md"]');
  for(const escape of [true,false]){
    await row.click({button:'right'});
    const menu=page.locator('.mi-page-menu:popover-open');
    await menu.waitFor();
    assert.equal(await menu.locator(':scope > :first-child').textContent(),'두 번째');
    assert.equal(await row.getAttribute('data-menu-target'),'true');
    assert.notEqual(await row.evaluate(el=>getComputedStyle(el).outlineStyle),'none');
    await row.evaluate(el=>el.replaceWith(el.cloneNode(true)));
    if(escape) await page.keyboard.press('Escape'); else await page.mouse.click(700,400);
    await page.waitForFunction(()=>!document.querySelector('[data-menu-target]'));
    assert.equal(await page.locator('[data-node][aria-current=page]').getAttribute('data-node'),'MI/노트/첫 글.md');
  }
});

test('ux 8 · saved boards and products fold independently and survive reopening',async t=>{
  const page=await twoNotes(t);
  const boards=page.locator('#mi-saved-structure-label').getByRole('button',{name:'구조',exact:true});
  const products=page.getByRole('button',{name:'제품',exact:true});
  assert.equal(await boards.count(),1);
  await boards.click();
  assert.equal(await boards.getAttribute('aria-expanded'),'false');
  assert.equal(await page.locator('.mi-board-nav').isVisible(),false);
  assert.equal(await products.getAttribute('aria-expanded'),'true');
  await products.click();
  await page.evaluate(()=>(window as any).render());
  assert.equal(await boards.getAttribute('aria-expanded'),'false');
  assert.equal(await products.getAttribute('aria-expanded'),'false');
  assert.ok(await page.locator('.mi-products').evaluate(el=>el.hasAttribute('hidden')));
  assert.ok(await page.locator('.mi-products ~ .mi-note-rows [data-node]').first().isVisible());
  await boards.click();
  assert.ok(await page.locator('.mi-board-nav').isVisible());
  assert.equal(await products.getAttribute('aria-expanded'),'false');
});
