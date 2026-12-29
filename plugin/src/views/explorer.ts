import { fileGlyph, noteIcon, noteIconChanged, paintNoteIcon } from '../ui/icons';
import type { Plugin } from 'obsidian';
import type { Context } from '../contract';
import { explorerNotes } from '../data/explorerNotes';
import type { MiSettings } from '../settings';

const fileRow = '.nav-file-title[data-path]';
const folderRow = '.nav-folder-title[data-path]';
const rows = fileRow + ',' + folderRow;
const tokens = ['--mi-sel', '--mi-sel-bd', '--mi-px-1', '--mi-px-2', '--mi-accent'];

export function installExplorer(plugin: Plugin, ctx: Context, settings: () => MiSettings): () => void {
  const { workspace } = plugin.app;
  const roots = new Map<HTMLElement, () => void>();
  const visible = new Set<HTMLElement>();
  const visibility = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const root = entry.target as HTMLElement;
      if (entry.isIntersecting && roots.has(root)) visible.add(root);
      else visible.delete(root);
    }
    schedule();
  });
  const notes = explorerNotes(plugin, ctx, settings, schedule);
  let frame = 0;
  let failed = false;
  let source = '';
  let highlighted: HTMLElement | undefined;

  function highlight(row?: HTMLElement) {
    if (row === highlighted) return;
    highlighted?.classList.remove('mi-explorer-drop-in');
    highlighted = row;
    row?.classList.add('mi-explorer-drop-in');
  }
  function clearDrag() {
    source = '';
    highlight();
  }
  function disableDrag(error?: unknown) {
    if (failed) return;
    failed = true;
    clearDrag();
    if (error) console.warn('MI Planner file explorer drag integration unavailable.', error);
    const status = plugin.addStatusBarItem();
    status.classList.add('mi-explorer-drag-warning');
    status.setText('탐색기 구조가 달라 끌어 넣기를 껐어요. MI 탐색을 사용하세요.');
  }
  function paint() {
    const active = workspace.getActiveFile()?.path;
    if (!visible.size) return;
    // Read all theme values before mutating the explorer. Hidden panes must
    // not force a layout on every file-open and active-leaf-change event.
    const sample = workspace.containerEl.ownerDocument.querySelector('.mi-status.mi-root');
    const style = sample && getComputedStyle(sample);
    const values = style && tokens.map(token => style.getPropertyValue(token));
    for (const root of visible) {
      if (!root.isConnected) continue;
      values?.forEach((value,i) => {
        if (root.style.getPropertyValue(tokens[i]) !== value) root.style.setProperty(tokens[i],value);
      });
      probe(root);
      for (const row of root.querySelectorAll<HTMLElement>(rows)) {
        const path = row.dataset.path!;
        const isFile = row.matches(fileRow);
        const file = isFile ? undefined : notes.body(path);
        const filePath = isFile ? path : file?.path;
        const id = filePath && (notes.noteId(filePath) ?? (fileGlyph(filePath) && filePath));
        const choice = id && noteIcon(ctx.data, id);
        let marker = row.querySelector<HTMLElement>(':scope > .mi-explorer-icon');
        if (choice) {
          if (!marker) {
            marker = row.ownerDocument.createElement('span');
            marker.className = 'mi-explorer-icon';
            marker.setAttribute('aria-hidden', 'true');
            row.insertBefore(marker, row.querySelector(':scope > :is(.nav-file-title-content,.nav-folder-title-content)'));
          }
          if (marker.dataset.noteIcon !== id) marker.dataset.noteIcon = id;
          paintNoteIcon(marker, choice);
        } else marker?.remove();
        if (isFile) {
          row.classList.toggle('mi-folder-note-body', notes.isBody(path));
        } else {
          row.classList.toggle('mi-folder-note', !!file);
          row.classList.toggle('mi-folder-note-active', !!file && file.path === active);
        }
      }
    }
  }
  function schedule() {
    if (!frame) frame = window.requestAnimationFrame(() => { frame = 0; paint(); });
  }
  function target(event: Event): HTMLElement | null {
    const node = event.target as HTMLElement | null;
    if (!node?.closest) return null;
    const row = node.closest<HTMLElement>(rows);
    if (row || !node.matches('.nav-file, .nav-folder')) return row;
    return node.querySelector<HTMLElement>(':scope > :is(' + rows + ')');
  }
  function click(event: MouseEvent) {
    const node = event.target as HTMLElement;
    if (event.button !== 0 || node.closest('.collapse-icon, .nav-folder-collapse-indicator, input, [contenteditable="true"]')) return;
    const row = node.closest<HTMLElement>(folderRow);
    const folder = row?.dataset.path;
    if (!folder || !notes.body(folder)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    notes.open(folder, event.ctrlKey || event.metaKey);
  }

  // A native drop can leave focus on the workspace body. Only handle the immediately preceding tree edit.
  let droppedIn: HTMLElement | undefined;
  function key(event: KeyboardEvent) {
    if (!droppedIn || (!event.ctrlKey && !event.metaKey) || event.altKey || event.key.toLowerCase() !== 'z'
      || event.isComposing || event.keyCode === 229 || !ctx.data.tree?.canReplay(event.shiftKey)) return;
    const current = event.target as HTMLElement;
    if (current.closest('input,textarea,[contenteditable=true]') ||
        (current !== current.ownerDocument.body && !droppedIn.contains(current))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    ctx.action(event.shiftKey ? 'redo' : 'undo');
  }
  function drag(event: DragEvent) {
    if (failed || !settings().explorerDrag) return;
    try {
      if (event.type === 'dragend') return clearDrag();
      if (event.type === 'dragleave') {
        if (!highlighted?.contains(event.relatedTarget as Node | null)) highlight();
        return;
      }
      const row = target(event);
      const path = row?.dataset.path;
      const valid = path && notes.inScope(path) && (row.matches(folderRow) || path.endsWith('.md'));
      if (event.type === 'dragstart') {
        clearDrag();
        if (valid) source = path;
        return;
      }
      if (!source || !valid || (row.matches(folderRow) && !notes.body(path))) {
        highlight();
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.type === 'drop') {
        const from = source;
        clearDrag();
        droppedIn = event.currentTarget as HTMLElement;
        notes.move(from, path);
      } else {
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
        highlight(row);
      }
    } catch (error) { disableDrag(error); }
  }

  function attach(root: HTMLElement) {
    visibility.observe(root);
    const observer = new MutationObserver(schedule);
    root.ownerDocument.addEventListener(noteIconChanged, schedule);
    observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-path'] });
    const reset = () => { droppedIn = undefined; };
    root.ownerDocument.addEventListener('pointerdown', reset, true);
    root.ownerDocument.addEventListener('keydown', key, true);
    root.addEventListener('click', click, true);
    const events = ['dragstart', 'dragenter', 'dragover', 'dragleave', 'drop', 'dragend'] as const;
    try {
      for (const type of events) root.addEventListener(type, drag, true);
    } catch (error) { disableDrag(error); }
    roots.set(root, () => {
      visibility.unobserve(root);
      visible.delete(root);
      observer.disconnect();
      root.ownerDocument.removeEventListener(noteIconChanged, schedule);
      for (const marker of root.querySelectorAll('.mi-explorer-icon')) marker.remove();
      reset();
      root.ownerDocument.removeEventListener('pointerdown', reset, true);
      root.ownerDocument.removeEventListener('keydown', key, true);
      root.removeEventListener('click', click, true);
      for (const type of events) root.removeEventListener(type, drag, true);
      for (const row of root.querySelectorAll(rows))
        row.classList.remove('mi-folder-note', 'mi-folder-note-body', 'mi-folder-note-active');
      for (const token of tokens) root.style.removeProperty(token);
      clearDrag();
    });
  }

  function probe(root: HTMLElement) {
    if (failed || !settings().explorerDrag) return;
    try {
      // A newly activated deferred view can still have an empty container.
      if (!root.querySelector('.nav-files-container') && root.isConnected && root.childElementCount) disableDrag();
    } catch (error) { disableDrag(error); }
  }

  function refresh() {
    const current = new Set(workspace.getLeavesOfType('file-explorer').filter(leaf => !leaf.isDeferred)
      .map(leaf => leaf.view.containerEl));
    for (const [root, detach] of roots) {
      if (!current.has(root)) { detach(); roots.delete(root); }
    }
    if (!settings().explorerDrag) clearDrag();
    for (const root of current) {
      if (!roots.has(root)) attach(root);
      probe(root);
    }
    schedule();
  }
  plugin.registerEvent(workspace.on('layout-change', refresh));
  plugin.registerEvent(workspace.on('css-change', refresh));
  plugin.registerEvent(workspace.on('file-open', schedule));
  plugin.registerEvent(workspace.on('active-leaf-change', refresh));
  plugin.register(() => {
    visibility.disconnect();
    for (const detach of roots.values()) detach();
    roots.clear();
    if (frame) window.cancelAnimationFrame(frame);
  });
  refresh();
  return refresh;
}
