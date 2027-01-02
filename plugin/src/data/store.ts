import { publish } from '../util/fsLink';
import { jsonText, repairState, stateFiles } from './stateFiles';
import { objectParticle } from '../core/korean';
import { constants, existsSync } from 'node:fs';
import { copyFile, link, lstat, mkdir, open, readdir, rename, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { App, TAbstractFile, TFile } from 'obsidian';
import type { HistoryDetail, HistoryNotice, HistoryScope, TreeMove, Write } from '../contract';
import { draftPath } from './drafts';
import { applyBytes, type Guard, type RestoreRequest } from '../backup/restore';
import { archiveRoot, backupPath, BackupWindow } from './backup';
import { inNoteTree, isAttached } from '../core/noteTree';
import { separateFrontmatter } from '../core/markdown/serialize';
import { sha256 } from '../core/hash';
import { assertCurrent, assertExact, assertVaultPath, Conflict } from './conflict';
import { replaceFrontmatter, splitDocument, type Yaml } from './document';
import { assertLinksUtf8, isUtf8 } from './encoding';

class StaleMove extends Error {}

type Change = { path: string; iconKeys?: string[]; before: string | null; after: string | null };
type LinkChange = { path:string; before:string; after:string } | { path:string; unconfirmed:string };
type LinkHistory = Map<TreeMove,LinkChange[]>;
type HistoryEntry = HistoryDetail & { sourcePath?: string; label: string; changes: Change[]; moves?: TreeMove[]; links?:LinkHistory };

function movedPath(path:string, move:TreeMove) {
  return path===move.from || path.startsWith(move.from+'/') ? move.to+path.slice(move.from.length) : path;
}

// A concurrent edit to the surrounding prose must never become part of a rename.
function withoutLinks(text:string) {
  return bare(text).replace(/\r\n?/g,'\n').replace(/\[\[[^\]\n]*\]\]|\]\([^\n)]*\)/g,'\0');
}

function historyPaths(entry: HistoryEntry): string[] {
  return entry.changes.map(change => change.path).concat(
    entry.moves?.flatMap(move => [move.from, move.to, ...(move.create ? [move.create] : [])]) ?? []);
}

const journalFile = /^MI\/일지\/\d{4}\/\d{4}-(\d\d)-(\d\d)\.md$/;

const properties = /^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/;
// Writing in a note, a journal day or the memo of an issue. Undo elsewhere must not take it away unseen.
function writing(entry: HistoryEntry): boolean {
  return !entry.listAction && !entry.moves?.length && !!entry.changes.length && entry.changes.every(({path,before,after}) =>
    /^MI\/(?:노트|일지|이슈)\/.*\.md$/.test(path) && before !== null && after !== null &&
    before.replace(properties,'') !== after.replace(properties,''));
}

function replayIndex(stack: HistoryEntry[], backwards: boolean, path?: HistoryScope): number {
  const later = new Set<string>();
  const folders = new Set<string>();
  for (let i = stack.length - 1; i >= 0; i--) {
    const entry = stack[i];
    const paths = historyPaths(entry);
    const tables = paths.filter(target => target.endsWith('.steps.tsv'));
    let matches = entry.note !== undefined ? typeof path === 'object' && 'note' in path && path.note === entry.note :
      path === undefined ? true : typeof path === 'string' ? paths.includes(path) || entry.sourcePath === path : 'list' in path ? entry.listAction :
      'open' in path && (tables.length ? tables.every(target => path.open.includes(target)) :
        !writing(entry) || paths.every(target => path.open.includes(target)));
    // How Structure is grouped is not visible on the other screens.
    if (typeof path === 'object' && 'screen' in path && path.screen !== 'mi-structure' &&
        paths.every(target => /^MI\/\.mi\/(?:boards\/|structure\.json$)/.test(target))) matches = false;
    // A reopened column editor has no local frames. Only replay a standalone
    // body edit from the exact file version displayed, never creation or a move.
    if (typeof path === 'object' && 'open' in path && 'noteBody' in path) {
      const change = entry.changes[0];
      matches = matches && paths.length === 1 && writing(entry) &&
        (backwards ? change.after : change.before) === path.noteBody;
    }
    if (typeof path === 'object' && 'text' in path && path.text !== undefined) {
      const joint = 'note' in path;
      const change = entry.changes.find(c => c.path === (joint ? path.note : path.path));
      if (change && change.before !== null && change.after !== null) {
        const bodyChanged = separateFrontmatter(change.before).body !== separateFrontmatter(change.after).body;
        if (joint && matches && !bodyChanged) throw Error('이 뒤에 이슈 연결을 바꿨어요. 연결부터 확인하세요.');
        matches = bodyChanged && (backwards ? change.before : change.after) === path.text &&
          (joint ? matches : !entry.note && paths.length === 1);
      } else matches = false;
    }
    if (matches) {
      if (backwards && typeof path === 'string' && stack[i].changes.some(change =>
        change.path !== path && change.path !== entry.movedTo && change.before === null && journalFile.test(change.path))) return -1;
      // A later edit may have restored identical bytes or moved a containing folder.
      for (const target of paths) {
        if (later.has(target) || folders.has(target)) return -1;
        for (let slash = target.indexOf('/'); slash >= 0; slash = target.indexOf('/', slash + 1)) {
          if (later.has(target.slice(0, slash))) return -1;
        }
      }
      return i;
    }
    for (const target of paths) {
      later.add(target);
      for (let slash = target.indexOf('/'); slash >= 0; slash = target.indexOf('/', slash + 1)) {
        folders.add(target.slice(0, slash));
      }
    }
  }
  return -1;
}
// The adapter has no create-if-absent primitive. Serialize state creation across views of the same vault.
const repairs = new WeakMap<App['vault']['adapter'],Map<string,Promise<string|null>>>();
const stateWrites = new WeakMap<App['vault']['adapter'], Promise<void>>();
export const SAMPLE_CLEANUP = '예시 데이터 치우기';
export const HISTORY_LIMIT = 50;
const RECOVERY_PATH = 'MI/.mi/recovery.json';

function hidden(path: string): boolean {
  return path.split('/').some(part => part.startsWith('.'));
}

// A power cut can leave a file empty or full of zero bytes. It holds nothing to keep.
const blank = (text: string) => /^[\uFEFF\s\0]*$/.test(text);
const busy = (error: unknown) => ['EPERM','EBUSY','EACCES'].includes((error as NodeJS.ErrnoException)?.code ?? '');

const bare = <T extends string | null>(text: T) => (text?.startsWith('\ufeff') ? text.slice(1) : text) as T;

export class Store {
  private readonly typing = new BackupWindow();
  private queue = Promise.resolve();
  flushPresentations?: (path:string) => Promise<void>;
  private readonly past: HistoryEntry[] = [];
  private readonly future: HistoryEntry[] = [];

