import { sha256 } from '../hash';
import { master } from './evalSeed';
import { parseAt, waitHours, warnLevel } from './eval-wait-model.js';

export const EVAL_PATH = 'MI/평가/evaluations.json';
type Stage = {key:string; label:string; color:string; warn_hours:number|null};
type Field = {key:string; label:string; type:'text'|'okng'|'number'|'check'};
type Definition = {id:number; name:string; stages:Stage[]; fields:Field[]};
type Template = Definition & {is_master:number};
type State = 'hold'|'active'|'done';
type Evaluation = Definition & {status:State; start_date:string|null; due_date:string|null; page_path:string|null;
  request_id:string|null; request_fingerprint:string|null};
type Indexed = {id:number; evaluation_id:number; sort:number};
type Entity = Indexed & {status:State|'wait'; note:string|null};
type Equipment = Entity & {name:string; vendor:string|null};
type Lot = Entity & {lot_no:string};
type Wafer = Indexed & {lot_id:number; wafer_no:string};
type Values = Record<string, string|number|boolean>;
type Cell = {id:number; evaluation_id:number; equipment_id:number; wafer_id:number; stage_key:string|null;
  excluded:number; note:string|null; field_values:Values};
type Log = {id:number; cell_id:number; from_stage:string|null; to_stage:string|null; at:string};
interface EvalData {
  version:1; evaluations:Evaluation[]; eval_templates:Template[]; eval_equipment:Equipment[];
  eval_lots:Lot[]; eval_wafers:Wafer[]; eval_cells:Cell[]; eval_stage_log:Log[];
}

