import { createIssuePage } from '../actions';
import { separateFrontmatter } from '../core/markdown/serialize';
import { todayInSeoul } from '../core/dates';
import type { Context, Data, HistoryDetail, Write } from '../contract';

export type TableReplay = 'undo' | 'redo';
export interface EditorData extends Data {
  afterHistory?(edit: () => void): boolean;
  columnText?(): string;
  columnInput?(draft: Draft | undefined, state: SaveStatus): void;
  commit(label: string, writes: Write[], replay?: TableReplay | HistoryDetail): Promise<void>;
}
type FileText = string | null;
export type SaveStatus = 'saved' | 'pending' | 'saving' | 'failed' | 'conflict';
export interface Draft { before: FileText; text: string }

interface SaveOptions {
  initial: FileText;
  draft?: Draft;
  read(): Promise<FileText>;
  commit(before: FileText, after: string, replay?: TableReplay, group?: symbol): Promise<void>;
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
  private running?: Promise<boolean>;
  private version = 0;
  private checkVersion = 0;
  private closed = false;
  state: SaveStatus = 'saved';
  outside: FileText = null;

  constructor(private readonly options: SaveOptions) {
    this.before = options.draft ? options.draft.before : options.initial;
    this.text = options.draft ? options.draft.text : options.initial;
    if (options.draft) {
      if (options.initial === this.text) {
        this.before = options.initial;
        this.setState('saved');
      }
      else this.conflict(options.initial);
    }
  }

  get dirty(): boolean { return this.text !== this.before; }
  get draft(): FileText { return this.text; }

  private setState(state: SaveStatus): void {
    this.state = state;
    const text = this.composing ?? this.text;
    this.options.recover(text !== this.before || state === 'conflict' ? { before: this.before, text: text! } : undefined,state);
    if (!this.closed) this.options.status(state);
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
    if (!this.dirty || this.state === 'conflict' || this.text === null) return;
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
    this.due ??= performance.now()+2000;
    if (this.composing !== undefined) return;
    const delay = this.options.delay ?? 400;
    const remaining = this.due-performance.now();
    this.timer = setTimeout(() => void this.flush(false,remaining<delay), Math.min(delay,remaining));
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
      if (this.dirty && !this.running) this.setState('failed');
    }
  }

  async commitTogether(after: string, commit: () => Promise<void>, merge: () => string): Promise<void> {
    if (this.running || this.dirty || this.state !== 'saved' || this.closed) throw Error('본문이 바뀌었어요. 다시 선택하세요.');
    this.checkVersion++;
    this.setState('saving');
    const write = Promise.resolve().then(commit);
    // Hold ordinary flushes until the link is merged into any newer typing.
    this.running = write.then(() => {
      this.before = after;
      this.text = merge();
      this.checkpoints.length = 0;
      this.version++;
    }, () => { /* The caller receives the rejection while newer edits still drain. */ })
      .then(() => this.drain()).finally(() => { this.running = undefined; });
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
    if (!this.dirty) {
      this.setState('saved');
      return Promise.resolve(true);
    }
    this.checkVersion++;
    // Start on a microtask so synchronous change notifications see the in-flight promise.
    if (periodic) this.periodicThrough = this.version;
    this.running = Promise.resolve().then(() => this.drain()).finally(() => {
      this.running = undefined;
      this.periodicThrough = undefined;
      if (this.state==='pending') this.schedule();
    });
    return this.running;
  }

  private async drain(): Promise<boolean> {
    while (this.dirty) {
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
      this.setState('saving');
      let committed = false;
      try {
        await this.options.commit(before, after, replay, checkpoint ? checkpoint.group : this.group);
        committed = true;
        this.before = after;
        const actual = await this.options.read();
        if (actual !== after) {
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
        if (!committed) {
          try {
            const actual = await this.options.read();
            if (actual === after) {
              this.before = after;
              continue;
            }
            if (actual !== before) {
              this.conflict(actual);
              return false;
            }
          } catch { /* Keep the original expectation and the recoverable draft. */ }
        }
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
  await closing.get(scope)?.get(path);
}

interface RecoveryEntry { draft?: Draft; claimed: boolean }
const recovered = new WeakMap<object, Map<string, RecoveryEntry[]>>();

export function recoverEditorDraft(scope: object, path: string) {
  const registry = (scope as Partial<Data>).drafts;
  if (registry) return registry.open(path);
  let paths = recovered.get(scope);
  if (!paths) {
    paths = new Map();
    recovered.set(scope, paths);
  }
  const queue = paths.get(path) ?? [];
  const prior = queue.pop();
  if (prior) prior.claimed = true;
  const entry: RecoveryEntry = { draft: prior?.draft, claimed: false };
  let retired = false;
  const updateQueue = () => {
    const index = queue.indexOf(entry);
    if (entry.draft && index < 0) {
      queue.push(entry);
      paths.set(path, queue);
    } else if (!entry.draft && index >= 0) {
      queue.splice(index, 1);
    }
  };
  paths.set(path, queue);
  return {
    draft: prior?.draft,
    update(draft?: Draft, _state?: SaveStatus): void {
      entry.draft = draft;
      if (retired && !entry.claimed) updateQueue();
    },
    retire(): void {
      retired = true;
      updateQueue();
    },
  };
}

export async function keepBoth(ctx: Context,path: string,mine: string,outside: FileText,
  copied?: (note:{id:string;title:string})=>void): Promise<FileText> {
  const at = Date.now();
  const time = new Date(at + 9*3600000).toISOString().slice(11,19);
  const {body} = separateFrontmatter(mine);
  if (path.startsWith('MI/일지/')) {
    const base = outside ?? separateFrontmatter(mine).header;
    const end = base.includes('\r\n') ? '\r\n' : '\n';
    const text = base + (base.endsWith('\n') ? '' : end) + '내 글 ' + time + end + body;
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

export function saveLabel(active:string, entries: Iterable<{path:string; state:SaveStatus}>, fallback:string) {
  let selected: {path:string; state:SaveStatus} | undefined;
  for (const entry of entries) {
    if (entry.state === 'saved') continue;
    if (!selected || (entry.path === active && selected.path !== active) ||
        (entry.path === selected.path && selected.state === 'saving')) selected = entry;
  }
  return selected ? (selected.state === 'saving' ? '저장 중' : '저장 안 됨') + ' · ' + selected.path.split('/').pop() : fallback;
}
