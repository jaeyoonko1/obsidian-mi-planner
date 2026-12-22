import { addDays, isoWeek } from '../dates';
import { plainText } from '../markdown/inline';
import { parseLine } from '../markdown/lines';
import { splitDocument, taskLines } from './link';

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

export function journalLines(source: string): string[] {
  const { lines } = splitDocument(source);
  const tasks = taskLines(lines);
  const preview: string[] = [];
  lines.forEach(({ text }, index) => {
    if (tasks.get(index)?.id || !text.trim()) return;
    const value = plainText(parseLine(text).text).trim();
    if (value) preview.push(value);
  });
  return preview;
}

export function allocate(journal: number, issues: number, capacity: number) {
  const total = journal + issues;
  if (total <= capacity) return { journal, issues, rest: 0 };
  const slots = Math.max(1, capacity - 1);
  const shown = Math.min(journal, Math.max(1, slots - issues));
  return { journal: shown, issues: slots - shown, rest: total - slots };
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
