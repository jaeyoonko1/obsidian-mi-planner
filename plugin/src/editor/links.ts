import { issueDate } from '../core/issueDate';
import { otherTitle, otherTitles } from '../data/vaultTitles';
import type { Context, Note } from '../contract';
import { matchQuality } from '../core/tocSlash';
import { safeHref } from '../core/markdown/sanitize';
import { canLaunch, localPath } from '../core/markdown/fileLink';
import { serializeInline, styledChars } from '../core/markdown/inline';

export interface LinkCandidate { target: string; label: string; folder?: string; presentation?: boolean }

export function completeLink(text: string, start: number, end: number, item: LinkCandidate) {
  const chars = styledChars(text);
  if (item.presentation && chars[start-1]?.ch === '!' && !chars[start-1].atom) start--;
  const link = styledChars((item.presentation ? '!' : '') + '[[' + item.target + ']]');
  return { text: serializeInline([...chars.slice(0,start), ...link, ...chars.slice(end)]), offset: start + link.length };
}

function notes(ctx: Context): Note[] { return [...ctx.data.notes.values()]; }

const normalize = (target: string) => target.replace(/\.md$/i, '').trim().normalize('NFC').toLowerCase();
function findNote(ctx: Context, target: string): Note | undefined {
  const value = normalize(target.split('#')[0]);
  return notes(ctx).find(note => [note.path, note.title, note.id, note.path.split('/').pop() || '']
    .some(key => normalize(key) === value));
}

const limit = 8;
const collator = new Intl.Collator('ko');

export function linkCandidates(ctx: Context, query: string, presentationsOnly = false): LinkCandidate[] {
  type Ranked = LinkCandidate & { rank: number; recent: number; quality: number };
  const results: Ranked[] = [];
  const slide = presentationsOnly ? /#([1-9]\d*)$/.exec(query) : null;
  if (slide) query = query.slice(0,slide.index);
  const words = normalize(query).split(/\s+/).filter(Boolean);
  function compare(a: Ranked | Pick<Ranked, 'rank' | 'recent'>, b: Ranked): number {
    return a.rank - b.rank || b.recent - a.recent ||
      ('quality' in a ? b.quality - a.quality || collator.compare(a.target, b.target) : 0);
  }
  function consider(path: string, target: string, label: string, rank: number, presentation = false): void {
    const info = ctx.data.linkInfo(path);
    if (!info || (results.length === limit && compare({ rank, recent: info.recent }, results[limit - 1]) > 0)) return;
    let quality = 0;
    for (const word of words) {
      if (!info.search.includes(word)) return;
      quality += matchQuality(info.title, word);
    }
    if (info.duplicate) target = path.replace(/\.md$/i, '');
    if (/[\[\]\\|\r\n]/.test(target)) return;
    // Keep only the visible choices, even when an empty query matches the whole vault.
    const folder = rank === 0 && !presentation ? path.slice(0,path.lastIndexOf('/')) : undefined;
    const match = { target, label, folder, rank, recent: info.recent, quality, presentation };
    let index = results.length;
    while (index > 0 && compare(match, results[index - 1]) < 0) index--;
    if (index === limit) return;
    results.splice(index, 0, match);
    if (results.length > limit) results.pop();
  }
  if (!presentationsOnly) {
    for (const issue of ctx.data.issues.values()) consider(issue.path, issue.id, issue.title, 2);
    for (const note of ctx.data.notes.values()) consider(note.path, note.title, note.title, 0);
    for (const [date, path] of ctx.data.journals) consider(path, path.replace(/\.md$/i, ''), date, 1);
  }
  if (ctx.officeEnabled !== false) {
    for (const path of ctx.data.presentationPaths?.() ?? []) {
      if (!path.includes('#')) consider(path,path,'PPT',0,true);
    }
  }
  if (presentationsOnly) return results.map(({target}) => ({
    target: target + (slide?.[0] ?? ''), presentation: true,
    label: slide ? '슬라이드 ' + slide[1] : '전체 · #번호로 슬라이드 선택',
  }));
  const choices:LinkCandidate[] = results.map(({ target, label, presentation, folder }) =>
    presentation ? { target, label, presentation } : folder ? { target, label, folder } : { target, label });
  for (const row of otherTitles(ctx.data,query,limit-choices.length,true))
    choices.push({target:row.path,label:row.title,folder:row.folder});
  return choices;
}

