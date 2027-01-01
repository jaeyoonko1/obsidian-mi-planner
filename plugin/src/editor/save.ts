import { createIssuePage } from '../actions';
import { separateFrontmatter } from '../core/markdown/serialize';
import { todayInSeoul } from '../core/dates';
import type { Context, Data, HistoryDetail, Write } from '../contract';

export type TableReplay = 'undo' | 'redo';
export interface EditorData extends Data {
  afterHistory?(edit: () => void): boolean;
  columnText?(): string;
  columnPath?(): string;
  columnInput?(draft: Draft | undefined, state: SaveStatus): void;
  commit(label: string, writes: Write[], replay?: TableReplay | HistoryDetail): Promise<void>;
}
type FileText = string | null;
export type SaveStatus = 'saved' | 'pending' | 'saving' | 'failed' | 'conflict';
/** Typing saves after this pause, or this long after the first unsaved letter when it never stops. */
export const SAVE_PAUSE = 2000, SAVE_AT_LEAST = 5000;
/** Tells one state of a text from another. Two sums of 32 bits and the length, not for security. */
export function textMark(text: string): string {
  let a = 17, b = 31;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x9E3779B1);
    b = Math.imul(b, 33) + text.charCodeAt(i) | 0;
  }
  return [text.length, a >>> 0, b >>> 0].join('-');
}
/** `wrote` is the mark of an older state of this text that was on its way to the file. */
export interface Draft { before: FileText; text: string; wrote?: string }

interface SaveOptions {
  initial: FileText;
  draft?: Draft;
  read(): Promise<FileText>;
  /** Resolves with the text it wrote when that differs from `after`, such as a restored issue title. */
  commit(before: FileText, after: string, replay?: TableReplay, group?: symbol): Promise<string | void>;
  apply(text: FileText): void;
  status(state: SaveStatus): void;
  recover(draft?: Draft, state?: SaveStatus): void;
  delay?: number;
}

export class EditorSave {
  private before: FileText;
  private text: FileText;
  private replay?: TableReplay;
  private group?: symbol;
  private readonly checkpoints: {text:string; version:number; group?:symbol}[] = [];
  private timer?: ReturnType<typeof setTimeout>;
  private due?: number;
  private periodicThrough?: number;
  private composing?: string;
  private writing?: string;
  private running?: Promise<boolean>;
  private version = 0;
  private checkVersion = 0;
  private closed = false;
  state: SaveStatus = 'saved';
  outside: FileText = null;

  constructor(private readonly options: SaveOptions) {
    const {draft,initial} = options;
    this.text = draft?.text ?? initial;
    // The file is still what the draft was typed on, or what its own last save wrote.
    // A crash or a forced quit only cut the rest off.
    const resumes = draft && draft.text !== initial &&
      (draft.before === initial || initial !== null && !!draft.wrote && draft.wrote === textMark(initial));
    this.before = draft && draft.text !== initial && !resumes ? draft.before : initial;
    if (resumes) {
      this.setState('pending');
      this.schedule();
    } else if (draft && draft.text !== initial) this.conflict(initial);
    else if (draft) this.setState('saved');
  }

  get dirty(): boolean { return this.text !== this.before; }
  get draft(): FileText { return this.composing ?? this.text; }

  private setState(state: SaveStatus): void {
    this.state = state;
    this.protectDraft(this.composing !== undefined);
    if (!this.closed) this.options.status(state);
  }

  // Slow writes and unconfirmed edits need durable recovery until read-back or cancellation.
  protectDraft(durable = true) {
    const state = this.state, text = this.draft;
    // Returning to the old bytes still needs a write if an earlier edit is in flight.
    const draft = text !== this.before || state === 'conflict' || state === 'saving' && text !== null && !!this.running
      ? { before: this.before, text: text!, ...(this.running && this.writing !== undefined && this.writing !== text && this.writing !== this.before ? {wrote:textMark(this.writing)} : {}) } : undefined;
    this.options.recover(draft, draft && durable && state !== 'conflict' ? 'failed' : state);
  }

  private adopt(text: FileText): void {
    this.checkpoints.length = 0;
    this.before = this.text = text;
    this.replay = undefined;
    this.version++;
    if (!this.closed) this.options.apply(text);
    this.setState('saved');
  }

