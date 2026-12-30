import { physicalLines, segment, type Block } from './blocks';
import { splitColumns } from './columns';
import { buildLine, newLine, parseLine, type Line } from './lines';

export interface EditableRow extends Line {
  id: number; src: string; sig: string; eol: string; type: 'line';
  callout?: string; quoteGap?: string;
}
export interface RawRow { id: number; src: string; eol: string; type: 'raw'; block: Block | null; physical: number }
export type Row = EditableRow | RawRow;
export interface DocumentModel { header: string; eol: string; rows: Row[] }

let nextId = 0;
export function makeRow(line: Partial<Line> = {}, eol = ''): EditableRow {
  return { ...newLine(line), id: ++nextId, type: 'line', src: '', sig: '', eol };
}

function fromSource(src: string, eol: string): EditableRow {
  const line = parseLine(src);
  const callout = line.kind === 'quote' ? /^\[![\w-]+\][+-][ \t]*/.exec(line.text)?.[0] : undefined;
  if (callout) line.text = line.text.slice(callout.length);
  return { ...makeRow(line, eol), src, sig: buildLine(line), callout };
}

export function separateFrontmatter(text: string): { header: string; body: string } {
  const opener = /^(?:\ufeff)?---[ \t]*(?:\r\n|\r|\n)/.exec(text);
  if (opener) {
    let end = opener[0].length;
    for (const line of physicalLines(text.slice(end))) {
      end += line.src.length + line.eol.length;
      if (/^(?:---|\.\.\.)[ \t]*$/.test(line.src)) {
        return { header: text.slice(0, end), body: text.slice(end) };
      }
    }
  }
  return text.startsWith('\ufeff') ? { header: '\ufeff', body: text.slice(1) } : { header: '', body: text };
}

export function readDocument(text: string): DocumentModel {
  const { header, body } = separateFrontmatter(text);
  const { pre, blocks, rest, eol } = segment(body);
  const rows: Row[] = [];
  const addPhysical = (value: string) => {
    for (const line of physicalLines(value)) rows.push(fromSource(line.src, line.eol));
  };
  if (splitColumns(body).separators.length) {
    rows.push({ id: ++nextId, src: body, eol: '', type: 'raw', block: null, physical: physicalLines(body).length });
  } else {
    addPhysical(pre + rest);
    for (const block of blocks) {
      const ending = /^(?:\r\n|\r|\n)/.exec(block.gap)?.[0] || '';
      if (block.kind === 'p' || block.kind === 'h' || block.kind === 'list' ||
          (block.kind === 'quote' && physicalLines(block.src).every(line => line.src.startsWith('> ')))) {
        addPhysical(block.src + ending);
      } else {
        rows.push({ id: ++nextId, src: block.src, eol: ending, type: 'raw', block,
          physical: physicalLines(block.src).length });
      }
      const gap = block.gap.slice(ending.length);
      const last = rows.at(-1);
      if (last?.type === 'line' && last.kind === 'quote' && /^(?:\r\n|\r|\n)$/.test(gap)) last.quoteGap = gap;
      else addPhysical(gap);
    }
  }
  return { header, eol: (/\r\n|\r|\n/.exec(body || header)?.[0] || eol), rows };
}

export function rowSource(row: Row): string {
  if (row.type === 'raw') return row.src;
  const current = buildLine(row);
  if (current === row.sig) return row.src;
  // Two spaces cannot nest a child below "1. " in Obsidian. One Markdown tab is one MI level.
  if (row.kind === 'n' && row.depth) return '\t'.repeat(row.depth) + current.slice(2*row.depth);
  if (row.kind === 'quote' && row.callout) return current.replace(/^([ \t]*> )/, '$1'+row.callout);
  // A quote can hold a list, a task or a heading. Editing the words must not turn its marker into plain text.
  return row.kind === 'quote' && !/^[ \t]*> (?:\\|\d+\\)/.test(row.src)
    ? current.replace(/^([ \t]*> )(?:\\(?=>|[-+*] |#{1,6} )|(\d{1,9})\\(?=[.)] ))/, '$1$2') : current;
}

export function quoteSeparator(row: Row, next: Row | undefined, eol: string): string {
  if (row.type !== 'line') return '';
  if (row.quoteGap) return row.quoteGap;
  if (row.kind !== 'quote' || next?.type !== 'line' || next.kind !== 'p' || !next.text) return '';
  return buildLine(next) !== next.sig || buildLine(row) !== row.sig ? row.eol || eol : '';
}

export function writeDocument(doc: DocumentModel): string {
  const body = doc.rows.map((row, index) => {
    const source = rowSource(row);
    const ending = row.eol || (index === doc.rows.length - 1 || /[\r\n]$/.test(source) ? '' : doc.eol);
    return source + ending + quoteSeparator(row,doc.rows[index+1],doc.eol);
  }).join('');
  const join = body && doc.header.length > 1 && !/[\r\n]$/.test(doc.header) ? doc.eol : '';
  return doc.header + join + body;
}

export function physicalIndex(rows: readonly Row[], index: number): number {
  let physical = 0;
  for (let i = 0; i < index; i++) {
    const row = rows[i];
    physical += row.type === 'raw' ? row.physical : 1 + Number(!!quoteSeparator(row,rows[i+1],'\n'));
  }
  return physical;
}