  private readonly reportedState = new Set<string>();

  constructor(
    private readonly app: App,
    private readonly changed: (path: string, text: string | null, iconKeys?: string[]) => void,
    private readonly yaml: Yaml,
    private readonly historyNotice?: HistoryNotice,
    private readonly existingIds: () => Iterable<string> = () => [],
  ) {}

  enqueue<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  private async readState(path:string, settings?:(raw:Record<string,unknown>)=>object):Promise<string|null> {
    const {adapter} = this.app.vault;
    const before = await adapter.exists(path) ? await adapter.read(path) : null;
    if (before === null) return null;
    const repaired = repairState(path,before,this.existingIds,settings);
    if (!repaired) return before;
    const active = repairs.get(adapter) ?? new Map<string,Promise<string|null>>();
    repairs.set(adapter,active);
    const pending = active.get(path);
    if (pending) return pending;
    const job = (async () => {
      const current = await adapter.read(path);
      if (current !== before) return current;
      const name = path.split('/').at(-1)!;
      if ('getFullPath' in adapter && typeof adapter.getFullPath === 'function') {
        // Preserve the original bytes even when a damaged file cannot decode as UTF-8.
        const disk = adapter.getFullPath.bind(adapter);
        const archive = disk(backupPath(name,folder=>existsSync(disk(folder))));
        await mkdir(dirname(archive),{recursive:true});
        await copyFile(disk(path),archive,constants.COPYFILE_EXCL);
      } else await this.backup(name,before,randomUUID());
      const next = jsonText(repaired,before,2);
      await this.writeHidden(path,latest => {
        assertExact(path,before,latest);
        return next;
      });
      if (!this.reportedState.has(path)) {
        this.reportedState.add(path);
        this.historyNotice?.(name + ' 설정이 깨져 원본을 보관하고 복구했어요.');
      }
      return next;
    })();
    active.set(path,job);
    try { return await job; }
    finally { active.delete(path); }
  }

  readPreferences(path:string, normalize:(raw:Record<string,unknown>)=>object) {
    return this.readState(path,normalize);
  }

  savePreferences(path:string, before:string|null, settings:object) {
    return this.writeHidden(path,current=>{
      assertExact(path,before,current);
      return jsonText({...JSON.parse(current ?? '{}'),...settings},current,2);
    });
  }

  async read(path: string): Promise<string | null> {
    assertVaultPath(path);
    if (stateFiles.has(path)) return this.readState(path);
    if (hidden(path)) {
      const { adapter } = this.app.vault;
      const text = await adapter.exists(path) ? await adapter.read(path) : null;
      return text !== null && path.endsWith('.json') && blank(text) ? null : text;
    }
    const file = this.app.vault.getFileByPath(path);
    return file ? this.app.vault.read(file) : null;
  }

  trashEmptySampleFolder(path:string):Promise<boolean> {
    return this.enqueue(async () => {
      assertVaultPath(path);
      const {vault} = this.app;
      const folder = vault.getFolderByPath(path);
      if (!folder || folder.children.length || !('getBasePath' in vault.adapter) ||
          typeof vault.adapter.getBasePath !== 'function') return false;
      // Obsidian's children list omits hidden files. Never trash a nonempty directory or a link.
      const disk = join(vault.adapter.getBasePath(),path);
      if (!(await lstat(disk)).isDirectory() || (await readdir(disk)).length ||
          folder.children.length || vault.getFolderByPath(path)!==folder) return false;
      await vault.trash(folder,false);
      return !await vault.adapter.exists(path);
    });
  }

  async attachmentMatches(path: string, expectedHash: string): Promise<boolean> {
    return !!await this.unchangedAttachment(path, expectedHash);
  }

  private async unchangedAttachment(path: string, expectedHash: string) {
    assertVaultPath(path);
    if (!path.startsWith('MI/첨부/')) throw new Error('첨부 파일 경로를 확인하세요.');
    const file = this.app.vault.getFileByPath(path);
    if (!file) return false;
    const {mtime, size} = file.stat;
    const hash = sha256(new Uint8Array(await this.app.vault.readBinary(file)));
    if (hash !== expectedHash || this.app.vault.getFileByPath(path) !== file ||
        file.stat.mtime !== mtime || file.stat.size !== size) return false;
    return file;
  }

  trashUnchangedAttachment(path: string, expectedHash: string): Promise<boolean> {
    return this.enqueue(async () => {
      const file = await this.unchangedAttachment(path, expectedHash);
      if (!file) return false;
      await this.app.vault.trash(file, false);
      return true;
    });
  }

  async ensureParent(path: string): Promise<void> {
    const parts = path.split('/').slice(0, -1);
    let folder = '';
    for (const part of parts) {
      folder = folder ? `${folder}/${part}` : part;
      if (hidden(folder)) {
        const { adapter } = this.app.vault;
        if (!await adapter.exists(folder)) {
          try { await adapter.mkdir(folder); }
          catch (error) { if (!await adapter.exists(folder)) throw error; }
        }
        continue;
      }
      if (!this.app.vault.getFolderByPath(folder)) {
        try {
          await this.app.vault.createFolder(folder);
        } catch (error) {
          if (!this.app.vault.getFolderByPath(folder)) throw error;
        }
      }
    }
  }

  async moveInternal(from:string,to:string):Promise<void> {
    const {adapter} = this.app.vault;
    if (!hidden(from) || !hidden(to)) throw Error('내부 저장 경로를 확인하세요.');
    assertVaultPath(from);
    assertVaultPath(to);
    // A removed document can leave a stale snapshot at the destination.
    if (await adapter.exists(to)) await adapter.trashLocal(to);
    if (await adapter.exists(from)) await adapter.rename(from,to);
  }

  async readHtml(path:string) {
    assertVaultPath(path);
    const file = this.app.vault.getFileByPath(path);
    if (!file || !inNoteTree(path) && !isAttached(path)) 
      throw Object.assign(Error('HTML 파일을 찾을 수 없어요. 트리에서 다시 여세요.'),{name:'NotFoundError'});
    return new Uint8Array(await this.app.vault.readBinary(file));
  }

