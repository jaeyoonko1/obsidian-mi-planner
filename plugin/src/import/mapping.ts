
import type { Step } from '../contract';
import { nextRandomId } from '../core/ids';
import { PLAN_COLUMNS } from '../core/plan/table';
import { fieldKeys, fields, type Columns, type Field } from './headers';
import { excelDate, type Sheet } from './xlsx';

export const stages = ['계획', '샘플 대기', '레시피 작성', '검증', 'PRP 연동', '안정'];
export type KindRule = 'method' | 'all-mi' | 'group-code';
export const defaultRule = (columns: Columns): KindRule => columns.method === undefined ? 'all-mi' : 'method';
export type Result = 'new' | 'changed' | 'same' | 'missing' | 'review';
type ImportRow = {
  row: number; product: string; plan: string; group: string; code: string; kind: 'proc' | 'mi';
  patch: Partial<Step>; problem?: string; unknownStage?: string; display?: string;
};
interface PreviewRow { result: Result; code: string; name: string; ppid?: string; detail: string; display?: string }
export const targetKey = (product: string, plan: string): string => JSON.stringify([product, plan]);

type Destination = { productName: string; plan: string };
export function importTargets(source: { product: string; plan: string }, plans: Iterable<Destination>, initial?: Destination) {
  const existing = new Map<string, string>();
  for (const plan of plans) if (plan.productName === source.product) {
    existing.set(targetKey(source.product, plan.plan), plan.plan);
  }
  const key = targetKey(source.product, source.plan);
  const preferred = initial?.productName === source.product ? targetKey(source.product, initial.plan) : key;
  return {
    existing, preferred: existing.has(preferred) ? preferred : 'new',
    suggestion: existing.has(key) && key !== preferred ? source.plan : '',
  };
}

function stageValue(value: string): string {
  if (!value || /^[1-6]$/.test(value)) return value;
  const index = stages.findIndex(stage => stage.toLowerCase() === value.normalize('NFC').toLowerCase());
  return index < 0 ? '' : String(index + 1);
}

export function mapRows(
  sheet: Sheet, headerIndex: number, columns: Columns, productDefault: string, rule: KindRule, choices: ReadonlyMap<string,string> = new Map(),
): ImportRow[] {
  const headers = sheet.rows[headerIndex] ?? [];
  const assigned = new Set(Object.values(columns));
  let product = productDefault, plan = '';
  let productError = false, planError = false;
  const parsed: ImportRow[] = [];
  for (let index = headerIndex + 1; index < sheet.rows.length; index++) {
    const cells = sheet.rows[index];
    // A broken cell matters only where a column was chosen for it.
    const errors = sheet.errors?.[index]?.filter(col => assigned.has(col)) ?? [];
    if (!errors.length && !cells.some(cell => cell.trim())) continue;
    const changes: string[] = [];
    const get = (field: Field) => {
      const col = columns[field] ?? -1;
      if (field === 'note') return cells[col] ?? '';
      const raw = (cells[col] ?? '').trim();
      if (field !== 'code' && field !== 'product' && field !== 'ppid' && field !== 'next_lot' && field !== 'tool') return raw;
      const displayed = sheet.display?.[index]?.[col] ?? raw;
      if (displayed !== raw) changes.push(fields[field] + ' ' + raw + ' → ' + displayed);
      return displayed;
    };
    const nextProduct = get('product');
    if (nextProduct && (productError || nextProduct !== product)) {
      product = nextProduct;
      plan = '';
      productError = planError = false;
    }
    if (errors.includes(columns.product ?? -1)) productError = true;
    const nextPlan = get('plan');
    if (nextPlan) {
      plan = nextPlan;
      planError = false;
    }
    if (errors.includes(columns.plan ?? -1)) planError = true;
    const group = get('group');
    const code = get('code');
    const kind = rule === 'all-mi' || (rule === 'method' ? get('method') : !code.endsWith('000')) ? 'mi' : 'proc';
    const patch: Partial<Step> = {};
    let problem = '', unknownStage = '';
    for (const field of fieldKeys) {
      if (columns[field] === undefined || field === 'product' || field === 'plan' || field === 'group' || field === 'code') continue;
      if (sheet.covered?.[index]?.has(columns[field]!)) continue;
      const raw = get(field);
      let value = raw;
      if (field === 'stage') {
        if (!raw) continue;
        value = stageValue(raw);
        if (!value) {
          unknownStage = raw;
          value = stageValue(choices.get(raw) ?? '');
          if (!value) continue;
        }
      }
      if (field === 'next_lot' && sheet.display?.[index]?.[columns[field]!] === undefined)
        value = excelDate(raw, sheet.date1904);
      if (raw && !value && (field === 'stage' || field === 'next_lot')) problem = fields[field] + ' 값을 확인하세요.';
      patch[field] = value;
    }
    const other = cells.flatMap((cell, col) => !assigned.has(col) && cell.trim()
      ? [(headers[col]?.trim() || (col + 1) + '열') + ': ' + (sheet.display?.[index]?.[col] ?? cell.trim())] : []).join('\n');
    if (other) {
      if (patch.note !== undefined) patch.note = [patch.note, other].filter(Boolean).join('\n');
      else patch.import_extra = other;
    }
    if (!code) problem = 'Step 코드가 비어 있어요.';
    if (!product || !(plan || sheet.name)) problem = '제품과 Plan을 확인하세요.';
    if (productError || planError) problem = '위 행의 제품이나 Plan을 읽을 수 없어요. 원본을 확인하세요.';
    if (errors.length) problem = (errors[0] + 1) + '열에 오류가 있거나 수식 결과가 없어요. Excel에서 확인하고 다시 저장하세요.';
    parsed.push({ row: sheet.rowNumbers[index] ?? index + 1, product, plan: plan || sheet.name, group, code, kind, patch,
      display: changes.join('\n'), unknownStage: unknownStage || undefined, problem: problem || undefined });
  }
  const seen = new Map<string, number>();
  for (const row of parsed) {
    if (row.problem) continue;
    const key = JSON.stringify([row.product, row.plan, row.code]);
    const previous = seen.get(key);
    if (previous !== undefined) row.problem = '같은 Step 코드가 ' + previous + '행에 있어요.';
    else seen.set(key, row.row);
  }
  return parsed;
}

