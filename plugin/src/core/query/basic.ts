import { isDateKey } from '../dates';
import type { Basic, DateField, Expr, Facet, Query, Result, Sort } from './index';
import { dates, facets, formatQuery, parseQuery } from './parser';

export function fromBasic(basic: Basic, order: readonly Sort[] = []): Result<Query> {
  let where: Expr | null = null;
  function add(test: Expr) {
    where = where ? { kind: 'and', left: where, right: test } : test;
  }
  for (const field of facets) {
    const values = basic[field];
    if (values?.length) add({ kind: 'test', field, op: 'IN', values: values.map(literal => ({ literal })) });
  }
  for (const field of dates) {
    const { from, to } = basic[field] ?? {};
    if ((from && !isDateKey(from)) || (to && !isDateKey(to)) || (from && to && from > to)) {
      return { ok: false, error: { offset: 0, length: 0, message: '기간이 올바르지 않아요. 시작일과 종료일을 확인하세요.' } };
    }
    if (from) add({ kind: 'test', field, op: '>=', values: [{ literal: from }] });
    if (to) add({ kind: 'test', field, op: '<=', values: [{ literal: to }] });
  }
  if (basic.text) add({ kind: 'test', field: 'text', op: '~', values: [{ literal: basic.text }] });
  return parseQuery(formatQuery({ where, order }));
}

export function toBasic(query: Query): Basic | null {
  const basic: Basic = {};
  function collect(expr: Expr): boolean {
    if (expr.kind === 'and') return collect(expr.left) && collect(expr.right);
    if (expr.kind !== 'test') return false;
    const { field, op } = expr;
    const values: string[] = [];
    for (const value of expr.values) {
      if (!('literal' in value)) return false;
      values.push(value.literal);
    }
    if (!values.length || (op !== 'IN' && values.length !== 1)) return false;
    if (field === 'text' && op === '~' && basic.text === undefined && values[0]) {
      basic.text = values[0];
      return true;
    }
    if (facets.includes(field as Facet) && (op === '=' || op === 'IN')) {
      const key = field as Facet;
      if (basic[key]) return false;
      basic[key] = values;
      return true;
    }
    if (!dates.includes(field as DateField) || !isDateKey(values[0]) || !['>=','<=','='].includes(op)) return false;
    const range = basic[field as DateField] ??= {};
    if ((op !== '<=' && range.from) || (op !== '>=' && range.to)) return false;
    if (op !== '<=') range.from = values[0];
    if (op !== '>=') range.to = values[0];
    return !range.from || !range.to || range.from <= range.to;
  }
  return !query.where || collect(query.where) ? basic : null;
}