  private conflict(text: FileText): void {
    this.checkpoints.length = 0;
    clearTimeout(this.timer);
    this.outside = text;
    this.setState('conflict');
  }

  // Preserve the pre-command bytes without holding the caret hostage to vault I/O.
  checkpoint(): void {
    // Deleting what was just typed returns to the saved bytes, but it is still a step between two others.
    if (!this.dirty && !this.checkpoints.length || this.state === 'conflict' || this.text === null) return;
    this.checkpoints.push({text:this.text,version:this.version,group:this.group});
    if (this.checkpoints.length > 20) this.checkpoints.shift();
  }

  // Keep the IME preedit in recovery only. Its replacement or cancellation is not an undo step.
  compose(text?: string): void {
    this.composing = text;
    if (text !== undefined) this.checkVersion++;
    this.setState(this.state);
    this.schedule();
  }

  private schedule(): void {
    clearTimeout(this.timer);
    if (!this.dirty || this.running || this.state !== 'pending') {
      this.due = undefined;
      return;
    }
    this.due ??= performance.now()+SAVE_AT_LEAST;
    if (this.composing !== undefined) return;
    const delay = this.options.delay ?? SAVE_PAUSE;
    const remaining = this.due-performance.now();
    this.timer = setTimeout(() => void this.flush(false,true), Math.min(delay,remaining));
  }

  edit(text: string, replay?: TableReplay, group?: symbol): void {
    if (this.text === text) return;
    this.text = text;
    this.replay = replay;
    this.group = group;
    this.version++;
    clearTimeout(this.timer);
    if (this.state === 'conflict') {
      if (text === this.outside) this.adopt(text);
      else this.setState('conflict');
      return;
    }
    if (this.running) {
      this.setState('saving');
      return;
    }
    this.setState(this.dirty ? 'pending' : 'saved');
    this.schedule();
  }

  async changedOutside(): Promise<void> {
    if (this.closed || this.running || this.composing !== undefined) return;
    const check = ++this.checkVersion;
    try {
      const actual = await this.options.read();
      if (this.closed || this.running || check !== this.checkVersion) return;
      if (actual === this.before) {
        if (this.state === 'conflict') {
          if (!this.dirty) this.adopt(actual);
          else if (actual !== this.outside) this.conflict(actual);
        }
      } else if (!this.dirty || this.text === actual) this.adopt(actual);
      else this.conflict(actual);
    } catch {
      if (!this.closed && check === this.checkVersion && this.dirty && !this.running && this.state !== 'conflict')
        this.setState('failed');
    }
  }

  async commitTogether(after: string | (() => string), commit: () => Promise<void>, merge: () => string): Promise<void> {
    if (this.running || this.dirty || this.state !== 'saved' || this.closed) throw Error('본문이 바뀌었어요. 다시 선택하세요.');
    this.checkVersion++;
    this.setState('saving');
    const write = Promise.resolve().then(commit);
    // Hold ordinary flushes until the link is merged into any newer typing.
    this.running = this.trackDrain(write.then(() => {
      this.before = typeof after === 'string' ? after : after();
      this.text = merge();
      this.checkpoints.length = 0;
      this.version++;
    }, () => { /* The caller receives the rejection while newer edits still drain. */ })
      .then(() => this.drain()));
    await this.running;
    await write;
  }

  flush(overwrite = false, periodic = false): Promise<boolean> {
    clearTimeout(this.timer);
    if (this.composing !== undefined) return Promise.resolve(false);
    this.due = undefined;
    if (!periodic) this.periodicThrough = undefined;
    if (this.running) return this.running;
    if (this.state === 'conflict' && !overwrite) return Promise.resolve(false);
    if (overwrite && this.state === 'conflict') this.before = this.outside;
    // Two commands may cancel in bytes before debounce. Undo still needs the intermediate frame.
    if (!this.dirty && !this.checkpoints.length) {
      this.setState('saved');
      return Promise.resolve(true);
    }
    this.checkVersion++;
    // Start on a microtask so synchronous change notifications see the in-flight promise.
    if (periodic) this.periodicThrough = this.version;
    this.running = this.trackDrain(Promise.resolve().then(() => this.drain()));
    return this.running;
  }

