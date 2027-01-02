import { finishRenderMath, loadMathJax, renderMath } from 'obsidian';
import { mathBlocks, type MathRange } from '../../core/markdown/math';
import { makeRow, rowSource, type DocumentModel } from '../../core/markdown/serialize';
import { caret, editable, type EditorSelection } from '../keys';
import { contentRange, placeSelection, rowText } from '../selection';
import { richText } from './rows';
import type { Context } from '../../contract';

interface Preview {
  range: MathRange;
  source: HTMLElement;
  extra: HTMLElement[];
  display: boolean;
  button?: HTMLButtonElement;
}

// The editable source stays in the DOM. Only the temporary sibling button
// contains MathJax nodes, which never enter the selection or save model.
export function editorMath(root: HTMLElement, model: () => DocumentModel, signal: AbortSignal,
  enabled: () => boolean, ctx: Context, path:()=>string) {
  let previews: Preview[] = [];
  let blocks: MathRange[] = [];
  let literal = new Set<number>();
  let draftRow: number | undefined;
  let dirty = false;
  let active: EditorSelection | null = null;
  let generation = 0;
  const doc = root.ownerDocument;
  const intersects = (range: MathRange, selection: EditorSelection | null) =>
    selection && range.start <= selection.end.index && range.end >= selection.start.index;

  // A caret nobody placed must not open the formula it stands in.
  const given = () => !!root.closest('[data-given-caret]');

  /** Draws the formula over its source. A source that holds the caret stays laid out, or an input method could not write in it. */
  function cover(item: Preview) {
    const held = !!intersects(item.range, active);
    item.source.hidden = !held;
    item.source.classList.toggle('mi-math-under', held);
    for (const line of item.extra) {
      line.classList.toggle('mi-math-hidden', !held);
      line.classList.toggle('mi-math-under', held);
    }
  }

  function reveal(item: Preview) {
    item.button?.remove();
    item.button = undefined;
    item.source.hidden = false;
    item.source.classList.remove('mi-math-error', 'mi-math-under');
    for (const line of item.extra) line.classList.remove('mi-math-hidden', 'mi-math-error', 'mi-math-under');
  }

  function error(item: Preview) {
    reveal(item);
    item.source.classList.add('mi-math-error');
    for (const line of item.extra) line.classList.add('mi-math-error');
  }

  async function render(items: Preview[], version: number) {
    try {
      await loadMathJax();
      if (signal.aborted || version !== generation) return;
      for (const item of items) {
        if (!root.contains(item.source) || intersects(item.range, active) && !given()) continue;
        try {
          const formula = renderMath(item.range.source, item.display);
          const failed = 'mjx-merror, merror, .mjx-merror, [data-mjx-error], [data-mml-node="merror"]';
          if (formula.matches(failed) || formula.querySelector(failed)) {
            error(item);
            continue;
          }
          const button = doc.createElement('button');
          button.type = 'button';
          button.className = 'mi-math-preview' + (item.display ? ' mi-math-block' : '');
          button.contentEditable = 'false';
          button.setAttribute('aria-label', '수식 편집');
          button.append(formula);
          item.source.after(button);
          item.button = button;
          cover(item);
        } catch {
          // A malformed expression must not prevent the rest of the note from rendering.
          error(item);
        }
      }
      await finishRenderMath();
    } catch {
      if (signal.aborted || version !== generation) return;
      console.warn('MI-Planner: MathJax could not prepare the note preview.');
      for (const item of items) if (!intersects(item.range, active) || given()) error(item);
    }
  }

  function scan() {
    const { rows } = model();
    for (const item of previews) reveal(item);
    previews = [];
    dirty = false;
    if (!literal.size && !rows.some(row => row.type === 'line' && row.text.includes('$'))) return;
    const code = new Set<number>();
    blocks = mathBlocks(rows.map(row => row.type === 'line' ? rowSource(row) : null), code);
    const indices = new Map(rows.map((row, i) => [row.id, i]));
    const covered = new Set<number>();
    for (const range of blocks) {
      const lines: HTMLElement[] = [];
      for (let i = range.start; i <= range.end; i++) {
        covered.add(i);
        const text = rowText(root, rows, i);
        const row = rows[i];
        if (text && editable(row)) {
          if (text.textContent !== row.text || text.querySelector('button, .mi-math-source')) text.textContent = row.text;
          lines.push(text);
        }
      }
      if (lines.length !== range.end - range.start + 1) continue;
      const source = lines[0];
      previews.push({ range, source, extra: lines.slice(1).map(el => el.closest<HTMLElement>('.le-l')!), display: true });
    }
    // Until the closing delimiter exists, keep only the newly entered line
    // literal. An unmatched opener in an old note must not consume the rest.
    if (draftRow !== undefined) {
      const index = rows.findIndex(row => row.id === draftRow);
      if (index < 0 || covered.has(index) || code.has(index) || active?.start.index !== index) draftRow = undefined;
      else covered.add(index);
    }
    for (const i of literal) {
      if (covered.has(i)) continue;
      const text = rowText(root, rows, i);
      const row = rows[i];
      if (text && editable(row)) text.innerHTML = richText(row,ctx,path()) || '<br>';
    }
    literal = covered;
    for (const source of root.querySelectorAll<HTMLElement>('.le-t .mi-math-source')) {
      const index = indices.get(Number(source.closest<HTMLElement>('[data-row]')?.dataset.row));
      if (index === undefined || covered.has(index) || code.has(index)) continue;
      const range = { start: index, end: index, source: source.textContent!.slice(1, -1) };
      previews.push({ range, source, extra: [], display: false });
    }
  }

  function sync(selection: EditorSelection | null, redraw = false, again = false) {
    if (!redraw && !again && active?.start.index === selection?.start.index && active?.end.index === selection?.end.index) return;
    active = selection;
    if (redraw || dirty) scan();
    const pending: Preview[] = [];
    for (const item of previews) {
      if (intersects(item.range, selection) && !given()) reveal(item);
      else if (item.button) cover(item);
      else if (!item.source.classList.contains('mi-math-error') && item.range.source.trim()) pending.push(item);
    }
    const version = ++generation;
    if (pending.length) void render(pending, version);
  }

  function preview(event: Event) {
    const button = (event.target as Element).closest('.mi-math-preview');
    return button && previews.find(item => item.button === button);
  }
  root.addEventListener('mi-given-caret', () => sync(active, false, true), { signal });
  root.addEventListener('mousedown', event => {
    if (preview(event)) event.preventDefault();
  }, { signal });
  root.addEventListener('click', event => {
    const item = preview(event);
    if (!item) return;
    event.preventDefault();
    event.stopPropagation();
    if (!enabled()) return;
    const { start, end } = item.range;
    sync(caret(start));
    const offset = item.display ? 2 : contentRange(item.source.closest('.le-t')!,item.source).toString().length + 1;
    const selection = end > start ? caret(start + 1) : caret(start, offset);
    root.focus({ preventScroll: true });
    placeSelection(root, model().rows, selection);
  }, { signal });

  return {
    sync,
    changed(index: number, text: string) {
      if (/[$\x60~]/.test(text) || previews.some(item => index >= item.range.start && index <= item.range.end)) dirty = true;
    },
    contains(selection:EditorSelection) {
      if (dirty) scan();
      const {start,end} = selection;
      if (literal.has(start.index) || draftRow === model().rows[start.index]?.id) return true;
      return previews.some(item => {
        if (!intersects(item.range,selection)) return false;
        if (item.display) return true;
        const text = item.source.closest('.le-t');
        if (!text) return false;
        const offset = contentRange(text,item.source).toString().length;
        return (start.index < item.range.start || start.offset < offset + item.source.textContent!.length) &&
          (end.index > item.range.end || end.offset > offset);
      });
    },
    inBlock(index: number) { return literal.has(index); },
    replace(selection: EditorSelection, value: string): EditorSelection | null {
      const { start, end } = selection;
      const { rows, eol } = model();
      const first = rows[start.index], last = rows[end.index];
      if (!editable(first) || !editable(last)) return null;
      const opening = value === '\n' && first.text.trim() === '$$' && start.offset === first.text.length;
      const draft = start.index === end.index && (draftRow === first.id || (opening && !literal.has(start.index)));
      if (!draft && (!literal.has(start.index) ||
          !blocks.some(block => start.index >= block.start && end.index <= block.end))) return null;
      const parts = value.split(/\r\n|\r|\n/);
      const tail = last.text.slice(end.offset);
      const ending = last.eol;
      first.text = first.text.slice(0, start.offset) + parts[0];
      const added = parts.slice(1).map(text => makeRow({ text }, eol));
      rows.splice(start.index + 1, end.index - start.index, ...added);
      first.eol = eol;
      const target = added[added.length - 1] ?? first;
      if (draft) draftRow = target.id;
      const next = caret(start.index + added.length, target.text.length);
      target.text += tail;
      target.eol = ending;
      return next;
    },
  };
}
