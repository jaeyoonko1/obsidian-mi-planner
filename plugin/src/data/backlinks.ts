import type { App, LinkCache } from 'obsidian';
import type { Data, MentionText } from '../contract';
import { addDays, todayInSeoul } from '../core/dates';
import { styledChars } from '../core/markdown/inline';

const key = (target: string) => target.split('#')[0].replace(/\.md$/i, '').trim().normalize('NFC').toLowerCase();

/** Files that link to `targetPath`. A link by number, such as [[N-0001]], never resolves to a file, so it is matched by `id`. */
export function backlinks(app: App, targetPath: string, id = ''): string[] {
  const { resolvedLinks, unresolvedLinks = {} } = app.metadataCache;
  const found = new Set<string>();
  // This runs after every save, so test the links before anything that allocates.
  for (const source in resolvedLinks) if (resolvedLinks[source][targetPath] > 0) found.add(source);
  const start = id.toLowerCase();
  if (id) for (const source in unresolvedLinks) for (const link in unresolvedLinks[source]) {
    if (link.length >= id.length && link.slice(0, id.length).toLowerCase() === start && key(link) === start) found.add(source);
  }
  return [...found].filter(source => source !== targetPath && source.endsWith('.md') && !source.startsWith('MI/보관/') &&
    !source.split('/').some(part => part.startsWith('.'))).sort();
}

const lead = /^\s*(?:>\s*)*(?:#{1,6}\s+|[-*+]\s+(?:\[[^\]]\]\s+)?|\d+[.)]\s+)?/;

/** The first line of `source` that mentions the target, as plain text split around the link. */
export function mentionText(app: App, source: string, text: string, targetPath: string, id = ''): MentionText | undefined {
  const file = app.vault.getFileByPath(source);
  const cache = file && app.metadataCache.getFileCache(file);
  if (!cache) return;
  const links = ([...(cache.links ?? []), ...(cache.embeds ?? [])] as LinkCache[]).filter(({ link }) =>
    (!!id && key(link) === key(id)) || app.metadataCache.getFirstLinkpathDest(link.split('#')[0], source)?.path === targetPath)
    .sort((a, b) => a.position.start.offset - b.position.start.offset);
  if (!links.length) return;
  const { original, position } = links[0];
  // The cache can be older than the file for a moment after a write.
  let at = position.start.offset;
  if (text.slice(at, at + original.length) !== original) at = text.indexOf(original);
  if (at < 0) return;
  const head = text.slice(0, at);
  const start = Math.max(head.lastIndexOf('\n'), head.lastIndexOf('\r')) + 1;
  const length = text.slice(at).search(/[\r\n]/);
  const raw = text.slice(start, length < 0 ? undefined : at + length).replace(/<!--.*?-->/g, '').replace(lead, '');
  const table = /^\s*\|/.test(raw);
  const chars = styledChars(raw);
  const plain = (part: typeof chars) => {
    const value = part.map(c => c.ch).join('');
    return (table ? value.replace(/\s*\|\s*/g, ' ') : value).replace(/\s+/g, ' ');
  };
  const from = chars.findIndex(c => c.atom?.raw === original);
  const lines = new Set(links.map(item => item.position.start.line)).size;
  const line = head.split(/\r\n?|\n/).length;
  if (from < 0) return { before: plain(chars).trim(), label: '', find: '', after: '', line, lines };
  const atom = chars[from].atom;
  let to = from;
  while (chars[to]?.atom === atom) to++;
  const find = chars.slice(from, to).map(c => c.ch).join('');
  return { before: plain(chars.slice(0, from)).trimStart(), label: original.includes('|') ? find : find.split('/').pop()!.replace(/\.md$/i, ''),
    find, after: plain(chars.slice(to)).trimEnd(), line, lines };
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
