// The host focuses the pane before or after its async rows arrive. Only claim that exact focus.
export function gridEntry(host: HTMLElement, signal: AbortSignal, enter: () => void) {
  const pane = host.closest<HTMLElement>('.mi-root') ?? host;
  const doc = host.ownerDocument;
  const arrows: string[] = [];
  let entering = false;
  function ready() {
    if (signal.aborted || doc.activeElement !== pane || !host.isConnected ||
        doc.querySelector('dialog[open], .modal-container, .menu, .prompt, .mi-palette')) return;
    entering = true;
    try { enter(); } finally { entering = false; }
    while (arrows.length && doc.activeElement !== pane && host.contains(doc.activeElement)) {
      doc.activeElement?.dispatchEvent(new KeyboardEvent('keydown', {
        key: arrows.shift(), bubbles: true, cancelable: true,
      }));
    }
  }
  pane.addEventListener('focus', ready, { signal });
  pane.addEventListener('focusout', event => {
    if (event.target === pane && !entering) arrows.length = 0;
  }, { signal });
  pane.addEventListener('keydown', event => {
    if (event.target !== pane || event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
        event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || !event.key.startsWith('Arrow')) return;
    event.preventDefault();
    arrows.push(event.key);
    ready();
  }, { signal });
  return ready;
}
