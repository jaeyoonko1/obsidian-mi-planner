import type { Issue } from '../contract';
import { physicalLines } from './markdown/blocks';
import { separateFrontmatter } from './markdown/serialize';
import { matchQuality } from './tocSlash';

export function parentId(value: string): string {
  return /^\[\[(T-\d{4,})\]\]$/.exec(value)?.[1] ?? value;
}

export function setNoteIssue(text: string, id: string): string {
  const { header, body } = separateFrontmatter(text);
  const lines = physicalLines(header);
  const invalid = () => Error('노트 속성을 확인한 뒤 다시 연결하세요.');
  if (lines.length < 2 || (id && !/^T-\d{4,}$/.test(id))) throw invalid();
  const key = /^(?:mi_issue|"mi_issue"|'mi_issue')[ \t]*:/;
  const at = lines.findIndex(line => key.test(line.src));
  if (at < 0) {
    if (!id) return text;
    lines.splice(-1,0,{src:'mi_issue: "' + id + '"',eol:lines[0].eol});
  } else {
    const rest = lines.slice(at + 1);
    const next = rest.find(line => !/^\s*(?:#|$)/.test(line.src));
    if (rest.some(line => key.test(line.src)) || (next && /^\s/.test(next.src))) throw invalid();
    const line = lines[at];
    const prefix = line.src.match(key)![0];
    const value = /^(?:([ \t]*)(?:"[^"]*"|'[^']*'|\[\[T-\d{4,}\]\]|T-\d{4,}))?([ \t]*(?:#.*)?)$/.exec(line.src.slice(prefix.length));
    if (!value) throw invalid();
    if (id) line.src = prefix + (value[1] || ' ') + '"' + id + '"' + value[2];
    else if (value[2].includes('#')) line.src = value[2].trimStart();
    else lines.splice(at,1);
  }
  return lines.map(line => line.src + line.eol).join('') + body;
}

export function issueIdsIn(text: string): string[] {
  return [...new Set(separateFrontmatter(text).body.match(/\bT-\d{4,}\b/g))];
}

export interface IssueChoice {
  kind: 'new' | 'issue'; title: string; issue?: Issue; group?: string; disabled?: boolean; error?: string;
  fields?: Partial<Issue>;
}

const compact = (text: string) => text.replace(/\s+/g,'').normalize('NFC').toLowerCase();

export function issueChoices(input: { issues: ReadonlyMap<string, Issue>; recent: readonly string[]; mentioned: readonly string[];
  query: string; title: string; exclude?: string }, parse?: (text:string)=>Partial<Issue>): { choices: IssueChoice[]; active: number } {
  const { issues, recent, mentioned, query } = input;
  const exclude = parentId(input.exclude ?? '');
  const raw = query.trim();
  const fresh: IssueChoice = {kind:'new',title:raw || input.title};
  try {
    fresh.fields = raw && parse ? parse(raw) : {title:fresh.title};
    fresh.title = fresh.fields.title ?? '';
    fresh.disabled = !fresh.title.trim();
  } catch (error) {
    fresh.disabled = true;
    fresh.error = error instanceof Error ? error.message : '제목과 날짜를 확인하세요.';
  }
  const choices: IssueChoice[] = [fresh];
  const word = raw && compact(fresh.title);
  if (!word) {
    const used = new Set([exclude]);
    function add(ids: readonly string[], group: string, limit: number) {
      for (const id of ids) {
        const issue = issues.get(id);
        if (!issue || used.has(id)) continue;
        used.add(id);
        choices.push({kind:'issue',title:issue.title,issue,group});
        if (--limit === 0) break;
      }
    }
    add(mentioned,'이 글에 적은 이슈',3);
    add(recent,'최근 이슈',4);
    return {choices,active:0};
  }
  const matches = [];
  for (const issue of issues.values()) {
    if (issue.id === exclude) continue;
    const name = compact(issue.title);
    const quality = Math.max(matchQuality(name,word),matchQuality(issue.id.toLowerCase()+name,word));
    if (!quality) continue;
    const rank = recent.indexOf(issue.id);
    matches.push({issue,quality,rank:rank < 0 ? Infinity : rank});
  }
  matches.sort((a,b) => Number(a.issue.status === 'done') - Number(b.issue.status === 'done') ||
    b.quality - a.quality || a.rank - b.rank);
  for (const {issue} of matches.slice(0,5)) choices.push({kind:'issue',title:issue.title,issue,group:'있는 이슈'});
  return {choices,active:matches.length ? 1 : 0};
}
