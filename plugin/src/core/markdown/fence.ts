import { physicalLines } from './blocks';
import type { RawRow, Row } from './serialize';

// Keep the original marker, indentation, language, closing whitespace and line endings out of the edit surface.
export function codeBody(row?: Row) {
  if (row?.type !== 'raw' || row.block?.kind !== 'code') return;
  const open = /^( {0,3})(\x60{3,}|~{3,})([^\r\n]*)(\r\n|\r|\n)/.exec(row.src);
  if (!open || /^(?:mi-[\w-]+|mermaid|dataview(?:js)?|tasks|query|math|ad-[\w-]+)(?:\s|$)/i.test(open[3].trim())) return;
  const close = /(?:^|\r\n|\r|\n)( {0,3}(\x60{3,}|~{3,})[ \t]*)$/.exec(row.src);
  if (!close || !close[2].startsWith(open[2])) return;
  const raw = row.src.slice(open[0].length,close.index);
  return { raw, text:raw.replace(/\r\n?/g,'\n'), open:open[0], eol:open[4], close:close[0] };
}

export function replaceCode(row: RawRow, block: NonNullable<ReturnType<typeof codeBody>>, from:number, to:number, value:string) {
  const rawOffset = (n:number) => {
    if (!block.raw.includes('\r\n')) return n;
    for (let i=0; i<n; i++) if (block.raw[i] === '\r' && block.raw[i+1] === '\n') { i++; n++; }
    return n;
  };
  const insert = value.replace(/\r\n?/g,'\n');
  const body = block.raw.slice(0,rawOffset(from)) + insert.replace(/\n/g,block.eol) + block.raw.slice(rawOffset(to));
  if (body === block.raw) return from + insert.length;
  // A pasted closing marker must not turn the remaining code into live Markdown.
  const marker = /\x60{3,}|~{3,}/.exec(block.open)![0];
  let width = marker.length;
  for (const match of body.matchAll(/^ {0,3}(\x60{3,}|~{3,})[ \t]*$/gm)) {
    if (match[1][0] === marker[0]) width = Math.max(width, match[1].length + 1);
  }
  const widen = (run: string) => run.length < width ? marker[0].repeat(width) : run;
  row.src = block.open.replace(/\x60{3,}|~{3,}/, widen) + body + block.close.replace(/\x60{3,}|~{3,}/, widen);
  row.block = { ...row.block!, src:row.src };
  row.physical = physicalLines(row.src).length;
  return from + insert.length;
}
