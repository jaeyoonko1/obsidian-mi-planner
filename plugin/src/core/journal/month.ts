import { addDays, isoWeek } from '../dates';
import { physicalLines, segment } from '../markdown/blocks';
import { cellText, parseNoteTable } from '../markdown/excel/note-table-model.js';
import { isExcelBlock, readExcelBlock } from '../markdown/excelBlock';
import { plainText } from '../markdown/inline';
import { parseLine } from '../markdown/lines';
import { separateFrontmatter } from '../markdown/serialize';

export type MonthAxis = 'across' | 'down';

export function monthWeeks(month: string): string[] {
  const prefix = month.slice(0, 7);
  const first = isoWeek(prefix + '-01').monday;
  const weeks = [first];
  for (let i = 1; i < 6; i++) {
    const monday = addDays(first, i * 7);
    if (!monday.startsWith(prefix)) break;
    weeks.push(monday);
  }
  return weeks;
}

export interface JournalPreview { first: string; linked: Set<string> }

export function journalPreview(source: string): JournalPreview {
  const preview: JournalPreview = { first: '', linked: new Set() };
  for (const block of segment(separateFrontmatter(source).body).blocks) {
    if (preview.first && block.kind !== 'list') continue;
    if (block.kind === 'table' || isExcelBlock(block)) {
      let cells: string[];
      if (block.kind === 'table') {
        const first = block.src.split(/\r\n?|\n/, 1)[0].trim();
        if (/^\|?[\s:|-]+\|?$/.test(first) && first.includes('-')) continue;
        const header = parseNoteTable(block.src)?.rows[0].cells ?? first.replace(/^\||\|$/g, '').split(/(?<!\\)\|/);
        cells = header.map(value => plainText(cellText(value)));
      } else {
        cells = readExcelBlock(block)?.rows[0].map(cell => cell?.displayText ?? '') ?? [];
      }
      const title = cells.map(value => value.replace(/[\r\n]+/g, ' ').trim()).filter(Boolean).join(', ');
      preview.first = title ? '표 · ' + title : '표';
      continue;
    }
    for (const { src } of physicalLines(block.src)) {
      const line = parseLine(src);
      if (block.kind === 'list' && line.link) preview.linked.add(line.link);
      else if (!preview.first) preview.first = plainText(line.text).trim();
    }
  }
  return preview;
}

export function allocate(lines: number, issues: number, capacity: number) {
  const journal = Math.min(1, lines);
  const total = journal + issues;
  if (total <= capacity) return { journal, issues, rest: 0 };
  const slots = Math.max(1, capacity - 1);
  return { journal, issues: slots - journal, rest: total - slots };
}

export function step(date: string, key: string, axis: MonthAxis): string {
  const horizontal = axis === 'across' ? 1 : 7;
  const vertical = axis === 'across' ? 7 : 1;
  switch (key) {
    case 'ArrowLeft': return addDays(date, -horizontal);
    case 'ArrowRight': return addDays(date, horizontal);
    case 'ArrowUp': return addDays(date, -vertical);
    case 'ArrowDown': return addDays(date, vertical);
    default: return date;
  }
}
