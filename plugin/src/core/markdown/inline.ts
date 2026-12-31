import { COLORS, HIGHLIGHTS, SIZES, escapeHtml, palette, safeHref } from './sanitize';
import { inlineMath, mathBlocks } from './math';
import { segment } from './blocks';
import { numberedDate, standalonePresentation } from './lines';
import { imageToken } from './image';
import { localPath } from './fileLink';

export interface Style {
  bold: boolean; italic: boolean; strike: boolean; underline: boolean;
  highlight: string; color: string; size: number;
}
export const emptyStyle: Readonly<Style> = {
  bold: false, italic: false, strike: false, underline: false, highlight: '', color: '', size: 0,
};
interface Atom { kind: 'wiki' | 'link' | 'code' | 'math' | 'image'; target: string; raw: string; label: string }
export interface StyledChar { ch: string; style: Style; atom?: Atom }
type BooleanStyle = 'bold' | 'italic' | 'strike' | 'underline';
type Delimiter = BooleanStyle | 'highlight' | 'span';
type Token = { raw: string; atom?: Atom; text?: string; style?: Partial<Style>; closed?: boolean };

const markers: Record<string, Delimiter> = {
  '**': 'bold', '*': 'italic', '~~': 'strike', '==': 'highlight', '<u>': 'underline',
};
const wikiToken = /^\[\[([^\[\]\x00-\x1f\\|]+)(?:\|([^\[\]\x00-\x1f]+))?\]\]/;
const linkToken = /^\[([^\[\]\n]+)\]\(([^\s()<>"]+)(?: "([^"\n]*)")?\)/;
/** A link drawn as an icon. Its words wait in the Markdown title, so other apps show the same emoji and a tooltip. */
export const linkIcon = '🔗';
export const linkTitle = (raw: string) => (linkToken.exec(raw)?.[3] ?? '').replace(/&(quot|amp|#10);/g, (_, name) => name === 'quot' ? '"' : name === 'amp' ? '&' : '\n');
const atomCode = /^\x60([^\x60\n]+)\x60/;

export interface SourceSpan { start: number; end: number }
const displayMath = (text: string) => text.includes('$$') && mathBlocks([text]).length > 0;
export function styledChars(text: string, spans?: SourceSpan[], syntax?: number[]): StyledChar[] {
  if (displayMath(text)) return text.split('').map((ch, start) => {
    spans?.push({ start, end: start + 1 });
    return { ch, style: emptyStyle };
  });
  const tokens: Token[] = [];
  const formulas = text.includes('$') ? new Map(inlineMath(text).map(m => [m.start, m.end])) : undefined;
  const open = new Map<Delimiter, Token>();
  const push = (raw: string, atom?: Atom) => tokens.push({ raw, atom, text: atom?.label });
  const toggle = (kind: Delimiter, raw: string, style: Partial<Style>, canOpen: boolean, canClose: boolean) => {
    const opener = open.get(kind);
    if (opener && canClose) {
      opener.closed = true;
      open.delete(kind);
      tokens.push({ raw, closed: true, style: kind === 'span' ? { color: '', size: 0 } : { [kind]: emptyStyle[kind] } });
    } else if (!opener && canOpen) {
      const token = { raw, style };
      open.set(kind, token);
      tokens.push(token);
    } else push(raw);
  };
  for (let i = 0; i < text.length;) {
    const ch = text[i];
    const end = ch === '$' && formulas?.get(i);
    if (end) {
      const raw = text.slice(i, end);
      push(raw, { kind: 'math', raw, target: '', label: raw });
      i = end;
      continue;
    }
    if (ch === '\\' && text[i + 1] && ('\\*\x60~=<[]>!#-.+_)|'.includes(text[i + 1]) || (i === 0 && /[ \t]/.test(text[i + 1])))) {
      tokens.push({ raw: text.slice(i, i + 2), text: text[i + 1] });
      i += 2;
      continue;
    }
    if (ch === '!' && text[i+1] === '[') {
      const token = imageToken(text.slice(i));
      if (token) {
        const {raw,href,image} = token;
        push(raw, href ? {kind:'link',raw,target:href,label:href} :
          {kind:'image',raw,target:image!.path,label:'\ufffc'});
        i += raw.length;
        continue;
      }
    }
    if (ch === '!' && text.startsWith('![[', i)) {
      const embed = wikiToken.exec(text.slice(i + 1));
      if (embed && /\.pptx(?:#(?:\d+|id=\d+))?$/i.test(embed[1])) {
        const raw = '!' + embed[0];
        push(raw, { kind: 'wiki', raw, target: embed[1], label: embed[2] || embed[1] });
        i += raw.length;
        continue;
      }
    }
    if (ch === '[' || ch === '\x60') {
      const rest = text.slice(i);
      const wiki = ch === '[' ? wikiToken.exec(rest) : null;
      const link = ch === '[' && !wiki ? linkToken.exec(rest) : null;
      const code = ch === '\x60' ? atomCode.exec(rest) : null;
      if (wiki || (link && (safeHref(link[2]) || localPath(link[2]))) || code) {
        const atom: Atom = wiki ? { kind: 'wiki', raw: wiki[0], target: wiki[1], label: wiki[2] || wiki[1] } :
          code ? { kind: 'code', raw: code[0], target: '', label: code[1] } :
          { kind: 'link', raw: link![0], target: link![2], label: link![1] };
        push(atom.raw, atom);
        i += atom.raw.length;
        continue;
      }
    }
    if (ch === '*' || text.startsWith('~~', i) || text.startsWith('==', i)) {
      let end = i + 1;
      while (text[end] === ch) end++;
      const canOpen = end < text.length && !/\s/.test(text[end]);
      const canClose = i > 0 && !/\s/.test(text[i - 1]);
      const run = text.slice(i, end);
      if (run === '***') {
        const order = open.has('bold') || open.has('italic') ? ['*', '**'] : ['**', '*'];
        for (const marker of order) toggle(markers[marker], marker, { [markers[marker]]: true }, canOpen, canClose);
      } else if (markers[run]) {
        const kind = markers[run];
        toggle(kind, run, kind === 'highlight' ? { highlight: HIGHLIGHTS[0] } : { [kind]: true }, canOpen, canClose);
      } else push(run);
      i = end;
      continue;
    }
    if (ch === '<') {
      const tag = /^<(\/?)(u|mark|span)(?:[ \t]+style="([^"]*)")?[ \t]*>/i.exec(text.slice(i));
      if (tag) {
        const name = tag[2].toLowerCase();
        const kind = name === 'u' ? 'underline' : name === 'mark' ? 'highlight' : 'span';
        const css = tag[3];
        let style: Partial<Style> | undefined;
        if (name === 'u' && css === undefined) style = { underline: true };
        if (name === 'mark') {
          const color = css === undefined ? HIGHLIGHTS[0] :
            palette(/^background:\s*(#[a-f0-9]{6})\s*;?$/i.exec(css)?.[1] || '', HIGHLIGHTS);
          if (color) style = { highlight: color };
        }
        if (name === 'span' && css !== undefined) {
          const rest = css.replace(/(?:^|;)\s*(?:color|font-size):[^;]*/gi, '').replace(/[;\s]/g, '');
          const color = palette(/(?:^|;)\s*color:\s*(#[a-f0-9]{6})(?=\s*(?:;|$))/i.exec(css)?.[1] || '', COLORS);
          const size = Number(/(?:^|;)\s*font-size:\s*(\d{1,2})px(?=\s*(?:;|$))/i.exec(css)?.[1]);
          if (!rest && (color || SIZES.includes(size))) style = { color, size: SIZES.includes(size) ? size : 0 };
        }
        if (tag[1] ? css === undefined : style) {
          toggle(kind, tag[0], style || {}, !tag[1], !!tag[1]);
          i += tag[0].length;
          continue;
        }
      }
    }
    push(ch);
    i++;
  }
  const chars: StyledChar[] = [];
  let style = { ...emptyStyle };
  let offset = 0;
  for (const token of tokens) {
    if (syntax && (token.closed || token.atom && token.atom.kind !== 'math' ||
        (!token.atom && token.text !== undefined && token.raw.startsWith('\\')))) {
      syntax.push(offset);
    }
    if (token.closed) style = { ...style, ...token.style };
    else {
      const value = token.text ?? token.raw;
      for (let i = 0; i < value.length; i++) {
        chars.push({ ch: value[i], style, atom: token.atom });
        if (spans) spans.push(token.text !== undefined && token.atom?.kind !== 'math' ? { start: offset, end: offset + token.raw.length }
          : { start: offset + i, end: offset + i + 1 });
      }
    }
    offset += token.raw.length;
  }
  return chars;
}

export const plainText = (text: string): string => styledChars(text).map(char => char.ch).join('');

export function escapePlain(text: string): string {
  if (!text || displayMath(text)) return text;
  let result = text;
  if (/^[ \t]/.test(text)) result = '\\' + text;
  else if (!numberedDate.test(text) && /^\d{1,9}[.)](?:[ \t]|$)/.test(text)) {
    result = text.replace(/^(\d+)/,'$1\\');
  } else if (/^[>|#+*\-_=~\x60<]/.test(text) && segment(text).blocks[0]?.kind !== 'p') {
    result = '\\' + text;
  }
  // Protect consumed syntax only. Escaping a code span may expose new
  // delimiters inside it, so tokenize the result again when necessary.
  if (!/[\\*\x60~=<[]/.test(result)) return result;
  let escapes = new Set<number>();
  if (result !== text) escapes.add(result.indexOf('\\'));
  for (;;) {
    const syntax: number[] = [];
    const chars = styledChars(result,undefined,syntax);
    if (!syntax.length || chars.map(char=>char.ch).join('') === text) return result;
    const add = new Set(syntax.filter(i=>!escapes.has(i)));
    for (const i of add) {
      if (result[i] !== '\\' || result[i-1] === '\\') continue;
      let j = i+1;
      while (result[j] === '\\' && !escapes.has(j)) j++;
      // Preserve the parity of a final escaped dollar (literal currency).
      if (result[j] === '$' && (j-i)%2) j--;
      for (let k=i+1;k<j;k++) add.add(k);
    }
    if (!add.size) return result;
    let next = '';
    const protectedAt = new Set<number>();
    for (let i=0; i<result.length; i++) {
      if (escapes.has(i) || add.has(i)) protectedAt.add(next.length);
      if (add.has(i)) next += '\\';
      next += result[i];
    }
    result = next;
    escapes = protectedAt;
  }
}

function same(a: Style, b: Style): boolean {
  return a.bold === b.bold && a.italic === b.italic && a.strike === b.strike && a.underline === b.underline &&
    a.highlight === b.highlight && a.color === b.color && a.size === b.size;
}

export function runs(chars: readonly StyledChar[]) {
  const output: { text: string; style: Style; atom?: Atom }[] = [];
  for (const char of chars) {
    const last = output[output.length - 1];
    if (last && last.atom === char.atom && same(last.style, char.style)) last.text += char.ch;
    else output.push({ text: char.ch, style: char.style, atom: char.atom });
  }
  return output;
}

export function serializeInline(source: readonly StyledChar[]): string {
  const text = serialize(source, false);
  if (!/==|\*|~~|\\/.test(text)) return text;
  // Markers cannot touch a space, so overlapping styles next to one can break. The words must survive that.
  const words = source.map(char => char.ch).join('');
  const parsed = styledChars(text);
  const intact = parsed.map(char => char.ch).join('') === words;
  // A literal marker can join a wrapper and move emphasis without changing a single letter.
  if (intact && (!/[=~*]/.test(words) || parsed.every((char, i) =>
    /\s/.test(char.ch) || same(char.style, source[i].style)))) return text;
  if (/[\\=~*]/.test(words)) {
    for (const bare of [false, true]) {
      const escaped = serialize(source, true, bare, true);
      if (plainText(escaped) === words) return escaped;
    }
  }
  if (intact) return text;
  const upright = () => source.map(char => ({ ...char, style: { ...char.style, italic: false } }));
  // Italic that ends exactly where bold starts under a third style leaves '*****', which nothing can read.
  for (const next of [() => serialize(source, true), () => serialize(source, true, true), () => serialize(upright(), true, true, true)]) {
    const other = next();
    if (plainText(other) === words) return other;
  }
  // Leave caller-owned syntax (such as a backtick) intact if the mismatch is unrelated.
  return /[\\=~*]/.test(words) && !source.some(char => char.atom) ? escapePlain(words) : text;
}

function serialize(source: readonly StyledChar[], tags: boolean, bare = false, protect = false): string {
  const chars = source.map(char => ({ ...char, atom: char.atom?.kind === 'math' ? undefined : char.atom, style: { ...char.style } }));
  for (const key of ['bold', 'italic', 'strike', 'highlight'] as const) {
    // Markdown delimiters need a non-space on both sides of a styled run.
    let start = 0;
    while (start < chars.length) {
      const value = chars[start].style[key];
      if (!value || (key === 'highlight' && value !== HIGHLIGHTS[0])) { start++; continue; }
      let end = start + 1;
      while (end < chars.length && chars[end].style[key] === value) end++;
      for (let left = start; left < end && /\s/.test(chars[left].ch); left++) {
        Object.assign(chars[left].style, { [key]: emptyStyle[key] });
      }
      for (let right = end - 1; right >= start && /\s/.test(chars[right].ch); right--) {
        Object.assign(chars[right].style, { [key]: emptyStyle[key] });
      }
      start = end;
    }
  }
  if (bare) for (let start = 0; start < chars.length; start++) {
    if (!/\s/.test(chars[start].ch)) continue;
    let end = start + 1;
    while (end < chars.length && /\s/.test(chars[end].ch)) end++;
    if (!chars.slice(start, end + 1).every(char => same(char.style, chars[start - 1]?.style ?? emptyStyle)))
      for (const char of chars.slice(start, end)) Object.assign(char.style, { bold: false, italic: false, strike: false });
    start = end - 1;
  }
  type Wrapper = { open: string; close: string };
  function wrappers(style: Style): Wrapper[] {
    const result: Wrapper[] = [];
    if (style.strike) result.push({ open: '~~', close: '~~' });
    if (style.bold) result.push({ open: '**', close: '**' });
    if (style.italic) result.push({ open: '*', close: '*' });
    if (style.highlight) result.push(style.highlight === HIGHLIGHTS[0] ? tags ? { open: '<mark>', close: '</mark>' } : { open: '==', close: '==' } :
      { open: '<mark style="background:' + style.highlight + '">', close: '</mark>' });
    if (style.underline) result.push({ open: '<u>', close: '</u>' });
    if (style.color || style.size) {
      const css = [style.color && 'color:' + style.color, style.size && 'font-size:' + style.size + 'px'].filter(Boolean).join(';');
      result.push({ open: '<span style="' + css + '">', close: '</span>' });
    }
    return result;
  }
  let open: Wrapper[] = [];
  let text = '';
  const parts = runs(chars);
  const styles = parts.map(run => wrappers(run.style));
  const has = (list: Wrapper[] | undefined, item: Wrapper) => !!list?.some(other => other.open === item.open);
  for (const [index, run] of parts.entries()) {
    // The style that lasts longest goes outside, so a short one inside it does not cut it into pieces.
    const until = (item: Wrapper) => { let end = index; while (has(styles[end + 1], item)) end++; return end; };
    const kept: Wrapper[] = [];
    for (const item of open) { if (!has(styles[index], item)) break; kept.push(item); }
    // Bold and italic toggle independently, so overlapping ranges need no duplicated star run.
    if (open.slice(kept.length).every(item => item.open.startsWith('*')))
      kept.push(...open.slice(kept.length).filter(item => has(styles[index], item)));
    const added = styles[index].filter(item => !has(kept, item)).sort((a, b) => until(b) - until(a));
    text += open.filter(item => !has(kept, item)).reverse().map(item => item.close).join('') + added.map(item => item.open).join('');
    const next = [...kept, ...added];
    open = next;
    if (run.atom && run.atom.label === run.text) text += run.atom.raw;
    else if (protect && /[\\=~*]/.test(run.text)) {
      // Literal delimiters can combine with the wrappers of either neighbouring run.
      text += run.text.replace(/[\\=~*<\x60\[]/g, ch => '\\' + ch);
    } else {
      // Protect a literal opener before testing whether the surrounding styles round-trip.
      let literal = escapePlain(run.text);
      if (parts[index+1]?.atom?.kind === 'code' && literal.endsWith('`') && !literal.endsWith('\\`'))
        literal = literal.slice(0,-1) + '\\`';
      text += /^\\[ \t|]/.test(literal) ? literal.slice(1) : literal;
    }
  }
  return text + open.reverse().map(item => item.close).join('');
}

function idHtml(text: string): string {
  return escapeHtml(text)
    .replace(/(?<![\w-])\d+(?:[.,]\d+)*[ \t]+(?:[nµμumckMGT]?m²?|[µμumkMGT]?s|[km]?g|[kMGT]?Hz|[mµμk]?[AVW]|°C|%|[kMGT]?B)(?![a-zA-Z])/g,
      '<span class="mi-unit">$&</span>')
    .replace(/\b(?:T-\d{4,}|S-[0-9A-Z]{4,})\b/g, id =>
    '<button type="button" class="idl" data-link="' + id + '" title="Ctrl+클릭으로 열기">' + id + '</button>');
}

export function inlineToHtml(text: string, interactive = true, autoSlides = true, picture?: (raw:string)=>string): string {
  const slide = interactive && autoSlides && standalonePresentation(text);
  return runs(styledChars(text)).map(({ text: value, style, atom }) => {
    let html = interactive && !atom ? idHtml(value) : escapeHtml(value);
    if (atom?.kind === 'code') html = '<code>' + html + '</code>';
    if (atom?.kind === 'math') html = '<span class="mi-math-source">' + html + '</span>';
    if (atom?.kind === 'image') html = picture?.(atom.raw) ?? escapeHtml(atom.raw);
    else if (interactive && atom && atom.kind !== 'code' && atom.kind !== 'math') html = '<button type="button" class="' +
      (atom.kind === 'wiki' ? 'wl' : atom.label === linkIcon ? 'wl md-link mi-link-icon' : 'wl md-link') + '" data-link="' + escapeHtml(atom.target) +
      (atom.kind === 'wiki' && atom.raw.startsWith('![[') || atom.target === slide ? '" data-office-embed title="프레젠테이션 열기">' :
        (atom.kind === 'link' && atom.label === linkIcon ? '" aria-label="' + escapeHtml(linkTitle(atom.raw) || atom.target) : '') +
        '" title="Ctrl+클릭으로 열기">') + html + '</button>';
    if (!interactive && atom?.kind === 'link' && safeHref(atom.target))
      html = '<a href="' + escapeHtml(atom.target) + '">' + html + '</a>';
    if (style.bold) html = '<b>' + html + '</b>';
    if (style.italic) html = '<i>' + html + '</i>';
    if (style.strike) html = '<s>' + html + '</s>';
    if (style.underline) html = '<u>' + html + '</u>';
    if (style.highlight) html = '<mark' + (style.highlight === HIGHLIGHTS[0] ? '' : ' style="--mi-inline-hl:' + style.highlight + '"') + '>' + html + '</mark>';
    if (style.color || style.size) html = '<span style="' +
      [style.color && 'color:' + style.color, style.size && 'font-size:var(--mi-px-' + style.size + ')'].filter(Boolean).join(';') +
      '">' + html + '</span>';
    return html;
  }).join('');
}

export function sliceInline(text: string, start: number, end?: number): string {
  const chars = styledChars(text);
  if (start === 0 && (end === undefined || end >= chars.length)) return text;
  return serializeInline(chars.slice(start, end));
}
