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
    function require() { return { realpath: {}, promisify: fn => fn, Modal: class {}, Menu: class {}, setIcon(el) { el.innerHTML = '<svg></svg>'; } }; }
    ${bundle.outputFiles[0].text}` });
  return page;
}

test('Explorer files share the tree zones, restrictions, dialog and keyboard focus', async t => {
  const page = await fixture(t, 'src/views/navigator.ts');
  const zones = await page.evaluate(async () => {
    const path = 'MI/노트/가.md';
    const notices:string[] = [];
    const data = { notes:new Map([['N-1',{id:'N-1',title:'가',path,order:1}]]),
      tree:{files:new Set(['MI/노트/나.pdf']),folders:new Set()}, plans:new Map(), issues:new Map(),
      journals:new Map(), read:async()=>'', state:(_:string,v:unknown)=>v, listBoardIds:async()=>[] };
    await (window as any).ui.renderNavigator(document.querySelector('#side'), {
      selection:{}, data, filePath:(file:File)=>file.name, notify:(text:string)=>notices.push(text)
    }, 'today');
    const [note,pdf] = document.querySelectorAll<HTMLElement>('[data-node]');
    const transfer = new DataTransfer();
    for (const name of ['가.htm','제외.txt','제외.zip']) transfer.items.add(new File(['test'],name));
    function drag(row:HTMLElement,fraction:number,type='dragover') {
      const rect = row.getBoundingClientRect();
      row.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:transfer,
        clientY:rect.top+rect.height*fraction}));
      return [...row.classList].find(value=>value.startsWith('drop-'));
    }
    return [drag(note,.1),drag(note,.5),drag(note,.9),drag(pdf,.5),drag(note,.5,'drop'),notices];
  });
  assert.deepEqual(zones.slice(0,5), ['drop-b','drop-in','drop-a','drop-a',undefined]);
  assert.equal(zones[5].length,1);
  assert.match(zones[5][0],/제외.txt.*제외.zip/);
  const dialog = page.getByRole('dialog',{name:'파일 넣기'});
  assert.match(await dialog.innerText(),/‹가› 아래에 넣어요/);
  assert.equal(await dialog.locator(':focus').innerText(),'옮기기');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.mi-file-drop',{state:'detached'});
  await page.waitForSelector('[data-node]:focus');
  assert.equal(await page.locator('[data-node].on').count(),0);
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
    const plans = new Map(['Z', 'A'].map((id, i) => [id, { id, productId: id, productName: 'DEMO-' + i, plan: id }]));
    await (window as any).ui.renderNavigator(document.querySelector('#side'), {
      selection: {}, data: { notes, plans, issues: new Map(), journals: new Map(), read: async () => '',
        state: (_: string, value: unknown) => value, listBoardIds: async () => [],
        steps: async () => [{ kind: 'mi', stage: '5' }, { kind: 'mi', stage: '1' }] },
    }, 'today');
  });
  assert.deepEqual(await page.locator('[data-nav],.mi-board-nav,.mi-products,.mi-note-rows,[data-action=settings]')
    .evaluateAll(nodes => nodes.map(n => n.getAttribute('data-nav') || n.getAttribute('data-action') || n.className)),
    ['today', 'tasks', 'issues', 'kanban', 'structure', 'evaluation', 'mi-board-nav', 'mi-products', 'mi-note-rows', 'settings']);
  assert.equal(await page.locator('[data-toggle=Z] [data-tone]').getAttribute('data-tone'), '2');
  assert.equal(await page.locator('[data-toggle=Z] .rt').textContent(), '50%');
  assert.equal(await page.locator('[data-nav=today]').evaluate(el => getComputedStyle(el).fontWeight), '600');
  assert.deepEqual(await page.locator('.find').evaluate(el => {
    const side = el.closest('#side')!.getBoundingClientRect();
    const row = el.getBoundingClientRect();
    return [row.x - side.x, row.y - side.y, row.width, row.height];
  }), [10, 10, 207, 32]);
  for (const [width, pitch] of [[1440, 32], [2400, 40], [3300, 51.2], [1366, 32]]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForFunction(h => Math.abs(parseFloat(getComputedStyle(document.querySelector('#lbody')!)
      .getPropertyValue('--mi-nav')) - h) < .02, pitch);
    const rows = page.locator('[data-node]');
    assert.ok(await rows.count() < 100);
    await rows.first().press('End');
    assert.equal(await page.locator('[data-node]:focus .lb').textContent(), '499');
    assert.ok(Math.abs((await rows.last().boundingBox())!.height - pitch) < .02);
    await rows.last().press('Home');
    assert.equal(await page.locator('[data-node]:focus .lb').textContent(), '0');
  }
});
