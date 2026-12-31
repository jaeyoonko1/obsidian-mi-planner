import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyStyle, escapePlain, plainText, serializeInline, styledChars, type Style } from '../src/core/markdown/inline';
import { HIGHLIGHTS } from '../src/core/markdown/sanitize';

const paint = (text: string, start: number, end: number, style: Partial<Style>) => {
  const chars = styledChars(text);
  chars.forEach((char, i) => { if (i >= start && i < end) char.style = { ...char.style, ...style }; });
  return serializeInline(chars);
};
const seen = (text: string) => styledChars(text).map(c => /\s/.test(c.ch) ? c.ch : c.ch + JSON.stringify({ ...emptyStyle, ...c.style })).join('');

test('highlight over a line with bold words keeps the words', () => {
  const text = paint('aa **bold** bb', 0, 10, { highlight: HIGHLIGHTS[0] });
  assert.equal(text, '==aa **bold** bb==');
  assert.equal(plainText(text), 'aa bold bb');
});
test('overlapping styles never change the words', () => {
  let seed = 7;
  const random = (n: number) => (seed = seed * 48271 % 2147483647) % n;
  const styles: Partial<Style>[] = [{ bold: true }, { italic: true }, { strike: true }, { underline: true }, { highlight: HIGHLIGHTS[0] }, { highlight: HIGHLIGHTS[1] }];
  const alphabet = 'ab 가 =~*\\';
  const lost: string[] = [], changed: string[] = [];
  for (let i = 0; i < 60000; i++) {
    const words = Array.from({ length: 3 + random(9) }, () => alphabet[random(alphabet.length)]).join('');
    let text = words.trim();
    const plain = text;
    if (!plain) continue;
    const chars = styledChars(escapePlain(text));
    for (let k = 1 + random(3); k--;) {
      const start = random(plain.length), end = start + 1 + random(plain.length), style = styles[random(styles.length)];
      chars.forEach((char, at) => { if (at >= start && at < end) char.style = { ...char.style, ...style }; });
    }
    text = serializeInline(chars);
    if (plainText(text) !== plain) lost.push(plain + ' | ' + text);
    else if (seen(serializeInline(styledChars(text))) !== seen(text)) changed.push(text);
  }
  assert.deepEqual([lost.length, lost.slice(0, 5), changed.length, changed.slice(0, 5)], [0, [], 0, []]);
});
