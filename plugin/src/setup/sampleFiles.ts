import { GUIDE, SCHEMA, updateGuide, vaultSchema } from '../core/vaultGuide';
import { DEFINITIONS_PATH } from '../core/structure/definitions';
import type { Data, Write } from '../contract';
import { addDays, todayInSeoul } from '../core/dates';
import { SAMPLE_CLEANUP } from '../data/store';
import { nextSequentialId, nextRandomId } from '../core/ids';
import { nextIssueId, usableIds, idsPath } from '../data/stateFiles';
import { sha256 } from '../core/hash';

type Sample = typeof import('mi:sample').default;
const chart = 'MI/첨부/w03-edge-compare.png';
const sampleKey = 'sampleFiles';
const shiftKey = 'sampleShift';
// The sample was written as if today were this date. Move it to the day it is added, so nothing starts out overdue.
const SAMPLE_TODAY = '2026-12-15';
const day = (date: string) => Date.parse(date) / 86_400_000;

function shift(text: string, days: number): string {
  if (!days) return text;
  return text.replace(/\b20\d\d-\d\d-\d\d(?!\d)/g, date => addDays(date, days))
    .replace(/\b12\/\d\d\b/g, date => {
      const [, month, dom] = addDays('2026-' + date.replace('/', '-'), days).split('-');
      return Number(month) + '/' + Number(dom);
    });
}

const imageBytes = (sample: Sample) => Uint8Array.from(atob(sample.image), char => char.charCodeAt(0));

function parents(paths: string[]) {
  const result = new Set<string>();
  for (const path of paths) {
    const parts = path.split('/');
    for (let i=2; i<parts.length && !parts[i-1].startsWith('.'); i++) result.add(parts.slice(0,i).join('/'));
  }
  return [...result].sort((a,b)=>b.length-a.length);
}

const idKey = 'sampleIds';
const itemId = /\b(?:[NT]-\d{4,}|(?:P|PL|S)-[0-9A-HJKMNP-TV-Z]{6})\b/g;

