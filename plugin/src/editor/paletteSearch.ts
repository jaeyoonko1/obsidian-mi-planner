import { matchesKeys, searchKeys } from '../core/searchText';
import { addDays, isDateKey, nearestMonthDay, nextWeekday } from '../core/dates';
import { matchQuality } from '../core/tocSlash';
import type { Data } from '../contract';
import { findBody, type BodyHit } from '../core/markdown/bodyFind';
import { escapeHtml } from '../core/markdown/sanitize';

export const norm = (text:string) => text.normalize('NFC').toLowerCase();
export function journalQuery(query:string, today:string):string | undefined {
  if (isDateKey(query)) return query;
  if (!isDateKey(today)) return;
  const relative = ['그제','어제','오늘','내일'].indexOf(query);
  if (relative !== -1) return addDays(today,relative-2);
  if (/^[일월화수목금토]요일$/.test(query)) return nextWeekday(today,query[0]);
  const pair = /^(\d{1,2})월\s*(\d{1,2})일$/.exec(query) ?? /^(\d{1,2})[/.](\d{1,2})$/.exec(query);
  if (pair) return nearestMonthDay(today,pair[1],pair[2]);
}
const fold = (text:string) => norm(text.replace(/\\|\*\*|~~|==/g,''));
interface Body { raw?:string; folded?:string; html:boolean }
type Bodies = Map<string,Body>;
interface Index {
  bodies: Bodies;
  queue: {path:string; id:string; body:Body}[];
  loading?: Promise<Bodies>;
  listeners: Set<(bodies:Bodies)=>void>;
}
const indexes = new WeakMap<Data,Index>();

export function invalidateBodies(data:Data, path:string) {
  const index = indexes.get(data);
  if (!index) return;
  if (!path) { index.bodies.clear(); index.queue.length = 0; return; }
  index.bodies.delete(path);
  if (!/\.md$/i.test(path)) {
    for (const key of index.bodies.keys()) if (key.startsWith(path+'/')) index.bodies.delete(key);
  }
}

export function watchBodies(data:Data, listener:(bodies:Bodies)=>void) {
  const index = bodyIndex(data);
  index.listeners.add(listener);
  if (index.bodies.size) listener(index.bodies);
  return () => index.listeners.delete(listener);
}

function bodyIndex(data:Data) {
  let index = indexes.get(data);
  if (!index) indexes.set(data,index = {bodies:new Map(),queue:[],listeners:new Set()});
  return index;
}

export function loadPaletteBodies(data:Data): Promise<Bodies> {
  const index = bodyIndex(data);
  const {bodies,queue} = index;
  function enqueue(path:string, id:string, html:boolean) {
    if (bodies.has(path)) return;
    const body = {html};
    bodies.set(path,body);
    queue.push({path,id,body});
  }
  for (const {path,id,page} of data.notes.values()) enqueue(path,id,page==='html');
  for (const [date,path] of data.journals) enqueue(path,date,false);
  for (const {path,id} of data.issues?.values() ?? []) enqueue(path,id,false);
  for (const path of data.tree?.files ?? []) if (/\.md$/i.test(path)) enqueue(path,path,false);
  for (const path of data.tree?.duplicates?.keys() ?? []) enqueue(path,path,false);
  if (index.loading) return index.loading;
  if (!queue.length) return Promise.resolve(bodies);
  async function fill(state:Index) {
    // A slow vault file must not hold up the next batch of unrelated hits.
    async function reader() {
      let count = 0;
      while (queue.length) {
        const {path,id,body} = queue.shift()!;
        if (bodies.get(path)!==body) continue;
        try {
          const raw = await data.read(path);
          if (bodies.get(path)!==body) continue;
          if (raw===null) throw Error('Missing document');
          body.raw = raw;
          body.folded = fold(raw);
        } catch (error) {
          if (bodies.get(path)===body) bodies.delete(path);
          console.warn('MI Planner could not read a document for palette search.',{id,error});
          continue;
        }
        for (const notify of state.listeners) notify(bodies);
        if (++count%4===0 && queue.length) await new Promise(resolve=>setTimeout(resolve,0));
      }
    }
    do {
      await Promise.all(Array.from({length:Math.min(32,queue.length)},reader));
    } while (queue.length);
    state.loading = undefined;
    return bodies;
  }
  return index.loading = fill(index);
}

const order = ['노트','기록','이슈','Step','명령'] as const;
interface Candidate { group:typeof order[number]; key:string; title?:string; haystack:string; path?:string }

const titleKeys = new WeakMap<Candidate,ReturnType<typeof searchKeys>>();
function titleMatches(item:Candidate, query:string) {
  if (!item.title || !query) return false;
  let keys = titleKeys.get(item);
  if (!keys) titleKeys.set(item,keys=searchKeys(item.title));
  return matchesKeys(keys,query);
}

export function orderedGroups<T extends Candidate>(pages:PalettePage<T>[]) {
  return pages.sort((a,b)=>Number(b.group==='명령' && b.first)-Number(a.group==='명령' && a.first) ||
    Number(b.numberQuery)-Number(a.numberQuery) || Number(b.first)-Number(a.first) ||
    Number(b.lineFirst)-Number(a.lineFirst) ||
    (a.lineFirst && b.lineFirst ? Number(b.group==='기록')-Number(a.group==='기록') : 0) ||
    Number(b.phraseFirst)-Number(a.phraseFirst) || order.indexOf(a.group)-order.indexOf(b.group));
}

