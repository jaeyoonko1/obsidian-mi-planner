export type CommandMode = 'frequency' | 'recent';
interface Run { id:string; count:number; last:number }
export interface CommandUsage { mode:CommandMode; runs:Run[] }
export const usageLimit = 128;
export const halveAt = 128;

function bounded(runs:Run[], known:ReadonlySet<string>) {
  if (runs.length<=usageLimit) return runs;
  return runs.filter(run=>known.has(run.id)).sort((a,b)=>b.last-a.last).slice(0,usageLimit);
}

export function readUsage(raw:unknown, known:ReadonlySet<string>):CommandUsage {
  const empty:CommandUsage = {mode:'frequency',runs:[]};
  if (!raw || typeof raw!=='object' || !('mode' in raw) || !('runs' in raw) ||
      (raw.mode!=='frequency' && raw.mode!=='recent') || !Array.isArray(raw.runs)) return empty;
  const seen = new Set<string>();
  const runs:Run[] = [];
  for (const run of raw.runs) {
    if (!run || typeof run.id!=='string' || !/^[a-z0-9-]{1,64}$/.test(run.id) || seen.has(run.id) ||
        !Number.isInteger(run.count) || run.count<0 || run.count>=halveAt ||
        !Number.isSafeInteger(run.last) || run.last<=0 || run.last>8.64e15) return empty;
    seen.add(run.id);
    runs.push({id:run.id,count:run.count,last:run.last});
  }
  return {mode:raw.mode,runs:bounded(runs,known)};
}

export function recordRun(usage:CommandUsage, id:string, now:number, known:ReadonlySet<string>):CommandUsage {
  const count = (usage.runs.find(run=>run.id===id)?.count ?? 0)+1;
  // Keep rapid invocations ordered even on a coarse or fixed clock.
  const last = Math.max(now,...usage.runs.map(run=>run.last+1));
  const runs = [{id,count,last},...usage.runs.filter(run=>run.id!==id)];
  const decayed = count<halveAt ? runs : runs.map(run=>({...run,count:Math.floor(run.count/2)}));
  return {mode:usage.mode,runs:bounded(decayed,known)};
}

export function commandOrder({mode,runs}:CommandUsage):string[] {
  return [...runs].sort((a,b)=>(mode==='frequency' ? b.count-a.count : 0) || b.last-a.last).map(run=>run.id);
}
