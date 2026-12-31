import { cannotLink } from '../util/fsLink';
import { busy, code, directory, parents, removeFile, retry, type Info, type IO } from './io';
import { digestName, encode, load, safePath, validId, type Entry, type Snapshot, type Summary } from './lists';
export { safePath };
export const BIG=20*1024*1024;
export type Big='latest'|'all'|'skip';
type Step=()=>Promise<void>;
const ready=async()=>{};
export class SafetyStop extends Error {
  constructor(readonly missing:string[]) { super('파일 '+missing.length+'개가 없어져서 멈췄어요.'); }
}
interface Options {
  big?:Big; bigAt?:number; confirm?:string[]; step?:Step;
  progress?:(done:number,total:number)=>void;
}
const same=(a:Info,b:Pick<Entry,'size'|'time'|'change'>)=>a.size===b.size && a.time===b.time && a.change===b.change;
const skip=(p:string)=>/^(?:\.trash|\.git|MI\/\.mi\/cache)(?:\/|$)/i.test(p);
const broken=(p:string)=>Error('백업 파일이 없거나 달라졌어요. 폴더를 확인하세요. '+p);

export async function scan(io:IO,base:string,step:Step=ready,skipped?:Set<string>,mirror=false) {
  const files=new Map<string,Info>(),dirs:string[]=[];
  async function visit(dir:string) {
    for(const name of await io.list(dir?base+'/'+dir:base)) {
      const p=dir?dir+'/'+name:name;
      if(!mirror && skip(p)) continue;
      await step();
      if(!safePath(p)) {
        if(!skipped) throw broken(p);
        skipped.add(p); continue;
      }
      let s:Info|undefined;
      try { s=await retry(()=>io.stat(base+'/'+p)); }
      catch(error) {
        if(!skipped || !busy(error)) throw error;
        skipped.add(p); continue;
      }
      if(!s) {
        if(!skipped) throw broken(p);
        skipped.add(p);
      } else if(s.kind==='dir') {
        await visit(p);
        dirs.push(p);
      } else if(s.kind==='file') files.set(p,s);
      else if(mirror) throw broken(p);
    }
  }
  await directory(io,base);
  await visit('');
  return {files,dirs};
}

export class Engine {
  private cache=new Map<string,Snapshot>();
  private latest:string;
  private previous:string;
  private index:string;
  constructor(readonly io:IO,readonly vault:string,readonly root:string) {
    this.latest=root+'/최신';
    this.previous=root+'/이전';
    this.index=root+'/목록';
  }
  private headers=new Map<string,Summary>();
  async snapshot(id:string) {
    const row=this.cache.get(id)??await load(this.io,this.root,id);
    this.cache.set(id,row);
    if(this.cache.size>4) this.cache.delete(this.cache.keys().next().value!);
    return row;
  }
  async lists(step:Step=ready) {
    const out:Snapshot[]=[];
    for(const row of await this.summaries(step)) out.push(await this.snapshot(row.id));
    return out;
  }
  async summaries(step:Step=ready) {
    await directory(this.io,this.root);
    await directory(this.io,this.index);
    const out:Summary[]=[];
    for(const name of (await this.io.list(this.index)).sort()){
      if(!name.endsWith('.json')) continue;
      await step();
      const id=name.slice(0,-5);
      const row=this.headers.get(id)??await load(this.io,this.root,id,true);
      this.headers.set(id,row);
      out.push(row);
    }
    return out;
  }

  private async pending(last='') {
    await directory(this.io,this.previous);
    return (await this.io.list(this.previous)).filter(n=>validId(n)&&n>last).sort();
  }

