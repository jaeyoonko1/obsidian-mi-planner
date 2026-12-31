import type { Files } from './fixtures';

// The original failing trace is already a witness. Never return an untested reduction.
export async function minimize<T>(trace: T[], fails: (steps: T[]) => Promise<boolean>) {
  let best = trace, budget = 12, suffixFirst = false;
  while (best.length > 2 && budget > 1) {
    const n = Math.floor(best.length / 2);
    const parts = [best.slice(0,n),best.slice(n)];
    if (suffixFirst) parts.reverse();
    budget--;
    if (await fails(parts[0])) best=parts[0];
    else {
      budget--;
      if (!await fails(parts[1])) break;
      best=parts[1];
      suffixFirst=!suffixFirst;
    }
  }
  for (let i = 0; i < best.length && best.length > 1 && budget > 0;) {
    const candidate = best.filter((_,j) => j !== i);
    budget--;
    if (await fails(candidate)) best = candidate;
    else i++;
  }
  return best;
}

export type Observation = {
  before: Files; after: Files; allowed: string[];
  lines: string[]; rendered: string[]; selection?: [number,number];
  expected?: Files; settled: boolean; same: boolean; warning: boolean;
  draft: boolean; errors: string[]; refused?: boolean;
  focus: boolean; routed: boolean; accepted?: string; checkpoint?: string; recovery?: string[];
};
export type Rule = 'R1'|'R2'|'R3'|'R4'|'R5'|'R6';

export function violations(o: Observation): Rule[] {
  const failures: Rule[] = [];
  const paths = new Set([...Object.keys(o.before),...Object.keys(o.after)]);
  const hidden = [...paths].some(f=>!o.allowed.includes(f) && o.before[f]!==o.after[f]);
  let wrongLine = false;
  if (o.selection) {
    const [lo,hi]=o.selection;
    const tail = o.lines.length-hi-1;
    wrongLine = o.rendered.length<lo+tail || o.lines.some((line,i)=>
      i<lo ? o.rendered[i]!==line : i>hi && o.rendered[o.rendered.length-o.lines.length+i]!==line);
  }
  if (hidden || wrongLine) failures.push('R1');
  if (o.expected && Object.entries(o.expected).some(([path,value])=>o.after[path]!==value)) failures.push('R2');
  if (o.settled && !o.same && !(o.warning && o.draft)) failures.push('R3');
  if (o.errors.length || ((o.refused || o.settled && !o.same) && !o.warning)) failures.push('R4');
  if (!o.focus || !o.routed) failures.push('R5');
  if (o.accepted && o.checkpoint && ![...Object.values(o.after),...o.recovery??[]].some(v=>v.includes(o.accepted!)))
    failures.push('R6');
  return failures;
}
export function draftBodies(raw:string,path:string,moved:string[]=[]) {
  try {
    type Write={path?:string;text?:string};
    type RecordBody=Write & {writes?:Write[];draft?:{planId?:string;rows?:unknown[]}};
    const data=JSON.parse(raw) as Record<string,RecordBody>;
    if(!data||typeof data!=='object') return [];
    const bodies:string[]=[];
    for(const record of Object.values(data)) {
      if(!record || typeof record!=='object') continue;
      for(const d of [record,...(Array.isArray(record.writes)?record.writes:[])]) {
        if(d?.path && (d.path===path || moved.includes(d.path)) && typeof d.text==='string') bodies.push(d.text);
      }
      if(path.endsWith('/F84.steps.tsv') && record.draft?.planId==='PL-FZAA84' && Array.isArray(record.draft.rows))
        bodies.push(JSON.stringify(record.draft.rows));
    }
    return bodies;
  } catch(e) { if(e instanceof SyntaxError) return []; throw e; }
}

export type Evidence={
  external?:boolean; restored?:boolean; converged?:boolean; silent?:boolean; routed?:boolean;
  accepted?:{path:string;text:string;age:number;deadline:number}[];
  copies?:Record<string,string[]>; intact?:boolean;
};
export function evidenceFailures(e:Evidence):Rule[] {
  const failures:Rule[]=[];
  if(e.external===false || e.restored===false) failures.push('R2');
  if(e.converged===false) failures.push('R3');
  if(e.silent) failures.push('R4');
  if(e.routed===false) failures.push('R5');
  if(e.intact===false || e.accepted?.some(a=>a.age>=a.deadline &&
      !e.copies?.[a.path]?.some(copy=>copy.includes(a.text)))) failures.push('R6');
  return failures;
}
export function seedStatus(expected:number,completed:number,failures:number,crashed:boolean) {
  return crashed || expected!==completed ? 'crash' : failures ? 'fail' : 'pass';
}
export function failureGroup(rule:Rule|'crash',a:{screen:string;op:string}) {
  return [rule,a.screen,a.op].join('/');
}
