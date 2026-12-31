import { isDeepStrictEqual } from 'node:util';
import { fieldList, levelList, DEFINITIONS_PATH } from '../core/structure/definitions';
import { iconStatePath, treePath } from '../core/noteTree';
import { nextSequentialId } from '../core/ids';
import type { Data, RecordFields } from '../contract';

export const idsPath = 'MI/.mi/ids.json';
export const stateFiles = new Set([idsPath, iconStatePath, treePath, DEFINITIONS_PATH]);

const object = (v:unknown):v is RecordFields => !!v && typeof v === 'object' && !Array.isArray(v);
const strings = (v:unknown) => Array.isArray(v) && v.every(item => typeof item === 'string');
const sequence = (v:unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v < Number.MAX_SAFE_INTEGER;

export function* usableIds(ids:Iterable<string>) {
  for (const id of ids) if (sequence(Number(id.slice(2)))) yield id;
}

// Staged actions can clone the issue map, but share the vault's journals.
export const issueFileExists = new WeakMap<Data['journals'],(path:string)=>Promise<boolean>>();
export async function nextIssueId(data:Data, saved:number, existing:Iterable<string> = data.issues.keys()) {
  const exists = issueFileExists.get(data.journals);
  let next = nextSequentialId('T',saved,usableIds(existing));
  for (;;) {
    const path = 'MI/이슈/'+next.id+'.md';
    if (!(exists ? await exists(path) : await data.read(path) !== null)) return next;
    next = nextSequentialId('T',next.sequence,[]);
  }
}

export function jsonText(value:unknown, before:string|null, indent = 0):string {
  const eol = before?.match(/\r\n?|\n/)?.[0];
  const text = JSON.stringify(value,null,eol ? 2 : indent);
  return eol ? text.replace(/\n/g,eol) + (/[\n\r]$/.test(before!) ? eol : '') : text;
}

// Return a replacement only for damaged files. Keep unrecognized settings intact.
export function repairState(path:string, text:string, ids:()=>Iterable<string>, settings?:(raw:RecordFields)=>object) {
  let parsed:unknown;
  try { parsed = JSON.parse(text); }
  catch (error) { if (!(error instanceof SyntaxError)) throw error; }
  const values = object(parsed) ? {...parsed} : {};
  const check = (key:string, valid:(item:unknown)=>boolean) => {
    if (Object.prototype.hasOwnProperty.call(values,key) && !valid(values[key])) delete values[key];
  };
  if (settings) {
    const normalized = settings(values);
    if (object(parsed) && Object.entries(normalized).every(([key,value]) =>
      !Object.prototype.hasOwnProperty.call(values,key) || isDeepStrictEqual(values[key],value))) return;
    return {...values,...normalized};
  }
  if (path === idsPath) {
    for (const key of ['T','N']) check(key,sequence);
    if (isDeepStrictEqual(parsed,values)) return;
    const counters = {T:Number(values.T ?? 0),N:Number(values.N ?? 0)};
    for (const id of ids()) {
      const match = /^(T|N)-(\d{4,})$/.exec(id);
      if (!match || !sequence(Number(match[2]))) continue;
      const key = match[1] as 'T'|'N';
      counters[key] = Math.max(counters[key],Number(match[2]));
    }
    return {...values,...counters};
  }
  if (path === iconStatePath) {
    for (const key of ['navigationOpen','autoPageFolders','issueColumns','removedSampleHelpers']) check(key,strings);
    for (const key of ['calendarWeekends','shortcuts','quickAddRemember']) check(key,v=>typeof v==='boolean');
    for (const key of ['structureBoards','structureView','quickAddDefaults','journalMonths','pageRootTitles','archivePaths']) check(key,object);
    check('todayScope',v=>object(v) && ['all','marked'].every(k=>!(k in v) || typeof v[k]==='boolean'));
  } else if (path === treePath) {
    for (const key of Object.keys(values)) check(key,Number.isFinite);
  } else if (path === DEFINITIONS_PATH) {
    for (const key of ['levels','fields','groupBy','locations']) check(key,Array.isArray);
    if (Array.isArray(values.levels)) values.levels = values.levels.filter(row=>levelList([row],[]).length);
    if (Array.isArray(values.fields)) values.fields = values.fields.filter(row=>fieldList([row]).length && (row.options===undefined || strings(row.options)));
    if (Array.isArray(values.groupBy)) values.groupBy = values.groupBy.filter(v=>typeof v==='string');
    if (Array.isArray(values.locations)) values.locations = values.locations.filter(v=>object(v) && object(v.when) && typeof v.path==='string' && Number.isFinite(v.priority));
  }
  return isDeepStrictEqual(parsed,values) ? undefined : values;
}
