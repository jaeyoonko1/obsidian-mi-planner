import {cp,mkdir,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {repo} from '../tools/vault-fixtures.mjs'
import { onRendererError, test,expect,copyBuiltPlugin,withIsolatedVault,closeTrustSettings } from './harness'
const out=join(repo,'qa/screens/021/settings')
test('MI_Planner 가져오기 안내와 미리보기 명령',async({},info)=>{
 let root=''
 await mkdir(out,{recursive:true})
 await withIsolatedVault('MI-Migration-Settings',info,async vault=>{
 root=vault
 await cp(join(repo,'sample-vault'),vault,{recursive:true})
 const config=join(vault,'.obsidian')
 await cp(join(repo,'theme/MI Graphite'),join(config,'themes/MI Graphite'),{recursive:true})
 await writeFile(join(config,'appearance.json'),JSON.stringify({cssTheme:'MI Graphite',theme:'obsidian'}))
 await copyBuiltPlugin(vault)
 await writeFile(join(config,'plugins/mi-planner/data.json'),JSON.stringify({firstRunDone:true,density:'compact',name:'나'}))
 },async p=>{

 onRendererError(p, e=>console.error(e.message))
 await p.setViewportSize({width:1440,height:900})
 await p.waitForFunction(()=>window.app.metadataCache.initialized && window.app.metadataCache.isCacheClean())
 await p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click({timeout:8000})
 await closeTrustSettings(p)
 await p.locator('[data-type=mi-nav] [data-nav=structure]').waitFor({timeout:5000})
 await p.evaluate(()=>window.app.commands.executeCommandById('mi-planner:settings'))
 await expect.poll(()=>p.context().pages().length).toBeGreaterThan(1)
 const tab=p.context().pages().find(w=>w!==p)!
 const guide=tab.locator('.setting-item').filter({hasText:'MI_Planner에서 가져오기'})
 await expect(guide).toBeVisible()
 await p.evaluate(()=>Object.defineProperty(navigator.clipboard,'writeText',{configurable:true,get:()=>async(text:string)=>{document.body.dataset.copied=text},set:()=>{}}))
 await guide.getByText('명령줄 복사').click()
 const copied=await p.evaluate(()=>document.body.dataset.copied)
 expect(copied).toContain('mi_planner_to_obsidian.py')
 expect(copied).toContain(root)
 expect(copied).not.toContain('--apply')
 await tab.screenshot({path:join(out,'settings.png')})
 await guide.getByText('README 열기').click()
 const help=tab.locator('.modal:visible').filter({hasText:'README · MI_Planner'})
 await expect(help).toContainText('--apply')
 await expect(help.locator('code')).toHaveText(copied!)
 await tab.screenshot({path:join(out,'guide.png')})
 await tab.close()
 })
})
