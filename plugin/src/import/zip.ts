const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const archiveLimit = 128 * 1024 * 1024;
const entryLimit = 64 * 1024 * 1024;
const countLimit = 4096;
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const encoder = new TextEncoder();

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  return value;
});

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
  return (crc ^ 0xffffffff) >>> 0;
}

export function safeSegment(value: string): boolean {
  return !!value && !/[<>:"/\\|?*\x00-\x1f\x7f]/.test(value)
    && !/[ .]$/.test(value) && !/^\.obsidian$/i.test(value)
    && !/^(?:con|prn|aux|nul|(?:com|lpt)[1-9¹²³])(?:\.|$)/i.test(value);
}

function entryName(name: string): boolean {
  return name.replace(/\/$/, '').split('/').every(safeSegment);
}

function invalid(): never {
  throw new Error('ZIP 파일의 경로 또는 형식을 확인하세요.');
}

function decodeName(bytes: Uint8Array): string {
  try {
    return utf8.decode(bytes);
  } catch {
    invalid();
  }
}

type Entry = {
  name: string; flags: number; method: number; crc: number;
  size: number; packed: number; offset: number;
};

export async function readZip(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  if (bytes.length > archiveLimit) throw new Error('ZIP 파일이 너무 커요. 범위를 나누세요.');
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (offset: number) => d.getUint16(offset, true);
  const u32 = (offset: number) => d.getUint32(offset, true);
  let end = bytes.length - 22;
  const firstEnd = Math.max(0, end - 65535);
  while (end >= firstEnd && (u32(end) !== END || end + 22 + u16(end + 20) !== bytes.length)) end--;
  if (end < firstEnd || u16(end + 4) || u16(end + 6)) invalid();
  const count = u16(end + 10);
  const central = u32(end + 16);
  if (count !== u16(end + 8) || count > countLimit || central + u32(end + 12) !== end) invalid();

  const entries: Entry[] = [];
  const names = new Set<string>();
  let p = central;
  let total = 0;
  for (let index = 0; index < count; index++) {
    if (p + 46 > end || u32(p) !== CENTRAL || u16(p + 34)) invalid();
    const flags = u16(p + 8), method = u16(p + 10);
    const packed = u32(p + 20), size = u32(p + 24);
    const nameLength = u16(p + 28);
    const next = p + 46 + nameLength + u16(p + 30) + u16(p + 32);
    const attributes = u32(p + 38);
    total += size;
    if (next > end || (flags & ~0x080e) || (method !== 0 && method !== 8)
        || (method === 0 && size !== packed) || size > entryLimit || total > archiveLimit
        || ((attributes >>> 16) & 0xf000) === 0xa000) invalid();
    const name = decodeName(bytes.subarray(p + 46, p + 46 + nameLength));
    const canonical = name.replace(/\/$/, '').normalize('NFC').toLowerCase();
    if (!entryName(name) || names.has(canonical) || (name.endsWith('/') && size)) invalid();
    names.add(canonical);
    entries.push({ name, flags, method, crc: u32(p + 16), size, packed, offset: u32(p + 42) });
    p = next;
  }
  if (p !== end) invalid();

  const output = new Map<string, Uint8Array>();
  let lastEnd = 0;
  for (const entry of entries.sort((a, b) => a.offset - b.offset)) {
    const { offset, flags, method, packed, size, name, crc } = entry;
    if (offset < lastEnd || offset + 30 > central || u32(offset) !== LOCAL
        || u16(offset + 6) !== flags || u16(offset + 8) !== method) invalid();
    const nameEnd = offset + 30 + u16(offset + 26);
    const start = nameEnd + u16(offset + 28);
    if (start + packed > central || decodeName(bytes.subarray(offset + 30, nameEnd)) !== name) invalid();
    lastEnd = start + packed;
    if (flags & 8) {
      // A descriptor may precede the next local header and may have its own signature.
      if (lastEnd + 16 <= central && u32(lastEnd) === 0x08074b50) lastEnd += 4;
      if (lastEnd + 12 > central || u32(lastEnd) !== crc || u32(lastEnd + 4) !== packed || u32(lastEnd + 8) !== size) invalid();
      lastEnd += 12;
    } else if (u32(offset + 14) !== crc || u32(offset + 18) !== packed || u32(offset + 22) !== size) invalid();
    const payload = bytes.slice(start, start + packed);
    const decoded = method === 0 ? payload : await inflate(payload, size);
    if (decoded.length !== size || crc32(decoded) !== crc) throw new Error('ZIP 파일 내용이 손상됐어요. 원본을 다시 받으세요.');
    if (!name.endsWith('/')) output.set(name, decoded);
  }
  return output;
}

async function inflate(bytes: Uint8Array<ArrayBuffer>, size: number): Promise<Uint8Array> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const result = new Uint8Array(size);
  let offset = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (offset + value.length > size) {
        await reader.cancel();
        invalid();
      }
      result.set(value, offset);
      offset += value.length;
    }
    if (offset !== size) invalid();
    return result;
  } finally {
    reader.releaseLock();
  }
}

export function writeZip(entries: ReadonlyMap<string, Uint8Array>): Uint8Array<ArrayBuffer> {
  const files = [...entries].map(([name, payload]) => ({ name, key: encoder.encode(name), payload, crc: crc32(payload) }));
  const names = new Set<string>();
  let localSize = 0;
  let centralSize = 0;
  for (const { name, key, payload } of files) {
    const canonical = name.normalize('NFC').toLowerCase();
    if (!entryName(name) || name.endsWith('/') || names.has(canonical) || key.length > 65535 || payload.length > entryLimit) invalid();
    names.add(canonical);
    localSize += 30 + key.length + payload.length;
    centralSize += 46 + key.length;
  }
  if (entries.size > countLimit || localSize + centralSize + 22 > archiveLimit) invalid();
  const result = new Uint8Array(localSize + centralSize + 22);
  const d = new DataView(result.buffer);
  const u16 = (offset: number, value: number) => d.setUint16(offset, value, true);
  const u32 = (offset: number, value: number) => d.setUint32(offset, value, true);
  let local = 0;
  let central = localSize;
  for (const { key, payload, crc } of files) {
    u32(local, LOCAL); u16(local + 4, 20); u16(local + 6, 0x800); u16(local + 12, 33);
    u32(local + 14, crc); u32(local + 18, payload.length); u32(local + 22, payload.length);
    u16(local + 26, key.length);
    result.set(key, local + 30);
    result.set(payload, local + 30 + key.length);
    u32(central, CENTRAL); u16(central + 4, 20); u16(central + 6, 20);
    u16(central + 8, 0x800); u16(central + 14, 33);
    u32(central + 16, crc); u32(central + 20, payload.length); u32(central + 24, payload.length);
    u16(central + 28, key.length); u32(central + 42, local);
    result.set(key, central + 46);
    central += 46 + key.length;
    local += 30 + key.length + payload.length;
  }
  u32(central, END); u16(central + 8, files.length); u16(central + 10, files.length);
  u32(central + 12, centralSize); u32(central + 16, localSize);
  return result;
}
