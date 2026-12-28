import assert from 'node:assert/strict';
import { test } from 'node:test';
import { M, spring } from '../src/ui/spring';
import { productTone, ring } from '../src/ui/ring';

const points = (easing: string) => easing.slice(7, -1).split(',').map(Number);
test('a critically damped spring never overshoots and ends at rest', () => {
  const list = points(M.page.easing);
  assert.equal(list[0], 0);
  assert.equal(list.at(-1), 1);
  assert.ok(list.every((value, i) => value <= 1 && (!i || value >= list[i - 1])));
});
test('a bouncy spring overshoots and stays short', () => {
  assert.ok(Math.max(...points(M.pop.easing)) > 1.05);
  assert.ok(Math.max(...points(spring(.32, .82).easing)) < 1.03);
  for (const how of Object.values(M)) assert.ok(how.duration < 1000);
});
test('a product keeps one of six tones and no product is grey', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  assert.deepEqual([productTone(ids, 'a'), productTone(ids, 'g'), productTone(ids, '')], [1, 1, 0]);
  assert.match(ring('doing', 2), /data-status="doing" data-tone="2"/);
});