export function blankStep(id: string, code: string, kind: 'mi' | 'proc'): Step {
  return { id, code, name: code, kind, method: '', tool_group: '', tool: '', ppid: '', stage: '',
    owner: '', next_lot: '', note: '' };
}

export function previewImport(incoming: readonly ImportRow[], existing: readonly Step[], options: { preserveOwner?: boolean; fallback?: string; estimate?: boolean } = {}) {
  const results: PreviewRow[] = [];
  const rows = new Map(existing.map(row => [row.id, { ...row }]));
  const byCode = new Map<string, Step>();
  const duplicated = new Set<string>();
  const zones = new Map<string, string[]>();
  const parent = new Map<string, string>();
  const groups = new Map<string, string>();
  const reserved = new Set([...existing, ...incoming].map(row => row.code));
  const ambiguous = new Set<string>();
  function registerGroup(key: string, id: string) {
    if (groups.has(key) && groups.get(key) !== id) ambiguous.add(key);
    groups.set(key, id);
  }
  zones.set('', []);
  let zone = '';
  for (const row of rows.values()) {
    if (byCode.has(row.code)) duplicated.add(row.code);
    byCode.set(row.code, row);
    if (row.kind === 'proc') {
      zone = row.id;
      zones.set(zone, []);
      registerGroup(row.name, zone);
      registerGroup(row.code, zone);
    } else {
      zones.get(zone)!.push(row.id);
      parent.set(row.id, zone);
    }
  }

  const seen = new Set<string>();
  let affected = 0;
  let active = '';
  const before = new Map([...zones].map(([id,ids])=>[id,ids.length]));
  const touched = new Set<string>();
  const estimated = new Set<string>();
  const awaitingGroup: {id:string; result:number}[] = [];
  let fallback = options.fallback ? byCode.get(options.fallback) : undefined;
  if (fallback?.kind !== 'proc') fallback = undefined;
  const numeric = (code:string) => /^\d+$/.test(code) && Number.isSafeInteger(Number(code)) ? Number(code) : NaN;
  const anchors = existing.map(row=>numeric(row.code));
  const sorted = anchors.every((n,i)=>Number.isFinite(n) && (!i || n>anchors[i-1]));
  function estimate(code:string) {
    if (active) return active;
    const n = numeric(code);
    if (!sorted || !Number.isFinite(n)) return '';
    let lo = 0, hi = anchors.length;
    while (lo<hi) {
      const mid = (lo+hi) >>> 1;
      if (anchors[mid]<n) lo=mid+1;
      else hi=mid;
    }
    const prev = existing[lo-1];
    return prev && (prev.kind==='proc' ? prev.id : parent.get(prev.id)) || '';
  }
  const label = (id:string) => {
    const group = rows.get(id);
    return group ? [...new Set([group.code,group.name].filter(Boolean))].join(' ') : '미분류';
  };
  let noGroup = 0, noStage = 0, unknown = 0;
  for (const input of incoming) {
    const { code, kind, group, patch } = input;
    const current = byCode.get(code);
    if (current) seen.add(code);
    const problem = input.problem || (duplicated.has(code) ? '기존 Plan에 같은 코드가 여러 개 있어요.' : '')
      || (kind === 'mi' && group && (ambiguous.has(group) || (!groups.has(group) && reserved.has(group)))
        ? '공정 묶음 이름이나 코드가 겹쳐요. 원본에서 묶음을 확인하세요.' : '')
      || (current && current.kind !== kind ? '기존 행과 공정/MI 구분이 달라요. 열 지정에서 구분을 확인하세요.' : '');
    if (problem) {
      results.push({ result: 'review', code, name: patch.name || current?.name || '', ppid:patch.ppid ?? current?.ppid,
        display:input.display, detail: input.row + '행 · ' + problem });
      continue;
    }
    const id = current?.id ?? nextRandomId('S', candidate => rows.has(candidate));
    const row: Step = { ...(current ?? blankStep(id, code, kind)), ...patch, id, kind, code };
    if (input.unknownStage && !patch.stage) {
      const line = '셋업: ' + input.unknownStage;
      if (!row.note.split('\n').includes(line)) row.note = [row.note, line].filter(Boolean).join('\n');
    }
    if (current && options.preserveOwner) row.owner = current.owner;
    if (!current && kind === 'proc' && !row.name) row.name = group || code;
    delete row.stale;
    const differences: string[] = [];
    if (current) {
      for (const key of new Set([...Object.keys(current), ...Object.keys(row)])) {
        const before = current[key] || '', after = row[key] || '';
        if (before === after) continue;
        differences.push(key === 'stale' ? '파일에 없음 표시 해제'
          : (fields[key as Field] ?? (key === 'import_extra' ? '기타 열' : key)) + ' ' + (before || '—') + ' → ' + (after || '—'));
      }
    }
    let placement = '';
    if (kind === 'proc') {
      active = id;
      if (!zones.has(id)) zones.set(id, []);
      for (const key of [row.name, row.code, group]) if (key) registerGroup(key, id);
    } else {
      let destination = group ? groups.get(group) : undefined;
      if (group && destination === undefined) {
        destination = nextRandomId('S', candidate => rows.has(candidate));
        rows.set(destination, blankStep(destination, group, 'proc'));
        zones.set(destination, []);
        groups.set(group, destination);
        affected++;
        results.push({ result: 'new', code: group, name: group, detail: '새 공정 묶음' });
      }
      if (current && !group) destination = parent.get(id);
      if (!current && !group) {
        unknown++;
        destination = options.estimate ? estimate(code) : fallback?.id;
        if (options.fallback && !destination) awaitingGroup.push({id,result:results.length});
        if (options.estimate && destination) estimated.add(id);
      }
      destination ??= '';
      if (!current) {
        const reason = group ? '열' : !destination ? '없음' : options.estimate ? '추정' : '직접 선택';
        placement = label(destination) + ' · ' + reason;
      }
      if (!destination) noGroup++;
      if (!row.stage) noStage++;
      touched.add(destination);
      if (current) touched.add(parent.get(id)!);
      const usedGroup = rows.get(destination);
      if (usedGroup) seen.add(usedGroup.code);
      if (current && parent.get(id) !== destination) differences.push('공정 묶음 변경');
      if (!current || parent.get(id) !== destination) {
        zones.get(destination)!.push(id);
        parent.set(id, destination);
      }
    }
    rows.set(id, row);
    if (options.fallback && !fallback) {
      const header = rows.get(groups.get(options.fallback) ?? '');
      if (header?.code === options.fallback) fallback = header;
    }
    if (!current && (patch.stage || input.unknownStage)) {
      placement += patch.stage ? ' · 셋업 ' + stages[Number(patch.stage) - 1] : ' · 메모에 셋업 보존';
    }
    const result = !current ? 'new' : differences.length ? 'changed' : 'same';
    if (result !== 'same') affected++;
    results.push({ result, code, name: row.name, ppid:row.ppid, display:input.display,
      detail: placement || differences.join('\n') || (current ? '' : '새 행') });
  }
  // A new sheet can define the chosen group after its first unassigned rows.
  if (fallback && awaitingGroup.length) {
    const destination = fallback.id;
    const ids = awaitingGroup.map(item=>item.id);
    zones.set(destination,ids.concat(zones.get(destination)!));
    for (const {id,result} of awaitingGroup) {
      parent.set(id,destination);
      results[result].detail = label(destination) + ' · 직접 선택';
    }
    noGroup -= ids.length;
    if (!noGroup && !before.get('')) touched.delete('');
    touched.add(destination);
    seen.add(fallback.code);
  }
  // If every source row failed validation, absence cannot be inferred from the input.
  if (results.some(row => row.result !== 'review')) {
    for (const row of existing) {
      if (seen.has(row.code)) continue;
      if (row.stale !== 'true') affected++;
      rows.get(row.id)!.stale = 'true';
      results.push({ result: 'missing', code: row.code, name: row.name, ppid:row.ppid, detail: '기존 행을 유지해요.' });
    }
  }
  const destinations: { label:string; before:number; after:number }[] = [];
  const ordered = [...zones].flatMap(([groupId, ids]) => {
    const members = ids.filter(id => parent.get(id) === groupId).map(id => rows.get(id)!);
    if (touched.has(groupId)) destinations.push({label:label(groupId),before:before.get(groupId) ?? 0,after:members.length});
    if (!groupId) return members;
    const header = rows.get(groupId)!;
    return insertByNumber([header,...members.filter(row=>!estimated.has(row.id))],members.filter(row=>estimated.has(row.id)));
  });
  const counts = { new: 0, changed: 0, same: 0, missing: 0, review: 0 };
  for (const item of results) counts[item.result]++;
  const choices = ordered.filter(row=>row.kind==='proc' && !duplicated.has(row.code))
    .map(row=>({code:row.code,label:label(row.id)}));
  const unmatched = [...new Set(incoming.flatMap(row => row.unknownStage ? [row.unknownStage] : []))];
  return { rows: ordered, unmatched, results, counts, affected, changed: affected > 0, destinations, choices, noGroup, noStage, unknown };
}

