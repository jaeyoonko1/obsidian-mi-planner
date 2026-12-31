import * as fs from 'node:fs';
import { sha256 } from '../core/hash';
import type { Vault } from 'obsidian';
import { isDateKey, todayInSeoul } from '../core/dates';

export function legacyBackup(path:string):boolean {
  const match = /^MI\/보관\/(\d{4}-\d\d-\d\d)\/([^/]+)\/(.+)$/.exec(path);
  if (!match || !isDateKey(match[1]) || !/\.(?:md|html?|pptx?|xlsx?|tsv|json)$/i.test(match[3])) return false;
  const folder = match[2], name = match[3].split('/').pop()!;
  if (/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(folder)) return true;
  if (!/^(?:[01]\d|2[0-3])[0-5]\d[0-5]\d /.test(folder)) return false;
  const label = folder.slice(7);
  return label === name || label.replace(/ \(\d+\)$/,'') === name;
}

// The suffix is the checkpoint. A restart can safely rescan a partially migrated folder.
function suffixOnly(vault:Vault, stopped:()=>boolean) {
  let files:ReturnType<Vault['getFiles']> | undefined;
  let index = 0;
  async function batch(deadline:IdleDeadline) {
    if (stopped()) return;
    files ??= vault.getFiles();
    for (let n=0; index<files.length && n<32 && (!n || deadline.timeRemaining()>1); n++) {
      const file = files[index++], path = file.path;
      if (!legacyBackup(path)) continue;
      const target = path+'.bak';
      try {
        if (vault.getAbstractFileByPath(target) || await vault.adapter.exists(target)) continue;
        if (stopped()) return;
        if (file.path === path && vault.getFileByPath(path) === file) await vault.rename(file,target);
      } catch (error) {
        console.warn('MI Planner left an archive in its previous location.',error);
      }
    }
    if (index<files.length && !stopped()) requestIdleCallback(batch,{timeout:500});
  }
  requestIdleCallback(batch,{timeout:500});
}

export const archiveRoot = 'MI/.mi/archive';
const previousRoot = 'MI/보관';

function shortSource(path:string) {
  const name = path.slice(path.lastIndexOf('/')+1);
  if (new TextEncoder().encode(name).length <= 128) return path;
  const ext = /\.[a-z0-9]{1,10}$/i.exec(name)?.[0] ?? '';
  return path.slice(0,-name.length) + '~' + sha256(name) + ext;
}

export function backupPath(path:string, exists:(folder:string)=>boolean, at=Date.now(), token=''):string {
  const time = new Date(at + 9 * 3600000).toISOString().slice(11,19).replace(/:/g,'');
  const source = shortSource(path);
  const base = archiveRoot + '/' + todayInSeoul(at) + '/' + time + ' ' + source.split('/').pop() + (token ? ' '+token : '');
  let folder = base;
  for (let n=2;exists(folder);n++) folder = base+' ('+n+')';
  return folder+'/'+source+'.bak';
}

function knownCopy(path:string) {
  const original = path.replace(/\.bak$/,'');
  const source = original.split('/').slice(4).join('/');
  const written = source.startsWith('MI/') || /^(?:AGENTS\.md|CLAUDE\.md|drafts\.json)$/.test(source) ||
    /\.(?:pptx?|xlsx?|html?)$/i.test(source);
  return (written && legacyBackup(original)) ||
    /^MI\/보관\/\d{4}-\d\d-\d\d\/theme-\d{13}\/MI (?:Aurora|Graphite)\/(?:manifest\.json|theme\.css)$/.test(path);
}

function childOf(folder:string,path:string) {
  return path.startsWith(folder+'/') && !/[\\/:]/.test(path.slice(folder.length+1)) &&
    !/\/\.{0,2}$/.test(path);
}

function diskPath(vault:Vault) {
  const adapter = vault.adapter as Vault['adapter'] & {getFullPath?(path:string):string};
  return adapter.getFullPath?.bind(adapter);
}

type DiskPath = ReturnType<typeof diskPath>;

async function diskStat(full:NonNullable<DiskPath>,path:string) {
  try { return await fs.promises.lstat(full(path)); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code!=='ENOENT') throw error;
  }
}

