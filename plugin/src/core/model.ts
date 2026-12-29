import { isDateKey } from './dates';

export const ISSUE_STATUS_LABELS = { todo: '할 일', doing: '진행', hold: '보류', done: '완료' } as const;
export const ISSUE_PRIORITY_LABELS = { high: '높음', normal: '보통', low: '낮음' } as const;
export const ISSUE_MARK_LABELS = { '': '없음', star: '중요', urgent: '긴급' } as const;
export const STAGE_LABELS = {
  1: '계획', 2: '샘플 대기', 3: '레시피 작성', 4: '검증', 5: 'PRP 연동', 6: '안정',
} as const;

type IssueStatus = keyof typeof ISSUE_STATUS_LABELS;
type IssuePriority = keyof typeof ISSUE_PRIORITY_LABELS;
type IssueMark = keyof typeof ISSUE_MARK_LABELS;
type Stage = keyof typeof STAGE_LABELS;
export type JournalMark = '[ ]' | '[*]' | '[!]' | '[x]';
type Frontmatter = Record<string, unknown>;

export function keyForLabel<Key extends string>(
  labels: Record<Key, string>, label: string,
): Key | undefined {
  for (const key in labels) {
    if (Object.prototype.hasOwnProperty.call(labels, key) && labels[key] === label) return key;
  }
  return undefined;
}

export function stageForLabel(label: string): Stage | undefined {
  return ([1, 2, 3, 4, 5, 6] as const).find(stage => STAGE_LABELS[stage] === label);
}

interface Issue extends Frontmatter {
  mi_type: 'issue';
  mi_id: string;
  title: string;
  aliases?: string[] | null;
  level: string;
  parent?: string | null;
  mi_order?: number | null;
  status: IssueStatus;
  priority?: IssuePriority | null;
  mark?: IssueMark | null;
  planned?: string | null;
  due?: string | null;
  requester?: string | null;
  assignee?: string | null;
  labels?: string[] | null;
  step?: string | null;
  created?: string | null;
  updated?: string | null;
}

interface Note extends Frontmatter {
  mi_type: 'note';
  mi_id: string;
  mi_order?: number | null;
  mi_step?: string | null;
  mi_issue?: string | null;
  tags?: string[] | null;
}

interface Plan extends Frontmatter {
  mi_type: 'plan';
  mi_id: string;
  product: string;
  plan: string;
  source?: {
    file: string;
    sheet: string;
    header_row: number;
    imported: string;
    [key: string]: unknown;
  } | null;
  mi_pack?: { owner: string; ver: number; [key: string]: unknown } | null;
  steps_file?: string | null;
}

export interface Step {
  id: string;
  code: string;
  name: string;
  kind: 'mi' | 'proc';
  method: string;
  tool_group: string;
  tool: string;
  ppid: string;
  stage: Stage | null;
  owner: string;
  next_lot: string;
  note: string;
  extra: Record<string, string>;
}

export function isObject(value: unknown): value is Frontmatter {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isString);
}

function optional(value: unknown, check: (value: unknown) => boolean): boolean {
  return value == null || check(value);
}

function hasKey<Key extends string>(labels: Record<Key, string>, value: unknown): value is Key {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(labels, value);
}

function isDateOrEmpty(value: unknown): boolean {
  return value === '' || isDateKey(value);
}

export function isStage(value: unknown): value is Stage {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 6;
}

export function normalizeLabels(labels: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of labels) {
    const label = raw.trim().normalize('NFC');
    const key = label.toLowerCase();
    if (!label || seen.has(key)) continue;
    seen.add(key);
    result.push(label);
  }
  return result;
}

// Preserve incompatible legacy keys in the raw document. Only expose safe values in the index.
export function issueMetadata(fields: Frontmatter) {
  return {
    assignee: isString(fields.assignee) ? fields.assignee : '',
    labels: isStringArray(fields.labels) ? normalizeLabels(fields.labels) : [],
    created: isString(fields.created) ? fields.created : '',
    updated: isString(fields.updated) ? fields.updated : '',
  };
}

export function issueFromFrontmatter(value: unknown): Issue | null {
  if (!isObject(value) || value.mi_type !== 'issue' ||
      !isString(value.mi_id) || !/^T-\d{4,}$/.test(value.mi_id) ||
      !isString(value.title) || !isString(value.level) ||
      !hasKey(ISSUE_STATUS_LABELS, value.status) ||
      !optional(value.priority, priority => hasKey(ISSUE_PRIORITY_LABELS, priority)) ||
      !optional(value.mark, mark => hasKey(ISSUE_MARK_LABELS, mark)) ||
      !optional(value.aliases, isStringArray) || !optional(value.mi_order, isFiniteNumber) ||
      !optional(value.planned, isDateOrEmpty) || !optional(value.due, isDateOrEmpty) ||
      ![value.parent, value.requester, value.step].every(field => optional(field, isString))) {
    return null;
  }
  return { ...value } as Issue;
}

export function issueToFrontmatter(issue: Issue): Frontmatter {
  return { ...issue, aliases: [issue.title, ...(issue.aliases?.slice(1) ?? [])] };
}

// Obsidian also accepts one comma separated line. A wrong value must not hide the note.
export function tagList(value: unknown): string[] {
  return (Array.isArray(value) ? value.filter(isString) : isString(value) ? value.split(',') : [])
    .map(tag => tag.trim().replace(/^#/, '')).filter(Boolean);
}

export function noteFromFrontmatter(value: unknown): Note | null {
  if (!isObject(value) || value.mi_type !== 'note' ||
      !isString(value.mi_id) || !/^N-\d{4,}$/.test(value.mi_id)) return null;
  const note = { ...value } as Note;
  if (value.tags != null) note.tags = tagList(value.tags);
  if (!optional(value.mi_order, isFiniteNumber)) delete note.mi_order;
  if (!optional(value.mi_step, isString)) delete note.mi_step;
  if (!optional(value.mi_issue, isString)) delete note.mi_issue;
  return note;
}

export function noteToFrontmatter(note: Note): Frontmatter {
  return { ...note };
}

export function planFromFrontmatter(value: unknown): Plan | null {
  if (!isObject(value) || value.mi_type !== 'plan' ||
      !isString(value.mi_id) || !/^PL-[0-9A-HJKMNP-TV-Z]{6}$/.test(value.mi_id) ||
      !isString(value.product) || !isString(value.plan) ||
      !optional(value.steps_file, isString) ||
      !optional(value.source, source => isObject(source) && isString(source.file) &&
        isString(source.sheet) && isFiniteNumber(source.header_row) && isString(source.imported)) ||
      !optional(value.mi_pack, pack => isObject(pack) && isString(pack.owner) && isFiniteNumber(pack.ver))) {
    return null;
  }
  return { ...value } as Plan;
}

export function planToFrontmatter(plan: Plan): Frontmatter {
  return { ...plan };
}

export function markOf(issue: Pick<Issue, 'status' | 'mark'>): JournalMark {
  if (issue.status === 'done') return '[x]';
  if (issue.mark === 'star') return '[*]';
  if (issue.mark === 'urgent') return '[!]';
  return '[ ]';
}

export function applyMark(issue: Issue, mark: JournalMark): Issue {
  if (mark === '[x]') return { ...issue, status: 'done' };
  return {
    ...issue,
    status: issue.status === 'done' ? 'todo' : issue.status,
    mark: mark === '[*]' ? 'star' : mark === '[!]' ? 'urgent' : '',
  };
}
