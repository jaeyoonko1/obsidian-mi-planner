import { serializeInline, styledChars, type Style } from '../core/markdown/inline';
import type { EditableRow } from '../core/markdown/serialize';
import { safeHref } from '../core/markdown/sanitize';
import type { LineKind } from '../core/markdown/lines';

// MI_Planner f04aa8c web/js/note-menu.js:8–67, note-format.js:315–350.
export function pageLink(text: string, start: number, end: number, url: string | null) {
  const chars = styledChars(text);
  const selected = chars.slice(start,end);
  const label = selected.map(char => char.ch).join('');
  if (!label || (url !== null && /[\[\]\r\n]/.test(label))) throw Error('대괄호가 없는 한 줄의 글을 먼저 선택하세요.');
  if (url === null) {
    const atom = selected[0].atom;
    if (!atom || atom.label !== label || selected.some(char => char.atom !== atom)) throw Error('링크를 다시 선택하세요.');
    selected.forEach(char => { delete char.atom; });
  } else {
    if (!safeHref(url) || !/^(https?:\/\/|mailto:|onenote:)/i.test(url)) {
      throw Error('https, http, mailto, onenote 주소를 입력하세요.');
    }
    const target = url.replace(/[()\\]/g, c => '%' + c.charCodeAt(0).toString(16));
    const atom = { kind: 'link' as const, label, target, raw: '[' + label + '](' + target + ')' };
    selected.forEach(char => { char.atom = atom; char.style = selected[0].style; });
  }
  return serializeInline(chars);
}

export function pageStyle(text: string, start: number, end: number, style: Partial<Style>) {
  const chars = styledChars(text);
  const selected = start === end ? chars : chars.slice(start, end);
  const atoms = new Set(selected.flatMap(c => c.atom ? [c.atom] : []));
  chars.forEach((char,index) => {
    if (start === end || (index >= start && index < end) || (char.atom && atoms.has(char.atom))) {
      char.style = { ...char.style, ...style };
    }
  });
  return serializeInline(chars);
}

export function pageBlock(row: EditableRow, kind: LineKind | 'check', number: number) {
  if (row.link && kind !== 'check') throw Error('이슈 연결을 유지하려면 체크 목록을 사용하세요.');
  row.kind = kind === 'check' ? 'b' : kind;
  row.mark = kind === 'check' ? row.mark || ' ' : '';
  if (kind === 'n') row.number = number;
}