// Check each component before looking below it, including dangling links and junctions.
async function safeFolder(full:DiskPath,path:string) {
  if (!full) return true;
  let dir='';
  for (const part of path.split('/')) {
    dir=dir ? dir+'/'+part : part;
    const stat=await diskStat(full,dir);
    if (!stat) break;
    if (!stat.isDirectory()) return false;
  }
  return true;
}

// Adapter listings may omit dotfiles or resolve links. Neither is safe for a directory rename.
async function listing(vault:Vault,dir:string) {
  const full=diskPath(vault);
  if (!full) {
    const {files,folders}=await vault.adapter.list(dir);
    return {files:files.filter(p=>childOf(dir,p)),folders:folders.filter(p=>childOf(dir,p)),other:true};
  }
  const files:string[]=[], folders:string[]=[];
  let other=false;
  for (const entry of await fs.promises.readdir(full(dir),{withFileTypes:true})) {
    const path=dir+'/'+entry.name;
    if (!childOf(dir,path)) other=true;
    else if (entry.isFile()) files.push(path);
    else if (entry.isDirectory()) folders.push(path);
    else other=true;
  }
  return {files,folders,other};
}

async function* visit(vault:Vault,dir:string):AsyncGenerator<string> {
  const {files,folders}=await listing(vault,dir);
  yield* files;
  for (const folder of folders) yield* visit(vault,folder);
}

// Only migration can add copies to a previously read operation.
const known = new WeakMap<object,Map<string,Promise<ArchiveFile[]>>>();
export async function hiddenArchives(vault:Vault):Promise<ArchiveFile[]> {
  const {adapter} = vault;
  const read = known.get(adapter) ?? new Map<string,Promise<ArchiveFile[]>>();
  known.set(adapter,read);
  if (!await safeFolder(diskPath(vault),archiveRoot) || !await adapter.exists(archiveRoot)) return [];
  const folders:string[] = [];
  for (const day of (await listing(vault,archiveRoot)).folders)
    if (isDateKey(day.slice(archiveRoot.length+1)))
      folders.push(...(await listing(vault,day)).folders);
  async function readOperation(folder:string) {
    const files:ArchiveFile[] = [];
    for await (const path of visit(vault,folder)) {
      if (!path.endsWith('.bak')) continue;
      const stat = await adapter.stat(path);
      if (stat?.type==='file') files.push({path,stat});
    }
    return files;
  }
  const open = folders.entries();
  const result:ArchiveFile[][]=[];
  await Promise.all(Array.from({length:8},async()=>{
    for (const [i,folder] of open) {
      // Invalidate in-flight reads too, so a partial listing cannot repopulate the cache.
      const pending=read.get(folder) ?? readOperation(folder);
      read.set(folder,pending);
      try { result[i]=await pending; }
      finally {
        if (!result[i]?.length && read.get(folder)===pending) read.delete(folder);
      }
    }
  }));
  return result.flat();
}

function destination(path:string,n=1) {
  const [,,day,operation,...parts] = path.split('/');
  const source = shortSource(parts.join('/').replace(/\.bak$/,''));
  const label = Buffer.byteLength(operation)>200 ? operation.slice(0,7)+sha256(operation) : operation;
  return archiveRoot+'/'+day+'/'+label+(n===1?'':' ~'+n)+'/'+source+'.bak';
}

