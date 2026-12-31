import { crc32 } from '../../import/zip';
import { deflateRawSync, inflateRawSync } from 'node:zlib';

export class EncryptedZip extends Error {
  constructor() { super('ZIP 암호화된 항목은 지원하지 않습니다.'); }
}

export interface ZipArchive {
  names(): string[];
  has(name: string): boolean;
  read(name: string): Uint8Array | null;
}

interface Entry {
  method: number;
  size: number;
  crc: number;
  compressed(): Uint8Array;
}

// Only archives opened here expose compressed streams to the writer.
const originals = new WeakMap<ZipArchive, Map<string, Entry>>();
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const local = 0x04034b50, central = 0x02014b50, end = 0x06054b50;
export const normalize = (name: string) => name.replace(/^\/+/, '');

function invalid(reason: string): never {
  throw new Error('ZIP ' + reason + ' 원본 파일을 확인하세요.');
}

function checkName(name: string): string {
  const path = normalize(name);
  if (!path || /[\\:\x00-\x1f]|\/\/|(?:^|\/)\.{1,2}(?:\/|$)/.test(path)) invalid('항목 경로가 잘못되었습니다.');
  return path;
}

function addSize(total: number, size: number): number {
  if (size > 256 * 1024 ** 2) invalid('항목 크기가 256MB를 넘습니다.');
  if (total + size > 1024 ** 3) invalid('전체 크기가 1GB를 넘습니다.');
  return total + size;
}

