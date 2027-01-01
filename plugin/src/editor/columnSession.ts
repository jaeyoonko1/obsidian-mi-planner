// Document and layout queues adapted from MI_Planner f04aa8c, web/js/note-columns.js:13-18,69-225,598-664.
import { draftNoteId } from '../data/drafts';
import type { Data, HistoryDetail, Write } from '../contract';
import { separateFrontmatter } from '../core/markdown/serialize';
import { rowsOf } from '../core/markdown/columns';
import { columnDocument, columnText, layoutFor, layoutMeta, verified, type Columns, type Layout, type LayoutMeta } from '../core/markdown/columnLayout';
import { recoverEditorDraft, textMark, type Draft, type SaveStatus, type TableReplay } from './save';

export interface Frame {
  columns: Columns;
  layout: Layout;
  ids: number[];
  focus: number;
}
type Meta = LayoutMeta & { ids?: number[] };
type HistoryFrame = Frame & { store?: boolean };

export const boundaryError = '열린 코드 블록이나 주석을 닫고 단 구분선을 확인하세요.';

export class ColumnSession {
  private header = '';
  private expected: string;
  private unconfirmed?: {id:number;text:string};
  private readonly key: string;
  private readonly recovery;
  private readonly live = new Map<number,string>();
  outside: string | null = null;
  private readonly drafts = new Map<number, string>();
  private readonly past: HistoryFrame[] = [];
  private readonly future: HistoryFrame[] = [];
  private typingGroup?: symbol;
  private queue: Promise<void> = Promise.resolve();
  private lastLayout: string;
  private serial = 0;
  private retired = false;
  /** A draft cut off by a crash or a forced quit is on its way to the file. */
  private resuming = false;
  /** What is on its way to the file now. */
  private writing?: string;
  conflict = false;
  layoutFailed = false;
  frame: Frame;

  readonly noteId?: string;
  private currentPath: string;
  get path() {
    const next = this.noteId && this.data.notes.get(this.noteId)?.path;
    if (next && next !== this.currentPath) {
      this.currentPath = next;
      this.recovery.move?.(next);
    }
    return this.currentPath;
  }

  constructor(private readonly data: Data, readonly origin: string, text: string,
    private readonly status: (message: string) => void) {
    this.currentPath = origin;
    this.noteId = data.noteIdAt?.(origin) ?? [...data.notes.values()].find(note => note.path === origin)?.id;
    this.key = 'column-layout:' + (this.noteId ?? origin);
    this.recovery = recoverEditorDraft(data, origin, this.noteId);
    const draft = this.recovery.draft;
    this.resuming = !!draft && draft.text !== text && (draft.before === text || !!draft.wrote && draft.wrote === textMark(text));
    this.conflict = !!draft && draft.text !== text && !this.resuming;
    this.expected = this.conflict ? draft?.before ?? text : text;
    this.outside = text;
    this.frame = this.parse(draft?.text ?? text);
    this.lastLayout = JSON.stringify(this.meta());
    this.recover();
    if (this.resuming) this.queue = this.queue.then(() => this.resume());
  }

  private async resume() {
    try { await this.apply(this.frame,'노트 편집',false); }
    catch (error) {
      console.warn('MI Planner could not save a recovered draft.',error);
      this.outside = await this.readCurrent().catch(() => null);
      this.conflict = true;
      this.status('저장하지 못한 글이 있어요. 두 글을 비교하세요.');
    }
    this.resuming = false;
    this.recover();
  }

  private parse(text: string): Frame {
    const { header, columns } = columnDocument(text);
    this.header = header;
    const meta = this.data.state<Meta | null>(this.key, null);
    const layout = layoutFor(meta, rowsOf(columns.separators).map(row => row.length));
    const saved = meta?.ids;
    const ids = Array.isArray(saved) && saved.length === columns.parts.length &&
      saved.every(id => Number.isSafeInteger(id) && id >= 0) && new Set(saved).size === saved.length
      ? saved : columns.parts.map((_, i) => i);
    this.serial = Math.max(this.serial, ...ids) + 1;
    return { columns, layout, ids, focus: 0 };
  }

  private meta() { return { ...layoutMeta(this.frame.layout), ids: this.frame.ids }; }
  nextId() { return this.serial++; }
  get hasEdits() { return this.undoable || this.live.size > 0 || this.future.length > 0 || this.failed; }
  get undoable() { return this.past.length > 0; }
  get failed() { return this.conflict || this.drafts.size > 0; }
  get prefix() { return this.header; }
  get savedText() { return this.expected; }
  get text() {
    const { columns, ids } = this.frame;
    const parts = columns.parts.map((part, i) => this.live.get(ids[i]) ?? this.drafts.get(ids[i]) ?? part);
    return columnText(this.header, { ...columns, parts });
  }

