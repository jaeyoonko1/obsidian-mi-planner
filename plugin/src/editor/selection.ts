import { caret, editable, visibleLength, type EditorSelection, type Point } from './keys';
import type { Row } from '../core/markdown/serialize';

function rowIndex(element: Element, rows: readonly Row[]): number {
  return rows.findIndex(row => row.id === Number(element.closest<HTMLElement>('[data-row]')?.dataset.row));
}

function readPoint(root: HTMLElement, rows: readonly Row[], node: Node | null, offset: number): Point | null {
  if (!node || !root.contains(node)) return null;
  const element = node.nodeType === 1 ? node as Element : node.parentElement;
  if (!element) return null;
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
  const range = root.ownerDocument.createRange();
  range.selectNodeContents(text);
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
  if (!selection?.rangeCount) return null;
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
  const focus = readPoint(root, rows, selection.focusNode, selection.focusOffset);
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
  const move = (point: Point): Point => point.index < head ? point : {
    ...point,
    index: point.index >= before.length - tail ? point.index + after.length - before.length :
      Math.max(0, Math.min(point.index, after.length - 1)),
  };
  return { ...selection, start: move(selection.start), end: move(selection.end) };
}

export function rowText(root: HTMLElement, rows: readonly Row[], index: number): HTMLElement | null {
  const row = rows[index];
  return row ? root.querySelector<HTMLElement>('[data-row="' + row.id + '"] .le-t') : null;
}

function domPoint(root: HTMLElement, rows: readonly Row[], point: Point): [Node, number] | null {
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
  return [text, text.childNodes.length];
}

export function placeSelection(root: HTMLElement, rows: readonly Row[], range: EditorSelection): void {
  if (range.whole) { root.ownerDocument.getSelection()?.selectAllChildren(root); return; }
  const start = domPoint(root, rows, range.start);
  const end = domPoint(root, rows, range.end);
  if (!start || !end) return;
  const selection = root.ownerDocument.getSelection();
  const [anchor, focus] = range.backward ? [end, start] : [start, end];
  selection?.setBaseAndExtent(anchor[0], anchor[1], focus[0], focus[1]);
}

export function atVisualEdge(root: HTMLElement, rows: readonly Row[], point: Point, direction: number): boolean {
  const text = rowText(root, rows, point.index);
  const selected = root.ownerDocument.getSelection();
  if (!text || !selected?.rangeCount) return false;
  const range = selected.getRangeAt(0).cloneRange();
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
