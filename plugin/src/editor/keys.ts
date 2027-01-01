import { isElement, isNode } from '../util/node';
import type { App, Scope } from 'obsidian';
import { pushScope } from '../util/keyScope';

import { plainText, serializeInline, sliceInline, styledChars } from '../core/markdown/inline';
import { adoptTaskLink, MARK_ORDER, type LineKind, type Mark } from '../core/markdown/lines';
import { makeRow, type DocumentModel, type EditableRow, type Row } from '../core/markdown/serialize';
import { codeBody, replaceCode } from '../core/markdown/fence';
import { childEnd, foldEnd, foldPlan } from './fold';
import { parseImage } from './images';
import type { Context } from '../contract';

export interface Point { index: number; offset: number }
export interface EditorSelection { start: Point; end: Point; backward?: boolean; whole?: boolean }
export type KeyAction = 'indent' | 'outdent' | 'enter' | 'backspace' | 'bullet' | 'cycle' | 'done' |
  'promote' | 'up' | 'down' | 'previous' | 'next' | 'date' | 'time' | 'esc' | 'delete' | 'undo' | 'redo' |
  'h1' | 'h2' | 'h3' | 'p' | 'bold' | 'italic' | 'underline' | 'strike' | 'highlight' | 'clear' |
  'larger' | 'smaller' | 'star' | 'urgent';

export function searchKey(event: Parameters<typeof keyAction>[0]): 'palette' | undefined {
  if (event.isComposing || event.keyCode === 229 || event.altKey || event.shiftKey ||
      event.ctrlKey === event.metaKey) return;
  if (event.code === 'KeyK' || event.key.toLowerCase() === 'k' ||
      (event.ctrlKey && (event.code === 'Space' || event.key === ' '))) return 'palette';
}

export function emptyWorkspace(types: readonly string[]): boolean {
  return types.every(type => type === 'empty');
}

export function bodyShortcut(event: Parameters<typeof keyAction>[0]): 'palette' | 'undo' | 'redo' | undefined {
  if (event.ctrlKey === event.metaKey) return;
  if (searchKey(event)) return 'palette';
  const action = keyAction(event);
  if (action === 'undo' || action === 'redo') return action;
}

export function workspaceBlocked(doc: Document): boolean {
  return !doc.hasFocus() || !!doc.querySelector(
    '.modal-container, dialog[open], .prompt, [role=dialog]:not([hidden], [popover], dialog), .menu, :popover-open:not(.toast,.eval-toast)');
}

export function canRouteBodyKey(doc: Document, event: KeyboardEvent): boolean {
  const target = event.target;
  const active = doc.activeElement;
  return (!active || active === doc.body || !active.isConnected) &&
    (target === doc.body || (isNode(target) && !target.isConnected)) && !workspaceBlocked(doc);
}

// Native scopes can run before DOM keydown and before the editor releases composition.
const composing = new WeakSet<EventTarget>();
export function trackComposition(root: HTMLElement, signal: AbortSignal): void {
  const options = { capture: true, signal };
  root.addEventListener('compositionstart', event => {
    if (event.target) composing.add(event.target);
  }, options);
  root.addEventListener('compositionend', event => {
    const target = event.target;
    if (target) queueMicrotask(() => composing.delete(target));
  }, options);
}

export function routePaletteKey(event: KeyboardEvent, ctx: Context): boolean {
  if (event.defaultPrevented || event.repeat || searchKey(event) !== 'palette') return false;
  const target = event.target;
  if (!target || !('ownerDocument' in target)) return false;
  const field = target as HTMLElement;
  const doc = field.ownerDocument;
  if (!doc || field !== doc.activeElement || composing.has(field) || field.hasAttribute('data-inline-composing') ||
      field.closest('.modal-container, dialog, [role=dialog]:not(.mi-month-edit[data-day-panel],.mi-peek,[data-panel-pop]), [aria-modal=true]') ||
      doc.querySelector('dialog:modal, .modal-container, .prompt, [aria-modal=true]:not([hidden])')) return false;
  event.preventDefault();
  event.stopImmediatePropagation();
  // Both the native scope and window capture can get here before editor keydown.
  if (event.ctrlKey && (event.code === 'KeyK' || event.key.toLowerCase() === 'k') &&
      field.matches('.le') && !field.dispatchEvent(new CustomEvent('mi-link-selection', { cancelable: true }))) return true;
  ctx.action('palette');
  return true;
}

