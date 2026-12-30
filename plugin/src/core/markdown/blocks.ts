import { numberedDate, parseLine } from './lines';

type BlockKind = 'p' | 'h' | 'list' | 'code' | 'comment' | 'table' | 'quote' | 'hr' | 'deep' | 'html';
export interface Block { kind: BlockKind; src: string; gap: string }
interface Segments { eol: string; pre: string; rest: string; blocks: Block[] }
interface PhysicalLine { src: string; eol: string }

export function physicalLines(md: string): PhysicalLine[] {
  const result: PhysicalLine[] = [];
  let start = 0;
  for (const match of md.matchAll(/\r\n|\r|\n/g)) {
    result.push({ src: md.slice(start, match.index), eol: match[0] });
    start = match.index! + match[0].length;
  }
  if (start < md.length) result.push({ src: md.slice(start), eol: '' });
  return result;
}

const fence = /^ {0,3}(\x60{3,}|~{3,})(.*)$/;
const rule = /^ {0,3}(?:([-*_])(?:[ \t]*\1){2,}[ \t]*|={3,}[ \t]*)$/;
const heading = /^[ \t]*#{1,3}(?:[ \t]|$)/;
const deep = /^[ \t]*#{4,}(?:[ \t]|$)/;
const quote = /^ {0,3}>/;
const listPrefix = /^[ \t]*(?:[-+*]|\d{1,9}[.)])(?:[ \t]|$)/;
const isList = (line: string) => listPrefix.test(line) && !numberedDate.test(line.trimStart());
const tableStart = /^\s*\|/;
const htmlStart = /^ {0,3}<(?:\/?(?:script|style|iframe|object|table|div|details|section|pre|svg|form|ul|ol|video|audio|picture)\b|[!?])/i;
const pipe = (value: string) => /(^|[^\\])(?:\\\\)*\|/.test(value.replace(/\x60+[^\x60]*\x60+/g, ''));
const delimiter = (value: string) => /^(?:\s*\|)?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/.test(value);
const startsOther = (value: string) =>
  fence.test(value) || quote.test(value) || heading.test(value) || deep.test(value) ||
  isList(value) || value.trimStart().startsWith('<!--') || htmlStart.test(value);

function blockEnd(lines: PhysicalLine[], i: number): { end: number; kind: BlockKind } {
  const line = lines[i].src;
  const opening = fence.exec(line);
  let end = i;
  if (opening) {
    const close = new RegExp('^ {0,3}' + opening[1][0] + '{' + opening[1].length + ',}[ \t]*$');
    while (++end < lines.length && !close.test(lines[end].src)) { /* scan fenced source */ }
    return { end: Math.min(end, lines.length - 1), kind: 'code' };
  }
  if (line.trimStart().startsWith('<!--')) {
    while (end < lines.length - 1 && !lines[end].src.includes('-->')) end++;
    return { end, kind: 'comment' };
  }
  if (htmlStart.test(line)) {
    while (lines[end + 1]?.src.trim()) end++;
    return { end, kind: 'html' };
  }
  const table = !!lines[i + 1] && !startsOther(line) && pipe(line) && delimiter(lines[i + 1].src);
  if (table || tableStart.test(line)) {
    if (table) end++;
    while (lines[end + 1] && !startsOther(lines[end + 1].src) &&
      (table ? pipe(lines[end + 1].src) : tableStart.test(lines[end + 1].src))) end++;
    return { end, kind: 'table' };
  }
  if (quote.test(line)) {
    while (lines[end + 1] && quote.test(lines[end + 1].src)) end++;
    return { end, kind: 'quote' };
  }
  if (rule.test(line)) return { end, kind: 'hr' };
  if (deep.test(line)) return { end, kind: 'deep' };
  if (heading.test(line)) return { end, kind: 'h' };
  if (isList(line)) {
    const first = parseLine(line);
    while (lines[end + 1] && isList(lines[end + 1].src) && !rule.test(lines[end + 1].src)) {
      const next = parseLine(lines[end + 1].src);
      if (next.depth <= first.depth && next.kind !== first.kind) break;
      end++;
    }
    return { end, kind: 'list' };
  }
  return { end, kind: 'p' };
}

export function segment(md: string): Segments {
  const lines = physicalLines(md);
  const blocks: Block[] = [];
  let pre = '';
  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    if (!line.src.trim()) {
      const block = blocks[blocks.length - 1];
      if (block) block.gap += line.src + line.eol;
      else pre += line.src + line.eol;
      i++;
      continue;
    }
    const { end, kind } = blockEnd(lines, i);
    const src = lines.slice(i, end).map(part => part.src + part.eol).join('') + lines[end].src;
    blocks.push({ kind, src, gap: lines[end].eol });
    i = end + 1;
  }
  const eol = lines.find(line => line.eol)?.eol || '\n';
  return { eol, pre: blocks.length ? pre : '', rest: blocks.length ? '' : pre, blocks };
}

export const joinBlocks = ({ pre, blocks, rest }: Segments): string =>
  pre + blocks.map(block => block.src + block.gap).join('') + rest;

interface ListItem { type: 'ol' | 'ul'; mark: string | null; text: string; kids: ListItem[] }
function parseListLine(raw: string) {
  if (!isList(raw)) return null;
  const line = parseLine(raw);
  return { ind: /^[ \t]*/.exec(raw)![0].replace(/\t/g, '  ').length,
    type: (line.kind === 'n' ? 'ol' : 'ul') as ListItem['type'],
    mark: line.mark || null, text: line.text + (line.link ? ' [[' + line.link + ']]' : '') };
}

export function listTree(src: string): ListItem[] {
  const kids: ListItem[] = [];
  const stack: { ind: number; kids: ListItem[] }[] = [{ ind: -1, kids }];
  for (const { src: raw } of physicalLines(src)) {
    const parsed = parseListLine(raw);
    if (!parsed) continue;
    while (stack[stack.length - 1].ind >= parsed.ind) stack.pop();
    const { ind, ...item } = parsed;
    const node = { ...item, kids: [] as ListItem[] };
    stack[stack.length - 1].kids.push(node);
    stack.push({ ind, kids: node.kids });
  }
  return kids;
}
