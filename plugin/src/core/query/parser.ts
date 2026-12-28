import { isDateKey } from '../dates';
import { ISSUE_MARK_LABELS, ISSUE_PRIORITY_LABELS, ISSUE_STATUS_LABELS, keyForLabel } from '../model';
import type { DateField, Expr, Facet, Field, Problem, Query, Result, Sort, Value } from './index';

export const facets: Facet[] = ['project','product','status','assignee','requester','priority','labels','mark'];
export const dates: DateField[] = ['due','created','updated'];
const fields = new Set<string>([...facets, ...dates, 'key','title','text']);
const codes = { status: ISSUE_STATUS_LABELS, priority: ISSUE_PRIORITY_LABELS, mark: ISSUE_MARK_LABELS };
type Test = Extract<Expr, {kind: 'test'}>;
type Token = { kind: 'word' | 'string' | 'symbol' | 'end'; text: string; offset: number; length: number };

export function instant(value: string): number {
  if (!/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/i.test(value)
    || !isDateKey(value.slice(0, 10))) return NaN;
  return Date.parse(value);
}

class QueryError extends Error {
  constructor(readonly problem: Problem) { super(problem.message); }
}

function fail({ offset, length }: Pick<Token,'offset'|'length'>, message: string): never {
  throw new QueryError({ offset, length, message });
}

