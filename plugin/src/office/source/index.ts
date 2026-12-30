import type { FileSystemAdapter, TFile, Vault } from 'obsidian';
import { readFileSync } from 'node:fs';
import { backupPath } from '../../data/backup';
import { createHash } from 'node:crypto';
import { EncryptedZip, openZip } from '../ooxml/zip';
import { isZip } from './signature';

export interface OfficePolicy { edit: boolean; copy: boolean; export: boolean; cache: boolean }
export interface OfficeOpenResult { bytes: Uint8Array; policy: OfficePolicy; revision: string }
export interface OfficeSource {
  id: string;
  label: string;
  matches(file: OfficeFileRef, head: Uint8Array): boolean;
  open(file: OfficeFileRef): Promise<OfficeOpenResult>;
  save(file: OfficeFileRef, bytes: Uint8Array, revision: string): Promise<{ revision: string }>;
}
export interface OfficeFileRef { path: string; name: string; size: number; mtime: number }
export class ProtectedDocument extends Error {
  constructor() { super('보호된 문서'); }
}

export class BrokenDocument extends Error {
  constructor() { super('파일이 깨졌어요. 원본을 다시 복사하세요.'); }
}

export class UnknownDocument extends Error {
  constructor() { super('문서가 보호되었거나 파일이 손상됐을 수 있어요. PowerPoint에서 열어 권한을 확인하고 원본을 다시 복사하세요.'); }
}

function containerError(head: Uint8Array) {
  if (![0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].every((byte,i) => head[i] === byte)) {
    return head.length < 30 || isZip(head) ? new BrokenDocument() : new UnknownDocument();
  }
  // A compound file may be an older unencrypted presentation. Check the Office stream names.
  const bytes = Buffer.from(head.buffer, head.byteOffset, head.byteLength);
  return bytes.includes('EncryptionInfo\0', 512, 'utf16le') && bytes.includes('EncryptedPackage\0', 512, 'utf16le')
    ? new ProtectedDocument() : new UnknownDocument();
}

const providers = new Map<string,OfficeSource>();
export function registerOfficeSource(source: OfficeSource): () => void {
  if (!source.id || source.id === 'vault' || providers.has(source.id)) throw new Error('문서 소스 ID를 확인하세요.');
  providers.set(source.id,source);
  return () => { if (providers.get(source.id) === source) providers.delete(source.id); };
}

export function resolveOfficeSource(file: OfficeFileRef, head: Uint8Array, fallback: OfficeSource): OfficeSource {
  for (const source of providers.values()) if (source.matches(file,head.slice(0,512))) return source;
  if (fallback.matches(file,head)) return fallback;
  throw containerError(head);
}

const revisionOf = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
const writes = new Map<string,Promise<void>>();

async function read(vault: Vault, file: OfficeFileRef) {
  const target = vault.getFileByPath(file.path);
  if (!target) throw new Error('파일이 이동되었어요. 다시 열어 주세요.');
  // An async read waits behind Obsidian's tab layout (about 65 ms for any size).
  // shortcut: files over 32 MB stay async so a slow disk cannot freeze the window.
  const adapter = vault.adapter as Partial<FileSystemAdapter> | undefined;
  if (adapter?.getFullPath && target.stat.size <= 32 * 1024 * 1024) return new Uint8Array(readFileSync(adapter.getFullPath(file.path)));
  return new Uint8Array(await vault.readBinary(target));
}

export async function ensureParent(vault: Vault, path: string) {
  let folder = '';
  for (const part of path.split('/').slice(0,-1)) {
    folder = folder ? folder+'/'+part : part;
    if (vault.getAbstractFileByPath(folder)) continue;
    try { await vault.createFolder(folder); }
    catch (error) { if (!vault.getAbstractFileByPath(folder)) throw error; }
  }
}

async function backup(vault: Vault, file: OfficeFileRef, data: Uint8Array) {
  const path = backupPath(file.path, folder => !!vault.getAbstractFileByPath(folder) || !!vault.getFileByPath(folder + '/' + file.path + '.bak'));
  await ensureParent(vault,path);
  await vault.createBinary(path,new Uint8Array(data).buffer);
}