  private trackDrain(result: Promise<boolean>): Promise<boolean> {
    // A status listener can queue input between the final read and this cleanup.
    return result.finally(() => {
      this.running = undefined;
      this.periodicThrough = undefined;
      if (this.state==='pending') this.schedule();
    }).then(ok => ok && this.dirty && this.state === 'saving' ? this.flush() : ok);
  }

  private async drain(): Promise<boolean> {
    while (this.dirty || this.checkpoints.length) {
      if (this.composing !== undefined) {
        this.setState('pending');
        return false;
      }
      const before = this.before;
      const checkpoint = this.checkpoints.shift();
      const after = checkpoint?.text ?? this.text!;
      if (after === before) continue;
      const replay = checkpoint ? undefined : this.replay;
      const version = checkpoint?.version ?? this.version;
      this.writing = after;
      this.setState('saving');
      try {
        const written = await this.options.commit(before, after, replay, checkpoint ? checkpoint.group : this.group);
        const actual = await this.options.read();
        this.before = after;
        if (actual !== after) {
          if (actual === written && this.composing === undefined && this.version !== version) {
            // Our own save adjusted the text. What was typed meanwhile goes on top of it.
            this.before = actual;
            continue;
          }
          if (this.composing !== undefined || this.version !== version && this.text !== actual) {
            this.conflict(actual);
            return false;
          }
          this.adopt(actual);
          return true;
        }
        // Under slow I/O, chasing every new character here would keep the vault busy indefinitely.
        // Explicit flushes (blur, undo, close) still drain all the way to the latest version.
        if (this.dirty && this.periodicThrough !== undefined && version>=this.periodicThrough) {
          this.setState('pending');
          return false;
        }
      } catch {
        // A rejected acknowledgement can arrive after the write. Reconcile bytes before retrying.
        try {
          const actual = await this.options.read();
          if (actual === after) { this.before = after; continue; }
          if (actual !== before) {
            // What was typed is gone again. Only its undo steps were left to write.
            if (!this.dirty && this.composing === undefined) { this.adopt(actual); return true; }
            this.conflict(actual);
            return false;
          }
        } catch { /* Keep the original expectation and the recoverable draft. */ }
        this.setState('failed');
        return false;
      }
    }
    this.checkpoints.length = 0;
    this.setState('saved');
    return true;
  }

  async keepBoth(write: (mine:string, outside:FileText)=>Promise<FileText>): Promise<void> {
    if (this.state !== 'conflict' || this.text === null || this.running) return;
    const version = this.version;
    const result = await write(this.text,this.outside);
    if (this.version === version) this.adopt(result);
    else this.conflict(result);
  }

  useOutside(): void {
    if (this.state === 'conflict') this.adopt(this.outside);
  }

  close(): Promise<boolean> {
    this.closed = true;
    return this.flush();
  }
}

const closing = new WeakMap<object, Map<string, Promise<unknown>>>();

// An editor saves after its pane is gone. Reopening the file must read what that save wrote.
export function closingSave(scope: object, path: string, save: Promise<unknown>): void {
  const paths = closing.get(scope) ?? new Map<string, Promise<unknown>>();
  closing.set(scope, paths);
  const pending: Promise<unknown> = Promise.allSettled([paths.get(path), save]).then(() => {
    if (paths.get(path) === pending) paths.delete(path);
  });
  paths.set(path, pending);
}

export async function closedSave(scope: object, path: string): Promise<void> {
  let pending;
  while ((pending = closing.get(scope)?.get(path))) await pending;
}

interface RecoveryEntry { draft?: Draft; claimed: boolean }
const recovered = new WeakMap<object, Map<string, RecoveryEntry[]>>();

