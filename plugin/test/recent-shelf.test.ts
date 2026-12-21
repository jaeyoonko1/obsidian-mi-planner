import assert from 'node:assert/strict';
import test from 'node:test';
import { coverTransform, shelfSettings, shelfPreview } from '../src/ui/recentShelfFlow';

test('Cover flow faces front, mirrors the sides and recedes with distance', () => {
  assert.equal(coverTransform(0).transform, 'translateX(0px) translateZ(0px) rotateY(0deg)');
  assert.match(coverTransform(-1).transform, /translateX\(-150px\).*rotateY\(60deg\)/);
  assert.match(coverTransform(2).transform, /translateX\(206px\).*rotateY\(-60deg\)/);
  assert.ok(coverTransform(-2).z < coverTransform(1).z);
  assert.ok(coverTransform(-2).shade > coverTransform(1).shade);
  assert.ok(coverTransform(0).order > coverTransform(1).order);
});

test('Shelf settings default to enabled and nine cards, with valid filters and integer bounds', () => {
  assert.deepEqual(shelfSettings({}), {recentShelf:true, recentShelfCount:9, recentShelfFilter:'all'});
  assert.deepEqual(shelfSettings({recentShelf:false,recentShelfCount:16,recentShelfFilter:'journal'}),
    {recentShelf:false, recentShelfCount:15, recentShelfFilter:'journal'});
  assert.equal(shelfSettings({recentShelfCount:2}).recentShelfCount, 5);
  assert.equal(shelfSettings({recentShelfCount:8.7}).recentShelfCount, 9);
  assert.equal(shelfSettings({recentShelfCount:NaN}).recentShelfCount, 9);
  assert.equal(shelfSettings({recentShelfFilter:'unknown'}).recentShelfFilter, 'all');
});

test('Preview omits metadata, title, markup, attachments and embedded data', () => {
  const source = '---\r\nmi_id: N-1000\r\n---\r\n# 제목\n<!-- row -->\n- [ ] **본문** [[경로|별칭]] [내용](abc) ![[a.png]]\n```mi-excel-table\n{}\n```\n<span>끝</span>';
  assert.equal(shelfPreview(source), '본문 별칭 내용 끝');
  assert.equal(shelfPreview('- [*] 별표\n- [!] 긴급\n- [-] 보류'), '별표 긴급 보류');
  assert.equal(shelfPreview('A < 10, B > 20, 3 * 5, x == y'), 'A < 10, B > 20, 3 * 5, x == y');
  assert.equal(shelfPreview('가'.repeat(500)).length, 140);
});
