import type { Context } from '../contract';
import { sha256 } from '../core/hash';
import { separateFrontmatter } from '../core/markdown/serialize';
import { compareLines } from '../data/backup';
import { esc } from '../util/dom';
import { restoreFiles } from './actions';
import { disk } from './io';
import type { BackupService } from './service';
import { when } from './settingsModel';

export function compareText(text:string,current:string) {
  const cell = (line:string|null) => '<span>' + esc(line ?? '') + '</span>';
  const [before,after] = [separateFrontmatter(text),separateFrontmatter(current)];
  const headers = compareLines(before.header,after.header).filter(([left,right]) => left !== right);
  return [...headers,...compareLines(before.body,after.body)].map(([left,right]) =>
    '<div' + (left!==right?' class="mi-changed"':'') + '>' + cell(left) + cell(right) + '</div>').join('');
}

export const backups=new WeakMap<Context,BackupService>();
interface Version {
  path:string;date:string;size:number;mtime:number;
  read?:()=>Promise<string>;
  restore?:(owner:HTMLElement)=>Promise<void>;
}
export async function versionsFor(ctx:Context,path:string,current:string|null,local:Version[]) {
  const service=backups.get(ctx);
  if(!current || !service?.prefs.root) return local;
  try {
    const engine=await service.engine(),dates=await engine.summaries();
    const seen=new Set([sha256(current)]);
    const entries=new Map<string,import('./lists').Entry>();
    for(const date of dates) {
      const entry=(await engine.snapshot(date.id)).files.get(path);
      if(entry) entries.set(date.id,entry);
    }
    const sizes=new Set([...entries.values()].map(e=>e.size));
    for(const item of local) if(sizes.has(item.size)){
      const text=await ctx.data.read(item.path);
      if(text!==null) seen.add(sha256(text));
    }
    const catalog=await engine.catalog(dates);
    const out=[...local];
    for(const date of dates.reverse()){
      const entry=entries.get(date.id);
      if(!entry || seen.has(entry.hash)) continue;
      seen.add(entry.hash);
      const from=async()=>{
        const src=await engine.source(catalog,path,entry);
        if(!src) throw Error('이 날짜의 큰 파일이 없어요. 다른 날짜를 고르세요.');
        return src;
      };
      out.push({path,date:'백업 · '+when(date.finished),size:entry.size,mtime:date.finished,
        read:async()=>{
          const text=await disk.read(await from());
          if(sha256(text)!==entry.hash) throw Error('글자로 읽을 수 없어요. 백업에서 파일로 되돌리세요.');
          return text;
        },
        restore:async owner=>restoreFiles(service,[{path,hash:entry.hash,source:await from(),expected:sha256(current)}],owner)});
    }
    return out.sort((a,b)=>b.mtime-a.mtime);
  } catch {
    ctx.notify('백업 날짜를 읽지 못했어요. 백업 위치를 확인하세요.');
    return local;
  }
}