export function keyAction(event: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' |
  'shiftKey' | 'isComposing' | 'keyCode'>, shortcuts = true): KeyAction | undefined {
  if (event.isComposing || event.keyCode === 229) return;
  const ctrl = event.ctrlKey || event.metaKey;
  const { altKey: alt, shiftKey: shift, code } = event;
  const key = event.key.toLowerCase();
  if (key === 'escape') return 'esc';
  if (!ctrl && !alt) {
    if (key === 'tab') return shift ? 'outdent' : 'indent';
    if (key === 'enter' && !shift) return 'enter';
    if (key === 'backspace' && !shift) return 'backspace';
    if (key === 'delete' && !shift) return 'delete';
    if (key === 'arrowup') return 'previous';
    if (key === 'arrowdown') return 'next';
  }
  if (!shortcuts) return;
  if (alt && !ctrl && !shift && (code === 'Digit8' || key === '8')) return 'star';
  if (alt && ctrl && shift && code === 'Digit1') return 'urgent';
  const digit = /^digit([0-3])$/i.exec(code)?.[1] || key;
  if (ctrl && alt && !shift && /^[0-3]$/.test(digit)) return digit === '0' ? 'p' : ('h' + digit) as KeyAction;
  if (((ctrl && !alt) || (alt && !ctrl)) && !shift && digit === '1') {
    if (alt && 'target' in event && typeof Element !== 'undefined' && isElement(event.target) && event.target.closest('.mi-jr')) return;
    return 'cycle';
  }
  if (ctrl && !alt && key === 'enter') return shift ? 'promote' : 'done';
  if (alt && !ctrl && !shift) {
    if (key === 'arrowup') return 'up';
    if (key === 'arrowdown') return 'down';
  }
  if ((!ctrl && alt && shift) || (ctrl && alt && !shift)) {
    if (key === 'h' || code === 'KeyH') return 'highlight';
    if (key === 's' || code === 'KeyS') return 'star';
  }
  if (alt && shift && !ctrl) {
    if (code === 'KeyD' || key === 'd') return 'date';
    if (code === 'KeyT' || key === 't') return 'time';
  }
  if (!ctrl || alt) return;
  if (key === 'z' || code === 'KeyZ') return shift ? 'redo' : 'undo';
  if (!shift && (key === 'y' || code === 'KeyY')) return 'redo';
  if (key === ';' || code === 'Semicolon') return shift ? 'time' : 'date';
  if (shift) {
    if (key === 'x' || code === 'KeyX') return 'strike';
    if (key === 'n' || code === 'KeyN') return 'clear';
    if (code === 'Period') return 'larger';
    if (code === 'Comma') return 'smaller';
    return;
  }
  if (key === '.' || code === 'Period') return 'bullet';
  if (code === 'Backslash') return 'clear';
  if (key === 'b') return 'bold';
  if (key === 'i') return 'italic';
  if (key === 'u') return 'underline';
  if (key === '-' || code === 'Minus') return 'strike';
}

export const samePoint = (a: Point, b: Point): boolean => a.index === b.index && a.offset === b.offset;
export const caret = (index: number, offset = 0): EditorSelection => ({ start: { index, offset }, end: { index, offset } });
export const editable = (row: Row | undefined): row is EditableRow => row?.type === 'line' && !parseImage(row.text);
export const visibleLength = (row: EditableRow): number => plainText(row.text).length;

function selectRows(rows: readonly Row[], selection: EditorSelection) {
  const { start, end } = selection;
  const last = end.index > start.index && end.offset === 0 ? end.index - 1 : end.index;
  return rows.slice(start.index, last + 1).filter(editable);
}

function setMark(row: EditableRow, mark: Mark): void {
  row.mark = mark;
  if (mark && row.kind !== 'n') row.kind = 'b';
  if (!mark) row.link = '';
  else adoptTaskLink(row);
}