/** Rename, so there is one whole copy at every moment, also when the power goes out. */
async function moveArchive(vault:Vault,path:string,stopped:()=>boolean):Promise<string|undefined> {
  const {adapter} = vault;
  const full=diskPath(vault);
  if (full && (!await safeFolder(full,path.slice(0,path.lastIndexOf('/'))) || !(await diskStat(full,path))?.isFile())) return;
  for (let n=1;!stopped();n++) {
    const target=destination(path,n);
    const folder=target.slice(0,target.lastIndexOf('/'));
    if (!await safeFolder(full,folder)) throw Error('보관 경로에 링크나 파일이 있어요.');
    if (!await adapter.exists(folder)) {
      if (stopped()) return;
      await adapter.mkdir(folder);
    }
    if (stopped()) return;
    // A sync client may have supplied the file while we were creating the directory.
    const stat=full && await diskStat(full,target);
    if (stat && !stat.isFile()) throw Error('보관 대상이 일반 파일이 아니에요.');
    if (full ? stat : await adapter.exists(target)) {
      // The same copy may have arrived from another PC through a sync tool.
      const [here,there] = await Promise.all([path,target].map(async name=>Buffer.from(await adapter.readBinary(name))));
      if (!here.equals(there)) continue;
      if (stopped()) return;
      await adapter.trashLocal(path);
    } else {
      if (stopped()) return;
      await adapter.rename(path,target);
    }
    if (!await adapter.exists(target)) throw Error('옮긴 보관본을 찾지 못했어요.');
    return target;
  }
}

async function removeEmpty(full:NonNullable<DiskPath>,dir:string) {
  try { await fs.promises.rmdir(full(dir)); }
  catch (error) {
    if (!['ENOTEMPTY','ENOENT','EEXIST'].includes((error as NodeJS.ErrnoException).code ?? ''))
      console.warn('MI Planner left an empty archive folder.',error);
  }
}

export function migrateBackups(vault:Vault, stopped:()=>boolean, notice?:(message:string)=>void,
                               moved?:(from:string,to:string)=>void) {
  const {adapter}=vault;
  if (!adapter.list) return suffixOnly(vault,stopped);
  const full=diskPath(vault);
  let count=0, failed=0, lastInput=-Infinity, slice=0;
  const inputs=['input','keydown','pointerdown','wheel'];
  function typing() { lastInput=performance.now(); }
  async function pace() {
    const now=performance.now(), busy=now-lastInput<1000;
    if (now-slice<(busy ? 3 : 12)) return;
    await new Promise(resolve=>setTimeout(resolve,busy ? 24 : 0));
    slice=performance.now();
  }
  /** Obsidian holds the window for up to a second per day folder in a very large archive. Never while someone works. */
  async function quiet() {
    while (!stopped() && performance.now()-lastInput<3000) await new Promise(resolve=>setTimeout(resolve,500));
  }
  function failure(error:unknown) {
    if (!failed++) console.warn('MI Planner could not move a previous archive.',error);
  }
  function record(from:string,to:string) {
    known.get(adapter)?.delete(to.split('/').slice(0,5).join('/'));
    count++;
    moved?.(from,to);
  }
  /** One rename for the folder when all of it is known copies. Otherwise, unless wholeOnly, file by file. */
  async function migrateFolder(dir:string,target:string,wholeOnly=false) {
    const copies:string[]=[];
    const parents:string[]=[];
    let whole=!!full;
    async function inspect(folder:string) {
      await pace();
      if (stopped()) return;
      const {files,folders,other}=await listing(vault,folder);
      const before=copies.length;
      if (other || (!files.length && !folders.length)) whole=false;
      for (const path of files) {
        await pace();
        if (stopped()) return;
        if (!knownCopy(path)) { whole=false; continue; }
        copies.push(path);
        if (whole && destination(path)!==target+path.slice(dir.length)) whole=false;
      }
      for (const sub of folders) {
        if (stopped()) return;
        await inspect(sub);
      }
      // A stop after the last file rename may have left just the empty source tree.
      if (copies.length>before) parents.push(folder);
      else if (full && !other && !files.length) {
        const mirror=target+folder.slice(dir.length);
        if (await safeFolder(full,mirror) && await adapter.exists(mirror)) parents.push(folder);
      }
    }
    await inspect(dir);
    if (stopped()) return;
    if (copies.length && whole && full && !await diskStat(full,target)) {
      if (stopped()) return;
      await adapter.rename(dir,target);
      for (const path of copies) {
        record(path,target+path.slice(dir.length));
        if (copies.length>1) await pace();
      }
      return true;
    }
    if (wholeOnly) return false;
    for (const path of copies) {
      await pace();
      if (stopped()) return;
      try {
        const to=await moveArchive(vault,path,stopped);
        if (!to) continue;
        record(path,to);
      } catch (error) { failure(error); }
    }
    if (full) for (const parent of parents) {
      if (stopped()) return;
      await removeEmpty(full,parent);
    }
  }
  async function run() {
    if (stopped() || !await safeFolder(full,previousRoot) || !await adapter.exists(previousRoot)) return;
    for (const day of (await listing(vault,previousRoot)).folders) {
      if (stopped()) return;
      const date=day.slice(previousRoot.length+1);
      if (!isDateKey(date)) continue;
      try { await migrateDay(day,archiveRoot+'/'+date); }
      catch (error) { failure(error); }
    }
  }
  async function migrateDay(day:string,target:string) {
    const {folders}=await listing(vault,day);
    if (folders.length && full) {
      if (!await safeFolder(full,target)) throw Error('보관 경로에 링크나 파일이 있어요.');
      if (stopped()) return;
      if (!await adapter.exists(target)) {
        // Obsidian compares every file it knows with each folder that leaves, so one day costs one pass.
        if (!await adapter.exists(archiveRoot)) await adapter.mkdir(archiveRoot);
        await quiet();
        if (await migrateFolder(day,target,true)) return;
        if (stopped()) return;
        await adapter.mkdir(target);
      }
    }
    // Overlap independent filesystem waits, without queuing a whole day of watcher events.
    const operations=folders.values();
    await Promise.all(Array.from({length:full ? 4 : 1},async()=>{
      for (const dir of operations) {
        if (stopped()) return;
        try { await migrateFolder(dir,target+dir.slice(day.length)); }
        catch (error) { failure(error); }
      }
    }));
    if (full && !stopped()) await removeEmpty(full,day);
  }
  // Defer startup once. A loaded renderer may never grant another idle slice.
  requestIdleCallback(async()=>{
    slice=performance.now();
    for (const type of inputs) globalThis.document?.addEventListener(type,typing,{capture:true,passive:true});
    try { await run(); }
    catch (error) { failure(error); }
    finally {
      for (const type of inputs) globalThis.document?.removeEventListener(type,typing,true);
    }
    if (!stopped() && (count || failed)) notice?.('보관본 '+count+'개를 '+archiveRoot+'로 옮겼어요.'+
      (failed?' 옮기지 못한 파일은 MI/보관에서 확인하세요. 다음에 다시 시도해요.':''));
  },{timeout:500});
}

