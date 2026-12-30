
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
  patch: Partial<Step>; problem?: string;
};
interface PreviewRow { result: Result; code: string; name: string; detail: string }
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
  const index = stages.indexOf(value);
  return index < 0 ? '' : String(index + 1);
}

export function mapRows(
  sheet: Sheet, headerIndex: number, columns: Columns, productDefault: string, rule: KindRule,
): ImportRow[] {
  const headers = sheet.rows[headerIndex] ?? [];
  const extras = headers.flatMap((header, index) => header.trim() && !Object.values(columns).includes(index)
    ? [{ header: header.trim(), index }] : []);
  let product = productDefault, plan = '', group = '';
  const parsed: ImportRow[] = [];
  for (let index = headerIndex + 1; index < sheet.rows.length; index++) {
    const cells = sheet.rows[index];
    if (!cells.some(cell => cell.trim())) continue;
    const get = (field: Field) => (cells[columns[field] ?? -1] ?? '').trim();
    const nextProduct = get('product');
    if (nextProduct && nextProduct !== product) {
      product = nextProduct;
      plan = '';
      group = '';
    }
    const nextPlan = get('plan');
    if (nextPlan && nextPlan !== plan) {
      plan = nextPlan;
      group = '';
    }
    group = get('group') || group;
    const code = get('code');
    const kind = rule === 'all-mi' || (rule === 'method' ? get('method') : !code.endsWith('000')) ? 'mi' : 'proc';
    const patch: Partial<Step> = {};
    let problem = '';
    for (const field of fieldKeys) {
      if (columns[field] === undefined || field === 'product' || field === 'plan' || field === 'group' || field === 'code') continue;
      const raw = get(field);
      let value = raw;
      if (field === 'stage') value = stageValue(raw);
      if (field === 'next_lot') value = excelDate(raw, sheet.date1904);
      if (raw && !value && (field === 'stage' || field === 'next_lot')) problem = fields[field] + ' 값을 확인하세요.';
      patch[field] = value;
    }
    if (extras.length) {
      const other = extras.flatMap(({ header, index: col }) => cells[col]?.trim() ? [header + ': ' + cells[col].trim()] : []).join('\n');
      if (columns.note !== undefined) patch.note = [patch.note, other].filter(Boolean).join('\n');
      else if (other) patch.import_extra = other;
    }
    if (!code) problem = 'Step 코드가 비어 있어요.';
    if (!product || !(plan || sheet.name)) problem = '제품과 Plan을 확인하세요.';
    parsed.push({ row: sheet.rowNumbers[index] ?? index + 1, product, plan: plan || sheet.name, group, code, kind, patch, problem: problem || undefined });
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

function blankStep(id: string, code: string, kind: 'mi' | 'proc'): Step {
  return { id, code, name: code, kind, method: '', tool_group: '', tool: '', ppid: '', stage: '',
    owner: '', next_lot: '', note: '' };
}

export function previewImport(incoming: readonly ImportRow[], existing: readonly Step[], options: { preserveOwner?: boolean } = {}) {
  const results: PreviewRow[] = [];
  const rows = new Map(existing.map(row => [row.id, { ...row }]));
  const byCode = new Map<string, Step>();
  const duplicated = new Set<string>();
  const zones = new Map<string, string[]>();
  const parent = new Map<string, string>();
  const groups = new Map<string, string>();
  zones.set('', []);
  let zone = '';
  for (const row of rows.values()) {
    if (byCode.has(row.code)) duplicated.add(row.code);
    byCode.set(row.code, row);
    if (row.kind === 'proc') {
      zone = row.id;
      zones.set(zone, []);
      groups.set(row.name, zone);
      groups.set(row.code, zone);
    } else {
      zones.get(zone)!.push(row.id);
      parent.set(row.id, zone);
    }
  }

  const seen = new Set<string>();
  let affected = 0;
  let active = '';
  const unplaced = new Set<string>();
  for (const input of incoming) {
    const { code, kind, group, patch } = input;
    const current = byCode.get(code);
    if (current) seen.add(code);
    const problem = input.problem || (duplicated.has(code) ? '기존 Plan에 같은 코드가 여러 개 있어요.' : '')
      || (current && current.kind !== kind ? '기존 행과 공정/MI 구분이 달라요. 열 지정에서 구분을 확인하세요.' : '');
    if (problem) {
      results.push({ result: 'review', code, name: patch.name || current?.name || '', detail: input.row + '행 · ' + problem });
      continue;
    }
    const id = current?.id ?? nextRandomId('S', candidate => rows.has(candidate));
    const row: Step = { ...(current ?? blankStep(id, code, kind)), ...patch, id, kind, code };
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
    if (kind === 'proc') {
      active = id;
      if (!zones.has(id)) zones.set(id, []);
      for (const key of [row.name, row.code, group]) if (key) groups.set(key, id);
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
      // A partial sheet need not repeat the process headers from the Plan.
      if (!current && !group && !active && existing.length) unplaced.add(id);
      destination ??= active || parent.get(id) || '';
      if (group && !groups.has(group)) groups.set(group, destination);
      const usedGroup = rows.get(destination);
      if (usedGroup) seen.add(usedGroup.code);
      if (current && parent.get(id) !== destination) differences.push('공정 묶음 변경');
      if (!current || parent.get(id) !== destination) {
        zones.get(destination)!.push(id);
        parent.set(id, destination);
      }
    }
    rows.set(id, row);
    const result = !current ? 'new' : differences.length ? 'changed' : 'same';
    if (result !== 'same') affected++;
    results.push({ result, code, name: row.name, detail: differences.join('\n') || (current ? '' : '새 행') });
  }
  // If every source row failed validation, absence cannot be inferred from the input.
  if (results.some(row => row.result !== 'review')) {
    for (const row of existing) {
      if (seen.has(row.code)) continue;
      if (row.stale !== 'true') affected++;
      rows.get(row.id)!.stale = 'true';
      results.push({ result: 'missing', code: row.code, name: row.name, detail: '기존 행을 유지해요.' });
    }
  }
  const grouped = [...zones].flatMap(([groupId, ids]) => {
    const members = ids.filter(id => !unplaced.has(id) && parent.get(id) === groupId).map(id => rows.get(id)!);
    return groupId ? [rows.get(groupId)!, ...members] : members;
  });
  const ordered = insertByNumber(grouped, [...unplaced].map(id => rows.get(id)!));
  const counts = { new: 0, changed: 0, same: 0, missing: 0, review: 0 };
  for (const item of results) counts[item.result]++;
  return { rows: ordered, results, counts, affected, changed: affected > 0 };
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