function indentRows(rows: Row[], selection: EditorSelection, direction: number): void {
  const selected = new Set(selectRows(rows, selection));
  for (let index = selection.start.index; index < rows.length && selected.has(rows[index] as EditableRow);) {
    const row = rows[index] as EditableRow;
    const end = childEnd(rows, index);
    if (row.kind === 'quote') { index = end; continue; }
    const prior = rows[index - 1];
    const cap = prior?.type === 'line' && (prior.text || prior.kind !== 'p') ? prior.depth + 1 : 0;
    const delta = direction < 0 ? -Math.min(1, row.depth) : Math.max(0, Math.min(1, cap - row.depth));
    if (delta && row.kind === 'n') row.number = 1;
    for (; index < end; index++) {
      const child = rows[index];
      if (child.type === 'line') child.depth += delta;
    }
  }
}

function moveRows(doc: DocumentModel, selection: EditorSelection, direction: number, folded: ReadonlySet<number>): EditorSelection {
  const rows = doc.rows;
  const first = selection.start.index;
  const row = rows[first];
  if (row.type !== 'line' || !row.text.trim()) return selection;
  const last = selection.end.index > first && selection.end.offset === 0 ? selection.end.index - 1 : selection.end.index;
  const plan = folded.size ? foldPlan(rows,folded) : undefined;
  const branchEnd = (index: number) => plan?.[index]?.closed ? index + 1 + plan[index].count : childEnd(rows,index);
  const end = Math.max(branchEnd(first), branchEnd(last));
  if (!plan?.[first].closed && rows.slice(first, end).some(item => item.type !== 'line' || item.depth < row.depth)) return selection;
  let sibling = direction < 0 ? first - 1 : end;
  if (direction < 0) {
    while (sibling >= 0 && (plan?.[sibling].hidden ||
      rows[sibling]?.type === 'line' && (rows[sibling] as EditableRow).depth > row.depth)) sibling--;
  }
  const other = rows[sibling];
  if (other?.type !== 'line' || other.depth !== row.depth || !other.text.trim()) return selection;
  // Swapping sections must also keep the neighbouring heading's body with it.
  const section = plan?.[first].closed && row.kind.startsWith('h');
  const siblingEnd = direction < 0 ? first : section ? foldEnd(rows,sibling) : branchEnd(sibling);
  const block = rows.slice(first, end);
  const adjacent = rows.slice(sibling, siblingEnd);
  const at = Math.min(first, sibling);
  const prior = rows[at];
  const endings = rows.slice(at, Math.max(end, siblingEnd)).map(item => item.eol);
  const ordered = direction < 0 ? [...block, ...adjacent] : [...adjacent, ...block];
  ordered.forEach((item, index) => { item.eol = endings[index]; });
  rows.splice(at, ordered.length, ...ordered);
  preserveListStart(prior,rows[at]);
  const offset = direction * adjacent.length;
  if (samePoint(selection.start, selection.end)) return caret(first + offset, selection.start.offset);
  if (selection.end.index > last) {
    const tail = rows[end - 1 + offset];
    return { start: { ...selection.start, index: first + offset },
      end: { index: end - 1 + offset, offset: editable(tail) ? visibleLength(tail) : 0 }, backward: selection.backward };
  }
  return { start: { ...selection.start, index: first + offset },
    end: { ...selection.end, index: selection.end.index + offset }, backward: selection.backward };
}

export function preserveListStart(prior: Row, current: Row) {
  if (prior.type === 'line' && prior.kind === 'n' && current.type === 'line' && current.kind === 'n' &&
      prior.depth === current.depth) current.number = prior.number;
}

const list = (row?: Row): row is EditableRow => row?.type === 'line' && (row.kind === 'n' || row.kind === 'b');

