import { cp,mkdir,writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {test,expect,withIsolatedVault} from './harness'
import {repo} from '../tools/vault-fixtures.mjs'

for(const [label,theme] of [['dark','obsidian'],['light','moonstone']]){
 test('MI Graphite native tabs, navigation, Markdown '+label,async({},info)=>{
 await withIsolatedVault('Theme-QA',info,async vault=>{
 const config=join(vault,'.obsidian')
 await cp(join(repo,'theme','MI Graphite'),join(config,'themes','MI Graphite'),{recursive:true})
 await writeFile(join(config,'appearance.json'),JSON.stringify({cssTheme:'MI Graphite',theme}))
 await cp(join(repo,'sample-vault','MI'),join(vault,'MI'),{recursive:true})
 },async p=>{
 await p.setViewportSize({width:1440,height:900})
 await p.evaluate(async()=>{
 const app=window.app!
 const file=app.vault.getMarkdownFiles().find(f=>f.basename==='TSV Reveal 설비사 간 검출력 비교')!
 await app.workspace.getLeaf().openFile(file,{state:{mode:'preview'}})
 app.workspace.leftSplit.expand()
 })
 await expect(p.locator('body')).toHaveClass(new RegExp('theme-'+label))
 await expect(p.locator('.mod-root .markdown-preview-view:visible').first()).toBeVisible()
 await expect(p.locator('.nav-files-container:visible').first()).toBeVisible()
 for(const path of ['MI','MI/노트','MI/노트/MI 공정업무','MI/노트/MI 공정업무/설비사 평가']){
 const folder=p.locator('.nav-folder-title[data-path="'+path+'"]')
 await expect(folder).toBeVisible()
 if(await folder.evaluate(el=>el.parentElement!.classList.contains('is-collapsed')))await folder.click()
 await expect(folder.locator('..')).not.toHaveClass(/is-collapsed/)
 }
 await expect(p.locator('.nav-file-title[data-path$="/TSV Reveal 설비사 간 검출력 비교.md"]').first()).toBeVisible()
 await expect(p.locator('.markdown-preview-view img').first()).toBeVisible()
 const state=await p.evaluate(()=>({
 theme:getComputedStyle(document.body).getPropertyValue('--background-primary').trim(),
 tabs:document.querySelectorAll('.workspace-tab-header').length,
 files:document.querySelectorAll('.nav-file').length,
 font:getComputedStyle(document.body).getPropertyValue('--font-interface').trim()
 }))
 console.log(label,state)
 expect(state.tabs).toBeGreaterThan(0)
 expect(state.theme.toLowerCase()).toEqual(label==='dark'?'#0c0f15':'#ffffff')
 const out=join(repo,'qa','screens','WP-01')
 await mkdir(out,{recursive:true})
 await p.screenshot({path:join(out,'theme-'+label+'.png'),scale:'css'})
 })
 })
}
