import {cp,mkdir,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import { onRendererError, openJournal,closeTrustSettings,copyBuiltPlugin,expect,test,withIsolatedVault } from './harness'
import {repo} from '../tools/vault-fixtures.mjs'

const screenRoot=join(repo,'qa','screens')
const wp:Record<string,string>={today:'09',tasks:'11',week:'10',month:'10',structure:'12',classification:'12',free:'12',plan:'14',note:'07',day:'06',source:'07',palette:'17',import:'15'}
const matrix=process.env.MI_MATRIX==='1'
const variants=matrix?['dark','light'].flatMap(t=>['compact','normal','cozy'].map(d=>[t+'-'+d,t,d])):
 [['dense','dark','compact'],['light','light','normal'],['dark','dark','normal'],['cozy','dark','cozy']]
for(const [width,height] of (matrix?[[1440,900],[1280,800],[1024,768]]:[[1440,900]])) for (const [mode,theme,density] of variants) {
 const label=matrix?width+'-'+mode:mode
 test('Visual QA · '+label,async({},info)=>{
 const errors:string[]=[]
 const results:object[]=[]
 await withIsolatedVault('MI-Vault',info,async vault=>{
 await cp(join(repo,'sample-vault'),vault,{recursive:true,filter:p=>!p.includes('workspace.json')})
 const config=join(vault,'.obsidian')
 await cp(join(repo,'theme','MI Graphite'),join(config,'themes','MI Graphite'),{recursive:true})
 await writeFile(join(config,'appearance.json'),JSON.stringify({cssTheme:'MI Graphite',theme:theme==='light'?'moonstone':'obsidian'}))
 await copyBuiltPlugin(vault)
 await writeFile(join(config,'plugins','mi-planner','data.json'),JSON.stringify({name:'나',me:'나',density,firstRunDone:true,setupComplete:true,start:'today'}))
 },async p=>{
 onRendererError(p, e=>{errors.push(e.message);console.error('pageerror',e.stack?.slice(0,480))})
 p.on('console',m=>{if(m.type()==='error')console.log('error',m.text().slice(0,350))})
 await p.setViewportSize({width,height})
 await p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click({timeout:8000})
 await closeTrustSettings(p)
 await p.locator('.mi-root:visible').first().waitFor({timeout:12000})
 const wizard=p.getByRole('button',{name:'시작하기',exact:true})
 if(await wizard.isVisible()){
   await p.locator('.mi-welcome [name=user]').fill('합성 담당')
   await wizard.click()
 }
 const nav=p.locator('.workspace-leaf-content[data-type=mi-nav]:visible')
 await nav.waitFor({timeout:4500}).catch(async error=>{
 console.log('error',await p.evaluate(()=>[document.body.innerText.slice(-260),[...document.querySelectorAll('.workspace-leaf-content')].map(x=>x.getAttribute('data-type')),typeof window.app?.workspace.ensureSideLeaf]))
 await p.screenshot({path:join(screenRoot,'startup-failure.png')});throw error
 })
 const click=async(sel:string)=>p.locator(sel).filter({visible:true}).first().click({timeout:3000})
 const shot=async(view:string)=>{
 const dir=matrix?join(screenRoot,'011','actual'):join(screenRoot,'WP-'+wp[view])
 await mkdir(dir,{recursive:true})
 await p.evaluate(async()=>{await document.fonts.ready;await new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())))})
 const main=p.locator('.mod-root .workspace-leaf-content:visible .mi-root').first()
 await expect(main).toBeVisible()
 const metrics=await main.evaluate(el=>({text:el.textContent?.length??0,buttons:el.querySelectorAll('button').length,overflow:el.scrollWidth-el.clientWidth,density:el.getAttribute('data-density'),theme:document.body.classList.contains('theme-dark')?'dark':'light'}))
 const clipped=await main.evaluate(el=>{
 const issues:string[]=[]
 for(const code of el.querySelectorAll<HTMLElement>('.mi-plan-code')){
  const cell=code.closest<HTMLElement>('[role=gridcell]')!
  if(code.getBoundingClientRect().right>cell.getBoundingClientRect().right+1)issues.push('clipped code '+code.textContent)
 }
 const visible=(x:HTMLElement)=>x.offsetWidth>0&&x.offsetHeight>0
 const boxes=el.querySelectorAll<HTMLElement>('.jr-top,.jr-top button,.jr-head,.jr-head button,.vh,.vh > button,.toolbar,.grh,.mi-welcome,.topbar,.gr [role=gridcell].c-code,.gr .c-code,.mi-plan-code')
 for(const b of boxes){
 if(!visible(b))continue
 if(b.scrollWidth>b.clientWidth+1)issues.push(b.className+' overflow '+(b.scrollWidth-b.clientWidth))
 const rect=b.getBoundingClientRect()
 if(rect.left<-1||rect.right>innerWidth+1)issues.push(b.className+' outside')
 }
 for (const bar of el.querySelectorAll('.jr-top,.jr-head,.vh,.toolbar,.grh')){
 const children=Array.from(bar.children).filter((b):b is HTMLElement=>b instanceof HTMLElement&&visible(b)&&getComputedStyle(b).position!=='absolute')
 for(let i=1;i<children.length;i++){
 const a=children[i-1].getBoundingClientRect(),b=children[i].getBoundingClientRect()
 if(a.right>b.left+1&&a.bottom>b.top+1&&a.top<b.bottom-1)issues.push('overlap '+children[i].className)
 }
 }
 return issues
 })
 results.push({view,...metrics,clipped})
 expect.soft(metrics.overflow,view+' root').toBe(0)
 expect.soft(clipped,view+' layout').toEqual([])
 if(view==='plan')await expect(main.locator('[role="gridcell"]').filter({hasText:'100010'}).first()).toBeVisible()
 expect.soft(metrics.text).toBeGreaterThan(0)
 expect.soft(metrics.density).toBe(density)
 expect.soft(metrics.theme).toBe(theme)
 const file=view+'-'+label+'.png'
 const actual=await p.screenshot({path:join(dir,file),scale:'css',animations:'disabled'})
 const reference=await readFile(join(screenRoot,matrix?'011/ref':'reference',file))
 const pair=await p.evaluate(async images=>{
 const canvas=document.createElement('canvas')
 canvas.width=window.innerWidth*2;canvas.height=window.innerHeight
 const context=canvas.getContext('2d')!
 for(const [i,data] of images.entries()){
 const img=new Image()
 img.src='data:image/png;base64,'+data
 await img.decode()
 if(img.width!==canvas.width/2||img.height!==canvas.height)throw Error('Unexpected screenshot size')
 context.drawImage(img,i*img.width,0)
 }
 return canvas.toDataURL().split(',')[1]
 },[reference.toString('base64'),actual.toString('base64')])
 await writeFile(join(dir,'compare-'+file),Buffer.from(pair,'base64'))
 if(label==='dense'&&['today','week','structure','note','plan'].includes(view)){
 await mkdir(join(screenRoot,'WP-19'),{recursive:true})
 await writeFile(join(screenRoot,'WP-19',file),actual)
 }
 }
 for(const [key,title] of Object.entries({today:'일지',tasks:'할 일',week:'주간 일지',month:'월간 일지',structure:'구조'})){
 if (key === 'today' || key === 'week' || key === 'month') await openJournal(p, key === 'today' ? 'day' : key)
 else {
  await nav.locator('[data-nav="'+key+'"]').filter({hasText:title}).click({timeout:3500})
  await p.locator('.mod-root [data-type=mi-'+key+']:visible').first().waitFor({timeout:4000})
 }
 await shot(key)
 }
 for(const [mode,title] of [['classification','분류 기준'],['free','자유 배치']]){
 await p.getByText(title,{exact:true}).first().click({timeout:3000});await shot(mode)
 }
 const mainProduct=nav.locator('[data-toggle][aria-expanded=false]').filter({hasText:'DEMO-HBM12'})
 if(await mainProduct.count())await mainProduct.first().click({timeout:3000})
 await nav.getByText('R12A',{exact:true}).first().click({timeout:3000})
 await p.locator('.mod-root [data-type=mi-plan]:visible').first().waitFor({timeout:4000})
 await shot('plan')
 await nav.getByText('TSV Reveal 설비사 간 검출력 비교',{exact:true}).first().click({timeout:3000})
 await p.locator('.mod-root [data-type=mi-note]:visible').first().waitFor({timeout:4000})
 await shot('note')
 await click('.mod-root .mi-note [data-editor=raw]')
 await expect(p.locator('.mod-root .raw:visible').first()).toContainText('배경')
 await shot('source')
 await nav.locator('[data-date="2026-12-14"]').click({timeout:3000})
 await p.locator('.mod-root .mi-jr[data-view=day]:visible').first().waitFor({timeout:4000})
 await shot('day')
 await nav.locator('[data-action=palette]').click({timeout:3000})
 await expect(p.locator('.pal input[type=search]:visible').first()).toBeVisible()
 await shot('palette')
 await p.keyboard.press('Escape')
 await nav.locator('[data-action=import]').click({timeout:3000})
 await expect(p.getByText('엑셀에서 Step 가져오기',{exact:true}).filter({visible:true}).first()).toBeVisible()
 await shot('import')
 await writeFile(join(screenRoot,matrix?'011':'WP-19',label+'.json'),JSON.stringify({results,errors},null,2))
 expect(errors).toEqual([])
 })
 })
}
