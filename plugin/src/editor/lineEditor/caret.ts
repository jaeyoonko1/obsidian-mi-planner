import { caretRange, caretRect, fieldBounds } from '../selection';
import { followEditorNotice } from '../../ui/noticeLayout';

// Native textarea selections have no DOM Range. Only multi-line cells need
// a mirror to locate the wrapped line containing the active end.
function cellCaret(field: HTMLTextAreaElement, box: DOMRect, height: number): DOMRect {
  if (box.height < height*2) return box;
  const doc = field.ownerDocument, style = doc.defaultView!.getComputedStyle(field);
  const copy = doc.createElement('div');
  Object.assign(copy.style,{position:'fixed',visibility:'hidden',pointerEvents:'none',top:'0',
    width:field.clientWidth+'px',boxSizing:'border-box',padding:style.padding,font:style.font,
    letterSpacing:style.letterSpacing,lineHeight:style.lineHeight,whiteSpace:style.whiteSpace,
    wordBreak:style.wordBreak,overflowWrap:style.overflowWrap});
  const [start,end,direction] = fieldBounds(field);
  const offset = direction === 'backward' ? start : end;
  const marker = doc.createElement('span');
  marker.textContent = '\u200b';
  copy.append(field.value.slice(0,offset),marker,field.value.slice(offset));
  doc.body.append(copy);
  const y = marker.getBoundingClientRect().top-copy.getBoundingClientRect().top;
  copy.remove();
  return new DOMRect(box.left,box.top+y-field.scrollTop,0,height);
}

/** Centring a paragraph taller than the page can leave the found words outside it. */
export function centerInTall(line: HTMLElement, range: Range) {
  const win = line.ownerDocument.defaultView!;
  let pane = line.parentElement;
  while (pane && !(pane.scrollHeight > pane.clientHeight && /^(auto|scroll)$/.test(win.getComputedStyle(pane).overflowY))) pane = pane.parentElement;
  if (!pane || line.offsetHeight < pane.clientHeight/2) return;
  const box = pane.getBoundingClientRect(), at = range.getBoundingClientRect();
  if (at.height) pane.scrollBy({top:at.top+at.height/2-box.top-pane.clientHeight/2,behavior:'instant'});
}

// Measure after the browser has moved a native caret or the editor has replaced a row.
// One pending frame per editor keeps key repeat independent of scroll animation.
export function followCaret(root: HTMLElement, signal: AbortSignal) {
  const doc = root.ownerDocument, win = doc.defaultView!;
  let frame = 0;
  function reveal() {
    frame = 0;
    const active = doc.activeElement;
    if (!active || !root.contains(active)) return;
    let box: DOMRect;
    let line: Element;
    if (active === root) {
      const range = caretRange(root,true);
      if (!range) return;
      box = caretRect(range);
      const node = range.startContainer;
      line = (node.nodeType === 1 ? node as Element : node.parentElement)?.closest('.le-t') ?? root;
      if (!box.height) box = line.getBoundingClientRect();
    } else {
      if (!active.matches('textarea,td,th,input,[contenteditable=true]') || !active.closest('[data-excel-slot]')) return;
      line = active;
      box = active.getBoundingClientRect();
    }
    const height = parseFloat(win.getComputedStyle(line).lineHeight) || box.height;
    if (line instanceof win.HTMLTextAreaElement) box = cellCaret(line,box,height);
    const grid = line.closest<HTMLElement>('.note-table-scroll,[data-excel-visible]');
    if (grid) {
      const frame = grid.getBoundingClientRect();
      const left = box.left < frame.left ? box.left-frame.left : Math.max(0,box.right-frame.left-grid.clientWidth);
      const top = box.top < frame.top ? box.top-frame.top : Math.max(0,box.bottom-frame.top-grid.clientHeight);
      if (left || top) {
        const prior = grid.scrollTop;
        grid.scrollBy({left,top,behavior:'instant'});
        box.y -= grid.scrollTop-prior;
      }
    }
    let scroller = root.parentElement;
    while (scroller && !scroller.matches('.mi-root')) {
      if (/^(auto|scroll)$/.test(win.getComputedStyle(scroller).overflowY) &&
          scroller.scrollHeight > scroller.clientHeight) break;
      scroller = scroller.parentElement;
    }
    if (!scroller || scroller.matches('.mi-root')) return followEditorNotice(doc);
    const bounds = scroller.getBoundingClientRect();
    let top = Math.max(0,bounds.top), bottom = Math.min(win.innerHeight,bounds.top+scroller.clientHeight);
    const bar = root.closest('.col-root,.mi-jr')?.querySelector('.mi-ribbon:not([hidden])') ??
      root.closest('.mi-editor')?.querySelector('.mi-ribbon');
    if (bar) {
      const r = bar.getBoundingClientRect();
      if (r.height && bar.matches('.mi-ribbon-mini')) bottom = Math.min(bottom,r.top);
      else if (r.height) top = Math.max(top,r.bottom);
    }
    const status = doc.querySelector('.status-bar')?.getBoundingClientRect();
    if (status?.height && status.top > top) bottom = Math.min(bottom,status.top);
    const margin = Math.max(0,Math.min(2*height,(bottom-top-box.height)/2));
    const delta = box.top < top+margin ? box.top-top-margin :
      box.bottom > bottom-margin ? box.bottom-bottom+margin : 0;
    if (delta) scroller.scrollBy({top:delta,behavior:'instant'});
    followEditorNotice(doc);
  }
  function schedule() {
    if (!frame && !signal.aborted) frame = win.requestAnimationFrame(reveal);
  }
  const repositionNotice = () => {
    if (doc.activeElement===root) followEditorNotice(doc);
  };
  doc.addEventListener('selectionchange',repositionNotice,{signal});
  root.closest('.mi-root')?.addEventListener('scroll',repositionNotice,{capture:true,signal});
  // Explicit jumps (TOC, search) position the editor themselves. Cell focus can move independently.
  root.addEventListener('focusin',event=>{ if (event.target !== root) schedule(); },{capture:true,signal});
  // Holding Alt for native Back/Forward must not scroll a reading position back to the caret.
  root.addEventListener('keydown',event=>{
    // A caret the page put there says nothing about what the person is reading.
    if (!root.closest('[data-given-caret]') && event.key !== 'Alt' && !(event.altKey && ['ArrowLeft','ArrowRight'].includes(event.key))) schedule();
  },{capture:true,signal});
  for (const event of ['input','beforeinput','compositionend']) {
    root.addEventListener(event,schedule,{capture:true,signal});
  }
  signal.addEventListener('abort',()=>win.cancelAnimationFrame(frame),{once:true});
  return schedule;
}
