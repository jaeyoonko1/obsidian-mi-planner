import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openZip, writeZip } from '../src/office/ooxml/zip';

const encode = (s: string) => new TextEncoder().encode(s);
const sample = () => Buffer.from(writeZip(null, new Map([['a', encode('A'.repeat(500))], ['b', encode('B')]])));
const directory = (b: Buffer) => b.readUInt32LE(b.length - 6);

test('ZIP keeps compressed Office streams, puts types first and normalizes paths', () => {
  const data = readFileSync('test/fixtures/office/clip-picture.zip');
  const base = openZip(data);
  const image = 'clipboard/media/image1.png';
  const index = data.indexOf(image) - 30;
  const start = index + 30 + image.length + data.readUInt16LE(index + 28);
  const raw = data.subarray(start, start + data.readUInt32LE(index + 18));
  assert.ok(raw.length > 90000);
  const out = writeZip(base, new Map([['/새.xml', encode('문서')], ['_rels/.rels', null], ['[Content_Types].xml', encode('types')]]));
  assert.ok(Buffer.from(out).includes(raw));
  const zip = openZip(out);
  assert.equal(zip.names()[0], '[Content_Types].xml');
  assert.equal(zip.has('/새.xml'), true);
  assert.deepEqual(zip.read('새.xml'), encode('문서'));
  assert.equal(zip.read('_rels/.rels'), null);
  assert.deepEqual(zip.read(image), base.read(image));
  assert.deepEqual(openZip(writeZip(null, new Map())).names(), []);
});

test('ZIP reads lazily and checks CRC and actual inflate size, including lying headers', () => {
  const b = sample();
  b[31] ^= 31;
  const zip = openZip(b);
  assert.deepEqual(zip.read('b'), encode('B'));
  assert.throws(() => zip.read('a'), /[가-힣]/);
  for (const size of [0, 2, 501]) {
    const bad = sample();
    bad.writeUInt32LE(size, 22);
    bad.writeUInt32LE(size, directory(bad) + 24);
    assert.throws(() => openZip(bad).read('a'), /[가-힣]/);
  }
  const crc = sample();
  crc.writeUInt32LE(1, 14);
  crc.writeUInt32LE(1, directory(crc) + 16);
  assert.throws(() => openZip(crc).read('a'), /CRC/);
});

test('ZIP rejects duplicate, dangerous, encrypted, invalid, incomplete ZIP64 and oversized members', () => {
  for (const [field, value] of [[8, 1], [8, 64], [10, 99], [24, 268435457], [24, 0xffffffff], [42, 0xffffffff]]) {
    const b = sample();
    b.writeUInt32LE(value, directory(b) + field);
    assert.throws(() => openZip(b), /[가-힣]/);
  }
  const duplicate = sample();
  duplicate[directory(duplicate) + 47 + 46] = 97;
  assert.throws(() => openZip(duplicate), /중복/);
  for (const path of ['../x', 'a/../b', 'a\\b', '']) {
    assert.throws(() => writeZip(null, new Map([[path, encode('x')]])), /[가-힣]/);
  }
  const mismatch = sample();
  mismatch[6] |= 1;
  assert.throws(() => openZip(mismatch).read('a'), /[가-힣]/);
  assert.throws(() => openZip(sample().subarray(1)), /[가-힣]/);
  const huge = Buffer.from(writeZip(null, new Map(['a','b','c','d','e'].map(n => [n, encode('a'.repeat(100))]))));
  for (let i = 0; i < 5; i++) huge.writeUInt32LE(268435456, directory(huge) + i * 47 + 24);
  assert.throws(() => openZip(huge), /1GB/);
});

for (const signed of [false, true]) {
  for (const method of [0, 8]) {
    test(`descriptor signed=${signed} method=${method} reads and rewrites as ordinary ZIP`, () => {
      const value = encode(method ? 'A'.repeat(500) : 'B');
      const original = Buffer.from(writeZip(null, new Map([['a', value]])));
      const pos = directory(original);
      assert.equal(original.readUInt16LE(8), method);
      const descriptor = Buffer.alloc(signed ? 16 : 12);
      if (signed) descriptor.writeUInt32LE(0x08074b50);
      original.copy(descriptor, signed ? 4 : 0, 14, 26);
      const input = Buffer.concat([original.subarray(0, pos), descriptor, original.subarray(pos)]);
      input[6] |= 8;
      input.fill(0, 14, 26);
      input[pos + descriptor.length + 8] |= 8;
      input.writeUInt32LE(pos + descriptor.length, input.length - 6);
      const archive = openZip(input);
      assert.deepEqual(archive.read('a'), value);
      assert.deepEqual(Buffer.from(writeZip(archive, new Map())), original);
      input[pos + descriptor.length + 16] ^= 1;
      assert.throws(() => openZip(input).read('a'), /CRC/);
    });
  }
}

test('ZIP64 offset alone works with an ordinary end record', () => {
  const original = sample();
  const pos = directory(original);
  const field = Buffer.alloc(12);
  field.writeUInt16LE(1);
  field.writeUInt16LE(8, 2);
  field.writeBigUInt64LE(BigInt(original.readUInt32LE(pos + 47 + 42)), 4);
  const input = Buffer.concat([original.subarray(0, -22), field, original.subarray(-22)]);
  input.writeUInt16LE(field.length, pos + 47 + 30);
  input.writeUInt32LE(0xffffffff, pos + 47 + 42);
  input.writeUInt32LE(94 + field.length, input.length - 10);
  assert.deepEqual(Buffer.from(writeZip(openZip(input), new Map())), original);
  input.writeUInt16LE(7, input.length - 32);
  assert.throws(() => openZip(input), /ZIP/);
});

test('ZIP64 size, compressed size, offset and end records narrow without truncation', () => {
  const original = Buffer.from(writeZip(null, new Map([['a', encode('B')]])));
  const local = Buffer.from(original.subarray(0, 31));
  const central = Buffer.from(original.subarray(32, 79));
  const end = Buffer.from(original.subarray(79));
  function extra(length: number) {
    const field = Buffer.alloc(length + 4);
    field.writeUInt16LE(1);
    field.writeUInt16LE(length, 2);
    field.writeBigUInt64LE(1n, 4);
    field.writeBigUInt64LE(1n, 12);
    return field;
  }
  local.writeUInt16LE(45, 4);
  local.fill(255, 18, 26);
  local.writeUInt16LE(20, 28);
  central.writeUInt16LE(45, 6);
  central.fill(255, 20, 28);
  central.fill(255, 42, 46);
  central.writeUInt16LE(28, 30);
  const record = Buffer.alloc(56);
  record.writeUInt32LE(0x06064b50);
  record.writeBigUInt64LE(44n, 4);
  record.writeUInt16LE(45, 14);
  record.writeBigUInt64LE(1n, 24);
  record.writeBigUInt64LE(1n, 32);
  record.writeBigUInt64LE(75n, 40);
  record.writeBigUInt64LE(52n, 48);
  const locator = Buffer.alloc(20);
  locator.writeUInt32LE(0x07064b50);
  locator.writeBigUInt64LE(127n, 8);
  locator.writeUInt32LE(1, 16);
  end.fill(255, 8, 20);
  const fields = extra(24);
  const input = () => Buffer.concat([local, extra(16), Buffer.from('B'), central, fields, record, locator, end]);
  const archive = openZip(input());
  assert.deepEqual(archive.read('a'), encode('B'));
  assert.deepEqual(Buffer.from(writeZip(archive, new Map())), original);
  fields.writeBigUInt64LE(1n << 32n, 20);
  assert.throws(() => openZip(input()), /ZIP64/);
});