function view(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function unpack(entry: Entry): Uint8Array {
  const packed = entry.compressed();
  let result: Uint8Array;
  if (entry.method === 0) {
    result = new Uint8Array(packed);
  } else {
    // Bound the inflater before allocation, even if both headers lie about the size.
    let info: { buffer: Uint8Array; engine: { bytesWritten: number } };
    try {
      info = inflateRawSync(packed, { info: true, maxOutputLength: Math.max(1, entry.size) }) as unknown as typeof info;
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      invalid('압축 데이터가 손상되었거나 표시된 크기를 넘습니다.');
    }
    if (info.engine.bytesWritten !== packed.length) invalid('압축 데이터 길이가 일치하지 않습니다.');
    result = new Uint8Array(info.buffer.buffer, info.buffer.byteOffset, info.buffer.byteLength);
  }
  if (result.length !== entry.size || crc32(result) !== entry.crc) invalid('항목 크기 또는 CRC가 일치하지 않습니다.');
  return result;
}

export function openZip(bytes: Uint8Array): ZipArchive {
  const data = view(bytes);
  const u16 = (p: number) => data.getUint16(p, true);
  const u32 = (p: number) => data.getUint32(p, true);
  let eocd = bytes.length - 22;
  const first = Math.max(0, eocd - 65535);
  while (eocd >= first && (u32(eocd) !== end || eocd + 22 + u16(eocd + 20) !== bytes.length)) eocd--;
  if (eocd < first) invalid('끝 기록이 없거나 손상되었습니다.');
  function narrow(p: number): number {
    if (u32(p + 4)) invalid('ZIP64 값이 32비트 범위를 넘습니다.');
    return u32(p);
  }
  let count = u16(eocd + 10), directory = u32(eocd + 16), length = u32(eocd + 12);
  let directoryEnd = eocd;
  const locator = eocd - 20;
  if (u16(eocd + 4) || u16(eocd + 6)) invalid('분할 파일은 지원하지 않습니다.');
  if (directory + length !== eocd && locator >= 0 && u32(locator) === 0x07064b50) {
    const record = narrow(locator + 8);
    if (u32(locator + 4) || u32(locator + 16) !== 1 || record + 56 > locator ||
        u32(record) !== 0x06064b50 || record + 12 + narrow(record + 4) !== locator ||
        u32(record + 16) || u32(record + 20) || narrow(record + 24) !== narrow(record + 32)) {
      invalid('ZIP64 끝 기록이 잘못되었습니다.');
    }
    directoryEnd = record;
    count = narrow(record + 32);
    length = narrow(record + 40);
    directory = narrow(record + 48);
  } else if (count !== u16(eocd + 8)) {
    invalid('분할 파일은 지원하지 않습니다.');
  }
  if (directory + length !== directoryEnd) invalid('중앙 디렉터리 크기가 잘못되었습니다.');
  if ([u16(eocd + 8), u16(eocd + 10)].some(n => n !== 65535 && n !== count) ||
      (u32(eocd + 12) !== 0xffffffff && u32(eocd + 12) !== length) ||
      (u32(eocd + 16) !== 0xffffffff && u32(eocd + 16) !== directory)) invalid('끝 기록이 일치하지 않습니다.');

  function resolveExtra(start: number, stop: number, size: number, packed: number, offset = 0, disk = 0) {
    let cursor = 0, limit = 0;
    while (start < stop) {
      if (start + 4 > stop) invalid('추가 필드가 잘렸습니다.');
      const next = start + 4 + u16(start + 2);
      if (u16(start) === 1) {
        if (cursor) invalid('ZIP64 필드가 중복되었습니다.');
        cursor = start + 4;
        limit = next;
      }
      start = next;
    }
    if (start !== stop) invalid('추가 필드 크기가 잘못되었습니다.');
    // Only sentinel fields consume values, in ZIP64 order (size before packed size).
    function resolve(value: number): number {
      if (value !== 0xffffffff) return value;
      if (cursor + 8 > limit) invalid('ZIP64 필드가 잘렸습니다.');
      const result = narrow(cursor);
      cursor += 8;
      return result;
    }
    size = resolve(size);
    packed = resolve(packed);
    offset = resolve(offset);
    if (disk === 65535 && cursor + 4 <= limit) disk = u32(cursor);
    if (disk) invalid('분할 파일은 지원하지 않습니다.');
    return { size, packed, start: offset };
  }

  const entries = new Map<string, Entry>();
  const offsets: { start: number; minEnd: number; limit: number }[] = [];
  let pos = directory, total = 0;
  for (let i = 0; i < count; i++) {
    if (pos + 46 > directoryEnd || u32(pos) !== central) invalid('중앙 디렉터리 항목이 손상되었습니다.');
    const flags = u16(pos + 8), method = u16(pos + 10), crc = u32(pos + 16);
    const nameStart = pos + 46, extra = nameStart + u16(pos + 28), comment = extra + u16(pos + 30);
    if (comment > directoryEnd) invalid('항목 정보가 잘렸습니다.');
    const { size, packed, start } = resolveExtra(extra, comment, u32(pos + 24), u32(pos + 20), u32(pos + 42), u16(pos + 34));
    pos = comment + u16(pos + 32);
    if (pos > directoryEnd) invalid('항목 정보가 잘렸습니다.');
    if (flags & 0x2041) {
      if (start + 30 + (extra - nameStart) + packed > directory || u32(start) !== local || u16(start + 6) !== flags) {
        invalid('암호화 표시가 로컬 헤더와 일치하지 않습니다.');
      }
      throw new EncryptedZip();
    }
    if ((flags & ~0x80e) || (method !== 0 && method !== 8)) invalid('지원하지 않는 압축 방식입니다.');
    total = addSize(total, size);
    if (method === 0 && packed !== size) invalid('무압축 항목의 크기가 일치하지 않습니다.');
    const rawName = bytes.subarray(nameStart, extra);
    let decoded: string;
    try {
      decoded = decoder.decode(rawName);
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      invalid('항목 이름이 UTF-8 형식이 아닙니다.');
    }
    const name = checkName(decoded);
    if (entries.has(name)) invalid('항목 이름이 중복되었습니다.');
    const range = { start, minEnd: start + 30 + rawName.length + packed, limit: directory };
    offsets.push(range);
    entries.set(name, { size, crc, method, compressed() {
      if (u32(start) !== local || u16(start + 6) !== flags || u16(start + 8) !== method ||
          u16(start + 26) !== rawName.length || !rawName.every((v, j) => bytes[start + 30 + j] === v)) {
        invalid('로컬 헤더와 중앙 디렉터리가 일치하지 않습니다.');
      }
      const fields = start + 30 + rawName.length, from = fields + u16(start + 28);
      if (from + packed > range.limit) invalid('항목의 압축 범위가 잘못되었습니다.');
      const header = resolveExtra(fields, from, u32(start + 22), u32(start + 18));
      // With bit 3 the directory delimits the stream, excluding either descriptor form.
      if (!(flags & 8) && (u32(start + 14) !== crc || header.packed !== packed || header.size !== size)) {
        invalid('로컬 헤더와 중앙 디렉터리가 일치하지 않습니다.');
      }
      return bytes.subarray(from, from + packed);
    } });
  }
  if (pos !== directoryEnd) invalid('항목 수가 일치하지 않습니다.');
  offsets.sort((a, b) => a.start - b.start);
  offsets.forEach((range, i) => {
    range.limit = offsets[i + 1]?.start ?? directory;
    if (range.minEnd > range.limit) invalid('항목이 겹치거나 잘렸습니다.');
  });
  const archive: ZipArchive = {
    names: () => [...entries.keys()],
    has: name => entries.has(normalize(name)),
    read(name) {
      const entry = entries.get(normalize(name));
      return entry ? unpack(entry) : null;
    },
  };
  originals.set(archive, entries);
  return archive;
}

export function writeZip(base: ZipArchive | null, changes: ReadonlyMap<string, Uint8Array | null>): Uint8Array {
  const edits = new Map<string, Uint8Array | null>();
  for (const [key, value] of changes) {
    const name = checkName(key);
    if (edits.has(name)) invalid('변경할 이름이 중복되었습니다.');
    edits.set(name, value);
  }
  const names = new Set(base?.names().map(checkName));
  for (const [name, value] of edits) {
    if (value === null) names.delete(name);
    else names.add(name);
  }
  if (names.size >= 65535) invalid('항목 수가 ZIP64 한도에 도달했습니다.');
  const order = [...names];
  const types = '[Content_Types].xml';
  if (names.has(types)) order.unshift(...order.splice(order.indexOf(types), 1));
  let total = 0, offset = 0, directorySize = 0;
  const entries = order.map(name => {
    const key = encoder.encode(name);
    if (key.length > 65535) invalid('항목 이름이 너무 깁니다.');
    const original = base && !edits.has(name) && originals.get(base)?.get(name);
    let packed: Uint8Array, size: number, crc: number, method: number;
    if (original) {
      ({ size, crc, method } = original);
      total = addSize(total, size);
      packed = original.compressed();
    } else {
      const value = edits.get(name) ?? base?.read(name);
      if (!value) invalid('저장할 항목을 읽을 수 없습니다.');
      size = value.length;
      total = addSize(total, size);
      crc = crc32(value);
      packed = deflateRawSync(value);
      method = 8;
      if (packed.length >= size) { packed = value; method = 0; }
    }
    const start = offset;
    offset += 30 + key.length + packed.length;
    directorySize += 46 + key.length;
    if (offset + directorySize + 22 >= 0xffffffff) invalid('ZIP64 크기는 지원하지 않습니다.');
    return { key, start, size, packed, method, crc };
  });
  const output = new Uint8Array(offset + directorySize + 22);
  const data = view(output);
  const u16 = (p: number, v: number) => data.setUint16(p, v, true);
  const u32 = (p: number, v: number) => data.setUint32(p, v, true);
  let pos = offset;
  for (const { key, start, size, packed, method, crc } of entries) {
    u32(start, local);
    u16(start + 4, 20);
    u16(start + 6, 0x800);
    u16(start + 8, method);
    u16(start + 12, 33); // First valid DOS date.
    u32(start + 14, crc);
    u32(start + 18, packed.length);
    u32(start + 22, size);
    u16(start + 26, key.length);
    output.set(key, start + 30);
    output.set(packed, start + 30 + key.length);
    u32(pos, central);
    u16(pos + 4, 20);
    output.set(output.subarray(start + 4, start + 30), pos + 6);
    u32(pos + 42, start);
    output.set(key, pos + 46);
    pos += 46 + key.length;
  }
  u32(pos, end);
  u16(pos + 8, entries.length);
  u16(pos + 10, entries.length);
  u32(pos + 12, directorySize);
  u32(pos + 16, offset);
  return output;
}
