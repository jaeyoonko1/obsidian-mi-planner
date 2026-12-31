import { basename, join } from 'node:path';
import { appendFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { runFuzz } from './run';
import { known } from './known';
import { screens } from './operations';
import { seedStatus } from './model';
import { largeFixtures } from './large';
import { fixtures, restore } from './fixtures';

async function large(page,vault,host) {
  const date=await page.evaluate(()=>new Date().toLocaleDateString('sv-SE'));
  const base=fixtures(date), additions=largeFixtures(date);
  const result={};
  for(const [dir,total] of [['노트',5000],['이슈',3000],['일지',400]]) {
    const prefix='MI/'+dir+'/';
    const files=new Set(readdirSync(join(vault,prefix),{recursive:true,encoding:'utf8'})
      .filter(f=>f.endsWith('.md')).map(f=>prefix+f.replaceAll('\\','/')));
    for(const key in base) if(key.startsWith(prefix)) files.add(key);
    for(const [key,value] of Object.entries(additions)) {
      if(files.size>=total) break;
      if(key.startsWith(prefix)&&!files.has(key)) {
        result[key]=value;
        files.add(key);
      }
    }
    if(files.size!==total) throw Error('Unexpected large vault count '+dir+' '+files.size);
  }
  if(Object.keys(result).length) {
    restore(vault,result);
    page=await host.restart();
  }
  return page;
}

// Bundle with esbuild for the legacy lab or call through scripts/ll-fuzz.mjs.
export default async function lab({page,vault,log,host,folder}) {
  await page.setViewportSize({width:1440,height:900});
  const [first='8401',count='1',steps='200',selection='all',dir='random']=process.argv.slice(5);
  if (![first,count,steps].every(x=>/^\d+$/.test(x)&&Number(x)>0) || (!folder&&!/^[\w-]+$/.test(dir)))
    throw Error('Invalid run parameters');
  const output=join('out',basename(vault),folder??dir);
  mkdirSync(output,{recursive:true});
  const largeMode=selection==='large'||selection.startsWith('large,');
  const mode=largeMode?selection.split(',').slice(1).join(',')||'all':selection;
  const available=host?[...screens,'crash']:[...screens];
  const pool=mode==='mixed'?screens:['all','known'].includes(mode)?available:mode.split(',');
  if(pool.some(name=>!available.includes(name))) throw Error('Unknown screen '+selection);
  if(largeMode) {
    if(!host) throw Error('Large mode requires ll');
    page=await large(page,vault,host);
  }
  const replay=process.env.FUZZ_REPLAY;
  for(let i=0;i<(mode==='known'?known.length:Number(count));i++) {
    const seed=Number(first)+i;
    const trace=replay?JSON.parse(readFileSync(replay,'utf8')).shortest:mode==='known'?known[i]:undefined;
    const options={page,context:page.context(),vault,host,output,seed,trace,steps:Number(steps),screens:pool,
      defer:process.env.FUZZ_DEFER==='1',
      log(line) {
        if(line.startsWith('{')) appendFileSync(join(output,'steps.jsonl'),JSON.stringify({seed,...JSON.parse(line)})+'\n');
        else log(line);
      }};
    let result;
    try {result=await runFuzz(options);}
    catch(error) {
      const crash={seed,status:'crash',error:String(error.stack??error)};
      writeFileSync(join(output,'result.json'),JSON.stringify(crash));
      throw error;
    }
    page=options.page;
    const groups=result.failures.map(f=>f.group);
    const summary={seed,steps:result.steps,ms:result.ms,groups,
      status:seedStatus(trace?.length??Number(steps),result.steps,groups.length,false)};
    writeFileSync(join(output,'result.json'),JSON.stringify(summary));
    appendFileSync(join(output,'seeds.jsonl'),JSON.stringify(summary)+'\n');
    log(JSON.stringify(summary));
  }
}
