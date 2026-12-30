import test from 'node:test';
import assert from 'node:assert/strict';
import { formatLength, parseLength } from '../src/office/ui/length';
import { shortcutHelp } from '../src/ui/shortcutHelp';

test('J9 · cm in the ribbon, pixels in the deck', () => {
  assert.equal(formatLength(96), '2.54 cm');
  assert.equal(formatLength(120), '3.18 cm');
  assert.equal(parseLength('2.54'), 96);
  assert.equal(parseLength(' -2.54 cm '), -96);
  assert.equal(parseLength('120px'), 120);
  assert.equal(parseLength('0'), 0);
  assert.equal(parseLength('914400emu'), 96);
  assert.equal(parseLength('72pt'), 96);
  for (const invalid of ['', '1em', 'cm', '123abc', '1.2.3', 'Infinity']) assert.equal(parseLength(invalid), null);
});

test('J4 · help distinguishes leaving text edit from reverting it', () => {
  assert.ok(shortcutHelp['PPT 편집기'].some(row => /Esc.*편집 종료.*Ctrl\+Z.*되돌/.test(row)));
});