export class PalettePage<T extends Candidate> {
  readonly rows: (T & {hit?:BodyHit})[] = [];
  readonly exact?: T;
  readonly group: Candidate['group'];
  readonly first: boolean;
  readonly numberQuery:boolean;
  private phrase: string;
  lineFirst = false;
  phraseFirst = false;
  private terms: {text:string; folded:string}[];
  private compact: string;
  private cursor = 0;
  private verification?: Generator<(T & {hit:BodyHit}) | undefined>;

  visible: number;
  constructor(private entries:T[], query:string, readonly limit:number, order:readonly string[] = []) {
    this.visible = limit;
    this.group = entries[0].group;
    const text = norm(query.trim());
    this.phrase = text;
    this.compact = text.replace(/\s/g,'');
    this.terms = text.split(/\s+/).filter(Boolean).map(text=>({text,folded:fold(text)}));
    const commands = this.group==='명령' && text ? entries.filter(e =>
      e.haystack.startsWith('mi: '+text)) : [];
    const screen = commands.find(e => e.haystack === 'mi: '+text+' 열기');
    const numberKey = /^\d+$/.test(text) && (this.group==='이슈' || this.group==='노트')
      ? (this.group==='이슈' ? 'T-' : 'N-')+text : undefined;
    const numbered = numberKey ? entries.find(e=>e.key===numberKey) : undefined;
    if (text) this.exact = numbered ?? entries.find(e=>{
      const key = norm(e.key);
      if (key===text) return true;
      if (e.group==='명령' && (e.haystack==='mi: '+text || e.haystack===text)) return true;
      if (!e.title) return false;
      const title = norm(e.title);
      return title===text || (e.group==='이슈' && title===key+' '+text);
    }) ?? screen ?? (commands.length===1 ? commands[0] : undefined);
    // A typed ID prefix asks for that kind before notes that mention it.
    this.numberQuery = this.group==='이슈' && (!!this.exact || /^t-\d/.test(text));
    this.first = !!this.exact || this.numberQuery || (this.group==='Step' && /^s-[a-z0-9]/.test(text));
    if (this.group==='명령') {
      const quality = (item:T) => matchQuality(item.haystack.replace(/^mi: /,''),text);
      const rank = (item:T) => {
        const index = order.indexOf(item.key);
        return index<0 ? Infinity : index;
      };
      this.entries = [...entries].sort((a,b)=>quality(b)-quality(a) || rank(a)-rank(b));
    }
    if (this.exact) this.rows.push(this.exact);
  }

  // A partial scan may have passed an unread slot. Keep metadata matches and pagination.
  restartBodies() {
    this.verification = undefined;
    this.lineFirst = this.phraseFirst = false;
    const first = this.rows.findIndex(row=>row.hit);
    if (first >= 0) this.rows.length = first;
  }

  // Return true only when the next frame must continue verifying body candidates.
  advance(bodies?:Bodies, deadline=Infinity): boolean {
    while (this.rows.length<=this.visible && this.cursor<this.entries.length) {
      const item = this.entries[this.cursor++];
      if (item!==this.exact && (this.terms.every(t=>item.haystack.includes(t.text)) || titleMatches(item,this.compact))) this.rows.push(item);
    }
    if (!bodies) return false;
    this.verification ??= this.verify(bodies);
    while (this.rows.length<=this.visible) {
      const next = this.verification.next();
      if (next.done) break;
      if (next.value) this.rows.push(next.value);
      if (performance.now()>=deadline && this.rows.length<=this.visible) return true;
    }
    return false;
  }

  private *verify(bodies:Bodies) {
    // Verify complete phrases before spending the page budget on scattered terms.
    const matched = new Set<T>();
    if (this.phrase) {
      const partial: (T & {hit:BodyHit})[] = [];
      const phrase = fold(this.phrase);
      if (!phrase) return;
      for (const item of this.entries) {
        const body = item.path && bodies.get(item.path);
        if (!body || !body.raw || !body.folded?.includes(phrase) || item===this.exact ||
            this.terms.every(t=>item.haystack.includes(t.text)) || titleMatches(item,this.compact)) continue;
        yield undefined;
        const hits = findBody(body.raw,this.phrase,false,body.html);
        if (!hits.length) continue;
        matched.add(item);
        this.phraseFirst = this.terms.length > 1;
        const hit = hits.find(h=>norm(h.text.trim())===this.phrase);
        if (hit) {
          this.lineFirst = true;
          yield {...item,hit};
        } else partial.push({...item,hit:hits[0]});
      }
      yield* partial;
      if (this.terms.length===1) return;
    }
    for (const item of this.entries) {
      if (matched.has(item)) continue;
      const body = item.path && bodies.get(item.path);
      if (!body || !body.folded || !body.raw || item===this.exact) continue;
      const {raw,folded,html} = body;
      const missing = this.terms.filter(t=>!item.haystack.includes(t.text));
      if (!missing.length || titleMatches(item,this.compact) || !missing.every(t=>t.folded && folded.includes(t.folded))) continue;
      let hit:BodyHit | undefined;
      for (const term of missing) {
        const first = findBody(raw,term.text,false,html)[0];
        hit ??= first;
        yield first && term===missing[missing.length-1] ? {...item,hit} : undefined;
        if (!first) break;
      }
    }
  }
}

export function snippet({text,start,end}:Pick<BodyHit,'text'|'start'|'end'>) {
  const left = Math.max(0,start-8), right = Math.min(text.length,end+16);
  return (left ? '…' : '') + escapeHtml(text.slice(left,start)) +
    '<mark>'+escapeHtml(text.slice(start,end))+'</mark>' +
    escapeHtml(text.slice(end,right)) + (right<text.length ? '…' : '');
}
