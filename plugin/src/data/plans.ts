import { flushLocalSoon } from './localFlush';
import type { App } from 'obsidian';
import type { Context, Step as ViewStep } from '../contract';
import { isStage, type Step } from '../core/model';
import { PLAN_COLUMNS, parsePlanRows, parsePlanTable, withStepGuide, type PlanTable } from '../core/plan/table';
import { replaceFrontmatter, splitDocument, type Yaml } from './document';
import { HISTORY_LIMIT, type Store } from './store';
import { Conflict } from './conflict';

type Field = {path:string; id:string; field:string; before:string; text:string};
const draftKey = 'mi-planner.field-drafts';
const leased = new Set<string>();

// One lease per editing pane. An older save cannot clear a newer pane's checkpoint.
export function fieldDraft(doc:Document, ctx:Context, path:string, id:string, field:string, before:string) {
  const app = (doc.defaultView as Window & {app?:App}).app;
  function read():Record<string,Field> {
    const records:Record<string,Field> = app?.loadLocalStorage?.(draftKey) ?? {};
    if (typeof records !== 'object' || Array.isArray(records) ||
        Object.values(records).some(item => !item || typeof item.text !== 'string' || typeof item.before !== 'string'))
      throw Error('초안 형식이 달라요. 저장한 값을 확인하세요.');
    return records;
  }
  let saved:Record<string,Field> = {};
  try { saved = read(); }
  catch (error) {
    console.warn('MI Planner could not read field drafts.',error);
    ctx.notify('초안을 읽지 못했어요. 원본과 편집 내용을 확인하세요.');
  }
  const key = Object.keys(saved).find(k => !leased.has(k) && saved[k].path===path &&
    saved[k].id===id && saved[k].field===field) ?? crypto.getRandomValues(new Uint32Array(4)).join('-');
  const prior = saved[key];
  leased.add(key);
  let release = prior && ctx.data.drafts?.pendingField(path);
  const retire = () => { release?.(); leased.delete(key); };
  function update(text?:string) {
    try {
      if (text===undefined && !release && !prior) return;
      if (!app?.saveLocalStorage) throw Error('No vault storage for field draft');
      const drafts = read();
      if (text===undefined || text===before) {
        delete drafts[key];
        release?.();
        release = undefined;
      } else {
        release ??= ctx.data.drafts?.pendingField(path);
        drafts[key]={path,id,field,before,text};
      }
      app.saveLocalStorage(draftKey,Object.keys(drafts).length ? drafts : null);
      flushLocalSoon();
    } catch (error) {
      console.warn('MI Planner field checkpoint failed.',error);
      ctx.notify?.('초안을 저장하지 못했어요. 저장을 확인한 뒤 창을 닫으세요.');
    }
  }
  /** The draft belongs to a file made after the typing began. */
  function move(next:string, text:string, nextId = id) {
    path = next;
    id = nextId;
    if (text !== before) update(text);
  }
  return { prior, update, move, retire, drop:()=>{ update(); retire(); } };
}

/** Takes the drafts of one field that no pane holds, for example after the app was closed while a note was opening. */
export function orphanDrafts(app:Pick<App,'loadLocalStorage'|'saveLocalStorage'>, field:string) {
  const records:Record<string,Field> = app.loadLocalStorage(draftKey) ?? {};
  return Object.entries(records).filter(([key,item])=>!leased.has(key) && item?.field === field && typeof item.text === 'string')
    .map(([key,item])=>({...item, done() {
      const now:Record<string,Field> = app.loadLocalStorage(draftKey) ?? {};
      delete now[key];
      app.saveLocalStorage(draftKey,Object.keys(now).length ? now : null);
      flushLocalSoon();
    }}));
}

type Loaded = {
  path: string;
  writePath: string;
  original: string;
  document: string;
  prefix: string;
  table: PlanTable;
  tsv: boolean;
};

