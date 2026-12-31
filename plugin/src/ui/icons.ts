import { addIcon, getIconIds, removeIcon, setIcon, type Plugin } from "obsidian";
import type { Data } from "../contract";
import { ancestorColor, inNoteTree, isPresentation, ownNoteIcon, readSaturation, type NoteIcon } from "../core/noteTree";

// Obsidian custom ribbon icons have a 100 × 100 viewBox.
export function registerRibbonIcons(plugin: Plugin) {
  const paths = {
    'mi-navigator': 'M14 18h72v64H14z M38 18v64 M53 37h18 M53 51h12 M53 65h18',
    'mi-finder': 'M63 63l24 24 M70 41a29 29 0 1 1-58 0 29 29 0 1 1 58 0 M28 40l9 9 17-18',
    'mi-journal': 'M28 14h55v72H28a11 11 0 0 1-11-11V25a11 11 0 0 1 11-11z M34 14v72 M48 34h21 M48 49h21 M48 64h12',
    'mi-shortcuts': 'M9 22h82v56H9z M25 39h2 M41 39h2 M57 39h2 M73 39h2 M25 55h2 M41 55h2 M57 55h2 M73 55h2 M36 68h28',
  };
  for (const [id,path] of Object.entries(paths)) {
    addIcon(id, '<path d="'+path+'" fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>');
    plugin.register(()=>removeIcon(id));
  }
}

export const MI_ICONS = {
  sun: "sun",
  check: "square-check",
  ok: "check",
  cal: "calendar",
  calm: "calendar-days",
  tree: "list-tree",
  box: "box",
  file: "file-text",
  presentation: "presentation",
  folder: "folder",
  search: "search",
  plus: "plus",
  chev: "chevron-right",
  chevd: "chevron-down",
  star: "star",
  more: "ellipsis",
  grip: "grip-vertical",
  undo: "undo-2",
  copy: "copy",
  move: "arrow-right",
  trash: "trash-2",
  x: "x",
  layers: "layers",
  flag: "flag",
  user: "user",
  diamond: "diamond",
  link: "link",
  imp: "download",
  exp: "upload",
  pl: "panel-left",
  top: "panel-top",
  open: "arrow-up-right",
  pr: "panel-right",
  moon: "moon",
  rows: "menu",
  graph: "share-2",
  cmd: "command",
  gear: "settings",
  help: "circle-help",
  clock: "clock",
  pen: "pencil",
  expand: "chevrons-up-down",
  collapse: "chevrons-down-up",
  scan: "scan-line",
  wave: "activity",
  code: "code",
  mi: "layout-dashboard",
  back: "chevron-left",
  lock: "lock",
  sub: "corner-down-right",
  filter: "filter",
  table: "table",
  img: "image",
  pack: "package",
  cols: "columns-2",
} as const;

export type MiIcon = keyof typeof MI_ICONS;
type MiIconSize = "xs" | "s" | "lg";

const templates = new Map<string, SVGElement>();
const painted = new WeakMap<HTMLElement, { key: string; svg: SVGElement }>();

export function setMiIcon(target: HTMLElement, icon: MiIcon, size?: MiIconSize): void {
  const key = icon + ':' + (size ?? '');
  const previous = painted.get(target);
  if (previous?.key === key && target.firstChild === previous.svg) return;
  let template = templates.get(key);
  if (!template) {
    const holder = target.ownerDocument.createElement('span');
    setIcon(holder, 'lucide-' + MI_ICONS[icon]);
    const svg = holder.querySelector('svg');
    if (!svg) return;
    svg.classList.add('i');
    if (size) svg.classList.add(size);
    svg.setAttribute('aria-hidden', 'true');
    template = svg;
    templates.set(key, template);
  }
  const svg = target.ownerDocument.importNode(template, true);
  target.replaceChildren(svg);
  painted.set(target, { key, svg });
}

let installed: Set<string> | undefined;
export function hasShape(shape: string): boolean {
  installed ??= new Set(getIconIds());
  return installed.has('lucide-' + shape);
}

export function fileGlyph(path: string): MiIcon | undefined {
  if (isPresentation(path) || /\.(ppt|potx)$/i.test(path)) return 'presentation';
  if (/\.html?$/i.test(path)) return 'code';
  if (/\.(xlsx?|csv|tsv|ods)$/i.test(path)) return 'table';
}

export function noteIcon(data: Data, id: string): NoteIcon | null {
  const note = data.notes.get(id);
  const path = note?.path ?? id;
  if (note) {
    const choice = ownNoteIcon(data, id);
    if (choice && hasShape(choice.shape)) return choice;
  }
  if (!inNoteTree(path)) return null;
  const glyph = note ? note.page === 'html' ? 'code' : note.page === 'table' ? 'table' : 'file' : fileGlyph(path);
  const tint = glyph && ancestorColor(data,path);
  return tint ? {shape:MI_ICONS[glyph],...tint} : null;
}

export function paintNoteIcon(el: HTMLElement, choice: NoteIcon | null, fallback: MiIcon = 'file') {
  const saturation = readSaturation(choice?.saturation);
  const sameShape = el.dataset.shape === choice?.shape && el.querySelector('svg');
  if (sameShape && el.dataset.color === choice?.color && (el.dataset.saturation ?? '100') === String(saturation)) return;
  if (choice) {
    el.dataset.shape = choice.shape;
    el.dataset.color = choice.color;
    el.dataset.saturation = String(saturation);
    const base = 'var(--mi-note-icon-' + choice.color + ')';
    el.style.color = saturation === 100 ? base : 'oklch(from ' + base + ' l calc(c * ' + saturation / 100 + ') h)';
    if (sameShape) return;
    setIcon(el, 'lucide-' + choice.shape);
    el.querySelector('svg')?.classList.add('i', 's');
  } else {
    delete el.dataset.shape;
    delete el.dataset.color;
    delete el.dataset.saturation;
    el.style.removeProperty('color');
    setMiIcon(el, fallback, 's');
  }
}

export const noteIconChanged = 'mi-note-icon-changed';
export function drawNoteIcons(root: HTMLElement, data: Data, id?: string) {
  const selector = id ? '[data-note-icon="' + CSS.escape(id) + '"]' : '[data-note-icon]';
  for (const el of root.querySelectorAll<HTMLElement>(selector)) {
    paintNoteIcon(el, noteIcon(data, el.dataset.noteIcon!), el.dataset.fallback as MiIcon);
  }
}

export function watchNoteIcons(root: HTMLElement, data: Data) {
  const update = () => drawNoteIcons(root, data);
  const doc = root.ownerDocument;
  doc.addEventListener(noteIconChanged, update);
  return () => doc.removeEventListener(noteIconChanged, update);
}
