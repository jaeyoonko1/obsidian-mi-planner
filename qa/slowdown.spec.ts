// Run from plugin/ with `npx playwright test slowdown`.
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page, TestInfo } from '../plugin/node_modules/@playwright/test/index.mjs';
import { frontmatter, issueMarkdown, repo, writeFixture } from '../tools/vault-fixtures.mjs';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

const html = 'MI/노트/합성 보고.html';
const trust = /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/;
const id = (n: number) => 'T-' + String(n).padStart(4, '0');

async function vault(info: TestInfo, run: (page: Page) => Promise<void>) {
  await withIsolatedVault('MI-slowdown', info, async root => {
    await copyBuiltPlugin(root);
    await writeFile(join(root, '.obsidian/community-plugins.json'), JSON.stringify(['mi-planner']));
    await writeFile(join(root, '.obsidian/plugins/mi-planner/data.json'),
      JSON.stringify({ name: '나', firstRunDone: true, density: 'compact', updateCheck: false }));
    await mkdir(join(root, 'MI/이슈'), { recursive: true });
    await writeFixture(root, 'MI/노트/합성 노트.md', frontmatter({ mi_type: 'note', mi_id: 'N-0001', mi_order: 1 }, '- 합성'));
    await copyFile(join(repo,'plugin/test/fixtures/office/basic.pptx'),join(root,'MI/노트/합성.pptx'));
    await copyFile(join(repo,'sample-vault/MI/첨부/w03-edge-compare.png'),join(root,'MI/노트/합성.png'));
    for (let i = 1; i <= 300; i++) await writeFixture(root, 'MI/이슈/' + id(i) + '.md',
      issueMarkdown({ id: id(i), title: '합성 이슈 ' + id(i) }, { level: 'issue', order: i, status: 'todo', priority: 'normal' }));
    await writeFixture(root, html, '<!doctype html><html><body>\n' +
      Array.from({ length: 12000 }, (_, i) => '<p>합성 문단 ' + i + ' 가상 내용입니다</p>').join('\n') + '\n</body></html>');
  }, async page => {
    await page.getByRole('button', { name: trust }).click();
    await page.waitForFunction(() => (window as any).app.plugins.plugins['mi-planner']?.host?.ready, null, { timeout: 30_000 });
    await closeTrustSettings(page);
    await page.evaluate(() => { (window as any).host = (window as any).app.plugins.plugins['mi-planner'].host; });
    await run(page);
  });
}

async function collect(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  for (let i = 0; i < 3; i++) { await cdp.send('HeapProfiler.collectGarbage'); await page.waitForTimeout(200); }
  await cdp.detach();
}

test('닫은 팝아웃 창은 메모리에서 풀린다', async ({}, info) => {
  await vault(info, async page => {
    await page.evaluate(async () => {
      const w = window as any;
      w.refs = [];
      for (let i = 0; i < 6; i++) {
        const leaf = w.app.workspace.openPopoutLeaf();
        await leaf.setViewState({ type: 'markdown', active: true, state: { file: 'MI/노트/합성 노트.md' } });
        await new Promise(done => setTimeout(done, 600));
        w.refs.push(new WeakRef(leaf.view.containerEl.ownerDocument));
        leaf.detach();
        await new Promise(done => setTimeout(done, 500));
      }
    });
    await collect(page);
    // Obsidian itself can keep the last window it closed.
    expect(await page.evaluate(() => (window as any).refs.filter((ref: WeakRef<Document>) => ref.deref()).length)).toBeLessThanOrEqual(1);
  });
});

test('같은 HTML을 다시 열면 열린 탭으로 간다', async ({}, info) => {
  await vault(info, async page => {
    const tabs = await page.evaluate(async path => {
      const { host, app } = window as any;
      for (let i = 0; i < 4; i++) {
        host.context.openFile(path);
        await new Promise(done => setTimeout(done, 600));
        await host.context.open('today');
      }
      return app.workspace.getLeavesOfType('mi-html-file').length;
    }, html);
    expect(tabs).toBe(1);
  });
});

