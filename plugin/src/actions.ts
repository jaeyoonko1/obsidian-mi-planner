import type { ReportFields } from './core/weekReport';
import type { Context, Data, Issue, Level, Note, RecordFields, Write } from './contract';
import { isDeepStrictEqual } from 'node:util';
import { ISSUE_MARK_LABELS, ISSUE_PRIORITY_LABELS, ISSUE_STATUS_LABELS, issueFromFrontmatter, issueMetadata,
  isStringArray, normalizeLabels } from './core/model';
import { splitDocument as parseDocument, type Yaml } from './data/document';
import { readIssueHeader, workspaceParser } from './data/document';
import { taskTitle } from './core/markdown/lines';
import { isDateKey } from './core/dates';
import { Conflict } from './data/conflict';
import { sha256 } from './core/hash';
import { nextIssueId, usableIds } from './data/stateFiles';
import { copyNoteIcon } from './data/folderNotes';
import { nextSequentialId } from './core/ids';
import { parentId } from './core/noteIssue';
import { appendLines, issueLine, joinDocument, journalDate, journalPath, linkedText, newJournal, splitDocument, taskLines, unlinkText, type Document } from './core/journal/link';
import { parentTask, parseTaskTokens, promotionNotice, type TaskTokens } from './core/journal/promote';
import { addIssueLink, changedIssueFields, rewriteLinks, syncLinkedLine, takeLinks } from './core/journal/sync';
import { DEFAULT_LEVELS, DEFINITIONS_PATH, levelList, type Definitions } from './core/structure/definitions';

const IDS = 'MI/.mi/ids.json';
const queues = new WeakMap<Data, Promise<unknown>>();

// Undo pressed while an action is still being written must wait for that action.
export function afterActions<T>(data: Data, operation: () => Promise<T>): Promise<T> {
  return serial(data, operation);
}

function serial<T>(data: Data, operation: () => Promise<T>): Promise<T> {
  const result = (queues.get(data) ?? Promise.resolve()).then(operation);
  const tail = result.catch(() => undefined);
  queues.set(data, tail);
  void tail.then(() => { if (queues.get(data) === tail) queues.delete(data); });
  return result;
}

function textWrite(path: string, before: string | null, text: string): Write {
  return { path, text, expected: before === null ? null : sha256(before) };
}

function frontmatter(fields: RecordFields): string {
  return `---\n${Object.entries(fields).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join('\n')}\n---\n`;
}

function titleOf(title: string): string {
  const value = title.trim();
  if (!value || /[\r\n]/.test(value)) throw new Error('제목을 한 줄로 입력하세요.');
  return value;
}

function customFields(fields?: RecordFields): RecordFields {
  return Object.fromEntries(Object.entries(fields ?? {}).filter(([key, value]) => /^f_[\w-]+$/u.test(key) && value !== undefined));
}

function issueFields(prev: Issue | null, issue: Issue, changed: Partial<Issue>): RecordFields {
  const fields: RecordFields = { ...customFields(changed.fields), updated: new Date().toISOString() };
  if (!prev) Object.assign(fields, { mi_type: 'issue', mi_id: issue.id, created: fields.updated });
  for (const key of ['title', 'level', 'status', 'priority', 'mark', 'planned', 'due', 'requester', 'assignee', 'labels', 'step', 'parent', 'order'] as const) {
    if (prev && (changed[key] === undefined || issue[key] === prev[key])) continue;
    if (key === 'order') fields.mi_order = issue.order;
    else if (key === 'parent') fields.parent = issue.parent ? `[[${issue.parent}]]` : '';
    else fields[key] = issue[key];
  }
  if (!prev) fields.aliases = [issue.title];
  return fields;
}

function patch(prev: Issue, changed: Partial<Issue>): Issue {
  const next = { ...prev, ...changed, id: prev.id, path: prev.path, fields: { ...prev.fields, ...customFields(changed.fields) } };
  if (changed.assignee !== undefined) next.assignee = changed.assignee.trim().normalize('NFC');
  if (changed.labels !== undefined) {
    const labels = normalizeLabels(changed.labels);
    next.labels = isDeepStrictEqual(labels, prev.labels ?? []) ? prev.labels : labels;
  }
  if (changed.title !== undefined) next.title = titleOf(changed.title);
  if (changed.parent !== undefined) next.parent = parentId(changed.parent);
  for (const value of [next.planned, next.due]) {
    if (value && !isDateKey(value)) throw new Error('이슈 날짜가 올바르지 않아요. 날짜를 확인하세요.');
  }
  return next;
}

type IdWrite = Extract<Write, { text: string }>;
async function allocate(data: Data, prefix: 'T' | 'N', pending?: IdWrite): Promise<{ id: string; write: IdWrite }> {
  const before = pending?.text ?? await data.read(IDS);
  const saved = before === null ? {} : JSON.parse(before) as Record<string, number>;
  const { id, sequence } = prefix === 'T' ? await nextIssueId(data,saved.T ?? 0)
    : nextSequentialId('N',saved.N ?? 0,usableIds(data.notes.keys()));
  const text = JSON.stringify({ ...saved, [prefix]: sequence }, null, 2) + '\n';
  return { id, write: { path: IDS, text, expected: pending ? pending.expected : before === null ? null : sha256(before) } };
}

