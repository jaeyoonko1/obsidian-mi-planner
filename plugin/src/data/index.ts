import { parseYaml, stringifyYaml, type App, type Plugin } from 'obsidian';
import { miNotice } from '../ui/notice';
import type { Data } from '../contract';
import { createWorkspaceData } from './workspace';

export { issueBacklinks, stepBacklinks } from './backlinks';
export { Conflict } from './conflict';
export { loadRows, loadFilters, saveFilters } from './issueQuery';
export { searchIndex } from './workspace';

export async function createData(app: App, plugin: Plugin): Promise<Data> {
  return createWorkspaceData(app, plugin, { parse: parseYaml, stringify: stringifyYaml }, message => { miNotice(message); });
}
