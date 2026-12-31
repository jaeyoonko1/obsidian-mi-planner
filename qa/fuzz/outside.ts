import { appendFileSync,existsSync,mkdirSync,renameSync,truncateSync,writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { basename,dirname,join,posix } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { issue,note,plan,read,restore,trash } from './fixtures';
import { type Driver,until } from './driver';
import type { Operation } from './operations';
import { saved,statePath,jsonValid,type Check } from './recovery';
import { choose,colourOf } from './icon';

// FileShare.None is necessary on Windows. A POSIX advisory lock would not test EBUSY.
async function lock(path:string,ms:number) {
  if(process.platform!=='win32') throw Error('Exclusive lock requires Windows');
  const command="$ErrorActionPreference='Stop';$f=[IO.File]::Open($env:LL_FILE,'Open','ReadWrite','None');"+
    "try{[Console]::WriteLine('ready');[Threading.Thread]::Sleep([int]$env:LL_MS)}finally{$f.Dispose()}";
  const child=spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],
    {windowsHide:true,env:{...process.env,LL_FILE:path,LL_MS:String(ms)}});
  let error='';
  child.stderr.on('data',s=>error+=s);
  const done=once(child,'close').then(([code])=>{if(code!==0) throw Error('Lock failed '+error);});
  await Promise.race([once(child.stdout,'data'),done.then(()=>{throw Error('Lock exited before readiness');})]);
  try {read(dirname(path),basename(path));throw Error('Expected EBUSY during exclusive lock');}
  catch(e) {if((e as NodeJS.ErrnoException).code!=='EBUSY') throw e;}
  return {done};
}

// Outside text must never satisfy the recovery check for accepted input.
export const externalTag=(marker:string)=>'OUT'+marker.slice(1);

export function rewrite(path:string,before:string,op:string,tag:string) {
  if(op==='eol') return before.includes('\r\n')?before.replaceAll('\r\n','\n'):before.replaceAll('\n','\r\n');
  if(path===statePath) {
    const obj=JSON.parse(before);
    if(op==='append') return before.slice(0,before.lastIndexOf('}'))+(Object.keys(obj).length?',':'')+'"ll84":"'+tag+'"}';
    if(op==='frontmatter') obj.lastView={...obj.lastView,ll84:tag};
    else obj.ll84=tag;
    return JSON.stringify(obj,null,2)+'\n';
  }
  if(op==='frontmatter') return before.replace(/^---\r?\n/,'$&ll84: "'+tag+'"\n');
  if(path===plan) return op==='append'?before+'S-FZAA83\t840030\t'+tag+'\tmi\tOptical\tA\tA1\tNEW84\t3\t\t\t\n':
    before.replace(/\tBeta\t/,'\t'+tag+'\t');
  return op==='append'?before+'\n'+tag:before.replace(/(---\r?\n)[\s\S]*$/m,(all)=>
    all.slice(0,all.lastIndexOf('---')+3)+'\n'+tag);
}