  input(id: number, draft: Draft | undefined, state: SaveStatus) {
    if (this.retired) return;
    if (draft) this.live.set(id,draft.text);
    else {
      this.live.delete(id);
      this.drafts.delete(id);
    }
    this.recover(state);
  }

  private recover(state: SaveStatus = 'pending') {
    if (this.retired) return;
    const pending = this.failed || this.resuming || this.live.size > 0;
    const text = this.text;
    const wrote = this.writing !== undefined && this.writing !== text && this.writing !== this.expected;
    this.recovery.update(pending ? {before:this.expected,text,...(wrote ? {wrote:textMark(this.writing!)} : {})} : undefined,
      this.conflict ? 'conflict' : this.failed ? 'failed' : !pending ? 'saved' : state === 'saved' ? 'pending' : state);
  }

  async resolve(choice: 'mine' | 'outside' | 'both', copy?: (mine:string,outside:string|null)=>Promise<string|null>) {
    await this.drain();
    if (!this.failed) return;
    const mine = this.text;
    const observed = this.conflict ? this.outside : this.expected;
    if (this.noteId && !this.data.notes.has(this.noteId)) throw Error('노트가 없어졌어요. 새 노트로 저장하세요.');
    const actual = await this.readCurrent();
    if (actual !== observed || actual === null && this.noteId) {
      this.outside = actual;
      this.conflict = true;
      this.recover();
      this.status('');
      throw Error('바깥 글이 다시 바뀌었어요. 비교한 뒤 다시 고르세요.');
    }
    if (choice === 'mine') await this.data.commit('노트 초안 저장',[{path:this.path,expected:actual,text:mine}]);
    if (choice === 'both') await copy!(mine,actual);
    if (choice === 'outside') await this.data.keepVersion?.(this.path,mine);
    if (this.text !== mine) throw Error('초안이 바뀌었어요. 다시 확인하세요.');
    if (!await this.refresh(true,mine)) throw Error('원문이 없어요. 초안을 확인하고 내 글로 저장하세요.');
  }

  isCopied = false;

  copied() {
    this.isCopied = true;
    this.recovery.update(undefined,'saved');
    this.retired = true;
  }

  close() {
    if (this.retired) return;
    this.retired = true;
    this.recovery.retire();
  }

  async persist() {
    const meta = this.meta();
    const key = JSON.stringify(meta);
    if (key === this.lastLayout && !this.layoutFailed) return;
    try {
      await this.data.remember(this.key, meta);
      this.lastLayout = key;
      this.layoutFailed = false;
    } catch {
      this.layoutFailed = true;
      this.status('배치를 저장하지 못했어요. 다시 저장하세요.');
    }
  }

  // Resolve each part against the latest committed parent, never the snapshot at mount time.
  commit(id: number, label: string, writes: Write[], replay?: TableReplay, detail?: HistoryDetail) {
    const write = writes[0];
    const joint = writes.length > 1;
    if (!write || !('text' in write) || (write.path !== this.origin && write.path !== this.path) || (joint && (replay || writes.slice(1).some(w=>w.path === this.path)))) {
      return Promise.reject(new Error('단 편집의 저장 대상을 확인하세요.'));
    }
    const run = this.queue.then(async () => {
      const index = this.frame.ids.indexOf(id);
      const { columns } = this.frame;
      if (index < 0) throw new Error('편집할 단이 바뀌었어요. 다시 여세요.');
      // Other columns still contain the old bytes of the interrupted cell.
      // Let that cell reconcile first, then flush the remaining live edits.
      if (this.unconfirmed && this.unconfirmed.id !== id)
        throw Error('이동한 노트의 저장을 확인하고 있어요. 잠시 뒤 다시 저장하세요.');
      if (columns.parts[index] !== write.expected) {
        if (joint) throw Error('단의 내용이 바뀌었어요. 올릴 줄을 다시 선택하세요.');
        if (columns.parts[index] === write.text) return;
        this.drafts.set(id, write.text);
        this.conflict = true;
        this.recover();
        throw new Error('단의 내용이 바뀌었어요. 초안을 복사하고 최신 본문을 여세요.');
      }
      const parts = [...columns.parts];
      parts[index] = write.text;
      try {
        if (!replay || !await this.replay(replay === 'undo', { index, text: write.text })) {
          await this.apply({ ...this.frame, columns: { ...columns, parts } }, label, true, writes.slice(1), detail, id);
        }
        this.drafts.delete(id);
        this.status('');
      } catch (error) {
        if (!joint) this.drafts.set(id, write.text);
        this.status(error instanceof Error ? error.message : '저장하지 못했어요. 다시 시도하세요.');
        throw error;
      } finally { this.recover(); }
    });
    // Return the rejection to EditorSave while keeping subsequent column saves runnable.
    this.queue = run.then(() => undefined, () => undefined);
    return run;
  }

