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
  before: Files; after: Files; allowed: string[]; late?: Files;
  lines: string[]; rendered: string[]; selection?: [number,number];
  edgeBefore?: number; edgeAfter?: number;
  expected?: Files; settled: boolean; same: boolean; warning: boolean;
  draft: boolean; errors: string[]; refused?: boolean;
  focus: boolean; routed: boolean; accepted?: string; checkpoint?: string; recovery?: string[];
};
export type Rule = 'R1'|'R2'|'R3'|'R4'|'R5'|'R6';

export function armLate(late:Files,last:{path:string;text:string},edited:string|undefined,before:Files) {
  if(last.path===edited && last.text!==before[last.path]) late[last.path]=last.text;
}

export function consumeLate(late:Files,{before,after,allowed}:Observation) {
  for(const path of Object.keys(late)) {
    if(before[path]!==after[path] && (!allowed.includes(path) || after[path]===late[path])) delete late[path];
  }
}

export function violations(o: Observation): Rule[] {
  const failures: Rule[] = [];
  const paths = new Set([...Object.keys(o.before),...Object.keys(o.after)]);
  // R1: preserve unselected lines and unnamed files except one exact, path-bound editor save.
  const hidden = [...paths].some(f=>!o.allowed.includes(f) && o.before[f]!==o.after[f] &&
    !(o.late && Object.hasOwn(o.late,f) && o.late[f]===o.after[f]));
  let wrongLine = false;
  if (o.selection) {
    // The editor can place a temporary empty caret slot beside an atomic block (no data-row).
    const edge=o.edgeBefore!==undefined && o.lines[o.edgeBefore]==='' ? o.edgeBefore : -1;
    const lines=o.lines.filter((_,i)=>i!==edge);
    const rendered=o.rendered.filter((line,i)=>i!==o.edgeAfter || line!=='');
    const lo=o.selection[0]-Number(edge>=0 && edge<o.selection[0]);
    const hi=o.selection[1]-Number(edge>=0 && edge<=o.selection[1]);
    const tail = lines.length-hi-1;
    wrongLine = rendered.length<lo+tail || lines.some((line,i)=>
      i<lo ? rendered[i]!==line : i>hi && rendered[rendered.length-lines.length+i]!==line);
  }
  if (hidden || wrongLine) failures.push('R1');
  // R2: each undo and redo checkpoint must restore the expected bytes including outside changes.
  if (o.expected && Object.entries(o.expected).some(([path,value])=>o.after[path]!==value)) failures.push('R2');
  // R3: after four idle seconds the file must match the editor or a matching draft must be announced.
  if (o.settled && !o.same && !(o.warning && o.draft)) failures.push('R3');
  // R4: a refused or stalled save needs visible feedback and the console must stay error-free.
  if (o.errors.length || ((o.refused || o.settled && !o.same) && !o.warning)) failures.push('R4');
  // R5: focus must be visible and input may affect only its owner or nothing.
  if (!o.focus || !o.routed) failures.push('R5');
  // R6: accepted text must survive the checkpoint in the file, draft, archive or trash.
  if (o.accepted && o.checkpoint && ![...o.allowed.map(f=>o.after[f]),...o.recovery??[]].some(v=>v?.includes(o.accepted!)))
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
export function paneMatches(path:string,text:string,disk:string|undefined,warning:boolean,raws:string[]) {
  return text===disk || warning && raws.some(raw=>draftBodies(raw,path).includes(text));
}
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
