import type { ZipArchive } from '../ooxml/zip';
import { attrs, elements, escape, local, parse, type Xml } from './xml';

export interface ClipRel { id: string; type: string; target: string; external: boolean }
export interface ClipPart { path: string; contentType: string; bytes: Uint8Array; rels: ClipRel[] }

export const typesPath = '[Content_Types].xml';
export const documentRels = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
export const packageNs = 'http://schemas.openxmlformats.org/package/2006';
export const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n';
export const encode = (s: string) => new TextEncoder().encode(s);
export function decode(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    throw new Error('클립보드 XML이 UTF-8 형식이 아닙니다. 다시 복사하세요.');
  }
}

export function required(zip: ZipArchive, path: string): Uint8Array {
  const bytes = zip.read(path);
  if (!bytes) throw new Error('클립보드에 필요한 파일이 없습니다. 원본을 다시 복사하세요.');
  return bytes;
}

export function relPath(path: string): string {
  const pos = path.lastIndexOf('/') + 1;
  return path.slice(0, pos) + '_rels/' + path.slice(pos) + '.rels';
}

// Relationship targets remain relative on the wire. Never dereference external URIs.
export function targetPath(owner: string, target: string): string {
  const result = target.startsWith('/') ? [] : owner.split('/').slice(0, -1);
  for (const segment of target.split('#')[0].split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      if (!result.pop()) throw new Error('클립보드 관계가 패키지 범위를 벗어납니다. 다시 복사하세요.');
    } else result.push(segment);
  }
  return result.join('/');
}

export function relationships(zip: ZipArchive, owner: string): ClipRel[] {
  const bytes = zip.read(relPath(owner));
  if (!bytes) return [];
  const ids = new Set<string>();
  return elements(parse(decode(bytes))).filter(n => local(n) === 'Relationship').map(n => {
    const { Id: id, Type: type, Target: target, TargetMode } = attrs(n);
    if (!id || !type || !target || ids.has(id)) throw new Error('클립보드 관계 정보가 잘못되었습니다. 다시 복사하세요.');
    ids.add(id);
    return { id, type, target, external: TargetMode === 'External' };
  });
}

export function rootPart(zip: ZipArchive, type: string): string {
  const rel = relationships(zip, '').find(r => !r.external && r.type.endsWith('/' + type));
  if (!rel) throw new Error('클립보드의 시작 파일을 찾을 수 없습니다. 다시 복사하세요.');
  return targetPath('', rel.target);
}

export function relBytes(rels: ClipRel[]): Uint8Array {
  const body = rels.map(r => `<Relationship Id="${escape(r.id)}" Type="${escape(r.type)}" Target="${escape(r.target)}"${r.external ? ' TargetMode="External"' : ''}/>`).join('');
  return encode(declaration + `<Relationships xmlns="${packageNs}/relationships">${body}</Relationships>`);
}

export function contentTypes(zip: ZipArchive): (path: string) => string {
  const types = parse(decode(required(zip, typesPath)));
  const overrides = new Map<string, string>(), defaults = new Map<string, string>();
  for (const node of elements(types)) {
    const a = attrs(node);
    if (a.PartName) overrides.set(targetPath('', a.PartName), a.ContentType);
    if (a.Extension) defaults.set(a.Extension.toLowerCase(), a.ContentType);
  }
  return path => overrides.get(path) ?? defaults.get(path.split('.').pop()!.toLowerCase()) ?? 'application/octet-stream';
}

export function dimensions(node?: Xml): [number, number] {
  const { cx, cy } = node ? attrs(node) : {};
  const size = [Number(cx), Number(cy)] as [number, number];
  if (size.some(v => !Number.isSafeInteger(v) || v < 0)) throw new Error('클립보드 크기가 잘못되었습니다. 다시 복사하세요.');
  return size;
}
