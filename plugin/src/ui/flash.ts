import { leave, M, play } from './spring';

const active = new WeakMap<Document, () => void>();

export function clearFlash(doc: Document) {
  active.get(doc)?.();
}

/** Paint above the text without inserting markup into the editable document. */
export function flash(range: Range, transient = false) {
  const source = range.startContainer.parentElement;
  if (!source) return;
  const doc = source.ownerDocument, win = doc.defaultView!;
  clearFlash(doc);
  const rect = range.getBoundingClientRect();
  if (!rect.width) return;
  const style = win.getComputedStyle(source);
  const chip = doc.createElement('span');
  chip.className = 'mi-root mi-flash';
  chip.inert = true;
  chip.setAttribute('aria-hidden','true');
  chip.textContent = range.toString();
  Object.assign(chip.style, {
    left: rect.left+'px', top: rect.top+'px', font: style.font,
    letterSpacing: style.letterSpacing, lineHeight: rect.height+'px',
  });
  doc.body.append(chip);
  const pop = play(chip, [{transform:'scale(1.32)',opacity:0}, {transform:'none',opacity:1}], M.pop);
  // The persistent Ctrl+F colour is owned by CSS Highlight, including after scrolling.
  const timer = win.setTimeout(() => {
    if (transient) leave(chip,[{opacity:1},{opacity:0}],M.fade);
    else chip.remove();
    detach();
  }, transient ? 1100 : M.pop.duration);
  function detach() {
    win.clearTimeout(timer);
    doc.removeEventListener('scroll',check,true);
    win.removeEventListener('resize',clear);
    active.delete(doc);
  }
  function check() {
    const now = range.getBoundingClientRect();
    if (now.top!==rect.top || now.left!==rect.left) clear();
  }
  function clear() {
    detach();
    pop.cancel();
    chip.remove();
  }
  active.set(doc,clear);
  doc.addEventListener('scroll',check,true);
  win.addEventListener('resize',clear);
}