export function recoverEditorDraft(scope: object, path: string, noteId?: string): {
  draft?: Draft; update(draft?:Draft,state?:SaveStatus):void; retire():void; move?(path:string):void;
} {
  const {drafts:registry,columnInput} = scope as Partial<EditorData>;
  if (columnInput) return {draft:undefined,update:(draft?:Draft,state:SaveStatus='saved')=>columnInput(draft,state),retire() {}};
  if (registry) return registry.open(path,noteId);
  const paths = recovered.get(scope) ?? new Map<string,RecoveryEntry[]>();
  recovered.set(scope, paths);
  const queue = paths.get(noteId ?? path) ?? [];
  paths.set(noteId ?? path,queue);
  const prior = queue.pop();
  if (prior) prior.claimed = true;
  const entry = {draft:prior?.draft,claimed:false};
  let retired = false;
  function update(draft?: Draft, _state?: SaveStatus) {
    entry.draft = draft;
    if (!retired || entry.claimed) return;
    const i = queue.indexOf(entry);
    if (draft && i < 0) queue.push(entry);
    if (!draft && i >= 0) queue.splice(i,1);
  }
  return {draft:entry.draft,update,retire() { retired = true; update(entry.draft); }};
}

/** What `mine` has beyond the lines it shares with `outside` at the start and the end. Repeating a whole day doubled it each time. */
export function ownPart(mine: string, outside: string): string {
  const own = mine.split(/(?<=\n)/), other = outside.split(/(?<=\n)/);
  const same = (a?: string, b?: string) => a !== undefined && b !== undefined && a.trimEnd() === b.trimEnd();
  let start = 0, end = own.length;
  while (start < end && same(own[start],other[start])) start++;
  for (let tail = other.length; end > start && tail > start && same(own[end-1],other[tail-1]); tail--) end--;
  const fenced = (lines: string[]) => lines.some(line=>/^\s*(`{3}|~{3}|\$\$|<)/.test(line));
  // Half a block reads as something else, so a page with blocks stays whole.
  if (start === end || fenced(own)) return mine;
  // A child line or a table row needs the line above it.
  while (start && /^(\s+\S|\s*\|)/.test(own[start])) start--;
  while (end < own.length && /^(\s+\S|\s*\|)/.test(own[end])) end++;
  return own.slice(start,end).join('');
}

export async function keepBoth(ctx: Context,path: string,mine: string,outside: FileText,
  copied?: (note:{id:string;title:string})=>void): Promise<FileText> {
  const at = Date.now();
  const time = new Date(at + 9*3600000).toISOString().slice(11,19);
  const {body} = separateFrontmatter(mine);
  if (path.startsWith('MI/일지/')) {
    const base = outside ?? separateFrontmatter(mine).header;
    const end = base.includes('\r\n') ? '\r\n' : '\n';
    const text = base + (base.endsWith('\n') ? '' : end) + '내 글 ' + time + end + ownPart(body,separateFrontmatter(base).body);
    await ctx.data.commit('일지 두 글 남기기',[{path,expected:outside,text}]);
    return text;
  }
  const folder = path.startsWith('MI/노트/') ? path.slice(0,path.lastIndexOf('/')) : 'MI/노트';
  const name = path.slice(path.lastIndexOf('/')+1,-3);
  const title = name + ' (내 글 ' + todayInSeoul(at) + ' ' + time.replace(/:/g,'') + ')';
  let available = title;
  for (let n=2; await ctx.data.read(folder+'/'+available+'.md') !== null; n++) available = title + ' ('+n+')';
  const note = await createIssuePage(ctx,available,folder,'',undefined,body);
  copied?.(note);
  return ctx.data.read(path);
}

/** `soon` marks typing that saves itself in a moment. Anything else that is unsaved needs the user's eye first. */
type LabelEntry = {path:string; state:SaveStatus; soon?:boolean};
export function saveLabel(active:string, entries: Iterable<LabelEntry>, fallback:string) {
  let selected: LabelEntry | undefined;
  for (const entry of entries) {
    if (entry.state === 'saved') continue;
    if (selected && !!selected.soon !== !!entry.soon) {
      if (selected.soon) selected = entry;
    } else if (!selected || (entry.path === active && selected.path !== active) ||
        (entry.path === selected.path && selected.state === 'saving')) selected = entry;
  }
  return selected ? (selected.soon ? '곧 저장' : selected.state === 'saving' ? '저장 중' : '저장 안 됨') + ' · ' + selected.path.split('/').pop() : fallback;
}
