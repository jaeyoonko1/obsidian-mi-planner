import {readFile,writeFile,mkdir,mkdtemp,readdir,cp} from 'node:fs/promises'
import {resolve,join,dirname} from 'node:path'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {readZip} from '../release/archive.mjs'
const sha=data=>createHash('sha256').update(data).digest('hex')
const folder=await mkdtemp(resolve('qa/.tmp/업데이트-'))
const plugin='MI-Vault/.obsidian/plugins/mi-planner'
const old=resolve(process.argv[3] ?? 'release/MI-Planner-0.1.0.zip')
const versionOf=file=>file.match(/MI-Planner-([\d.]+(?:-beta)?)\.zip$/)[1]
const next=resolve(process.argv[2])
const versions=[old,next], releases=[]
for(const [i,file] of versions.entries()){
 const root=join(folder,String(i)),bytes=await readFile(file)
 assert.equal(sha(bytes),(await readFile(file+'.sha256','utf8')).split(/\s/)[0].toLowerCase())
 const files=readZip(bytes)
 for(const [name,data] of files){
  const path=resolve(root,name)
  assert.ok(path.startsWith(root+'\\'))
  await mkdir(dirname(path),{recursive:true})
  await writeFile(path,data,{flag:'wx'})
 }
 assert.equal(JSON.parse(files.get(plugin+'/manifest.json')).version,versionOf(file))
 releases.push({root,files,sha256:sha(bytes)})
}
const [installed,incoming]=releases
const user=new Map([['MI-Vault/시험 노트.md','합성 내용 유지'],[plugin+'/data.json','{"name":"합성"}']])
for(const [file,text] of user)await writeFile(join(installed.root,file),text,{flag:'wx'})
execFileSync(process.env.ComSpec,['/d','/c','.\\Update.cmd'],{cwd:incoming.root,env:{...process.env,MI_PILOT_TARGET:installed.root},windowsHide:true})
const roll=join(installed.root,'_rollback')
const ids=await readdir(roll)
assert.equal(ids.length,1)
const saved=join(roll,ids[0],'mi-planner-'+versionOf(old))
for(const file of ['manifest.json','styles.css','main.js']){
 assert.deepEqual(await readFile(join(installed.root,plugin,file)),incoming.files.get(plugin+'/'+file))
 assert.deepEqual(await readFile(join(saved,file)),installed.files.get(plugin+'/'+file))
}
const common='Pilot.Common.ps1'
const aurora=['0.3.0','0.4.0','0.4.1','0.4.2','0.4.3','0.4.4','0.4.5','0.5.0','0.5.1','0.5.2','0.5.3','0.5.4','0.5.5','0.6.0','0.6.1','0.6.3','0.6.4','0.6.5','0.6.6','0.6.7','0.6.8','0.6.9','0.6.10','0.7.0','0.7.1','0.7.2','0.7.3','0.7.4','0.7.5','0.7.6','0.7.7','0.7.8','0.8.0','0.8.1','0.8.2','0.8.3','0.8.4','0.8.5','0.8.6','0.8.7','0.8.8','0.8.9','0.8.10'].includes(versionOf(next))
const appearance='MI-Vault/.obsidian/appearance.json'
const changePrefs=aurora && JSON.parse(installed.files.get(appearance)).cssTheme==='MI Graphite'
if(aurora){
 for(const name of ['theme.css','manifest.json']){
  const theme='MI-Vault/.obsidian/themes/MI Aurora/'+name
  assert.deepEqual(await readFile(join(installed.root,theme)),incoming.files.get(theme))
 }
 const existing=JSON.parse(installed.files.get(appearance))
 assert.deepEqual(JSON.parse(await readFile(join(installed.root,appearance))),{...existing,cssTheme:'MI Aurora'})
 if(changePrefs)assert.deepEqual(await readFile(join(roll,ids[0],'appearance.json')),installed.files.get(appearance))
}
const isBeta=versionOf(next).endsWith('-beta')
for(const [file,bytes] of installed.files)if(!file.startsWith(plugin+'/')){
 if(changePrefs && file===appearance)continue
 if(aurora && file.startsWith('MI-Vault/.obsidian/themes/MI Aurora/')){
  const savedTheme=join(roll,ids[0],file.slice('MI-Vault/.obsidian/themes/'.length))
  assert.deepEqual(await readFile(savedTheme),bytes)
  await cp(savedTheme,join(installed.root,file),{force:true})
  continue
 }
 const changed=isBeta && file===common
 assert.deepEqual(await readFile(join(installed.root,file)),changed ? incoming.files.get(file) : bytes)
 if(changed)assert.deepEqual(await readFile(join(roll,ids[0],file)),bytes)
}
for(const [file,text] of user)assert.equal(await readFile(join(installed.root,file),'utf8'),text)
await cp(saved,join(installed.root,plugin),{recursive:true,force:true})
if(changePrefs)await cp(join(roll,ids[0],'appearance.json'),join(installed.root,appearance),{force:true})
if(isBeta)await cp(join(roll,ids[0],common),join(installed.root,common),{force:true})
for(const [file,bytes] of installed.files)assert.deepEqual(await readFile(join(installed.root,file)),bytes)
for(const [file,text] of user)assert.equal(await readFile(join(installed.root,file),'utf8'),text)
const result={old:installed.sha256,new:incoming.sha256,replaced:changePrefs||isBeta?4:3,...(aurora?{themeFiles:2}:{}),backups:1,unchanged:user.size,restored:installed.files.size}
console.log(result)
await writeFile('docs/review/update-'+versionOf(next)+'.json',JSON.stringify(result,null,2)+'\n')
