import { jsonText } from './stateFiles';
import type { Data, Plan } from '../contract';
import { parseFilters, serializeFilters, type FilterFile, type Row, type Snapshot, type StepRef } from '../core/query';
import { resolveRows } from '../core/query/rows';

type Index = {
  plans: Map<string, Plan>;
  steps?: Promise<Map<string, StepRef>>;
  rows: Map<string, Row>;
};

const indexes = new WeakMap<Data, Index>();

function indexFor(data: Data): Index {
  let index = indexes.get(data);
  if (index) return index;
  const state: Index = { plans: new Map(), rows: new Map() };
  indexes.set(data, state);
  // One listener for the workspace lifetime, independent of the number of views.
  data.subscribe(path => {
    if (!path || path.endsWith('.steps.tsv') || [...state.plans.values()].some(plan => plan.path === path)) {
      state.steps = undefined;
      state.rows.clear();
    }
  });
  return state;
}

async function readRefs(data: Data, plans: Plan[]): Promise<Map<string, StepRef>> {
  const refs = new Map<string, StepRef>();
  const seen = new Set<string>();
  const lists = await Promise.all(plans.map(plan => data.steps(plan.id)));
  lists.forEach((steps, i) => {
    const { id: planId, plan: planName, productId, productName } = plans[i];
    for (const step of steps) {
      if (!step.id) continue;
      if (seen.has(step.id)) {
        refs.delete(step.id);
        continue;
      }
      seen.add(step.id);
      if (step.kind === 'mi') refs.set(step.id, { productId, productName, planId, planName, stepName: step.name });
    }
  });
  return refs;
}

function changed(data: Data, index: Index): boolean {
  if (index.plans.size !== data.plans.size) return true;
  for (const [id, plan] of data.plans) if (index.plans.get(id) !== plan) return true;
  return false;
}

function refreshRows(data: Data, index: Index, refs: Map<string, StepRef>): Row[] {
  const issues = [...data.issues.values()];
  const { rows } = index;
  if (rows.size) {
    const dirty = new Set<string>();
    for (const [id, row] of rows) if (row.issue !== data.issues.get(id)) dirty.add(id);
    for (const issue of issues) if (!rows.has(issue.id)) dirty.add(issue.id);
    if (dirty.size) {
      const children = new Map<string, string[]>();
      for (const { id, parent } of issues) {
        if (!parent) continue;
        if (!children.has(parent)) children.set(parent, []);
        children.get(parent)!.push(id);
      }
      // A Set iterator visits newly added descendants once, even on a cycle.
      for (const id of dirty) {
        rows.delete(id);
        for (const child of children.get(id) ?? []) dirty.add(child);
      }
    } else return issues.map(issue => rows.get(issue.id)!);
  }
  return resolveRows(issues, refs, rows);
}

export async function loadRows(data: Data): Promise<Row[]> {
  const index = indexFor(data);
  for (;;) {
    if (!index.steps || changed(data, index)) {
      index.plans = new Map(data.plans);
      index.rows.clear();
      index.steps = readRefs(data, [...index.plans.values()]);
    }
    const pending = index.steps;
    let refs: Map<string, StepRef>;
    try { refs = await pending; }
    catch (error) {
      if (pending !== index.steps || changed(data, index)) continue;
      index.steps = undefined;
      throw error;
    }
    if (pending === index.steps && !changed(data, index)) return refreshRows(data, index, refs);
  }
}

const FILTERS = 'MI/.mi/issue-filters.json';

function snapshot(raw: string | null): Snapshot<FilterFile> {
  const result = parseFilters(raw);
  if (!result.ok) throw new Error(result.error.message);
  return { value: { ...JSON.parse(raw ?? '{}'), ...result.value }, raw };
}

export async function loadFilters(data: Data): Promise<Snapshot<FilterFile>> {
  return snapshot(await data.read(FILTERS));
}

export async function saveFilters(data: Data, base: Snapshot<FilterFile>, next: FilterFile): Promise<Snapshot<FilterFile>> {
  const previous = snapshot(base.raw);
  const result = serializeFilters(next);
  if (!result.ok) throw new Error(result.error.message);
  const text = base.raw === null ? result.value : jsonText({...previous.value,...JSON.parse(result.value)},base.raw,2);
  const saved = snapshot(text);
  await data.commit('이슈 필터 저장', [{ path: FILTERS, text, expected: base.raw }]);
  return saved;
}