  async run(options:Options={}) {
    const {io,vault,latest,previous,index}=this;
    const {big='latest',bigAt=BIG,step=ready}=options;
    await directory(io,this.root);
    for(const dir of [latest,previous,index]) await io.mkdir(dir);
    const dates=await this.summaries(step);
    const last=dates.length?await this.snapshot(dates[dates.length-1].id):undefined;
    const before=last?.files??new Map<string,Entry>();
    const skipped=new Set<string>();
    const {files:now}=await scan(io,vault,step,skipped);
    // An unreadable directory says nothing about which children still exist.
    if(skipped.size) for(const p of before.keys()) {
      for(let i=p.indexOf('/');i>0;i=p.indexOf('/',i+1)) if(skipped.has(p.slice(0,i))) skipped.add(p);
    }
    const missing=[...before.keys()].filter(p=>!now.has(p)&&!skipped.has(p));
    if(missing.length>20 && missing.length>before.size/2 &&
      (!options.confirm || options.confirm.length!==missing.length || missing.some((p,i)=>options.confirm![i]!==p))) throw new SafetyStop(missing);

    let bigCount=0,bigBytes=0;
    for(const [p,f] of now) if(f.size>=bigAt) {
      bigCount++;bigBytes+=f.size;
      if(big==='skip') now.delete(p);
    }
    const open=await this.pending(last?.id);
    const id=open[0]??String(Math.max(Date.now(),Number(last?.id??0)+1));
    const prev=previous+'/'+id;
    const tmp=this.root+'/받는 중.tmp';
    const {files:actual,dirs}=await scan(io,latest,step,undefined,true);
    const have=new Map<string,Entry>(),where=new Map<string,Set<string>>();
    const add=(p:string,e:Entry)=>{
      have.set(p,e);
      const set=where.get(e.hash)??new Set<string>();
      set.add(p);where.set(e.hash,set);
    };
    const drop=(p:string)=>{
      where.get(have.get(p)!.hash)!.delete(p);have.delete(p);
    };
    for(const [p,s] of actual) {
      await step();
      const old=before.get(p);
      const trusted=old && s.size===old.size && s.time===old.mirror && s.change===old.mirrorChange;
      const hash=trusted?old.hash:await retry(()=>io.hash(latest+'/'+p));
      add(p,{size:s.size,time:-1,change:-1,hash,mirror:s.time,mirrorChange:s.change});
    }
    await io.mkdir(prev);
    const kept=new Set<string>();
    for(const h of await io.list(prev)){
      await step();
      const path=prev+'/'+h;
      if(!digestName(h)||(await io.stat(path))?.kind!=='file'||await io.hash(path)!==h) throw broken(path);
      kept.add(h);
    }
    // The mirror is an ordinary folder: opening it in Obsidian rewrites files there. Take those again from
    // the vault, and publish a version that is gone for good as gone. Changed bytes move to the kept versions.
    const lost=new Set<string>();
    for(const {hash:h} of before.values()) {
      if(where.get(h)?.size || kept.has(h) || lost.has(h)) continue;
      // An older date may still hold it. Bring it forward, or pruning that date would remove the only copy.
      for(const row of dates) if(row.kept.includes(h)) {
        const from=previous+'/'+row.id+'/'+h;
        if((await io.stat(from))?.kind!=='file' || await io.hash(from)!==h) continue;
        await removeFile(io,tmp);
        await retry(()=>io.copy(from,tmp));
        if(await io.hash(tmp)!==h) throw broken(from);
        await io.rename(tmp,prev+'/'+h);
        kept.add(h);
        break;
      }
      if(!kept.has(h)) lost.add(h);
    }
    const retire=async(p:string,stage=false)=>{
      const h=have.get(p)!.hash,src=latest+'/'+p;
      if((!stage && where.get(h)!.size>1) || kept.has(h)) await io.remove(src);
      else {await io.rename(src,prev+'/'+h);kept.add(h)}
      drop(p);
    };

    let copied=0,linked=0,moved=0,bytes=0,changed=0,done=0;
    let links:boolean|undefined;
    const total=now.size*2;
    const wanted=new Map<string,Entry>();
    for(const [p,s] of now){
      await step();options.progress?.(done++,total);
      const old=before.get(p);
      try {
        const hash=old && same(s,old)?old.hash:await retry(()=>io.hash(vault+'/'+p));
        wanted.set(p,{size:s.size,time:s.time,change:s.change,hash,mirror:0,mirrorChange:0});
      } catch(error) {
        if(!busy(error)&&code(error)!=='ENOENT') throw error;
        skipped.add(p);
      }
    }
    const preserve=(p:string)=>{
      const old=before.get(p);
      if(old) {
        if(have.get(p)?.hash===old.hash) wanted.set(p,{...old});
        else if(lost.has(old.hash)) wanted.delete(p);
        else throw broken(p);
      }
    };
    for(const p of skipped) preserve(p);
    // Stage departures first. Hash names make every interrupted rename discoverable without a list.
    const incoming=new Set([...wanted].filter(([p])=>!have.has(p)).map(([,f])=>f.hash));
    for(const [p,f] of have) if(!wanted.has(p)) {
      await step();
      await retry(()=>retire(p,incoming.has(f.hash)));
    }
    for(const p of dirs) {
      await step();
      try { await io.rmdir(latest+'/'+p); }
      catch(error) { if(!['ENOTEMPTY','EEXIST'].includes(code(error))) throw error; }
    }
    for(const [p,f] of wanted) {
      await step();options.progress?.(done++,total);
      const h=f.hash,target=latest+'/'+p;
      if(have.get(p)?.hash===h) continue;
      const current=await retry(()=>io.stat(vault+'/'+p)).catch(error=>{
        if(!busy(error)) throw error;
        return undefined;
      });
      if(current?.kind!=='file' || !same(current,f)) {skipped.add(p);preserve(p);continue}
      await parents(io,latest,p,true);
      const twin=where.get(h)?.values().next().value;
      const move=kept.has(h);
      if(!move) {
        await removeFile(io,tmp);
        let linkedCopy=false;
        if(twin && links!==false) {
          try {await retry(()=>io.link(latest+'/'+twin,tmp));linkedCopy=links=true;linked++}
          catch(error) {
            if(!cannotLink(error)) throw error;
            links=false;
          }
        }
        if(!linkedCopy) {
          const src=twin?latest+'/'+twin:vault+'/'+p;
          try {
            await retry(async()=>{await removeFile(io,tmp);await io.copy(src,tmp)});
            const hash=await retry(()=>io.hash(tmp));
            const after=await io.stat(vault+'/'+p);
            if(!after || !same(after,f) || hash!==h) {
              skipped.add(p);preserve(p);continue;
            }
            copied++;bytes+=f.size;
          } catch(error) {
            if(!busy(error) && !(code(error)==='ENOENT' && !await io.stat(vault+'/'+p))) throw error;
            skipped.add(p);preserve(p);continue;
          }
        }
      }
      if(have.has(p)) await retry(()=>retire(p));
      await retry(()=>io.rename(move?prev+'/'+h:tmp,target));
      if(move) {kept.delete(h);moved++}
      add(p,{...f});
    }
    await removeFile(io,tmp);
    for(const p of [...have.keys()]) if(!wanted.has(p)) await retry(()=>retire(p));
    const files=new Map<string,Entry>();
    for(const [p,e] of have) {
      await step();
      const s=await io.stat(latest+'/'+p);
      if(!s || s.kind!=='file' || s.size!==e.size) throw broken(p);
      const f=wanted.get(p);
      if(!f || f.hash!==e.hash) throw broken(p);
      files.set(p,{...f,mirror:s.time,mirrorChange:s.change});
      if(before.get(p)?.hash!==e.hash) changed++;
    }
    for(const p of before.keys()) if(!files.has(p)) changed++;
    const expired=new Set<string>();
    for(const [p,f] of before) if(big==='latest' && f.size>=bigAt && files.has(p) &&
      files.get(p)!.hash!==f.hash && !where.get(f.hash)?.size && kept.has(f.hash)) expired.add(f.hash);
    for(const h of [...kept]) {
      if(where.get(h)?.size) {await io.remove(prev+'/'+h);kept.delete(h)}
      if(expired.has(h)) kept.delete(h);
    }
    for(const h of lost) if(where.get(h)?.size) lost.delete(h);
    const created=!last || !!changed || kept.size>0 || expired.size>0 || lost.size>0;
    const finished=Date.now();
    const date:Snapshot={id,finished,files,kept:[...kept],expired:[...expired,...lost],skipped:[...skipped],changed,moved,bytes};
    await step();
    if(created) {
      const path=index+'/'+id+'.json';
      await removeFile(io,path+'.tmp');
      await io.write(path+'.tmp',await encode(date));
      await step();
      await io.rename(path+'.tmp',path);
      this.cache.clear();
    }
    // Never discard a latest-only version until publication has made its absence explicit.
    for(const h of expired) await io.remove(prev+'/'+h);
    if(!created) await io.rmdir(prev);
    return {id:created?id:last.id,finished,created,count:files.size,size:[...files.values()].reduce((n,f)=>n+f.size,0),
      bigCount,bigBytes,lost:lost.size,skipped:[...skipped],copied,linked,links,moved,bytes};
  }

