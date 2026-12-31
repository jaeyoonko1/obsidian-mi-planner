import { linkIcon, linkTitle, runs, serializeInline, styledChars, type Style, type StyledChar } from '../core/markdown/inline';
import type { EditableRow } from '../core/markdown/serialize';
import { safeHref } from '../core/markdown/sanitize';
import type { LineKind } from '../core/markdown/lines';

// MI_Planner f04aa8c web/js/note-menu.js:8–67, note-format.js:315–350.
const address = /(?:^|[\s(])((?:https?:\/\/|www\.)[^\s<>"\[\]]+)$/i;

/** Turn the address that ends at offset into a link. The visible text and the caret stay where they are. */
export function linkAddress(chars: StyledChar[], offset: number): boolean {
  const found = address.exec(chars.slice(0,offset).map(char => char.ch).join(''));
  if (!found) return false;
  let label = found[1].replace(/[.,;:!?'"*_~]+$/,'');
  while (label.endsWith(')') && label.split(')').length > label.split('(').length) label = label.slice(0,-1).replace(/[.,;:!?'"*_~]+$/,'');
  if (!/^(?:https?:\/\/|www\.)[^/?#.]+(?:\.[^/?#.]|[:/?#]|$)/i.test(label)) return false;
  // A particle typed straight after the address is not part of it.
  label = label.replace(/(?<=[a-z0-9])[가-힣]+$/i,'');
  const start = offset - found[1].length;
  const selected = chars.slice(start,start + label.length);
  // A style that changes inside the address means that its own characters were read as marks, so they are missing here.
  if (selected.some(char => char.atom) || runs(selected).length > 1) return false;
  const target = (/^www\./i.test(label) ? 'https://' : '') + label.replace(/[()\\]/g, c => '%' + c.charCodeAt(0).toString(16));
  if (!safeHref(target)) return false;
  const atom = { kind: 'link' as const, label, target, raw: '[' + label + '](' + target + ')' };
  selected.forEach(char => { char.atom = atom; char.style = selected[0].style; });
  return true;
}

/** Show a web link as an icon, or bring its words back. */
export function pageLinkIcon(text: string, start: number, end: number): { text: string; end: number } {
  const chars = styledChars(text);
  const old = chars[start]?.atom;
  if (old?.kind !== 'link' || chars.slice(start,end).some(char => char.atom !== old) || chars[end]?.atom === old) throw Error('링크를 다시 선택하세요.');
  const on = old.label !== linkIcon;
  // An icon keeps the words on the first line of its title and the link's own title below.
  const saved = linkTitle(old.raw).split('\n');
  const words = on ? old.label : saved.shift() || old.target;
  const note = saved.join('\n');
  const label = on ? linkIcon : /[\[\]\n]/.test(words) ? old.target : words;
  const value = on ? note ? words + '\n' + note : words === old.target ? '' : words : note;
  const title = value && ' "' + value.replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/\n/g,'&#10;') + '"';
  const atom = { ...old, label, raw: '[' + label + '](' + old.target + title + ')' };
  chars.splice(start,end - start,...label.split('').map(ch => ({ ch, style: chars[start].style, atom })));
  return { text: serializeInline(chars), end: start + label.length };
}

export function pageLink(text: string, start: number, end: number, url: string | null) {
  const chars = styledChars(text);
  const selected = chars.slice(start,end);
  const label = selected.map(char => char.ch).join('');
  if (!label || (url !== null && /[\[\]\r\n]/.test(label))) throw Error('대괄호가 없는 한 줄의 글을 먼저 선택하세요.');
  if (url === null) {
    const atom = selected[0].atom;
    if (!atom || atom.label !== label || selected.some(char => char.atom !== atom)) throw Error('링크를 다시 선택하세요.');
    if (label === linkIcon) {
      const shown = pageLinkIcon(text,start,end);
      return pageLink(shown.text,start,shown.end,null);
    }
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
