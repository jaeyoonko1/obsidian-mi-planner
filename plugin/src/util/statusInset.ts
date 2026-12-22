type Bounds = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;

export function bottomOverlap(pane: Bounds, bar: Bounds): number {
  if (Math.min(pane.right, bar.right) <= Math.max(pane.left, bar.left)) return 0;
  return Math.max(0, Math.min(pane.bottom, bar.bottom) - Math.max(pane.top, bar.top));
}

// One observer per window. Measure the border boxes, so changing the inner
// padding cannot itself schedule another resize. Never walk the view contents.
const windows = new WeakMap<Window, ReturnType<typeof observe>>();

function observe(win: Window) {
  const roots = new Set<HTMLElement>();
  let bar: HTMLElement | null = null;
  let frame = 0;
  function schedule() {
    if (!frame) frame = win.requestAnimationFrame(measure);
  }
  const sizes = new ResizeObserver(schedule);
  const styles = new MutationObserver(schedule);
  const attributes = { attributes:true, attributeFilter:['class','style','hidden'] };
  function measure() {
    frame = 0;
    const next = bar?.isConnected ? bar : win.document.querySelector<HTMLElement>('.status-bar');
    if (bar !== next) {
      if (bar) sizes.unobserve(bar);
      styles.disconnect();
      bar = next;
      if (bar) {
        sizes.observe(bar, {box:'border-box'});
        styles.observe(bar, attributes);
        styles.observe(win.document.body, attributes);
      }
    }
    const rect = bar && win.getComputedStyle(bar).visibility === 'visible' ? bar.getBoundingClientRect() : null;
    const updates = Array.from(roots, root => ({
      root, inset: rect?.height ? bottomOverlap(root.getBoundingClientRect(), rect) : 0,
    }));
    for (const {root,inset} of updates) {
      const value = inset + 'px';
      if (root.style.getPropertyValue('--mi-status-inset') !== value) root.style.setProperty('--mi-status-inset', value);
    }
  }
  win.addEventListener('resize', schedule);
  return {
    add(root: HTMLElement) {
      roots.add(root);
      sizes.observe(root, {box:'border-box'});
      schedule();
      return () => {
        sizes.unobserve(root);
        roots.delete(root);
        if (roots.size) return;
        sizes.disconnect();
        styles.disconnect();
        win.removeEventListener('resize', schedule);
        win.cancelAnimationFrame(frame);
        windows.delete(win);
      };
    },
    schedule,
  };
}

export function watchStatusInset(root: HTMLElement): () => void {
  const win = root.ownerDocument.defaultView!;
  const observer = windows.get(win) ?? observe(win);
  windows.set(win,observer);
  return observer.add(root);
}

export function refreshStatusInset(doc: Document): void {
  if (doc.defaultView) windows.get(doc.defaultView)?.schedule();
}
