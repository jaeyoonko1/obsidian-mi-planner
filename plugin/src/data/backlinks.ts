import type { App } from 'obsidian';
import type { Data } from '../contract';
import { addDays, todayInSeoul } from '../core/dates';

export function issueBacklinks(app: App, targetPath: string): string[] {
  return Object.entries(app.metadataCache.resolvedLinks)
    .filter(([source, targets]) =>
      source.startsWith('MI/') && !source.startsWith('MI/보관/') &&
      !source.split('/').some(part => part.startsWith('.')) && targets[targetPath] > 0)
    .map(([source]) => source).sort();
}

export async function stepBacklinks(data: Data, id: string, today = todayInSeoul()) {
  if (!/^S-[0-9A-HJKMNP-TV-Z]{6}$/.test(id)) return { issues: [], notes: [], journals: [] };
  const lowerBound = addDays(today, -59);
  const mention = new RegExp(`\\b${id}\\b`);
  const candidates = [...data.journals.entries()].filter(([day]) => day >= lowerBound && day <= today);
  const journals = await Promise.all(candidates.map(async ([, path]) =>
    mention.test(await data.read(path) ?? '') ? path : null));
  return {
    issues: [...data.issues.values()].filter(issue => issue.step === id),
    notes: [...data.notes.values()].filter(note => note.step === id),
    journals: journals.filter(path => path !== null).sort(),
  };
}
