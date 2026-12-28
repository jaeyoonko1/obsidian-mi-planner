import type { Data, HistoryDetail, Write } from '../contract';

export type TableReplay = 'undo' | 'redo';
export interface EditorData extends Data {
  commit(label: string, writes: Write[], replay?: TableReplay | HistoryDetail): Promise<void>;
}
type FileText = string | null;
export type SaveStatus = 'saved' | 'pending' | 'saving' | 'failed' | 'conflict';
export interface Draft { before: FileText; text: string }

interface SaveOptions {
  initial: FileText;
  draft?: Draft;
  read(): Promise<FileText>;
  commit(before: FileText, after: string, replay?: TableReplay): Promise<void>;
  apply(text: FileText): void;
  status(state: SaveStatus): void;
  recover(draft?: Draft): void;
  delay?: number;
}

export class EditorSave {
  private before: FileText;
  private text: FileText;
  private replay?: TableReplay;
  private readonly checkpoints: {text:string; version:number}[] = [];
  private timer?: ReturnType<typeof setTimeout>;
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
      if (options.initial === this.text) this.adopt(options.initial);
      else if (options.initial !== this.before) this.conflict(options.initial);
      else this.setState('failed');
    }
  }

  get dirty(): boolean { return this.text !== this.before; }
  get draft(): FileText { return this.text; }

  private setState(state: SaveStatus): void {
    this.state = state;
    this.options.recover(this.dirty ? { before: this.before, text: this.text! } : undefined);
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
    this.checkpoints.push({text:this.text,version:this.version});
    if (this.checkpoints.length > 20) this.checkpoints.shift();
  }

  edit(text: string, replay?: TableReplay): void {
    if (this.text === text) return;
    this.text = text;
    this.replay = replay;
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
    if (this.dirty) this.timer = setTimeout(() => { void this.flush(); }, this.options.delay ?? 400);
  }

  async changedOutside(): Promise<void> {
    if (this.closed || this.running) return;
    const check = ++this.checkVersion;
    try {
      const actual = await this.options.read();
      if (this.closed || this.running || check !== this.checkVersion) return;
      if (actual === this.before) {
        if (this.state === 'conflict') this.setState(this.dirty ? 'failed' : 'saved');
      } else if (!this.dirty || this.text === actual) this.adopt(actual);
      else this.conflict(actual);
    } catch {
      if (this.dirty && !this.running) this.setState('failed');
    }
  }

  flush(overwrite = false): Promise<boolean> {
    clearTimeout(this.timer);
    if (this.running) return this.running;
    if (this.state === 'conflict' && !overwrite) return Promise.resolve(false);
    if (overwrite && this.state === 'conflict') this.before = this.outside;
    if (!this.dirty) {
      this.setState('saved');
      return Promise.resolve(true);
    }
    this.checkVersion++;
    // Start on a microtask so synchronous change notifications see the in-flight promise.
    this.running = Promise.resolve().then(() => this.drain()).finally(() => { this.running = undefined; });
    return this.running;
  }

  private async drain(): Promise<boolean> {
    while (this.dirty) {
      const before = this.before;
      const checkpoint = this.checkpoints.shift();
      const after = checkpoint?.text ?? this.text!;
      if (after === before) continue;
      const replay = checkpoint ? undefined : this.replay;
      const version = checkpoint?.version ?? this.version;
      this.setState('saving');
      let committed = false;
      try {
        await this.options.commit(before, after, replay);
        committed = true;
        this.before = after;
        const actual = await this.options.read();
        if (actual !== after) {
          if (this.version !== version && this.text !== actual) {
            this.conflict(actual);
            return false;
          }
          this.adopt(actual);
          return true;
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

  useOutside(): void {
    if (this.state === 'conflict') this.adopt(this.outside);
  }

  close(): Promise<boolean> {
    this.closed = true;
    return this.flush();
  }
}

interface RecoveryEntry { draft?: Draft; claimed: boolean }
const recovered = new WeakMap<object, Map<string, RecoveryEntry[]>>();

export function recoverEditorDraft(scope: object, path: string) {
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
    update(draft?: Draft): void {
      entry.draft = draft;
      if (retired && !entry.claimed) updateQueue();
    },
    retire(): void {
      retired = true;
      updateQueue();
    },
  };
}
