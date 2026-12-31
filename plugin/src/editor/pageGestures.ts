import type { Row } from '../core/markdown/serialize';
import { caret, editable, visibleLength, type EditorSelection } from './keys';
import { placeSelection, readSelection } from './selection';
import { isPresentation } from '../core/noteTree';
import { noteFiles } from './paste';

interface Outline {
  rows: Row[];
  sections: { count: number; closed: boolean }[];
  folds: Set<number>;
}

// MI_Planner f04aa8c web/js/note.js:296–313,340–347,432–438,644–659.
export function bindPageGestures(root: HTMLElement, signal: AbortSignal, outline: () => Outline,
  enabled: () => boolean, redraw: (cursor?: EditorSelection) => void) {
  const doc = root.ownerDocument;
  const bind = { signal };
  const fold = doc.createElement('button');
  fold.type = 'button';
  fold.className = 'chip';
  fold.title = '제목 아래를 접거나 펼쳐요 · Ctrl+Shift+[ / ]';
  fold.hidden = true;
  root.closest('.mi-editor')!.querySelector('.excel-add')!.append(fold);
  function headings({ rows,sections }: Outline) {
    return rows.filter((row,i) => row.type === 'line' && row.kind.startsWith('h') && sections[i].count);
  }
  function update() {
    const state = outline();
    const heads = headings(state);
    fold.hidden = !heads.length;
    const closed = heads.length > 0 && heads.every(row => state.folds.has(row.id));
    fold.textContent = closed ? '모두 펼치기' : '모두 접기';
    fold.setAttribute('aria-pressed',String(closed));
  }
  fold.addEventListener('click', () => {
    if (!enabled()) return;
    const state = outline();
    const open = fold.getAttribute('aria-pressed') === 'true';
    for (const row of headings(state)) open ? state.folds.delete(row.id) : state.folds.add(row.id);
    redraw();
  },bind);
  root.addEventListener('keydown', e => {
    if (e.isComposing || e.keyCode === 229 || !enabled() || !(e.ctrlKey || e.metaKey) || !e.shiftKey || e.altKey ||
        !['BracketLeft','BracketRight'].includes(e.code) || e.target !== root) return;
    const { rows,sections,folds } = outline();
    const cursor = readSelection(root,rows)?.start;
    if (!cursor) return;
    let i = cursor.index;
    while (i >= 0) {
      const row = rows[i];
      if (row.type === 'line' && sections[i].count && (i === cursor.index || row.kind.startsWith('h'))) {
        e.preventDefault();
        e.stopPropagation();
        if (e.code === 'BracketLeft') folds.add(row.id); else folds.delete(row.id);
        const point = { index:i, offset:0 };
        redraw({ start:point,end:point });
        return;
      }
      i--;
    }
  },bind);
  function parent(e: MouseEvent) {
    const target = e.target as Element;
    if (target.closest('button,[data-excel-slot]')) return;
    const line = target.closest('.le-l');
    // On the words themselves a double click selects the word, as in any text editor.
    const text = line?.querySelector('.le-t');
    if (text) {
      const range = doc.createRange();
      range.selectNodeContents(text);
      if ([...range.getClientRects()].some(r => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom)) return;
    }
    return line?.querySelector<HTMLButtonElement>('.le-f');
  }
  root.addEventListener('mousedown', e => { if (e.detail >= 2 && parent(e)) e.preventDefault(); },bind);
  root.addEventListener('dblclick', e => {
    const button = parent(e);
    if (!button || !enabled()) return;
    e.preventDefault();
    button.click();
  },bind);
  return update;
}

export function bindFileDrop(root:HTMLElement, signal:AbortSignal, rowsOf:()=>Row[], enabled:()=>boolean,
  office:()=>boolean, note:boolean, attach:(files:File[],at:EditorSelection|null)=>void, notify:(text:string)=>void) {
  const doc = root.ownerDocument;
  const bind = {signal,capture:true};
  root.addEventListener('dragover', e => {
    // Drag data is protected until drop. Explorer can omit the MIME type.
    if ([...e.dataTransfer?.items ?? []].some(item =>
      (note || office()) && item.kind === 'file')) e.preventDefault();
  },bind);
  root.addEventListener('drop', event => {
    const target = event.target as Element;
    if (!event.dataTransfer?.types.includes('Files')) return;
    const files = noteFiles(event.dataTransfer,office(),note);
    const batch = files.some(file => isPresentation(file.name));
    if (!note && !batch) return;
    event.preventDefault();
    event.stopPropagation();
    if (!enabled()) return notify('편집 중이에요. 입력을 마친 뒤 파일을 다시 놓으세요.');
    if (files.length < event.dataTransfer.files.length || !files.length)
      notify('지원하지 않는 파일이 있어요. 파일 형식과 PPT 설정을 확인하세요.');
    if (!files.length) return;
    root.focus();
    const rows = rowsOf();
    // A table cell also has data-row, but only its enclosing block belongs to the document.
    const block = target.closest<HTMLElement>('.le-l[data-row]');
    const index = rows.findIndex(row => row.id === Number(block?.dataset.row));
    const text = block?.querySelector('.le-t');
    if (index >= 0 && (!text || block?.classList.contains('le-code'))) return attach(files,caret(index));
    if (index >= 0 && text) {
      const range = batch && doc.caretRangeFromPoint(event.clientX,event.clientY);
      if (range && text.contains(range.startContainer)) doc.getSelection()?.collapse(range.startContainer,range.startOffset);
      else {
        const point = { index,offset:text.textContent?.length ?? 0 };
        placeSelection(root,rows,{start:point,end:point});
      }
    } else if (!batch && !readSelection(root,rows)) root.querySelector<HTMLButtonElement>('[data-editor=first]')?.click();
    const last = rows.at(-1);
    attach(files,index >= 0 ? readSelection(root,rows) : last ? caret(rows.length-1,editable(last) ? visibleLength(last) : 0) : null);
  },bind);
}