// Capture explicit labels before an edit can introduce a gap or duplicate of its own.
export function manualNumbers(rows: Row[], index: number) {
  const groups = new Map<number,EditableRow[]>();
  const fixed = new Map<EditableRow,number>();
  while (list(rows[index-1])) index--;
  for (; index < rows.length; index++) {
    const row = rows[index];
    if (!list(row)) break;
    for (const depth of groups.keys()) if (depth > row.depth) groups.delete(depth);
    if (row.kind === 'b') { groups.delete(row.depth); continue; }
    const group = groups.get(row.depth) ?? [];
    const previous = group.at(-1);
    if (previous && previous.number+1 !== row.number && !fixed.has(previous))
      for (const item of group) fixed.set(item,item.number);
    if (previous && fixed.has(previous)) fixed.set(row,row.number);
    group.push(row);
    groups.set(row.depth,group);
  }
  return () => { for (const [row,number] of fixed) row.number = number; };
}

// Only visit the list containing the structural edit. A shallower row closes all child counters.
export function renumber(rows: Row[], index: number): void {
  if (!list(rows[index])) return;
  while (list(rows[index-1])) index--;
  const counters = new Map<number,number>();
  for (; index < rows.length; index++) {
    const row = rows[index];
    if (!list(row)) break;
    for (const depth of counters.keys()) if (depth > row.depth) counters.delete(depth);
    if (row.kind === 'b') counters.delete(row.depth);
    else {
      row.number = counters.get(row.depth) ?? row.number;
      counters.set(row.depth,row.number+1);
    }
  }
}

export function removeSelection(doc: DocumentModel, selection: EditorSelection): Point | null {
  const { start, end } = selection;
  const first = doc.rows[start.index];
  const last = doc.rows[end.index];
  if (!first || !last) return null;
  if (selection.whole) {
    doc.rows.splice(0,doc.rows.length,makeRow());
    return {index:0,offset:0};
  }
  if (samePoint(start, end)) return editable(first) ? start : null;
  // A range can start or finish inside the editable code body. Keep unselected
  // code inside its original fences, separate from the paragraph receiving input.
  const restore = first !== last ? manualNumbers(doc.rows,end.index) : undefined;
  const restoreStart = first !== last && editable(first) && first.kind === 'n' ? manualNumbers(doc.rows,start.index) : undefined;
  const left = codeBody(first), right = codeBody(last);
  const before: Row[] = [], after: Row[] = [];
  if (first.type === 'raw' && left && start.offset > 0) {
    replaceCode(first,left,start.offset,left.text.length,'');
    before.push(first);
  }
  if (last.type === 'raw' && right && end.offset < right.text.length) {
    replaceCode(last,right,0,end.offset,'');
    after.push(last);
  }
  const head = editable(first) ? styledChars(first.text).slice(0,start.offset) : [];
  const tail = editable(last) ? styledChars(last.text).slice(end.offset) : [];
  const joined = editable(first) && (first === last || start.offset) ? first :
    editable(last) && tail.length ? last : makeRow();
  joined.text = serializeInline([
    ...head,
    ...tail,
  ]);
  if (!joined.link && editable(last) && last.link && (tail.length || !end.offset)) {
    joined.link = last.link;
    joined.mark = last.mark;
    if (joined.kind !== 'n') joined.kind = 'b';
  }
  joined.eol = after.length ? doc.eol : last.eol;
  doc.rows.splice(start.index,end.index-start.index+1,...before,joined,...after);
  const index = start.index + before.length;
  if (restore) { renumber(doc.rows,index); restore(); restoreStart?.(); }
  return {index,offset:head.length};
}

export function insertMathBlock(doc: DocumentModel, selection: EditorSelection): EditorSelection | null {
  const { start, end } = selection;
  const row = doc.rows[start.index];
  if (!editable(row) || start.index !== end.index) return null;
  const head = sliceInline(row.text, 0, start.offset);
  const tail = sliceInline(row.text, end.offset);
  const before = head || row.link ? [row] : [];
  const block = ['$$', '', '$$'].map(text => makeRow({ text }, doc.eol));
  const after = tail ? [makeRow({ text: tail }, row.eol)] : [];
  if (!tail) block[2].eol = row.eol;
  row.text = head;
  row.eol = doc.eol;
  doc.rows.splice(start.index, 1, ...before, ...block, ...after);
  return caret(start.index + before.length + 1);
}

