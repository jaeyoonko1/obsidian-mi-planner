import assert from 'node:assert/strict';
import test from 'node:test';
import type { App } from 'obsidian';
import { backlinks, mentionText } from '../src/data/backlinks';
import { mentionDay } from '../src/core/dates';

const target = 'MI/노트/측정 조건.md';

function vault(text: string, stale = 0) {
  const links = [...text.matchAll(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g)].map(match => ({
    link: match[1], original: match[0],
    position: { start: { offset: match.index + stale, line: text.slice(0, match.index).split('\n').length - 1 } },
  }));
  return { vault: { getFileByPath: (path: string) => ({ path }) }, metadataCache: {
    getFileCache: () => ({ links }),
    getFirstLinkpathDest: (link: string) => /측정 조건$/.test(link) ? { path: target } : null,
  } } as unknown as App;
}
const read = (text: string, stale = 0) => mentionText(vault(text, stale), 'MI/노트/다른 글.md', text, target, 'N-0007');

test('mentions include links by number and skip the note itself, backups and hidden files', () => {
  const link = { [target]: 1 };
  const app = { metadataCache: {
    resolvedLinks: { [target]: link, 'b.md': link, 'MI/보관/2026-12-29/a.md': link, '.trash/a.md': link, 'MI/그림.canvas': link, 'c.md': { 'd.md': 1 } },
    unresolvedLinks: { 'a.md': { 'n-0007#결과': 1 }, 'b.md': { 'N-0007': 1 }, 'c.md': { 'N-00071': 1 } },
  } } as unknown as App;
  assert.deepEqual(backlinks(app, target, 'N-0007'), ['a.md', 'b.md']);
  assert.deepEqual(backlinks(app, target), ['b.md']);
});

test('a mention shows its line as plain text around the link', () => {
  assert.deepEqual(read('---\r\ntags: [a]\r\n---\r\n# 제목\r\n- [ ] **새 값**은 [[측정 조건]]의 표를 본다. <!-- x -->\r\n끝'),
    { before: '새 값은 ', label: '측정 조건', find: '측정 조건', after: '의 표를 본다.', line: 5, lines: 1 });
  assert.deepEqual(read('[[MI/노트/측정 조건]] 뒤'), { before: '', label: '측정 조건', find: 'MI/노트/측정 조건', after: ' 뒤', line: 1, lines: 1 });
  assert.equal(read('앞 [[측정 조건|기준]] 뒤')?.label, '기준');
  assert.equal(read('[[N-0007]] 확인')?.label, 'N-0007');
  assert.equal(read('가 [[측정 조건]] [[측정 조건]]\n나 [[N-0007]]')?.lines, 2);
  assert.equal(read('[[다른 글]]'), undefined);
});

test('a mention survives a link position that is older than the file', () => {
  assert.equal(read('새 줄\n앞 [[측정 조건]] 뒤', 40)?.line, 2);
});

test('mention dates are short', () => {
  assert.deepEqual(['2027-01-01', '2026-12-31', '2026-12-05'].map(day => mentionDay(day, '2027-01-01')), ['오늘', '어제', '2026. 12. 5.']);
  assert.equal(mentionDay('2026-12-05', '2026-12-29'), '12. 5.');
});
