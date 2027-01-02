import { caret, editable, visibleLength, type EditorSelection, type Point } from './keys';
import type { Row } from '../core/markdown/serialize';

function rowIndex(element: Element, rows: readonly Row[]): number {
  const id = Number(element.closest<HTMLElement>('[data-row]')?.dataset.row);
  return rows.findIndex(row => row.id === id);
}

function readPoint(root: HTMLElement, rows: readonly Row[], node: Node | null, offset: number): Point | null {
  if (!node || !root.contains(node)) return null;
  const element = node.nodeType === 1 ? node as Element : node.parentElement;
  if (!element || element.closest('[hidden],[inert],[data-excel-slot]')) return null;
  let text = element.closest<HTMLElement>('.le-t');
  if (!text && node === root) {
    const child = root.children[offset] || root.lastElementChild;
    text = child?.querySelector<HTMLElement>('.le-t') || null;
    if (text) return { index: rowIndex(text, rows), offset: root.children[offset] ? 0 : text.textContent?.length || 0 };
    const atom = child?.matches('[data-row]') ? child : child?.querySelector('[data-row]');
    if (atom) return {index:rowIndex(atom,rows),offset:root.children[offset] ? 0 : 1};
  }
  if (!text) {
    const row = element.closest<HTMLElement>('[data-row]');
    text = row?.querySelector<HTMLElement>('.le-t') || null;
    if (!row) return null;
    if (!text) return {index:rowIndex(row,rows),offset:offset ? 1 : 0};
    const order = text.compareDocumentPosition(element);
    return { index: rowIndex(row, rows), offset: order & 4 ? text.textContent?.length || 0 : 0 };
  }
  const range = contentRange(text);
  range.setEnd(node, offset);
  if (text.querySelector('.mi-math-preview')) {
    // Count the hidden original TeX once, excluding MathJax and assistive MathML.
    const fragment = range.cloneContents();
    fragment.querySelectorAll('.mi-math-preview').forEach(el => el.remove());
    return { index: rowIndex(text, rows), offset: fragment.textContent?.length ?? 0 };
  }
  return { index: rowIndex(text, rows), offset: range.toString().length };
}

export function readSelection(root: HTMLElement, rows: readonly Row[]): EditorSelection | null {
  const selection = root.ownerDocument.getSelection();
  if (!selection?.rangeCount || !root.isConnected || root.closest('[hidden],[inert],.mi-ghost')) return null;
  const range = selection.getRangeAt(0);
  // Replacing the focused row collapses Chromium's selection onto the root at offset zero.
  // Only explicit ranges (e.g. Select All) have meaningful root boundaries.
  if (range.collapsed && range.startContainer === root) return null;
  if (rows.length && !range.collapsed && range.startContainer === root && range.startOffset === 0 &&
      range.endContainer === root && range.endOffset === root.childNodes.length) {
    const last = rows[rows.length-1];
    return {start:caret(0).start,end:caret(rows.length-1,editable(last) ? visibleLength(last) : 1).end,whole:true};
  }
  const anchor = readPoint(root, rows, selection.anchorNode, selection.anchorOffset);
  const focus = range.collapsed && anchor ? {...anchor} : readPoint(root, rows, selection.focusNode, selection.focusOffset);
  if (!anchor || !focus || anchor.index < 0 || focus.index < 0) return null;
  const backward = anchor.index > focus.index || (anchor.index === focus.index && anchor.offset > focus.offset);
  return { start: backward ? focus : anchor, end: backward ? anchor : focus, backward };
}

