import { createHash } from 'node:crypto';
import { pause, type IO } from './io';

export type Entry = {
  size:number; time:number; change:number; hash:string; mirror:number; mirrorChange:number;
};
export interface Snapshot {
  id:string;
  finished:number;
  files:Map<string,Entry>;
  kept:string[];
  expired:string[];
  skipped:string[];
  moved:number;
  changed:number;
  bytes:number;
}
export type Summary=Omit<Snapshot,'files'>;
export const validId = (name:string) => /^\d{13}$/.test(name);
export const digestName = (s:string) => /^[a-f0-9]{64}$/.test(s);
export function safePath(path:string) {
  return path.split('/').every(s=>s && !/[. ]$|[\\:*?"<>|\x00-\x1f]/.test(s) &&
    !/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(\.|$)/i.test(s));
}

// Each line is a bounded JSON record. Yield between batches even on a warm disk.
export async function encode({files,...header}:Snapshot) {
  const lines:string[]=[];
  const check=createHash('sha256').update(JSON.stringify(header));
  for(const pair of files) {
    const line=JSON.stringify(pair);
    check.update(line);
    lines.push(line);
    if(lines.length%512===0) await pause(0);
  }
  return '{"info":'+JSON.stringify({...header,checksum:check.digest('hex')})+',"files":[\n'+lines.join(',\n')+'\n]}';
}

export function load(io:IO,root:string,id:string,summary:true):Promise<Summary>;
export function load(io:IO,root:string,id:string):Promise<Snapshot>;
export async function load(io:IO,root:string,id:string,summary=false):Promise<Snapshot|Summary> {
  const path=root+'/목록/'+id+'.json';
  const invalid=()=>Error('백업 목록이 손상됐어요. 폴더를 확인하세요. '+id);
  if(!validId(id) || (await io.stat(path))?.kind!=='file') throw invalid();
  const lines=summary && io.header?[await io.header(path)]: (await io.read(path)).split('\n');
  const {checksum,...head}=JSON.parse(lines[0]+']}').info;
  if(head.id!==id || !Number.isFinite(head.finished) || !head.kept.every(digestName) ||
     !head.expired.every(digestName) || !head.skipped.every((p:unknown)=>typeof p==='string') || !digestName(checksum)) throw invalid();
  if(summary) return head as Summary;
  if(lines.pop()!==']}') throw invalid();
  const check=createHash('sha256').update(JSON.stringify(head));
  const files=new Map<string,Entry>();
  for(let i=1;i<lines.length;i++){
    if(lines.length===2 && !lines[i]) break;
    const line=lines[i].replace(/,$/,'');
    check.update(line);
    const [p,f]=JSON.parse(line);
    if(!safePath(p) || files.has(p) || !digestName(f.hash) || ![f.size,f.time,f.change,f.mirror,f.mirrorChange].every(Number.isFinite)) throw invalid();
    files.set(p,f);
    if(i%512===0) await pause(0);
  }
  if(check.digest('hex')!==checksum) throw invalid();
  return {...head,files} as Snapshot;
}
