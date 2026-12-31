import type { Data } from '../contract';
import { sha256 } from '../core/hash';
import { findBody, type BodyHit } from '../core/markdown/bodyFind';

export interface Replacement {
  id: string; path: string; before: string; after: string;
}

export async function undoReplacements(changes:readonly Replacement[],save:(change:Replacement)=>Promise<void>) {
  const skipped:string[] = [];
  for (const change of changes) {
    try { await save({...change,before:change.after,after:change.before}); }
    catch (error) {
      if (!(error instanceof Error && error.message===stale))
        console.warn('MI Planner could not restore a replacement.',change.id,error);
      skipped.push(change.path);
    }
  }
  return {restored:changes.length-skipped.length,skipped};
}
export interface FindEditor {
  root: HTMLElement;
  path: string;
  text(): string;
  flush(): Promise<boolean>;
  replace(before: string, after: string): Promise<void>;
  reveal(hit: BodyHit): void;
  range(hit: BodyHit, active?: boolean): Range | null;
  bookmark(): (changes?: BodyHit[], replacement?: string) => void;
}

const mounted = new WeakMap<Data,Set<FindEditor>>();
export function registerFindEditor(data: Data, editor: FindEditor, signal: AbortSignal) {
  let editors = mounted.get(data);
  if (!editors) mounted.set(data,editors = new Set());
  editors.add(editor);
  signal.addEventListener('abort',()=>editors.delete(editor),{once:true});
}
export function editorsFor(data: Data,path?: string) {
  return [...(mounted.get(data) ?? [])].filter(e=>e.root.isConnected && (!path || e.path===path));
}
export const stale = '본문이 바뀌었어요. 다시 찾아 확인하세요.';

export async function saveReplacement(data: Data, change: Replacement, owner?: FindEditor) {
  const {id,path,before,after} = change;
  if (before===after) return;
  const valid = () => id ? data.notes.get(id)?.path===path && data.notes.get(id)?.page!=='html'
    : owner?.path===path && path.startsWith('MI/일지/');
  const editors = editorsFor(data,path);
  const target = owner ?? editors[0];
  const check = () => {
    const current = editorsFor(data,path);
    if (!valid() || current.length!==editors.length || (target && !current.includes(target)) ||
        current.some(e=>!editors.includes(e) || e.text()!==before)) throw Error(stale);
  };
  check();
  for (const editor of editors) if (!await editor.flush()) throw Error('편집 중인 내용을 먼저 저장하세요.');
  if (await data.read(path)!==before) throw Error(stale);
  check();
  if (target) await target.replace(before,after);
  else await data.commit('노트 바꾸기',[{path,expected:before,text:after}]);
}

export const lineEditors = new WeakMap<HTMLElement,FindEditor>();
export const openingSource = new Set<string>();

export interface HitGroup {
  date?: string; id: string; path: string; title: string; before: string; hash: string; hits: BodyHit[];
}

export class BodySearch {
  private generation = 0;
  private cache = new Map<string,string>();
  constructor(private data: Data) {}
  cancel() { this.generation++; }
  forget(path: string) {
    if (path) this.cache.delete(path);
    else this.cache.clear();
  }
  invalidate(path: string) {
    this.cancel();
    this.forget(path);
  }
  async run(query: string, sensitive: boolean, current?: FindEditor) {
    const generation = ++this.generation;
    const groups: HitGroup[] = [];
    let failed = 0;
    if (!query) return {groups,failed};
    const notes = [...this.data.notes.values()];
    // A metadata refresh can reinsert the edited note at the end of Data.notes.
    if (!current) notes.sort((a,b)=>a.path < b.path ? -1 : a.path > b.path ? 1 : a.id.localeCompare(b.id));
    const journals = new Map<string,string>();
    if (!current) for (const [date,path] of this.data.journals ?? []) journals.set(path,date);
    const candidates = current ? [notes.find(n=>n.path===current.path) ??
      {id:'',title:'일지',path:current.path,page:undefined}] : [...notes,...[...journals].map(([path,date])=>
        ({id:'jr/'+date,title:'일지 '+date,path,page:undefined}))];
    const open = new Map(editorsFor(this.data).map(editor=>[editor.path,editor]));
    for (let i=0;i<candidates.length;i+=8) {
      const batch = await Promise.all(candidates.slice(i,i+8).map(async note=>{
        const {path,id,title} = note;
        const editor = current ?? open.get(path);
        let before = editor?.text() ?? this.cache.get(path);
        if (before === undefined) {
          try {
            const raw = await this.data.read(path);
            if (raw===null) throw Error('Missing note');
            if (generation!==this.generation) return;
            this.cache.set(path,raw);
            before = raw;
          } catch (error) {
            console.warn('MI body search could not read a note.',{id,error});
            failed++;
            return;
          }
        }
        const hits = findBody(before,query,sensitive,note.page==='html');
        const date = journals.get(path);
        // Global replacement remains note-only. Local journal edits keep their day-scoped undo.
        if (date) for (const hit of hits) hit.reason = '일지';
        if (hits.length) return {id,path,title,before,hash:sha256(before),hits,date};
      }));
      if (generation!==this.generation) return;
      for (const group of batch) if (group) groups.push(group);
      if (i%128===120) await new Promise(resolve=>setTimeout(resolve,0));
      if (generation!==this.generation) return;
    }
    return {groups,failed};
  }
}