// Only consecutive successful saves of our own text share a window.
export class BackupWindow {
  private readonly entries = new Map<string,{ at:number; hash:string }>();
  constructor(private readonly clock = Date.now) {}

  shouldSave(path:string, before:string):boolean {
    const last = this.entries.get(path);
    if (!last) return true;
    const elapsed = this.clock() - last.at;
    return elapsed < 0 || elapsed >= 300000 || last.hash !== sha256(before);
  }

  saved(path:string, after:string, archived:boolean) {
    const at = archived ? this.clock() : this.entries.get(path)?.at;
    if (at !== undefined) this.entries.set(path,{at,hash:sha256(after)});
  }

  clear(path:string) { this.entries.delete(path); }
}

export interface ArchiveFile { path:string; stat:{mtime:number;size:number} }
function archivedPath(file:string) {
  return /^MI\/(?:보관|\.mi\/archive)\/[^/]+\/[^/]+\/(.+)$/.exec(file.replace(/\.bak$/,''))?.[1];
}

export function archiveVersions(path:string, files:ArchiveFile[]) {
  const result = [];
  for (const file of files) {
    const hidden=file.path.startsWith(archiveRoot+'/');
    const original = file.path.replace(/\.bak$/,'');
    const source = archivedPath(file.path);
    if (!source || (path && source !== path && (!hidden || source !== shortSource(path)))) continue;
    const folder = original.replace(archiveRoot,previousRoot).slice(0,-source.length-1).split('/');
    const time = /^(\d\d)(\d\d)(\d\d) /.exec(folder[3]);
    const stamp = time ? time.slice(1).join(':') : new Date(file.stat.mtime + 9*3600000).toISOString().slice(11,19);
    result.push({path:file.path, date:folder[2] + ' ' + stamp, size:file.stat.size, mtime:file.stat.mtime});
  }
  return result.sort((a,b)=>b.date.localeCompare(a.date) || b.mtime-a.mtime || b.path.localeCompare(a.path,'ko',{numeric:true}));
}