function scan(source: string): Token[] {
  if (source.length > 4096) fail({ offset: 4096, length: source.length - 4096 }, '조건식이 길어요. 4096자 이내로 줄이세요.');
  const tokens: Token[] = [];
  let i = 0;
  while (i < source.length) {
    const offset = i;
    const c = source[i++];
    if (/\s/.test(c)) continue;
    if (c === '"' || c === "'") {
      let text = '';
      while (i < source.length && source[i] !== c) {
        const ch = source[i++];
        if (ch !== '\\') text += ch;
        else {
          if (i === source.length) break;
          const escaped = source[i++];
          text += escaped === 'n' ? '\n' : escaped === 't' ? '\t' : escaped === 'r' ? '\r' : escaped;
        }
      }
      if (i === source.length) fail({ offset, length: i - offset }, '따옴표를 닫으세요.');
      i++;
      tokens.push({ kind: 'string', text, offset, length: i - offset });
    } else {
      const symbol = /[(),!=~<>]/.test(c);
      if (symbol) {
        if (/[!<>]/.test(c) && source[i] === '=') i++;
      } else {
        while (i < source.length && !/[\s"'(),!=~<>]/.test(source[i])) i++;
      }
      tokens.push({ kind: symbol ? 'symbol' : 'word', text: source.slice(offset, i), offset, length: i - offset });
    }
  }
  tokens.push({ kind: 'end', text: '', offset: i, length: 0 });
  return tokens;
}

function literal(token: Token, field: Field, op: Test['op']): Value {
  let value = token.text;
  if (token.kind === 'word' && !/^[\p{L}\p{M}\p{N}_.:+-]+$/u.test(value)) fail(token, '특수문자가 있는 값은 따옴표로 감싸세요.');
  if (field === 'status' || field === 'priority' || field === 'mark') {
    const labels: Record<string,string> = codes[field];
    if (field === 'status' && value === '할일') value = 'todo';
    value = keyForLabel(labels, value.normalize('NFC')) ?? value.toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(labels, value)) fail(token, '목록에 없는 값이에요. 코드나 표시 이름을 확인하세요.');
  }
  if (dates.includes(field as DateField) && !(value === '' && ['=', '!=', 'IN'].includes(op)) &&
      !isDateKey(value) && (field === 'due' || !Number.isFinite(instant(value)))) {
    fail(token, '날짜가 올바르지 않아요. 날짜 또는 시간대가 있는 시각을 확인하세요.');
  }
  return { literal: value };
}

function parse(tokens: Token[]): Query {
  let i = 0;
  const peek = () => tokens[i];
  const at = (text: string) => peek().kind !== 'string' && peek().text.toUpperCase() === text;
  function take(text: string): boolean {
    if (!at(text)) return false;
    i++;
    return true;
  }
  function expect(text: string) {
    if (!take(text)) fail(peek(), text + ' 위치를 확인하세요.');
  }
  function fieldName(): Field {
    const token = peek();
    const name = token.text.toLowerCase();
    if (token.kind !== 'word' || !fields.has(name)) fail(token, '검색할 필드 이름을 확인하세요.');
    i++;
    return name as Field;
  }
  function value(field: Field, op: Test['op']): Value {
    const token = peek();
    if (token.kind !== 'string' && token.kind !== 'word') fail(token, '비교할 값을 입력하세요.');
    i++;
    if (token.kind !== 'word' || !take('(')) return literal(token, field, op);
    expect(')');
    const fn = token.text.toLowerCase();
    if (fn === 'currentuser' && (field === 'assignee' || field === 'requester')) return { fn: 'currentUser' };
    if (dates.includes(field as DateField) && (fn === 'now' || fn === 'startofweek')) return { fn: fn === 'now' ? 'now' : 'startOfWeek' };
    fail(token, '이 필드에 사용할 수 있는 함수를 확인하세요.');
  }
  function test(): Test {
    const field = fieldName();
    const token = peek();
    const op = token.text.toUpperCase() as Test['op'];
    const date = dates.includes(field as DateField);
    const substring = !date && field !== 'priority' && field !== 'status' && field !== 'mark';
    if (token.kind === 'string' || !(['=', '!=', 'IN'].includes(op) || (op === '~' && substring)
      || (date && ['<','>','<=','>='].includes(op)))) fail(token, '이 필드에 사용할 수 있는 연산자를 확인하세요.');
    i++;
    const values: Value[] = [];
    if (op === 'IN') {
      expect('(');
      do { values.push(value(field, op)); } while (take(','));
      expect(')');
    } else values.push(value(field, op));
    return { kind: 'test', field, op, values };
  }
  function unary(depth: number): Expr {
    if (depth >= 32 && (at('NOT') || at('('))) fail(peek(), '괄호와 NOT 중첩을 32단계 이내로 줄이세요.');
    if (take('NOT')) return { kind: 'not', child: unary(depth + 1) };
    if (!take('(')) return test();
    const expr = or(depth + 1);
    expect(')');
    return expr;
  }
  function and(depth: number): Expr {
    let left = unary(depth);
    while (take('AND')) left = { kind: 'and', left, right: unary(depth) };
    return left;
  }
  function or(depth: number): Expr {
    let left = and(depth);
    while (take('OR')) left = { kind: 'or', left, right: and(depth) };
    return left;
  }
  const where = at('ORDER') || peek().kind === 'end' ? null : or(0);
  const order: Sort[] = [];
  if (take('ORDER')) {
    expect('BY');
    do {
      const token = peek();
      const field = fieldName();
      if (field === 'labels' || field === 'text') fail(token, '정렬할 수 있는 필드를 선택하세요.');
      const dir = take('DESC') ? 'desc' : 'asc';
      if (dir === 'asc') take('ASC');
      order.push({ field, dir });
    } while (take(','));
  }
  if (peek().kind !== 'end') fail(peek(), '조건 뒤에 남은 입력을 확인하세요.');
  return { where, order };
}

export function parseQuery(source: string): Result<Query> {
  try { return { ok: true, value: parse(scan(source)) }; }
  catch (error) {
    if (error instanceof QueryError) return { ok: false, error: error.problem };
    throw error;
  }
}

function printValue(value: Value, compact: boolean): string {
  if ('fn' in value) return value.fn + '()';
  if (compact && /^[\p{L}\p{M}\p{N}_.:+-]+$/u.test(value.literal)) return value.literal;
  if (compact) {
    const single = value.literal.replace(/['\\]/g, ch => '\\' + ch);
    const double = value.literal.replace(/["\\]/g, ch => '\\' + ch);
    return single.length < double.length ? "'" + single + "'" : '"' + double + '"';
  }
  return '"' + value.literal.replace(/["\\\n\r\t]/g, ch => ch === '\n' ? '\\n' : ch === '\r' ? '\\r' : ch === '\t' ? '\\t' : '\\' + ch) + '"';
}

function print(expr: Expr, compact: boolean, parent = 0): string {
  if (expr.kind === 'test') {
    const list = expr.values.map(v => printValue(v, compact)).join(compact ? ',' : ', ');
    const space = compact ? '' : ' ';
    return expr.field + (expr.op === 'IN' ? ' IN' + space + '(' + list + ')' : space + expr.op + space + list);
  }
  if (expr.kind === 'not') return 'NOT ' + print(expr.child, compact, 3);
  const priority = expr.kind === 'and' ? 2 : 1;
  const text = print(expr.left, compact, priority) + ' ' + expr.kind.toUpperCase() + ' ' + print(expr.right, compact, priority + 1);
  return priority < parent ? '(' + text + ')' : text;
}

function format(query: Query, compact: boolean): string {
  const where = query.where ? print(query.where, compact) : '';
  const order = query.order.map(s => compact && s.dir === 'asc' ? s.field : s.field + ' ' + s.dir.toUpperCase())
    .join(compact ? ',' : ', ');
  return order ? (where ? where + ' ' : '') + 'ORDER BY ' + order : where;
}

export function formatQuery(query: Query): string {
  const formatted = format(query, false);
  return formatted.length <= 4096 ? formatted : format(query, true);
}
