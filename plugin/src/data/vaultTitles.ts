import type { Data } from '../contract';
import { inNoteTree } from '../core/noteTree';

// Keep title-only results separate from editable MI documents and body search.
interface VaultTitle { path:string; title:string; folder:string; search:string }
// undefined: not read yet. null: a file that never belongs in these results.
type Rows = Map<string,VaultTitle|null|undefined>;
const vaultTitles = new WeakMap<Data['notes'],{ rows:Rows; ignored:(path:string)=>boolean }>();

// Startup passes every note here. Work its title out only when a search first asks.
function titleAt(rows:Rows,path:string):VaultTitle|null {
  const known=rows.get(path);
  if (known!==undefined) return known;
  let row:VaultTitle|null=null;
  if (!inNoteTree(path) && !path.startsWith('MI/보관/') && !/(^|\/)(?:\.|(?:휴지통|trash)\/)/i.test(path)) {
    const title=path.slice(path.lastIndexOf('/')+1).replace(/\.md$/i,'');
    row={path,title,folder:path.includes('/') ? path.slice(0,path.lastIndexOf('/')) : '볼트 최상위',
      search:title.normalize('NFC').toLowerCase()};
  }
  rows.set(path,row);
  return row;
}

export function otherTitles(data:Data, query:string, limit:number, wiki=false):VaultTitle[] {
  const index = vaultTitles.get(data.notes);
  if (!index || limit<=0) return [];
  const words=query.trim().normalize('NFC').toLowerCase().split(/\s+/).filter(Boolean);
  const hits:VaultTitle[]=[];
  for (const path of index.rows.keys()) {
    const row=titleAt(index.rows,path);
    if (!row || !words.every(word=>row.search.includes(word)) || (wiki && /[#\[\]\\|\r\n]/.test(row.path)) ||
        index.ignored(row.path)) continue;
    hits.push(row);
    if (hits.length===limit) break;
  }
  return hits;
}

export function otherTitle(data:Data,path:string) {
  const index=vaultTitles.get(data.notes);
  if (!index?.rows.has(path) || index.ignored(path)) return undefined;
  return titleAt(index.rows,path) ?? undefined;
}

export function trackTitles(notes:Data['notes'],ignored:(path:string)=>boolean) {
  const other:Rows = new Map();
  vaultTitles.set(notes,{rows:other,ignored});
  function indexTitle(path:string) {
    if (/\.md$/i.test(path)) other.set(path,undefined);
  }
  function forgetTitle(path:string,folder:boolean) {
    if (!folder) other.delete(path);
    else for (const name of other.keys()) if (name.startsWith(path+'/')) other.delete(name);
  }
  return {indexTitle,forgetTitle};
}
