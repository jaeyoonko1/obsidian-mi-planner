import { leave, M, motionOff, picture, play } from './spring';

const pending = new WeakMap<HTMLElement, () => void>();
const opening = new WeakMap<HTMLElement, Animation>();

function transform(el: HTMLElement, out: boolean) {
  if (el.classList.contains('mi-find')) return 'translateY(calc(var(--jr-u) * -72))';
  if (el.classList.contains('mi-palette-panel'))
    return out ? 'scale(.97)' : 'translateY(calc(var(--jr-u) * -14)) scale(.95)';
  return out ? 'scale(.99)' : 'scale(.98)';
}

function position(el: HTMLElement) {
  const { transform, opacity } = el.ownerDocument.defaultView!.getComputedStyle(el);
  return { transform, opacity };
}

export function openWithMotion(el: HTMLElement): void {
  const cancel = pending.get(el);
  if (!cancel && !el.hidden && el.classList.contains('mi-motion') && !el.matches('dialog, [popover]')) return;
  const surface = el.matches('.mi-palette-panel') ? '.mi-palette-panel' : el.matches('.mi-find') ? '.mi-find' : '';
  const previous = surface && el.ownerDocument.querySelector<HTMLElement>(surface+'.mi-ghost');
  const from = previous ? position(previous) : cancel ? position(el) : { transform: transform(el, false), opacity: 0 };
  if (previous) previous.remove();
  cancel?.();
  el.classList.add('mi-motion');
  el.hidden = false;
  opening.set(el, play(el, [from, { transform: 'none', opacity: 1 }], M.open));
}

export function closeWithMotion(el: HTMLElement, remove = () => el.remove()): void {
  if (pending.has(el)) return;
  if (motionOff(el)) {
    opening.get(el)?.cancel();
    el.classList.remove('mi-motion', 'mi-closing');
    remove();
    return;
  }
  if (!el.isConnected && !el.matches('.mi-palette-panel')) { remove(); return; }
  const from = el.isConnected ? position(el) : {transform:'none',opacity:1};
  opening.get(el)?.cancel();
  const frames = [from, { transform: transform(el, true), opacity: 0 }];
  if (el.matches('.mi-palette-panel, .mi-find')) {
    const scroll = el.querySelector('.pl, .find-results')?.scrollTop;
    const copy = picture(el, el.ownerDocument.body);
    if (scroll) copy.querySelector('.pl, .find-results')!.scrollTop = scroll;
    copy.classList.add('mi-closing');
    leave(copy, frames, M.out);
    remove();
    return;
  }

  // Native top-layer elements and reusable panels must keep their own close callbacks.
  const inert = el.inert;
  const hidden = el.getAttribute('aria-hidden');
  el.inert = true;
  el.setAttribute('aria-hidden', 'true');
  el.classList.add('mi-closing');
  const animation = play(el, frames, M.out);
  function cancel() {
    animation.onfinish = animation.oncancel = null;
    animation.cancel();
    pending.delete(el);
    el.classList.remove('mi-closing', 'mi-motion');
    el.inert = inert;
    if (hidden === null) el.removeAttribute('aria-hidden');
    else el.setAttribute('aria-hidden', hidden);
  }
  pending.set(el, cancel);
  animation.onfinish = animation.oncancel = () => {
    cancel();
    remove();
  };
}

export function hideWithMotion(el: HTMLElement): void {
  if (!el.hidden) closeWithMotion(el, () => {
    el.hidden = true;
    el.classList.remove('mi-motion', 'mi-above');
  });
}

// Native dismissal (including light dismiss and Esc) releases focus immediately.
// Keep only the paint in the top layer until the exit animation finishes.
export function bindTopLayerMotion(el: HTMLElement, cleanup = () => el.remove()): void {
  el.onbeforetoggle = event => {
    if (event.newState === 'open') openWithMotion(el);
    else closeWithMotion(el, () => {
      // Native close must finish before even instant cleanup can remove the node.
      queueMicrotask(() => { if (!el.matches(':popover-open, dialog[open]')) cleanup(); });
    });
  };
}
