import { emptyStyle, serializeInline, styledChars, type Style } from '../core/markdown/inline';
import { COLORS, HIGHLIGHTS, SIZES, palette } from '../core/markdown/sanitize';

export function formatText(text: string, start: number, end: number, operation: string, baseSize = 13): string {
  const chars = styledChars(text);
  if (start === end) {
    start = 0;
    end = chars.length;
  }
  const selection = chars.slice(start, end);
  if (!selection.length) return text;
  const selectedStyle = selection[0].style;
  const atoms = new Set(selection.flatMap(char => char.atom ? [char.atom] : []));
  const color = operation.startsWith('color:') ? palette(operation.slice(6), COLORS) : '';
  const highlight = operation.startsWith('highlight:') ? palette(operation.slice(10), HIGHLIGHTS) : '';
  const active = (key: keyof Style, value: Style[keyof Style]) => selection.every(char => char.style[key] === value);
  let update: Partial<Style>;
  switch (operation) {
    case 'bold': case 'italic': case 'underline': case 'strike':
      update = { [operation]: !active(operation, true) };
      break;
    case 'highlight':
      update = { highlight: active('highlight', HIGHLIGHTS[0]) ? '' : HIGHLIGHTS[0] };
      break;
    case 'clear': update = emptyStyle; break;
    case 'larger': case 'smaller': {
      const size = selectedStyle.size || baseSize;
      // Zoom makes 13px text measure 12.5px; a step has to be visible.
      const next = operation === 'larger' ? SIZES.find(px => px >= size + 1) : [...SIZES].reverse().find(px => px <= size - 1);
      if (!next) return text;
      update = { size: next };
      break;
    }
    default:
      if (!color && !highlight) return text;
      update = color ? { color: active('color', color) ? '' : color } :
        { highlight: active('highlight', highlight) ? '' : highlight };
  }
  const next = chars.map((char, i) => (i >= start && i < end) || (char.atom && atoms.has(char.atom)) ?
    { ...char, style: { ...char.style, ...update } } : char);
  return serializeInline(next);
}

export const tools = [
  ['bold', '굵게', '<b>B</b>'], ['italic', '기울임', '<i>I</i>'], ['underline', '밑줄', '<u>U</u>'],
  ['strike', '취소선', '<s>S</s>'], ['highlight', '형광펜', '<span class="sw"></span>'],
  ['color:#e5484d', '빨강', '<span class="sw" style="background:#e5484d"></span>'],
  ['color:#e8890c', '주황', '<span class="sw" style="background:#e8890c"></span>'],
  ['color:#2f9e5b', '초록', '<span class="sw" style="background:#2f9e5b"></span>'],
  ['color:#3b74e6', '파랑', '<span class="sw" style="background:#3b74e6"></span>'],
  ['larger', '글자 키우기', 'A+'], ['smaller', '글자 줄이기', 'A−'], ['clear', '서식 지우기', '⌫'],
] as const;