function enter(doc: DocumentModel, selection: EditorSelection, folded: ReadonlySet<number>): EditorSelection {
  const point = removeSelection(doc, selection);
  if (!point) return selection;
  const { index, offset } = point;
  const row = doc.rows[index] as EditableRow;
  const length = visibleLength(row);
  const children = childEnd(doc.rows, index);
  const child = doc.rows[index + 1];
  if (row.kind === 'quote' && !folded.has(row.id)) {
    for (let i=index; i>=0; i--) {
      const parent = doc.rows[i];
      if (parent.type !== 'line' || parent.kind !== 'quote' || (i < index && parent.quoteGap)) break;
      if (!parent.callout) continue;
      if (!row.text && !row.callout && i < index-1) {
        row.kind = 'p';
        return caret(index);
      }
      if (!row.text && !row.callout) break;
      const next = makeRow({kind:'quote',text:sliceInline(row.text,offset)},row.eol);
      next.quoteGap = row.quoteGap;
      row.quoteGap = undefined;
      row.eol ||= doc.eol;
      row.text = sliceInline(row.text,0,offset);
      doc.rows.splice(index+1,0,next);
      return caret(index+1);
    }
  }
  if (offset === length && children > index + 1 && !folded.has(row.id) && child.type === 'line') {
    const kind = child.kind === 'n' || child.kind === 'b' ? child.kind : 'p';
    const mark = row.mark === ' ' || row.mark === 'x' ? ' ' : '';
    doc.rows.splice(index + 1, 0, makeRow({ depth: child.depth, kind, number: child.number, mark }, row.eol || doc.eol));
    return caret(index + 1);
  }
  if (children === index + 1 && !row.text.trim() && !row.link && (row.kind === 'b' || row.kind === 'n')) {
    if (row.mark === ' ' || row.mark === 'x') {
      row.depth = 0;
      row.kind = 'p';
    } else if (row.depth) indentRows(doc.rows, caret(index), -1);
    else row.kind = 'p';
    row.mark = '';
    return caret(index);
  }
  if (!offset && length) {
    const blank = row.kind === 'n' ? {kind:row.kind,depth:row.depth,number:row.number} : {};
    doc.rows.splice(index, 0, makeRow(blank, row.eol || doc.eol));
    return caret(index);
  }
  const target = folded.has(row.id) ? foldEnd(doc.rows, index) : index + 1;
  // A plain line after a folded heading would still belong to it, so continue with a sibling heading.
  const sibling = row.kind.startsWith('h') && target > index + 1;
  const kind = row.kind === 'n' || row.kind === 'b' || sibling ? row.kind : 'p';
  const task = offset === length && (row.mark === ' ' || row.mark === 'x');
  const next = makeRow({ depth: row.depth, kind, mark: task ? ' ' : '', number: row.number + 1, text: sliceInline(row.text, offset) }, row.eol);
  row.text = sliceInline(row.text, 0, offset);
  const last = doc.rows[target - 1];
  if (!last.eol) { next.eol = ''; last.eol = doc.eol; }
  doc.rows.splice(target, 0, next);
  return caret(target);
}

function merge(doc: DocumentModel, first: number, second: number, selection: EditorSelection): EditorSelection {
  const a = doc.rows[first];
  const b = doc.rows[second];
  if (!editable(a) || !editable(b) || (a.link && b.link) || a.kind === 'quote' && b.kind !== 'quote') return selection;
  const offset = visibleLength(a);
  return removeSelection(doc, { start: { index: first, offset }, end: { index: second, offset: 0 } })
    ? caret(first, offset) : selection;
}

export function runStructural(action: KeyAction, doc: DocumentModel, selection: EditorSelection,
  folded: ReadonlySet<number> = new Set()): EditorSelection {
  if ((action === 'delete' || action === 'backspace') && (selection.whole || !samePoint(selection.start,selection.end))) {
    const point = removeSelection(doc,selection);
    return point ? caret(point.index,point.offset) : selection;
  }
  if (!['enter','indent','outdent','up','down','backspace','delete'].includes(action))
    return structural(action,doc,selection,folded);
  const restore = manualNumbers(doc.rows,selection.start.index);
  const result = structural(action,doc,selection,folded);
  renumber(doc.rows,result.start.index);
  restore();
  return result;
}

