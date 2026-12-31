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
  const tabInsets = new WeakMap<Element, string>();
  let bar: HTMLElement | null = null;
  let frame = 0;
  function schedule() {
    if (!frame) frame = win.requestAnimationFrame(measure);
  }
  // A remounted view in the same pane inherits the measured inset. Its
  // initial resize notification does not require another synchronous layout.
  const seeded = new WeakSet<Element>();
  const sizes = new ResizeObserver(entries => {
    let changed = false;
    for (const entry of entries) if (!seeded.delete(entry.target)) changed = true;
    if (changed) schedule();
  });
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
      root, bounds: root.getBoundingClientRect(),
    }));
    for (const {root,bounds} of updates) {
      // Inactive leaves have no box. Keep their last inset until they reappear.
      if (!bounds.width || !bounds.height) continue;
      const inset = rect?.height ? bottomOverlap(bounds, rect) : 0;
      const value = inset + 'px';
      const tabs = root.closest('.workspace-tab-container');
      if (tabs) tabInsets.set(tabs, value);
      if (root.style.getPropertyValue('--mi-status-inset') !== value) root.style.setProperty('--mi-status-inset', value);
    }
  }
  win.addEventListener('resize', schedule);
  return {
    add(root: HTMLElement) {
      // Sibling tabs share a viewport. Seed it before the first row window is
      // built, then measure normally in case the split or status bar moved.
      const tabs = root.closest('.workspace-tab-container');
      const inset = tabs && tabInsets.get(tabs);
      if (inset) {
        root.style.setProperty('--mi-status-inset', inset);
        seeded.add(root);
      }
      roots.add(root);
      sizes.observe(root, {box:'border-box'});
      if (!inset) schedule();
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
