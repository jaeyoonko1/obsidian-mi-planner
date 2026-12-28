import type { Plugin } from 'obsidian';

/** Mirrors the theme's --mi-aurora flag as a class on every window, so CSS needs no container query. */
export function watchTheme(plugin: Plugin): void {
  const { workspace } = plugin.app;
  const main = workspace.containerEl.ownerDocument;
  const documents = new Set([main]);
  const paint = () => {
    const aurora = getComputedStyle(main.body).getPropertyValue('--mi-aurora').trim() === '1';
    for (const doc of documents) doc.documentElement.classList.toggle('mi-aurora', aurora);
  };
  workspace.iterateAllLeaves(leaf => { documents.add(leaf.view.containerEl.ownerDocument); });
  plugin.registerEvent(workspace.on('window-open', (_, win) => { documents.add(win.document); paint(); }));
  plugin.registerEvent(workspace.on('window-close', (_, win) => { documents.delete(win.document); }));
  plugin.registerEvent(workspace.on('css-change', paint));
  plugin.register(() => { for (const doc of documents) doc.documentElement.classList.remove('mi-aurora'); });
  paint();
}
