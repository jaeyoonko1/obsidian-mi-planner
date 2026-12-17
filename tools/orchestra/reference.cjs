const { chromium } = require('../../plugin/node_modules/@playwright/test')
const { pathToFileURL }=require('node:url')
const {resolve}=require('node:path')
const fs=require('node:fs')
const hash=require('node:crypto').createHash('sha256')
const source='design/mi-obsidian-mockup.html'
const matrix=process.argv.includes('--matrix')
const out=matrix?'qa/screens/011/ref':'qa/screens/reference'
fs.mkdirSync(out,{recursive:true})
fs.mkdirSync('docs/review',{recursive:true})
const capture=async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true})
 try {
 const ctx=await browser.newContext({offline:true,viewport:{width:1440,height:900}})
 const p=await ctx.newPage()
 p.setDefaultTimeout(3500)
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 const checklist=['# MI Planner 시안 대조 기준','','기준 파일 `'+source+'`  ','SHA-256 `'+hash.update(fs.readFileSync(source)).digest('hex')+'`','','Edge 오프라인 1440×900에서 직접 연 화면이다. 구현 결과는 실제 Obsidian에서 별도로 비교한다.','']
 for(const [width,height] of (matrix?[[1440,900],[1280,800],[1024,768]]:[[1440,900]])) for(const [label,theme,density] of (matrix?['dark','light'].flatMap(t=>['compact','normal','cozy'].map(d=>[t+'-'+d,t,d])):[['dark','dark','normal'],['light','light','normal'],['dense','dark','compact'],['cozy','dark','cozy']])){
 const mode=matrix?width+'-'+label:label
 await p.setViewportSize({width,height})
 await p.goto(pathToFileURL(resolve(source)).href)
 if(theme==='light')await p.click('#mock [data-a=theme]')
 for(let i=0;i<['compact','normal','cozy'].indexOf(density);i++)await p.click('#mock [data-a=dens]')
 const actual=await p.locator('html').evaluate(e=>({...e.dataset}))
 if(actual.theme!==theme||actual.density!==density)throw Error(JSON.stringify(actual)); console.log(mode,actual); await p.addStyleTag({content:'#toast,.toast {visibility:hidden!important}'})
 const shot=async(name,selector,region='#host')=>{
 if(selector)await p.locator(selector).first().click()
 await p.evaluate(()=>document.fonts.ready)
 await p.screenshot({path:out+'/'+name+'-'+mode+'.png',animations:'disabled'})
 if(mode==='dark'){
 const list=await p.locator(region).evaluateAll(a=>Array.from(new Set(a.flatMap(e=>Array.from(e.querySelectorAll('button,input,select,textarea,[role=button],th,h1,h2,h3,.ih,.sec,.meta,.sub,.grh,.th,label,[contenteditable]')).filter(x=>x.getClientRects().length).map(x=>(x.getAttribute('aria-label')||x.title||x.placeholder||(x.isContentEditable?'직접 편집':x.innerText)||'').trim().replace(/\s+/g,' ').slice(0,68))).filter(Boolean))))
 checklist.push('## '+name,'','[다크](../../'+out+'/'+name+'-dark.png) · [라이트](../../'+out+'/'+name+'-light.png) · [촘촘](../../'+out+'/'+name+'-dense.png) · [여유](../../'+out+'/'+name+'-cozy.png)','',...list.map(x=>'- [ ] '+x),'')
 }
 }
 await shot('today','[data-nav=today]','body')
 for(const n of ['tasks','week','month'])await shot(n,'[data-nav='+n+']')
 await shot('day','#host [data-day="2026-12-14"]')
 await shot('structure','[data-nav=structure]','#host,#insp')
 await shot('classification','[data-m=class]')
 await shot('free','[data-m=free]')
 await shot('plan','[data-plan]','#host,#insp')
 await shot('note','button[data-i="3"]')
 await shot('source','#host [data-a=raw]')
 await shot('palette','[data-a=pal]','body')
 await p.keyboard.press('Escape')
 await shot('import','[data-a=import]','body')
 await p.keyboard.press('Escape')
 }
 if(errors.length)throw Error(errors.join('\n'))
 if(!matrix)fs.writeFileSync('docs/review/mockup-checklist.md',checklist.join('\n'))
 }finally{await browser.close()}
}
capture().catch(e=>{console.error(e);process.exitCode=1})

