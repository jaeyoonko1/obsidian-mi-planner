import { createHash } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import * as fs from 'node:fs/promises';
import { toNamespacedPath, resolve } from 'node:path';

export interface Info {
  kind:'dir'|'file'|'link';
  size:number;
  time:number;
  change:number;
}
export interface IO {
  stat(path:string):Promise<Info|undefined>;
  list(path:string):Promise<string[]>;
  mkdir(path:string,exclusive?:boolean):Promise<void>;
  rmdir(path:string):Promise<void>;
  read(path:string):Promise<string>;
  header?(path:string):Promise<string>;
  write(path:string,text:string):Promise<void>;
  hash(path:string):Promise<string>;
  copy(from:string,to:string):Promise<void>;
  link(from:string,to:string):Promise<void>;
  rename(from:string,to:string):Promise<void>;
  remove(path:string):Promise<void>;
  time(path:string,ms:number):Promise<void>;
}

export const code = (error:unknown) => (error as NodeJS.ErrnoException)?.code ?? '';
export const busy = (error:unknown) => ['EACCES','EBUSY','EPERM'].includes(code(error));
export const pause = (ms:number) => new Promise<void>(done=>setTimeout(done,ms));
export async function retry<T>(work:()=>Promise<T>):Promise<T> {
  for(let i=0;;i++) {
    try { return await work(); }
    catch(error) {
      if (!busy(error) || i>=2) throw error;
      await pause(40*(i+1));
    }
  }
}

const native = (p:string) => toNamespacedPath(resolve(p));
export const disk:IO = {
  async stat(p) {
    try {
      const s=await fs.lstat(native(p));
      return {kind:s.isFile()?'file':s.isDirectory()?'dir':'link',size:s.size,time:s.mtimeMs,change:s.ctimeMs};
    } catch(error) {
      if(code(error)!=='ENOENT') throw error;
    }
  },
  list:p=>fs.readdir(native(p)),
  async mkdir(p,exclusive=false) {
    try { await fs.mkdir(native(p)); }
    catch(error) {
      if(exclusive || code(error)!=='EEXIST' || (await disk.stat(p))?.kind!=='dir') throw error;
    }
  },
  rmdir:p=>fs.rmdir(native(p)),
  read:p=>fs.readFile(native(p),'utf8'),
  async header(p) {
    let text='';
    for await(const chunk of createReadStream(native(p),{encoding:'utf8',highWaterMark:16384})) {
      const end=chunk.indexOf('\n');
      if(end>=0) return text+chunk.slice(0,end);
      text+=chunk;
    }
    throw Error('백업 목록을 읽지 못했어요. 폴더를 확인하세요.');
  },
  async write(p,text) {
    const file=await fs.open(native(p),'wx');
    try { await file.writeFile(text); await file.sync(); }
    finally { await file.close(); }
  },
  async hash(p) {
    const hash=createHash('sha256');
    for await (const bytes of createReadStream(native(p))) hash.update(bytes);
    return hash.digest('hex');
  },
  async copy(a,b) {
    await fs.copyFile(native(a),native(b),constants.COPYFILE_EXCL);
    // FlushFileBuffers on Windows requires a writable handle, even for a read-only source.
    if(process.platform==='win32' || !((await fs.stat(native(b))).mode & 0o200)) await fs.chmod(native(b),0o600);
    const file=await fs.open(native(b),'r+');
    try { await file.sync(); } finally { await file.close(); }
  },
  link:(a,b)=>fs.link(native(a),native(b)),
  rename:(a,b)=>fs.rename(native(a),native(b)),
  remove:p=>fs.unlink(native(p)),
  time:(p,t)=>fs.utimes(native(p),t/1000,t/1000),
};

export async function parents(io:IO,base:string,path:string,create=false) {
  let dir=base;
  for(const part of path.split('/').slice(0,-1)) {
    dir+='/'+part;
    const s=await io.stat(dir);
    if(!s && create) await io.mkdir(dir);
    else if(s?.kind!=='dir') throw Error('폴더를 확인하세요. '+path);
  }
}

export async function directory(io:IO,p:string) {
  if((await io.stat(p))?.kind!=='dir') throw Error('폴더가 연결되지 않았어요. 위치를 확인하세요.');
}

export async function removeFile(io:IO,p:string) {
  const s=await io.stat(p);
  if(!s) return;
  if(s.kind!=='file') throw Error('파일 위치를 확인하세요. '+p);
  await io.remove(p);
}