test('그림과 프레젠테이션을 다시 열면 원래 탭이 활성화된다', async ({}, info) => {
  await vault(info, async page => {
    for (const path of ['MI/노트/합성.png','MI/노트/합성.pptx']) {
      for (let i=0;i<2;i++) {
        await page.evaluate(async path => {
          const {host} = window as any;
          await host.context.open('today');
          host.context.openFile(path);
        },path);
        await page.waitForFunction(path => (window as any).app.workspace.activeLeaf?.getViewState().state?.file === path,path);
        expect(await page.evaluate(() => (window as any).app.workspace.activeLeaf.getViewState().type)).toMatch(/image|pptx?/);
      }
      expect(await page.evaluate(path => {
        let count=0;
        // Side panels name the file they describe.
        (window as any).app.workspace.iterateRootLeaves((leaf:any)=>{ if (leaf.getViewState().state?.file === path) count++; });
        return count;
      },path)).toBe(1);
    }
  });
});

test('분할한 창과 팝아웃에서 보이는 구조는 동시에 갱신된다', async ({}, info) => {
  await vault(info, async page => {
    await page.evaluate(async () => {
      const w=window as any, ws=w.app.workspace;
      const a=ws.getLeaf('tab');
      const open=(leaf:any)=>leaf.setViewState({type:'mi-structure',active:true,state:{ref:''}});
      await open(a);
      const b=ws.getLeaf('split');
      await open(b);
      const c=ws.openPopoutLeaf();
      await open(c);
      w.panes=[a,b,c];
    });
    try {
      await page.waitForFunction(() => (window as any).panes.every((leaf:any)=>
        leaf.view.containerEl.querySelector('[data-issue="T-0001"]')?.getClientRects().length));
      await page.evaluate(async () => {
        const data=(window as any).host.context.data;
        await data.commit('합성 제목 변경',[{path:data.issues.get('T-0001').path,fields:{title:'세 창에 보이는 제목'}}]);
      });
      await page.waitForFunction(() => (window as any).panes.every((leaf:any)=>
        leaf.view.containerEl.querySelector('[data-issue="T-0001"]')?.textContent.includes('세 창에 보이는 제목')));
    } finally {
      await page.evaluate(() => { const w=window as any; w.panes[2].detach(); delete w.panes; });
    }
  });
});

test('가려진 구조 탭은 이슈를 저장할 때 다시 그리지 않고, 보일 때 새 값을 그린다', async ({}, info) => {
  await vault(info, async page => {
    const result = await page.evaluate(async () => {
      const { host, app } = window as any;
      const wait = (ms: number) => new Promise(done => setTimeout(done, ms));
      const hidden = [];
      for (let i = 0; i < 3; i++) {
        const leaf = app.workspace.getLeaf('tab');
        await leaf.setViewState({ type: 'mi-structure', active: true, state: { ref: '' } });
        await wait(500);
        hidden.push(leaf);
      }
      const front = app.workspace.getLeaf('tab');
      await front.setViewState({ type: 'mi-tasks', active: true, state: { ref: '' } });
      await wait(800);
      let changes = 0;
      const observer = new MutationObserver(records => { changes += records.length; });
      for (const leaf of hidden) observer.observe(leaf.view.containerEl, { subtree: true, childList: true });
      const issue = host.context.data.issues.get('T-0001');
      await host.context.data.commit('제목 바꾸기', [{ path: issue.path, fields: { title: '바뀐 합성 제목' } }]);
      await wait(800);
      observer.disconnect();
      app.workspace.setActiveLeaf(hidden[0], { focus: true });
      await wait(600);
      return { changes, fresh: hidden[0].view.containerEl.textContent.includes('바뀐 합성 제목') };
    });
    expect(result).toEqual({ changes: 0, fresh: true });
  });
});

test('HTML을 길게 고쳐도 되돌리기 이력이 메모리를 끝없이 쓰지 않는다', async ({}, info) => {
  await vault(info, async page => {
    await page.evaluate(path => { (window as any).host.context.openFile(path); }, html);
    await page.waitForTimeout(1500);
    await page.evaluate(path => { (window as any).host.context.htmlAction(path, 'edit'); }, html);
    const source = page.locator('.mi-html textarea').first();
    await expect(source).toBeVisible();
    const rss = async () => { await collect(page); return page.evaluate(() => (window as any).process.memoryUsage().rss / 1048576); };
    const type = () => source.evaluate((el: HTMLTextAreaElement) => {
      el.focus();
      el.setSelectionRange(100, 100);
      for (let i = 0; i < 300; i++) document.execCommand('insertText', false, '가');
    });
    await type();
    const before = await rss();
    await type();
    // The second 300 keys cost about 190 MB when every key keeps the whole file.
    expect(await rss() - before).toBeLessThan(80);
  });
});