async function freeIds(data:Data, sample:Sample) {
  const bundled = new Set<string>();
  for (const [path,text] of Object.entries(sample.files)) {
    const id = /^mi_id:\s*["']?([A-Z]+-[A-Z0-9]+)/m.exec(text)?.[1];
    if (id) bundled.add(id);
    if (path.endsWith('.steps.tsv')) for (const match of text.matchAll(/^S-[A-Z0-9]{6}(?=\t)/gm)) bundled.add(match[0]);
  }
  const used = new Set([...(data.notes?.keys() ?? []), ...(data.issues?.keys() ?? [])]);
  for (const plan of data.plans?.values() ?? []) {
    used.add(plan.id);
    used.add(plan.productId);
    for (const step of await data.steps(plan.id)) used.add(step.id);
  }
  const counters = JSON.parse(await data.read(idsPath) ?? '{}');
  const reserved = new Set([...used,...bundled]);
  const replacements:Record<string,string> = {};
  for (const id of bundled) {
    const prefix = id.split('-')[0];
    if (!used.has(id) && !(prefix === 'T' && await data.read('MI/이슈/'+id+'.md') !== null)) continue;
    const next = prefix === 'N' ? nextSequentialId('N',counters.N ?? 0,usableIds(reserved)).id
      : prefix === 'T' ? (await nextIssueId(data,counters.T ?? 0,reserved)).id
      : nextRandomId(prefix as 'PL'|'P'|'S',candidate=>reserved.has(candidate));
    replacements[id] = next;
    reserved.add(next);
  }
  return replacements;
}

async function contents(data:Data, sample:Sample) {
  const defs = JSON.parse(await data.read(DEFINITIONS_PATH) ?? '{}');
  const saved = data.state<number>(shiftKey, 0);
  const days = Number.isInteger(saved) ? saved : 0;
  const ids = data.state<Record<string,string>>(idKey, {});
  // State is user-editable. A replacement must never supply a path or change the ID family.
  const rewrite = (text:string) => text.replace(itemId, id => {
    const value = ids?.[id];
    return typeof value === 'string' && value.match(itemId)?.[0] === value &&
      value.split('-')[0] === id.split('-')[0] ? value : id;
  });
  const files = Object.fromEntries(Object.entries(sample.files).map(([path, text]) => [
    rewrite(path).replace(/\d{4}\/(\d{4}-\d\d-\d\d)(?=\.md$)/, (_, date: string) => {
      const moved = addDays(date, days);
      return moved.slice(0, 4) + '/' + moved;
    }), shift(rewrite(text), days)]));
  return {...files, [GUIDE]:updateGuide(null,defs), [SCHEMA]:JSON.stringify(vaultSchema(defs))};
}

export async function insertSample(data: Data, sample: Sample, today = todayInSeoul()): Promise<number> {
  const created = data.state<Record<string,string>>(sampleKey, {});
  if (!Object.keys(created).length) {
    await data.remember(shiftKey, day(today) - day(SAMPLE_TODAY));
    await data.remember(idKey,await freeIds(data,sample));
  }
  const files: Record<string,string> = await contents(data,sample);
  const pending = await Promise.all(Object.entries(files).map(async ([path, text]): Promise<Write | null> =>
    await data.read(path) === null ? { path, text, expected: null } : null));
  // A Plan is read as soon as it appears, and looks for its Steps.
  const steps = (path: string) => Number(path.endsWith('.tsv'));
  const writes = pending.filter((entry): entry is Write => entry !== null).sort((a,b) => steps(b.path)-steps(a.path));
  const missing = parents([...writes.map(w=>w.path),chart]).filter(path=>!data.tree?.kind(path));
  function trackFolders() {
    for (const path of missing) if (data.tree?.kind(path)==='folder') created[path] = 'folder';
  }
  if (writes.length) {
    await data.commit('합성 샘플 추가', writes);
    for (const {path} of writes) created[path] = sha256(files[path]);
    trackFolders();
    await data.remember(sampleKey, created);
  }
  const addChart = !data.resource(chart);
  if (addChart) {
    const bytes = imageBytes(sample);
    const path = await data.attach(new Blob([bytes], { type: 'image/png' }), 'w03-edge-compare.png');
    created[path] = sha256(bytes);
    trackFolders();
    await data.remember(sampleKey, created);
  }
  return writes.length + Number(addChart);
}

export function usedSample(data: Data): boolean {
  return data.state(sampleKey, null) !== null;
}

async function removal(data: Data, sample: Sample) {
  const created = data.state<Record<string,string>>(sampleKey, {});
  if (!created || !Object.keys(created).length) return;
  const writes: Write[] = [];
  // Never accept arbitrary paths or hashes from a vault's editable state file.
  const files = await contents(data,sample);
  for (const [path, text] of Object.entries(files)) {
    const expected = sha256(text);
    if (created[path] !== expected) continue;
    const current = await data.read(path);
    if (current !== null && sha256(current) === expected) writes.push({path, trash:true, expected});
  }
  const hash = sha256(imageBytes(sample));
  const image = created[chart] === hash && await data.attachmentMatches(chart, hash);
  return { created, files, writes, hash, image, count: writes.length + Number(image) };
}

export async function sampleCount(data: Data, sample: Sample): Promise<number> {
  return (await removal(data, sample))?.count ?? 0;
}

export async function clearSample(data: Data, sample: Sample, confirm?: (count: number) => Promise<boolean>, saved?: () => Promise<unknown>): Promise<number> {
  const counted = await removal(data, sample);
  if (!counted || !counted.count || (confirm && !await confirm(counted.count))) return 0;
  // A line typed just before, or while the question was open, makes that file the user's own.
  await saved?.();
  const plan = await removal(data, sample);
  if (!plan?.count) return 0;
  const { created, files, writes, hash } = plan;
  if (writes.length) {
    await data.commit(SAMPLE_CLEANUP, writes.sort((a,b) => Number(a.path.endsWith('.tsv'))-Number(b.path.endsWith('.tsv'))));
    const helpers = writes.map(w=>w.path).filter(p=>p===GUIDE || p===SCHEMA);
    if (helpers.length) await data.remember('removedSampleHelpers',helpers);
  }
  const image = plan.image && await data.trashUnchangedAttachment(chart, hash);
  let removed = 0;
  for (const path of parents([...Object.keys(files),chart])) {
    if (created[path]==='folder' && await data.trashEmptySampleFolder(path)) removed++;
  }
  await data.remember(sampleKey, {});
  return writes.length + Number(image) + removed;
}