  async apply(next: Frame, label: string, history = true, extra: Write[] = [], detail?: HistoryDetail, cell?:number): Promise<void> {
    if (this.retired) throw Error('편집기를 닫았어요. 노트를 다시 여세요.');
    if (this.conflict && this.outside === null && this.noteId && this.data.notes.has(this.noteId)) {
      const restored = await this.readCurrent();
      if (restored !== null) {
        this.outside = restored;
        // The write may have reached the renamed file before its readback failed.
        if (restored === this.unconfirmed?.text && this.unconfirmed.id === cell) this.expected = restored;
        this.unconfirmed = undefined;
        this.conflict = restored !== this.expected && !this.acceptHeader(restored);
      }
    }
    if (this.conflict) throw new Error('다른 곳에서 바뀌었어요. 초안을 복사하고 최신 본문을 여세요.');
    if (!verified(next.columns)) throw new Error(boundaryError);
    let text = columnText(this.header, next.columns);
    const joint = extra.length > 0;
    if (joint && text === this.expected) throw Error('넣을 줄이 바뀌었어요. 다시 선택하세요.');
    if (text !== this.expected) {
      let attempted = this.path;
      let submitted = false;
      const commit = async () => {
        if (this.noteId && !this.data.notes.has(this.noteId)) throw Error('노트가 없어졌어요. 초안을 확인하세요.');
        attempted = this.path;
        submitted = true;
        this.writing = text;
        this.recover('saving');
        try {
          await this.data.commit(label, [{path:attempted,text,expected:this.expected},...extra],
            joint ? {...detail,note:attempted} : detail);
        } finally { this.writing = undefined; }
      };
      let acceptedHeader = false;
      for (;;) {
        try {
          await commit();
          break;
        } catch (error) {
          if (joint) throw error;
          const actual = await this.readCurrent();
          if (actual === text) break;
          // The retry may itself have waited behind another rename.
          if (actual === this.expected && attempted !== this.path) continue;
          if (!acceptedHeader && actual !== null && actual !== this.expected && this.acceptHeader(actual)) {
            acceptedHeader = true;
            text = columnText(this.header,next.columns);
            continue;
          }
          this.unconfirmed = actual === null && submitted && cell !== undefined ? {id:cell,text} : undefined;
          this.outside = actual;
          this.conflict = actual !== this.expected;
          throw error;
        }
      }
      this.expected = text;
    }
    if (history && (!detail?.typingGroup || detail.typingGroup !== this.typingGroup)) {
      this.past.push(joint ? {...this.frame,store:true} : this.frame);
      if (this.past.length > 20) this.past.shift();
      this.future.length = 0;
    }
    this.typingGroup = detail?.typingGroup;
    this.frame = next;
    if (!this.retired) this.status('');
  }

  async replace(before: string, after: string) {
    const { header, columns } = columnDocument(after);
    if (this.failed || this.text !== before || this.expected !== before || header !== this.header ||
        JSON.stringify(columns.separators) !== JSON.stringify(this.frame.columns.separators)) throw Error(boundaryError);
    if (after !== before) await this.apply({ ...this.frame, columns }, '노트 바꾸기');
  }

