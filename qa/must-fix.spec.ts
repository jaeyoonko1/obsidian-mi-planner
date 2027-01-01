import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { frontmatter, repo } from '../tools/vault-fixtures.mjs';
import { openJournal, closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

const trust = /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/;
const input = (p: Page) => p.locator('.mi-palette input[type=search]');
const nav = (p: Page, kind: string) => p.locator('[data-type=mi-nav]:visible [data-nav=' + kind + ']');
const config = async (vault: string, ready = true, theme = '', light = false) => {
  const dir = join(vault, '.obsidian');
  await copyBuiltPlugin(vault);
  await writeFile(join(dir, 'community-plugins.json'), '["mi-planner"]');
  if (theme) await cp(join(repo, 'theme', theme), join(dir, 'themes', theme), { recursive:true });
  await writeFile(join(dir, 'appearance.json'), JSON.stringify({ cssTheme: theme, theme: light ? 'moonstone' : 'obsidian' }));
  if (ready) await writeFile(join(dir, 'plugins/mi-planner/data.json'), JSON.stringify({ name:'합성', firstRunDone:true }));
};
async function enable(p: Page) {
  p.setDefaultTimeout(8000);
  await p.setViewportSize({width:1440, height:900});
  await p.clock.setFixedTime(new Date('2026-12-15T09:00:00+09:00'));
  await p.getByRole('button',{name:trust}).click();
  await closeTrustSettings(p);
  await expect(nav(p,'tasks')).toBeVisible();
}
async function palette(p: Page) {
  await p.keyboard.press('Control+k');
  await expect(input(p)).toBeVisible();
  await expect(input(p)).toBeFocused();
}

test('마우스 완료 뒤 연속 되돌리기와 찾기, 일반 노트의 기본 단축키', async ({},info) => {
  await withIsolatedVault('MI-Keys',info,async vault => {
    await cp(join(repo,'sample-vault/MI'),join(vault,'MI'),{recursive:true});
    await writeFile(join(vault,'일반.md'),'일반 노트');
    await config(vault);
  },async p => {
    await enable(p);
    await nav(p,'tasks').click();
    const row = (id:string) => p.locator('#tl2 [data-iss="'+id+'"]');
    for (const id of ['T-0509','T-0512']) {
      await row(id).locator('[data-a=toggle]').click();
      await expect(row(id)).toHaveCount(0);
    }
    for (const id of ['T-0512','T-0509']) {
      await p.keyboard.press('Control+z');
      await expect(row(id)).toBeVisible();
    }
    await palette(p);
    await p.keyboard.press('Control+k');
    await expect(input(p)).toHaveCount(0);
    await palette(p);
    await expect(input(p)).toHaveCount(1);
    await p.keyboard.press('Escape');
    const sidebar = p.locator('[data-type=mi-nav]:visible #side');
    await sidebar.evaluate(el => el.prepend(document.createElement('input')));
    const field = sidebar.locator(':scope > input');
    await field.focus();
    await p.keyboard.type('abc');
    await p.keyboard.press('Control+z');
    await expect(field).not.toHaveValue('abc');
    await palette(p);
    await expect(input(p)).toHaveCount(1);
    await p.keyboard.press('Escape');
    await expect(input(p)).toHaveCount(0);
    await expect(field).toBeFocused();
    await p.evaluate(async () => {
      const {workspace,vault} = window.app!;
      await workspace.getLeaf('tab').openFile(vault.getFileByPath('일반.md')!,{active:true,state:{mode:'source'}});
    });
    const native = p.locator('[data-type=markdown]:visible .cm-content').first();
    await native.click();
    await p.keyboard.press('Control+k');
    await expect(native).toContainText('[]()');
    await expect(input(p)).toHaveCount(0);
    await p.keyboard.press('Control+z');
    await expect(native).not.toContainText('[]()');
  });
});

test('주간 드래그 뒤 추가 클릭 없이 계획일과 일지 복원 후 찾기', async ({},info) => {
  let root = '';
  await withIsolatedVault('MI-Drag',info,async vault => {
    root = vault;
    await cp(join(repo,'sample-vault/MI'),join(vault,'MI'),{recursive:true});
    await config(vault);
  },async p => {
    await enable(p);
    await openJournal(p, 'week');
    const week = p.locator('.mod-root .mi-jr[data-view=week]:visible');
    const issue = () => readFile(join(root,'MI/이슈/T-0509.md'),'utf8');
    const day = () => readFile(join(root,'MI/일지/2026/2026-12-15.md'),'utf8');
    const original = await day();
    await week.locator('[draggable=true][data-iss=T-0509]').dragTo(week.locator('.jr-day[data-day="2026-12-16"]'),{targetPosition:{x:72,y:16}});
    await expect.poll(issue).toMatch(/planned: ["']?2026-12-16/);
    await expect.poll(day).not.toContain('[[T-0509]]');
    await expect(week.locator('.toast button')).toBeVisible();
    await p.keyboard.press('Control+z');
    await expect.poll(issue).toMatch(/planned: ["']?2026-12-15/);
    await expect.poll(day).toBe(original);
    await palette(p);
  });
});

for (const sample of [false,true]) test(sample ? '명시적 예시와 수정본 보호' : '첫 화면은 예시 없이 시작', async ({},info) => {
  let root = '';
  await withIsolatedVault('MI-Welcome',info,async vault => {
    root = vault;
    await config(vault,false);
  },async p => {
    await enable(p);
    const guide = p.locator('.mi-guide');
    await expect(guide).toBeVisible();
    await expect(guide.locator('input,select')).toHaveCount(0);
    await expect.poll(async () => JSON.parse(await readFile(join(root,'.obsidian/plugins/mi-planner/data.json'),'utf8').catch(() => 'null')))
      .toMatchObject({name:'나',firstRunDone:true,density:'compact',start:'today'});
    const counts = () => p.evaluate(() => {
      const data = (window.app!.plugins.plugins['mi-planner'] as any).host.context.data;
      return [data.issues.size, data.plans.size, window.app!.vault.getMarkdownFiles().filter(file =>
        file.path.startsWith('MI/제품/') && file.name === '_제품.md').length];
    });
    if (!sample) {
      await expect(guide).toContainText('오늘 일지에 한 줄 쓰기');
      await palette(p);
      await p.keyboard.press('Escape');
      await expect(guide.locator('[role=status]')).toHaveText('0 / 5');
      return expect.poll(counts).toEqual([0,0,0]);
    }
    await guide.getByText('예시 데이터로 둘러보기').click();
    await expect(guide.getByText('예시 데이터 지우기')).toBeEnabled();
    await expect.poll(counts).toEqual([21,4,3]);
    await expect(guide.locator('[role=status]')).toHaveText('0 / 5');
    await guide.getByText('예시 데이터 지우기').click();
    await p.locator('.mi-sample-confirm').getByText('취소').click();
    await expect(guide.getByText('예시 데이터 지우기')).toBeEnabled();
    await expect.poll(counts).toEqual([21,4,3]);
    // A line typed a moment before is the user's own, and must not stop the rest from going.
    const typed = 'MI/노트/연구 개발/편광 조건 실험 노트.md';
    await p.evaluate(path => window.app!.workspace.openLinkText(path,''),typed);
    await p.locator('.mi-note .le:visible .le-t').last().click();
    await p.keyboard.press('Control+End');
    await p.keyboard.press('Enter');
    await p.keyboard.insertText('내가 더한 줄');
    await p.evaluate(async () => {
      const app = window.app!;
      await app.vault.process(app.vault.getFileByPath('MI/이슈/T-0509.md')!, text => text + '\n수정본');
      const id = Object.keys(app.commands.commands).find(id => app.commands.commands[id].name === 'MI: 예시 데이터 치우기');
      if (!id || !(app.commands as any).executeCommandById(id)) throw Error('예시 치우기 명령 누락');
    });
    await expect(p.locator('.mi-sample-confirm')).toBeVisible();
    await p.locator('.mi-sample-confirm').getByRole('button',{name:'휴지통으로 옮기기',exact:true}).click();
    // Each file goes to the system trash in turn.
    await expect.poll(counts, {timeout:30000}).toEqual([1,0,0]);
    expect(await readFile(join(root,'MI/이슈/T-0509.md'),'utf8')).toContain('수정본');
    expect(await readFile(join(root,typed),'utf8')).toContain('내가 더한 줄');
    await expect.poll(() => p.evaluate(async () => {
      const adapter = window.app!.vault.adapter;
      return Promise.all(['MI/첨부/w03-edge-compare.png','MI/제품/DEMO-HBM12','MI/노트/연구 개발',
        'MI/_설명서.md','MI/.mi/schema.json'].map(path=>adapter.exists(path)));
    // Startup now prepares the guide and schema before sample insertion, so neither belongs to the sample.
    // The folder of the note with the typed line stays with it.
    }), {timeout:30000}).toEqual([false,false,true,true,true]);
  });
});

for (const theme of ['', 'MI Graphite', 'MI Aurora']) test('찾기와 상태 표시줄 · '+(theme || '기본'), async ({},info) => {
  await withIsolatedVault('MI-Layout',info,async vault => {
    await cp(join(repo,'sample-vault/MI'),join(vault,'MI'),{recursive:true});
    await config(vault,true,theme,theme === 'MI Graphite');
  },async p => {
    await enable(p);
    await nav(p,'tasks').click();
    await p.locator('[data-type=mi-tasks]:visible .vh [data-a=add]').click();
    const add = p.locator('[data-type=mi-tasks]:visible [data-inline-create]');
    const hit = () => add.evaluate(button => {
      const r = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    });
    const overlapMatches = (count = 3) => p.evaluate(count => {
      const bar = document.querySelector('.status-bar')!.getBoundingClientRect();
      const roots = Array.from(document.querySelectorAll('.mi-host-content > .mi-root')).filter(el => el.getClientRects().length);
      return roots.length >= count && roots.every(el => {
        const box = el.getBoundingClientRect();
        const expected = box.left < bar.right && box.right > bar.left
          ? Math.max(0,Math.min(box.bottom,bar.bottom)-Math.max(box.top,bar.top)) : 0;
        return Math.abs(parseFloat(getComputedStyle(el).paddingBottom)-expected)<1;
      });
    },count);
    // The theme arrives after the first measurement; no resize may be needed to settle.
    await expect.poll(() => overlapMatches(2)).toBe(true);
    for (const width of [1440,720]) {
      await p.setViewportSize({width,height:width === 1440 ? 900 : 800});
      if (width === 720) await p.evaluate(() => window.app!.workspace.leftSplit.collapse());
      await expect.soft.poll(hit).toBe(true);
      if (width === 1440) await p.screenshot({path:join(repo,'qa/screens/WP-52',(theme || 'default')+'-tasks.png')});
      await palette(p);
      for (const selector of ['.modal','.modal-content']) {
        await expect.soft.poll(() => p.locator('.mi-palette '+selector).evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
      }
      if (width === 1440) await p.screenshot({path:join(repo,'qa/screens/WP-52',(theme || 'default')+'-palette.png')});
      await p.keyboard.press('Escape');
    }
    await p.setViewportSize({width:1440,height:900});
    await p.evaluate(async () => {
      const ws = window.app!.workspace;
      ws.leftSplit.expand();
      const right = ws.createLeafBySplit(ws.activeLeaf!, 'vertical');
      const note = (window.app!.plugins.plugins['mi-planner'] as any).host.context.data.notes.values().next().value;
      await right.setViewState({type:'mi-note', active:true, state:{ref:note.id,file:note.path}});
    });
    await expect(p.locator('[data-type=mi-note]:visible .le').first()).toBeVisible();
    await expect(nav(p,'tasks')).toBeVisible();
    await expect.poll(() => overlapMatches()).toBe(true);
    await p.locator('.status-bar').evaluate(el => { el.style.minHeight='48px'; el.style.minWidth='75vw'; });
    await expect.poll(() => overlapMatches()).toBe(true);
    await expect.poll(hit).toBe(true);
    await p.locator('.status-bar').evaluate(el => el.style.display='none');
    await expect.poll(() => overlapMatches()).toBe(true);
    await expect(p.locator('[data-type=mi-tasks]:visible .mi-host-content > .mi-root')).toHaveCSS('padding-bottom','0px');
  });
});

test('3200개 첫 색인 중 설정 닫기와 다시 열었을 때 첫 Ctrl+K', async ({},info) => {
  await withIsolatedVault('MI-Cold',info,async vault => {
    await config(vault);
    const dir = join(vault,'MI/노트/합성');
    await mkdir(dir,{recursive:true});
    for (let i=0;i<3200;i+=32) await Promise.all(Array.from({length:32},(_,j) => {
      const id = 'N-'+String(i+j+1).padStart(4,'0');
      return writeFile(join(dir,id+'.md'),frontmatter({mi_type:'note',mi_id:id,mi_order:i+j+1,tags:['mi']},'- 합성 '+id));
    }));
  },async p => {
    await p.evaluate(() => {
      // Force a cold metadata cache even on hosts that finish indexing before trust.
      const cache = window.app!.metadataCache;
      const original = cache.getFileCache.bind(cache);
      cache.getFileCache = file => file.path.startsWith('MI/노트/') ? null : original(file);
      const observer = new PerformanceObserver(list => {
        if (!list.getEntriesByName('mi-planner:index:scan').length) return;
        observer.disconnect();
        cache.getFileCache = original;
      });
      observer.observe({entryTypes:['measure']});
    });
    const settings = p.context().waitForEvent('page',{timeout:10000});
    await p.getByRole('button',{name:trust}).click();
    const popup = await settings;
    // Close the window itself: this is what drops in-flight file callbacks.
    await popup.evaluate(() => {
      window.opener?.performance.mark('qa:close-settings');
      setTimeout(() => window.close(),0);
    });
    await expect.poll(() => popup.isClosed(),{timeout:10000}).toBe(true);
    await p.bringToFront();
    const count = () => p.evaluate(() => (window.app!.plugins.plugins['mi-planner'] as any)?.host?.data?.notes.size);
    await expect.poll(count,{timeout:30000}).toBe(3200);
    expect(await p.evaluate(() => {
      const scan = performance.getEntriesByName('mi-planner:index:scan')[0] as PerformanceMeasure;
      const parallel = performance.getEntriesByName('mi-planner:index:parallel')[0];
      return scan.detail.missing === 3200 && performance.getEntriesByName('qa:close-settings')[0].startTime < parallel.startTime+parallel.duration;
    })).toBe(true);
    await p.reload();
    await expect(p.locator('.mod-root .mi-host-content > .mi-root:visible').first()).toBeVisible({timeout:30000});
    await p.keyboard.press('Control+k');
    await expect.poll(count,{timeout:30000}).toBe(3200);
    await expect(input(p)).toBeVisible();
    await expect(input(p)).toBeFocused();
    await input(p).fill('N-3200');
    await expect(p.locator('.mi-palette [role=option]').first()).toContainText('N-3200');
  });
});
