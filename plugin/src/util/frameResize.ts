// Virtual spacers, scrollbars and panel widths can resize their own observer targets.
// Deliver the latest measurement per target in the pane's next frame, including popouts.
// The first one runs at once, before the paint, so that a new screen has no empty frame.
export function frameResize(root:Element, draw:(entries:ResizeObserverEntry[])=>void):ResizeObserver {
  const win = root.ownerDocument.defaultView!;
  const pending = new Map<Element,ResizeObserverEntry>();
  let frame = 0, first = true;
  const observer = new win.ResizeObserver(entries=>{
    if (first && entries.some(entry=>entry.contentRect.height)) {
      first = false;
      draw(entries);
      return;
    }
    for (const entry of entries) pending.set(entry.target,entry);
    if (!frame) frame = win.requestAnimationFrame(()=>{
      frame = 0;
      const batch = [...pending.values()];
      pending.clear();
      if (batch.length) draw(batch);
    });
  });
  return {
    observe: (target,options) => observer.observe(target,options),
    unobserve(target) {
      pending.delete(target);
      observer.unobserve(target);
    },
    disconnect() {
      observer.disconnect();
      pending.clear();
      win.cancelAnimationFrame(frame);
      frame = 0;
    },
  };
}
