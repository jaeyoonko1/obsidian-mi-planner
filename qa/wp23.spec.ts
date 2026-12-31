import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, type Page, type TestInfo } from '../plugin/node_modules/@playwright/test/index.mjs';
import { repo } from '../tools/vault-fixtures.mjs';
import { onRendererError, closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';
import { EVAL_PATH, evaluationApi, parseEvaluations } from '../plugin/src/core/eval/evalData';

const screens=join(repo,'qa/screens/WP-23');
const viewport={width:1440,height:900};
function fixture(large=false) {
  const db=parseEvaluations(null);
  const api=evaluationApi(db,()=>{});
  api.createEvaluation({name:'합성 평가 A',request_id:'synthetic',template_id:1,excluded:[],
    equipment:Array.from({length:large?50:2},(_,i)=>({name:large?'EQ-'+i:'EQ-'+(i?'B':'A'),vendor:null})),
    lots:Array.from({length:large?200:1},(_,i)=>({lot_no:large?'LOT-'+i:'LOT-A',wafers:large?['01']:['01','02']}))});
  if (!large) {
    api.setEvalWarnHours(1,{inspection_wait:4,review_wait:4});
    const ago=(hours:number)=>new Date(Date.now()-hours*3600000).toISOString();
    api.moveEvalCells(1,{moves:[{cell_id:1,stage_key:'inspection_wait',at:ago(10)},{cell_id:3,stage_key:'review_wait',at:ago(5)},{cell_id:4,stage_key:'closed'}]});
  }
  return db;
}
async function desktop(info:TestInfo,mode:string,run:(p:Page,read:()=>Promise<ReturnType<typeof fixture>>)=>Promise<void>) {
  let path='';
  await withIsolatedVault('MI-WP23-'+mode,info,async vault=>{
    await cp(join(repo,'sample-vault'),vault,{recursive:true});
    const config=join(vault,'.obsidian');
    await cp(join(repo,'theme/MI Graphite'),join(config,'themes/MI Graphite'),{recursive:true});
    await writeFile(join(config,'appearance.json'),JSON.stringify({cssTheme:'MI Graphite',theme:mode==='light'?'moonstone':'obsidian'}));
    await copyBuiltPlugin(vault);
    await writeFile(join(config,'plugins/mi-planner/data.json'),JSON.stringify({name:'나',firstRunDone:true,density:mode==='compact'?'compact':'normal'}));
    path=join(vault,EVAL_PATH);
    await mkdir(join(vault,'MI/평가'),{recursive:true});
    await writeFile(path,JSON.stringify(fixture(mode==='perf')));
  },async p=>{
    const errors:string[]=[];
    onRendererError(p, e=>{console.error(e.stack,e.message);errors.push(e.message);});
    p.setDefaultTimeout(6500);
    await p.setViewportSize(viewport);
    await p.waitForFunction(()=>window.app!.metadataCache.initialized && window.app!.metadataCache.isCacheClean());
    await p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    await expect(p.locator('[data-nav=evaluation]:visible')).toHaveCount(1);
    await closeTrustSettings(p);
    try {
      await run(p,async()=>JSON.parse(await readFile(path,'utf8')));
      expect(errors).toEqual([]);
    } catch(e) {
      console.log((await p.locator(".mi-eval-page").allInnerTexts()).join(" ").slice(0,500));
      await p.screenshot({path:info.outputPath('failure.png')});
      throw e;
    }
  });
}
const board=(p:Page)=>p.locator('.mi-eval-page:visible');
const openList=async(p:Page)=>{
  await p.locator('[data-nav=evaluation]:visible').click();
  await expect(board(p).locator('.eval-row')).toHaveCount(1);
};

test('WP-23 기능',async({},info)=>desktop(info,'functional',async(p,read)=>{
  await p.locator('[data-nav=today]:visible').click();
  const today=p.locator('.mi-eval-today:visible');
  await expect(today.locator('.stall-row')).toHaveCount(2);
  await today.getByText('심각만',{exact:true}).click();
  await expect(today.locator('.stall-row')).toHaveCount(1);
  await today.locator('.stall-row').click();
  const root=board(p);
  const cell=(id:number)=>root.locator(`td[data-id="${id}"]`);
  const click=(name:string)=>root.getByRole('button',{name,exact:true}).click();
  await expect(cell(1)).toHaveAttribute('aria-selected','true');
  await expect(root.locator('.eb-wstages li').first()).toContainText('검사대기');
  await expect(root.locator('.eb-hist li')).toHaveCount(1);
  await cell(1).evaluate(node=>node.dispatchEvent(new KeyboardEvent('keydown',{key:'e',isComposing:true,bubbles:true})));
  await expect(root.locator('.eb-pop')).toHaveCount(0);
  await cell(1).press('Shift+ArrowRight');
  await expect(root.locator('td.sel')).toHaveCount(2);
  await root.locator('[data-stage=inspection_done]').click();
  await root.locator('.eb-apply').click();
  await expect(cell(3)).toContainText('검사완료');
  await expect.poll(async()=>(await read()).eval_stage_log.length).toBe(5);
  await cell(1).press('Control+z');
  await expect(cell(3)).toContainText('리뷰대기');
  await cell(1).press('Control+Shift+z');
  await expect(cell(3)).toContainText('검사완료');
  await cell(1).click();
  await root.locator('#eb-f-scan_time').fill('2.5');
  await root.locator('#eb-f-scan_time').press('Enter');
  await root.locator('.eb-panel').getByText('OK',{exact:true}).click();
  await root.locator('.eb-panel textarea').fill('합성 메모');
  await root.locator('.eb-panel textarea').press('Control+Enter');
  await expect.poll(async()=>(await read()).eval_cells[0].note).toBe('합성 메모');
  expect((await read()).eval_cells[0].field_values).toEqual({repeatability:'ok',scan_time:2.5});
  await cell(1).press('e');
  await root.locator('.eb-pop [data-field=name]').fill('EQ-C');
  await root.locator('.eb-pop [data-field=name]').press('Enter');
  await expect(root.locator('.eb-col').first()).toContainText('EQ-C');
  await p.keyboard.press('Escape');
  await cell(1).press('l');
  await root.locator('.eb-pop [data-status=hold]').click();
  await p.keyboard.press('Escape');
  await expect(root.locator('.eb-band')).toContainText('보류');
  await cell(1).click({button:'right'});
  await p.locator('.menu').getByText('이 칸 평가에서 제외',{exact:true}).click();
  await expect(cell(1)).toContainText('제외');
  await cell(1).press('Shift+F10');
  await p.locator('.menu').getByText('평가에 포함하기',{exact:true}).click();
  await expect(cell(1)).toContainText('검사완료');
  await cell(1).press('Control+a');
  await root.locator('[data-keep=equipment-done]').click();
  await expect(root.locator('.eb-col .s-done')).toHaveCount(2);
  await root.locator('.eval-toast button').click();
  await expect(root.locator('.eb-col .s-active')).toHaveCount(2);
  await click('Lot별');
  await expect(root.locator('.eb-lots')).toBeVisible();
  await root.locator('.eb-lotbtn').click();
  await click('단계별');
  await expect(root.locator('.eb-stages li[data-id]')).toHaveCount(4);
  await click('남은 것만');
  await expect(root.locator('.eb-stages li[data-id]')).toHaveCount(3);
  await click('남은 것만');
  await click('설비별');
  await click('경고 기준');
  const threshold=root.locator('[data-key=inspection_done]');
  await threshold.fill('0');await threshold.press('Enter');
  await expect(threshold).toHaveAttribute('aria-invalid','true');
  await threshold.fill('3');await threshold.press('Enter');
  await expect(root.locator('.eb-lstatus')).toContainText('저장했어요');
  await threshold.press('Escape');
  await click('MOS에서 붙여넣기');
  await root.locator('.mos-paste').fill('Lot\tWafer\tEquipment\tStage\nLOT-A\t02\tEQ-C\t검사대기');
  await expect(root.locator('dialog[open] .sheet-f .pri')).toBeEnabled();
  await root.locator('dialog[open] .sheet-f .pri').click();
  await expect(cell(2)).toContainText('검사대기');
  await root.locator('.eval-toast button').click();
  await expect(cell(2)).toContainText('미배정');
  await click('새 마스터로 저장');
  await root.locator('.tpl-save input').fill('합성 복사');
  await root.locator('dialog[open] .sheet-f .pri').click();
  await click('‹ 평가 현황판');
  await click('템플릿 편집');
  await click('복사해서 새 템플릿');
  await root.locator('.tplname.wide').fill('시험 복사본');
  const firstRow=root.locator('.tplrow:not(.fld)').first();
  await firstRow.locator('.tplname').press('Alt+ArrowDown');
  await expect(firstRow.locator('.tplname')).toHaveValue('검사완료');
  await firstRow.locator('.tplsw').click();
  await root.locator('.tplpal button').first().click();
  await root.locator('.tpladd input').first().fill('합성 단계');
  await click('단계 추가');
  await expect(root.locator('.tplrow:not(.fld)')).toHaveCount(7);
  await root.locator('dialog[open] .sheet-f .pri').click();
  await expect(root.locator('.tplstat')).toContainText('바뀐 내용이 없어요');
  await root.locator('dialog[open] .sheet-h button').click();
  await click('평가 만들기');
  await root.locator('.sheet[open] input').fill('합성 평가 B');
  await click('다음');
  await root.locator('.sheet[open] textarea').fill('EQ-1\tTEST\nEQ-2');
  await click('다음');
  await root.locator('.sheet[open] textarea').fill('LOT-B  01,02');
  await click('다음');
  await root.locator('.eval-matrix input').first().press('ArrowRight');
  await p.keyboard.press('Space');
  await expect(root.locator('.eval-count')).toContainText('1개 제외');
  await root.locator('dialog[open] .sheet-f .pri').click();
  await expect(root.locator('.eval-title')).toContainText('합성 평가 B');
  await expect.poll(async()=>(await read()).evaluations.length).toBe(2);
  expect((await read()).eval_templates).toHaveLength(3);
  expect((await read()).evaluations[1].page_path).toBe('MI/평가/평가-2.md');
  expect(await p.evaluate(()=>window.app!.vault.getFileByPath('MI/평가/평가-2.md')?.path)).toBe('MI/평가/평가-2.md');
  await root.locator('td[data-id]').first().click();
  await root.locator('[data-stage=review_wait]').click();
  await p.evaluate(async path=>{
    const vault=window.app!.vault;
    const file=vault.getFileByPath(path)!;
    const db=JSON.parse(await vault.read(file));
    db.evaluations[1].name='외부 변경';
    await vault.modify(file,JSON.stringify(db));
  },EVAL_PATH);
  await click('편집본 따로 저장');
  await expect(root.locator('.eval-title')).toContainText('외부 변경');
  const backup=await p.evaluate(async()=>{
    const vault=window.app!.vault;
    const file=vault.getFiles().find(f=>f.path.startsWith('MI/평가/복구-'))!;
    return JSON.parse(await vault.read(file));
  });
  expect(backup.eval_cells[4].stage_key).toBe('review_wait');
  expect((await read()).eval_cells[4].stage_key).toBeNull();
}));


test('WP-23 성능',async({},info)=>desktop(info,'perf',async(p,read)=>{
  await openList(p);
  const samples=await p.evaluate(async()=>{
    const root=()=>document.querySelector<HTMLElement>('.mi-eval-page')!;
    const el=(selector:string)=>root()?.querySelector<HTMLElement>(selector);
    const frame=()=>new Promise(requestAnimationFrame);
    async function until(selector:string) {
      const start=performance.now();
      while(!el(selector)) {
        if (performance.now()-start>4000) throw new Error('화면 확인 실패 '+selector);
        await frame();
      }
      return el(selector)!;
    }
    const first:number[]=[],bulk:number[]=[];
    for (let i=0;i<30;i++) {
      const launch=await until('.eval-row button');
      const start=performance.now();
      launch.click();
      const cell=await until('td[data-id="1"]');
      if (!cell.offsetWidth || el('table')?.getAttribute('aria-rowcount')!=='201'||el('table')?.getAttribute('aria-colcount')!=='51') throw Error('50×200 격자 확인 실패');
      first.push(performance.now()-start);
      cell.click();
      await until('[data-mode=single]');
      el('td[data-r="1"][data-c="49"]')!.dispatchEvent(new MouseEvent('click',{bubbles:true,shiftKey:true}));
      await until('[data-mode=bulk]');
      if (root().querySelectorAll('td.sel').length!==100) throw Error('선택 크기 오류');
      const key=i%2?'review_wait':'inspection_wait';
      el('[data-stage='+key+']')!.click();
      const apply=el('.eb-apply')!;
      const t=performance.now();
      apply.click();
      const last=await until('td[data-r="1"][data-c="49"].st-'+(i%2?2:0));
      if (!last.offsetWidth || root().querySelectorAll('td.sel.st-'+(i%2?2:0)).length!==100) throw Error('100칸 변경 오류');
      bulk.push(performance.now()-t);
      if (i<29) el('.eval-title button')!.click();
    }
    return {first,bulk};
  });
  const percentile=(arr:number[])=>[...arr].sort((a,b)=>a-b)[Math.ceil(arr.length*.95)-1];
  const metrics={...samples,first95:percentile(samples.first),bulk95:percentile(samples.bulk)};
  console.log(JSON.stringify(metrics));
  await mkdir(screens,{recursive:true});
  await writeFile(join(screens,'performance.json'),JSON.stringify(metrics,null,2));
  expect(samples.first).toHaveLength(30);
  expect(samples.bulk).toHaveLength(30);
  expect(metrics.first95).toBeLessThanOrEqual(300);
  expect(metrics.bulk95).toBeLessThanOrEqual(200);
  await expect.poll(async()=>(await read()).eval_stage_log.length).toBe(3000);
  await board(p).locator('td[data-id="1"]').press('Control+End');
  await expect(board(p).locator('td[data-id="10000"]')).toBeFocused();
  await board(p).locator('td[data-id="10000"]').press('Control+Home');
  await expect(board(p).locator('td[data-id="1"]')).toBeFocused();
  await board(p).locator('td[data-id="1"]').press('Control+a');
  await expect(board(p).locator('.eb-ptitle')).toContainText('10,000');
}));

for (const mode of ['dark','light','compact']) test('WP-23 시각 '+mode,async({},info)=>desktop(info,mode,async p=>{
  await mkdir(screens,{recursive:true});
  await openList(p);
  await board(p).locator('.eval-row button').click();
  await expect(board(p).locator('td[data-id]')).toHaveCount(4);
  await expect(p.locator('body')).toHaveClass(new RegExp(mode==='light'?'theme-light':'theme-dark'));
  await expect(board(p).locator('.eb-big')).toHaveText('25%');
  await expect(board(p).locator('.eb-wstages li')).toHaveCount(2);
  await expect(board(p).locator('.eb-scroll')).toBeVisible();
  const shot=await p.screenshot({path:join(screens,mode+'.png'),scale:'css'});
  const browser=await chromium.launch({channel:'msedge',args:['--disable-background-networking']});
  try {
    const mock=await browser.newPage({offline:true,viewport});
    await mock.goto(pathToFileURL(join(repo,'design/m2/wp23.html')).href);
    await mock.evaluate(mode=>{
      document.body.classList.toggle('theme-dark',mode!=='light');
      document.body.dataset.density=mode==='compact'?'compact':'normal';
    },mode);
    await mock.getByText('설비별',{exact:true}).click();
    const design=await mock.screenshot();
    await mock.setViewportSize({width:2880,height:900});
    await mock.setContent(`<style>body{margin:0;display:flex}</style><img src="data:image/png;base64,${design.toString('base64')}"><img src="data:image/png;base64,${shot.toString('base64')}">`);
    await mock.screenshot({path:join(screens,'compare-'+mode+'.png')});
  } finally {await browser.close();}
}));

test('WP-23 빈 화면·선택·대기·엑셀',async({},info)=>desktop(info,'detail',async(p,read)=>{
  const root=board(p);
  const click=(name:string)=>root.getByRole('button',{name,exact:true}).first().click();
  const write=async(db:ReturnType<typeof fixture>)=>p.evaluate(async({path,content})=>{
    const vault=window.app!.vault;
    await vault.modify(vault.getFileByPath(path)!,content);
  },{path:EVAL_PATH,content:JSON.stringify(db)});
  await write(parseEvaluations(null));
  await p.locator('[data-nav=evaluation]:visible').click();
  await expect(root.locator('.estate')).toContainText('평가가 아직 없어요');
  await click('평가 만들기');
  await click('다음');
  await expect(root.locator('.eval-error')).toContainText('평가 이름');
  await click('취소');
  const db=parseEvaluations(null);
  const api=evaluationApi(db,()=>{});
  api.createEvaluation({name:'합성 세부 시험',request_id:'synthetic-detail',template_id:1,excluded:[],
    equipment:[{name:'EQ-1',vendor:null},{name:'EQ-2',vendor:'TEST'}],
    lots:Array.from({length:10},(_,i)=>({lot_no:'LOT-'+i,wafers:Array.from({length:7},(_,j)=>String(j+1))}))});
  api.setEvalWarnHours(1,{inspection_wait:1});
  api.moveEvalCells(1,{moves:db.eval_cells.map(c=>({cell_id:c.id,stage_key:'inspection_wait',at:'2020-01-01T00:00:00Z'}))});
  await write(db);
  await root.locator('.eval-row button').click();
  const session=await p.context().newCDPSession(p);
  const folder=info.outputPath('downloads');
  await mkdir(folder,{recursive:true});
  await session.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:folder});
  await click('엑셀 내보내기');
  const output=join(folder,'합성 세부 시험.xlsx');
  await expect.poll(async()=>readFile(output).then(b=>b.subarray(0,2).toString(),()=>'' )).toBe('PK');
  await session.detach();
  await click('단계별');
  await expect(root.locator('li[data-id]')).toHaveCount(120);
  await click('20개 더 보기');
  await expect(root.locator('li[data-id]')).toHaveCount(140);
  await root.locator('li[data-id]').first().click({button:'right'});
  await expect(p.locator('.menu .menu-item-title').filter({hasText:'단계 지정'})).toBeVisible();
  await p.keyboard.press('Escape');
  await click('설비별');
  const cell=(id:number)=>root.locator(`td[data-id="${id}"]`);
  await cell(1).press('PageDown');
  await expect(cell(11)).toBeFocused();
  await cell(11).press('PageUp');
  await cell(1).press('End');
  await expect(cell(71)).toBeFocused();
  await cell(71).press('Home');
  await cell(1).press('Escape');
  await cell(1).press('Space');
  await expect(cell(1)).toHaveAttribute('aria-selected','true');
  await cell(1).press('Control+Shift+ArrowRight');
  await expect(root.locator('td.sel')).toHaveCount(2);
  await cell(1).press('Escape');
  await cell(1).dragTo(cell(72));
  await expect(root.locator('td.sel')).toHaveCount(4);
  await root.locator('[data-sel=lot]').first().click();
  await expect(root.locator('td.sel')).toHaveCount(14);
  await root.locator('[data-sel=col]').first().click();
  await expect(root.locator('td.sel')).toHaveCount(70);
  await root.locator('[data-sel=row]').first().click();
  await expect(root.locator('td.sel')).toHaveCount(2);
  await click('대기 경고');
  await expect(root.locator('.eb-wstages')).toHaveCount(0);
  await click('대기 경고');
  await click('새로고침');
  await expect(root.locator('.eb-wstages')).toContainText('140칸');
  await p.locator('[data-nav=today]:visible').click();
  const today=p.locator('.mi-eval-today:visible');
  await expect(today.locator('.stall-row')).toHaveCount(8);
  await expect(today.locator('.stall-row:visible')).toHaveCount(5);
  await today.locator('.stall-more').click();
  await expect(today.locator('.stall-row:visible')).toHaveCount(8);
  expect((await read()).eval_stage_log).toHaveLength(140);
}));
