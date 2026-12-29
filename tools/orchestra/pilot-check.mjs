import { chromium } from '../../plugin/node_modules/@playwright/test/index.mjs'
import { readFile, writeFile, mkdir, mkdtemp, readdir, cp } from 'node:fs/promises'
import { resolve, join, dirname } from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { createHash } from 'node:crypto'
import { readZip } from '../release/archive.mjs'
import assert from 'node:assert/strict'
const zip=resolve(process.argv[2])
execFileSync(process.execPath,['tools/verify-release.mjs',zip],{stdio:'inherit'})
const bytes=await readFile(zip)
const digest=createHash('sha256').update(bytes).digest('hex')
const previous=process.argv[3] ? await readFile(resolve(process.argv[3])) : null
const priorVersion=previous && JSON.parse(readZip(previous).get('pilot-release.json')).version
const previousHashes=new Map([
 ['0.4.1','d73f42391a5d0adcb82f595451bf49fd6dc27d762621f911efae88f17394b813'],
 ['0.4.0','05666be628363be02de928e9eaa51fd74ab90dfa2d8c1a6f62275b7544bfea82'],
 ['0.3.0','dfcecf7bb7ca0dbd3a60b5c910fb5d0a5cae9b8cfd261b5faa3716e56664e3df'],
 ['0.2.1','98487a20de39abc0c5f9acef0ac2023ff6725a125e0db3e227d6723133989e0e'],
 ['0.1.2','e550c57d52674f6c8a3702b3f96fcb736268387767347db106ad4130785122e4'],
 ['0.2.0-beta','1f257f41721e9d332c39e62bcd12deaab07fd83b1fa9cf02a36e365017d03dac']
])
if(previous)assert.equal(createHash('sha256').update(previous).digest('hex'),previousHashes.get(priorVersion))
const out=resolve('qa/screens/pilot',digest.slice(0,10),previous?'upgrade':'')
await mkdir(out,{recursive:true})
const work=await mkdtemp(resolve('qa/.tmp/MI 설치-'))
async function extract(root,archive){
for (const [name,data] of readZip(archive)){
 const file=join(root,name)
 assert.ok(resolve(file).startsWith(root+'\\'))
 await mkdir(dirname(file),{recursive:true})
 await writeFile(file,data,{flag:'wx'})
}
}
await extract(work,previous??bytes)
const nextVersion=JSON.parse(readZip(bytes).get('pilot-release.json')).version
const usesAurora=version=>['0.3.0','0.4.0','0.4.1','0.4.2','0.4.3','0.4.4','0.4.5','0.5.0','0.5.1','0.5.2','0.5.3','0.5.4','0.5.5','0.6.0','0.6.1','0.6.3','0.6.4','0.6.5','0.6.6','0.6.7','0.6.8','0.6.9','0.6.10','0.7.0','0.7.1','0.7.2','0.7.3','0.7.4','0.7.5','0.7.6','0.7.7','0.7.8','0.8.0','0.8.1','0.8.2','0.8.3','0.8.4','0.8.5','0.8.6','0.8.7','0.8.8','0.8.9','0.8.10'].includes(version)
const metrics={sha256:digest,versions:[],steps:[],renderer:[],errors:[],restart:false}
const exe=process.env.MI_OBSIDIAN_EXE || resolve('../MI-Studio/Runtime-1.13.7/Obsidian.exe')
const check = async iteration=>{
 const start=Date.now()
 let output='',done=false,browser,p
 const proc=spawn(process.env.ComSpec,['/d','/c','.\\Start-Isolated.cmd'],{cwd:work,windowsHide:true,env:{...process.env,MI_PILOT_QA:'1',MI_OBSIDIAN_EXE:exe}})
 if(!iteration)metrics.steps.push('Start-Isolated.cmd')
 const stop=new Promise(r=>proc.once('close',code=>{done=true;r(code)}))
 for(const channel of [proc.stdout,proc.stderr])channel.on('data',b=>output+=b.toString())
 const snap=async name=>p.screenshot({path:join(out,name+'.png'),scale:'css'})
 try{
 while(!done && Date.now()-start<25000){
 const port=(await readFile(join(work,'.mi-pilot/Profile/DevToolsActivePort'),'utf8').catch(()=>'' )).split(/\r?\n/)[0]
 if(/^\d+$/.test(port)){
 browser=await chromium.connectOverCDP('http://127.0.0.1:'+port,{timeout:1500}).catch(()=>null)
 if(browser)break
 }
 await sleep(150)
 }
 assert.ok(browser,'Start failed '+output)
 const c=browser.contexts()[0]
 c.on('request',req=>{if(/^(https?|wss?):/.test(req.url()) && new URL(req.url()).hostname!=='127.0.0.1')metrics.renderer.push(new URL(req.url()).hostname)})
 p=c.pages().find(pg=>pg.url().startsWith('app://obsidian.md'))||await c.waitForEvent('page',{timeout:12000})
 p.setDefaultTimeout(7500)
 p.on('pageerror',e=>metrics.errors.push(e.message))
 p.on('console',m=>{if(m.type()==='error')metrics.errors.push(m.text().slice(0,150))})
 await p.setViewportSize({width:1440,height:900})
 await p.waitForFunction(()=>window.app?.workspace?.layoutReady)
 const actual=await p.evaluate(()=>app.vault.adapter.getBasePath())
 assert.equal(resolve(actual),join(work,'MI-Vault'))
 if(!iteration){
 const trust=p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/})
 await p.clock.setFixedTime(new Date('2026-12-15T09:10:00+09:00'))
 await trust.waitFor()
 await snap('01-trust')
 await trust.click()
 metrics.steps.push('플러그인 신뢰')

 const first=p.getByRole('button',{name:'시작하기',exact:true})
 await first.waitFor()
 await p.locator('[data-type=mi-today] .mi-welcome').waitFor()
 await p.locator('.workspace-leaf-content[data-type=mi-nav]:visible').waitFor()
 await p.locator('.workspace-leaf-content[data-type=mi-inspector]:visible').waitFor()
 await p.waitForFunction(()=>!window.app?.setting?.activeTab?.containerEl?.isConnected)
 // The popout can outlive its detached DOM for a short time. Require its actual closure.
 await Promise.all(c.pages().filter(pg=>pg!==p&&pg.url()==='about:blank'&&!pg.isClosed())
   .map(pg=>pg.waitForEvent('close',{timeout:4000})))
 assert.equal(c.pages().filter(pg=>pg!==p&&pg.url()==='about:blank').length,0,'unexpected settings window')
 assert.ok(await p.locator('body').evaluate(b=>b.classList.contains('theme-dark')))
 const demo=p.getByRole('button',{name:'예시로 둘러보기',exact:true})
 if(previous) assert.equal(await p.locator('.mi-welcome [name=sample]').isChecked(),true)
 else {
   assert.equal(await p.locator('.mi-welcome [name=user]').inputValue(),'')
   assert.ok(await demo.isVisible())
 }
 assert.equal(await p.locator('.mi-welcome [name=density]').inputValue(),'compact')
 assert.equal(await p.locator('.mi-welcome [name=start]').inputValue(),'today')
 await snap('02-wizard')
 if(previous){
   await first.click()
   metrics.steps.push('시작하기')
 }else{
   await p.locator('.mi-welcome [name=user]').fill('합성 담당')
   await demo.click()
   metrics.steps.push('이름 입력','예시로 둘러보기')
 }
 }
 const nav=p.locator('.workspace-leaf-content[data-type=mi-nav]:visible')
 await nav.locator('[data-nav=today]').waitFor()
 const version=await p.evaluate(()=>app.plugins.plugins['mi-planner'].manifest.version)
 metrics.versions.push(version)
 assert.equal(version,previous && iteration!==1?priorVersion:nextVersion)
 assert.equal(await nav.locator('[data-nav=evaluation]').count(),version==='0.1.2'?0:1)
 if(usesAurora(version)){
   await p.waitForFunction(()=>getComputedStyle(document.body).getPropertyValue('--mi-aurora').trim()==='1')
   if(!iteration) await p.locator('[data-type=mi-today]:visible .mi-ribbon').first().waitFor()
 }
 if(version==='0.2.1' || usesAurora(version)) assert.equal(await nav.locator('[data-action=newpage]').count(),1)
 if(!iteration){
 await p.locator('[data-type=mi-today]:visible .le').first().waitFor()
 await p.locator('.mi-welcome').waitFor({state:'detached'})
 await p.locator('[data-type=mi-today]:visible').getByText('외곽 오검출 원인 분류',{exact:false}).first().waitFor()
 assert.equal(metrics.steps.length,previous?3:4)
 metrics.installMs=Date.now()-start
 await snap('03-today')
 if(usesAurora(version)){
   await p.locator('.mi-today .le-t').first().click()
   await p.keyboard.press('Control+F1')
   await p.waitForFunction(()=>app.vault.adapter.read('MI/.mi/state.json').then(t=>t.length>0 && JSON.parse(t)['ribbon-collapsed']===true))
   await p.locator('.mi-today .mi-ribbon.min').first().waitFor()
 }
 await nav.locator('[data-nav=structure]').click()
 const row=p.locator('.mod-root [data-issue="T-0510"]:visible').first()
 await row.dblclick({position:{x:32,y:12}})
 await p.locator('#insp:visible').filter({hasText:'T-0510'}).waitFor()
 const issue=join(work,'MI-Vault/MI/이슈/T-0510.md')
 metrics.issueHash=createHash('sha256').update(await readFile(issue)).digest('hex')
 await snap('04-selected')
 await p.waitForFunction(()=>app.vault.adapter.read('MI/.mi/state.json').then(s=>JSON.parse(s).lastSelection?.issue==='T-0510').catch(()=>false))
 }else{
 await p.locator('#insp:visible').filter({hasText:'T-0510'}).waitFor()
 const issue=join(work,'MI-Vault/MI/이슈/T-0510.md')
 assert.equal(createHash('sha256').update(await readFile(issue)).digest('hex'),metrics.issueHash)
 metrics.active=await p.evaluate(()=>app.workspace.activeLeaf?.view.getViewType())
 assert.equal(metrics.active,'mi-structure')
 await p.locator('.mod-root [data-issue="T-0510"].sel:visible').first().waitFor()
 metrics.restart=true
 await snap(iteration===2?'06-rollback':'05-restored')
 if(!previous && usesAurora(version)){
   await nav.locator('[data-nav=today]').click()
   await p.locator('.mi-today .mi-ribbon.min').first().waitFor()
   await snap('06-collapsed')
   metrics.collapseRestored=true
 }
 }
 }catch(e){if(p&&!p.isClosed())await snap('error').catch(()=>{});throw e}
 finally{
 if(p&&!p.isClosed())await p.evaluate(()=>window.close()).catch(()=>{})
 if(browser)await browser.close().catch(()=>{})
 const code=await Promise.race([stop,sleep(9000,999,{ref:false})])
 if(code!==0)console.error('Start exit',code,output.slice(-230))
 }
}
try{
 await check(0)
 if(previous){
   const incoming=await mkdtemp(resolve('qa/.tmp/MI update-'))
   await extract(incoming,bytes)
   execFileSync(process.env.ComSpec,['/d','/c','.\\Update.cmd'],{cwd:incoming,windowsHide:true,env:{...process.env,MI_PILOT_TARGET:work}})
   await check(1)
   const backups=await readdir(join(work,'_rollback'))
   assert.equal(backups.length,1)
   const saved=join(work,'_rollback',backups[0],'mi-planner-'+priorVersion)
   const folder='MI-Vault/.obsidian/plugins/mi-planner'
   for(const name of ['manifest.json','main.js','styles.css']){
     assert.deepEqual(await readFile(join(saved,name)),readZip(previous).get(folder+'/'+name))
   }
   await cp(saved,join(work,folder),{recursive:true,force:true})
   const reader='Pilot.Common.ps1'
   const backup=join(work,'_rollback',backups[0],reader)
   if(nextVersion.endsWith('-beta')){
     assert.deepEqual(await readFile(backup),readZip(previous).get(reader))
     await cp(backup,join(work,reader),{force:true})
   }
   assert.deepEqual(await readFile(join(work,reader)),readZip(previous).get(reader))
   if(usesAurora(nextVersion) && usesAurora(priorVersion)){
     for (const file of ['theme.css','manifest.json']) {
       const theme = 'MI-Vault/.obsidian/themes/MI Aurora/'+file
       const old = join(work,'_rollback',backups[0],'MI Aurora',file)
       assert.deepEqual(await readFile(old),readZip(previous).get(theme))
       await cp(old,join(work,theme),{force:true})
     }
   }else if(usesAurora(nextVersion)){
     const config=join(work,'MI-Vault','.obsidian')
     const original=join(work,'_rollback',backups[0],'appearance.json')
     assert.equal(JSON.parse(await readFile(original,'utf8')).cssTheme,'MI Graphite')
     await cp(original,join(config,'appearance.json'),{force:true})
   }
   await check(2)
 }else await check(1)
 assert.deepEqual(metrics.renderer,[])
 assert.deepEqual(metrics.errors,[])
}
finally{console.log(work,metrics);await writeFile(join(out,'install.json'),JSON.stringify(metrics,null,2))}

