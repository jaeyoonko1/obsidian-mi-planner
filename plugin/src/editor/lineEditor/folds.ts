import type { Row } from '../../core/markdown/serialize';
import { childEnd, foldPlan } from '../fold';
import { editable, samePoint, visibleLength, type EditorSelection, type Point } from '../keys';

type Plan = ReturnType<typeof foldPlan>;
export type FoldEdit = 'range' | 'structure' | 'backspace' | 'delete' | 'enter' | 'up' | 'down' | 'indent';

export function visibleRange(rows: Row[], plan: Plan, selection: EditorSelection): EditorSelection {
  function resolve(point: Point) {
    let index = point.index;
    if (!plan[index]?.hidden) return point;
    while (index && plan[index]?.hidden) index--;
    const owner = rows[index];
    return { index, offset: editable(owner) ? visibleLength(owner) : 0 };
  }
  const start = resolve(selection.start), end = resolve(selection.end);
  if (start === selection.start && end === selection.end) return selection;
  return { start, end, backward: selection.backward };
}

// Include nested owners even when their own buttons aren't rendered.
export function revealRows(rows: Row[], plan: Plan, folds: Set<number>, first: number, last = first) {
  const size = folds.size;
  for (let i = 0; i < last && i < rows.length; i++) {
    if (plan[i]?.closed && i + plan[i].count >= first) folds.delete(rows[i].id);
  }
  return folds.size !== size;
}

// Expand the actual footprint of a command before any mutation, including the
// join partner, descendants and the neighbouring branch a move would cross.
export function prepareFoldEdit(rows: Row[], plan: Plan, folds: Set<number>, range: EditorSelection,
  edit: FoldEdit, destination?: number): 'allow' | 'retry' | 'split' {
  if (!folds.size) return 'allow';
  const {start,end} = range;
  let first = start.index, last = range.whole ? rows.length - 1 : end.index;
  const row = rows[first];
  const collapsed = !range.whole && samePoint(start,end);
  if (first === last && !plan[first]?.hidden && edit === 'range') return 'allow';
  if (edit === 'enter' && first === last && plan[first]?.closed && editable(row) &&
      start.offset > 0 && end.offset < visibleLength(row)) {
    folds.delete(row.id);
    return 'split';
  }
  if (edit === 'enter' && !start.offset && plan[first-1]?.hidden && editable(row) && row.kind.startsWith('h')) first--;
  if (collapsed && edit === 'backspace' && !start.offset) first--;
  if (collapsed && edit === 'delete' && editable(row) && start.offset === visibleLength(row)) last++;
  if (edit === 'indent') first--;
  if (edit === 'indent' || edit === 'structure') {
    last = Math.max(childEnd(rows,start.index),childEnd(rows,last)) - 1;
  }
  if (destination !== undefined) {
    first = Math.min(first,destination);
    last = Math.max(last,destination-1);
  }
  // A whole branch can move, but a selection across hidden rows cannot.
  if (edit === 'up' || edit === 'down') {
    return revealRows(rows,plan,folds,first,last) ? 'retry' : 'allow';
  }
  // Structural changes can remove a fold owner or absorb its next sibling.
  if ((edit !== 'range' && edit !== 'enter') || start.index !== end.index) {
    if (plan[last]?.closed) last++;
    if (edit === 'structure' && plan[first-1]?.hidden) first--;
  }
  return revealRows(rows,plan,folds,first,last) ? 'retry' : 'allow';
}

// Match a re-parsed branch by its owner and children. Ordinals are unsafe
// after an outside reorder, especially when several headings have the same name.
export function carryFolds(old: string[], plan: Plan, after: Row[], fresh: string[], replay?: EditorSelection) {
  const folds = new Set<number>();
  const next = foldPlan(after,folds);
  function branches(lines:string[], entries:Plan) {
    const map = new Map<string,number>();
    entries.forEach(({count},i)=>{
      if (!count) return;
      const key = JSON.stringify([lines[i],lines[i+1],count]);
      map.set(key,map.has(key) ? -1 : i);
    });
    return map;
  }
  const origins = branches(old,plan), targets = branches(fresh,next);
  plan.forEach(({closed,count},i)=>{
    if (!closed) return;
    const key = JSON.stringify([old[i],old[i+1],count]);
    // A replay identifies its own edited line even when its new title is a duplicate.
    const renamed = replay?.start.index === i && old.length === fresh.length && old[i] !== fresh[i];
    const at = renamed ? i : origins.get(key) === i ? targets.get(key) : undefined;
    if (at === undefined || at < 0 || next[at]?.count !== count) return;
    for (let k=1;k<=count;k++) if (old[i+k] !== fresh[at+k]) return;
    folds.add(after[at].id);
  });
  return folds;
}

// Only an explicit collapse may hide a visible line. A new row or a visible
// sibling carried into a closed section by a move must be rendered too.
export function reconcileFolds(rows: Row[], folds: Set<number>, plan: Plan, hidden: Set<number>) {
  let changed = false;
  const added = [0];
  for (let i=0;i<rows.length;i++) added.push(added[i]+Number(!hidden.has(rows[i].id)));
  plan.forEach((entry,i)=>{
    if (entry.closed && added[i+1+entry.count] !== added[i+1]) {
      folds.delete(rows[i].id);
      changed = true;
    }
  });
  return changed ? foldPlan(rows,folds) : plan;
}
