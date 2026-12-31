// Obsidian uses aria-label for both accessibility and its floating hover text.
// Keep the accessible name and suppress only the transient native bubble.
const areas = '.st, .gr, #tl2, [data-kb-column], [role=grid], [role=table], table';
const owners = '.mi-root, .mi-office, .mi-overlay, .mi-settings';

export function installTooltips(doc: Document): () => void {
  const controller = new AbortController();
  const options = { signal: controller.signal, capture: true };
  let target: Element | null = null;
  let cancelled = false;
  const dismiss = () => {
    if (!target || cancelled) return;
    cancelled = true;
    doc.querySelectorAll('body > .tooltip').forEach(el => el.remove());
  };
  doc.addEventListener('pointerover', event => {
    const el = event.target as Element;
    target = el.closest(owners) ? el.closest('[aria-label]') : null;
    cancelled = false;
  }, options);
  doc.defaultView?.addEventListener('keydown', dismiss, options);
  for (const event of ['scroll','pointerdown','mi-navigation']) doc.addEventListener(event,dismiss,options);
  const observer = new MutationObserver(records => {
    if (!target) return;
    for (const record of records) for (const node of record.addedNodes) {
      if (node.nodeType !== 1 || !(node as Element).matches('.tooltip')) continue;
      if (cancelled || !target.isConnected || target.matches(areas) ||
          doc.querySelector('.mi-notices button, .mi-root .toast:popover-open button')) (node as Element).remove();
      else if (!target.closest('.mi-office')) (node as Element).classList.add('mi-tooltip');
    }
  });
  observer.observe(doc.body,{childList:true});
  return () => { controller.abort(); observer.disconnect(); };
}
