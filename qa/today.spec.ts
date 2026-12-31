import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page, TestInfo } from '../plugin/node_modules/@playwright/test/index.js';
import { EVAL_PATH, evaluationApi, parseEvaluations } from '../plugin/src/core/eval/evalData';
import { repo } from '../tools/vault-fixtures.mjs';
import { onRendererError, closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

const date = '2026-12-15';
const journal = 'MI/일지/2026/' + date + '.md';
const issue = (id: string) => 'MI/이슈/' + id + '.md';
const item = (p: Page, text: string) => p.locator('.menu:visible').getByText(text, {exact:true}).first();
const today = (p: Page) => p.locator('.mod-root .mi-jr:visible');

async function run(info: TestInfo, theme: string, mode: string, exercise: (p: Page, vault: string) => Promise<void>) {
  let root = '';
  await withIsolatedVault('MI-Today', info, async vault => {
    root = vault;
    await cp(join(repo,'sample-vault'), vault, {recursive:true,filter:path=>!path.endsWith('workspace.json')});
    const config = join(vault,'.obsidian');
    if (theme) await cp(join(repo,'theme',theme),join(config,'themes',theme),{recursive:true});
    await writeFile(join(config,'appearance.json'), JSON.stringify({cssTheme:theme,theme:mode==='dark'?'obsidian':'moonstone'}));
    await copyBuiltPlugin(vault);
    await writeFile(join(config,'plugins/mi-planner/data.json'),JSON.stringify({name:'나',firstRunDone:true,density:'normal',start:'today'}));
    const db = parseEvaluations(null);
    const api = evaluationApi(db,()=>{});
    api.createEvaluation({name:'합성 평가',request_id:'synthetic',template_id:1,excluded:[],
      equipment:[{name:'EQ-A',vendor:null}],lots:[{lot_no:'LOT-A',wafers:['01','02']}]});
    api.setEvalWarnHours(1,{inspection_wait:4,review_wait:4});
    const ago = (hours:number) => new Date(Date.parse(date+'T09:00:00+09:00')-hours*3600000).toISOString();
    api.moveEvalCells(1,{moves:[{cell_id:1,stage_key:'inspection_wait',at:ago(10)},{cell_id:2,stage_key:'review_wait',at:ago(5)}]});
    await mkdir(join(vault,'MI/평가'),{recursive:true});
    await writeFile(join(vault,EVAL_PATH),JSON.stringify(db));
  }, async p => {
    p.setDefaultTimeout(6000);
    const errors: string[] = [];
    onRendererError(p, e=>errors.push(e.message));
    await p.setViewportSize({width:1440,height:900});
    await p.clock.setFixedTime(new Date(date+'T09:00:00+09:00'));
    await p.waitForFunction(()=>window.app!.metadataCache.initialized && window.app!.metadataCache.isCacheClean());
    await p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    await closeTrustSettings(p);
    try {
      expect(await p.evaluate(()=>window.require('electron').ipcRenderer.sendSync('version'))).toBe('1.13.7');
      await expect(today(p).locator('[data-a=scope]')).toBeVisible();
      await expect(p.locator('body')).toHaveClass(new RegExp('theme-'+mode));
      await exercise(p, root);
      expect(errors).toEqual([]);
    } catch (error) {
      await p.screenshot({path:info.outputPath('failure.png'),scale:'css'});
      throw error;
    }
  });
}

test('WP51 목록 · 완료 복구, 미루기, 파일 갱신 중 F2, 연속 입력, 메뉴와 범위 기억', async ({},info) => {
  await run(info,'','light',async (p,vault)=>{
    const view = today(p);
    const row = (id: string) => view.locator('[data-iss="'+id+'"]');
    const read = (path: string) => readFile(join(vault,path),'utf8');
    const first = row('T-0509');
    const before = await read(issue('T-0509'));
    await first.locator('[data-a=toggle]').click();
    await expect(first).toBeFocused();
    await expect(first).toHaveClass(/\bdone\b/);
    await p.keyboard.press('Control+z');
    await expect(view.locator('.toast')).toBeHidden();
    await expect(first.locator('[data-a=toggle]')).toHaveAttribute('aria-label','T-0509 완료');
    await expect.poll(()=>read(issue('T-0509'))).toBe(before);
    const late = row('T-0520');
    await late.press('t');
    await expect.poll(()=>read(issue('T-0520'))).toMatch(/^planned: "?2026-12-16"?$/m);
    expect(await read(issue('T-0520'))).toMatch(/^due: "?2026-12-12"?$/m);
    await expect(late).toHaveAttribute('data-bucket','late');
    await expect(late).toContainText('3일 지남');
    await first.press('F2');
    const rename = first.locator('[data-inline-input=title]');
    await rename.fill('조합 유지');
    await rename.dispatchEvent('compositionstart');
    await p.evaluate(async path=>{
      const vault = window.app!.vault;
      const file = vault.getFileByPath(path)!;
      await vault.modify(file,(await vault.read(file)).replace(/^title:.*$/m,'title: "다른 파일 변경"'));
    },issue('T-0511'));
    await expect(row('T-0511')).toContainText('다른 파일 변경');
    await expect(rename).toBeFocused();
    await expect(rename).toHaveValue('조합 유지');
    await rename.dispatchEvent('compositionend');
    await rename.press('Enter');
    await expect.poll(()=>read(issue('T-0509'))).toContain('조합 유지');
    const quick = view.locator('#qa');
    await first.press('n');
    await expect(quick).toBeFocused();
    await quick.fill('검사 ~2/31');
    await expect(view.locator('.today-hint')).toContainText('날짜를 읽지 못했어요');
    for (const text of ['연속 추가 하나','연속 추가 둘']) {
      await quick.fill(text+' @요청 ~내일 !');
      await quick.press('Enter');
      await expect(quick).toHaveValue('');
      await expect(quick).toBeFocused();
      const added = view.locator('[data-iss]').filter({hasText:text});
      await expect(added).toBeInViewport();
      const id = await added.getAttribute('data-iss');
      // The row appears before the journal is on disk.
      await expect.poll(async ()=>(await read(journal)).split('- [!] '+text+' [['+id+']]').length).toBe(2);
    }
    for (const [mark,value] of [['긴급','urgent'], ['별표','star'], ['별표','']]) {
      await first.click({button:'right'});
      await item(p,mark).click();
      if (value) await expect(first.locator('.today-mark.' + value)).toBeVisible();
      else await expect(first.locator('.today-mark')).toHaveCount(0);
    }
    for (const [field,value,expected] of [['담당자','나',/^assignee: ["']?나["']?\s*$/m],['상태','보류',/^status: ["']?hold["']?\s*$/m]] as const) {
      await first.click({button:'right'});
      await item(p,field).hover();
      if (!await item(p,field).evaluate(el=>el.closest('.menu-item')?.querySelector('.menu-item-icon.mod-submenu, .menu-item-submenu-indicator') != null)) {
        await item(p,value).waitFor({state:'visible',timeout:800}).catch(async error=>{
          if (error.name !== 'TimeoutError') throw error;
          await item(p,field).click();
        });
      }
      await item(p,value).click();
      await expect.poll(()=>read(issue('T-0509'))).toMatch(expected);
    }
    const scope = view.locator('[data-a=scope]');
    await scope.click();
    await item(p,'모두').click();
    await scope.click();
    await item(p,'중요·긴급만 보기').click();
    await expect(first).toHaveCount(0);
    await expect.poll(async()=>JSON.parse(await read('MI/.mi/state.json')).todayScope).toEqual({all:true,marked:true});
    await p.evaluate(()=>window.app!.workspace.getLeavesOfType('mi-today')[0].detach());
    await p.locator('[data-nav=today]:visible').click();
    await expect(scope).toContainText('모두 · 중요');
    await expect(first).toHaveCount(0);
  });
});

test('WP51 일지 · 선택 서식, 원본과 밀린 평가',async ({},info)=>{
  await run(info,'MI Aurora','dark',async(p,vault)=>{
    const view = today(p);
    const tools = view.locator('.jr-tools');
    const ribbon = tools.locator('.mi-ribbon:visible');
    await expect(tools).toBeVisible();
    await expect(ribbon.locator('[data-jr-format]')).toBeEnabled();
    await view.locator('.jr-day.selected .le-t').first().click();
    await p.keyboard.press('End');
    await p.keyboard.insertText('굵게');
    await p.keyboard.press('Shift+ArrowLeft');
    await p.keyboard.press('Shift+ArrowLeft');
    await expect(view.locator('.ftb:visible')).toBeVisible();
    await ribbon.locator('[data-jr-format]').click();
    await expect(ribbon.locator('[data-jr-format]')).toHaveAttribute('aria-expanded','true');
    await ribbon.locator('.jr-fmt [data-cmd=bold]').click();
    await expect.poll(()=>readFile(join(vault,journal),'utf8')).toContain('**굵게**');
    await p.keyboard.press('Escape');
    await expect(ribbon.locator('[data-jr-format]')).toBeEnabled();
    const command = async (name:string)=>{
      await view.locator('[data-jr-more]').click();
      await item(p,name).click();
    };
    await command('원문 보기');
    await expect(view.locator('pre.jr-raw:visible')).toContainText('**굵게**');
    await command('편집으로 돌아가기');
    await expect(view.locator('.jr-days:not(.mi-ghost) .jr-day.selected .jr-editor:visible .le')).toBeVisible();
    await expect(tools).toBeVisible();
    const stalled = view.locator('[data-stalled]');
    await expect(stalled.locator('.stall-row')).toHaveCount(2);
    await stalled.getByText('심각만',{exact:true}).click();
    await expect(stalled.locator('.stall-row')).toHaveCount(1);
    await stalled.getByText('전체',{exact:true}).click();
    await expect(stalled.locator('.stall-row')).toHaveCount(2);
  });
});

for (const theme of ['','MI Aurora']) for (const mode of ['light','dark']) {
  test('WP51 배치 · '+(theme||'기본')+' '+mode, async ({},info)=>{
    await run(info,theme,mode,async p=>{
      const view = today(p);
      await expect(view.locator('.today-step')).toHaveCount(7);
      await p.evaluate(()=>{window.app!.workspace.leftSplit.collapse();window.app!.workspace.rightSplit.collapse();});
      for (const width of [1440,1024,720,390]) {
        await p.setViewportSize({width,height:900});
        await p.evaluate(async()=>{await document.fonts.ready; await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
        const check = async () => expect(await view.evaluate(el=>[el,...el.querySelectorAll('.jr-main,.jr-list,.jr-editor,.le')]
          .filter(node=>node.clientWidth && node.scrollWidth>node.clientWidth).map(node=>node.className))).toEqual([]);
        await check();
        const toggle = view.locator('[data-jr-todo]');
        const list = view.locator('.jr-list');
        await expect(view.locator('.jr-days:not(.mi-ghost) .jr-day.selected .jr-editor:visible .le').first()).toBeVisible();
        if (width < 760) {
          if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
          await expect(list).toBeVisible();
          const input = list.locator('#qa');
          await expect(view).toHaveClass(/\bjr-overlay\b/);
          await input.fill('폭 변경 초안');
          await toggle.click();
          await expect(toggle).toHaveAttribute('aria-expanded', 'false');
          await toggle.click();
          await expect(input).toHaveValue('폭 변경 초안');
          await input.press('Escape');
          await expect(input).toHaveValue('');
          await expect(toggle).toHaveAttribute('aria-expanded', 'true');
          await p.keyboard.press('Escape');
          await expect(toggle).toHaveAttribute('aria-expanded', 'false');
          await expect(toggle).toBeFocused();
        } else if (await toggle.getAttribute('aria-expanded') === 'false') {
          await toggle.click();
          await expect(list).toBeVisible();
        }
        if (width===1440) await p.screenshot({path:join(repo,'qa/screens/WP-51',(theme?'aurora':'default')+'-'+mode+'.png'),scale:'css',animations:'disabled'});
      }
    });
  });
}