function cellsAsRows(columns: readonly string[], rows: readonly Step[]): ViewStep[] {
  const extras = columns.filter(key => !PLAN_COLUMNS.some(column => column === key));
  if (!extras.length) return rows.map(row => ({
    id: row.id, code: row.code, name: row.name, kind: row.kind, method: row.method,
    tool_group: row.tool_group, tool: row.tool, ppid: row.ppid, stage: row.stage === null ? '' : String(row.stage),
    owner: row.owner, next_lot: row.next_lot, note: row.note,
  }));
  return rows.map(({ extra, stage, ...step }) => ({
    ...Object.fromEntries(extras.map(key => [key, extra[key] ?? ''])),
    ...step, stage: stage === null ? '' : String(stage),
  }));
}

function rowsAsTable(base: PlanTable, rows: ViewStep[]): PlanTable {
  const columns = new Set([...PLAN_COLUMNS, ...base.columns]);
  for (const row of rows) for (const key of Object.keys(row)) columns.add(key);
  const steps = rows.map(({ id, code, name, kind, method, tool_group, tool, ppid, stage, owner, next_lot, note, ...extra }): Step => {
    const stageNumber = stage === '' ? null : Number(stage);
    if ((kind !== 'mi' && kind !== 'proc') || (stageNumber !== null && (!/^[1-6]$/.test(stage) || !isStage(stageNumber)))) {
      throw new Error('Plan 행의 구분과 셋업 단계를 확인하세요.');
    }
    return { id, code, name, kind, method, tool_group, tool, ppid, stage: stageNumber, owner, next_lot, note, extra };
  });
  return { ...base, columns: [...columns], rows: steps };
}

export function checkedTsv(path: string, text: string): PlanTable {
  try { return parseTsv(text); }
  catch (cause) {
    const message = cause instanceof Error ? cause.message : '';
    const line = Number(/row (\d+)/.exec(message)?.[1] ?? 0) + 1;
    const reason = line === 1 ? '열 이름과 중복을 확인하세요.' :
      message.includes('cell count') ? '열 개수가 달라요. 탭 구분을 확인하세요.' : 'Step 번호 중복과 구분, 단계를 확인하세요.';
    throw Object.assign(Error(path + ' ' + line + '행 · ' + reason), { cause });
  }
}

function parseTsv(text: string): PlanTable {
  const lines = text.split(/\r?\n/);
  if (lines[lines.length - 1] === '') lines.pop();
  const decode = (cell: string): string => cell.replace(/\\([\\tn])/g, (_, code: string) =>
    code === 't' ? '\t' : code === 'n' ? '\n' : '\\');
  const split = (line: string) => line.includes('\\') ? line.split('\t').map(decode) : line.split('\t');
  const columns = split(lines.shift() ?? '');
  function* cells() {
    for (const line of lines) yield split(line);
  }
  return { columns, rows: parsePlanRows(columns, cells()), lineEnding: text.includes('\r\n') ? '\r\n' : '\n', remainder: '' };
}

function serializeTsv(table: PlanTable): string {
  const ids = new Set<string>();
  for (const row of table.rows) {
    if (!row.id || ids.has(row.id)) throw new Error('Plan Step ID를 확인하세요.');
    ids.add(row.id);
  }
  const encode = (cell: string): string => cell.replace(/\\|\r\n?|\n|\t/g, value => {
    if (value === '\\') return '\\\\';
    return value === '\t' ? '\\t' : '\\n';
  });
  const lines = [
    table.columns.map(encode).join('\t'),
    ...cellsAsRows(table.columns, table.rows).map(row => table.columns.map(key => encode(row[key] ?? '')).join('\t')),
  ];
  return lines.join(table.lineEnding) + table.lineEnding;
}

type Pending = {
  rows: ViewStep[];
  versions: ViewStep[][];
  base: Promise<Loaded>;
  timer: ReturnType<typeof setTimeout>;
  waiters: Array<{ resolve: () => void; reject: (cause: unknown) => void }>;
};

