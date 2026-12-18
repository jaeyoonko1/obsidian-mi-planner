import {mkdir,writeFile} from 'node:fs/promises'
import {join,dirname} from 'node:path'
import {test,expect,measurePlan,withIsolatedVault} from './harness'
import {repo} from '../tools/vault-fixtures.mjs'
import {perfPlanPath,planFixture} from '../tools/gen-perf.mjs'
import {desktop,nav} from './auroraHarness'

test('WP45 Plan Home/End and Ctrl+Home/End',async({},info)=>{
 await desktop(info,async p=>{
  const group=nav(p).locator('[data-toggle]').filter({hasText:'DEMO-HBM12'})
  await expect(group).toBeVisible()
  if(await group.getAttribute('aria-expanded')==='false') await group.click()
  await nav(p).getByText('R12A',{exact:true}).click()
  const grid=p.locator('.mod-root .mi-plan:visible .gr')
  const row=grid.locator('[data-step="S-28JT97"]')
  await row.locator('.c-name').click()
  await p.keyboard.press('End')
  await expect(row.locator('.c-iss.act')).toBeVisible()
  await p.keyboard.press('Home')
  await expect(row.locator('.c-code.act')).toBeVisible()
  await p.keyboard.press('Control+End')
  await expect(grid.locator('[data-step="S-8FSSZ5"] .c-iss.act')).toBeVisible()
  await p.keyboard.press('Control+Home')
  await expect(grid.locator('[data-row="0"] .act')).toBeVisible()
 })
})

test('Plan-only O-22 control, distinct from 6003-file cold start',async({},info)=>{
 const results=[]
 await withIsolatedVault('Plan-QA',info,async vault=>{
 for(const size of [1000,9549]){
 const rel=perfPlanPath(size)
 await mkdir(dirname(join(vault,rel)),{recursive:true})
 await writeFile(join(vault,rel),planFixture(size,size===1000?0:1))
 }
 },async p=>{
 await p.waitForFunction(()=>window.app?.metadataCache.isCacheClean()&&window.app.vault.getMarkdownFiles().length===2)
 for(const size of [1000,9549]){
 const sample=await measurePlan(p,perfPlanPath(size),size,30)
 expect(sample.samples).toHaveLength(30)
 const ordered=[...sample.samples].sort((a,b)=>a-b)
 const median=(ordered[14]+ordered[15])/2
 const p95=ordered[28]
 console.log({size,median,p95})
 results.push({...sample,median,p95})
 }
 })
 await writeFile(join(repo,'docs/review/plan-control.json'),JSON.stringify(results,null,2))
})
