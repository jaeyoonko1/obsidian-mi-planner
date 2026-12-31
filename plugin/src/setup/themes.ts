import { archiveRoot } from '../data/backup';
import type { Vault } from 'obsidian';
import { todayInSeoul } from '../core/dates';
import { MI_THEMES, needsThemeCopy } from '../core/themes';

export async function installBundledThemes({ adapter, configDir }: Vault, pluginDir?: string): Promise<void> {
  if (!pluginDir) return;
  for (const name of Object.keys(MI_THEMES)) {
    const source = `${pluginDir}/themes/${name}`;
    const target = `${configDir}/themes/${name}`;
    try {
      if (!await adapter.exists(source)) continue;
      const manifest = await adapter.read(source + '/manifest.json');
      const hasManifest = await adapter.exists(target + '/manifest.json');
      const hasCss = await adapter.exists(target + '/theme.css');
      const installed = hasManifest ? JSON.parse(await adapter.read(target + '/manifest.json')) : undefined;
      if (!needsThemeCopy(JSON.parse(manifest), installed, hasCss)) continue;

      const css = await adapter.read(source + '/theme.css');
      if (!css.trim()) throw new Error('Empty bundled stylesheet');
      if (hasManifest || hasCss) {
        const backup = `${archiveRoot}/${todayInSeoul()}/theme-${Date.now()}/${name}`;
        await adapter.mkdir(backup);
        if (hasCss) await adapter.copy(target + '/theme.css', backup + '/theme.css');
        if (hasManifest) await adapter.copy(target + '/manifest.json', backup + '/manifest.json');
      }
      if (!await adapter.exists(target)) await adapter.mkdir(target);
      // Publish the version last so an interrupted update is retried on reload.
      await adapter.write(target + '/theme.css', css);
      await adapter.write(target + '/manifest.json', manifest);
    } catch (error) {
      console.warn('MI Planner could not install bundled theme', name, error);
    }
  }
}