// Preserve the existing order. Only a strictly increasing numeric sequence is a safe anchor.
function insertByNumber(existing: Step[], additions: Step[]): Step[] {
  if (!additions.length) return existing;
  const number = (row: Step) => /^\d+$/.test(row.code) && Number.isSafeInteger(Number(row.code)) ? Number(row.code) : NaN;
  const anchors = existing.map(number);
  if (!anchors.length || anchors.some((n,i) => !Number.isFinite(n) || (i > 0 && n <= anchors[i-1]))) return existing.concat(additions);
  const known = new Set(anchors);
  const sorted: Step[] = [], tail: Step[] = [];
  for (const row of additions) {
    const n = number(row);
    (n > anchors[0] && !known.has(n) ? sorted : tail).push(row);
  }
  sorted.sort((a,b) => number(a) - number(b));
  const result: Step[] = [];
  let i = 0;
  for (const [index,row] of existing.entries()) {
    while (i < sorted.length && number(sorted[i]) < anchors[index]) result.push(sorted[i++]);
    result.push(row);
  }
  return result.concat(sorted.slice(i), tail);
}

export function importColumns(rows: readonly Step[], existing: readonly string[]): string[] {
  return [...new Set([...PLAN_COLUMNS, ...existing, ...rows.flatMap(row => Object.keys(row))])];
}
