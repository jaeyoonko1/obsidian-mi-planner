import { sha256 } from '../core/hash';
import type { Store } from './store';

export const htmlQuota = 5 * 1024 * 1024 / 2; // UTF-16 code units
export type Values = Record<string,string>;

export function validStorage(data: unknown): data is Values {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const proto = Object.getPrototypeOf(data);
  // MessageEvent.data may have been constructed in a pop-out window.
  if (proto !== null && (Object.getPrototypeOf(proto) !== null || Object.prototype.toString.call(data) !== '[object Object]')) return false;
  let size = 0;
  for (const key in data) {
    const value = (data as Values)[key];
    if (typeof value !== 'string' || (size += key.length + value.length) > htmlQuota) return false;
  }
  return true;
}

export function decodeHtml(bytes:Uint8Array) {
  try {
    return {text:new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes),readOnly:false};
  } catch {
    const head = new TextDecoder('windows-1252').decode(bytes.subarray(0,8192));
    const charset = /<meta\b[^>]*?\bcharset\s*=\s*["']?\s*([\w.-]+)/i.exec(head)?.[1];
    let decoder:TextDecoder;
    try { decoder = new TextDecoder(charset || 'euc-kr'); }
    catch { decoder = new TextDecoder('euc-kr'); }
    return {text:decoder.decode(bytes),readOnly:true};
  }
}

// A textarea normalizes line breaks even when the user has made no edits.
export function encodeBody(value:string, original:string, header='') {
  const breaks = original.match(/\r\n?|\n/g);
  const fallback = breaks?.[0] ?? header.match(/\r\n?|\n/)?.[0] ?? '\n';
  let i = 0;
  return value.replace(/\n/g,()=>breaks?.[i++] ?? fallback);
}

const fileName = (key:string) => 'MI/.mi/html/' + sha256(key) + '.json';

export class HtmlStorage {
  private writes = new Set<Promise<void>>();
  private pending = new Map<string,{values:Values; timer:ReturnType<typeof setTimeout>}>();
  constructor(private store:Store, private notice?:(message:string)=>void,
              private moveState?:(from:string,to:string)=>Promise<void>) {}

  async get(key:string):Promise<Values> {
    const values = this.pending.get(key)?.values ??
      await this.store.enqueue(()=>this.store.loadInternal<unknown>(fileName(key),{}));
    if (!validStorage(values)) throw Error('HTML 저장값을 읽지 못했어요. 저장 파일을 확인하세요.');
    return values;
  }

  set(key:string, values:unknown) {
    if (!validStorage(values)) return;
    // Tabs of the same document share a debounce slot. Last write wins.
    clearTimeout(this.pending.get(key)?.timer);
    const timer = setTimeout(()=>void this.flush(key),300);
    this.pending.set(key,{values,timer});
  }

  private report(error:unknown) {
    console.error('MI Planner could not persist HTML storage.',error);
    this.notice?.('HTML 저장값을 기록하지 못했어요. 볼트 권한을 확인하세요.');
  }

  async flush(key?:string) {
    for (const [id,entry] of this.pending) {
      if (key !== undefined && key !== id) continue;
      clearTimeout(entry.timer);
      this.pending.delete(id);
      const write=this.store.enqueue(()=>this.store.saveInternal(fileName(id),entry.values)).catch(error=>{
        if (!this.pending.has(id)) this.pending.set(id,entry);
        this.report(error);
      });
      this.writes.add(write);
      void write.then(()=>this.writes.delete(write));
    }
    await Promise.all(this.writes);
  }

  async rename(from:string,to:string,files?:Iterable<string>) {
    if (from === to) return;
    const moves:Promise<void>[] = [];
    for (const path of files ?? [from]) {
      if (!/\.html?$/i.test(path) || (files && !path.startsWith(from+'/'))) continue;
      const target = to + path.slice(from.length);
      const entry = this.pending.get(path);
      if (entry) {
        clearTimeout(entry.timer);
        this.pending.delete(path);
        this.set(target,entry.values);
      }
      moves.push(this.store.enqueue(()=>this.store.moveInternal(fileName(path),fileName(target))).catch(error=>this.report(error)));
      if (this.moveState) moves.push(this.moveState(path,target).catch(error=>this.report(error)));
    }
    for (const move of moves) this.writes.add(move);
    await Promise.all(moves);
    for (const move of moves) this.writes.delete(move);
  }
}