// Another pane saved this file. Keep the caret on its own line when lines above it were added or removed.
export function followRows(selection: EditorSelection, before: readonly string[], after: readonly string[]): EditorSelection {
  const shared = Math.min(before.length, after.length);
  let head = 0;
  while (head < shared && before[head] === after[head]) head++;
  let tail = 0;
  while (tail < shared - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  const move = (point: Point): Point => {
    if (point.index < head) return point;
    if (point.index >= before.length - tail)
      return {...point,index:point.index + after.length - before.length};
    // A reorder has neither a common prefix nor a common suffix at the caret.
    // Follow an unambiguous line rather than editing its replacement.
    const line = before[point.index];
    const match = after.indexOf(line);
    const unique = match >= 0 && match === after.lastIndexOf(line) &&
      before.indexOf(line) === before.lastIndexOf(line);
    return {...point,index:unique ? match : Math.max(0,Math.min(point.index,after.length-1))};
  };
  const start = move(selection.start), end = move(selection.end);
  if (start.index > end.index || start.index === end.index && start.offset > end.offset)
    return {start:end,end:start,backward:!selection.backward};
  return {...selection,start,end};
}

export function rowText(root: HTMLElement, rows: readonly Row[], index: number): HTMLElement | null {
  const row = rows[index];
  const line = root.children[index];
  if (row && line?.getAttribute('data-row') === String(row.id)) return line.querySelector<HTMLElement>('.le-t');
  return row ? root.querySelector<HTMLElement>('[data-row="' + row.id + '"] .le-t') : null;
}

export function domPoint(root: HTMLElement, rows: readonly Row[], point: Point): [Node, number] | null {
  const text = rowText(root, rows, point.index);
  if (!text) return null;
  const walker = root.ownerDocument.createTreeWalker(text, 4, {
    acceptNode: node => node.parentElement?.closest('.mi-math-preview') ? 2 : 1,
  });
  let remaining = point.offset;
  let current: Node | null;
  while ((current = walker.nextNode())) {
    const length = current.textContent?.length || 0;
    if (remaining <= length) {
      const control = current.parentElement?.closest('[contenteditable=false]');
      if (control?.parentNode) {
        const offset = Array.prototype.indexOf.call(control.parentNode.childNodes, control);
        return [control.parentNode, offset + Number(remaining > 0)];
      }
      return [current, remaining];
    }
    remaining -= length;
  }
  return [text, lineEnd(text)];
}

/** The end of a line, before the br that keeps an empty one open. Chromium cuts off the first composition started behind it. */
export const lineEnd = (node: Node) => node.childNodes.length - Number(node.lastChild?.nodeName === 'BR');

export function placeSelection(root: HTMLElement, rows: readonly Row[], range: EditorSelection): void {
  if (range.whole) return selectAll(root);
  const start = domPoint(root, rows, range.start);
  const end = range.start.index === range.end.index && range.start.offset === range.end.offset ? start : domPoint(root, rows, range.end);
  if (!start || !end) return;
  const selection = root.ownerDocument.getSelection();
  const [anchor, focus] = range.backward ? [end, start] : [start, end];
  selection?.setBaseAndExtent(anchor[0], anchor[1], focus[0], focus[1]);
}

export function atVisualEdge(root: HTMLElement, rows: readonly Row[], point: Point, direction: number): boolean {
  const text = rowText(root, rows, point.index);
  const range = caretRange(root);
  if (!text || !range) return false;
  range.collapse(direction < 0);
  const box = range.getBoundingClientRect();
  const row = text.getBoundingClientRect();
  const lineHeight = Number.parseFloat(root.ownerDocument.defaultView?.getComputedStyle(text).lineHeight || '');
  if (!box.height) return direction < 0 ? point.offset === 0 : point.offset === (text.textContent?.length || 0);
  return (direction < 0 ? box.top - row.top : row.bottom - box.bottom) < (lineHeight || box.height) * .8;
}

export function withFocus(selection: EditorSelection, point: Point, extend: boolean): EditorSelection {
  if (!extend) return caret(point.index, point.offset);
  const anchor = selection.backward ? selection.end : selection.start;
  const backward = point.index < anchor.index || (point.index === anchor.index && point.offset < anchor.offset);
  return { start: backward ? point : anchor, end: backward ? anchor : point, backward };
}

export function textRange(text: Element | null, start: number, end: number): Range | null {
  if (!text) return null;
  const range = text.ownerDocument.createRange();
  const walker = text.ownerDocument.createTreeWalker(text,4);
  let node: Node | null, pos = 0;
  while ((node = walker.nextNode())) {
    const next = pos + (node.textContent?.length ?? 0);
    if (start >= pos && start < next) range.setStart(node,start-pos);
    if (end <= next) {
      range.setEnd(node,end-pos);
      return range;
    }
    pos = next;
  }
  return null;
}

// Chromium selects just the newline past the last word, even between adjacent paragraphs.
export function pointerSelection(root: HTMLElement, rows: readonly Row[], clicks: number) {
  const range = readSelection(root,rows);
  if (clicks !== 2 || !range) return range;
  const selection = root.ownerDocument.getSelection();
  // Chromium can leave the far end of the last word on the editor instead of its text row.
  if (!range.whole && range.start.index === range.end.index &&
      (selection?.anchorNode === root || selection?.focusNode === root)) placeSelection(root,rows,range);
  if (range.end.index <= range.start.index || selection?.toString() !== '\n') return range;
  const at = caret(range.start.index,range.start.offset);
  placeSelection(root,rows,at);
  return at;
}

export function caretRange(root: Element, focusOnly = false) {
  const sel = root.ownerDocument.getSelection();
  if (!sel?.rangeCount || !root.contains(sel.anchorNode) || !root.contains(sel.focusNode)) return null;
  const range = sel.getRangeAt(0).cloneRange();
  if (focusOnly) range.collapse(sel.focusNode === range.startContainer && sel.focusOffset === range.startOffset);
  return range;
}

export function hasCaret(node: Element) {
  return node.contains(node.ownerDocument.getSelection()?.focusNode ?? null);
}

export function clearCaret(root: Element) {
  if (hasCaret(root)) root.ownerDocument.getSelection()?.removeAllRanges();
}

export function collapseAt(node: Element, end = false) {
  node.ownerDocument.getSelection()?.collapse(node,end ? lineEnd(node) : 0);
}

export function selectAll(root: Element, textOnly = false) {
  const sel = root.ownerDocument.getSelection();
  if (!textOnly) return sel?.selectAllChildren(root);
  const lines = root.querySelectorAll(':scope > .le-l > .le-t'), last = lines[lines.length-1];
  if (last) sel?.setBaseAndExtent(lines[0],0,last,lineEnd(last));
}

export function focusedRow(root: Element) {
  const node = root.ownerDocument.getSelection()?.focusNode;
  if (node && root.contains(node)) return (node.nodeType === 1 ? node as Element : node.parentElement)?.closest('.le-l');
}

export function contentRange(text: Element, before?: Element) {
  const range = text.ownerDocument.createRange();
  range.selectNodeContents(text);
  if (before) range.setEndBefore(before);
  return range;
}

export function dropCaret(text: Element, event: MouseEvent) {
  const doc = text.ownerDocument, range = doc.caretRangeFromPoint(event.clientX,event.clientY);
  if (!range || !text.contains(range.startContainer)) return false;
  doc.getSelection()?.collapse(range.startContainer,range.startOffset);
  return true;
}

export function moveSelection(root: HTMLElement, event: KeyboardEvent) {
  const backward = ['ArrowLeft','ArrowUp','Home'].includes(event.key);
  const granularity = event.key==='Home' || event.key==='End' ? 'lineboundary' :
    event.key==='ArrowLeft' || event.key==='ArrowRight' ? event.ctrlKey ? 'word' : 'character' : 'line';
  root.ownerDocument.getSelection()?.modify(event.shiftKey?'extend':'move',backward?'backward':'forward',granularity);
}

// A caret on a node boundary measures as an empty box at 0,0. Use the character before it, then its row.
export function caretRect(range: Range): DOMRect {
  const doc = range.startContainer.ownerDocument!;
  const box = range.getBoundingClientRect();
  if (box.height) return box;
  const { startContainer: node, startOffset: offset } = range;
  if (node.nodeType === 3 && offset) {
    const before = doc.createRange();
    before.setStart(node,offset - 1);
    before.setEnd(node,offset);
    const last = [...before.getClientRects()].pop();
    if (last) return new DOMRect(last.right,last.y,0,last.height);
  }
  const near = node.childNodes[offset - 1] ?? node;
  const el = near.nodeType === 1 ? near as HTMLElement : near.parentElement;
  const row = (el ?? doc.body).getBoundingClientRect();
  return new DOMRect(near === node ? row.x : row.right,row.y,0,row.height);
}

export const fieldBounds = (field: HTMLTextAreaElement) => [field.selectionStart,field.selectionEnd,field.selectionDirection] as const;
export function selectField(field: HTMLTextAreaElement | HTMLInputElement, start = 0, end = field.value.length, direction?: 'forward'|'backward'|'none') {
  field.setSelectionRange(start,end,direction);
}
export function replaceField(field: HTMLTextAreaElement | HTMLInputElement, text: string) {
  field.setRangeText(text,field.selectionStart ?? 0,field.selectionEnd ?? 0,'end');
}
