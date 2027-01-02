// An input method works only where text can be typed. A page therefore puts the caret in its text by itself,
// and until the person types or clicks, the keys that belong to the page or the tree still do.
export function givenCaret(view: HTMLElement, signal: AbortSignal): () => void {
  const drop = (event: Event) => {
    // Answering a dialog says nothing about the text underneath.
    if (!(event.target as Element | null)?.closest?.('dialog[open],.modal-container')) dropCaret(view);
  };
  for (const type of ['pointerdown','beforeinput','paste','compositionstart'] as const) view.addEventListener(type,drop,{capture:true,signal});
  view.ownerDocument.defaultView?.addEventListener('keydown',event => {
    if (!['Control','Shift','Alt','Meta','PageUp','PageDown'].includes(event.key) && !((event.ctrlKey || event.metaKey) && event.shiftKey) &&
        (!view.matches('.mi-note') || writes(event) && !switches(event))) drop(event);
  },{capture:true,signal});
  return () => mark(view,() => { view.dataset.givenCaret = ''; });
}

function mark(view: HTMLElement, change: () => void) {
  const before = 'givenCaret' in view.dataset;
  change();
  if (before !== 'givenCaret' in view.dataset)
    for (const editor of view.querySelectorAll('.le')) editor.dispatchEvent(new Event('mi-given-caret'));
}
/** From here on the caret is the person's own. */
export const dropCaret = (view: HTMLElement) => mark(view,() => { delete view.dataset.givenCaret; });

// Switching between Korean and English is how most typing starts. Windows may send it as a key of the input method.
const switches = (event: KeyboardEvent) => /^(Lang\d|AltRight|ControlRight|CapsLock)$/.test(event.code);

const writes = (event: KeyboardEvent) => event.isComposing || event.keyCode === 229 || !event.altKey && (
  event.ctrlKey || event.metaKey ? /^(Home|End|v)$/i.test(event.key) || event.code === 'KeyV' :
    event.key.length === 1 || /^(Enter|Home|End|Arrow.*|Page(Up|Down)|Control|Shift|Meta)$/.test(event.key) || event.shiftKey && event.key === 'Insert');

// Any other key, such as a lock or a volume key, leaves the focus where it is.
const commands = (event: KeyboardEvent) => event.ctrlKey || event.metaKey || event.altKey
  ? event.key.length === 1 || /^(Arrow.*|Home|End|Page(Up|Down)|Enter|Backspace|Delete|Insert|Tab|Escape|F\d+)$/.test(event.key)
  : /^(Backspace|Delete|Tab|Escape|F\d+)$/.test(event.key);

/** Gives the caret without moving the page to it. */
export function keepScroll(shell: HTMLElement, give: () => void) {
  const scroll = shell.querySelector<HTMLElement>('.pscroll')!;
  const {scrollTop,scrollLeft} = scroll;
  const restore = () => { scroll.scrollTop = scrollTop; scroll.scrollLeft = scrollLeft; };
  give();
  restore();
  // An editor that begins beside a table or picture shows its caret a frame later.
  shell.ownerDocument.defaultView!.requestAnimationFrame(() => { if ('givenCaret' in shell.dataset) restore(); });
}

// The last command of a page. Only that one may bring the caret back.
const dialogs = new WeakMap<HTMLElement,AbortController>();

/** In a note, a command key means the page until the person types or clicks. It is sent on as if the caret were not there. */
export function pageCommand(root: HTMLElement, event: KeyboardEvent, back: () => void): boolean {
  const shell = root.closest<HTMLElement>('.mi-note[data-given-caret]');
  const pane = shell?.closest<HTMLElement>('.mi-root');
  if (!shell || !pane || event.target !== root || switches(event) || writes(event) || !commands(event)) return false;
  const buttons = () => [...pane.querySelectorAll<HTMLElement>('button:not(:disabled,[tabindex="-1"]),input:not(:disabled)')]
    .filter(el => el.getClientRects().length);
  dialogs.get(pane)?.abort();
  const away = new AbortController();
  dialogs.set(pane,away);
  pane.focus({preventScroll:true});
  event.preventDefault();
  event.stopImmediatePropagation();
  const key = new KeyboardEvent('keydown',event);
  pane.dispatchEvent(key);
  // Only a real key press moves the focus.
  if (event.key === 'Tab') {
    if (event.ctrlKey || event.altKey || key.defaultPrevented) return true;
    if (!event.shiftKey) buttons()[0]?.focus();
    else buttons().filter(el => root.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING).at(-1)?.focus();
  } else if (event.key !== 'Escape' && root.isConnected) {
    // The command left the page where it was, so the next letter still needs a caret.
    const again = () => {
      if (root.isConnected && 'givenCaret' in shell.dataset && root.ownerDocument.activeElement === pane) keepScroll(shell,back);
    };
    if (root.ownerDocument.activeElement === pane) again();
    // A dialog such as Ctrl+K gives the focus back to the page when it closes.
    else pane.addEventListener('focus',() => setTimeout(again),{once:true,signal:away.signal});
  }
  return true;
}
