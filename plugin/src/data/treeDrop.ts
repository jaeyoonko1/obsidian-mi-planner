import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { basename, isAbsolute, relative, sep } from 'node:path';
import type { App, FileSystemAdapter } from 'obsidian';
import type { TreeDrop } from '../contract';
import { inNoteTree, notesRoot, treePath } from '../core/noteTree';
import { moveEntry } from './folderNotes';
import type { Store } from './store';

interface Disk {
  realpath(path:string):Promise<string>;
  lstat(path:string):Promise<{isFile():boolean;size:number;mtimeMs:number;ino:number;mode:number}>;
  readFile(path:string):Promise<Buffer>;
  writeFile(path:string,bytes:Uint8Array,options:{flag:'wx'}):Promise<void>;
}

const retained = '복사는 됐지만 원본을 휴지통으로 보내지 못했어요. 원본은 그대로 있어요.';
const changed = '파일이 바뀌었어요. 원본과 볼트 파일을 확인하세요.';
const invalid = '파일 탐색기에서 파일만 끌어 놓으세요. 폴더는 넣을 수 없어요.';

// Yield between chunks instead of blocking the renderer on a large deck.
async function fingerprint(bytes:Uint8Array) {
  const hash = createHash('sha256'), chunk = 4 * 1024 * 1024;
  for (let start = 0; start < bytes.length; start += chunk) {
    if (start) await new Promise(resolve=>setTimeout(resolve,0));
    hash.update(bytes.subarray(start,start+chunk));
  }
  return bytes.length + ':' + hash.digest('hex');
}

