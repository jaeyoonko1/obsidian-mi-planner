import type { App } from 'obsidian';
import { randomUUID } from 'node:crypto';
import type { Draft, SaveStatus } from '../editor/save';
import type { Store } from './store';
import { assertVaultPath } from './conflict';

export const draftPath = 'MI/.mi/drafts.json';
type SavedDraft = Draft & { path: string };
const localKey = 'mi-planner.pending-drafts';
const maxLocalChars = 512 * 1024;
type LocalStore = Pick<App,'loadLocalStorage'|'saveLocalStorage'>;
type Entry = { id: string; path: string; draft?: Draft; durable: boolean; state: SaveStatus };

function decode(value: unknown): Map<string, SavedDraft> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('초안 목록 형식 오류');
  const result = new Map<string, SavedDraft>();
  for (const [id, item] of Object.entries(value)) {
    if (!/^[\da-f-]{36}$/i.test(id) || !item || typeof item.path !== 'string' ||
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

  private localDrafts = new Map<string,SavedDraft>();
  private warned = false;

  constructor(private readonly store: Store, private readonly notice: (message:string)=>void,
    private readonly local?: LocalStore) {}

  // The vault-scoped cache bridges the debounce and pending disk writes. Never truncate
  // a document or evict another pane to fit the synchronous budget.
  private checkpoint(id:string, draft?:SavedDraft) {
    if (!this.local?.saveLocalStorage) return;
    const previous = this.localDrafts.get(id);
    if (previous?.text===draft?.text && previous?.before===draft?.before) return;
    try {
      if (draft) {
        let size = draft.text.length + (draft.before?.length ?? 0);
        for (const [key,value] of this.localDrafts)
          if (key!==id) size += value.text.length + (value.before?.length ?? 0);
        if (size>maxLocalChars) throw Error('Draft exceeds the local recovery budget');
        this.localDrafts.set(id,draft);
      } else this.localDrafts.delete(id);
      this.local.saveLocalStorage(localKey,this.localDrafts.size ? Object.fromEntries(this.localDrafts) : null);
    } catch (error) {
      if (previous) this.localDrafts.set(id,previous);
      else this.localDrafts.delete(id);
      if (!this.warned) {
        this.warned = true;
        console.warn('MI Planner could not checkpoint pending text.',error);
        this.notice('임시 저장 공간이 부족해요. 저장됨을 확인한 뒤 창을 닫으세요.');
      }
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
          this.notice('초안 목록이 깨져 보관에 복사했어요. drafts.json을 확인하세요.');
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
    const durable = new Set(saved.keys());
    for (const [id,item] of this.localDrafts) saved.set(id,item);
    for (const [id,{path,...draft}] of saved) {
      const entry: Entry = {id,path,draft,durable:durable.has(id),state:'conflict'};
      this.entries.set(id,entry);
      this.available.push(entry);
    }
  }

  get paths() { return [...new Set(this.available.map(entry=>entry.path))]; }
  get states() { return this.entries.values(); }

  pendingField(path: string) {
    const id = randomUUID();
    this.entries.set(id,{id,path,durable:false,state:'pending'});
    this.changed();
    return () => {
      if (this.entries.delete(id)) this.changed();
    };
  }

  open(path: string) {
    let index = this.available.length - 1;
    while (index >= 0 && this.available[index].path !== path) index--;
    const prior = index < 0 ? undefined : this.available.splice(index,1)[0];
    const entry: Entry = prior ? {...prior} : {id:randomUUID(),path,durable:false,state:'saved'};
    if (prior) this.entries.set(entry.id, entry);
    let retired = false;
    const update = (draft?: Draft, state: SaveStatus = draft ? 'failed' : 'saved') => {
      if (retired && this.entries.get(entry.id) !== entry) return;
      const changed = entry.state !== state;
      entry.state = state;
      entry.draft = draft;
      this.checkpoint(entry.id,draft ? {path,...draft} : undefined);
      if (draft) this.entries.set(entry.id,entry);
      else {
        this.entries.delete(entry.id);
        const i = this.available.indexOf(entry);
        if (i >= 0) this.available.splice(i,1);
      }
      if (state === 'conflict' || state === 'failed') entry.durable = true;
      if (entry.durable) {
        this.pending.set(entry.id,draft ? {path,...draft} : null);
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
            if (item) records.set(id,item);
            else records.delete(id);
          }
          return Object.fromEntries(records);
        }));
        for (const [id,item] of batch) if (this.pending.get(id) === item) this.pending.delete(id);
      } catch (error) {
        console.error('MI Planner draft persistence failed.',error);
        this.notice('초안을 저장하지 못했어요. 창을 닫기 전에 글을 복사하고 저장 공간을 확인하세요.');
      }
    });
    return this.writing;
  }
}
