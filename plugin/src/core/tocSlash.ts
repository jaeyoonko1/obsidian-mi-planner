import { plainText } from './markdown/inline';
import type { CommandMode } from './commandOrder';
import type { Row } from './markdown/serialize';

export interface Heading { id: number; level: number; text: string }

export function headingsOf(rows: readonly Row[]): Heading[] {
  const result: Heading[] = [];
  for (const row of rows) {
    if (row.type !== 'line' || !row.kind.startsWith('h')) continue;
    const text = plainText(row.text).trim();
    if (text) result.push({id:row.id, level:Number(row.kind[1]), text});
  }
  return result;
}

export const tocSource = (eol: string) => ['```mi-toc', '', '```'].join(eol);
export function isToc(row: Row): boolean {
  return row.type === 'raw' && row.block?.kind === 'code' &&
    /^ {0,3}```mi-toc[ \t]*(?:\r\n?|\n)\s*```[ \t]*$/.test(row.src);
}

export function slashQuery(text: string, offset: number, context: 'line' | 'table' | 'code' = 'line') {
  if (context !== 'line') return null;
  const match = /(?:^|\s)\/([^/\r\n]*)$/.exec(text.slice(0,offset));
  if (!match || /^\s/.test(match[1])) return null;
  return {start:offset - match[1].length - 1, query:match[1]};
}

const commands = [
  ['h1','제목','제목 1','H1','heading 1 h1'],
  ['h2','제목','제목 2','H2','heading 2 h2'],
  ['h3','제목','제목 3','H3','heading 3 h3'],
  ['bullet','목록','글머리 목록','•','bullet list'],
  ['number','목록','번호 목록','1.','numbered list'],
  ['check','목록','할 일 체크박스','☐','todo check checkbox task','[ ]'],
  ['table','블록','표','▦','table','일반 표'],
  ['excel','블록','Excel 표','▦','엑셀 excel sheet','수식 · 서식'],
  ['code','블록','코드 블록','</>','code block'],
  ['quote','블록','인용','❝','quote'],
  ['rule','블록','구분선','―','divider hr line'],
  ['fold','블록','접히는 영역','▸','fold toggle expand'],
  ['math','블록','수식','∑','math latex equation formula','$'],
  ['toc','블록','목차','☷','toc contents'],
  ['image','링크','이미지','▧','image picture'],
  ['ppt','링크','PPT','▣','pptx powerpoint 파워포인트 슬라이드','파일명 또는 파일명#2'],
  ['link','링크','링크','↗','link'],
  ['note','링크','노트 링크','[[','note wiki','[['],
  ['issue','링크','이슈 링크','T','issue','T-'],
  ['date','기타','오늘 날짜','◷','today date'],
] as const;
export type SlashId = typeof commands[number][0];
export const slashIds = commands.map(([id])=>id);
export type SlashCommand = ReturnType<typeof slashMatches>[number];

export function commandHistory(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter(id => typeof id === 'string'))].slice(0,20) : [];
}
export function rememberCommand(id: SlashId, previous: unknown): string[] {
  return commandHistory([id,...commandHistory(previous)]);
}

export function matchQuality(title: string, word: string): number {
  if (title.startsWith(word)) return 3;
  let quality = 0;
  for (let i = title.indexOf(word); i >= 0; i = title.indexOf(word, i + 1)) {
    if (/[\s\p{P}]/u.test(title[i - 1])) return 2;
    quality = 1;
  }
  return quality;
}

export function slashMatches(query: string, order: readonly string[], mode:CommandMode = 'frequency') {
  const word = query.normalize('NFC').toLowerCase();
  return commands.map(([id,group,label,icon,aliases,hint]) => {
    const quality = label===word || label.replace(/ /g,'')===word ? 4 :
      Math.max(matchQuality(label,word), matchQuality(label.replace(/ /g,''),word),
      ...aliases.split(' ').map(alias => matchQuality(alias,word)), matchQuality(aliases,word));
    const rank = order.indexOf(id);
    return {id, group:!word && rank >= 0 ? (mode==='recent' ? '최근' : '자주 쓴 명령') : group, label, icon, hint, quality, rank:rank < 0 ? Infinity : rank};
  }).filter(item => item.quality).sort((a,b) => b.quality - a.quality || a.rank - b.rank);
}