// Bind individual snapshots, not aliases of a name that another note can reuse.
// Old backups can acquire their .bak suffix while history is open.
function archiveKey(path:string) {
  return path.replace(/\.bak$/,'').replace(archiveRoot+'/',previousRoot+'/').replace(/^(MI\/보관\/[^/]+\/[^/]+) ~\d+\//,'$1/');
}

export class ArchiveIndex {
  private ids = new WeakMap<ArchiveFile,{mtime:number;size:number;id:string}>();
  constructor(readonly paths:Record<string,string>) {}

  move(files:ArchiveFile[],from:string,to:string) {
    let changed = false;
    const shortened = shortSource(from);
    for (const file of files) {
      const original = archivedPath(file.path);
      if (!original?.endsWith('.md')) continue;
      const key = archiveKey(file.path);
      const owner = this.paths[key] ?? original;
      if (owner !== from && owner !== shortened && !owner.startsWith(from+'/')) continue;
      this.paths[key] = to ? to+(owner===shortened?'':owner.slice(from.length)) : '';
      changed = true;
    }
    return changed;
  }

  async versions(files:ArchiveFile[],path:string,id:string,identify:(path:string)=>Promise<string>) {
    const candidates = new Map<string,ArchiveFile>();
    const shortened = shortSource(path);
    for (const file of files) {
      const original = archivedPath(file.path);
      if (!original?.endsWith('.md')) continue;
      const owner = this.paths[archiveKey(file.path)] ?? original;
      if (!id && owner !== path && owner !== shortened) continue;
      candidates.set(file.path,file);
    }
    const matched:ArchiveFile[] = [];
    const identifyFile = async (name:string) => {
      const file = candidates.get(name)!;
      const {mtime,size} = file.stat;
      let entry = this.ids.get(file);
      if (!entry || entry.mtime !== mtime || entry.size !== size) {
        entry = {mtime,size,id:await identify(name)};
        this.ids.set(file,entry);
      }
      if (entry.id === id) matched.push(file);
    };
    const names = [...candidates.keys()];
    for (let i=0;i<names.length;i+=8) await Promise.all(names.slice(i,i+8).map(identifyFile));
    return archiveVersions('',matched);
  }
}

type Pair = [string|null,string|null];
export function compareLines(before:string, after:string):Pair[] {
  const a = before.split(/\r\n?|\n/), b = after.split(/\r\n?|\n/);
  const rows:Pair[] = [];
  let i = 0, j = 0;
  // Trim common ends and bound the alignment matrix for unusually large documents.
  while (i < a.length && a[i] === b[j]) rows.push([a[i++],b[j++]]);
  let m = a.length, n = b.length;
  while (m > i && n > j && a[m-1] === b[n-1]) { m--; n--; }
  const width = n-j+1, start = i;
  const size = (m-i+1)*width;
  const score = new Uint32Array(size <= 2000000 ? size : 0);
  const at = (x:number,y:number) => (x-start)*width+y-start;
  if (score.length) for (let x=m-1;x>=i;x--) for (let y=n-1;y>=j;y--) {
    score[at(x,y)] = a[x] === b[y] ? 1+score[at(x+1,y+1)] : Math.max(score[at(x+1,y)],score[at(x,y+1)]);
  }
  while (i<m || j<n) {
    if (i<m && j<n && a[i]===b[j]) { rows.push([a[i++],b[j++]]); continue; }
    const left=i, right=j;
    while ((i<m || j<n) && !(i<m && j<n && a[i]===b[j])) {
      if (j===n || i<m && (!score.length || score[at(i+1,j)]>=score[at(i,j+1)])) i++;
      else j++;
    }
    for (let k=0;k<Math.max(i-left,j-right);k++)
      rows.push([left+k<i ? a[left+k] : null, right+k<j ? b[right+k] : null]);
  }
  while (i<a.length) rows.push([a[i++],b[j++]]);
  return rows;
}
