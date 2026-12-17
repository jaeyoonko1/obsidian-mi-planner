import assert from 'node:assert/strict';
import { test } from 'node:test';
import { needsThemeCopy } from '../src/core/themes';

test('install missing files and replace different versions in either direction', () => {
  const source = { version: '1.0.0' };
  assert.equal(needsThemeCopy(source, undefined, false), true);
  assert.equal(needsThemeCopy(source, undefined, true), true);
  assert.equal(needsThemeCopy(source, source, false), true);
  assert.equal(needsThemeCopy(source, { version: '0.9.0' }, true), true);
  assert.equal(needsThemeCopy(source, { version: '2.0.0' }, true), true);
  assert.equal(needsThemeCopy(source, source, true), false);
});

test('reject an invalid bundle before replacing installed files', () => {
  for (const invalid of [null, {}, { version: '' }, { version: 1 }]) {
    assert.throws(() => needsThemeCopy(invalid, undefined, false), /version/);
  }
});
