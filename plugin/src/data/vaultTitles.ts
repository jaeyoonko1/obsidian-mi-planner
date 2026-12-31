import type { Data } from '../contract';
import { inNoteTree } from '../core/noteTree';

// Keep title-only results separate from editable MI documents and body search.
interface VaultTitle { path:string; title:string; folder:string; search:string }
const vaultTitles = new WeakMap<Data['notes'],{
  rows:Map<string,VaultTitle>; ignored:(path:string)=>boolean;
}>();

export function otherTitles(data:Data, query:string, limit:number, wiki=false):VaultTitle[] {
  const index = vaultTitles.get(data.notes);
  if (!index || limit<=0) return [];
  const words=query.trim().normalize('NFC').toLowerCase().split(/\s+/).filter(Boolean);
  const hits:VaultTitle[]=[];
  for (const row of index.rows.values()) {
    if (!words.every(word=>row.search.includes(word)) || (wiki && /[#\[\]\\|\r\n]/.test(row.path)) ||
        index.ignored(row.path)) continue;
    hits.push(row);
    if (hits.length===limit) break;
  }
  return hits;
}

export function otherTitle(data:Data,path:string) {
  const index=vaultTitles.get(data.notes);
  if (!index?.rows.has(path) || index.ignored(path)) return undefined;
  return index.rows.get(path);
}

export function trackTitles(notes:Data['notes'],ignored:(path:string)=>boolean) {
  const other = new Map<string,VaultTitle>();
  vaultTitles.set(notes,{rows:other,ignored});
  function indexTitle(path:string) {
    if (!/\.md$/i.test(path) || inNoteTree(path) || path.startsWith('MI/보관/') ||
        /(^|\/)(?:\.|(?:휴지통|trash)\/)/i.test(path)) return;
    const title=path.slice(path.lastIndexOf('/')+1).replace(/\.md$/i,'');
    other.set(path,{path,title,folder:path.includes('/') ? path.slice(0,path.lastIndexOf('/')) : '볼트 최상위',
      search:title.normalize('NFC').toLowerCase()});
  }
  function forgetTitle(path:string,folder:boolean) {
    if (!folder) other.delete(path);
    else for (const name of other.keys()) if (name.startsWith(path+'/')) other.delete(name);
  }
  return {indexTitle,forgetTitle};
}
