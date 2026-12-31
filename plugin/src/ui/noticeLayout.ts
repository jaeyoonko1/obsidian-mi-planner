// Keep pane-owned actions in their original DOM for delegated clicks and Ctrl+Z.
const paneUndo = new WeakMap<Document,HTMLElement>();

function arrange(doc:Document, stack:HTMLElement | null) {
  if (paneUndo.has(doc) || stack?.querySelector('button')) doc.dispatchEvent(new Event('mi-navigation'));
  const undo = paneUndo.get(doc);
  const visible = undo?.isConnected && undo.getClientRects().length ? undo : undefined;
  if (!visible && !stack) return;
  const win = doc.defaultView!;
  const bar = doc.querySelector('.status-bar')?.getBoundingClientRect();
  const gap = 'var(--mi-px-8)';
  let inset = bar?.height ? win.innerHeight - bar.top : 0;
  const footers = '.mod-root .mi-root :is(.hint, [data-structure-inline], .mi-issues-add, .mi-month-edit > [data-inline-add], .view > [data-inline-add])';
  for (const footer of doc.querySelectorAll(footers)) {
    const rect = footer.getBoundingClientRect();
    if (rect.height && rect.top > win.innerHeight / 2 && rect.top < win.innerHeight && footer.checkVisibility({visibilityProperty:true})) inset = Math.max(inset, win.innerHeight - rect.top);
  }
  while (stack && stack.childElementCount > (visible ? 1 : 2)) stack.firstElementChild!.remove();
  const spacing = parseFloat(win.getComputedStyle((visible ?? stack)!).getPropertyValue('--mi-px-8')) || 0;
  const height = (visible?.offsetHeight ?? 0) + (stack?.offsetHeight ?? 0) + 2*spacing;
  const rows = '.le-l, tr, [role=row], [data-iss], [data-issue], [data-node], .tr';
  const focus = doc.getSelection()?.focusNode;
  const caret = (focus?.nodeType===1 ? focus as Element : focus?.parentElement)?.closest('.le-l');
  const row = doc.activeElement?.closest(rows) ?? caret ?? doc.querySelector('.mi-root :is('+rows+'):hover') ??
    doc.querySelector('.mi-root .cell.act, .mi-root .le-current, .mi-root [role=row][aria-selected=true]');
  let bounds = row?.getBoundingClientRect();
  if (row===caret && focus && bounds && bounds.height>height) {
    const range = doc.createRange();
    range.setStart(focus,doc.getSelection()!.focusOffset);
    range.collapse(true);
    const line = range.getBoundingClientRect();
    if (line.height) bounds = line;
  }
  if (bounds && win.innerHeight - bounds.bottom < inset + height && bounds.top > height)
    inset = Math.max(inset,win.innerHeight - bounds.top);
  if (visible) visible.style.bottom = 'calc('+inset+'px + '+gap+')';
  if (stack) stack.style.bottom = 'calc('+(inset+(visible?.offsetHeight ?? 0))+'px + '+gap+' * '+(visible?2:1)+')';
}

// Promotion can replace the selected row after the notice has been attached.
export function followEditorNotice(doc:Document) {
  const stack = doc.body.querySelector<HTMLElement>(':scope > .mi-notices:not(:empty)');
  if (stack || paneUndo.get(doc)?.isConnected) arrange(doc,stack);
}

export function placeUndo(toast:HTMLElement) {
  const doc = toast.ownerDocument;
  const previous = paneUndo.get(doc);
  if (previous !== toast) previous?.remove();
  // Native tooltips live outside the workspace's stacking context.
  if (toast.isConnected && !toast.matches(':popover-open')) {
    toast.popover = 'manual';
    toast.showPopover();
  }
  paneUndo.set(doc,toast);
  const stack = doc.body.querySelector<HTMLElement>(':scope > .mi-notices');
  stack?.querySelector('.mi-undo-toast')?.closest('.notice')?.remove();
  arrange(doc,stack);
}

export function placeNotice(item:HTMLElement) {
  const doc = item.ownerDocument;
  let stack = doc.body.querySelector<HTMLElement>(':scope > .mi-notices');
  if (!stack) {
    stack = doc.createElement('div');
    stack.className = 'mi-root mi-notices';
    stack.setAttribute('role', 'status');
    doc.body.append(stack);
  }
  // Pressing a key again repeats the message, not the stack.
  for (const old of [...stack.children]) if (old.textContent === item.textContent) old.remove();
  if (item.querySelector('.mi-undo-toast')) {
    paneUndo.get(doc)?.remove();
    paneUndo.delete(doc);
    stack.querySelector('.mi-undo-toast')?.closest('.notice')?.remove();
  }
  stack.append(item);
  arrange(doc,stack);
}
