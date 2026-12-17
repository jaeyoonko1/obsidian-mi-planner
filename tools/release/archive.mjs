import { crc32 } from 'node:zlib';

export const maxArchiveBytes = 128 * 1024 * 1024;
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export function checkPath(name) {
  for (const part of name.split('/')) {
    if (!part || part === '.' || part === '..' || part !== part.normalize('NFC') ||
        /[<>:"\\|?*\p{Cc}\p{Cf}]/u.test(part) || /[ .]$/.test(part) ||
        /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\.|$)/iu.test(part)) {
      throw new Error(`Unsafe archive path: ${name}`);
    }
  }
}

export function writeZip(files) {
  if (!files.size || files.size >= 65535) throw new Error('Invalid ZIP entry count');
  const local = [];
  const central = [];
  const paths = new Map();
  let offset = 0;
  let centralSize = 0;
  for (const name of [...files.keys()].sort()) {
    checkPath(name);
    const parts = name.split('/');
    for (let index = 1; index <= parts.length; index++) {
      const prefix = parts.slice(0, index).join('/');
      const key = prefix.toUpperCase();
      const file = index === parts.length;
      const previous = paths.get(key);
      if (previous && (previous.prefix !== prefix || previous.file || file)) {
        throw new Error(`Conflicting archive path: ${name}`);
      }
      paths.set(key, { prefix, file });
    }
    const path = Buffer.from(name, 'utf8');
    const data = files.get(name);
    if (path.length > 65535 || offset + centralSize + data.length + 2 * path.length + 98 > maxArchiveBytes) {
      throw new Error('ZIP size limit exceeded');
    }
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0x0800, 6);
    header.writeUInt16LE(0x0021, 12); // 1980-01-01, DOS date
    header.writeUInt32LE(crc32(data), 14);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(path.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(20, 4);
    header.copy(entry, 6, 4, 28);
    entry.writeUInt32LE(offset, 42);
    local.push(header, path, data);
    central.push(entry, path);
    offset += header.length + path.length + data.length;
    centralSize += entry.length + path.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(files.size, 8);
  end.writeUInt16LE(files.size, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, ...central, end]);
}

export function readZip(zip) {
  if (zip.length < 22 || zip.length > maxArchiveBytes) throw new Error('Invalid ZIP size');
  const files = new Map();
  let offset = 0;
  while (offset + 30 <= zip.length && zip.readUInt32LE(offset) === 0x04034b50) {
    const start = offset + 30;
    const nameEnd = start + zip.readUInt16LE(offset + 26);
    const end = nameEnd + zip.readUInt32LE(offset + 18);
    if (end > zip.length || files.size >= 65534) throw new Error('Invalid ZIP record length');
    const name = utf8.decode(zip.subarray(start, nameEnd));
    if (files.has(name)) throw new Error(`Duplicate ZIP entry: ${name}`);
    files.set(name, zip.subarray(nameEnd, end));
    offset = end;
  }
  // Compare the entire canonical archive, including CRCs, directory and offsets.
  if (!zip.equals(writeZip(files))) throw new Error('ZIP bytes differ from the canonical archive');
  return files;
}
