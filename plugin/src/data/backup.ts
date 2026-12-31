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
export function migrateBackups(vault:Vault, stopped:()=>boolean) {
  const files = vault.getFiles();
  let index = 0;
  async function batch(deadline:IdleDeadline) {
    if (stopped()) return;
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

export function backupPath(path: string, exists: (folder: string) => boolean, at = Date.now()): string {
  const time = new Date(at + 9 * 3600000).toISOString().slice(11,19).replace(/:/g,'');
  const base = 'MI/보관/' + todayInSeoul(at) + '/' + time + ' ' + path.split('/').pop();
  let folder = base;
  for (let n = 2; exists(folder); n++) folder = base + ' (' + n + ')';
  return folder + '/' + path + '.bak';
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
  return /^MI\/보관\/[^/]+\/[^/]+\/(.+)$/.exec(file.replace(/\.bak$/,''))?.[1];
}

export function archiveVersions(path:string, files:ArchiveFile[]) {
  const result = [];
  for (const file of files) {
    if (!file.path.startsWith('MI/보관/')) continue;
    const original = file.path.replace(/\.bak$/,'');
    const source = archivedPath(file.path);
    if (!source || (path && source !== path)) continue;
    const folder = original.slice(0,-source.length-1).split('/');
    const time = /^(\d\d)(\d\d)(\d\d) /.exec(folder[3]);
    const stamp = time ? time.slice(1).join(':') : new Date(file.stat.mtime + 9*3600000).toISOString().slice(11,19);
    result.push({path:file.path, date:folder[2] + ' ' + stamp, size:file.stat.size, mtime:file.stat.mtime});
  }
  return result.sort((a,b)=>b.date.localeCompare(a.date) || b.mtime-a.mtime || b.path.localeCompare(a.path,'ko',{numeric:true}));
}

// Bind individual snapshots, not aliases of a name that another note can reuse.
// Old backups can acquire their .bak suffix while history is open.
export class ArchiveIndex {
  private ids = new WeakMap<ArchiveFile,{mtime:number;size:number;id:string}>();
  constructor(readonly paths:Record<string,string>) {}

  move(files:ArchiveFile[],from:string,to:string) {
    let changed = false;
    for (const file of files) {
      const original = archivedPath(file.path);
      if (!original?.endsWith('.md')) continue;
      const key = file.path.replace(/\.bak$/,'');
      const owner = this.paths[key] ?? original;
      if (owner !== from && !owner.startsWith(from+'/')) continue;
      this.paths[key] = to ? to+owner.slice(from.length) : '';
      changed = true;
    }
    return changed;
  }

  async versions(files:ArchiveFile[],path:string,id:string,identify:(path:string)=>Promise<string>) {
    const candidates = new Map<string,ArchiveFile>();
    for (const file of files) {
      const original = archivedPath(file.path);
      if (!original?.endsWith('.md')) continue;
      if (!id && (this.paths[file.path.replace(/\.bak$/,'')] ?? original) !== path) continue;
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