export async function createUnique(vault: Vault, path: string, bytes: Uint8Array, exact = false) {
  if (exact) {
    if (await vault.adapter?.exists(path) || vault.getAbstractFileByPath(path)) {
      throw new Error('같은 이름의 PPT가 있어요. 제목을 바꾸세요.');
    }
    return vault.createBinary(path,new Uint8Array(bytes).buffer);
  }
  let name = path;
  for (let n=2; vault.getAbstractFileByPath(name); n++) name = path.replace(/(\.[^.]+)$/, ' ('+n+')$1');
  return vault.createBinary(name, new Uint8Array(bytes).buffer);
}

export function vaultSource(vault: Vault): OfficeSource {
  return createVaultSource(vault);
}

function createVaultSource(vault: Vault, initial?: Uint8Array): OfficeSource {
  const backedUp = new Set<string>();
  return {
    id:'vault', label:'볼트',
    matches: (file,head) => /\.p[op]tx$/i.test(file.name) && isZip(head),
    async open(file) {
      const bytes = initial ?? await read(vault,file);
      initial = undefined;
      if (!this.matches(file,bytes)) throw containerError(bytes);
      if (bytes.length < 30) throw new BrokenDocument();
      // Never trust a flag in an unverified local header. Normal decks are parsed only once.
      if (bytes[6] & 1) {
        try { openZip(bytes); }
        catch (error) {
          if (error instanceof EncryptedZip) throw new ProtectedDocument();
          if (!(error instanceof Error) || !error.message.startsWith('ZIP ')) throw error;
        }
        throw new BrokenDocument();
      }
      return { bytes, policy:{edit:true,copy:true,export:true,cache:true}, revision:revisionOf(bytes) };
    },
    async save(file,bytes,revision) {
      if (!/\.pptx$/i.test(file.name) || !isZip(bytes)) throw new ProtectedDocument();
      const previous = writes.get(file.path) ?? Promise.resolve();
      let release!: () => void;
      const pending = new Promise<void>(resolve => { release = resolve; });
      writes.set(file.path,pending);
      try {
        await previous;
        const verify = async () => {
          const current = await read(vault,file);
          if (!isZip(current) || revisionOf(current) !== revision)
            throw new Error('다른 곳에서 파일이 변경되었어요. 원본을 확인하고 다시 여세요.');
          return current;
        };
        if (!backedUp.has(file.path)) {
          await backup(vault,file,await verify());
          backedUp.add(file.path);
        }
        await verify();
        const target = vault.getFileByPath(file.path);
        if (!target) throw new ProtectedDocument();
        await vault.modifyBinary(target,new Uint8Array(bytes).buffer);
        return {revision:revisionOf(bytes)};
      } finally {
        release();
        if (writes.get(file.path) === pending) writes.delete(file.path);
      }
    },
  };
}

export function fileRef(file: TFile): OfficeFileRef {
  // Obsidian mutates the same TFile when it or an ancestor moves.
  return { get path() { return file.path; }, get name() { return file.name; },
    get size() { return file.stat.size; }, get mtime() { return file.stat.mtime; } };
}

export async function openOffice(vault: Vault, file: OfficeFileRef) {
  const raw = await read(vault,file);
  const fallback = createVaultSource(vault,raw);
  const source = resolveOfficeSource(file,raw,fallback);
  const opened = await source.open(file);
  if (!isZip(opened.bytes) || typeof opened.revision !== 'string' || !opened.revision) throw new ProtectedDocument();
  const policy = Object.freeze({
    edit:opened.policy?.edit === true, copy:opened.policy?.copy === true,
    export:opened.policy?.export === true, cache:opened.policy?.cache === true,
  });
  let revision = opened.revision;
  let saved = policy.cache ? opened.bytes : null;
  return {
    bytes:opened.bytes, policy, protected:source !== fallback, get path() { return file.path; },
    async save(bytes: Uint8Array) {
      if (!policy.edit) throw new Error('읽기 전용 문서입니다.');
      const before = saved;
      const result = await source.save({...file},bytes,revision);
      revision = result.revision;
      if (!before) return;
      saved = bytes;
      // Bind undo to this write, never a later session revision.
      return async () => { await source.save({...file},before,result.revision); };
    },
  };
}