export class Plans {
  private readonly loaded = new Map<string, Loaded>();
  private readonly expected = new Map<string, Loaded>();
  private readonly reading = new Map<string, Promise<Loaded>>();
  private readonly viewRows = new WeakMap<Loaded, ViewStep[]>();
  private readonly pending = new Map<string, Pending>();
  private readonly saving = new Map<string, { job: Promise<Loaded>; rows: ViewStep[] }>();

  constructor(private readonly store: Store, private readonly planPath: (id: string) => string | undefined, private readonly yaml: Yaml) {}

  invalidate(path: string): void {
    this.reading.clear();
    for (const [id, plan] of this.loaded) {
      if (plan.path === path || plan.writePath === path) this.loaded.delete(id);
    }
  }

  private load(planId: string): Promise<Loaded> {
    const active = this.reading.get(planId);
    if (active) return active;
    const pending = this.readPlan(planId).then(entry => {
      if (this.reading.get(planId) === pending) this.loaded.set(planId, entry);
      return entry;
    }).finally(() => {
      if (this.reading.get(planId) === pending) this.reading.delete(planId);
    });
    this.reading.set(planId,pending);
    return pending;
  }

  private async readPlan(planId: string): Promise<Loaded> {
    const path = this.planPath(planId);
    if (!path) throw new Error(`Plan을 찾을 수 없어요. (${planId})`);
    const cached = this.loaded.get(planId);
    if (cached?.path === path) return cached;
    const text = await this.store.read(path);
    if (text === null) throw new Error(`Plan 파일을 찾을 수 없어요. (${path})`);
    const { prefix, body, fields } = splitDocument(text, this.yaml);
    let entry: Loaded;
    if (typeof fields.steps_file === 'string') {
      const sidecar = fields.steps_file;
      if (!/^[^/\\:]+\.steps\.tsv$/.test(sidecar)) throw new Error('Plan Step 파일 이름을 확인하세요.');
      const writePath = path.slice(0, path.lastIndexOf('/') + 1) + sidecar;
      const original = await this.store.read(writePath);
      if (original === null) throw new Error(`Plan Step 파일을 찾을 수 없어요. (${writePath})`);
      entry = { path, writePath, original, document: text, prefix: '', table: checkedTsv(writePath, original), tsv: true };
    } else {
      const leading = /^(?:[ \t]*\r?\n)*/.exec(body)![0];
      entry = { path, writePath: path, original: text, document: text, prefix: prefix + leading, table: parsePlanTable(body), tsv: false };
    }
    return entry;
  }

  async steps(planId: string): Promise<ViewStep[]> {
    const draft = this.pending.get(planId);
    if (draft) return draft.rows.map(row => ({ ...row }));
    const entry = await this.load(planId);
    this.expected.set(planId, entry);
    let rows = this.viewRows.get(entry);
    if (!rows) {
      rows = cellsAsRows(entry.table.columns, entry.table.rows);
      this.viewRows.set(entry, rows);
    }
    return rows.map(row => ({ ...row }));
  }

  write(planId: string, rows: ViewStep[], previous?: readonly ViewStep[]): Promise<void> {
    const draft = this.pending.get(planId);
    const saving = this.saving.get(planId);
    const expected = this.expected.get(planId);
    // The debounce queue is shared by all panes. Only replace a table this caller actually saw.
    if (previous) {
      const current = draft?.rows ?? saving?.rows ?? (expected && (this.viewRows.get(expected)
        ?? cellsAsRows(expected.table.columns, expected.table.rows)));
      if (!current || current.length !== previous.length || current.some((row, i) =>
        Object.keys(row).some(key => row[key] !== previous[i][key]) ||
        Object.keys(previous[i]).some(key => !(key in row)))) {
        const snapshot = rows.map(row => ({ ...row }));
        return this.store.enqueue(async () => {
          await this.store.saveDraft('Plan 저장', { planId, rows: snapshot });
          throw new Error('다른 화면에서 Plan이 바뀌었어요. 비교를 눌러 두 값을 확인하세요.');
        });
      }
    }
    if (draft) clearTimeout(draft.timer);
    const waiters = draft?.waiters ?? [];
    const submitted = rows.map(row => ({ ...row }));
    const initial = () => expected ? Promise.resolve(expected) : this.load(planId);
    const predecessor = saving?.job;
    const base = draft?.base ?? (predecessor ? predecessor.catch(initial) : initial());
    // The timer attaches the reporting handler when the draft is flushed.
    void base.catch(() => undefined);
    const promise = new Promise<void>((resolve, reject) => waiters.push({ resolve, reject }));
    const timer = setTimeout(() => this.flush(planId), 500);
    const versions = draft?.versions ?? [];
    if (draft && previous) {
      versions.push(draft.rows);
      if (versions.length > HISTORY_LIMIT) versions.shift();
    }
    this.pending.set(planId, { rows: submitted, versions, base, timer, waiters });
    return promise;
  }

