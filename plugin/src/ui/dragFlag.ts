import type { Plugin } from 'obsidian';

export function installDragFlag(plugin: Plugin) {
  const workspace = plugin.app.workspace;
  const cleanups = new Set<() => void>();
  plugin.register(() => cleanups.forEach(cleanup => cleanup()));
  const bind = (win: Window) => {
    const doc = win.document;
    const abort = new AbortController();
    const capture = {capture:true, signal:abort.signal};
    const start = () => {
      if (!doc.body.classList.contains('mi-dragging')) doc.body.classList.add('mi-dragging');
    };
    const clear = () => {
      if (doc.body?.classList.contains('mi-dragging')) doc.body.classList.remove('mi-dragging');
    };
    for (const event of ['dragstart','dragenter','dragover']) doc.addEventListener(event,start,capture);
    // Replacing the source row mid-drag can swallow dragend.
    for (const event of ['drop','dragend','pointermove','pointerdown']) doc.addEventListener(event,clear,capture);
    const cleanup = () => { cleanups.delete(cleanup); abort.abort(); clear(); };
    cleanups.add(cleanup);
    win.addEventListener('unload',cleanup,{once:true, signal:abort.signal});
  };
  bind(workspace.containerEl.ownerDocument.defaultView!);
  plugin.registerEvent(workspace.on('window-open',(_,win)=>bind(win)));
}