// Edit only the ID scalar or insert two keys. A YAML round trip would discard comments.
function numberedDocument(text:string, yaml:Yaml, id:string, duplicate?:string):string {
  const invalid = () => Error('YAML 속성을 읽지 못했어요. 원문에서 속성을 확인하세요.');
  const opener = /^\uFEFF?---[ \t]*\r?\n/.exec(text)?.[0];
  const parse = (source:string) => {
    try { return parseDocument(source,yaml); }
    catch { throw invalid(); }
  };
  const { prefix, body, fields } = parse(text);
  if (opener && !prefix) throw invalid();
  const eol = text.match(/\r?\n/)?.[0] ?? '\n';
  const bom = text.startsWith('\ufeff') ? '\ufeff' : '';
  let next:string;
  if (duplicate) {
    if (fields.mi_id !== duplicate || fields.mi_type !== (id.startsWith('T-') ? 'issue' : 'note')) throw invalid();
    const scalar = /((?:^|[{,])[ \t]*(?:"mi_id"|'mi_id'|mi_id)[ \t]*:[ \t]*['"]?)([NT]-\d+)(?=['"]?[ \t]*(?:#|[,}]|$))/gm;
    next = text;
    // A nested mapping or even a comment can contain the exact same key and value.
    for (const match of prefix.matchAll(scalar)) {
      if (match[2] !== duplicate) continue;
      const offset = match.index! + match[1].length;
      const candidate = text.slice(0,offset)+id+text.slice(offset+duplicate.length);
      if (parse(candidate).fields.mi_id === id) { next = candidate; break; }
    }
  } else {
    if ('mi_type' in fields || 'mi_id' in fields) throw Error('MI 속성이 이미 있어요. 원문에서 번호를 확인하세요.');
    const keys = 'mi_type: note'+eol+'mi_id: '+id+eol;
    if (!opener) next = bom+'---'+eol+keys+'---'+eol+text.slice(bom.length);
    else {
      const rest = text.slice(opener.length);
      const mapping = /^(?:(?:[ \t]*#[^\r\n]*)?[ \t]*\r?\n)*([ \t]*)(\{)?/.exec(rest)!;
      const indent = mapping[1];
      next = mapping[2] ? opener+rest.slice(0,mapping[0].length)+'mi_type: note, mi_id: '+id+', '+rest.slice(mapping[0].length)
        : opener+indent+keys.replace(eol,eol+indent)+rest;
    }
  }
  const result = parse(next);
  const expected = duplicate ? {...fields,mi_id:id} : {...fields,mi_type:'note',mi_id:id};
  if (!result.prefix || !isDeepStrictEqual({...result.fields},expected) || result.body !== (prefix ? body : text.slice(bom.length))) throw invalid();
  return next;
}

export async function assignNumber(data:Data, path:string, duplicate?:string):Promise<string> {
  return serial(data,async()=>{
    const before = await data.read(path);
    if (before === null || (duplicate ? data.tree?.duplicates?.get(path) !== duplicate : !data.canConvert?.(path))) {
      throw Error('파일이나 번호가 바뀌었어요. 다시 열어 확인하세요.');
    }
    const {id,write} = await allocate(data,duplicate?.startsWith('T-') ? 'T' : 'N');
    const text = numberedDocument(before,workspaceParser(data),id,duplicate);
    const icons = duplicate?.startsWith('N-') ? await copyNoteIcon(data,duplicate,id) : [];
    await data.commit(duplicate ? '새 번호 주기' : 'MI 노트로 바꾸기',[write,textWrite(path,before,text),...icons]);
    return id;
  });
}

async function prepareIssue(ctx: Context, fields: Partial<Issue>) {
  const { id, write } = await allocate(ctx.data, 'T');
  const parent = parentId(fields.parent ?? '');
  let order = 0;
  for (const sibling of ctx.data.issues.values()) {
    if (parentId(sibling.parent) === parent) order = Math.max(order, sibling.order + 1);
  }
  const issue = patch({
    id, path: `MI/이슈/${id}.md`, title: '', level: 'issue', parent, order,
    status: 'todo', priority: 'normal', mark: '', planned: '', due: '', requester: '', assignee: '', labels: [], step: '', fields: {},
  }, { ...fields, title: titleOf(fields.title ?? '') });
  issue.fields = issueFields(null, issue, fields);
  issue.created = issue.updated = issue.fields.updated as string;
  const writes: Write[] = [write, textWrite(issue.path, null, frontmatter(issue.fields))];
  return { issue, writes, ids: write };
}

interface JournalEdit { path: string; date: string; before: string | null; doc: Document }

function journalEdit(path: string, before: string | null): JournalEdit {
  const date = journalDate(path);
  return { path, date, before, doc: splitDocument(before ?? newJournal(date)) };
}

const warnedJournals = new WeakMap<Data['journals'],Set<string>>();

async function journals(ctx: Context, ...dates: string[]): Promise<Map<string, JournalEdit>> {
  const {data} = ctx;
  const paths = new Set<string>();
  for (const [date,path] of data.journals) {
    if (isDateKey(date) && path === journalPath(date)) paths.add(path);
    else {
      const warned = warnedJournals.get(data.journals) ?? new Set<string>();
      if (warned.has(path)) continue;
      warned.add(path);
      warnedJournals.set(data.journals,warned);
      ctx.notify(path + ' 일지는 건너뛰었어요. 원래 자리로 옮기세요.');
    }
  }
  for (const date of dates) if (date) paths.add(journalPath(date));
  const entries = await Promise.all([...paths].map(async path => journalEdit(path, await data.read(path))));
  return new Map(entries.map(entry => [entry.path, entry]));
}

function journalWrites(data:Data, entries: Iterable<JournalEdit>): Write[] {
  const writes: Write[] = [];
  for (const { path, date, before, doc } of entries) {
    const after = joinDocument(doc);
    if (after === (before ?? newJournal(date))) continue;
    if (before && /^\uFEFF?---[ \t]*\r?\n/.test(before)) {
      const {prefix,fields} = parseDocument(before,workspaceParser(data));
      if (!prefix || (fields.mi_type != null && fields.mi_type !== 'journal') ||
          (fields.mi_id != null && fields.mi_id !== 'jr/'+date)) throw new Conflict(path,null,before);
    }
    writes.push(textWrite(path, before, after));
  }
  return writes;
}

function checkMetadata(fields: RecordFields, change: Partial<Issue>): void {
  if (change.assignee !== undefined && fields.assignee != null && typeof fields.assignee !== 'string') {
    throw new Error('기존 담당자 형식이 달라요. 원문에서 assignee를 문자열로 정리하세요.');
  }
  if (change.labels !== undefined && fields.labels != null && !isStringArray(fields.labels)) {
    throw new Error('기존 라벨 형식이 달라요. 원문에서 labels를 문자열 배열로 정리하세요.');
  }
}

function titleAliases(title:string, previous:unknown, aliases:unknown) {
  const rest = Array.isArray(aliases) ? aliases : [];
  return [title,...(rest[0] === previous || rest[0] === title ? rest.slice(1) : rest)];
}

// An index entry names a document, not whatever now occupies its old path.
function checkedIssue(data:Data, issue:Issue, bytes:string|null, change?:Partial<Issue>) {
  const fields = bytes === null ? {} : readIssueHeader(data,bytes);
  const conflict = () => new Conflict(issue.path,null,bytes);
  if (fields.mi_type !== 'issue' || fields.mi_id !== issue.id || data.issues.get(issue.id)?.path !== issue.path) throw conflict();
  if (!change) return fields;
  const keys = new Set(Object.keys(change));
  if (keys.has('planned')) keys.add('title');
  if (keys.has('title') || keys.has('status') || keys.has('mark')) {
    keys.add('status');
    keys.add('mark');
  }
  const current:RecordFields = {...fields,...issueMetadata(fields),priority:fields.priority ?? 'normal',
    title:typeof fields.title === 'string' ? taskTitle(fields.title) : undefined,
    order:fields.mi_order ?? 0, parent:parentId(String(fields.parent ?? ''))};
  for (const key of keys) {
    if (key === 'fields') {
      for (const name of Object.keys(customFields(change.fields))) {
        if (!isDeepStrictEqual(fields[name],issue.fields[name])) throw conflict();
      }
    } else if (!isDeepStrictEqual(current[key] ?? '',issue[key as keyof Issue] ?? '')) throw conflict();
  }
  return fields;
}

type IssueSource = {path:string; text:string; restoreAliases?:unknown};
type ChooseValue = (mine: unknown, outside: unknown) => Promise<boolean>;

// Keep the displayed baseline even if the index advances while the input has focus.
export class IssueEdit {
  private readonly savedValues = new Map<string, unknown>();
  private lastTitle?: string;
  private aliases?: unknown;
  private writtenAliases?: unknown;
  private titleSaves: Array<() => Promise<void>> | undefined = [];
  private cancelled = false;

  constructor(private readonly ctx: Context, readonly start: Issue) {}

  private async read() {
    const {path,id} = this.start;
    const text = await this.ctx.data.read(path);
    const fields = text === null ? null : readIssueHeader(this.ctx.data,text);
    if (!fields || text === null || fields.mi_type !== 'issue' || fields.mi_id !== id ||
        this.ctx.data.issues.get(id)?.path !== path) throw new Conflict(path,text,null);
    return {path,text,fields};
  }

  async save(change: Partial<Issue>, choose: ChooseValue): Promise<boolean> {
    const {path,text,fields} = await this.read();
    const values = change.fields ?? change;
    for (const [key,mine] of Object.entries(values)) {
      const before = this.savedValues.has(key) ? this.savedValues.get(key) : change.fields ? this.start.fields[key] :
        this.start[key as keyof Issue];
      const outside = key === 'labels' ? issueMetadata(fields).labels : fields[key] ??
        (key === 'priority' ? 'normal' : change.fields ? undefined : '');
      if (!isDeepStrictEqual(before,outside) && !isDeepStrictEqual(mine,outside) && !await choose(mine,outside)) return false;
    }
    if (this.cancelled) return false;
    await this.ctx.patchIssue(this.start.id,change,{path,text});
    for (const [key,value] of Object.entries(values)) this.savedValues.set(key,change.fields ? value ?? undefined : value);
    if (change.title !== undefined) {
      if (this.lastTitle === undefined) this.aliases = fields.aliases;
      if (change.title !== fields.title) {
        const saved = this.ctx.data.captureUndo?.({path, before:text});
        if (saved) this.titleSaves?.push(saved.run);
        else this.titleSaves = undefined;
      }
      this.lastTitle = change.title;
      this.writtenAliases = titleAliases(change.title,fields.title,fields.aliases);
    }
    return true;
  }

  async cancelTitle() {
    this.cancelled = true;
    if (this.lastTitle === undefined) return;
    const {path,text,fields} = await this.read();
    if (fields.title !== this.lastTitle) throw new Conflict(path,this.lastTitle,String(fields.title));
    if (this.titleSaves?.length) {
      for (const cancel of this.titleSaves.reverse()) await cancel();
      return;
    }
    const restoreAliases = isDeepStrictEqual(fields.aliases,this.writtenAliases) ? this.aliases :
      Array.isArray(fields.aliases) && fields.aliases[0] === this.lastTitle ?
        [this.start.title,...fields.aliases.slice(1)] : fields.aliases;
    await this.ctx.patchIssue(this.start.id,{title:this.start.title},{path,text,restoreAliases});
  }
}

async function issueWrite(data: Data, prev: Issue, next: Issue, change: Partial<Issue>, source?: IssueSource): Promise<Write> {
  if (source && source.path !== prev.path) throw new Conflict(source.path, source.text, null);
  // Bind the write to the exact Markdown whose ID and title the editor checked.
  const bytes = source?.text ?? await data.read(prev.path);
  if (bytes === null) throw new Error('이슈 파일이 없어요. 목록을 다시 여세요.');
  const header = checkedIssue(data,prev,bytes,source ? undefined : change);
  const fields = issueFields(prev, next, change);
  if ('title' in fields) {
    fields.aliases = source && 'restoreAliases' in source ? source.restoreAliases :
      titleAliases(next.title,header.title,header.aliases);
  }
  return { path: prev.path, fields, expected: sha256(bytes) };
}

async function movePlanned(data: Data, entries: Map<string, JournalEdit>, prev: Issue, next: Issue, writes: Write[],
  movedChildren = new Set<string>(), selected?: ReadonlyMap<string, unknown>): Promise<void> {
  const dest = next.planned ? entries.get(journalPath(next.planned)) : undefined;
  const source = prev.planned ? entries.get(journalPath(prev.planned)) : undefined;
  const blocks = source ? takeLinks(source.doc, next, !dest) : [];
  if (!dest) return;
  for (const block of blocks) {
    for (const [index, task] of taskLines(block)) {
      if (!index || task.id === next.id || movedChildren.has(task.id) || selected?.has(task.id)) continue;
      const child = data.issues.get(task.id);
      if (child?.planned !== prev.planned) continue;
      const childChange = { planned: dest.date };
      writes.push(await issueWrite(data, child, patch(child, childChange), childChange));
      movedChildren.add(child.id);
    }
  }
  addIssueLink(dest.doc, next, blocks);
}

type ActionOrigin = 'list' | { note: string };

async function writePatch(ctx: Context, id: string, change: Partial<Issue>, source?: IssueSource, origin?: ActionOrigin): Promise<void> {
  const { data } = ctx;
  let prev = data.issues.get(id);
  if (!prev) throw new Error('이슈를 찾을 수 없어요. 목록을 다시 여세요.');
  if (source) {
    const actual = await data.read(prev.path);
    if (actual !== source.text) throw new Conflict(prev.path,source.text,actual);
    const fields = readIssueHeader(data,source.text);
    const raw = issueFromFrontmatter(fields);
    if (!raw || raw.mi_id !== id || source.path !== prev.path) throw new Conflict(source.path,source.text,null);
    prev = {...prev,...issueMetadata(fields),title:raw.title,level:raw.level,status:raw.status,priority:raw.priority ?? 'normal',
      planned:raw.planned ?? '',due:raw.due ?? '',mark:raw.mark ?? '',requester:raw.requester ?? '',step:raw.step ?? ''};
  }
  if (change.assignee !== undefined || change.labels !== undefined) {
    const text = source?.text ?? await data.read(prev.path);
    if (text === null) throw new Error('이슈 파일이 없어요. 목록을 다시 여세요.');
    checkMetadata(readIssueHeader(data,text),change);
    if (!source) checkedIssue(data,prev,text,change);
    source ??= { path: prev.path, text };
  }
  const next = patch(prev, change);
  if (Object.keys(issueFields(prev, next, change)).length === 1) return;
  const writes = [await issueWrite(data, prev, next, change, source)];
  const planChanged = next.planned !== prev.planned;
  if (planChanged || next.title !== prev.title || next.status !== prev.status || next.mark !== prev.mark) {
    const entries = await journals(ctx, prev.planned, next.planned);
    for (const entry of entries.values()) rewriteLinks(entry.doc, next, prev.title);
    if (planChanged) await movePlanned(data, entries, prev, next, writes);
    writes.push(...journalWrites(data,entries.values()));
  }
  const listAction = origin !== 'list' ? undefined : change.status === 'done' ? '할 일 완료' :
    change.status !== undefined ? (prev.status === 'done' ? '할 일 완료 해제' : '할 일 상태 변경') :
    change.planned !== undefined || change.due !== undefined ? '할 일 날짜 변경' :
    change.order !== undefined ? '할 일 순서 변경' : change.title !== undefined ? '할 일 제목 변경' :
    change.mark !== undefined ? '할 일 표시 변경' : '할 일 수정';
  await data.commit(`${id} 수정`, writes, {
    ...(origin === 'list' ? {listAction} : origin),
    movedTo: planChanged && next.planned ? journalPath(next.planned) : undefined,
  });
}

export type Change = Partial<Pick<Issue, 'status' | 'assignee' | 'priority' | 'planned' | 'due' | 'labels' | 'mark'>>;
export type Target = { id: string; path: string; text: string };

function validateChange(change: Change): void {
  for (const [key, value] of Object.entries(change)) {
    if (key === 'labels' && isStringArray(value)) continue;
    if (typeof value === 'string') {
      if (key === 'assignee' && !/[\r\n]/.test(value)) continue;
      if ((key === 'planned' || key === 'due') && (!value || isDateKey(value))) continue;
      if (key === 'status' && Object.prototype.hasOwnProperty.call(ISSUE_STATUS_LABELS, value)) continue;
      if (key === 'priority' && Object.prototype.hasOwnProperty.call(ISSUE_PRIORITY_LABELS, value)) continue;
      if (key === 'mark' && Object.prototype.hasOwnProperty.call(ISSUE_MARK_LABELS, value)) continue;
    }
    throw new Error('일괄 변경할 속성과 값을 확인하세요.');
  }
}

function checkTarget(data: Data, target: Target, change: Change): Issue {
  const { id, path, text } = target;
  const prev = data.issues.get(id);
  if (!prev || prev.id !== id || prev.path !== path) throw new Conflict(path, text, null);
  const fields = issueFromFrontmatter(readIssueHeader(data, text));
  if (!fields || fields.mi_id !== id) throw new Conflict(path, text, null);
  checkMetadata(fields, change);
  const original = { ...issueMetadata(fields), status: fields.status, mark: fields.mark ?? '',
    priority: fields.priority ?? 'normal', planned: fields.planned ?? '', due: fields.due ?? '' };
  for (const key of Object.keys(change) as (keyof Change)[]) {
    if (!isDeepStrictEqual(original[key], prev[key] ?? (key === 'labels' ? [] : ''))) throw new Conflict(path, text, null);
  }
  // Journal links also carry the title and the combined status/mark.
  if ((change.status !== undefined || change.mark !== undefined || change.planned !== undefined) &&
      (fields.title !== prev.title || original.status !== prev.status || original.mark !== prev.mark)) {
    throw new Conflict(path, text, null);
  }
  return prev;
}

export async function changeIssues(ctx: Context, targets: readonly Target[], change: Change,
  extra: readonly Write[] = []): Promise<boolean> {
  const { data } = ctx;
  const submitted = structuredClone({ targets, change, extra });
  return serial(data, async () => {
    const { targets, change, extra } = submitted;
    if (!targets.length || new Set(targets.map(t => t.id)).size !== targets.length) {
      throw new Error('대상이 없거나 중복돼요. 변경할 이슈를 다시 선택하세요.');
    }
    validateChange(change);
    const rank = extra[0];
    if (extra.length > 1 || (extra.length && (!rank || rank.path !== 'MI/.mi/kanban.json' ||
        !('text' in rank) || typeof rank.text !== 'string' || (rank.expected !== null && typeof rank.expected !== 'string')))) {
      throw new Error('칸반 순서 파일을 확인하고 다시 시도하세요.');
    }
    const writes: Write[] = [];
    const linked = new Map<string, Issue>();
    const moves = new Map<string, {prev:Issue; next:Issue}>();
    for (const target of targets) {
      const prev = checkTarget(data, target, change);
      const next = patch(prev, change);
      if (Object.keys(issueFields(prev, next, change)).length === 1) {
        const current = await data.read(target.path);
        if (current !== target.text) throw new Conflict(target.path, target.text, current);
        continue;
      }
      writes.push(await issueWrite(data, prev, next, change, target));
      if (prev.status !== next.status || prev.mark !== next.mark) linked.set(next.id, next);
      if (prev.planned !== next.planned) moves.set(next.id,{prev,next});
    }
    if (linked.size || moves.size) {
      const dates = new Set([...moves.values()].map(({prev}) => prev.planned));
      const entries = await journals(ctx, ...dates, change.planned ?? '');
      // Take parents first so reverse selection cannot detach a selected child from its block.
      const ordered = new Set<string>();
      for (const date of dates) {
        const source = date && entries.get(journalPath(date));
        if (!source) continue;
        for (const task of taskLines(source.doc.lines).values()) {
          if (moves.get(task.id)?.prev.planned === date) ordered.add(task.id);
        }
      }
      const moved = new Set<string>();
      for (const id of moves.keys()) ordered.add(id);
      for (const id of ordered) {
        const { prev, next } = moves.get(id)!;
        await movePlanned(data, entries, prev, next, writes, moved, moves);
      }
      if (linked.size) for (const { doc } of entries.values()) {
        const ids = new Set([...taskLines(doc.lines).values()].map(row => row.id));
        for (const id of ids) {
          const issue = linked.get(id);
          if (issue) rewriteLinks(doc, issue);
        }
      }
      writes.push(...journalWrites(data,entries.values()));
    }
    if (rank && 'text' in rank && rank.text !== rank.expected) {
      writes.push({ path: rank.path, text: rank.text, expected: rank.expected });
    }
    if (writes.length) await data.commit(targets.length > 1 ? '이슈 일괄 변경' : '이슈 변경', writes);
    return writes.length > 0;
  });
}

function tokenFields(ctx: Context, tokens: TaskTokens): Partial<Issue> {
  const epic = tokens.epic && [...ctx.data.issues.values()].find(issue => issue.level === 'epic' && (issue.id === tokens.epic || issue.title === tokens.epic));
  if (tokens.epic && !epic) throw new Error('에픽을 찾을 수 없어요. 번호나 제목을 확인하세요.');
  return {
    title: tokens.title,
    ...(tokens.requester && {requester:tokens.requester}),
    ...(tokens.due && {due:tokens.due}),
    ...(tokens.labels && {labels:tokens.labels}),
    ...(tokens.urgent && {mark:'urgent', priority:'high'}),
    ...(epic && {parent:epic.id}),
    ...(tokens.product && {fields:{f_product:tokens.product}}),
  };
}

export function quickFields(ctx:Context, text:string):Partial<Issue> {
  return tokenFields(ctx,parseTaskTokens(text,ctx.today));
}

export function quickAdd(ctx: Context, text: string, defaultMark: '' | 'star' = '', planned = ctx.today, due = ''): Promise<Issue> {
  return serial(ctx.data, async () => {
    const tokens = parseTaskTokens(text, ctx.today);
    const remember = ctx.data.state('quickAddRemember', true);
    const defaults = remember ? ctx.data.state('quickAddDefaults', { product: '' }) : { product: '' };
    const product = tokens.product ?? '';
    const fields = tokenFields(ctx, tokens);
    const { issue, writes } = await issueWithJournal(ctx, { ...fields, mark: fields.mark || defaultMark, planned, due: tokens.due ?? due });
    await ctx.data.commit(`${issue.id} 빠른 추가`, writes, {listAction:'할 일 추가'});
    if (remember && product && product !== defaults.product) {
      await ctx.data.remember('quickAddDefaults', { product }).catch(() => ctx.notify('빠른 추가 기본값을 저장하지 못했어요. 설정을 확인하세요.'));
    }
    return issue;
  });
}

export async function promote(ctx: Context, path: string, index: number): Promise<void> {
  return serial(ctx.data, async () => {
    const before = await ctx.data.read(path);
    const entry = journalEdit(path, before);
    const tasks = taskLines(entry.doc.lines);
    const row = tasks.get(index);
    if (!row || row.id) return;
    const text = taskTitle(row.title).replace(/(^|\s)\\(?=~(?:오늘|내일|모레|\d{1,2}\/\d{1,2})(?:\s|$)|!(?:\s|$))/g,'$1');
    const tokens = parseTaskTokens(text, entry.date);
    const fields = tokenFields(ctx, { ...tokens, urgent: tokens.urgent || row.mark === '[!]' });
    const parent = parentTask(entry.doc.lines, tasks, index, row.indent, id => ctx.data.issues.has(id)) || fields.parent;
    const { issue, writes } = await prepareIssue(ctx, {
      ...fields, parent, planned: entry.date, status: row.mark === '[x]' ? 'done' : 'todo',
      mark: fields.mark || (row.mark === '[*]' ? 'star' : ''),
    });
    entry.doc.lines[index].text = linkedText(row, { ...issue, title: row.title });
    await ctx.data.commit(`${issue.id} 할 일로 만들기`, [...writes, ...journalWrites(ctx.data,[entry])],
      { notice: promotionNotice(issue.due ? [issue.due] : []) });
  });
}

/** How often a text stands in a file as whole lines. */
export function timesHeld(file: string | null, text: string): number {
  const lines = (value: string) => '\n' + value.replace(/\r\n?/g,'\n').trimEnd() + '\n';
  const body = lines(file ?? ''), typed = lines(text);
  let count = 0;
  // Two copies share the line end between them.
  for (let at = body.indexOf(typed); at >= 0; at = body.indexOf(typed,at + typed.length - 1)) count++;
  return count;
}

/** Adds text that no editor took at the end of its day or note. */
export function putLateText(ctx: Context, path: string, text: string, writing?: (held: number) => void): Promise<void> {
  return serial(ctx.data, async () => {
    const before = await ctx.data.read(path), day = path.startsWith('MI/일지/');
    if (before === null && !day) throw Error('노트 파일을 찾을 수 없어요.');
    const entry = day ? journalEdit(path, before) : { doc: splitDocument(before!) };
    const lines = text.replace(/\r?\n$/,'').split(/\r?\n/).map(line => ({ text: line, end: entry.doc.end }));
    try { appendLines(entry.doc, lines); }
    catch {
      // An unclosed code block takes the text in. Losing it would be worse.
      const last = entry.doc.lines.at(-1)!;
      last.end ||= entry.doc.end;
      entry.doc.lines.push(...lines);
    }
    writing?.(timesHeld(before,text));
    await ctx.data.commit('쓰던 글 넣기', 'date' in entry ? journalWrites(ctx.data, [entry]) : [textWrite(path, before, joinDocument(entry.doc))]);
  });
}

export async function commitJournal(ctx: Context, path: string, before: string | null, after: string,
  mode: 'edit' | 'body' = 'edit', typingGroup?: symbol): Promise<string | void> {
  return serial(ctx.data, async () => {
    if (before === after) return;
    const { data } = ctx;
    const date = journalDate(path);
    // An uncreated day's editor renders a virtual header. Flushing it must not fork history.
    if (before === null && after === newJournal(date)) return;
    const current = await data.read(path);
    if (current !== before) {
      // Let the Store adjudicate the same conflict used for all editor writes.
      await data.commit('일지 편집', [textWrite(path, before, after)]);
      return;
    }
    const doc = splitDocument(after);
    if (mode === 'body') {
      // Normal synchronization repairs duplicate links. A body replacement must leave them byte-identical.
      const linked = (value: Document) => [...taskLines(value.lines)].filter(([,row])=>row.id)
        .map(([index])=>[index,value.lines[index]]);
      const original = splitDocument(before ?? '');
      if (doc.header !== original.header || JSON.stringify(linked(doc)) !== JSON.stringify(linked(original))) {
        throw Error('연결된 할 일이 바뀌었어요. 일지를 다시 확인하세요.');
      }
      await data.commit('일지 바꾸기',[textWrite(path,before,after)]);
      return;
    }
    const prior = new Map([...taskLines(splitDocument(before ?? '').lines).values()].filter(row => row.id).reverse().map(row => [row.id, row]));
    const seen = new Set<string>();
    const changed = new Map<string, { prev: Issue; next: Issue; fields: Partial<Issue> }>();
    for (const [index, row] of taskLines(doc.lines)) {
      if (!row.id) continue;
      const issue = data.issues.get(row.id);
      if (!issue) continue;
      if (seen.has(row.id)) {
        doc.lines[index].text = unlinkText(doc.lines[index].text);
        continue;
      }
      seen.add(row.id);
      const original = prior.get(row.id);
      const fields = original ? changedIssueFields(issue, original, row) : { planned: date };
      const next = patch(issue, fields);
      if (!row.title && (!original || original.title === issue.title)) doc.lines[index].text = linkedText(row, next);
      else if (!original) syncLinkedLine(doc.lines[index], row, next, issue.title);
      if (Object.keys(issueFields(issue, next, fields)).length > 1) changed.set(issue.id, { prev: issue, next, fields });
    }
    for (const id of prior.keys()) {
      const issue = data.issues.get(id);
      if (!seen.has(id) && issue?.planned === date) {
        const fields = { planned: '' };
        changed.set(id, { prev: issue, next: patch(issue, fields), fields });
      }
    }
    const text = joinDocument(doc);
    const writes = [textWrite(path, before, text)];
    let otherTitles = 0;
    if (changed.size) {
      const entries = await journals(ctx);
      entries.delete(path);
      for (const { prev, next, fields } of changed.values()) {
        writes.push(await issueWrite(data, prev, next, fields));
        for (const entry of entries.values()) {
          if (fields.title || fields.status !== undefined || fields.mark !== undefined) otherTitles += rewriteLinks(entry.doc, next, prev.title);
        }
      }
      writes.push(...journalWrites(data,entries.values()));
    }
    await data.commit('일지 편집', writes, otherTitles ? {otherTitles} : typingGroup ? {typingGroup} : undefined);
    return text;
  });
}

export async function issueWithJournal(ctx: Context, fields: Partial<Issue>) {
  const prepared = await prepareIssue(ctx, fields);
  const { issue, writes } = prepared;
  if (issue.planned) {
    const path = journalPath(issue.planned);
    const entry = journalEdit(path, await ctx.data.read(path));
    appendLines(entry.doc, [issueLine(issue, entry.doc.end)]);
    writes.push(...journalWrites(ctx.data,[entry]));
  }
  return prepared;
}

// A new issue, journal line, page and both ID counters share one guarded commit.
export function noteTitle(title: string): string {
  title = titleOf(title);
  if (/[\\/:*?"<>|\u0000-\u001f]/.test(title) || /^\.|[. ]$/.test(title) || /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(title)) {
    throw new Error('파일 이름으로 사용할 수 있는 제목을 입력하세요.');
  }
  return title;
}

export function createIssuePage(ctx: Context, title: string, folder: string,
  issueOrDraft: string | Partial<Issue> = '', page?: 'html', body = '', report?: ReportFields): Promise<Note> {
  return serial(ctx.data, async () => {
    title = noteTitle(title);
    const relative = folder.replace(/^MI\/노트(?:\/|$)/, '').replace(/\/$/, '');
    if (relative && relative.split('/').some(part => !part || part === '.' || part === '..' || /[\\:*?"<>|]/.test(part))) {
      throw new Error('노트 폴더 경로를 확인하세요.');
    }
    const path = `MI/노트/${relative ? `${relative}/` : ''}${title}.md`;
    if (await ctx.data.read(path) !== null) throw new Error('같은 이름의 노트가 있어요. 제목을 바꾸세요.');
    const prepared = typeof issueOrDraft === 'string' ? undefined : await issueWithJournal(ctx, issueOrDraft);
    if (prepared && typeof issueOrDraft !== 'string' && issueOrDraft.id && prepared.issue.id !== issueOrDraft.id) {
      throw new Error('미리보기 후 이슈 번호가 바뀌었어요. 창을 다시 열어 위치를 확인하세요.');
    }
    const issue = typeof issueOrDraft === 'string' ? issueOrDraft : prepared!.issue.id;
    const { id, write } = await allocate(ctx.data, 'N', prepared?.ids);
    let order = 0;
    for (const note of ctx.data.notes.values()) {
      if (note.path.slice(0, note.path.lastIndexOf('/')) === path.slice(0, path.lastIndexOf('/'))) order = Math.max(order, note.order + 1);
    }
    const table = !report && body.includes('mi-excel-table');
    const note: Note = { id, path, title, order, ...(page ? {page} : {}), issue: parentId(issue), step: '' };
    const writes = prepared?.writes.filter(item => item !== prepared.ids) ?? [];
    writes.push(write, textWrite(path, null, frontmatter({
      ...report, mi_type: 'note', mi_id: id, mi_order: order, ...(page || table ? {mi_page:page ?? 'table'} : {}), ...(note.issue ? { mi_issue: note.issue } : {}), tags: table ? ['mi','mi-table'] : ['mi'],
    }) + body));
    await ctx.data.commit(prepared ? `${issue} 이슈와 노트 만들기` : `${id} 노트 추가`, writes);
    if (note.issue) ctx.guideStep?.(3);
    return note;
  });
}

export function actions(ctx: Context): Pick<Context, 'levels' | 'createIssue' | 'patchIssue' | 'trashIssue' | 'newNote'> {
  let configured: Level[] | undefined;
  const readLevels = async () => {
    const text = await ctx.data.read(DEFINITIONS_PATH);
    const next = text ? levelList((JSON.parse(text) as Definitions).levels, DEFAULT_LEVELS) : undefined;
    const changed = JSON.stringify(next) !== JSON.stringify(configured);
    configured = next;
    if (changed) ctx.refresh();
  };
  const report = () => ctx.notify('수준 정의를 읽지 못했어요. 구조 설정을 확인하세요.');
  void readLevels().catch(report);
  ctx.data.subscribe(path => { if (path === DEFINITIONS_PATH) void readLevels().catch(report); });
  return {
    levels: () => configured?.length ? configured : ctx.data.state('levels', DEFAULT_LEVELS),
    ...issueActions(ctx),
    newNote: (title, issue = '', folder = '', page) => createIssuePage(ctx, title, folder, issue, page),
  };
}

// Bind the origin at dispatch, before asynchronous saves and focus changes.
export function listContext(ctx: Context): Context {
  return Object.assign(Object.create(ctx), issueActions(ctx, 'list'));
}

export type NoteDay = 'today' | 'tomorrow' | 'none';

export function noteContext(ctx: Context, path: string): Context {
  return Object.assign(Object.create(ctx), issueActions(ctx, {note:path}));
}

function issueActions(ctx: Context, origin?: ActionOrigin): Pick<Context, 'createIssue' | 'patchIssue' | 'trashIssue'> {
  return {
    createIssue: fields => serial(ctx.data, async () => {
      const { issue, writes } = await issueWithJournal(ctx, fields);
      await ctx.data.commit(`${issue.id} 추가`, writes, origin === 'list' ? {listAction:'할 일 추가'} : origin);
      return issue;
    }),
    patchIssue: (id, fields, source) => serial(ctx.data, () => writePatch(ctx, id, fields, source, origin)),
    trashIssue: id => serial(ctx.data, async () => {
      const issue = ctx.data.issues.get(id);
      if (!issue) throw Error('이슈를 찾을 수 없어요. 목록을 다시 여세요.');
      const bytes = await ctx.data.read(issue.path);
      if (bytes === null) throw new Conflict(issue.path,null,null);
      checkedIssue(ctx.data,issue,bytes);
      const entries = await journals(ctx, issue.planned);
      for (const entry of entries.values()) rewriteLinks(entry.doc, issue, issue.title, true);
      await ctx.data.commit(`${id} 휴지통`, [{ path: issue.path, trash: true, expected: sha256(bytes) }, ...journalWrites(ctx.data,entries.values())], origin === 'list' ? {listAction:'할 일 삭제'} : origin);
    }),
  };
}
