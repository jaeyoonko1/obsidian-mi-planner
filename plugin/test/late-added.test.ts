import assert from 'node:assert/strict';
import test from 'node:test';
import { addedSince } from '../src/editor/newNoteRecovery';

const size = (text: string) => String(Buffer.byteLength(text));

test('a late text counts as written only when it was added behind the old size', () => {
  const old = '처음 글\n한\n';
  assert.equal(addedSince(old + '한\n', size(old), '한'), true);
  // The same word at the old end is not ours.
  assert.equal(addedSince(old, size(old), '한'), false);
  assert.equal(addedSince(old + '한글\n', size(old), '한'), false);
  assert.equal(addedSince('처음 글\r\n하나\r\n둘\r\n', size('처음 글'), '하나\n둘'), true);
  // A new day, a missing file and a draft of an older version.
  assert.equal(addedSince('---\na: 1\n---\n한\n', '0', '한'), true);
  assert.equal(addedSince(null, '0', '한'), false);
  assert.equal(addedSince(old, undefined, '한'), false);
});
