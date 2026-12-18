import {cp, mkdir,writeFile,readFile,readdir} from 'node:fs/promises'
import {join} from 'node:path'
import {repo} from '../tools/vault-fixtures.mjs'
import { openInspectorDock, test,expect,withIsolatedVault,copyBuiltPlugin,closeTrustSettings } from './harness'

test('S4 S7 S13 S15 · 구조에서 노트를 확장하고 일지로 왕복',async({},info)=>{
 let root=''
 const errors:string[]=[]
 const out=join(repo,'qa/screens/040/workflow')
 await mkdir(out,{recursive:true})
 await withIsolatedVault('MI-Workflow',info,async vault=>{
 root=vault
 await cp(join(repo,'sample-vault'),vault,{recursive:true})
 const fixture=join(root,'MI/일지/2026/2026-12-15.md')
 await writeFile(fixture,(await readFile(fixture,'utf8')).replace('[[T-0509]]','[[T-0509]]\n  - 측정 조건 고정'))
 const config=join(root,'.obsidian')
 await cp(join(repo,'theme','MI Aurora'),join(config,'themes','MI Aurora'),{recursive:true})
 await writeFile(join(config,'appearance.json'),JSON.stringify({cssTheme:'MI Aurora',theme:'obsidian'}))
 await copyBuiltPlugin(root)
 await writeFile(join(config,'plugins/mi-planner/data.json'),JSON.stringify({name:'나',firstRunDone:true,density:'compact'}))
 },async p=>{
 p.setDefaultTimeout(5500)
 p.on('pageerror',e=>errors.push(e.message))
 p.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,250))})
 await p.setViewportSize({width:1440,height:900})
 const shot=async(name:string)=>p.screenshot({path:join(out,name+'.png'),scale:'css'})
 try{
 await p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click()
 await closeTrustSettings(p)
 const nav=p.locator('.workspace-leaf-content[data-type=mi-nav]:visible')
 await nav.locator('[data-nav=structure]').click()
 const id='T-0509', renamed='비교 평가 · 2차 확인', title='검출력 실험 후속 기록'
 const row=p.locator('.mod-root [data-issue="'+id+'"]:visible').first()
 await row.locator('.mi-structure-title').click()
 const input=row.locator('[data-title-input]')
 await expect(input).toBeVisible()
 await input.fill(renamed)
 await input.press('Enter')
 const issuePath=join(root,'MI/이슈',id+'.md')
 const dayPath=join(root,'MI/일지/2026/2026-12-15.md')
 await expect.poll(()=>readFile(issuePath,'utf8')).toContain(renamed)
 await expect.poll(()=>readFile(dayPath,'utf8')).toContain(renamed)
 await row.dblclick({position:{x:35,y:11}})
 await openInspectorDock(p);
 const insp=p.locator('.workspace-leaf-content[data-type=mi-inspector]:visible')
 await expect(insp).toContainText(id)
 await shot('01-structure')
 await insp.locator('[data-action=create-note]').click()
 const dialog=p.locator('dialog:visible,.mi-dialog:visible').filter({has:p.locator('input[name=title]')}).last()
 await dialog.locator('input[name=title]').fill(title)
 await expect(dialog.locator('[data-note-preview]')).toContainText(title)
 await dialog.getByText('생성',{exact:true}).click()
 const editor=p.locator('.mod-root [data-type=mi-note]:visible .le[contenteditable=true]').first()
 await editor.click()
 await p.keyboard.press('Control+End')
 await p.keyboard.press('Enter')
 await p.keyboard.insertText('동일 위치 재측정 결과 확인')
 await p.keyboard.press('Control+s')
 const target=async()=>{
 const rel=(await readdir(join(root,'MI/노트'),{recursive:true})).find(n=>n.endsWith(title+'.md'))
 return rel?await readFile(join(root,'MI/노트',rel),'utf8'):''
 }
 await expect.poll(target).toContain('동일 위치 재측정 결과 확인')
 expect(await target()).toContain(id)
 await shot('02-note')
 await nav.locator('[data-date="2026-12-15"]').click()
 await expect(p.locator('.mod-root .le:visible').first()).toContainText(renamed)
 await shot('03-journal')
 await nav.locator('[data-nav=structure]').click()
 await expect(row).toContainText(renamed)
 await expect(insp).toContainText(id)
 await shot('04-return')
 expect((await readFile(dayPath,'utf8')).split('[['+id+']]').length-1).toBe(1)
 await nav.locator('[data-nav=week]').click()
 const week=p.locator('.mod-root [data-type=mi-week]:visible')
 const other=join(root,'MI/일지/2026/2026-12-16.md')
 const before=await readFile(dayPath,'utf8')
 const src=week.locator('[draggable=true][data-iss=T-0509]')
 await src.dragTo(week.locator('[data-day="2026-12-16"]'),{targetPosition:{x:72,y:16}})
 await expect.poll(()=>readFile(other,'utf8').catch(()=>'' )).toContain('[[T-0509]]')
 await expect.poll(()=>readFile(dayPath,'utf8')).not.toContain('[[T-0509]]')
 expect(await readFile(issuePath,'utf8')).toMatch(/due: ["']?2026-12-17/)
 expect(await readFile(other,'utf8')).toContain('  - 측정 조건 고정')
 expect(await readFile(issuePath,'utf8')).toMatch(/planned: ["']?2026-12-16/)
 await shot('05-move')
 await week.locator('.toast button').filter({hasText:'되돌리기'}).click({timeout:3000})
 await expect.poll(()=>readFile(issuePath,'utf8')).toMatch(/planned: ["']?2026-12-15/)
 await expect.poll(()=>readFile(dayPath,'utf8')).toEqual(before)
 expect(await readFile(other,'utf8').catch(()=>'' )).not.toContain('[[T-0509]]')
 await shot('06-undo')
 expect(errors).toEqual([])
 }catch(error){await shot('failure');console.error(errors.slice(0,4));throw error}
 })
})