  async replay(undo: boolean, grid?: { index: number; text: string }) {
    const [from, to] = undo ? [this.past, this.future] : [this.future, this.past];
    const current = this.frame;
    let i = from.length - 1;
    // Several grid restores may share one debounced save. Match the exact
    // snapshot without crossing a layout change or editing another column.
    if (grid) {
      for (; i >= 0; i--) {
        const frame = from[i];
        if (frame.store || frame.ids !== current.ids || frame.layout !== current.layout ||
            frame.columns.parts.some((part, j) => j !== grid.index && part !== current.columns.parts[j])) return false;
        if (frame.columns.parts[grid.index] === grid.text) break;
      }
    }
    if (i < 0) {
      if (grid || to.length || this.failed || this.live.size || !this.noteId) return false;
      const scope = {open:[this.path],noteBody:this.expected};
      if (undo) await this.data.undo(scope); else await this.data.redo(scope);
      return this.refresh();
    }
    const target = from[i];
    const wanted = columnText(this.header,target.columns);
    // A fresh text commit would clear the Store redo stack or fence off the joint undo.
    if (target.store || (!grid && wanted !== this.expected && (from.some(f=>f.store) || to.some(f=>f.store)))) {
      const scope = target.store ? {note:this.path,text:wanted} : {path:this.path,text:wanted};
      if (undo) await this.data.undo(scope); else await this.data.redo(scope);
      const actual = await this.data.read(this.path);
      if (actual === wanted) {
        this.moveFrame(from,to,wanted);
        return true;
      }
      if (actual !== this.expected) throw Error('다른 곳에서 바뀌었어요. 최신 본문을 확인하세요.');
      if (target.store) return false;
    }
    await this.apply(from[i], undo ? '노트 되돌리기' : '노트 다시 실행', false);
    to.push(current, ...from.splice(i + 1).reverse());
    from.pop();
    return true;
  }

  private moveFrame(from: HistoryFrame[], to: HistoryFrame[], text: string) {
    const {store,...frame} = from.pop()!;
    to.push({...this.frame,store});
    this.frame = frame;
    this.expected = text;
  }

  async readCurrent(): Promise<string|null> {
    if (this.noteId && !this.data.notes.has(this.noteId)) return null;
    let path, text;
    do {
      path = this.path;
      text = await this.data.read(path);
    } while (path !== this.path);
    // The index may still point at an old name now occupied by another note.
    if (this.noteId && text !== null && text !== this.expected && draftNoteId(this.expected) === this.noteId &&
        draftNoteId(text) !== this.noteId) return null;
    return text;
  }

  private acceptHeader(text: string) {
    const {header,body} = separateFrontmatter(text);
    if (body !== separateFrontmatter(this.expected).body) return false;
    this.header = header;
    this.expected = text;
    this.recover();
    return true;
  }

  async drain() {
    // An EditorSave draining a newer edit can enqueue another write after the first resolves.
    let pending;
    do {
      pending = this.queue;
      await pending;
    } while (pending !== this.queue);
  }

  async refresh(force = false, confirmed = force ? this.text : undefined, prepare?: (text:string)=>boolean) {
    await this.drain();
    const pending = this.queue, frame = this.frame;
    const text = await this.readCurrent();
    // Never adopt bytes from a read that overlapped a local write.
    if (pending !== this.queue || frame !== this.frame || text === null || this.retired) return false;
    if (force && this.text !== confirmed) throw Error('초안이 바뀌었어요. 다시 확인하세요.');
    // The save of the previous pane can arrive after this one restored its draft. Then nothing is in conflict.
    if (!force && !(this.conflict && text === this.text)) {
      if (text === this.expected || this.acceptHeader(text) || this.failed) return false;
      if (prepare && this.live.size > 1) {
        this.status('다른 단에 저장하지 않은 글이 있어요. 먼저 저장하세요.');
        return false;
      }
      if ((prepare && !prepare(text)) || this.live.size) return false;
      if (this.data.isDropAppend?.(this.path,this.expected,text)) {
        const {columns} = columnDocument(text);
        if (columns.parts.length===this.frame.ids.length) {
          this.past.push({...this.frame,store:true});
          this.future.length = 0;
          this.typingGroup = undefined;
          this.frame = {...this.frame,columns};
          this.expected = text;
          this.recover();
          return true;
        }
      }
      for (const [from,to] of [[this.past,this.future],[this.future,this.past]]) {
        const target = from.at(-1);
        if (target?.store && columnText(this.header,target.columns) === text) {
          this.moveFrame(from,to,text);
          this.recover();
          return true;
        }
      }
    }
    this.expected = text;
    this.unconfirmed = undefined;
    this.frame = this.parse(text);
    this.lastLayout = JSON.stringify(this.meta());
    this.past.length = this.future.length = 0;
    this.drafts.clear();
    this.live.clear();
    this.conflict = this.layoutFailed = false;
    this.recover();
    return true;
  }

  async settled(clean: boolean) {
    await this.drain();
    return clean && !this.failed && !this.live.size;
  }
}
