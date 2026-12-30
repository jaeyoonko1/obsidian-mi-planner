import type { App, Scope } from 'obsidian';

/**
 * Obsidian files a pushed scope under `activeWindow`. While a settings window is closing that is still
 * the closing window, so keys in the focused pane would be lost. File it under the pane's own window.
 */
export function pushScope(app: App, scope: Scope, el: Node): void {
  inOwnerWindow(el, () => app.keymap.pushScope(scope));
}

export function inOwnerWindow<T>(el:Node, run:()=>T):T {
  const host = window as unknown as { activeWindow: Window };
  const active = host.activeWindow;
  host.activeWindow = (el.ownerDocument ?? (el as Document)).defaultView ?? active;
  try { return run(); } finally { host.activeWindow = active; }
}