function structural(action: KeyAction, doc: DocumentModel, selection: EditorSelection, folded: ReadonlySet<number>): EditorSelection {
  const { index, offset } = selection.start;
  const line = doc.rows[index];
  if (action === 'enter' && codeBody(line) && index !== selection.end.index)
    return enter(doc,selection,folded);
  if (!editable(line)) return selection;
  const selected = selectRows(doc.rows, selection);
  switch (action) {
    case 'indent': case 'outdent': indentRows(doc.rows, selection, action === 'indent' ? 1 : -1); return selection;
    case 'up': case 'down': return moveRows(doc, selection, action === 'up' ? -1 : 1, folded);
    case 'enter': return enter(doc, selection, folded);
    case 'backspace': case 'delete': {
      const forward = action === 'delete';
      if (forward) return offset === visibleLength(line) ? merge(doc, index, index + 1, selection) : selection;
      if (offset) return selection;
      if (line.kind === 'p' && !line.depth && !line.mark && index > 0) {
        const prior = doc.rows[index - 1];
        if (prior.type === 'raw' && prior.block?.kind === 'hr') {
          doc.rows.splice(index - 1, 1);
          return caret(index - 1);
        }
      }
      if (line.mark) setMark(line, '');
      else if (line.kind !== 'p') line.kind = 'p';
      else if (line.depth) indentRows(doc.rows, selection, -1);
      else return merge(doc, index - 1, index, selection);
      return selection;
    }
    case 'bullet': {
      const remove = selected.every(row => row.kind === 'b' || row.kind === 'n');
      for (const row of selected) {
        if (remove) setMark(row, '');
        row.kind = remove ? 'p' : 'b';
      }
      return selection;
    }
    case 'cycle':
      for (const row of selected) setMark(row, MARK_ORDER[(MARK_ORDER.indexOf(row.mark) + 1) % MARK_ORDER.length]);
      return selection;
    case 'done':
      for (const row of selected) setMark(row, row.mark === 'x' ? ' ' : 'x');
      return selection;
    case 'star': case 'urgent': {
      const mark = action === 'star' ? '*' : '!';
      for (const row of selected) setMark(row, row.mark === mark ? (row.link ? ' ' : '') : mark);
      return selection;
    }
    case 'h1': case 'h2': case 'h3': case 'p':
      for (const row of selected) {
        setMark(row, '');
        row.kind = action as LineKind;
      }
      return selection;
    default: return selection;
  }
}

export function isFindKey(event: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'isComposing' | 'keyCode'>): boolean {
  return !event.isComposing && event.keyCode !== 229 && !event.altKey && !event.shiftKey && !!(event.ctrlKey || event.metaKey) &&
    (event.code === 'KeyF' || event.code === 'KeyH' || ['f','h'].includes(event.key.toLowerCase()));
}

// Push after the containing view, and only while this editor owns the keyboard.
export function bindEditorScope(app: App, scope: Scope, root: HTMLElement, signal: AbortSignal, pane?: HTMLElement) {
  const owner = pane ?? root;
  let pushed = false;
  const leave = () => {
    if (pushed) app.keymap.popScope(scope);
    pushed = false;
  };
  owner.addEventListener('focusin', () => queueMicrotask(() => {
    const el = root.ownerDocument.activeElement;
    if (!signal.aborted && !pushed && el && (el === pane || root.contains(el) && !(pane && el.closest('.mi-editor')))) {
      // On the pane itself the view's own shortcuts, such as Ctrl+K and F2, must still work.
      const keymap = app.keymap as typeof app.keymap & { getWindowStack?(win: Window | null): { scope?: Scope } };
      (scope as Scope & { parent?: Scope }).parent = el === pane && keymap.getWindowStack?.(root.ownerDocument.defaultView)?.scope || app.scope;
      pushScope(app, scope, root);
      pushed = true;
    }
  }), {signal});
  owner.addEventListener('focusout', leave, {signal});
  signal.addEventListener('abort', leave, {once:true});
}