  /** Swap a finished copy into place, so a crash or power cut leaves the old or the new text, never half of one. */
  private async writeHidden(path: string, update: (current: string | null) => string): Promise<void> {
    const { adapter } = this.app.vault;
    if (!('getFullPath' in adapter) || typeof adapter.getFullPath !== 'function') {
      if (await adapter.exists(path)) await adapter.process(path, update);
      else await adapter.write(path, update(null));
      return;
    }
    const disk: string = adapter.getFullPath(path);
    const load = async () => await adapter.exists(path) ? adapter.read(path) : null;
    // OneDrive leaves .tmp files alone.
    const copy = disk + '.tmp';
    for (let attempt = 0; ; attempt++) {
      const before = await load();
      const file = await open(copy, 'w');
      try {
        await file.writeFile(update(before), 'utf8');
        await file.sync();
      } finally { await file.close(); }
      const current = await load();
      if (current !== before) {
        if (attempt < 5) continue;
        throw new Conflict(path,before,current);
      }
      try { return await rename(copy, disk); }
      catch (error) {
        if (!busy(error)) throw error;
        // A sync client or virus scan holds the file for a moment.
        if (attempt < 5) { await new Promise(resolve => setTimeout(resolve, 50 << attempt)); continue; }
        // process() needs an existing file, and a new archive has none.
        if (before === null) await adapter.write(path, update(null));
        else await adapter.process(path, update);
        return;
      }
    }
  }

