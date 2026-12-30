import type { Context } from '../contract';
import type { Row } from '../core/markdown/serialize';

export function childEnd(rows: readonly Row[], index: number): number {
  const parent = rows[index];
  if (!parent || parent.type !== 'line') return index + 1;
  let end = index + 1;
  while (end < rows.length) {
    const next = rows[end];
    if (parent.callout && parent.kind === 'quote') {
      const prior = rows[end-1];
      if (next.type !== 'line' || next.kind !== 'quote' || next.callout || prior.type !== 'line' || prior.quoteGap) break;
      end++;
      continue;
    }
    if (next.type !== 'line' || next.depth <= parent.depth) break;
    end++;
  }
  return end;
}

const headingLevel = (row: Row): number => row.type === 'line' && row.kind.startsWith('h') ? Number(row.kind[1]) : 0;

export function foldEnd(rows: readonly Row[], index: number): number {
  const level = headingLevel(rows[index]);
  if (!level) return childEnd(rows, index);
  let end = index + 1;
  while (end < rows.length) {
    const next = headingLevel(rows[end]);
    if (next && next <= level) break;
    end++;
  }
  return end;
}

export function foldPlan(rows: readonly Row[], folded: ReadonlySet<number>) {
  let hiddenUntil = 0;
  const ends = new Map<number, number>();
  const sectionEnds = new Map<number, number>();
  const parents: { index: number; depth: number }[] = [];
  const headings: { index: number; level: number }[] = [];
  rows.forEach((row, index) => {
    const depth = row.type === 'line' ? row.depth : -1;
    while (parents.length && parents[parents.length - 1].depth >= depth) {
      ends.set(parents.pop()!.index, index);
    }
    if (row.type === 'line') parents.push({ index, depth });
    const level = headingLevel(row);
    if (level) {
      while (headings.length && headings[headings.length - 1].level >= level) {
        sectionEnds.set(headings.pop()!.index, index);
      }
      headings.push({ index, level });
    }
  });
  for (const parent of parents) ends.set(parent.index, rows.length);
  for (const heading of headings) sectionEnds.set(heading.index, rows.length);
  return rows.map((row, index) => {
    const end = row.type === 'line' && row.callout ? childEnd(rows,index) : sectionEnds.get(index) ?? ends.get(index) ?? index + 1;
    const hidden = index < hiddenUntil;
    const closed = end > index + 1 && folded.has(row.id);
    if (closed) hiddenUntil = Math.max(hiddenUntil, end);
    return { hidden, closed, count: end - index - 1 };
  });
}

// Keep row identity while editing and use content plus occurrence when reopening a file.
function foldKeys(rows: readonly Row[]) {
  const seen = new Map<string, number>();
  const keys = new Map<number, string>();
  for (const row of rows) {
    if (row.type !== 'line') continue;
    const stem = row.link || JSON.stringify([row.kind, row.depth, row.text.trim().slice(0, 120)]);
    const occurrence = seen.get(stem) ?? 0;
    seen.set(stem, occurrence + 1);
    keys.set(row.id, stem + ':' + occurrence);
  }
  return keys;
}

export function restoredFolds(ctx: Context, path: string, rows: readonly Row[]): Set<number> {
  const saved = ctx.data.state<unknown>('editor-fold:' + path, []);
  const keys = new Set(Array.isArray(saved) ? saved : []);
  return new Set([...foldKeys(rows)].filter(([, key]) => keys.has(key)).map(([id]) => id));
}

export function saveFolds(ctx: Context, path: string, rows: readonly Row[], folded: ReadonlySet<number>): Promise<void> {
  return ctx.data.remember('editor-fold:' + path,
    [...foldKeys(rows)].filter(([id]) => folded.has(id)).map(([, key]) => key));
}
