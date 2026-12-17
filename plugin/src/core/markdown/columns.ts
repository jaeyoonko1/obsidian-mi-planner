import { segment } from './blocks';

export const MAX_COLUMNS = 4;
export const MAX_ROWS = 6;
export const isRowSeparator = (separator: string): boolean => separator.startsWith('<!-- row -->');

export function splitColumns(md: string) {
  const { blocks, eol, pre } = segment(md);
  const parts: string[] = [];
  const separators: string[] = [];
  let offset = pre.length;
  let start = 0;
  let inRow = 1;
  let rows = 1;
  for (const block of blocks) {
    const column = block.kind === 'comment' && block.src === '<!-- column -->' && inRow < MAX_COLUMNS;
    const row = block.kind === 'comment' && block.src === '<!-- row -->' && rows < MAX_ROWS;
    if (column || row) {
      parts.push(md.slice(start, offset));
      const following = /^(?:\r\n|\r|\n)/.exec(block.gap)?.[0] || '';
      separators.push(block.src + following);
      start = offset + block.src.length + following.length;
      if (row) { rows++; inRow = 1; } else inRow++;
    }
    offset += block.src.length + block.gap.length;
  }
  parts.push(md.slice(start));
  return { parts, separators, eol };
}

export function joinColumns({ parts, separators, eol }: ReturnType<typeof splitColumns>): string {
  const ending = /[\r\n]$/;
  let md = parts[0];
  separators.forEach((separator, index) => {
    if (md && !ending.test(md)) md += eol;
    md += separator;
    if (parts[index + 1] && !ending.test(separator)) md += eol;
    md += parts[index + 1];
  });
  return md;
}

export function rowsOf(separators: string[]): number[][] {
  const rows = [[0]];
  separators.forEach((separator, index) => {
    if (isRowSeparator(separator)) rows.push([index + 1]);
    else rows[rows.length - 1].push(index + 1);
  });
  return rows;
}