  // Publish a complete migration copy without replacing a board created in another window.
  async createBoardCopy(path: string, text: string): Promise<void> {
    assertVaultPath(path);
    const { adapter } = this.app.vault;
    if (!('getFullPath' in adapter) || typeof adapter.getFullPath !== 'function') {
      // The adapter-only path runs under enqueueState's shared vault queue.
      if (!await adapter.exists(path)) await adapter.write(path, text);
      return;
    }
    const target = adapter.getFullPath(path);
    const temp = target + '.' + randomUUID() + '.tmp';
    const file = await open(temp, 'wx');
    try {
      try { await file.writeFile(text); await file.sync(); }
      finally { await file.close(); }
      try { await publish({ link, copyFile, unlink }, temp, target); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
    } finally { await unlink(temp); }
  }

  async saveInternal(path: string, value: unknown): Promise<void> {
    assertVaultPath(path);
    await this.ensureParent(path);
    const text = JSON.stringify(value);
    if (hidden(path)) {
      await this.writeHidden(path, current => stateFiles.has(path) ? jsonText(value,current) : text);
      return;
    }
    const file = this.app.vault.getFileByPath(path);
    if (file) await this.app.vault.process(file, () => text);
    else await this.app.vault.create(path, text);
  }

  async loadInternal<T>(path: string, fallback: T): Promise<T> {
    const text = await this.read(path);
    return text === null ? fallback : JSON.parse(text) as T;
  }

  async updateInternal(path: string, update: (current: unknown) => unknown): Promise<void> {
    assertVaultPath(path);
    await this.ensureParent(path);
    const managed = stateFiles.has(path);
    if (managed) await this.read(path);
    await this.writeHidden(path, text => {
      const next = update(text === null || blank(text) ? {} : JSON.parse(text));
      return managed ? jsonText(next,text) : JSON.stringify(next);
    });
  }

  enqueueState(work: () => Promise<void>): Promise<void> {
    return this.enqueue(() => {
      const { adapter } = this.app.vault;
      const result = (stateWrites.get(adapter) ?? Promise.resolve()).then(work);
      stateWrites.set(adapter, result.catch(() => undefined));
      return result;
    });
  }

  async updateBackedState(path: string, update: (current: unknown) => boolean, assertTarget: () => void): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      const before = await this.read(path);
      const current: unknown = before === null ? {} : JSON.parse(before);
      assertTarget();
      if (!update(current)) return;
      if (before !== null) await this.backup(path, before, randomUUID());
      try {
        assertTarget();
        await this.replace(path, before, jsonText(current,before));
        return;
      } catch (error) {
        // Re-apply the key guard to fresh state if another writer won the file CAS.
        if (!(error instanceof Conflict) || attempt !== 0) throw error;
      }
    }
  }

  // The desktop trash operation can finish before the Vault removes its TFile.
  // Wait only for an absent file, never for an occupied path to become free.
  private async checkRecreation(path:string):Promise<void> {
    const vault = this.app.vault;
    const old = vault.getFileByPath(path);
    if (await vault.adapter.stat?.(path)) {
      if (old) throw new Conflict(path,null,await vault.read(old));
      throw Error('같은 이름의 파일이 있어요. 파일을 확인하세요. ('+path+')');
    }
    if (!old || vault.getFileByPath(path)!==old) return;
    await new Promise<void>(resolve=>{
      const finish = () => {
        clearTimeout(timer);
        vault.offref?.(ref);
        resolve();
      };
      const ref = vault.on('delete',file=>{ if (file.path===path) finish(); });
      const timer = setTimeout(finish,2000);
    });
    if (vault.getFileByPath(path)===old)
      throw Error('파일 삭제를 확인하고 있어요. 잠시 뒤 다시 시도하세요. ('+path+')');
  }

  private async replace(path: string, before: string | null, after: string | null): Promise<void> {
    if (hidden(path)) {
      const { adapter } = this.app.vault;
      if (before !== null && after !== null && await adapter.exists(path)) {
        await this.writeHidden(path, current => {
          assertExact(path, before, current);
          return after;
        });
      } else {
        assertExact(path, before, await this.read(path));
        if (after !== null) {
          await this.ensureParent(path);
          assertExact(path, null, await this.read(path));
          await this.writeHidden(path, current => {
            assertExact(path,null,current);
            return after;
          });
        } else if (before !== null && !await adapter.trashSystem(path)) {
          await adapter.trashLocal(path);
        }
      }
      return;
    }
    const file = this.app.vault.getFileByPath(path);
    if (!file) {
      assertExact(path, before, null);
      if (after !== null) {
        await this.ensureParent(path);
        if (await this.app.vault.adapter.stat?.(path))
          throw Error('같은 이름의 파일이 있어요. 파일을 확인하세요. ('+path+')');
        await this.app.vault.create(path, after);
      }
    } else if (after === null) {
      assertExact(path, before, await this.app.vault.read(file));
      const removed = await this.app.fileManager.trashFile(file);
      // Some desktop builds resolve without a boolean even after moving the file.
      if (!removed && await this.app.vault.adapter.exists(path)) throw new Error(`휴지통 이동을 확인하세요. (${path})`);
    } else {
      await this.assertUtf8(file, before);
      // Obsidian's read() drops a leading BOM but process() passes it through.
      await this.app.vault.process(file, current => {
        assertExact(path, bare(before), bare(current));
        return current.startsWith('\ufeff') ? '\ufeff' + bare(after) : after;
      });
    }
    // A column reads its parent frame, so verify the full file here, before advancing history.
    if (after !== null && inNoteTree(path) && path.endsWith('.md'))
      assertExact(path,bare(after),bare(await this.read(path)));
  }

  async backup(path: string, text: string, _id: string): Promise<void> {
    this.typing.clear(path);
    await this.replace(this.archivePath(path), null, text);
  }

  async keepVersion(path: string, text: string): Promise<void> {
    await this.replace(this.archivePath(path), null, text);
  }

  private archivePath(path: string): string {
    return backupPath(path, () => false, Date.now(), randomUUID());
  }

  private async recordRecovery(id: string, entry: unknown): Promise<void> {
    // This record only guards a save in progress. A damaged one must never stop every later save.
    const saved = await this.read(RECOVERY_PATH);
    if (saved !== null) {
      let valid = false;
      try {
        const records: unknown = JSON.parse(saved);
        valid = !!records && typeof records === 'object' && !Array.isArray(records);
      } catch { /* Kept in the archive below. */ }
      if (!valid) {
        await this.backup(RECOVERY_PATH, saved, id);
        await this.replace(RECOVERY_PATH, saved, '{}');
        this.historyNotice?.('저장 복구 기록이 깨져 MI/.mi/archive에 복사하고 새로 시작했어요.');
      }
    }
    await this.updateInternal(RECOVERY_PATH, records => {
      const entries = records as Record<string, unknown>;
      if (entry === null) delete entries[id];
      else entries[id] = entry;
      return entries;
    });
  }

  /** An old Korean encoding reads as replacement characters. Writing them back would destroy the original text. */
  private isUtf8(file: TFile, text: string | null): Promise<boolean> { return isUtf8(this.app,file,text); }

  private async assertUtf8(file: TFile, text: string | null): Promise<void> {
    if (!await this.isUtf8(file, text)) throw new Error('UTF-8이 아닌 파일이라 저장하지 않았어요. 메모장에서 UTF-8로 다시 저장한 뒤 여세요. (' + file.path + ')');
  }

  /** Trash takes files of any encoding. Their archive copy must be the same bytes, not broken letters. */
  private async archive(file: TFile, text: string, id: string): Promise<void> {
    if (await this.isUtf8(file, text)) return this.backup(file.path, text, id);
    const copy = this.archivePath(file.path);
    await this.ensureParent(copy);
    // The archive is hidden, so only the adapter reaches it.
    await this.app.vault.adapter.copy(file.path, copy);
  }

  private async apply(write: Write, before: string | null): Promise<string | null> {
    if ('text' in write || 'trash' in write) {
      const after = 'text' in write ? write.text : null;
      await this.replace(write.path, before, after);
      return after;
    }
    const file = this.app.vault.getFileByPath(write.path);
    if (!file || before === null) throw new Conflict(write.path, before, null);
    await this.assertUtf8(file, before);
    return bare(await this.app.vault.process(file, current => {
      assertExact(write.path, bare(before), bare(current));
      try { return this.withFields(current, write.fields); }
      catch (error) {
        // An order change writes several notes. Say which one stopped it.
        if (error instanceof Error && /머리말/.test(error.message)) error.message += ' (' + write.path + ')';
        throw error;
      }
    }));
  }

  private withFields(text: string, changes: Record<string, unknown>): string {
    const fields = { ...splitDocument(text, this.yaml).fields };
    for (const [key, value] of Object.entries(changes)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        throw new Error('파일 속성 이름을 확인하세요.');
      }
      if (value === undefined) delete fields[key];
      else fields[key] = value;
    }
    return replaceFrontmatter(text, fields, this.yaml);
  }

  commit(label: string, writes: Write[], detail?: HistoryDetail): Promise<void> {
    const submitted = structuredClone(writes);
    return this.enqueue(() => this.commitQueued(label, submitted, undefined, undefined, detail));
  }

  async restoreBackup(request:RestoreRequest, guard:Guard) {
    const {adapter}=this.app.vault;
    if (!('getBasePath' in adapter) || typeof adapter.getBasePath!=='function') throw Error('로컬 볼트에서 다시 시도하세요.');
    const root=adapter.getBasePath();
    let inverse:RestoreRequest;
    await this.enqueueState(async()=>{inverse=await applyBytes(root,request,guard,p=>adapter.trashLocal(p))});
    return inverse!;
  }

  async quarantineDrafts(bytes: string) {
    await this.enqueueState(async () => {
      await this.backup('drafts.json',bytes,randomUUID());
      await this.replace(draftPath,bytes,'{}');
    });
  }

  async saveDraft(label: string, draft: unknown): Promise<void> {
    await this.recordRecovery(randomUUID(), { label, draft });
  }

  // Trash a mixed subtree in one native operation. Never serialize binary data into history.
  trashBranch(path:string, files:string[], order?:Write):Promise<void> {
    return this.enqueue(async () => {
      assertVaultPath(path);
      const {vault} = this.app;
      const entry = vault.getAbstractFileByPath(path);
      if (!entry || !inNoteTree(path) || (!('children' in entry) && !files.includes(path))) {
        throw new Error('페이지가 이동했어요. 트리를 다시 확인하세요.');
      }
      await this.flushPresentations?.(path);
      await this.commitQueued('페이지 휴지통', order ? [order] : [], undefined, async () => {
        const expected = new Set(files);
        async function check(dir:string) {
          const contents = await vault.adapter.list(dir);
          for (const file of contents.files) {
            if (!expected.delete(file)) throw new Error('트리에 없는 파일이 있어요. 탐색기에서 폴더를 확인하세요.');
          }
          for (const child of contents.folders) await check(child);
        }
        // Archive before the final tree check so a file added during backup cannot be trashed unseen.
        for (const file of files) {
          if (!file.endsWith('.md') || (file !== path && !file.startsWith(path + '/'))) continue;
          const text = await this.read(file);
          if (text === null) throw new Conflict(file,null,null);
          await this.archive(vault.getFileByPath(file)!,text,randomUUID());
        }
        if ('children' in entry) await check(path);
        else expected.delete(path);
        if (expected.size || entry.path !== path || !vault.getAbstractFileByPath(path)) {
          throw new Error('페이지가 바뀌었어요. 트리에서 다시 확인하세요.');
        }
        await vault.trash(entry,false);
        if (vault.getAbstractFileByPath(path)) throw Error('휴지통으로 옮기지 못했어요. 파일과 권한을 확인하세요.');
      });
    });
  }

  /** Called by jobs already inside the store queue. */
  async commitQueued(label: string, writes: Write[], moves?: TreeMove[], trash?: () => Promise<void>,
    detail?: HistoryDetail & { stepVersions?: string[]; verify?: () => Promise<void> }): Promise<void> {
    if (!writes.length && !moves?.length && !trash) return;
    const paths = new Set<string>();
    for (const write of writes) {
      assertVaultPath(write.path);
      if (write.path === draftPath || write.path === RECOVERY_PATH || write.path.startsWith('MI/보관/') || write.path.startsWith(archiveRoot+'/')) {
        throw new Error(`내부 복구 경로에는 편집 내용을 저장할 수 없어요. (${write.path})`);
      }
      if (paths.has(write.path)) throw new Error(`한 작업에 같은 파일을 두 번 쓸 수 없어요. (${write.path})`);
      paths.add(write.path);
    }
    const id = randomUUID();
    // Persist the user's intended edits before checking for conflicts or changing files.
    await this.recordRecovery(id, { label, writes });
    // Undo keeps text. A file in another encoding can only come back from the trash itself.
    const bytesOnly = new Set<string>();
    const snapshots = await Promise.all(writes.map(async write => {
      const before = await this.read(write.path);
      if (before && journalFile.test(write.path) && /^\uFEFF?---[ \t]*(?:\r|\n)/.test(before)) {
        const {prefix,fields} = splitDocument(before,this.yaml);
        if (!prefix || (fields.mi_type != null && fields.mi_type !== 'journal') ||
            (fields.mi_id != null && fields.mi_id !== 'jr/'+write.path.slice(-13,-3))) {
          throw new Conflict(write.path,null,before);
        }
      }
      if (write.expected !== undefined) {
        try { assertCurrent(write.path, write.expected, before); }
        catch (error) {
          if (error instanceof Conflict && before !== null) await this.backup(write.path,before,id);
          throw error;
        }
      }
      const file = this.app.vault.getFileByPath(write.path);
      // Check before the archive copy, which would keep the same broken letters.
      if (file && !('trash' in write)) await this.assertUtf8(file, before);
      else if (file && !await this.isUtf8(file, before)) bytesOnly.add(write.path);
      return before;
    }));
    for (const [i,write] of writes.entries()) {
      const before = snapshots[i];
      if (before && stateFiles.has(write.path) && 'text' in write && /[\r\n]/.test(before)) {
        write.text = jsonText(JSON.parse(write.text),before);
      }
    }
    const typing = writes.length === 1 && !trash && !moves && (label === '노트 편집' || label === '일지 편집')
      && 'text' in writes[0] && writes[0].expected !== null;
    let archived = false;
    for (const [index, write] of writes.entries()) {
      const before = snapshots[index];
      // An untouched sample file ships with the plugin, so an archive copy would only be clutter.
      if (label === SAMPLE_CLEANUP) continue;
      if (before !== null && (!typing || this.typing.shouldSave(write.path,before))) {
        if (bytesOnly.has(write.path)) await this.archive(this.app.vault.getFileByPath(write.path)!,before,id);
        else await this.backup(write.path,before,id);
        archived = true;
      }
    }
    // A restart needs the whole text, not only the changed properties.
    const planned = writes.map((write, i) => 'fields' in write && snapshots[i] !== null ? { ...write, text: this.withFields(snapshots[i]!, write.fields) } : write);
    await this.recordRecovery(id, { label, writes: planned, before: snapshots, saving: true,
      // Moves and whole folders are not in the record, so a restart cannot finish those.
      finish: !moves && !trash || undefined });
    const changes: Change[] = [];
    try {
      for (const [index, write] of writes.entries()) {
        const before = snapshots[index];
        const after = await this.apply(write, before);
        if (before !== after) changes.push({ path: write.path, before, after,
          iconKeys: 'text' in write ? write.iconKeys : undefined });
      }
      await detail?.verify?.();
      await trash?.();
    } catch (error) {
      await this.rollback(changes.filter(change => !bytesOnly.has(change.path)),error);
      // The files are back to a known state. A restart must not finish this save.
      await this.recordRecovery(id, { label, writes, before: snapshots });
      if (error instanceof Conflict && error.actual !== null) await this.backup(error.path,error.actual,id);
      throw error;
    }
    const written = changes.slice();
    if (bytesOnly.size) {
      changes.splice(0,changes.length,...changes.filter(change => !bytesOnly.has(change.path)));
      this.historyNotice?.('UTF-8이 아닌 파일이라 되돌리기로는 꺼낼 수 없어요. 필요하면 휴지통에서 꺼내세요. (' + [...bytesOnly].join(', ') + ')');
    }
    if (typing && changes.length && changes[0].after !== null)
      this.typing.saved(changes[0].path,changes[0].after,archived);
    if (trash) this.future.length = 0;
    else if (changes.length || moves?.length || detail?.stepVersions?.length) {
      // One physical Plan write can contain several separately confirmed cells.
      // Keep the guide or legacy table conversion in the first logical edit.
      const versions = detail?.stepVersions;
      const table = writes[0];
      if (versions?.length && 'text' in table) {
        const rest = changes.filter(change => change.path !== table.path);
        let before = snapshots[0];
        for (const after of [...versions,table.text]) {
          const group = rest.splice(0);
          if (before !== after) group.push({ path:table.path, before, after });
          if (group.length) this.past.push({ label, changes:group });
          before = after;
        }
      } else {
        const group = changes.length === 1 && !moves ? detail?.typingGroup : undefined;
        const previous = this.past.at(-1);
        // A periodic save may split one typing group. Never cross a different writer or a joint edit.
        if (group && previous?.typingGroup === group && previous.changes[0].path === changes[0].path &&
            previous.changes[0].after === changes[0].before) previous.changes[0].after = changes[0].after;
        else this.past.push({ label, changes, moves, typingGroup:group, listAction: detail?.listAction, movedTo:detail?.movedTo, note: detail?.note, isSourceOpen: detail?.isSourceOpen });
      }
      if (this.past.length > HISTORY_LIMIT) this.past.splice(0,this.past.length - HISTORY_LIMIT);
      this.future.length = 0;
    }
    for (const change of written) this.changed(change.path, change.after, change.iconKeys);
    await this.clearRecovery(id);
    if (changes.length && detail?.otherTitles) {
      const undo = this.captureUndo()!;
      this.historyNotice?.('다른 날 ' + detail.otherTitles + '곳도 바꿨어요.', { label: '되돌리기', run: undo.run });
    }
  }

  /** After a crash or a power cut in the middle of a save: put back a note that was left empty or cut short. */
  async recoverInterrupted(showMissing?: (path:string,text:string)=>void): Promise<void> {
    const text = await this.read(RECOVERY_PATH);
    if (text === null || text === '{}') return;
    let records: Record<string, { saving?: boolean; finish?: boolean; changes?: unknown; writes?: unknown; before?: unknown[] }>;
    try { records = JSON.parse(text); } catch { return; }
    if (!records || typeof records !== 'object' || Array.isArray(records)) return;
    const kept: Record<string, unknown> = {};
    let restored = 0, unsaved = 0, finished = 0, archived = false;
    const recorded = (await this.app.vault.adapter.stat?.(RECOVERY_PATH))?.mtime;
    // A cut file ends anywhere, also inside a Korean letter or in zeroes.
    const cut = (path: string, current: string, after: string) => {
      if (blank(current)) return true;
      if (!bare(after).startsWith(bare(current).replace(/\uFFFD?\0*$/, ''))) return false;
      // Changed well after the save stopped: a person shortened it, so it is not ours to complete.
      const changed = this.app.vault.getFileByPath(path)?.stat?.mtime;
      return /[\0\uFFFD]$/.test(current) || !recorded || !changed || changed < recorded + 10_000;
    };
    const complete = async (path: string, current: string, before: unknown, after: string, id: string) => {
      const file = this.app.vault.getFileByPath(path);
      if (!file) return this.replace(path, current, after);
      if (!blank(current) && current !== before) {
        // Someone may have shortened the note on purpose. Keep that version too.
        await this.backup(path, current, id);
        archived = true;
      }
      // Not replace(): it refuses a file that is not valid UTF-8, which a cut letter is.
      await this.app.vault.process(file, latest => {
        if (bare(latest) !== bare(current)) throw new Conflict(path, current, latest);
        return latest.startsWith('\ufeff') ? '\ufeff' + bare(after) : after;
      });
    };
    for (const [id, entry] of Object.entries(records).reverse()) {
      const steps = (Array.isArray(entry?.changes) ? entry.changes : Array.isArray(entry?.writes) ?
        entry.writes.map((write, i) => {
          const before = entry.before?.[i];
          return { path: write?.path, before, after: write?.trash ? null : write?.text ??
            (entry.saving && typeof before === 'string' && write?.fields ? this.withFields(before, write.fields) : undefined) };
        }) : undefined) as
        { path: string; before?: string | null; after?: string | null }[] | undefined;
      if (!steps) { kept[id] = entry; continue; }
      try {
        // Nobody touched these files since. Write the rest, or an issue would stay without its journal line.
        const now = entry.finish ? await Promise.all(steps.map(step => this.read(step.path))) : [];
        if (entry.finish && steps.every(({ path, before, after }, i) => after !== undefined && (now[i] === after || now[i] === before ||
            typeof now[i] === 'string' && typeof after === 'string' && cut(path, now[i]!, after)))) {
          for (const [i, { path, before, after }] of steps.entries()) if (now[i] !== after && !(now[i] === null && await this.movedAway(after!))) {
            if (now[i] === before) await this.replace(path, now[i], after!);
            else await complete(path, now[i]!, before, after!, id);
            this.changed(path, after!);
            if (!hidden(path)) finished++;
          }
          continue;
        }
        for (const { path, before, after } of steps) {
          if (typeof path !== 'string' || hidden(path)) continue;
          // A property edit records no text. The version before it is the best copy left.
          const full = typeof after === 'string' ? bare(after) : after === undefined && typeof before === 'string' ? bare(before) : '';
          if (blank(full)) continue;
          const current = await this.read(path);
          if (current !== null && bare(current) === full) continue;
          if (current !== null && this.app.vault.getFileByPath(path) && (blank(current) || entry.saving && cut(path, current, full))) {
            await complete(path, current, before, full, id);
            this.changed(path, full);
            restored++;
          } else if (typeof after === 'string') {
            await this.backup(path, after, id);
            // An undo of an older version was recorded without `saving`.
            if (current === null && entry.saving && showMissing && inNoteTree(path) && path.endsWith('.md')) {
              this.historyNotice?.('원본이 없어 쓰던 글을 보관했어요. ' + path.split('/').pop(), {
                label:'보관한 글 보기', run:async()=>{ showMissing(path,after); },
              });
            } else if (entry.saving || current !== null && current !== before && cut(path, current, full)) unsaved++;
          }
        }
      } catch (error) {
        kept[id] = entry;
        console.error('MI Planner kept an interrupted save for the next start.', error);
      }
    }
    await this.saveInternal(RECOVERY_PATH, Object.fromEntries(Object.entries(kept).reverse()));
    const check = archived ? '고치기 전 글은 이전 글 보기에 있어요.' : '내용을 확인하세요.';
    if (finished) this.historyNotice?.('저장 중에 꺼진 글 ' + finished + '개를 마저 저장했어요. ' + check);
    if (restored) this.historyNotice?.('저장 중에 꺼져 비었던 글 ' + restored + '개를 되살렸어요. ' + check);
    if (unsaved) this.historyNotice?.('저장이 끝나기 전에 꺼진 글 ' + unsaved + '개를 보관에 남겼어요. 이전 글 보기에서 확인하세요.');
  }

  /** A new note that was written before the crash may have been moved since. A second one would share its number. */
  private async movedAway(text: string): Promise<boolean> {
    const id = /^mi_id:.*$/m.exec(separateFrontmatter(text).header)?.[0];
    if (!id) return false;
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (!/^MI\/(?!보관\/|휴지통\/)/.test(file.path)) continue;
      if (separateFrontmatter(await this.app.vault.cachedRead(file)).header.split(/\r?\n/).includes(id)) return true;
    }
    return false;
  }

  private async clearRecovery(id: string): Promise<void> {
    try {
      await this.recordRecovery(id, null);
    } catch (error) {
      console.warn('MI Planner could not clear a completed recovery record.', error);
    }
  }

  private async rollback(changes: Change[], cause: unknown): Promise<void> {
    const errors: unknown[] = [];
    for (const change of [...changes].reverse()) {
      try {
        await this.replace(change.path, change.after, change.before);
        this.changed(change.path, change.before, change.iconKeys);
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) {
      throw Object.assign(new Error('일부 변경을 복원하지 못했어요. MI/.mi/archive와 MI/보관, 복구 기록을 확인하세요.'), { cause, errors });
    }
  }

  /** Windows refuses to rename a folder while any program holds a file inside it. */
  async renameEntry(entry: TAbstractFile, to: string, capture?:Map<string,string>, replay=false): Promise<void> {
    const {path} = entry;
    if (!replay) await assertLinksUtf8(this.app,path,to,capture);
    // A virus scan or a sync client lets go within a moment. PowerPoint does not.
    for (const wait of [100, 300, 600, 1000, 2000, 0]) {
      try {
        // FileManager would resolve identical links a second time, including links edited since the move.
        if (replay && this.app.vault.rename) return await this.app.vault.rename(entry,to);
        return await this.app.fileManager.renameFile(entry, to);
      }
      catch (error) {
        if (!busy(error) || !this.app.vault.getAbstractFileByPath(path)) throw error;
        if (wait) await new Promise(resolve => setTimeout(resolve, wait));
      }
    }
    const {vault} = this.app;
    const adapter = vault.adapter as typeof vault.adapter & { getFullPath(path: string): string };
    const files = vault.getFiles().filter(file => file.path === path || file.path.startsWith(path + '/'));
    let holder = '';
    for (const file of files.slice(0, 500)) {
      const full = adapter.getFullPath(file.path);
      // Renaming a file to its own name changes nothing and fails only when another program holds it.
      try { await rename(full, full); }
      catch (error) { if (busy(error)) { holder = file.name; break; } }
    }
    throw new Error(holder ? '다른 프로그램이 ' + holder + objectParticle(holder) + ' 열고 있어 이름이나 위치를 바꾸지 못했어요. 그 파일을 닫고 다시 시도하세요.' :
      '다른 프로그램이 이 폴더를 쓰고 있어 이름이나 위치를 바꾸지 못했어요. 폴더를 연 프로그램을 닫고 다시 시도하세요.');
  }

  private relocating = false;
  get moving(): boolean { return this.relocating; }
  canReplayTree(redo:boolean):boolean {
    const stack = redo ? this.future : this.past;
    return !!stack[stack.length-1]?.moves;
  }

  private async captureLinks(move:TreeMove, originals:Map<string,string>, changes:LinkChange[]) {
    const vault=this.app.vault as App['vault'] & {getConfig?(name:string):unknown};
    const pending=new Map(originals);
    const cache=this.app.metadataCache as App['metadataCache'] & {isCacheClean?():boolean};
    // renameFile may resolve before the link writer. A disabled setting can still prompt for this move.
    const automatic=vault.getConfig?.('alwaysUpdateLinks')!==false;
    const start=performance.now();
    for (let delay=0; pending.size; delay=Math.min(500,delay*2 || 25)) {
      const elapsed=performance.now()-start;
      if (elapsed>=4000 || elapsed>=(automatic ? 1000 : 250) && cache?.isCacheClean?.()!==false) break;
      if (delay) await new Promise(resolve=>setTimeout(resolve,delay));
      for (const [path,before] of pending) {
        const destination=movedPath(path,move);
        const file=vault.getFileByPath(destination);
        try {
          if (!file) throw Error('Missing link source');
          const after=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await vault.readBinary(file));
          if (before===after) continue;
          if (withoutLinks(before)!==withoutLinks(after)) throw Error('Concurrent edit');
          changes.push({path,before,after});
        } catch {
          this.historyNotice?.('링크 변경을 기록하지 못했어요. 다음 파일을 확인하세요. '+destination);
        }
        pending.delete(path);
      }
    }
    // A late writer cannot be distinguished from a person editing the file. Check it on replay,
    // but never manufacture an after image or overwrite that file.
    if (automatic) for (const [path,before] of pending) changes.push({path,unconfirmed:sha256(before)});
  }

  private async restoreLinks(move:TreeMove, changes:LinkChange[], reverse:boolean) {
    const {vault}=this.app;
    const skipped:string[]=[];
    for (const change of changes) {
      const path=reverse ? change.path : movedPath(change.path,move);
      const file=vault.getFileByPath(path);
      try {
        if (!file) throw Error('Missing link source');
        const bytes=Buffer.from(await vault.readBinary(file));
        if ('unconfirmed' in change) {
          if (sha256(bytes)!==change.unconfirmed) skipped.push(path);
          continue;
        }
        const expected=reverse ? change.after : change.before;
        const wanted=reverse ? change.before : change.after;
        if (!bytes.equals(Buffer.from(expected))) throw Error('Link source changed');
        await this.backup(path,expected,randomUUID());
        await vault.process(file,current=>{
          if (file.path!==path) throw Error('Link source moved');
          assertExact(path,expected,current);
          return wanted;
        });
        if (!Buffer.from(await vault.readBinary(file)).equals(Buffer.from(wanted))) throw Error('Link write failed');
        if (path.startsWith('MI/')) this.changed(path,bare(wanted));
      } catch {
        skipped.push(path);
      }
    }
    if (skipped.length) this.historyNotice?.('링크를 복원하지 못했어요. 다음 파일을 확인하세요. '+skipped.join(', '));
  }

  private async relocate(moves: TreeMove[], backwards: boolean, action: () => Promise<void>, links:LinkHistory): Promise<void> {
    const done: TreeMove[] = [];
    const vault = this.app.vault;
    const step = async (move:TreeMove, reverse:boolean) => {
      const {from, to, create} = move;
      const src = reverse ? to : from, dst = reverse ? from : to;
      for (const path of [src, dst, ...(create ? [create] : [])]) {
        const attachment = move.importAttachment && path === from && from.startsWith('MI/첨부/') &&
          inNoteTree(to) && vault.getFileByPath(src);
        if (path.split('/').some(part => !part || part.startsWith('.')) || /[\\:\x00-\x1f]/.test(path)
          || (!attachment && /^MI\/(보관|첨부)\//.test(path))) throw new Error('노트 경로를 확인하세요.');
      }
      await this.flushPresentations?.(src);
      const file = vault.getAbstractFileByPath(src);
      if (!file || vault.getAbstractFileByPath(dst)) throw new StaleMove('이동할 파일 또는 같은 이름의 항목을 확인하세요. (' + dst + ')');
      const created = create && !reverse ? await vault.createFolder(create) : undefined;
      const recorded=links.get(move);
      const originals=new Map<string,string>();
      try { await this.renameEntry(file, dst, originals, !!recorded); }
      catch (error) {
        if (created && !created.children.length) await this.app.fileManager.trashFile(created);
        throw error;
      }
      if (recorded) await this.restoreLinks(move,recorded,reverse);
      else {
        const changes:LinkChange[]=[];
        links.set(move,changes);
        await this.captureLinks(move,originals,changes);
      }
      if (reverse && create) {
        const folder = vault.getFolderByPath(create);
        if (folder && !folder.children.length) {
          try { await this.app.fileManager.trashFile(folder); }
          catch (error) {
            await this.renameEntry(file, src, undefined, true);
            await this.restoreLinks(move,links.get(move)!,false);
            throw error;
          }
        }
      }
    };
    this.relocating = true;
    try {
      for (const move of backwards ? [...moves].reverse() : moves) {
        await step(move, backwards);
        done.push(move);
      }
      await action();
    } catch (cause) {
      const errors: unknown[] = [];
      for (const move of done.reverse()) {
        try { await step(move, !backwards); } catch (error) { errors.push(error); }
      }
      if (errors.length) throw Object.assign(new Error('경로 복원에 실패했어요. 이동한 파일과 MI/.mi/archive, MI/보관을 확인하세요.'), {cause, errors});
      throw cause;
    } finally { this.relocating = false; }
  }

  treeCommit(moves: TreeMove[], writes: () => Promise<Write[]>, capture?:(undo:()=>Promise<void>)=>void): Promise<void> {
    const links:LinkHistory=new Map();
    return this.enqueue(() => this.relocate(moves, false, async () => {
      const prior = this.past.at(-1);
      await this.commitQueued('노트 트리 편집', await writes(), moves);
      if (prior !== this.past.at(-1)) this.past.at(-1)!.links=links;
      if (capture && prior !== this.past.at(-1)) {
        // A file drop owns both the binary and its rank. Never replay the rank in isolation.
        const entry = this.past.pop()!;
        capture(()=>this.replay([entry],[],true,entry));
      }
    },links));
  }

  isDropAppend(path:string,before:string,after:string) {
    const entry = this.past.at(-1);
    return entry?.label==='노트에 파일 넣기' && entry.note===path &&
      entry.changes[0]?.before===before && entry.changes[0].after===after;
  }

  captureUndo(createdPath?: string | { path:string; before:string }) {
    const entry = this.past[this.past.length - 1];
    if (!entry) return;
    // Escape cancels just this autosave (including its journal links), with no redo entry.
    if (typeof createdPath === 'object') {
      const { path, before } = createdPath;
      if (!entry.changes.some(change => change.path === path && change.before === before)) return;
      return { label: entry.label, run: () => this.replay(this.past, [], true, entry, path) };
    }
    // An abandoned creation must never become a redo command.
    if (createdPath && !entry.changes.some(change => change.path === createdPath && change.before === null && change.after !== null)) return;
    return {
      label: entry.label,
      requireSource: (open: () => boolean, sourcePath?: string) => {
        entry.isSourceOpen = open;
        // Trashing a detached issue changes only the issue file. The journal still owns the shortcut.
        entry.sourcePath = sourcePath;
      },
      run: () => this.replay(this.past, createdPath ? [] : this.future, true, entry),
    };
  }

  undo(path: HistoryScope | undefined): Promise<void> { return this.replay(this.past, this.future, true, undefined, path); }
  redo(path: HistoryScope | undefined): Promise<void> { return this.replay(this.future, this.past, false, undefined, path); }

  private replay(from: HistoryEntry[], to: HistoryEntry[], backwards: boolean, expected?: HistoryEntry, path?: HistoryScope): Promise<void> {
    return this.enqueue(async () => {
      const index = expected ? from.length - 1 : replayIndex(from, backwards, path);
      const entry = from[index];
      if (expected && entry !== expected) throw new Error('그 뒤에 편집한 내용이 있어요. 최근 변경부터 되돌리세요.');
      if (!entry) {
        if (path !== undefined && !(typeof path === 'object' && 'text' in path))
          this.historyNotice?.(backwards ? '여기서 되돌릴 변경이 없어요.' : '여기서 다시 실행할 변경이 없어요.');
        return;
      }
      if (entry.isSourceOpen && !entry.isSourceOpen()) {
        this.historyNotice?.('작업한 일지를 열고 다시 시도하세요.');
        return;
      }
      const id = randomUUID();
      const desired = entry.changes.map(change => backwards
        ? {...change, before:change.after, after:change.before} : {...change});
      if (backwards) desired.reverse();
      const applied: Change[] = [];
      const replayWrites = async () => {
        for (const change of desired) {
          if (change.before === null && !hidden(change.path)) await this.checkRecreation(change.path);
          const current = await this.read(change.path);
          // Navigation and other preferences may have changed since the icons did.
          if (change.iconKeys && current && current !== change.before) {
            const state = JSON.parse(current);
            const before = JSON.parse(change.before ?? '{}'), after = JSON.parse(change.after ?? '{}');
            for (const key of change.iconKeys) {
              if (!isDeepStrictEqual(state?.[key],before[key])) throw new Conflict(change.path,change.before,current);
              state[key] = after[key];
            }
            change.before = current;
            change.after = jsonText(state,current);
          } else if (!hidden(change.path) && change.before?.startsWith('\ufeff')) {
            // A pack can supply the BOM explicitly. Vault.read omits it.
            assertExact(change.path,bare(change.before),bare(current));
          } else assertExact(change.path, change.before, current);
        }
        await this.recordRecovery(id, { label: entry.label, changes: desired, saving: true, finish: !entry.moves?.length || undefined });
        try {
          for (const change of desired) {
            if (change.before !== null) await this.backup(change.path, change.before, id);
            await this.replace(change.path, change.before, change.after);
            applied.push(change);
          }
          if (backwards && entry.moves?.length) await this.relocate(entry.moves, true, async () => {}, entry.links!);
        } catch (error) {
          await this.rollback(applied, error);
          await this.recordRecovery(id, { label: entry.label, changes: desired });
          throw error;
        }
      };
      try {
        if (!backwards && entry.moves?.length) await this.relocate(entry.moves, false, replayWrites, entry.links!);
        else await replayWrites();
      } catch (error) {
        // Editors own matching text frames and retry them after the user resolves a conflict.
        if (entry.note !== undefined || (typeof path === 'object' && 'text' in path)) throw error;
        if (!backwards || expected || !(error instanceof Conflict || error instanceof StaleMove)) throw error;
        from.splice(index,1);
        await this.clearRecovery(id);
        const name = entry.moves?.at(-1)?.to ?? entry.listAction ?? entry.label;
        if (!this.historyNotice) throw error;
        this.historyNotice(name + ' 변경을 되돌릴 수 없어 건너뛰었어요. 파일을 확인하세요.');
        return;
      }
      from.splice(index, 1);
      to.push(entry);
      for (const change of applied) {
        let path = change.path;
        if (backwards && entry.moves) for (const move of [...entry.moves].reverse()) {
          if (path === move.to || path.startsWith(move.to + '/')) path = move.from + path.slice(move.to.length);
        }
        this.changed(path, change.after, change.iconKeys);
      }
      await this.clearRecovery(id);
      // A replay scoped to one file is the page on screen, where the change itself is visible.
      const unseen = typeof path === 'object' && !('text' in path) &&
        !('open' in path && applied.every(change => path.open.includes(change.path)));
      // An issue made from a journal goes to the trash with its line. The page does not show that.
      const removed = typeof path === 'string' && applied.some(change => change.path !== path && change.after === null);
      if (removed || typeof path !== 'string' && (unseen || entry.listAction || applied.some(change => journalFile.test(change.path)))) {
        const what = entry.listAction ?? entry.label;
        const particle = objectParticle(what);
        if (backwards && to === this.future) {
          this.historyNotice?.(what + particle + ' 되돌렸어요.', {
            label: '다시 실행', run: () => this.replay(this.future, this.past, false, entry),
          });
        } else if (!backwards) this.historyNotice?.(what + particle + ' 다시 실행했어요.');
      }
    });
  }
}
