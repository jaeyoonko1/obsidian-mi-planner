import { isDateKey,todayInSeoul } from '../core/dates';
import { archiveRoot } from '../data/backup';
import { scan } from './engine';
import { disk,parents } from './io';
import { shiftMonths,type Preferences } from './schedule';

export function archiveCandidate(path:string,before:string) {
  const match=/^MI\/\.mi\/archive\/(\d{4}-\d\d-\d\d)\/(?:(?:[01]\d|2[0-3])[0-5]\d[0-5]\d [^/]+|[a-f0-9-]{36})\/.+\.bak$/i.exec(path);
  return path.startsWith(archiveRoot+'/') && !!match && isDateKey(match[1]) && match[1]<before;
}
export async function copies(vault:string,months:number,step:()=>Promise<void>) {
  const root=vault+'/'+archiveRoot;
  const result={count:0,bytes:0,old:[] as string[]};
  for(const part of ['MI','MI/.mi',archiveRoot]) if((await disk.stat(vault+'/'+part))?.kind!=='dir') return result;
  const cutoff=months?todayInSeoul(shiftMonths(Date.now(),-months)):'';
  for(const [p,s] of (await scan(disk,root,step)).files) {
    const path=archiveRoot+'/'+p;
    if(!archiveCandidate(path,'9999-12-31')) continue;
    result.count++;result.bytes+=s.size;
    if(archiveCandidate(path,cutoff)) result.old.push(path);
  }
  return result;
}
export async function trashCopies(vault:string,paths:string[],step:()=>Promise<void>,trash:(path:string)=>Promise<void>) {
  for(const p of paths) {
    await step();
    await parents(disk,vault,p);
    if((await disk.stat(vault+'/'+p))?.kind==='file') await trash(p);
  }
}
export const bytes=(n:number)=>n<1024*1024?Math.ceil(n/1024)+'KB':(n/1024/1024).toFixed(1)+'MB';
export const when=(n:number)=>new Date(n).toLocaleString('ko-KR',{month:'long',day:'numeric',weekday:'short',hour:'2-digit',minute:'2-digit',hour12:false});
export function backupStatus(p:Preferences,running:boolean,error:string,missing=0) {
  if(running) return {title:p.checked?'백업하는 중':'첫 백업을 만드는 중',detail:'계속 써도 돼요. 꺼도 이어서 해요.'};
  if(missing) return {title:'파일 '+missing+'개가 없어져서 멈췄어요.',detail:'백업에는 남아 있어요. 직접 지웠다면 이어서 하세요.'};
  if(error) return {title:error,detail:p.checked?'마지막 확인 · '+when(p.checked):'위치를 확인한 뒤 다시 시도하세요.'};
  if(!p.enabled) return {title:p.checked?'백업을 껐어요.':'아직 백업이 없어요',detail:p.folder};
  if(p.skipped.length) return {title:p.skipped.length+'개를 담지 못했어요. 권한과 변경 내용을 확인하세요.',detail:p.skipped.join(', ')};
  return {title:p.checked?when(p.checked)+'에 확인했어요':'첫 백업을 기다려요',detail:'노트와 파일 '+p.count.toLocaleString()+'개, '+bytes(p.size)};
}