function journalDate(ctx: Context, target: string): string | undefined {
  const key = target.split('#')[0].replace(/\.md$/i, '');
  if (ctx.data.journals.has(key) && !findNote(ctx, key)) return key;
  const path = key + '.md';
  for (const [date, journal] of ctx.data.journals) if (journal === path) return date;
}

export function completionQuery(text: string, offset: number): { start: number; query: string } | null {
  const match = /\[\[([^[\]\r\n|]*)$/.exec(text.slice(0, offset));
  return match ? { start: match.index, query: match[1] } : null;
}

export async function openExternalLink(target: string, shell: typeof import('electron').shell): Promise<void> {
  const path = localPath(target);
  if (path) {
    if (!canLaunch(path)) {
      if (!shell.showItemInFolder) throw Error('탐색기에서 파일 위치를 확인하세요.');
      return shell.showItemInFolder(path);
    }
    const reason = await shell.openPath(path);
    if (reason) throw Error('파일을 열지 못했어요. 위치와 기본 앱을 확인하세요. ' + reason);
    return;
  }
  const url = safeHref(target);
  if (!url) throw new Error('지원하지 않는 링크예요. 주소를 확인하세요.');
  await shell.openExternal(url);
}

function linkedIssue(ctx:Context,target:string) {
  const path = target.split('#')[0].replace(/\.md$/i,'')+'.md';
  const id = ctx.data.documentIdAt?.(path);
  return ctx.data.issues.get(id ?? target);
}

export function followLink(ctx: Context, target: string): void {
  if (localPath(target)) return ctx.action('open-link',target);
  if (otherTitle(ctx.data,target)) return ctx.source(target);
  const exact = ctx.data.noteIdAt?.(target);
  if (exact) return void ctx.open('note',exact);
  if (ctx.data.tree?.files.has(target)) return ctx.openFile(target);
  const vaultPath = !/[\\:\x00-\x1f]/.test(target) && target.split('/').every(part=>part && !part.startsWith('.'));
  if (vaultPath && target.includes('#') && /\.[^./]+$/.test(target)) return ctx.openFile(target,true);
  const issue = linkedIssue(ctx,target);
  if (issue) {
    ctx.select({ issue: issue.id });
    ctx.open('inspector', issue.id);
  } else if (/^MI\/첨부\/[^/\\]+$/.test(target)) {
    void ctx.openFile(target);
  } else if (/^S-[0-9A-Z]{4,}$/.test(target)) {
    ctx.select({ step: target });
    ctx.open('inspector', target);
  } else if (safeHref(target)) {
    ctx.action('open-link', target);
  } else {
    const date = journalDate(ctx, target);
    if (date) return void ctx.open('day', date);
    const note = findNote(ctx, target);
    if (note) ctx.open('note', note.id);
    else if (vaultPath) ctx.openFile(target,true);
    else ctx.notify('링크 대상을 찾지 못했어요. 노트 이름을 확인하세요.');
  }
}

export function previewLink(ctx: Context, target: string): { title: string; detail: string } {
  if (ctx.data.tree?.files.has(target) && !ctx.data.noteIdAt?.(target))
    return {title:target.split('/').pop()!,detail:canLaunch(target) ? '파일 열기' : '탐색기에서 보기'};
  const outside = otherTitle(ctx.data,target);
  if (outside) return {title:outside.title,detail:'노트 · '+outside.path};
  const issue = linkedIssue(ctx,target);
  if (issue) return { title: issue.title, detail: [target, issue.due && '납기 ' + issueDate(issue.due,ctx.today,issue.status === 'done' ? 'done' : 'list')].filter(Boolean).join(' · ') };
  if (/^MI\/첨부\/[^/\\]+$/.test(target)) return {title:target.split('/').pop()!,detail:'첨부 파일'};
  const date = journalDate(ctx, target);
  if (date) return { title: date, detail: '일지 · ' + ctx.data.journals.get(date) };
  const note = findNote(ctx, target);
  if (note) return { title: note.title, detail: '노트 · ' + note.path };
  const path = localPath(target);
  if (path) return {title:path, detail:canLaunch(path) ? '기본 앱에서 열기' : '탐색기에서 보기'};
  if (safeHref(target) || /^S-/.test(target)) return { title: target, detail: '' };
  return { title: target, detail: '링크 대상을 찾지 못했어요.' };
}
