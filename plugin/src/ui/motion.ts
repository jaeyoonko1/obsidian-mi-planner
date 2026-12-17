const pending = new WeakMap<HTMLElement, () => void>();

export function openWithMotion(el: HTMLElement): void {
  pending.get(el)?.();
  el.classList.add('mi-motion');
  el.hidden = false;
}

export function closeWithMotion(el: HTMLElement, remove = () => el.remove()): void {
  if (pending.has(el)) return;
  const win = el.ownerDocument.defaultView;
  if (!win || !el.isConnected || win.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    remove();
    return;
  }

  const inert = el.inert;
  const timer = win.setTimeout(finish, 150);
  function cancel() {
    win!.clearTimeout(timer);
    el.removeEventListener('animationend', end);
    pending.delete(el);
    el.classList.remove('mi-closing');
    el.inert = inert;
  }
  function finish() {
    cancel();
    remove();
  }
  function end(event: AnimationEvent) {
    if (event.target === el && event.animationName === 'mi-surface-out') finish();
  }
  pending.set(el, cancel);
  el.addEventListener('animationend', end);
  el.classList.add('mi-closing');
  el.inert = true;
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