const validName = (value:string) => typeof value === 'string' && value.trim() && value.length <= 120 && !/[\x00-\x1f]/.test(value);
const validLimit = (n:number|null) => n === null || Number.isFinite(n) && n > 0 && n <= 8760;
function checkDefinition(d:Definition) {
  if (!validName(d.name) || !d.stages.length || d.stages.some(s => !/^#[a-f\d]{6}$/i.test(s.color) || !validLimit(s.warn_hours))
      || d.fields.some(f => !['okng','text','check','number'].includes(f.type))) throw Error('평가 이름과 단계 색·시간 및 항목 종류를 확인하세요.');
  for (const entries of [d.stages,d.fields]) {
    if (new Set(entries.map(s => s.key)).size !== entries.length ||
        entries.some(s => !validName(s.key) || !validName(s.label) || ['__proto__','constructor','prototype','__none__'].includes(s.key))) {
      throw Error('평가 단계와 항목의 이름·중복 키를 확인하세요.');
    }
  }
}
export function parseEvaluations(raw:string|null):EvalData {
  const initial:EvalData = {version:1,evaluations:[],eval_templates:[JSON.parse(JSON.stringify(master))],
    eval_equipment:[],eval_lots:[],eval_wafers:[],eval_cells:[],eval_stage_log:[]};
  if (raw === null) return initial;
  const db:EvalData = JSON.parse(raw);
  const invalid = () => Error('평가 파일 형식이나 연결이 잘못됐어요. 보관본과 비교하세요.');
  if (db?.version !== 1) throw invalid();
  for (const key of Object.keys(initial) as (keyof EvalData)[]) {
    if (key === 'version') continue;
    const rows = db[key];
    if (!Array.isArray(rows) || rows.some(r => !Number.isSafeInteger(r.id)) || new Set(rows.map(r => r.id)).size !== rows.length) throw invalid();
  }
  for (const d of [...db.evaluations,...db.eval_templates]) checkDefinition(d);
  const ids = new Set(db.evaluations.map(e => e.id));
  const owners = (rows:Indexed[]) => new Map(rows.map(r => [r.id,r.evaluation_id]));
  const lots = owners(db.eval_lots), eq = owners(db.eval_equipment), wafers = owners(db.eval_wafers);
  if ([...db.eval_lots,...db.eval_equipment].some(r => !ids.has(r.evaluation_id)) ||
    db.eval_wafers.some(w => lots.get(w.lot_id) !== w.evaluation_id) ||
    db.eval_cells.some(c => eq.get(c.equipment_id) !== c.evaluation_id || wafers.get(c.wafer_id) !== c.evaluation_id ||
      !c.field_values || typeof c.field_values !== 'object' || Array.isArray(c.field_values) || ![0,1].includes(c.excluded))) throw invalid();
  if (new Set(db.eval_cells.map(c => JSON.stringify([c.evaluation_id,c.equipment_id,c.wafer_id]))).size !== db.eval_cells.length) throw invalid();
  return db;
}

const newest = (a:Log,b:Log) => (parseAt(b.at) ?? 0) - (parseAt(a.at) ?? 0) || b.id - a.id;
const nextId = (rows:{id:number}[]) => rows.reduce((n,row) => Math.max(n,row.id),0)+1;
const sorted = <T extends Indexed>(rows:T[],id:number) => rows.filter(r => r.evaluation_id === id).sort((a,b) => a.sort-b.sort || a.id-b.id);
function get<T extends {id:number}>(rows:T[],id:number) {
  const row = rows.find(r => r.id === id);
  if (!row) throw Error('평가 항목이 없어요. 새로고침하세요.');
  return row;
}
function summary(db:EvalData,e:Evaluation) {
  const cells = db.eval_cells.filter(c => c.evaluation_id === e.id);
  const excluded_count = cells.filter(c => c.excluded).length;
  const count = (rows:Indexed[]) => rows.filter(r => r.evaluation_id === e.id).length;
  return {...e,equipment_count:count(db.eval_equipment),lot_count:count(db.eval_lots),wafer_count:count(db.eval_wafers),
    excluded_count,cell_count:cells.length-excluded_count};
}
export function boardData(db:EvalData,id:number,now=Date.now()) {
  const evaluation = structuredClone(summary(db,get(db.evaluations,id)));
  const equipment = structuredClone(sorted(db.eval_equipment,id));
  const grouped = new Map<number,Wafer[]>();
  for (const w of sorted(db.eval_wafers,id)) {
    if (!grouped.has(w.lot_id)) grouped.set(w.lot_id,[]);
    grouped.get(w.lot_id)!.push({...w});
  }
  const lots = sorted(db.eval_lots,id).map(l => ({...l,wafers:grouped.get(l.id) ?? []}));
  const latest = new Map<number,Log>();
  for (const log of db.eval_stage_log) {
    const old = latest.get(log.cell_id);
    if (!old || newest(log,old)<0) latest.set(log.cell_id,log);
  }
  const stages = new Map(evaluation.stages.map(s=>[s.key,s]));
  const last = evaluation.stages[evaluation.stages.length-1].key;
  const cells = db.eval_cells.filter(c=>c.evaluation_id===id).map(c=>{
    const log = latest.get(c.id), at = log?.at ?? null;
    const stage = c.stage_key && stages.get(c.stage_key);
    const h = !c.excluded && stage && stage.key!==last && stage.key===log?.to_stage ? waitHours(at,now) : null;
    return {id:c.id,equipment_id:c.equipment_id,wafer_id:c.wafer_id,excluded:!!c.excluded,stage_key:c.stage_key,
      values:{...c.field_values},note:c.note,at,wait_h:h===null?null:Math.round(h*100)/100,warn:stage?warnLevel(h,stage.warn_hours):0};
  });
  return {evaluation,equipment,lots,cells,now:new Date(now).toISOString()};
}
export function stalled(db:EvalData,now=Date.now()) {
  const items = db.evaluations.filter(e => e.status==='active').flatMap(e => {
    const b = boardData(db,e.id,now);
    const names = new Map(b.equipment.map(eq => [eq.id,eq.name]));
    const locations = new Map(b.lots.flatMap(l=>l.wafers.map(w=>[w.id,l.lot_no+' · '+w.wafer_no] as const)));
    return b.cells.filter(c=>c.warn).map(c=>({id:c.id,evaluation:e.id,title:e.name,stage:e.stages.find(s=>s.key===c.stage_key)!,
      where:names.get(c.equipment_id)+' · '+locations.get(c.wafer_id),hours:c.wait_h!,warn:c.warn}));
  }).sort((a,b)=>b.warn-a.warn || b.hours-a.hours || a.id-b.id);
  return {items:items.slice(0,8),total:items.length,severe:items.filter(i=>i.warn===2).length};
}

type TemplateInput = Omit<Definition,'id'> & {is_master?:boolean};
type Creation = {name:string; template_id:number; request_id:string; equipment:{name:string;vendor:string|null}[];
  lots:{lot_no:string;wafers:string[]}[]; excluded:{equipment:string;lot_no:string;wafer_no:string}[]};
type Move = {cell_id:number;stage_key:string|null;at?:string};
type Target = {kind:'lot'|'equipment';id:number;status:Entity['status']};
type Patch = {status?:Entity['status'];note?:string|null;vendor?:string|null;name?:string;lot_no?:string};
function memo(value:string|null,max:number) {
  const text = value?.trim();
  if (text && text.length>max) throw Error(`${max}자 이내로 적어 주세요.`);
  return text || null;
}
function batch(ids:number[]) {
  if (!ids.length || ids.length>5000 || new Set(ids).size!==ids.length) throw Error('중복 없이 1~5,000칸을 선택하세요.');
}
export function evaluationApi(db:EvalData,changed:()=>void) {
  const template = (t:Template)=>({...structuredClone(t),is_master:!!t.is_master});
  function save(input:TemplateInput,id?:number) {
    const prev = id===undefined ? null : get(db.eval_templates,id);
    if (prev?.is_master && input.is_master===false) throw Error('다른 템플릿을 마스터로 먼저 지정하세요.');
    const row:Template = {id:id??nextId(db.eval_templates),name:input.name.trim(),is_master:Number(input.is_master??prev?.is_master??false),
      stages:structuredClone(input.stages),fields:structuredClone(input.fields)};
    checkDefinition(row);
    if (row.is_master) for (const t of db.eval_templates) t.is_master=0;
    if (prev) Object.assign(prev,row);
    else db.eval_templates.push(row);
    changed();
    return template(row);
  }
  function entity(id:number,kind:Target['kind'],key:number) {
    const row = kind==='lot'?get(db.eval_lots,key):get(db.eval_equipment,key);
    if (row.evaluation_id!==id) throw Error('평가의 설비·Lot 연결을 확인하세요.');
    return row;
  }
  function patch(id:number,kind:Target['kind'],key:number,p:Patch) {
    const row = entity(id,kind,key);
    const name = (p.name??p.lot_no??('lot_no' in row?row.lot_no:row.name)).trim();
    const duplicate = 'lot_no' in row ? db.eval_lots.some(l=>l.evaluation_id===id && l.id!==key && l.lot_no===name)
      : db.eval_equipment.some(e=>e.evaluation_id===id && e.id!==key && e.name===name);
    if (!validName(name) || duplicate) throw Error('이름이 비었거나 중복됐어요. 다른 이름을 입력하세요.');
    const note = p.note===undefined?row.note:memo(p.note,500);
    if ('lot_no' in row) row.lot_no=name;
    else {
      if (p.vendor!==undefined) row.vendor=memo(p.vendor,120);
      row.name=name;
    }
    row.note=note;
    row.status=p.status??row.status;
    changed();
    return {...row,kind,name};
  }
  function cells(id:number,ids:number[]) {
    batch(ids);
    const index = new Map(db.eval_cells.filter(c=>c.evaluation_id===id).map(c=>[c.id,c]));
    return ids.map(key=>{
      const c=index.get(key);
      if (!c) throw Error('다른 평가의 칸이에요. 새로고침하세요.');
      return c;
    });
  }
  return {
    evaluations:()=>db.evaluations.map(e=>summary(db,e)).sort((a,b)=>b.id-a.id),
    evaluationBoard:(id:number)=>boardData(db,id),
    evalTemplates:()=>db.eval_templates.map(template).sort((a,b)=>Number(b.is_master)-Number(a.is_master)||a.name.localeCompare(b.name)),
    createEvalTemplate:(t:TemplateInput)=>save(t),
    patchEvalTemplate:(id:number,t:TemplateInput)=>save(t,id),
    deleteEvalTemplate(id:number) {
      if (get(db.eval_templates,id).is_master) throw Error('다른 템플릿을 마스터로 지정한 뒤 지워 주세요.');
      db.eval_templates=db.eval_templates.filter(t=>t.id!==id);
      changed();
    },
    saveEvaluationAsTemplate(id:number,t:{name:string;is_master:boolean}) {
      const {stages,fields} = get(db.evaluations,id);
      return save({...t,stages,fields});
    },
    evalTemplateUsage(id:number) {
      const stages=Object.fromEntries(get(db.eval_templates,id).stages.map(s=>[s.key,{
        evaluations:db.evaluations.filter(e=>e.stages.some(v=>v.key===s.key)).length,
        cells:db.eval_cells.filter(c=>!c.excluded&&c.stage_key===s.key).length}]));
      return {template_id:id,evaluation_count:db.evaluations.length,stages};
    },
    createEvaluation(data:Creation) {
      const {request_id,...body}=data;
      const request_fingerprint=sha256(JSON.stringify(body));
      const prior=db.evaluations.find(e=>e.request_id===request_id);
      if (prior) {
        if (prior.request_fingerprint!==request_fingerprint) throw Error('같은 요청의 내용이 달라요. 평가 목록을 확인하세요.');
        return {created:false,evaluation:prior};
      }
      const t=get(db.eval_templates,data.template_id), id=nextId(db.evaluations);
      const evaluation:Evaluation={id,name:data.name.trim(),stages:structuredClone(t.stages),fields:structuredClone(t.fields),
        page_path:'MI/평가/평가-'+id+'.md',status:'active',start_date:null,due_date:null,request_id,request_fingerprint};
      checkDefinition(evaluation);
      const base={evaluation_id:id,status:'active' as const,note:null};
      let eqId=nextId(db.eval_equipment), lotId=nextId(db.eval_lots), waferId=nextId(db.eval_wafers), cellId=nextId(db.eval_cells);
      const eq=data.equipment.map((e,sort)=>({...base,...e,sort,id:eqId++}));
      const lots=data.lots.map(({lot_no},sort)=>({...base,lot_no,sort,id:lotId++}));
      const wafers=data.lots.flatMap((l,i)=>l.wafers.map((wafer_no,sort)=>({evaluation_id:id,lot_id:lots[i].id,wafer_no,sort,id:waferId++})));
      const lotNames=new Map(lots.map(l=>[l.id,l.lot_no]));
      const excluded=new Set(data.excluded.map(x=>JSON.stringify([x.equipment,x.lot_no,x.wafer_no])));
      const matrix=eq.flatMap(e=>wafers.map(w=>({evaluation_id:id,id:cellId++,equipment_id:e.id,wafer_id:w.id,
        stage_key:null,field_values:{},note:null,excluded:Number(excluded.has(JSON.stringify([e.name,lotNames.get(w.lot_id),w.wafer_no])))})));
      if (!matrix.some(c=>!c.excluded) || matrix.filter(c=>c.excluded).length!==data.excluded.length) throw Error('평가할 조합을 확인하세요.');
      db.evaluations.push(evaluation);
      db.eval_equipment.push(...eq);
      db.eval_lots.push(...lots);
      db.eval_wafers.push(...wafers);
      db.eval_cells=db.eval_cells.concat(matrix);
      changed();
      return {created:true,evaluation};
    },
    setEvalWarnHours(id:number,limits:Record<string,number|null>) {
      const e=get(db.evaluations,id);
      e.stages=e.stages.map(s=>{
        const limit=Object.prototype.hasOwnProperty.call(limits,s.key)?limits[s.key]:s.warn_hours;
        if (!validLimit(limit)) throw Error('경고 기준은 0 초과 8,760 이하로 입력하세요.');
        return {...s,warn_hours:limit};
      });
      changed();
      return {stages:structuredClone(e.stages)};
    },
    moveEvalCells(id:number,body:{moves:Move[]}|{cell_ids:number[];stage_key:string|null}) {
      const moves:Move[]='moves' in body?body.moves:body.cell_ids.map(cell_id=>({cell_id,stage_key:body.stage_key}));
      const rows=cells(id,moves.map(m=>m.cell_id)), keys=new Set(get(db.evaluations,id).stages.map(s=>s.key));
      const at=new Date().toISOString();
      if (rows.some(c=>c.excluded) || moves.some(m=>m.stage_key!==null&&!keys.has(m.stage_key))) throw Error('제외한 칸과 단계 이름을 확인하세요.');
      const times=moves.map(m=>{
        if (!m.at) return at;
        const time=parseAt(m.at);
        if (time===null || time>Date.now()+300000) throw Error('단계 시각이 올바르지 않거나 미래예요.');
        return new Date(time).toISOString();
      });
      let logId=nextId(db.eval_stage_log);
      const unchanged:number[]=[];
      const edits=rows.flatMap((c,i)=>{
        const to=moves[i].stage_key, from=c.stage_key;
        if (from===to) { unchanged.push(c.id); return []; }
        c.stage_key=to;
        db.eval_stage_log.push({id:logId++,cell_id:c.id,from_stage:from,to_stage:to,at:times[i]});
        return [{id:c.id,from,to,at:times[i]}];
      });
      if (edits.length) changed();
      return {changed:edits,unchanged,at};
    },
    evalCellHistory:(key:number)=>db.eval_stage_log.filter(l=>l.cell_id===key).sort(newest).slice(0,50),
    patchEvalCell(key:number,p:{note?:string|null;values?:Record<string,Values[string]|null>}) {
      const c=get(db.eval_cells,key);
      if (c.excluded) throw Error('평가에 포함한 뒤 수정하세요.');
      const fields=get(db.evaluations,c.evaluation_id).fields;
      const values={...c.field_values};
      for (const [k,v] of Object.entries(p.values??{})) {
        const f=fields.find(item=>item.key===k);
        if (!f) throw Error('값 항목을 확인하세요.');
        if (v===null || v==='' || f.type==='text' && typeof v==='string' && !v.trim()) { delete values[k]; continue; }
        const valid=f.type==='check'?typeof v==='boolean':f.type==='okng'?v==='ok'||v==='ng':
          f.type==='number'?Number.isFinite(v):typeof v==='string'&&v.trim().length<=500;
        if (!valid) throw Error(`${f.label} 값의 형식과 길이를 확인하세요.`);
        values[k]=typeof v==='string'?v.trim():v;
      }
      if (p.note!==undefined) c.note=memo(p.note,2000);
      c.field_values=values;
      changed();
      return {id:key,values:{...values},note:c.note};
    },
    patchEvalLot:(id:number,key:number,p:Patch)=>patch(id,'lot',key,p),
    patchEvalEquipment:(id:number,key:number,p:Patch)=>patch(id,'equipment',key,p),
    setEvaluationStatus(id:number,status:State) {
      const e=get(db.evaluations,id),from=e.status;
      e.status=status;
      if (status!==from) changed();
      return {from,status};
    },
    setEvalStatuses(id:number,targets:Target[]) {
      const rows=targets.map(t=>entity(id,t.kind,t.id));
      const unchanged:Target[]=[];
      const edits=targets.flatMap((t,i)=>{
        const from=rows[i].status;
        if (from===t.status) { unchanged.push(t); return []; }
        rows[i].status=t.status;
        return [{kind:t.kind,id:t.id,from,to:t.status}];
      });
      if (edits.length) changed();
      return {changed:edits,unchanged};
    },
    excludeEvalCells(id:number,ids:number[],excluded:boolean) {
      const rows=cells(id,ids),at=new Date().toISOString();
      const todo=rows.filter(c=>!!c.excluded!==excluded),unchanged=rows.filter(c=>!!c.excluded===excluded).map(c=>c.id);
      if (excluded && todo.length>=db.eval_cells.filter(c=>c.evaluation_id===id&&!c.excluded).length) throw Error('평가할 칸을 하나 이상 남겨 주세요.');
      let logId=nextId(db.eval_stage_log);
      for (const c of todo) {
        c.excluded=Number(excluded);
        if (!excluded && c.stage_key) db.eval_stage_log.push({id:logId++,cell_id:c.id,from_stage:c.stage_key,to_stage:c.stage_key,at});
      }
      if (todo.length) changed();
      return {changed:todo.map(c=>c.id),unchanged,excluded,at};
    },
  };
}
