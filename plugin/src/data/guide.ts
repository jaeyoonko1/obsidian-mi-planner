import type { App, Component } from 'obsidian';
import type { Data } from '../contract';
import { DEFINITIONS_PATH, type Definitions } from '../core/structure/definitions';
import { GUIDE, SCHEMA, updateGuide, vaultSchema } from '../core/vaultGuide';

export async function maintainGuide(app: App, data: Data, scope: Component, report: (error: unknown) => void) {
  let stopped = false, previous: string | null | undefined;
  const adapter = app.vault.adapter;
  let queue = Promise.resolve();
  const refresh = () => queue = queue.then(async () => {
    if (stopped) return;
    const raw = await data.read(DEFINITIONS_PATH);
    if (raw === previous) return;
    const defs: Definitions = raw === null ? {} : JSON.parse(raw);
    const schema = JSON.stringify(vaultSchema(defs));
    if (!(await adapter.exists('MI'))) await app.vault.createFolder('MI');
    if (!(await adapter.exists('MI/.mi'))) await adapter.mkdir('MI/.mi');
    const removed = data.state<string[]>('removedSampleHelpers',[]);
    const existing = await data.read(SCHEMA);
    if (existing === null) {
      if (!removed.includes(SCHEMA)) await adapter.write(SCHEMA, schema);
    }
    else if (existing !== schema) await adapter.process(SCHEMA, () => schema);
    const file = app.vault.getFileByPath(GUIDE);
    if (file) {
      const current = await app.vault.read(file);
      if (updateGuide(current, defs) !== current) await app.vault.process(file, text => updateGuide(text, defs));
    } else if (!removed.includes(GUIDE) && !(await adapter.exists(GUIDE))) {
      await app.vault.create(GUIDE, updateGuide(null, defs));
    }
    previous = raw;
  }).catch(report);
  scope.register(() => { stopped = true; });
  const changed = () => { void refresh(); };
  scope.register(data.subscribe(path => { if (path === DEFINITIONS_PATH) changed(); }));
  // Obsidian does not surface external edits under hidden directories as TFile events.
  scope.registerInterval(window.setInterval(changed, 2500));
  await refresh();
}
