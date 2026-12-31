import { isObject, ISSUE_STATUS_LABELS } from './model';
import type { Result, Status } from './query';

export type Lane = 'none' | 'assignee' | 'product' | 'priority';
export type Column = { id: string; name: string; statuses: readonly Status[]; wip: number | null };
export type BoardFile = { v: 1; columns: readonly Column[]; lane: Lane; rank: readonly string[] };

export function cardDragStarted(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) >= 4;
}

const statuses = Object.keys(ISSUE_STATUS_LABELS) as Status[];
const keys = new Intl.Collator('en', { numeric: true });
const named = (value: unknown): value is string => typeof value === 'string' && !!value.trim();
function invalid(message: string): Result<never> {
  return { ok: false, error: { offset: 0, length: 0, message } };
}

function validate(value: unknown): Result<BoardFile> {
  if (!isObject(value) || value.v !== 1) return invalid('지원하지 않는 칸반 형식이에요. 파일 버전을 확인하세요.');
  const { columns, lane, rank } = value;
  if (lane !== 'none' && lane !== 'assignee' && lane !== 'product' && lane !== 'priority')
    return invalid('스윔레인이 올바르지 않아요. 분류를 다시 선택하세요.');
  if (!Array.isArray(rank) || !rank.every(named) || new Set(rank).size !== rank.length)
    return invalid('카드 순서에 비었거나 중복된 번호가 있어요. 칸반 파일을 확인하세요.');
  if (!Array.isArray(columns) || !columns.length) return invalid('열을 한 개 이상 설정하세요.');
  const ids = new Set<string>();
  const remaining = new Set(statuses);
  for (const column of columns) {
    if (!isObject(column) || !named(column.id) || ids.has(column.id) || !named(column.name))
      return invalid('열 이름을 입력하고 열 ID가 중복되지 않는지 확인하세요.');
    ids.add(column.id);
    if (column.wip !== null && (typeof column.wip !== 'number' || !Number.isSafeInteger(column.wip) || column.wip < 1))
      return invalid('WIP 제한에는 양의 정수를 입력하거나 비워 두세요.');
    if (!Array.isArray(column.statuses) || !column.statuses.length || !column.statuses.every(s => remaining.delete(s)))
      return invalid('열마다 상태를 하나 이상 지정하고 중복된 상태를 해제하세요.');
  }
  if (remaining.size) return invalid('네 가지 상태를 빠짐없이 열에 배정하세요.');
  return { ok: true, value: { ...value, v: 1, columns, lane, rank } };
}

export function parseKanban(raw: string | null): Result<BoardFile> {
  if (raw === null) {
    const columns = statuses.map(id => ({ id, name: ISSUE_STATUS_LABELS[id], statuses: [id], wip: null }));
    return { ok: true, value: { v: 1, columns, lane: 'none', rank: [] } };
  }
  try {
    return validate(JSON.parse(raw));
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return invalid('칸반 JSON을 읽지 못했어요. 파일을 복구한 뒤 다시 불러오세요.');
  }
}

export function serializeKanban(board: BoardFile): Result<string> {
  const checked = validate(board);
  return checked.ok ? { ok: true, value: JSON.stringify(checked.value, null, 2) + '\n' } : checked;
}

export function rankedIds(rank: readonly string[], ids: readonly string[]): string[] {
  const pending = new Set(ids);
  const known = rank.filter(id => pending.delete(id));
  return known.concat([...pending].sort(keys.compare));
}

export function moveRank(rank: readonly string[], id: string, anchor: string | null, side: 'before' | 'after'): string[] {
  return moveRanks(rank,[id],anchor,side);
}

export function moveRanks(rank: readonly string[], ids: string[], anchor: string | null, side: 'before' | 'after'): string[] {
  const selected = new Set(ids);
  const next = rank.filter(key => !selected.has(key));
  if (selected.size !== ids.length || rank.length - next.length !== ids.length) return [...rank];
  const at = anchor === null ? next.length : next.indexOf(anchor);
  if (at < 0) return [...rank];
  next.splice(at + Number(anchor !== null && side === 'after'),0,...ids);
  return next;
}

export function targetStatus(column: Column, current?: Status): Status {
  return current && column.statuses.includes(current) ? current : column.statuses[0];
}
