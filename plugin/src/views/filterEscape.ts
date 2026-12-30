type Box = HTMLInputElement | HTMLTextAreaElement;
const composing = new WeakSet<EventTarget>();
const handlers = new WeakMap<EventTarget, () => void>();

// Obsidian can consume Escape in its keymap before the input sees keydown.
export function filterEscape(event: KeyboardEvent): boolean {
  if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229 || !event.target || composing.has(event.target)) return false;
  const handle = handlers.get(event.target);
  if (!handle) return false;
  event.preventDefault();
  event.stopPropagation();
  handle();
  return true;
}

export function bindFilterEscape(box: Box, results: HTMLElement, clear?: () => void) {
  if (handlers.has(box)) return;
  const escape = () => {
    if (!box.value) {
      (results.querySelector<HTMLElement>('[data-if-value], [data-board-issue]') ?? results).focus();
      return;
    }
    box.value = '';
    if (clear) clear();
    else box.dispatchEvent(new Event('input', { bubbles: true }));
  };
  handlers.set(box, escape);
  box.addEventListener('compositionstart', () => composing.add(box));
  box.addEventListener('compositionend', () => composing.delete(box));
  box.addEventListener('keydown', event => filterEscape(event as KeyboardEvent));
}
