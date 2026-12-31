import { separateFrontmatter } from '../core/markdown/serialize';
import type { App } from 'obsidian';
import { isDeepStrictEqual } from 'node:util';
import { randomUUID } from 'node:crypto';
import type { Draft, SaveStatus } from '../editor/save';
import type { Store } from './store';
import { assertVaultPath } from './conflict';
import { flushLocalSoon } from './localFlush';

export const draftPath = 'MI/.mi/drafts.json';
type SavedDraft = Draft & { path: string; noteId?: string };
const localKey = 'mi-planner.pending-drafts';
const maxLocalChars = 512 * 1024;
type LocalStore = Pick<App,'loadLocalStorage'|'saveLocalStorage'>;
type Entry = { id: string; noteId?:string; path: string; draft?: Draft; durable: boolean; state: SaveStatus };

export function draftNoteId(text:string) {
  const {header} = separateFrontmatter(text);
  return /(?:^|[{,])[ \t]*["']?mi_id["']?[ \t]*:[ \t]*["']?(N-\d+)["']?(?=[ \t]*(?:#|[,}]|$))/m.exec(header)?.[1];
}

function decode(value: unknown): Map<string, SavedDraft> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('초안 목록 형식 오류');
  const result = new Map<string, SavedDraft>();
  for (const [id, item] of Object.entries(value)) {
    if (!/^[\da-f-]{36}$/i.test(id) || !item || typeof item.path !== 'string' || (item.noteId !== undefined && typeof item.noteId !== 'string') ||
        !/^MI\/(?!보관\/|첨부\/).+\.md$/i.test(item.path) || item.path.includes('/.') || typeof item.text !== 'string' ||
        (item.before !== null && typeof item.before !== 'string')) throw Error('초안 내용 형식 오류');
    assertVaultPath(item.path);
    result.set(id,item);
  }
  return result;
}

// A pane leases one record. Retired panes may finish saving, but cannot change a reassigned lease.
export class Drafts {
  private readonly entries = new Map<string,Entry>();
  private readonly available: Entry[] = [];
  private readonly pending = new Map<string,SavedDraft | null>();
  private timer?: ReturnType<typeof setTimeout>;
  private deadline?: ReturnType<typeof setTimeout>;
  private writing = Promise.resolve();
  changed = () => {};

  private diskDrafts = new Map<string,SavedDraft>();
  private localDrafts = new Map<string,SavedDraft>();
  private warned = false;

  constructor(private readonly store: Store, private readonly notice: (message:string)=>void,
    private readonly local?: LocalStore) {}

  // The vault-scoped cache bridges the debounce and pending disk writes. Never truncate
  // a document or evict another pane to fit the synchronous budget.
  private checkpoint(id:string, draft?:SavedDraft) {
    if (!this.local?.saveLocalStorage) return false;
    const previous = this.localDrafts.get(id);
    if (isDeepStrictEqual(previous,draft)) return true;
    try {
      // Other windows may have checkpointed their own panes since load().
      const latest = decode(this.local.loadLocalStorage(localKey) ?? {});
      // The previous plugin instance may have removed it after its save arrived.
      if (latest.has(id) && !isDeepStrictEqual(latest.get(id),previous)) throw Error('Draft changed in another window');
      if (draft) {
        let size = draft.text.length + (draft.before?.length ?? 0);
        for (const [key,value] of latest)
          if (key!==id) size += value.text.length + (value.before?.length ?? 0);
        if (size>maxLocalChars) throw Error('Draft exceeds the local recovery budget');
        latest.set(id,draft);
      } else latest.delete(id);
      this.local.saveLocalStorage(localKey,latest.size ? Object.fromEntries(latest) : null);
      flushLocalSoon();
      if (draft) this.localDrafts.set(id,draft);
      else this.localDrafts.delete(id);
      return true;
    } catch (error) {
      if (!this.warned) {
        this.warned = true;
        console.warn('MI Planner could not checkpoint pending text.',error);
        this.notice('임시 저장 공간이 부족해요. 저장됨을 확인한 뒤 창을 닫으세요.');
      }
      return false;
    }
  }

  async load() {
    let saved = new Map<string,SavedDraft>();
    try {
      const bytes = await this.store.read(draftPath);
      if (bytes !== null) {
        try { saved = decode(JSON.parse(bytes)); }
        catch {
          await this.store.quarantineDrafts(bytes);
          this.notice('초안 목록이 깨졌어요. MI/.mi/archive에서 drafts.json.bak을 확인하세요.');
        }
      }
    } catch (error) {
      console.error('MI Planner could not read or preserve drafts.',error);
      this.notice('초안 목록을 읽지 못했어요. drafts.json과 폴더 권한을 확인하세요.');
    }
    try {
      this.localDrafts = decode(this.local?.loadLocalStorage?.(localKey) ?? {});
    } catch (error) {
      console.warn('MI Planner could not read pending text.',error);
      this.notice('임시 저장한 글을 읽지 못했어요. 마지막으로 쓴 줄을 확인하세요.');
    }
    this.diskDrafts = new Map(saved);
    for (const [id,item] of this.localDrafts) saved.set(id,item);
    for (const [id,{path,noteId,...draft}] of saved) {
      const legacy = draftNoteId(draft.before ?? draft.text);
      const entry: Entry = {id,path,noteId:noteId ?? legacy,draft,durable:this.diskDrafts.has(id),state:'conflict'};
      this.entries.set(id,entry);
      this.available.push(entry);
    }
  }

  get paths() { return [...new Set(this.available.map(entry=>entry.path))]; }
  get states() { return this.entries.values(); }

  /** The file already holds this text, for example because the previous window's save arrived late. */
  settle(path: string, text: string) {
    for (const entry of this.available.filter(item=>item.path===path && item.draft?.text===text)) {
      const slot = this.claim(this.available.indexOf(entry),path);
      slot.update(undefined,'saved');
      slot.retire();
    }
  }

  pendingField(path: string) {
    const id = randomUUID();
    this.entries.set(id,{id,path,durable:false,state:'pending'});
    this.changed();
    return () => {
      if (this.entries.delete(id)) this.changed();
    };
  }

  open(path: string, noteId?: string) {
    let index = this.available.length - 1;
    while (index >= 0) {
      const item = this.available[index];
      if (noteId ? item.noteId === noteId : item.path === path && !item.noteId) break;
      index--;
    }
    return this.claim(index,path,noteId);
  }

  private claim(index: number, path: string, noteId?: string) {
    const prior = index < 0 ? undefined : this.available.splice(index,1)[0];
    const entry: Entry = prior ? {...prior,path} : {id:randomUUID(),path,noteId,durable:false,state:'saved'};
    if (prior) this.entries.set(entry.id, entry);
    let retired = false;
    const update = (draft?: Draft, state: SaveStatus = draft ? 'failed' : 'saved') => {
      if (retired && this.entries.get(entry.id) !== entry) return;
      const changed = entry.state !== state;
      entry.state = state;
      entry.draft = draft;
      const saved = draft && {path:entry.path,...(entry.noteId ? {noteId:entry.noteId} : {}),...draft};
      const local = this.checkpoint(entry.id,saved);
      if (draft) this.entries.set(entry.id,entry);
      else {
        this.entries.delete(entry.id);
        const i = this.available.indexOf(entry);
        if (i >= 0) this.available.splice(i,1);
      }
      if (state === 'conflict' || state === 'failed' || (draft && !local)) entry.durable = true;
      if (entry.durable) {
        this.pending.set(entry.id,saved ?? null);
        entry.durable = !!draft;
        if (!draft || retired) void this.flush();
        else {
          // A continuously active pane must not postpone every other pane's recovery.
          this.deadline ??= setTimeout(()=>void this.flush(),700);
          clearTimeout(this.timer);
          this.timer = setTimeout(()=>void this.flush(),300);
        }
      }
      if (changed) this.changed();
    };
    return {
      draft: prior?.draft, update,
      move: (next:string) => {
        if (entry.path === next || retired) return;
        entry.path = next;
        if (entry.draft) {
          update(entry.draft,entry.state);
          this.changed();
        }
      },
      retire: () => {
        retired = true;
        if (entry.draft) this.available.push(entry);
        void this.flush();
      },
    };
  }

  flush(): Promise<void> {
    clearTimeout(this.timer);
    clearTimeout(this.deadline);
    this.deadline = undefined;
    if (!this.pending.size) return this.writing;
    this.writing = this.writing.then(async () => {
      if (!this.pending.size) return;
      const batch = new Map(this.pending);
      try {
        await this.store.enqueueState(() => this.store.updateInternal(draftPath, current => {
          const records = decode(current);
          for (const [id,item] of batch) {
            if (!isDeepStrictEqual(records.get(id),this.diskDrafts.get(id))) {
              if (!item) continue; // Resolving this pane must leave a newer recovery record alone.
              throw Error('Draft changed in another window');
            }
            if (item) records.set(id,item);
            else records.delete(id);
          }
          return Object.fromEntries(records);
        }));
        for (const [id,item] of batch) {
          if (item) this.diskDrafts.set(id,item);
          else this.diskDrafts.delete(id);
          if (this.pending.get(id) !== item) continue;
          this.pending.delete(id);
          // A smaller, older local copy must not shadow a successful disk fallback.
          if (item && this.localDrafts.has(id) && !isDeepStrictEqual(item,this.localDrafts.get(id))) this.checkpoint(id);
        }
      } catch (error) {
        console.error('MI Planner draft persistence failed.',error);
        this.notice('초안을 저장하지 못했어요. 창을 닫기 전에 글을 복사하고 저장 공간을 확인하세요.');
      }
    });
    return this.writing;
  }
}
