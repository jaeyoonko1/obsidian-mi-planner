import { safeHref } from "../render/links";

interface Cell {
  text: string;
  bold: boolean;
  fill: string | null;
  color: string | null;
  align: string | null;
  colSpan: number;
  rowSpan: number;
}

type Styles = Record<string, string>;
interface ExcelCell {
  row: number;
  col: number;
  width?: string;
  height?: string;
  value?: {type: string} | null;
  displayText: string;
  styles: Styles;
  richText?: { text: string; styles: Styles }[][];
  colSpan: number;
  rowSpan: number;
}

// The existing Office tokenizer uses plain strings only, including for scripts, images and CSS.
const { htmlToBlocks, parseHtml, parseStyleSheet, styleOf, isDisplayed, cssPx }: {
  parseHtml(html: string): { root: HtmlNode; styles: string };
  parseStyleSheet(css: string): unknown[];
  styleOf(node: HtmlNode, rules: unknown[]): Styles;
  isDisplayed(node: HtmlNode, css: Styles): boolean;
  cssPx(value: string, parentPx: number): number | null;
  htmlToBlocks(html: string, options: { keepSingleExcelCell: boolean }):
    { rows: unknown[]; excel?: { cells: ExcelCell[]; columnWidths: (string | null)[]; rowHeights: (string | null)[] }; truncated?: unknown } | null;
} = require('../../core/markdown/excel/paste-html.js');

function withStyles(prefix: string, body: string): string {
  const styles = prefix.match(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi);
  return (styles ?? []).join('') + body;
}

function fragment(html: string, table = false): string {
  const header = html.slice(0, 4096).split('<', 1)[0];
  const from = Number(/^StartFragment:\s*(\d+)/im.exec(header)?.[1]);
  const to = Number(/^EndFragment:\s*(\d+)/im.exec(header)?.[1]);
  if (from >= 0 && to > from) {
    // CF_HTML offsets address bytes from the beginning of the header, including CRLF.
    const bytes = new TextEncoder().encode(html);
    const decoder = new TextDecoder();
    if (to <= bytes.length) {
      const body = decoder.decode(bytes.subarray(from, to));
      if (table ? /<table\b/i.test(body) : body.trim()) return withStyles(decoder.decode(bytes.subarray(0, from)), body);
    }
  }
  const start = /<!--\s*StartFragment\s*-->/i.exec(html);
  const end = /<!--\s*EndFragment\s*-->/i.exec(html);
  if (start && end && start.index < end.index) {
    const body = html.slice(start.index + start[0].length, end.index);
    if (table ? /<table\b/i.test(body) : body.trim()) return withStyles(html.slice(0, start.index), body);
  }
  return html.slice(Math.max(0, html.indexOf('<'))).replace(/\0+$/, '');
}

