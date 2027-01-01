import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { todayInSeoul } from '../plugin/src/core/dates';
import { journalPath } from '../plugin/src/core/journal/link';
import { main, nav, setup, tick } from './auroraHarness';
import { closeTrustSettings, expect, journal, settleJournal, test, withIsolatedVault } from './harness';

const plan = 'MI/제품/DEMO-HBM12/R12A.steps.tsv';
const sizes = [{width:1440,height:900},{width:1040,height:800}];

for (const theme of ['light','dark'] as const) {
  test('Step 찾기와 빠른 화면 전환 · ' + theme, async ({}, info) => {
    test.setTimeout(180_000);
    const date = todayInSeoul();
    let vault = '';
    await withIsolatedVault('MI-Speed',info,async root=>{
      vault = root;
      await setup(root,theme,'compact');
      const folder = join(root,'MI/이슈');
      const count = (await readdir(folder)).filter(name=>name.endsWith('.md')).length;
      for (let i=count;i<341;i++) {
        const id = 'T-'+(1000+i);
        await writeFile(join(folder,id+'.md'),[
          '---','mi_type: issue','mi_id: '+id,'title: 합성 '+id,'level: issue','status: todo',
          'priority: normal','planned: "'+date+'"','due: "'+date+'"','---','',
        ].join('\n'));
      }
      // Preserve empty trailing TSV cells on the final sample row.
      const source = (await readFile(join(root,plan),'utf8')).replace(/\r\n/g,'\n').replace(/\n+$/,'');
      const extra = Array.from({length:1015-source.split('\n').length},(_,i)=>
        ['S-Z'+String(i).padStart(5,'0'),'OPI'+i,'합성 Step '+i,'mi','검사','OP','OP-01','','2','','',''].join('\t'));
      await writeFile(join(root,plan),source+'\n'+extra.join('\n')+'\n');
    },async p=>{
      await p.setViewportSize(sizes[0]);
      await p.getByRole('button', { name: /신뢰하고 플러그인|Trust author and enable/ }).click({ timeout: 20000 });
      const editor = journal(p).locator('.jr-days:not(.mi-ghost) .jr-day.selected .le');
      await expect(editor).toBeVisible({timeout:30000});
      const startup = await p.evaluate(()=>({observedEditor:performance.now(),
        measures:performance.getEntriesByType('measure').filter(e=>e.name.startsWith('mi-planner:')).map(e=>[e.name,e.duration])}));
      console.log('startup',startup);
      await closeTrustSettings(p);
      const product = nav(p).locator('[data-toggle="P-3QK8ZA"][aria-expanded=false]');
      if (await product.count()) await product.click();
      await nav(p).locator('[data-plan="PL-7W2D4M"]').click();
      const search = main(p).getByRole('searchbox',{name:'Step 찾기'});
      const grid = main(p).locator('#gr');
      await expect(grid).toHaveAttribute('aria-rowcount','1015');
      const original = await readFile(join(vault,plan),'utf8');
      const times:number[] = [];
      for (const code of ['OPI983','OPI611','OPI754','OPI905','OPI848']) {
        await search.click();
        await search.press('Control+a');
        const start = Date.now();
        await p.keyboard.insertText(code);
        await expect(grid.getByText(code,{exact:true})).toBeVisible();
        await tick(p);
        times.push(Date.now()-start);
        await expect(search).toBeFocused();
      }
      console.log('Step',times);
      const shot = (view:string,width:number) => p.screenshot({
        path:join(repo,'qa/screens/WP-93',view+'-'+theme+'-'+width+'.png'),scale:'css',
      });
      for (const size of sizes) {
        await p.setViewportSize(size);
        await tick(p);
        await shot('plan',size.width);
      }
      const cell = grid.locator('[data-step="S-Z00848"] [data-col="1"]');
      await cell.dblclick();
      await grid.locator('[data-edit]').fill('합성 변경');
      await search.fill('OPI611');
      await expect(grid.getByText('OPI611',{exact:true})).toBeVisible();
      await expect(grid.locator('[data-edit]')).toHaveValue('합성 변경');
      expect(await readFile(join(vault,plan),'utf8')).toBe(original);
      await grid.locator('[data-edit]').press('Enter');
      await expect.poll(()=>readFile(join(vault,plan),'utf8')).toContain('합성 변경');
      await grid.press('Control+z');
      await expect.poll(()=>readFile(join(vault,plan),'utf8')).toBe(original);
      const run = async (id:string) => expect(await p.evaluate(key=>
        window.app!.commands.executeCommandById('mi-planner:'+key),id)).toBe(true);
      await run('today');
      await expect(editor).toBeVisible();
      for (const size of sizes) {
        await p.setViewportSize(size);
        await settleJournal(p);
        const frames = p.evaluate(()=>new Promise<number[]>(resolve=>{
          const start=performance.now(), gaps:number[]=[];
          let previous=0;
          function sample(now:number) {
            if (previous) gaps.push(now-previous);
            previous=now;
            if (now-start<1450) requestAnimationFrame(sample);
            else resolve(gaps.sort((a,b)=>a-b));
          }
          requestAnimationFrame(sample);
        }));
        await p.waitForTimeout(55);
        for (const id of ['tasks','week','issues','month','today']) {
          await run(id);
          await p.waitForTimeout(115);
        }
        const gaps = await frames;
        console.log('frames',size.width,{p95:gaps[Math.ceil(gaps.length*.95)-1],max:gaps.at(-1),over:gaps.filter(x=>x>50.1).length});
        await expect(journal(p)).toHaveAttribute('data-view','day');
        await settleJournal(p);
        await expect(editor).toBeFocused();
        await shot('today',size.width);
        await run('tasks');
        await expect(main(p).locator('#tl2 .ir').first()).toBeVisible();
        await run('today');
        const text='first-key-'+size.width;
        await p.keyboard.type(text);
        await expect(editor).toContainText(text);
        await expect.poll(()=>readFile(join(vault,journalPath(date)),'utf8').catch(error=>{
          if (error.code==='ENOENT') return '';
          throw error;
        }),{timeout:9000}).toContain(text);
      }
    });
  });
}