export async function outside(d:Driver,a:Operation,marker:string):Promise<Check> {
  const {p,vault}=d, {op,screen}=a;
  const file=screen==='outsideNote'?note('race'):screen==='outsidePlan'?plan:screen==='outsideIssue'?issue:statePath;
  const meta=file===plan&&op==='frontmatter';
  const target=meta?plan.replace('.steps.tsv','.md'):file;
  const parent=op.endsWith('Folder');
  const from=parent?posix.dirname(target):target;
  const kind=op.replace('Folder','');
  const relocate=['rename','move','delete'].includes(kind);
  const dest=(kind==='delete'?'.trash/':kind==='move'?'MI/LL84-moved/':posix.dirname(from)+'/')+
    marker+'-'+posix.basename(from);
  const newFile=dest+file.slice(from.length);
  const location=join(vault,target);
  const tag=externalTag(marker);
  const isState=file===statePath;
  if(file===note('race')) {
    await d.nav('issues');
    restore(vault,{[file]:d.base[file]});
    await d.openNote('race');
  } else await d.open(file===plan?'plan':file===issue?'detail':'plain');
  const colour=isState&&colourOf(vault)===a.keys?'pink':a.keys;
  const apply=isState?await choose(d,colour):undefined;
  const row=d.target(file===issue?'detail':file===plan?'plan':'plain',a.target);
  if(!isState) {
    if(file===plan) await row.dblclick();
    else {await row.click();await p.keyboard.press('End');}
  }
  const original=read(vault,target);
  if(original===undefined) throw Error('No outside fixture '+target);
  if(isState && op==='eol' && !original.includes('\n')) writeFileSync(location,original+'\n');
  const before=read(vault,target)!;
  const proposed=relocate||op==='lock'?before:rewrite(target,before,op,tag);
  if(!relocate&&op!=='lock'&&proposed===before) throw Error('Outside edit made no change '+op);
  let displaced=false;
  const restoreLocation=async()=>{
    if(!displaced) return;
    let lastError:unknown;
    const restored=await until(()=>{
      try {
        if(existsSync(join(vault,from))) trash(vault,from);
        renameSync(join(vault,dest),join(vault,from));
        displaced=false;
        return true;
      } catch(error) {
        if(!['EPERM','EBUSY','EACCES'].includes((error as NodeJS.ErrnoException).code??'')) throw error;
        lastError=error;
        return false;
      }
    });
    if(!restored) throw lastError;
  };
  const cleanup=async()=>{
    await restoreLocation();
    if(!relocate&&op!=='lock') restore(vault,{[target]:original});
    await d.dismiss();
    await d.nav('issues');
    if(relocate) await d.reload();
  };
  const held=op==='lock'?await lock(location,a.size):undefined;
  try {
    let accepted=true;
    if(!isState) {
      await p.keyboard.insertText(marker);
      accepted=await p.evaluate(text=>{
        const e=document.activeElement;
        return (e instanceof HTMLInputElement||e instanceof HTMLTextAreaElement?e.value:e?.textContent)?.includes(text)??false;
      },marker);
    }
    const at=Date.now();
    if(relocate) {
      mkdirSync(dirname(join(vault,dest)),{recursive:true});
      renameSync(join(vault,from),join(vault,dest));
      displaced=true;
    } else if(op==='atomic') {
      const temp=location+'.'+marker+'.tmp';
      writeFileSync(temp,proposed,{flag:'wx'});
      renameSync(temp,location);
    } else if(op==='truncate') {
      truncateSync(location,0);
      await delay(10*a.size);
      writeFileSync(location,proposed);
    } else if(op==='append') {
      const prefix=isState?before.slice(0,before.lastIndexOf('}')):before;
      if(isState) truncateSync(location,Buffer.byteLength(prefix));
      appendFileSync(location,proposed.slice(prefix.length));
    }
    else if(!held) writeFileSync(location,proposed);
    if(apply) await apply.click();
    else if(file===plan) await p.keyboard.press('Enter');
    else if(file===issue) await p.keyboard.press('Tab');
    await held?.done;
    const aliases=relocate?[newFile]:[];
    const evidence:Check={allowed:[file,target,...aliases]};
    if(isState) {
      const changed=await until(()=>colourOf(vault)===colour,Math.max(0,at+4000-Date.now()));
      const warning=await p.locator('.notice:visible,[role=alert]:visible').allTextContents();
      evidence.converged=changed;
      evidence.silent=!changed&&!warning.some(s=>/저장|충돌|실패|바뀌|다시 시도/.test(s));
      evidence.intact=jsonValid(read(vault,file));
      evidence.detail={warning,colour,changed};
    } else if(accepted) Object.assign(evidence,await saved(p,vault,[{path:file,text:marker,at,aliases}]));
    else {evidence.routed=false;evidence.silent=!await p.locator('.notice:visible').count();}
    const actual=read(vault,relocate?newFile:target);
    if(relocate) evidence.external=actual!==undefined && (read(vault,file)===undefined || isState);
    else if(op==='eol') evidence.external=!!actual && (proposed.includes('\r\n')? !/(^|[^\r])\n/.test(actual)&&actual.includes('\r\n'):!actual.includes('\r\n'));
    else if(!held) evidence.external=!!actual?.includes(tag);
    evidence.detail={before,proposed,actual,status:evidence.detail};
    return {...evidence,cleanup,offline:parent?restoreLocation:undefined};
  } catch(error) {
    try {await held?.done;} finally {await cleanup();}
    throw error;
  }
}