// Office system colors and fully transparent paints have no fixed sRGB value.
const basicColors = new Map(Object.entries({
  black: '000000', silver: 'C0C0C0', gray: '808080', grey: '808080', white: 'FFFFFF',
  maroon: '800000', red: 'FF0000', purple: '800080', fuchsia: 'FF00FF', magenta: 'FF00FF',
  green: '008000', lime: '00FF00', olive: '808000', yellow: 'FFFF00', navy: '000080',
  blue: '0000FF', teal: '008080', aqua: '00FFFF', cyan: '00FFFF', orange: 'FFA500',
}));
let paint: CanvasRenderingContext2D | null | undefined;
export function cssColor(value: string | undefined): string | null {
  const v = value?.trim();
  if (!v || /^(?:windowtext|window|transparent|currentcolor|none|auto)$/i.test(v)) return null;
  if (/^#[\da-f]{6}$/i.test(v)) return v;
  if (/^#[\da-f]{3}$/i.test(v)) return v.replace(/[\da-f]/gi, '$&$&');
  const rgb = /^rgba?\(\s*([\d.]+%?)[,\s]+([\d.]+%?)[,\s]+([\d.]+%?)(?:[,\s/]+([\d.]+%?))?\s*\)$/i.exec(v);
  if (rgb) {
    if (rgb[4] && !(parseFloat(rgb[4]) > 0)) return null;
    const channels = rgb.slice(1, 4).map(n => n.endsWith('%') ? Number(n.slice(0, -1)) * 255 / 100 : Number(n));
    if (!channels.every(Number.isFinite)) return null;
    return '#' + channels.map(n => Math.min(255, Math.round(n)).toString(16).padStart(2, '0')).join('');
  }
  const named = basicColors.get(v.toLowerCase());
  if (named) return '#' + named;
  if (!/^[a-z]+$/i.test(v) || typeof document === 'undefined') return null;
  // Chromium resolves the remaining CSS keywords without mounting clipboard HTML.
  paint ??= document.createElement('canvas').getContext('2d');
  if (!paint) return null;
  paint.fillStyle = 'transparent';
  paint.fillStyle = v;
  return /^#[\da-f]{6}$/i.test(paint.fillStyle) ? paint.fillStyle : null;
}

interface HtmlTable {
  rows: Cell[][];
  widths: (number | null)[];
  heights: (number | null)[];
  styles: Styles[][];
}

export function readHtmlTable(html: string): HtmlTable | null {
  // Request the same per-cell style and merge metadata for PowerPoint as for Excel.
  const source = '<html xmlns:x="urn:schemas-microsoft-com:office:excel">' + fragment(html, true) + '</html>';
  const block = htmlToBlocks(source, { keepSingleExcelCell: true });
  if (!block?.excel?.cells.length) return null;
  if (block.truncated) throw new Error('표가 너무 큽니다. 복사할 셀 범위를 줄이세요.');
  const rows: Cell[][] = block.rows.map(() => []);
  const styles: Styles[][] = block.rows.map(() => []);
  const px = (v?: string | null) => v ? cssPx(v, 16) : null;
  const widths = block.excel.columnWidths.map(px), heights = block.excel.rowHeights.map(px);
  for (const cell of block.excel.cells) {
    if (cell.colSpan === 1) widths[cell.col] ??= px(cell.width);
    if (cell.rowSpan === 1) heights[cell.row] ??= px(cell.height);
    const run = cell.richText?.flat().find(r => r.text.trim());
    const style = { ...cell.styles, ...run?.styles };
    styles[cell.row][cell.col] = style;
    rows[cell.row].push({
      text: cell.displayText,
      bold: /^(bold|[6-9]00)$/i.test(style['font-weight']),
      fill: cssColor(cell.styles['background-color']),
      color: cssColor(style.color),
      align: (!cell.styles['text-align'] || cell.styles['text-align'] === 'general') && cell.value?.type === 'number'
        ? 'right' : cell.styles['text-align'] ?? null,
      colSpan: cell.colSpan,
      rowSpan: cell.rowSpan,
    });
  }
  return { rows, widths, heights, styles };
}

export interface RichRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color?: string;
  font?: string;
  size?: number;
  baseline?: number;
  link?: string;
}
export interface RichParagraph {
  runs: RichRun[];
  bullet?: 'char' | 'number';
  level?: number;
}

interface HtmlNode {
  tag: string;
  attrs: Styles;
  children: HtmlNode[];
  text?: string;
}

// Tokenize as strings. Never mount clipboard markup or resolve its resources.
export function parseRichText(html: string): RichParagraph[] {
  const { root, styles } = parseHtml(fragment(html));
  const rules = parseStyleSheet(styles);
  const out: RichParagraph[] = [];
  let line: RichParagraph | undefined;
  function visit(node: HtmlNode, inherited: Omit<RichRun, 'text'>, list: string, level: number, depth: number): void {
    if (depth > 128) throw Error('문단이 너무 깊어요. 범위를 줄여 붙여넣으세요.');
    if (node.text != null) {
      let text = node.text.replace(/[\t\r\n ]+/g, ' ');
      if (!line?.runs.length) text = text.trimStart();
      if (!text) return;
      if (!line) out.push(line = { runs: [] });
      line.runs.push({ ...inherited, text });
      return;
    }
    const { tag, attrs } = node;
    if (/^(head|script|style|title|iframe|object|embed|img|svg|math|template|noscript|video|audio|input|button|xml)$/.test(tag)) return;
    const css = styleOf(node, rules);
    if (!isDisplayed(node, css) || /^(hidden|collapse)$/i.test(css.visibility) || /^ignore$/i.test(css['mso-list'])) return;
    if (tag === 'br') {
      if (!line) out.push({ runs: [] });
      line = undefined;
      return;
    }
    const style = { ...inherited };
    if (/^(b|strong)$/.test(tag) || /^(bold|bolder|[6-9]00)$/i.test(css['font-weight'])) style.bold = true;
    if (/^(i|em)$/.test(tag) || /italic|oblique/i.test(css['font-style'])) style.italic = true;
    if (tag === 'u' || /underline/i.test(css['text-decoration'] || css['text-decoration-line'])) style.underline = true;
    const color = cssColor(css.color || attrs.color);
    if (color) style.color = color;
    const font = (css['font-family'] || attrs.face)?.split(',')[0].trim().replace(/^["']|["']$/g, '');
    if (font) style.font = font;
    const size = cssPx(css['font-size'], (inherited.size ?? 12) * 4 / 3) ??
      (tag === 'font' ? [0,10,13,16,18,24,32,48][Number(attrs.size)] : undefined);
    if (size) style.size = Math.min(4000, Math.max(1, size * 0.75));
    const vertical = css['vertical-align'] || css['mso-text-raise'];
    if (tag === 'sup' || /^super|^[+]?\d+[.0-9]*pt$/i.test(vertical)) style.baseline = 30000;
    if (tag === 'sub' || /^sub|^-\d+[.0-9]*pt$/i.test(vertical)) style.baseline = -25000;
    if (tag === 'a') style.link = safeHref(attrs.href) ?? undefined;
    if (tag === 'ul' || tag === 'ol') { list = tag; level++; }
    const block = /^(p|div|li|h[1-6]|blockquote|tr)$/.test(tag);
    if (block) {
      line = undefined;
      if (tag === 'li' || css['mso-list'] && css['mso-list'] !== 'none') {
        const word = /level(\d+)/i.exec(css['mso-list']);
        out.push(line = { runs: [], bullet: list === 'ol' ? 'number' : 'char',
          level: Math.max(0, Math.min(8, (word ? Number(word[1]) : level) - 1)) });
      } else if (tag === 'p') out.push(line = { runs: [] });
    }
    for (const child of node.children) visit(child, style, list, level, depth + 1);
    if (block) line = undefined;
  }
  visit(root, {}, '', 0, 0);
  return out.some(p => p.runs.length) ? out : [];
}