export function fileDrop(app:App, store:Store, disk:Disk=fs):TreeDrop {
  const {vault} = app;
  return async (ctx,source,target,zone,copy) => {
    const {name,path:original} = source;
    if (!isAbsolute(original) || basename(original) !== name || !inNoteTree(target) ||
        !inNoteTree(notesRoot+'/'+name) || /[\\/:*?"<>|\x00-\x1f]/.test(name)) throw Error(invalid);
    const stat = await disk.lstat(original);
    if (!stat.isFile()) throw Error(invalid);
    const root = await disk.realpath((vault.adapter as FileSystemAdapter).getBasePath());
    const real = await disk.realpath(original);
    // path.relative on Windows compares drive and path components case-insensitively.
    const local = relative(root,real);
    const inside = !isAbsolute(local) && local !== '..' && !local.startsWith('..'+sep);
    const rename = inside && !copy;
    let from = name;
    if (rename) {
      const path = local.split(sep).join('/');
      const file = vault.getFileByPath(path) ?? (process.platform==='win32' &&
        vault.getFiles().find(entry=>entry.path.toLowerCase()===path.toLowerCase()));
      if (!file) throw Error('볼트에서 원본을 찾지 못했어요. 파일 위치를 확인하세요.');
      from = file.path;
    }
    let expected = '';
    let undoOrder: (()=>Promise<void>) | undefined;
    let savedOrder: string | undefined;
    let created: {path:string; check:()=>void} | undefined;
    function version(path:string) {
      const file = vault.getFileByPath(path);
      if (!file) throw Error(changed);
      const {size,mtime} = file.stat;
      return {file,check:()=>{
        if (vault.getFileByPath(path) !== file || file.stat.size !== size || file.stat.mtime !== mtime) throw Error(changed);
      }};
    }
    async function verified(path:string) {
      const {file,check} = version(path);
      const bytes = new Uint8Array(await vault.readBinary(file));
      if (await fingerprint(bytes) !== expected) throw Error(changed);
      check();
      return bytes;
    }
    async function checkOrder() {
      if (savedOrder !== undefined && await store.read(treePath) !== savedOrder)
        throw Error('트리 순서가 바뀌었어요. 최근 변경부터 되돌리세요.');
    }
    async function removeCopy(path:string) {
      await store.enqueue(async()=>{
        const file = vault.getFileByPath(path);
        if (!file || !created) throw Error(changed);
        await verified(path);
        await checkOrder();
        created.check();
        try {
          await vault.trash(file,false);
          if (vault.getFileByPath(path)) throw Error(changed);
        } catch (cause) {
          throw Object.assign(Error('볼트 파일을 휴지통으로 보내지 못했어요. 파일과 권한을 확인하세요.'),{cause});
        }
      });
    }
    const path = await moveEntry(ctx,from,target,zone,{
      exists:p=>vault.adapter.exists(p),
      apply:async (moves,writes)=>{
        const attachment = rename && from.startsWith('MI/첨부/') && moves.find(move=>move.from===from);
        if (attachment) attachment.importAttachment = true;
        try {
          await store.treeCommit(moves,async()=>{
            const changes = await writes();
            const order = changes.find(write=>write.path===treePath);
            if (order && 'text' in order) savedOrder = order.text;
            return changes;
          },undo=>{undoOrder=undo});
        } catch (cause) {
          // Binary creation runs outside the store's Markdown rollback.
          if (created) {
            savedOrder = undefined;
            try {
              await removeCopy(created.path);
              for (const move of moves) if (move.create) await ctx.data.tree!.prune(move.create);
            } catch (cleanup) {
              throw Object.assign(Error('복사를 되돌리지 못했어요. 원본과 볼트 파일을 확인하세요.'),{cause,cleanup});
            }
          }
          throw cause;
        }
      },
      create:rename ? undefined : async dest=>{
        const bytes = await disk.readFile(original);
        if (bytes.length !== stat.size) throw Error(changed);
        expected = await fingerprint(bytes);
        if (await vault.adapter.exists(dest)) throw Error('같은 이름이 생겼어요. 다시 넣으세요.');
        const buffer = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
          ? bytes.buffer as ArrayBuffer : Uint8Array.from(bytes).buffer;
        const file = await vault.createBinary(dest,buffer);
        const versionAtCreation = version(dest);
        if (versionAtCreation.file !== file) throw Error(changed);
        created = {path:dest,check:versionAtCreation.check};
        await verified(dest);
      },
    });
    // A folder note moves as a branch. Its existing tree history guards the reverse rename.
    const check = vault.getFileByPath(path) ? version(path).check : undefined;
    if (rename) return {path,undo:async()=>{check?.(); await undoOrder?.()}};

    let moved = false;
    if (!copy) {
      try {
        const before = await disk.lstat(original);
        if (!ctx.trashItem || !before.isFile() || !(before.mode & 0o222) || real.startsWith('\\\\') ||
            stat.ino !== before.ino || stat.mtimeMs !== before.mtimeMs || stat.size !== before.size ||
            await disk.realpath(original) !== real ||
            await fingerprint(await disk.readFile(original)) !== expected) throw Error(changed);
        await verified(path);
        const after = await disk.lstat(original);
        check?.();
        if (!after.isFile() || before.ino !== after.ino || before.mtimeMs !== after.mtimeMs ||
            before.size !== after.size || !(after.mode & 0o222)) throw Error(changed);
        await ctx.trashItem(original);
        moved = true;
      } catch {
        // The verified vault copy remains a normal, undoable copy.
        ctx.notify(retained);
      }
    }
    return {path,warning:!copy && !moved ? retained : undefined,undo:async()=>{
      await ctx.office?.flush(path);
      check?.();
      await checkOrder();
      if (moved) {
        const bytes = await verified(path);
        try {
          await disk.writeFile(original,bytes,{flag:'wx'});
          if (await fingerprint(await disk.readFile(original)) !== expected) throw Error(changed);
        } catch {
          throw Error('원본을 복원하지 못했어요. 같은 이름의 파일과 쓰기 권한을 확인하세요. 볼트 파일은 그대로 있어요.');
        }
      }
      await removeCopy(path);
      await undoOrder?.();
    }};
  };
}
