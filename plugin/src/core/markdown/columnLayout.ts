// Ported from MI_Planner f04aa8c, web/js/note-column-layout.js:62-202.
import { isRowSeparator, joinColumns, MAX_COLUMNS, MAX_ROWS, rowsOf, splitColumns } from './columns';
import { readDocument, separateFrontmatter, writeDocument } from './serialize';

export type Columns = ReturnType<typeof splitColumns>;
type Side = 'left' | 'right';
export interface Layout { mode: 'fit' | 'scroll'; rows: number[][] }
export interface LayoutMeta { mode?: string; widths?: number[]; rows?: number[][] }
const BOUNDARY = '<!-- column -->';
const ROW_BOUNDARY = '<!-- row -->';
const ENDING = /(?:\r\n|\r|\n)$/;

export function columnDocument(text: string) {
  const { header, body } = separateFrontmatter(text);
  const columns = splitColumns(body);
  columns.eol = /\r\n|\r|\n/.exec(body || header)?.[0] || columns.eol;
  return { header, columns };
}

export function columnText(header: string, columns: Columns): string {
  const body = joinColumns(columns);
  const gap = header.length > 1 && body && !ENDING.test(header) ? columns.eol : '';
  return header + gap + body;
}

export const rowIndexOf = (rows: number[][], index: number) => rows.findIndex((row) => row.includes(index));

const kinds = (separators: string[]) => separators.map((s) => (isRowSeparator(s) ? 'r' : 'c')).join('');

// An unfinished fenced block or comment absorbs a new boundary. Leave the text untouched then.
export function verified(proposal: Columns) {
  const split = splitColumns(joinColumns(proposal));
  const ok = split.parts.length === proposal.parts.length && kinds(split.separators) === kinds(proposal.separators);
  return ok ? proposal : null;
}

/** New empty column at the end of the last row (the original '단 추가'). */
export function appendColumn(document: Columns) {
  const rows = rowsOf(document.separators);
  return insertColumn(document, rows[rows.length - 1].slice(-1)[0], 'right');
}

/** New empty column left or right of part `index`, inside the same row. */
export function insertColumn(document: Columns, index: number, side: Side) {
  const rows = rowsOf(document.separators);
  if (rows[rowIndexOf(rows, index)].length >= MAX_COLUMNS) return null;
  const parts = [...document.parts];
  const separators = [...document.separators];
  parts.splice(side === 'left' ? index : index + 1, 0, '');
  separators.splice(index, 0, BOUNDARY + document.eol);
  return verified({ ...document, parts, separators });
}

/** New empty one-column row right below row `row`. */
export function addRowBelow(document: Columns, row: number) {
  const rows = rowsOf(document.separators);
  if (rows.length >= MAX_ROWS) return null;
  const last = rows[row].slice(-1)[0];
  const parts = [...document.parts];
  const separators = [...document.separators];
  parts.splice(last + 1, 0, '');
  separators.splice(last, 0, ROW_BOUNDARY + document.eol);
  return verified({ ...document, parts, separators });
}

const hasText = (text: string) => text.trim() !== '';

function mergeText(first: string, second: string, eol: string) {
  if (!hasText(first)) return second;
  if (!hasText(second)) return first;
  // exactly one blank line between the two texts, whatever the first one already ends with
  let trailing = 0;
  for (let rest = first; ENDING.test(rest); trailing++) rest = rest.replace(ENDING, '');
  return first + eol.repeat(Math.max(0, 2 - trailing)) + second;
}

/** The column that receives the content of part `index` when it is deleted (before it, else after it). */
export function mergeTarget(separators: string[], index: number) {
  const rows = rowsOf(separators);
  const r = rowIndexOf(rows, index);
  const row = rows[r];
  const pos = row.indexOf(index);
  if (row.length > 1) return pos ? row[pos - 1] : row[1];
  return r ? rows[r - 1].slice(-1)[0] : rows[1]?.[0] ?? -1;
}

/**
 * Remove part `index` (and its marker). `merge` appends its text to mergeTarget(); `drop` discards it.
 * A column that is alone in its row removes the whole row. Returns {parts, separators, eol, target, merged}
 * where `target` (index before the removal) and `merged` (its new text) are set only when text moved.
 */
