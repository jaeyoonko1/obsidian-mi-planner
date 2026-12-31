import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '../../plugin/node_modules/@playwright/test/index.js';
import { draftBodies, type Evidence } from './model';
import { read, type Files } from './fixtures';
import { until } from './driver';

export const statePath='MI/.mi/state.json';
export const recoveryPath='MI/.mi/recovery.json';
export const draftPath='MI/.mi/drafts.json';
export const backupRoots=['MI/.mi/archive','MI/보관','.trash'];
export function copyOf(file:string,path:string) {
  const relative=file.replaceAll('\\','/').replace(/\.bak$/,'');
  if(relative.includes('/')) return relative.endsWith('/'+path) || relative===path;
  return relative.replace(/^F84-\d+-/,'')===path.split('/').pop();
}
export const iconKey='noteIcon:N-84000';
export type Entry={path:string;text:string;at:number;deadline?:number;aliases?:string[]};
export type Check=Evidence & { detail?:unknown; allowed?:string[]; cleanup?:()=>Promise<void>; offline?:()=>Promise<void> };
export function jsonValid(raw:string|undefined) {
  if(raw===undefined) return true;
  try { const data=JSON.parse(raw); return !!data && typeof data==='object' && !Array.isArray(data); }
  catch(error) { if(error instanceof SyntaxError) return false; throw error; }
}
export function intact(before:Files,after:Files,path:string,versions:string[]) {
  return [before[path],...versions].includes(after[path]) && [statePath,draftPath,recoveryPath].every(key=>
    (!Object.hasOwn(before,key)||Object.hasOwn(after,key)) && jsonValid(after[key]));
}
export function checkpoint(vault:string,path:string) {
  const files:Files={};
  for(const key of [path,statePath,draftPath,recoveryPath]) {
    const body=read(vault,key);
    if(body!==undefined) files[key]=body;
  }
  return files;
}
export async function saved(p:Page,vault:string,entries:Entry[],killedAt?:number,peer?:Page):Promise<Check> {
  const copies:Record<string,string[]>={};
  const end=Math.max(...entries.map(e=>e.at))+4000;
  const collect=async()=>{
    const raws=[read(vault,draftPath)??'',read(vault,recoveryPath)??'',...await p.evaluate(()=>Object.entries(localStorage)
      .filter(([k])=>/draft|recover/i.test(k)).map(([,v])=>v))];
    const notice=await p.locator('.le-conflict:visible,.notice:visible,.mi-save-state:visible,[role=alert]:visible,.mi-status:visible').allTextContents();
    if(peer) notice.push(...await peer.locator('.le-conflict:visible,.notice:visible,.mi-save-state:visible,[role=alert]:visible,.mi-status:visible').allTextContents());
    const warningFor=(path:string)=>notice.some(line=>{
      if(!/충돌|초안|바뀌|바꿨어|삭제|저장 안|저장하지|실패|없어요|다른 곳|다시 시도|저장 못/.test(line)) return false;
      const named=line.match(/[^/\s·]+\.(?:md|tsv|json)/g);
      return !named || line.includes(path.split('/').pop()!);
    });
    let same=true,converged=true,warning=true;
    for(const {path,text,aliases=[]} of entries) {
      const disk=[path,...aliases].map(f=>read(vault,f)??'');
      const drafts=raws.flatMap(raw=>draftBodies(raw,path,aliases));
      copies[path]=[...disk,...drafts];
      if(!disk.some(v=>v.includes(text))) {
        same=false;
        warning=warning&&warningFor(path);
        if(!warning || !drafts.some(v=>v.includes(text))) converged=false;
      }
    }
    return {same,warning,converged,notice};
  };
  let status=await collect();
  if(!killedAt && !status.converged) await until(async()=> (status=await collect()).converged,Math.max(0,end-Date.now()));
  if(!status.same) {
    for(const root of backupRoots) {
      const dir=join(vault,root);
      if(!existsSync(dir)) continue;
      for(const file of readdirSync(dir,{recursive:true,encoding:'utf8'})) {
        if(!/\.(md|tsv|json)(?:\.bak)?$/i.test(file)) continue;
        const candidates=entries.filter(e=>[e.path,...e.aliases??[]].some(path=>copyOf(file,path)) || /(drafts|recovery)\.json/.test(file));
        if(!candidates.length || !statSync(join(dir,file),{throwIfNoEntry:false})?.isFile()) continue;
        const body=read(dir,file);
        if(!body) continue;
        for(const e of candidates) {
          const values=/(drafts|recovery)\.json/.test(file)?draftBodies(body,e.path,e.aliases):[body];
          copies[e.path].push(...values.filter(v=>v.includes(e.text)));
        }
      }
    }
  }
  const accepted=entries.map(e=>({path:e.path,text:e.text,age:(killedAt??Date.now())-e.at,deadline:e.deadline??0}));
  return {copies,accepted,detail:status,...(killedAt?{}:{converged:status.converged,silent:!status.same&&!status.warning})};
}
