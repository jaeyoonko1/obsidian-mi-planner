// Run from plugin/ with node test/bench/second-brain.mjs. No vault or network access.
import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';
import { chromium } from '@playwright/test';
import { resolve } from 'node:path';

const browser = await chromium.launch({channel:'msedge',args:['--disable-background-networking','--disable-sync']});
try {
  const page = await browser.newPage({offline:true});
  for (const [name,ref] of [['before','c64cc47'],['after',null]]) {
    const entry = 'src/editor/paletteSearch.ts';
    const bundle = await build({bundle:true,platform:'browser',globalName:name,write:false,
      ...(ref ? {stdin:{contents:execFileSync('git',['show',ref+':plugin/'+entry],{encoding:'utf8'}),
        resolveDir:resolve('src/editor'),loader:'ts'}} : {entryPoints:[entry]})});
    await page.addScriptTag({content:bundle.outputFiles[0].text});
  }
  const results = await page.evaluate(async()=>{
    const notes=new Map(), issues=new Map(), journals=new Map(), files=new Set(), texts=new Map();
    const groups=[[],[],[]];
    for(let i=0;i<6000;i++){
      const group=i<4500?'노트':i<5000?'기록':'이슈';
      const id=(group==='이슈'?'T-':group==='기록'?'일지':'N-')+(1000+i);
      const path='MI/'+group+'/'+id+'.md';
      if (i<4000) notes.set(id,{id,path});
      if (i<4500) files.add(path);
      else if(i<5000) journals.set(id,path);
      else issues.set(id,{id,path});
      texts.set(path,'---\nkey: synthetic\n---\n'+'합성 기록입니다. '.repeat(80)+'표식'+i);
      groups[i<4500?0:i<5000?1:2].push({path,key:id,group,haystack:path.toLowerCase()});
    }
    const stats = {before:{index:[],key:[]},after:{index:[],key:[]}};
    for(let trial=0;trial<6;trial++) for(const name of trial%2?['before','after']:['after','before']){
      const {loadPaletteBodies,PalettePage}=window[name];
      const data={notes,journals,issues,tree:{files},read:async path=>texts.get(path)};
      const start=performance.now();
      const bodies=await loadPaletteBodies(data);
      const stat=stats[name];
      if(trial)stat.index.push(performance.now()-start);
      stat.count=bodies.size;
      for(const term of ['표','표식','표식3','표식39','표식399','표식3999','표식5999','없는말','t-599','합성 5555']){
        const time=performance.now();
        for(const rows of groups)new PalettePage(rows,term,8).advance(bodies);
        if(trial)stat.key.push(performance.now()-time);
      }
    }
    return stats;
  });
  const pct=(values,p)=>values.sort((a,b)=>a-b)[Math.ceil(values.length*p)-1].toFixed(2);
  for(const [version,s] of Object.entries(results)) console.log(version,{documents:s.count,
    indexMedianMs:pct(s.index,.5),keyMedianMs:pct(s.key,.5),keyP95Ms:pct(s.key,.95)});
} finally { await browser.close(); }