  async catalog(dates:Summary[],step:Step=ready) {
    const where=new Map<string,string>(),expired=new Set<string>();
    for(const row of dates) {
      for(const h of row.kept) where.set(h,this.previous+'/'+row.id+'/'+h);
      for(const h of row.expired) expired.add(h);
    }
    const last=dates[dates.length-1];
    const open=await this.pending(last?.id);
    if(open.length) {
      for(const id of open){
        const folder=this.previous+'/'+id;
        await directory(this.io,folder);
        for(const h of await this.io.list(folder)) if(digestName(h)) where.set(h,folder+'/'+h);
      }
      for(const p of (await scan(this.io,this.latest,step,undefined,true)).files.keys()) {
        await step();
        const from=this.latest+'/'+p;
        where.set(await this.io.hash(from),from);
      }
    } else if(last) for(const [p,f] of (await this.snapshot(last.id)).files) where.set(f.hash,this.latest+'/'+p);
    return {where,expired};
  }

  async source(catalog:Awaited<ReturnType<Engine['catalog']>>,p:string,f:Entry) {
    const path=catalog.where.get(f.hash);
    if(!path && catalog.expired.has(f.hash)) return;
    if(!path) throw broken(p);
    await parents(this.io,this.root,path.slice(this.root.length+1));
    if((await this.io.stat(path))?.kind!=='file' || await this.io.hash(path)!==f.hash) throw broken(p);
    return path;
  }

