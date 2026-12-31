import type { Grid } from '../plugin/src/editor/excel/bridge';
import type { Locator, Page } from '../plugin/node_modules/@playwright/test/index.js';
import { desktop, main, nav, openNote, tick } from './auroraHarness';
import {cp,mkdir,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {repo} from '../tools/vault-fixtures.mjs'
import { onRendererError, openJournal,test,expect,copyBuiltPlugin,withIsolatedVault,closeTrustSettings } from './harness'
const out=join(repo,'qa/screens/021/access')
test('S12 Ctrl K, Ctrl P, 표시 설정, S14 플러그인 해제',async({},info)=>{
 let root=''
 await mkdir(out,{recursive:true})
 await withIsolatedVault('MI-Access',info,async vault=>{
 root=vault
 await cp(join(repo,'sample-vault'),vault,{recursive:true})
 const config=join(vault,'.obsidian')
 await cp(join(repo,'theme/MI Graphite'),join(config,'themes/MI Graphite'),{recursive:true})
 await writeFile(join(config,'appearance.json'),JSON.stringify({cssTheme:'MI Graphite',theme:'obsidian'}))
 await copyBuiltPlugin(vault)
 await writeFile(join(config,'plugins/mi-planner/data.json'),JSON.stringify({firstRunDone:true,density:'compact',name:'나'}))
 },async p=>{
 const shot=(name:string)=>p.screenshot({path:join(out,name+'.png'),scale:'css'})
 const errors:string[]=[]
 let phase='시작'
 const diag=await p.context().newCDPSession(p)
 diag.on('Runtime.exceptionThrown',({exceptionDetails:e})=>console.log('exception',phase,e.text,e.exception?.description,e.url,e.stackTrace?.callFrames?.slice(0,3)))
 await diag.send('Runtime.enable')
 onRendererError(p, e=>errors.push(e.stack || e.message || String(e)))
 await p.waitForFunction(()=>window.app!.metadataCache.initialized&&window.app!.metadataCache.isCacheClean())
 await p.setViewportSize({width:1440,height:900})
 await p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click({timeout:8000})
 await closeTrustSettings(p)
 const main=p.locator('.mod-root .mi-root:visible').first()
 const focus=async()=>{await main.focus({timeout:3000})}
 try {
 await expect(main).toContainText('오검출')
 await expect(p.locator('.workspace-leaf-content[data-type=mi-nav]:visible')).toContainText('TSV Reveal 설비사 간 검출력 비교')
 await focus()
 await p.keyboard.press('Control+k')
 const input=p.locator('.mi-palette .pal input[type=search]:visible')
 await expect(input).toBeVisible()
 const metrics: { query: string; ms: number; found: boolean }[]=[]
 for(const [q,target] of [['단축키 도움말','단축키 도움말'],['T-0510','외곽 오검출'],['오검출','T-0510'],['정TD','T-0510'],['100010','2D INSP'],['2D INSP','100010'],['VIA_02','100010'],['OP-12','100010'],['설비사 간 검출력 비교','TSV Reveal 설비사 간 검출력 비교']]){
 const elapsed=await input.evaluate(async (el: HTMLInputElement,[query,expected])=>{
 const start=performance.now()
 el.value=query
 el.dispatchEvent(new Event('input',{bubbles:true}))
 const found=()=>Array.from(document.querySelectorAll('.mi-palette .pal [role=option]')).some(x=>x.textContent?.includes(expected))
 while(!found()&&performance.now()-start<1000)await new Promise(requestAnimationFrame)
 return {query,ms:performance.now()-start,found:found()}
 },[q,target])
 console.log(elapsed)
 expect(elapsed.found,q).toBe(true)
 expect.soft(elapsed.ms,q).toBeLessThanOrEqual(100)
 metrics.push(elapsed)
 }
 await writeFile(join(out,'query.json'),JSON.stringify(metrics,null,2))
 await shot('find')
 await input.press('ArrowDown')
 await expect(p.locator('.mi-palette .pal .pi.on')).toHaveCount(1)
 await input.press('Escape')
 await focus()
 await p.keyboard.press('Control+p')
 const prompt=p.locator('.prompt-input:visible')
 await prompt.fill('MI: 찾기 팔레트',{timeout:4000})
 await expect(p.locator('.suggestion-item.is-selected')).toContainText('찾기 팔레트')
 await shot('command')
 await prompt.press('Enter')
 await expect(input).toBeVisible()
 await input.fill('T-0510')
 await input.press('Enter')
 await expect(p.locator('.mi-peek')).toContainText('T-0510')
 await p.keyboard.press('Escape')
 phase='밀도'
 for(const d of ['normal','cozy','compact']){
 await focus()
 await p.keyboard.press('Control+Shift+Period')
 await expect(main).toHaveAttribute('data-density',d)
 }
 phase='테마'
 for(const theme of ['light','dark']){
 await p.evaluate(()=>window.app.commands.executeCommandById('mi-planner:theme'))
 await expect(p.locator('body')).toHaveClass(new RegExp('theme-'+theme))
 }
 phase='설정'
 await p.evaluate(()=>window.app.commands.executeCommandById('mi-planner:settings'))
 await expect.poll(()=>p.context().pages().length).toBeGreaterThan(1)
 const tab=p.context().pages().find(w=>w!==p)!
 const toggle=tab.locator('.setting-item').filter({hasText:'줄 편집 단축키'}).locator('.checkbox-container')
 await toggle.click({timeout:4000})
 const prefs=async()=>{const text=await readFile(join(root,'.obsidian/plugins/mi-planner/data.json'),'utf8');return text.trim()?JSON.parse(text).editorShortcuts:undefined}
 await expect.poll(prefs).toBe(false)
 await toggle.click()
 await expect.poll(prefs).toBe(true)
 phase='설정 닫기'
 await tab.close()
 await p.bringToFront()
 const docs=['MI/일지/2026/2026-12-15.md','MI/이슈/T-0510.md','MI/제품/DEMO-HBM12/R12A.md',await p.evaluate(()=>app.vault.getMarkdownFiles().find(f=>f.path.endsWith('TSV Reveal 설비사 간 검출력 비교.md')).path)]
 const bytes=()=>Promise.all([...docs,'MI/제품/DEMO-HBM12/R12A.steps.tsv'].map(path=>readFile(join(root,path),'utf8')))
 const before=await bytes()
 phase='해제'
 await p.evaluate(async()=>{await app.plugins.disablePluginAndSave('mi-planner')})
 expect(await p.evaluate(()=>Boolean(app.plugins.plugins['mi-planner']))).toBe(false)
 phase='원문'
 for(const [i,path] of docs.entries()){
 await p.evaluate(async path=>{const leaf=app.workspace.getLeaf('tab');await leaf.setViewState({type:'markdown',active:true,state:{file:path,mode:'preview'}});await app.workspace.revealLeaf(leaf)},path)
 const view=p.locator('.mod-root [data-type=markdown]:visible').last()
 await expect(view).toContainText(['외곽 오검출','T-0510','R12A','배경'][i])
 if(!i)for(const [mark,glyph] of [['*','★'],['!','!']]){
 const box=view.locator('[data-task="'+mark+'"] input.task-list-item-checkbox:visible').first()
 await expect(box).toBeVisible()
 expect(await box.evaluate(el=>getComputedStyle(el,'::after').content)).toContain(glyph)
 }
 await shot('native-'+i)
 }
 expect(await bytes()).toEqual(before)
 expect(errors).toEqual([])
 }catch(e){console.error(String(e).slice(0,500));await shot('debug');throw e}
 })
})

const paletteKeys = ['Control+k', 'Control+Space'];
const palette = (p: Page) => p.locator('.mi-palette .pal:visible');
async function checkPalette(p: Page, key: string) {
  await p.keyboard.press(key);
  await expect(palette(p), key).toHaveCount(1, {timeout:1500});
  await expect(palette(p).locator('input')).toBeFocused();
}
async function cancelPalette(p: Page, origin: Locator) {
  await p.keyboard.press('Escape');
  await expect(palette(p)).toHaveCount(0);
  await tick(p);
  await expect(origin).toBeFocused();
}

for (const key of paletteKeys) {
  test('WP25-3 편집 중 찾기 · ' + key, async ({}, info) => {
    await desktop(info, async p => {
      const exercise = async (target: Locator) => {
        await target.focus();
        await expect(target).toBeFocused();
        await checkPalette(p, key);
        await cancelPalette(p, target);
      };
      await openNote(p);
      const body = main(p).locator('.le').first();
      const text = body.locator('.le-t').filter({hasText:'DEMO-HBM12 R12A'}).first();
      await text.click();
      await p.keyboard.press('Home');
      await p.keyboard.press('Shift+End');
      await p.keyboard.press('Control+b');
      await p.keyboard.press('End');
      await p.keyboard.press('Shift+Home');
      const selected = () => p.evaluate(() => [getSelection()?.toString(),getSelection()?.anchorOffset,getSelection()?.focusOffset]);
      const before = await selected();
      expect(before[0]).toBeTruthy();
      const markup = await text.innerHTML();
      for (const opts of [{isComposing:true},{keyCode:229},{repeat:true}]) {
        await body.dispatchEvent('keydown',{key:key.endsWith('k')?'k':' ',code:key.endsWith('k')?'KeyK':'Space',ctrlKey:true,...opts});
        await expect(palette(p)).toHaveCount(0);
      }
      await body.dispatchEvent('compositionstart');
      await p.keyboard.press(key);
      await expect(palette(p)).toHaveCount(0);
      await body.dispatchEvent('compositionend',{data:''});
      await tick(p);
      await p.keyboard.press(key);
      expect(await text.innerHTML()).toBe(markup);
      await expect(palette(p)).toHaveCount(1);
      await expect(palette(p).locator('input')).toBeFocused();
      await p.keyboard.press(key);
      await expect(palette(p)).toHaveCount(0);
      await expect(body).toBeFocused();
      expect(await selected()).toEqual(before);
      await checkPalette(p, key);
      await palette(p).locator('input').fill('T-');
      await palette(p).getByText('이슈 더 보기').click();
      await expect.poll(() => palette(p).locator('.pi').count()).toBeGreaterThan(7);
      await cancelPalette(p, body);
      expect(await selected()).toEqual(before);
      expect(await text.innerHTML()).toBe(markup);
      await p.keyboard.press(key === 'Control+k' ? 'Control+Backslash' : 'Control+Shift+n');
      await expect(text.locator('b')).toHaveCount(0);
      await text.click({button:'right'});
      const menu = p.locator('.menu:visible');
      await expect(menu.getByText('서식 지우기',{exact:true})).toBeVisible();
      await menu.getByText(/^편집기 단축키$/).click();
      await exercise(body);
      const title = main(p).locator('[data-note-title]');
      await title.focus();
      await title.evaluate((el: HTMLInputElement) => el.setSelectionRange(1, 4, 'backward'));
      await exercise(title);
      expect(await title.evaluate((el: HTMLInputElement) => [el.selectionStart,el.selectionEnd,el.selectionDirection])).toEqual([1,4,'backward']);
      await exercise(main(p).locator('.col-cell .le').nth(1));
      await exercise(main(p));
      for (const [selector, kind] of [['','today'], ['[data-date="2026-12-14"]','day'], ['','week']]) {
        if (kind === 'week' || kind === 'today') await openJournal(p, kind === 'week' ? 'week' : 'day');
        else await nav(p).locator(selector).click();
        const pane = p.locator('.mod-root .mi-jr:visible');
        await exercise(pane.locator(kind === 'week' ? '.jr-day[data-day="2026-12-14"] .le' : '.jr-days:not(.mi-ghost) .jr-day.selected .jr-editor:visible .le'));
      }
      await openJournal(p, 'month');
      await main(p).locator('[data-day="2026-12-14"]').getByRole('button',{name:/일지 편집/}).click();
      await exercise(main(p).locator('[data-day-panel] .le'));
      await p.keyboard.press('Escape');
      await p.evaluate(()=>{(window as any).app.commands.executeCommandById('mi-planner:new-html')});
      await p.locator('.modal input[aria-label="노트 제목"]').fill('검색 시험');
      await p.locator('.modal button[type=submit]').click();
      await nav(p).locator('[data-node="MI/노트/검색 시험.md"]').click({button:'right'});
      await p.getByRole('menuitem',{name:'수정',exact:true}).click();
      const source = main(p).getByLabel('HTML 원문');
      await source.fill('편집 초안');
      await exercise(source);
      await expect(source).toHaveValue('편집 초안');
    });
  });

  test('WP25-3 표 선택과 셀 입력 · ' + key, async ({}, info) => {
    await desktop(info, async p => {
      await openNote(p);
      const grid = main(p).locator('[data-excel-id=t1]');
      const cell = grid.locator('tr').nth(1).locator('td').nth(1);
      const range = () => grid.evaluate(el => (el as Grid)._selection!());
      await cell.click();
      const before = await range();
      await p.keyboard.press(key);
      expect(await range()).toEqual(before);
      await expect(palette(p)).toHaveCount(1);
      await expect(palette(p).locator('input')).toBeFocused();
      await cancelPalette(p, cell);
      await p.keyboard.press('Control+Alt+Space');
      const column = await range();
      await checkPalette(p, key);
      await cancelPalette(p, grid.locator('tr').last().locator('td').nth(1));
      expect(await range()).toEqual(column);
      expect(await range()).toMatchObject({r0:0,r1:await grid.locator('tr').count()-1,c0:1,c1:1});
      await p.keyboard.press('Control+Shift+Space');
      expect(await range()).toMatchObject({r0:0,c0:0,r1:await grid.locator('tr').count()-1,c1:await grid.locator('tr').first().locator('td').count()-1});
      await cell.dblclick();
      await cell.locator('textarea').fill('입력 유지');
      await cell.locator('textarea').dispatchEvent('compositionstart');
      await p.keyboard.press(key);
      await expect(palette(p)).toHaveCount(0);
      await cell.locator('textarea').dispatchEvent('compositionend',{data:''});
      await checkPalette(p, key);
      await cancelPalette(p, cell);
      await expect(cell).toHaveText('입력 유지');
    });
  });

  test('WP25-3B 탭 0개에서 전역 찾기 · ' + key, async ({}, info) => {
    await desktop(info, async p => {
      const types = () => p.evaluate(() => {
        const result: string[] = [];
        app.workspace.iterateRootLeaves(leaf => {result.push(leaf.view.getViewType())});
        return result;
      });
      const noContent = async () => {
        await expect.poll(async () => (await types()).filter(type=>type!=='empty')).toEqual([]);
        await p.locator('.mod-root .workspace-leaf-content[data-type=empty]').first().click({position:{x:12,y:12}});
        expect(await p.evaluate(()=>!!document.activeElement?.closest('.mi-root'))).toBe(false);
      };
      const closeTabs = async () => {
        await p.evaluate(() => {
          const leaves = [];
          app.workspace.iterateRootLeaves(leaf => {leaves.push(leaf)});
          for (const leaf of leaves) leaf.detach();
        });
        await noContent();
      };
      await closeTabs();
      console.log('root leaves', await types());
      expect(await p.evaluate(()=>app.commands.executeCommandById('mi-planner:palette'))).toBe(true);
      await expect(palette(p).locator('input')).toBeFocused();
      await p.keyboard.press('Escape');
      await noContent();
      await checkPalette(p,key);
      await p.keyboard.press('Escape');
      await noContent();
      await p.evaluate(()=>document.activeElement?.blur());
      expect(await p.evaluate(()=>document.activeElement===document.body)).toBe(true);
      await checkPalette(p,key);
      await p.keyboard.press('Escape');
      await expect(palette(p)).toHaveCount(0);
      await tick(p);
      await checkPalette(p,key);
      await palette(p).locator('input').fill('N-0001');
      await expect(palette(p).locator('.pi.on')).toContainText('TSV Reveal 설비사 간 검출력 비교');
      await p.keyboard.press('Enter');
      await expect(main(p).locator('[data-note-title]')).toHaveValue('TSV Reveal 설비사 간 검출력 비교');
      expect((await types()).filter(type=>type!=='empty')).toEqual(['mi-note']);
      await closeTabs();
      await checkPalette(p,key);
      await p.keyboard.press('Escape');
      await p.evaluate(()=>app.plugins.disablePluginAndSave('mi-planner'));
      await noContent();
      await p.keyboard.press(key);
      await expect(palette(p)).toHaveCount(0);
      await p.evaluate(()=>app.plugins.enablePluginAndSave('mi-planner'));
      await expect(nav(p).locator('[data-nav=today]')).toBeVisible();
      await closeTabs();
      await checkPalette(p,key);
    });
  });
}

test('WP25-3 기본 Markdown 링크와 찾기 유지', async ({}, info) => {
  await desktop(info, async p => {
    await p.evaluate(async () => {
      const file = await app.vault.create('기본 편집기.md','편집 확인');
      const leaf = app.workspace.getLeaf('tab');
      await leaf.openFile(file,{active:true,state:{mode:'source'}});
    });
    const native = p.locator('.mod-root [data-type=markdown]:visible');
    const body = native.locator('.cm-content:visible');
    await body.click();
    await p.keyboard.press('Control+k');
    await expect(body).toContainText('[]()');
    await expect(palette(p)).toHaveCount(0);
    await p.keyboard.press('Control+f');
    await expect(native.locator('input:visible').first()).toBeFocused();
    await expect(palette(p)).toHaveCount(0);
  });
});

for (const theme of ['dark','light']) test('WP25-3 Visual QA · ' + theme, async ({},info) => {
  await desktop(info, async p => {
    await openNote(p);
    await main(p).locator('.le-t').first().click();
    await checkPalette(p,'Control+Space');
    await palette(p).locator('input').fill('찾기 팔레트');
    await expect(palette(p).locator('.pi.on')).toContainText('찾기 팔레트');
    await tick(p);
    await p.screenshot({path:join(repo,'qa/screens/WP-25','palette-'+theme+'.png'),scale:'css'});
  },theme);
});

test('WP25-6 범위와 단축키',async({},info)=>{
 await withIsolatedVault('MI-BodyFind',info,async vault=>{
  await cp(join(repo,'sample-vault'),vault,{recursive:true})
  await copyBuiltPlugin(vault)
  await writeFile(join(vault,'.obsidian/plugins/mi-planner/data.json'),JSON.stringify({firstRunDone:true,name:'나'}))
  await writeFile(join(vault,'기본.md'),'합성 본문')
 },async p=>{
  p.setDefaultTimeout(6500)
  // Today shows the journal beside the tasks only on a wide tab.
  await p.setViewportSize({width:1600,height:900})
  await p.clock.setFixedTime(new Date('2026-12-15T09:10:00+09:00'))
  await p.waitForFunction(()=>window.app!.metadataCache.initialized&&window.app!.metadataCache.isCacheClean())
  await p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click()
  await closeTrustSettings(p)
  const bar=p.locator('.mi-find:not(.mi-ghost)')
  await p.locator('[data-nav=today]:visible').first().click()
  await p.locator('.mi-jr .jr-day.selected .le-t').first().click()
  const checkSearchKeys = async () => {
   for (const key of paletteKeys) {
    await checkPalette(p,key)
    await expect(bar).toHaveCount(0)
    await p.keyboard.press('Escape')
    await expect(palette(p)).toHaveCount(0)
    await tick(p)
   }
   await p.keyboard.press('Control+f')
   await expect(palette(p)).toHaveCount(0)
  }
  await checkSearchKeys()
  await expect(bar.getByLabel('찾기',{exact:true})).toBeFocused()
  await p.keyboard.press('Escape')
  await expect(bar).toHaveCount(0)
  for(const nav of ['today','tasks']){
   // the search pane replaces the MI sidebar, so bring the MI nav back first
   await p.evaluate(()=>{const w=window.app!.workspace;w.iterateAllLeaves(l=>{if(l.view.containerEl.querySelector('[data-nav=tasks]'))w.revealLeaf(l)})})
   await p.locator('[data-nav='+nav+']:visible').first().click()
   if(nav==='today') await p.locator('.mi-jr .jr-day.selected .le-t').first().click()
   else await p.locator('.mod-root .mi-root:visible').first().click({position:{x:8,y:8}})
   await p.keyboard.press('Control+Shift+f')
   await expect(bar).toHaveCount(0)
   await expect(p.locator('.workspace-leaf-content[data-type=search] input:visible').first()).toBeFocused()
   await p.keyboard.press('Escape')
  }
  await p.evaluate(()=>{const w=window.app!.workspace;w.iterateAllLeaves(l=>{if(l.view.containerEl.querySelector('[data-nav=tasks]'))w.revealLeaf(l)})})
  await p.locator('[data-nav=today]:visible').first().click()
  await p.locator('.mi-jr .jr-day.selected .le-t').first().click()
  await p.keyboard.press('Control+f')
  await bar.getByRole('button',{name:'바꾸기와 찾기 옵션'}).click()
  await bar.getByText('전체 노트',{exact:true}).click()
  await bar.getByLabel('찾기',{exact:true}).fill('외곽')
  await expect(bar.locator('[data-find-group]').first()).toBeVisible()
  await p.keyboard.press('Escape')
  await p.evaluate(async()=>{const app=window.app!;await app.workspace.getLeaf('tab').openFile(app.vault.getFileByPath('기본.md')!)})
  await p.locator('.mod-root .cm-content:visible').first().click()
  for(const key of ['Control+f','Control+Shift+f']){
   await p.keyboard.press(key); await expect(bar).toHaveCount(0); await p.keyboard.press('Escape')
  }
  await p.evaluate(()=>{const w=window.app!.workspace;const leaves:typeof w.activeLeaf[]=[];w.iterateRootLeaves(leaf=>{leaves.push(leaf)});for(const leaf of leaves)leaf?.detach();(document.activeElement as HTMLElement)?.blur()})
  await expect(p.locator('.mod-root .mi-root:visible')).toHaveCount(0)
  await checkSearchKeys()
  await expect(bar.getByLabel('찾기',{exact:true})).toBeFocused()
  await expect(bar.getByText('전체 노트',{exact:true})).toHaveAttribute('aria-pressed','true')
 })
})