export function deleteColumn(document: Columns, index: number, mode: "merge" | "drop") {
  if (document.parts.length < 2) return null;
  const rows = rowsOf(document.separators);
  const row = rows[rowIndexOf(rows, index)];
  const parts = [...document.parts];
  const separators = [...document.separators];
  const target = mergeTarget(document.separators, index);
  let merged = null;
  if (mode === 'merge' && hasText(parts[index])) {
    merged = target < index ? mergeText(parts[target], parts[index], document.eol) : mergeText(parts[index], parts[target], document.eol);
    parts[target] = merged;
  }
  const marker = row.length > 1 ? (row[0] === index ? index : index - 1) : (index ? index - 1 : index);
  parts.splice(index, 1);
  separators.splice(marker, 1);
  const next = verified({ ...document, parts, separators });
  return next && { ...next, target: merged === null ? -1 : target, merged };
}

const equalWidths = (count: number) => {
  const base = Math.floor(100 / count);
  return Array.from({ length: count }, (_, i) => base + Number(i < 100 % count));
};

const validRow = (widths: unknown, count: number): widths is number[] => Array.isArray(widths) && widths.length === count
  && widths.every((width) => Number.isInteger(width) && width > 0)
  && widths.reduce((sum, width) => sum + width, 0) === 100;

/**
 * Layout for `shape` = columns per row (a plain number is one row). `meta` is the stored note_layout:
 * `{mode, widths}` for one row, `{mode, rows: [[...], ...]}` for several. Invalid rows fall back to equal widths.
 */
export function layoutFor(meta: LayoutMeta | null, shape: number | number[]): Layout {
  const counts = Array.isArray(shape) ? shape : [shape];
  const mode = meta?.mode === 'scroll' ? 'scroll' : 'fit';
  const stored = Array.isArray(meta?.rows) ? meta.rows : counts.length === 1 && meta?.widths ? [meta.widths] : [];
  const usable = stored.length === counts.length;
  return { mode, rows: counts.map((count, i) => (usable && validRow(stored[i], count) ? [...stored[i]] : equalWidths(count))) };
}

/** The part of the layout that is stored in `_page.json`. One-row notes keep the original `{mode, widths}` shape. */
export function layoutMeta(layout: Layout): LayoutMeta {
  if (layout.rows.length > 1) return { mode: layout.mode, rows: layout.rows.map((row) => [...row]) };
  return layout.rows[0].length > 1 ? { mode: layout.mode, widths: [...layout.rows[0]] } : { mode: layout.mode };
}

export function resizePair(widths: number[], index: number, left: number) {
  const total = widths[index] + widths[index + 1];
  const min = Math.min(10, Math.floor(total / 2));
  const next = [...widths];
  next[index] = Math.min(total - min, Math.max(min, Math.round(left)));
  next[index + 1] = total - next[index];
  return next;
}

/** Row widths after a column was inserted next to `pos`: the new column takes half of its neighbour. */
export function widthsAfterInsert(widths: number[], pos: number, side: Side) {
  const width = widths[pos];
  if (width < 2) return equalWidths(widths.length + 1);
  const added = Math.floor(width / 2);
  const kept = width - added;
  const next = [...widths];
  next.splice(pos, 1, ...(side === 'left' ? [added, kept] : [kept, added]));
  return next;
}

/** Row widths after the column at `pos` was removed: its width goes to the column that received the content. */
export function widthsAfterDelete(widths: number[], pos: number) {
  const next = [...widths];
  const heir = pos ? pos - 1 : 1;
  next[heir] += next[pos];
  next.splice(pos, 1);
  return next;
}

export function moveLine(doc: Columns, from: number, line: number, to: number, before?: number): Columns | null {
  if (from === to || doc.parts[from] === undefined || doc.parts[to] === undefined) return null;
  const source = readDocument(doc.parts[from]);
  const target = readDocument(doc.parts[to]);
  if (source.rows[line]?.type !== 'line') return null;
  const [moved] = source.rows.splice(line, 1);
  if (before !== undefined && (before < 0 || before > target.rows.length)) return null;
  target.rows.splice(before ?? target.rows.length, 0, moved);
  if (!/[\r\n]/.test(doc.parts[to])) target.eol = doc.eol;
  const parts = [...doc.parts];
  parts[from] = writeDocument(source);
  parts[to] = writeDocument(target);
  // The final column has no separator to reveal an unterminated fence or comment.
  const saved = readDocument(parts[to]).rows[before ?? target.rows.length - 1];
  if (moved.src.trim() && (saved?.type !== 'line' || saved.src !== moved.src)) return null;
  return verified({ ...doc, parts });
}