  async extract(id:string,dest:string,step:Step=ready) {
    const dates=await this.summaries(step);
    if(!dates.some(d=>d.id===id)) throw broken(id);
    const row=await this.snapshot(id);
    const catalog=await this.catalog(dates,step),gone:string[]=[];
    await this.io.mkdir(dest,true);
    for(const [p,f] of row.files) {
      await step();
      const src=await this.source(catalog,p,f);
      if(!src){gone.push(p);continue}
      const target=dest+'/'+p;
      await parents(this.io,dest,p,true);
      await this.io.copy(src,target);
      if(await this.io.hash(target)!==f.hash) throw broken(p);
      await this.io.time(target,f.time);
    }
    return gone;
  }

  async verify(rows?:Summary[],step:Step=ready) {
    const dates=rows??await this.summaries(step);
    const catalog=await this.catalog(dates,step),seen=new Set<string>(),gone:string[]=[];
    for(const row of dates) for(const [p,f] of (await this.snapshot(row.id)).files) {
      if(seen.has(f.hash)) continue;
      await step();
      if(!await this.source(catalog,p,f)) gone.push(p);
      seen.add(f.hash);
    }
    return gone;
  }

  async prune(before:number,step:Step=ready) {
    this.cache.clear();
    this.headers.clear();
    const all=await this.summaries(step);
    const drop=all.slice(0,Math.max(0,all.length-3)).filter(d=>d.finished<before);
    if(!drop.length) return 0;
    if((await this.pending(all[all.length-1].id)).length) throw Error('중단된 백업을 먼저 마치세요.');
    await this.verify(all.filter(d=>!drop.includes(d)),step);
    for(const date of drop) {
      await step();
      await this.snapshot(date.id);
      const dir=this.previous+'/'+date.id;
      await directory(this.io,dir);
      await this.io.remove(this.index+'/'+date.id+'.json');
      for(const h of date.kept) {await step();await removeFile(this.io,dir+'/'+h)}
      await this.io.rmdir(dir);
      this.cache.delete(date.id);
    }
    return drop.length;
  }
}
