import {test,expect,withIsolatedVault,copyBuiltPlugin} from './harness'
import {writeFile,cp} from 'node:fs/promises'
import {repo} from '../tools/vault-fixtures.mjs'
import {join} from 'node:path'
test('first start',async({},info)=>withIsolatedVault('MI-Vault',info,async vault=>{
 await copyBuiltPlugin(vault)
 const conf=join(vault,'.obsidian')
 await writeFile(join(conf,'community-plugins.json'),'["mi-planner"]')
 const leaf=(id,type)=>({id,type:'tabs',children:[{id:id+'l',type:'leaf',state:{type,state:{}}}]})
 await writeFile(join(conf,'workspace.json'),JSON.stringify({main:{id:'m',type:'split',direction:'vertical',children:[leaf('a','mi-today')]},left:{id:'l',type:'split',direction:'horizontal',children:[leaf('b','mi-nav')],width:234},right:{id:'r',type:'split',direction:'horizontal',children:[leaf('c','mi-inspector')],width:290},active:'al'}))
 await cp(join(repo,'theme','MI Graphite'),join(conf,'themes','MI Graphite'),{recursive:true})
 await writeFile(join(conf,'appearance.json'),JSON.stringify({cssTheme:'MI Graphite',theme:'obsidian'}))
},async p=>{
await p.clock.setFixedTime(new Date('2026-12-15T09:00:00+09:00'))
p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,280))})
await p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click({timeout:7000})
await p.getByText('시작하기',{exact:true}).waitFor({timeout:5000})
await expect(p.locator('.mi-welcome')).toBeVisible()
await p.getByText('더 보기',{exact:true}).click({timeout:3000})
await expect(p.locator('.mi-options')).toBeVisible()
await p.locator('.mi-welcome [name=user]').fill('합성 담당')
await p.locator('.mi-welcome [name=density]').selectOption('normal')
await expect.poll(()=>p.context().pages().length).toBe(1)
await p.getByText('예시로 둘러보기',{exact:true}).click()
await expect(p.locator('.mod-root')).toContainText('오검출')
await expect(p.locator('.mod-root .mi-root:visible').first()).toHaveAttribute('data-density','normal')
await expect(p.locator('.mi-welcome')).toHaveCount(0)
const schema = () => p.evaluate(async () => JSON.parse(await window.app.vault.adapter.read('MI/.mi/schema.json')))
expect((await schema()).files.issue.fields.status.allowed).toEqual(['todo','doing','hold','done'])
await p.evaluate(async () => {
 const adapter = window.app.vault.adapter
 const path = 'MI/_설명서.md'
 await adapter.write(path,'합성 메모\n' + await adapter.read(path))
 await adapter.write('MI/.mi/structure.json',JSON.stringify({levels:[{key:'check',rank:1,icon:'star',color:'mint',name:'확인 작업'}],fields:[{key:'f_sample',name:'표본',type:'number'}]}))
})
await expect.poll(async () => (await schema()).files.issue.fields.f_sample?.label).toBe('표본')
await expect.poll(async () => p.evaluate(async () => window.app.vault.adapter.read('MI/_설명서.md'))).toMatch(/^합성 메모[\s\S]*check 확인 작업/)

}))
