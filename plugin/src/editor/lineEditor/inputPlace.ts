import { codeBody } from '../../core/markdown/fence';
import type { Row } from '../../core/markdown/serialize';
import type { foldPlan } from '../fold';
import { caret, editable, visibleLength, type Point } from '../keys';
import { visibleRange } from './folds';

type Plan = ReturnType<typeof foldPlan>;
export type InputPlace = Point | {edge:number; object?:boolean};

export function boundaryPlace(rows:Row[], shown:Plan, end:boolean): InputPlace {
  let index = end ? rows.length-1 : 0;
  while (shown[index]?.hidden) index += end ? -1 : 1;
  const row = rows[index];
  const length = editable(row) ? visibleLength(row) : codeBody(row)?.text.length;
  return length === undefined ? {edge:end ? rows.length : 0} : {index,offset:end ? length : 0};
}

export function notePlace(rows:Row[], shown:Plan, saved?:Point, endsInMath = false): InputPlace {
  if (saved && rows[saved.index]) {
    const {index,offset} = visibleRange(rows,shown,caret(saved.index,saved.offset)).start;
    return editable(rows[index]) || codeBody(rows[index]) ? {index,offset} : {edge:index+1,object:true};
  }
  // Text after a closing $$ would break the formula.
  return endsInMath ? {edge:rows.length} : boundaryPlace(rows,shown,true);
}
