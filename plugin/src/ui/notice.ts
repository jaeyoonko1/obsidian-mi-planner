import { Notice } from 'obsidian';

/** Keep native dismissal and timeouts, but stack only our own notices below the workspace. */
export function miNotice(message: string | DocumentFragment, duration?: number): Notice {
  const notice = new Notice(message, duration);
  const item = notice.messageEl?.closest<HTMLElement>('.notice') ?? notice.containerEl;
  if (!item) return notice;
  const doc = item.ownerDocument;
  let stack = doc.body.querySelector<HTMLElement>(':scope > .mi-notices');
  if (!stack) {
    stack = doc.createElement('div');
    stack.className = 'mi-root mi-notices';
    stack.setAttribute('role', 'status');
    doc.body.append(stack);
  }
  // Pressing a key again repeats the message, not the stack.
  for (const old of [...stack.children]) if (old.textContent === item.textContent) old.remove();
  stack.append(item);
  return notice;
}
