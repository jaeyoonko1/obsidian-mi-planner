import { cannotLink } from '../util/fsLink';
import { randomUUID } from 'node:crypto';
import { backupPath } from '../data/backup';
import { safePath,scan,type Engine } from './engine';
import { code,disk,parents,removeFile,retry } from './io';
import type { Entry,Snapshot } from './lists';

export interface RestoreRequest {
  path:string;
  source:string|null;
  hash:string|null;
  expected:string|null;
}
export type Guard=()=>void|Promise<void>;
export interface Difference {
  path:string; kind:'바뀜'|'옮김'|'지워짐'|'없음'|'읽기 실패'; moved?:string;
  expected:string|null; entry:Entry;
}
const protectedPath=(path:string)=>/^(?:MI\/\.mi\/(?:archive(?:\/|$)|recovery\.json$)|\.trash\/|\.git\/)/i.test(path);
export async function differences(engine:Engine,date:Snapshot,step=async()=>{}) {
  const {io,vault}=engine;
  const skipped=new Set<string>();
  const {files}=await scan(io,vault,step,skipped);
  const live=new Map<string,string>(),added=new Map<string,string[]>();
  for(const p of files.keys()){
    await step();
    if(protectedPath(p)) continue;
    try {
      const hash=await retry(()=>io.hash(vault+'/'+p));
      live.set(p,hash);
      if(!date.files.has(p)) {
        const items=added.get(hash)??[];
        items.push(p);added.set(hash,items);
      }
    } catch(error) {
      if(!['EACCES','EBUSY','EPERM','ENOENT'].includes(code(error))) throw error;
      skipped.add(p);
    }
  }
  const catalog=await engine.catalog(await engine.summaries(step),step);
  const result:Difference[]=[];
  for(const [path,entry] of date.files) {
    const expected=live.get(path)??null;
    if(protectedPath(path)||entry.hash===expected) continue;
    const moved=!expected?added.get(entry.hash)?.pop():undefined;
    const kind=skipped.has(path)?'읽기 실패':moved?'옮김':!catalog.where.has(entry.hash)?'없음':expected?'바뀜':'지워짐';
    result.push({path,kind,moved,entry,expected});
  }
  return result;
}

async function install(from:string,to:string) {
  try {await disk.link(from,to)}
  catch(error) {
    if(!cannotLink(error)) throw error;
    // No hard links here (exFAT). A copy of a large file could be cut short by a crash, a rename cannot.
    if(await disk.stat(to)) throw error;
    await disk.rename(from,to);
  }
}

// Called only inside the store queue. The inverse points at bytes in the hidden archive.
export async function applyBytes(vault:string,request:RestoreRequest,guard:Guard,trash:(path:string)=>Promise<void>):Promise<RestoreRequest> {
  const {path,source,hash,expected}=request;
  if(!safePath(path)||protectedPath(path)||(!source)!==(!hash)) throw Error('복원할 파일 경로를 확인하세요.');
  const target=vault+'/'+path;
  const archive=backupPath(path,()=>false,Date.now(),randomUUID());
  const saved=vault+'/'+archive;
  const stage='MI/.mi/cache/'+randomUUID()+'.tmp';
  const tmp=vault+'/'+stage;
  const stale=()=>Error('파일이 바뀌었어요. 다시 비교하세요. '+path);
  async function check() {
    await guard();
    const s=await disk.stat(target);
    if(s && s.kind!=='file' || (s?await disk.hash(target):null)!==expected) throw stale();
  }
  await guard();
  await parents(disk,vault,path,true);
  await check();
  if(expected) await parents(disk,vault,archive,true);
  if(!source) {
    await disk.copy(target,saved);
    if(await disk.hash(saved)!==expected) throw stale();
    await check();
    await trash(path);
  } else {
    await parents(disk,vault,stage,true);
    try {
      if((await disk.stat(source))?.kind!=='file') throw stale();
      await disk.copy(source,tmp);
      if(await disk.hash(tmp)!==hash) throw Error('백업 내용이 달라요. 다른 날짜를 확인하세요. '+path);
      if(!expected) {await check();await install(tmp,target)}
      else {
        // Archive beside the file and replace it in one rename: a crash at any point leaves the old or the new one.
        try {await disk.link(target,saved)}
        catch(error) {
          if(!cannotLink(error)) throw error;
          await disk.copy(target,saved);
        }
        const before=await disk.stat(target);
        if(await disk.hash(saved)!==expected) throw stale();
        await check();
        const now=await disk.stat(target);
        if(!now || !before || now.size!==before.size || now.time!==before.time || now.change!==before.change) throw stale();
        await disk.rename(tmp,target);
      }
      if(await disk.hash(target)!==hash) throw stale();
    } finally {await removeFile(disk,tmp)}
  }
  return {path,expected:hash,source:expected?archive:null,hash:expected};
}
