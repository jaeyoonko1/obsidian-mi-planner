import { isMine } from '../today';
import { matchesKeys, searchKeys } from '../searchText';
import { isDateKey, isoWeek, todayInSeoul } from '../dates';
import { instant } from './parser';
import type { DateField, Env, Expr, Field, Query, Row, Sort, Value } from './index';

const normalize = (text: string) => text.normalize('NFC').toLowerCase();
const collator = new Intl.Collator('ko', { sensitivity: 'base' });
const keyOrder = new Intl.Collator('ko', { numeric: true });
const priority = { low: 1, normal: 2, high: 3 };
const status = { todo: 1, doing: 2, hold: 3, done: 4 };

function strings({ issue, projectId, projectName, ref }: Row, field: Field): string[] {
  switch (field) {
    case 'key': return [issue.id];
    case 'project': return projectId ? [projectId, projectName || projectId] : [''];
    case 'product': return ref?.productId ? [ref.productId, ref.productName || ref.productId] : [''];
    case 'labels': return issue.labels?.length ? issue.labels : [''];
    case 'text': return [[issue.id, issue.title, issue.assignee, issue.requester, ...(issue.labels ?? []),
      projectId, projectName, ref?.productId, ref?.productName, ref?.planId, ref?.planName,
      issue.step, ref?.stepName].filter(Boolean).join(' ')];
    default: return [issue[field] ?? ''];
  }
}

type Test = Extract<Expr, {kind: 'test'}>;
type Predicate = (row: Row) => boolean;

function dateTest(field: DateField, op: Test['op'], value: Value, env: Env): Predicate {
  let target: number;
  let day = field === 'due';
  if ('literal' in value) {
    if (value.literal === '') return row => !row.issue[field];
    day ||= isDateKey(value.literal);
    target = day ? Date.parse(value.literal) : instant(value.literal);
  } else {
    const today = todayInSeoul(env.nowMs);
    if (value.fn === 'startOfWeek') {
      const monday = isoWeek(today).monday;
      target = Date.parse(day ? monday : monday + 'T00:00:00+09:00');
    } else target = day ? Date.parse(today) : env.nowMs;
  }
  return row => {
    const raw = row.issue[field];
    if (!raw) return false;
    let actual = field === 'due' ? (isDateKey(raw) ? Date.parse(raw) : NaN) : instant(raw);
    if (!Number.isFinite(actual)) return false;
    if (day && field !== 'due') actual = Date.parse(todayInSeoul(actual));
    switch (op) {
      case '<': return actual < target;
      case '>': return actual > target;
      case '<=': return actual <= target;
      case '>=': return actual >= target;
      default: return actual === target;
    }
  };
}

function predicate(expr: Expr, env: Env): Predicate {
  if (expr.kind === 'not') {
    const child = predicate(expr.child, env);
    return row => !child(row);
  }
  if (expr.kind !== 'test') {
    const left = predicate(expr.left, env), right = predicate(expr.right, env);
    return expr.kind === 'and' ? row => left(row) && right(row) : row => left(row) || right(row);
  }
  const { field, op, values } = expr;
  if (field === 'due' || field === 'created' || field === 'updated') {
    const tests = values.map(value => dateTest(field, op, value, env));
    return row => tests.some(test => test(row)) !== (op === '!=');
  }
  const targets = values.map(value => {
    if ('literal' in value) return normalize(op === '~' ? value.literal : value.literal.trim());
    if (!(env.me ?? '').trim()) throw new Error('내 이름이 비어 있어요. 설정에서 이름을 입력하세요.');
    return normalize((env.me ?? '').trim());
  });
  if (field === 'assignee' && op !== '~' && targets.length === 1 && targets[0] && targets[0] === normalize((env.me ?? '').trim()))
    return row => isMine(row.issue.assignee,env.me) !== (op === '!=');
  const set = new Set(targets);
  if (op === '~' && field === 'text') {
    const compact = targets[0].replace(/\s/g,'');
    return row => normalize(strings(row,field)[0]).includes(targets[0]) ||
      matchesKeys(searchKeys(row.issue.title),compact);
  }
  if (op === '~') return row => strings(row, field).some(text => normalize(text).includes(targets[0]));
  // An ID in a saved selection must not become a name match, even after its original disappears.
  const id = field === 'project' ? /^t-\d{4,}$/ : field === 'product' ? /^p-[0-9a-hjkmnp-tv-z]{6}$/ : null;
  return row => strings(row, field).some((text, i) => {
    const key = normalize(text.trim());
    return !(i === 1 && id?.test(key)) && set.has(key);
  }) !== (op === '!=');
}

function sortKey(row: Row, field: Sort['field']): string | number | null {
  const { issue, projectName, ref } = row;
  switch (field) {
    case 'status': return status[issue.status];
    case 'priority': return priority[issue.priority];
    case 'project': return projectName || row.projectId || null;
    case 'product': return ref?.productName || ref?.productId || null;
    case 'key': return issue.id;
    case 'due': return isDateKey(issue.due) ? issue.due : null;
    case 'created': case 'updated': {
      const time = instant(issue[field] ?? '');
      return Number.isFinite(time) ? time : null;
    }
    default: return issue[field]?.trim() || null;
  }
}

export function runQuery(rows: readonly Row[], query: Query, env: Env): Row[] {
  const selected = query.where ? rows.filter(predicate(query.where, env)) : [...rows];
  const { order } = query;
  const byKey = (a: Row, b: Row) => keyOrder.compare(a.issue.id, b.issue.id);
  if (!order.length) return selected.sort(byKey);
  const keyed = selected.map(row => ({ row, keys: order.map(s => sortKey(row, s.field)) }));
  keyed.sort((a, b) => {
    for (let i = 0; i < order.length; i++) {
      const x = a.keys[i], y = b.keys[i];
      if (x === y) continue;
      if (x === null || y === null) return x === null ? 1 : -1;
      const cmp = typeof x === 'number' && typeof y === 'number' ? x - y :
        (order[i].field === 'key' ? keyOrder : collator).compare(String(x), String(y));
      if (cmp) return order[i].dir === 'desc' ? -cmp : cmp;
    }
    return byKey(a.row, b.row);
  });
  return keyed.map(item => item.row);
}