  flushAll(): void {
    for (const id of this.pending.keys()) this.flush(id);
  }

  private flush(planId: string): void {
    const draft = this.pending.get(planId);
    if (!draft) return;
    clearTimeout(draft.timer);
    this.pending.delete(planId);
    const job = this.store.enqueue(async () => {
      let base: Loaded;
      let table: PlanTable;
      let text: string;
      let stepVersions: string[];
      try {
        base = await draft.base;
        if (base.path !== this.planPath(planId)) throw new Error('Plan 경로가 바뀌었어요. 다시 연 뒤 저장하세요.');
        if (base.tsv) {
          const current = await this.store.read(base.path);
          if (base.document !== current) throw new Conflict(base.path, base.document, current);
        }
        table = rowsAsTable(base.table, draft.rows);
        text = serializeTsv(table);
        stepVersions = draft.versions.map(rows => serializeTsv(rowsAsTable(base.table, rows)));
      } catch (error) {
        await this.store.saveDraft('Plan 저장', { planId, rows: draft.rows });
        throw error;
      }
      let updated: Loaded;
      if (base.tsv) {
        const document = withStepGuide(base.document,base.writePath.split('/').at(-1)!);
        await this.store.commitQueued('Plan 저장', [
          { path: base.writePath, text, expected: base.original },
          ...(document === base.document ? [] : [{ path: base.path, text: document, expected: base.document }]),
        ], undefined, undefined, { stepVersions, verify: async () => {
          const current = await this.store.read(base.path);
          if (document !== current) throw new Conflict(base.path,document,current);
        } });
        updated = { ...base, original: text, table, document };
      } else {
        const writePath = base.path.replace(/\.md$/i, '.steps.tsv');
        const sidecar = writePath.slice(writePath.lastIndexOf('/') + 1);
        const fields = splitDocument(base.document, this.yaml).fields;
        const memo = table.remainder.replace(/^\r?\n/, '');
        const document = withStepGuide(replaceFrontmatter(base.prefix + memo, { ...fields, steps_file: sidecar }, this.yaml),sidecar);
        await this.store.commitQueued('Plan Step 파일 전환', [
          { path: writePath, text, expected: null },
          { path: base.path, text: document, expected: base.document },
        ], undefined, undefined, { stepVersions });
        updated = { path: base.path, writePath, original: text, document, prefix: '', table, tsv: true };
      }
      const actual = await this.store.read(updated.writePath);
      if (actual !== text) {
        this.loaded.delete(planId);
        await this.store.saveDraft('Plan 저장', { planId, rows: draft.rows });
        throw new Conflict(updated.writePath,text,actual);
      }
      this.loaded.set(planId, updated);
      this.expected.set(planId, updated);
      return updated;
    });
    this.saving.set(planId, { job, rows: draft.rows });
    const clear = () => { if (this.saving.get(planId)?.job === job) this.saving.delete(planId); };
    void job.then(
      () => { clear(); draft.waiters.forEach(waiter => waiter.resolve()); },
      error => { clear(); draft.waiters.forEach(waiter => waiter.reject(error)); },
    );
  }
}
