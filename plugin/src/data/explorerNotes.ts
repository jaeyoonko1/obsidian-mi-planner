import { TFile, TFolder, type Plugin, type TAbstractFile } from 'obsidian';
import type { Context } from '../contract';
import { basename, dirname, folderBody, join, notesRoot } from '../core/noteTree';
import type { MiSettings } from '../settings';
import { assertLinksUtf8 } from './encoding';
import { ensureFolderNote, isTreeMoving, moveEntry, newChild } from './folderNotes';

export function explorerNotes(plugin: Plugin, ctx: Context, settings: () => MiSettings, refresh: () => void) {
  const { vault, workspace, fileManager } = plugin.app;
  const syncing = new WeakSet<TAbstractFile>();
  const original = new WeakMap<TAbstractFile, string>();
  const pending = new Set<number>();
  function later(ms: number, action: () => void) {
    const id = window.setTimeout(() => { pending.delete(id); action(); }, ms);
    pending.add(id);
  }
  plugin.register(() => { for (const id of pending) window.clearTimeout(id); });

  function inScope(path: string) {
    if (!path || path === '/' || /^MI\/(보관|첨부|\.mi)(\/|$)/.test(path)) return false;
    return settings().explorerVaultWide || path.startsWith(notesRoot + '/');
  }
  function body(folder: string) {
    return inScope(folder) ? vault.getFileByPath(folderBody(folder)) : null;
  }
  function isBody(path: string) {
    const folder = dirname(path);
    return inScope(folder) && path === folderBody(folder);
  }
  function run(action: () => Promise<unknown>, message: string) {
    void action().catch(error => {
      console.error('MI Planner explorer operation failed.', message, error);
      ctx.notify(error instanceof Error && /[가-힣]/.test(error.message) ? error.message : message);
    });
  }
  function open(folder: string, tab = false) {
    const file = body(folder);
    if (file) run(() => workspace.getLeaf(tab ? 'tab' : false).openFile(file, { active: true }),
      '폴더 노트를 열지 못했어요. 파일 위치를 확인하세요.');
  }
  function create(path: string) {
    run(() => ensureFolderNote(ctx, path), '폴더 노트를 만들지 못했어요. 이름과 쓰기 권한을 확인하세요.');
  }
  function move(source: string, target: string) {
    if (inScope(source) && inScope(target)) run(() => moveEntry(ctx, source, target, 'in'),
      '노트를 옮기지 못했어요. 대상 폴더와 파일 이름을 확인하세요.');
  }

  plugin.registerEvent(workspace.on('file-menu', (menu, entry, source) => {
    if (!source.startsWith('file-explorer')) return;
    const office = ctx.office;
    if (entry instanceof TFolder && office && settings().officeEnabled) {
      menu.addItem(option => option.setTitle('새 프레젠테이션').setIcon('presentation').onClick(() => {
        if (entry.isRoot() || vault.getFolderByPath(entry.path) === entry) {
          run(() => office.create(entry.path), 'PPT를 만들지 못했어요. 폴더 권한을 확인하세요.');
        }
      }));
    }
    if (!inScope(entry.path)) return;
    const folder = entry instanceof TFolder;
    if (!folder && (!(entry instanceof TFile) || entry.extension !== 'md')) return;
    const initial = entry.path;
    const path = !folder && isBody(initial) ? dirname(initial) : initial;
    const item = (title: string, icon: string, action: () => void) =>
      menu.addItem(option => option.setTitle(title).setIcon(icon).onClick(() => {
        if (inScope(path) && vault.getAbstractFileByPath(initial) === entry) action();
      }));
    if (!folder && ctx.data.canConvert?.(initial)) item('MI 노트로 바꾸기','file-text',()=>ctx.assignNumber(initial));
    item('새 하위 노트', 'file-plus', () => run(() => newChild(ctx, path),
      '하위 노트를 만들지 못했어요. 폴더 이름과 쓰기 권한을 확인하세요.'));
    if (folder || path !== initial) {
      if (body(path)) item('폴더 노트 열기', 'file-text', () => open(path));
      else item('폴더 노트 만들기', 'file-plus', () => create(path));
    } else item('폴더 노트로 바꾸기', 'folder-plus', () => create(path));
  }));

  plugin.registerEvent(vault.on('create', entry => {
    refresh();
    if (!(entry instanceof TFolder) || !settings().firstRunDone || !settings().explorerAutoCreate ||
        !inScope(entry.path) || isTreeMoving(ctx.data)) return;
    // Let a bulk import, a store write or an inline rename populate the folder first.
    later(650, () => {
      if (settings().explorerAutoCreate && inScope(entry.path) && !isTreeMoving(ctx.data) &&
          vault.getFolderByPath(entry.path) === entry && !entry.children.length) create(entry.path);
    });
  }));
  plugin.registerEvent(vault.on('delete', refresh));

  async function syncName(entry: TAbstractFile, oldPath: string) {
    const path = entry.path;
    let other: TAbstractFile | null;
    let target: string;
    if (entry instanceof TFolder && basename(oldPath) !== entry.name) {
      other = vault.getFileByPath(join(path, basename(oldPath) + '.md'));
      target = folderBody(path);
    } else if (entry instanceof TFile && entry.extension === 'md' && isBody(oldPath) &&
               dirname(path) === dirname(oldPath) && !isBody(path)) {
      other = entry.parent;
      target = join(dirname(dirname(path)), entry.basename);
    } else return;
    if (!other || !inScope(target)) return;
    // Leave the name different rather than let Obsidian rewrite a file in another encoding.
    await assertLinksUtf8(plugin.app,other.path,target);
    syncing.add(other);
    try {
      if (vault.getAbstractFileByPath(target)) throw new Error('같은 이름이 있어 동기화하지 못했어요. 다른 이름을 선택하세요.');
      await fileManager.renameFile(other, target);
    } catch (error) {
      // Keep a conflicting sibling from becoming the apparent body of the renamed folder.
      if (entry.path === path && !vault.getAbstractFileByPath(oldPath)) {
        syncing.add(entry);
        try { await assertLinksUtf8(plugin.app,entry.path,oldPath); await fileManager.renameFile(entry, oldPath); }
        catch (restore) { throw Object.assign(new Error('원래 이름을 복원하지 못했어요. 폴더와 본문을 확인하세요.'), {error,restore}); }
        finally { syncing.delete(entry); }
      }
      throw error;
    } finally {
      syncing.delete(other);
    }
  }
  plugin.registerEvent(vault.on('rename', (entry, oldPath) => {
    refresh();
    const path = entry.path;
    if (syncing.has(entry) || isTreeMoving(ctx.data) || !inScope(oldPath) || !inScope(path)) return;
    if (!original.has(entry)) original.set(entry, oldPath);
    // Let Obsidian finish the first rename and its link rewrite before starting the second.
    later(100, () => {
      if (entry.path !== path) return;
      const from = original.get(entry);
      original.delete(entry);
      if (from && vault.getAbstractFileByPath(path) === entry && inScope(path) && inScope(from))
        run(() => syncName(entry, from), '이름을 동기화하지 못했어요. 폴더와 본문 파일 이름을 확인하세요.');
    });
  }));

  const displayedIds = new WeakMap<TFile, string | undefined>();
  plugin.registerEvent(plugin.app.metadataCache.on('changed', file => {
    if (displayedIds.has(file) && displayedIds.get(file) !== noteId(file.path)) refresh();
  }));
  function noteId(path: string) {
    const file = vault.getFileByPath(path);
    const id = file && plugin.app.metadataCache.getFileCache(file)?.frontmatter?.mi_id;
    const current = typeof id === 'string' && ctx.data.notes.get(id)?.path === path ? id : undefined;
    if (file) displayedIds.set(file, current);
    return current;
  }
  return { body, isBody, inScope, open, move, noteId };
}
