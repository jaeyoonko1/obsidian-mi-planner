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
  displayText: string;
  styles: Styles;
  richText?: { text: string; styles: Styles }[][];
  colSpan: number;
  rowSpan: number;
}

// The existing Office tokenizer uses plain strings only, including for scripts, images and CSS.
const { htmlToBlocks }: {
  htmlToBlocks(html: string, options: { keepSingleExcelCell: boolean }):
    { rows: unknown[]; excel?: { cells: ExcelCell[] }; truncated?: unknown } | null;
} = require('../../core/markdown/excel/paste-html.js');

function withStyles(prefix: string, body: string): string {
  const styles = prefix.match(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi);
  return (styles ?? []).join('') + body;
}

function fragment(html: string): string {
  const header = html.slice(0, 4096).split('<', 1)[0];
  const from = Number(/^StartFragment:\s*(\d+)/im.exec(header)?.[1]);
  const to = Number(/^EndFragment:\s*(\d+)/im.exec(header)?.[1]);
  if (from >= 0 && to > from) {
    // CF_HTML offsets address bytes from the beginning of the header, including CRLF.
    const bytes = new TextEncoder().encode(html);
    const decoder = new TextDecoder();
    if (to <= bytes.length) {
      const body = decoder.decode(bytes.subarray(from, to));
      if (/<table\b/i.test(body)) return withStyles(decoder.decode(bytes.subarray(0, from)), body);
    }
  }
  const start = /<!--\s*StartFragment\s*-->/i.exec(html);
  const end = /<!--\s*EndFragment\s*-->/i.exec(html);
  if (start && end && start.index < end.index) {
    const body = html.slice(start.index + start[0].length, end.index);
    if (/<table\b/i.test(body)) return withStyles(html.slice(0, start.index), body);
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

export function readHtmlTable(html: string): { rows: Cell[][] } | null {
  // Request the same per-cell style and merge metadata for PowerPoint as for Excel.
  const source = '<html xmlns:x="urn:schemas-microsoft-com:office:excel">' + fragment(html) + '</html>';
  const block = htmlToBlocks(source, { keepSingleExcelCell: true });
  if (!block?.excel?.cells.length) return null;
  if (block.truncated) throw new Error('표가 너무 큽니다. 복사할 셀 범위를 줄이세요.');
  const rows: Cell[][] = block.rows.map(() => []);
  for (const cell of block.excel.cells) {
    const run = cell.richText?.flat().find(r => r.text.trim());
    const style = { ...cell.styles, ...run?.styles };
    rows[cell.row].push({
      text: cell.displayText,
      bold: /^(bold|[6-9]00)$/i.test(style['font-weight']),
      fill: cssColor(cell.styles['background-color']),
      color: cssColor(style.color),
      align: cell.styles['text-align'] ?? null,
      colSpan: cell.colSpan,
      rowSpan: cell.rowSpan,
    });
  }
  return { rows };
}
