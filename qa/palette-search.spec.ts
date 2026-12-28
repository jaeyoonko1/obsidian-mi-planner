import { cp, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { frontmatter, repo } from '../tools/vault-fixtures.mjs';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

const path = 'MI/노트/합성 기록.md';
const input = (p: Page) => p.locator('.mi-palette input[aria-label="찾기"]');
const selected = (p: Page) => p.locator('.mi-palette .pi.on');
const note = (id:string, body:string) => frontmatter({mi_type:'note',mi_id:id,mi_order:0,tags:['mi']},body);

async function setup(vault:string, light=false) {
  await copyBuiltPlugin(vault);
  const dir = join(vault,'.obsidian');
  await writeFile(join(dir,'community-plugins.json'),'["mi-planner"]');
  await writeFile(join(dir,'appearance.json'),JSON.stringify({theme:light?'moonstone':'obsidian'}));
  await writeFile(join(dir,'plugins/mi-planner/data.json'),JSON.stringify({name:'합성',firstRunDone:true}));
}
async function enable(p:Page) {
  await p.setViewportSize({width:1440,height:900});
  await p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
  await closeTrustSettings(p);
  await p.locator('[data-type=mi-nav]:visible [data-nav=tasks]').click();
}
async function search(p:Page, query:string) {
  await p.keyboard.press('Control+k');
  await expect(input(p)).toBeFocused();
  await input(p).fill(query);
}

for (const theme of ['light','dark']) test('WP61 노트 우선, 본문과 정확한 이슈 열기 · '+theme, async ({},info)=>{
  await withIsolatedVault('MI-Palette',info,async vault=>{
    await cp(join(repo,'sample-vault/MI'),join(vault,'MI'),{recursive:true});
    await writeFile(join(vault,path),note('N-9061','T-0509 검출력 비교\n'+'긴 문장 '.repeat(40)+'**별빛**표식 다음 단어'));
    await setup(vault,theme==='light');
  },async p=>{
    await enable(p);
    await search(p,'검출력');
    const groups = p.locator('.mi-palette .pg');
    await expect(groups.first()).toHaveText('노트');
    await expect(groups.nth(1)).toHaveText('기록');
    await expect(groups.nth(2)).toHaveText('이슈');
    await input(p).fill('별빛표식');
    await expect(selected(p).locator('mark')).toHaveText('별빛표식');
    await expect(selected(p).locator('.k')).toContainText('다음 단어');
    await expect(p.locator('body')).toHaveClass(new RegExp('theme-'+theme));
    await p.screenshot({path:join(repo,'qa/screens/WP-61',theme+'.png'),scale:'css'});
    await input(p).press('Enter');
    await expect(p.locator('[data-type=mi-note]:visible [data-note-title]')).toHaveValue('합성 기록');
    await search(p,'T-0509');
    await expect(selected(p).locator('.tt')).toHaveText(/^T-0509 /);
    await input(p).press('Enter');
    await expect(p.locator('.mi-peek .itop .mono')).toHaveText('T-0509');
    await p.keyboard.press('Escape');
    await expect(p.locator('.mi-peek')).toHaveCount(0);
    await p.evaluate(async path=>{
      const data = (window.app!.plugins.plugins['mi-planner'] as any).host.context.data;
      const expected = await data.read(path);
      await data.commit('합성 수정',[{path,expected,text:expected.replace('별빛','달빛')}]);
    },path);
    await search(p,'달빛표식');
    await expect(selected(p).locator('mark')).toHaveText('달빛표식');
    await input(p).fill('별빛표식');
    await expect(p.locator('.mi-palette [role=status]')).toContainText('결과가 없습니다');
  });
});

if (process.env.MI_PALETTE_PERF==='1') test('WP61 노트 5000개 첫 색인과 입력 지연', async ({},info)=>{
  await withIsolatedVault('MI-PalettePerf',info,async vault=>{
    await setup(vault);
    const dir = join(vault,'MI/노트');
    await mkdir(dir,{recursive:true});
    for (let i=0;i<5000;i+=25) await Promise.all(Array.from({length:25},(_,j)=>{
      const n = i+j+1000;
      return writeFile(join(dir,n+'.md'),note('N-'+n,'합성 기록입니다. '.repeat(80)+'표식'+n));
    }));
  },async p=>{
    await enable(p);
    await expect.poll(()=>p.evaluate(()=>(window.app!.plugins.plugins['mi-planner'] as any).host.context.data.notes.size),
      {timeout:30000}).toBe(5000);
    await p.evaluate(()=>document.addEventListener('keydown',()=>performance.mark('palette-start'),{capture:true,once:true}));
    await p.keyboard.press('Control+k');
    const result = await input(p).evaluate(async (field:HTMLInputElement)=>{
      async function measure(term:string,timeout:number) {
        const start = performance.now();
        field.value = term;
        field.dispatchEvent(new Event('input',{bubbles:true}));
        do {
          await new Promise(requestAnimationFrame);
          if (performance.now()-start>timeout) throw Error('결과 시간 초과 '+term);
        } while (document.querySelector('.mi-palette .pi.on mark')?.textContent!==term);
        return performance.now()-start;
      }
      await measure('표식5999',60000);
      const indexMs = performance.measure('palette-index','palette-start').duration;
      const samples:number[] = [];
      for (let i=0;i<40;i++) samples.push(await measure('표식'+(1000+i*127),5000));
      samples.sort((a,b)=>a-b);
      return {indexMs,p50:samples[19],p95:samples[37]};
    });
    console.log('WP61 palette (ms)',result);
  });
});
