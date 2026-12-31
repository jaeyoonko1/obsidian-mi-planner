import { normalizeLabels } from '../model';
import { addDays, isDateKey } from '../dates';
import { depth, subtreeEnd, type Line, type TaskLine } from './link';

export interface TaskTokens {
  title: string; labels?: string[]; requester?: string; due?: string; urgent?: boolean; product?: string; epic?: string;
}

// Keep each code span or link together, including whitespace in labels and destinations.
// Use offsets into the original so no placeholder or spacing change reaches the title.
function taskWords(text: string): string[] {
  const grouped = text.replace(/<code\b[^>]*>[^\n]*?<\/code>|(\x60+)[^\n]*?\1|\[\[[^\]\n]*\]\]|\[[^\[\]\n]*\](?:\([^\n)]*\)|\[[^\]\n]*\])/gi,
    span => span.replace(/\s/g, '_'));
  return Array.from(grouped.matchAll(/\s*\S+/g), match => text.slice(match.index!, match.index! + match[0].length));
}

export function promotionNotice(dates: readonly string[]): string | undefined {
  if (!dates.length) return;
  const labels = [...new Set(dates)].map(due => {
    const date = new Date(due + 'T00:00:00Z');
    return (date.getUTCMonth()+1) + '/' + date.getUTCDate() + '(' + '일월화수목금토'[date.getUTCDay()] + ')';
  });
  return '납기 ' + labels.join(', ') + '로 넣었어요';
}

export function parseTaskTokens(text: string, today: string): TaskTokens {
  const result: TaskTokens = { title: '' };
  const words = taskWords(text.trim());
  // Only one of these fits in an issue. The last one counts and the others stay in the title.
  const later = (index: number, mark: RegExp) => words.some((word, i) => i > index && mark.test(word.trimStart()));
  let consumed = -1, past = false;
  const parts = words.filter((word, index) => {
    const raw = word.trimStart();
    if (index <= consumed) return past;
    if (/^(다음|이번|지난)(주)?$/.test(raw)) {
      const end = index + (words[index + 1]?.trim() === '주' ? 2 : 1);
      const day = /^([월화수목금토일])요일까지$/.exec(words[end]?.trim() ?? '');
      if (day && (raw.endsWith('주') || end === index + 2 || raw === '지난')) {
        consumed = end;
        past = raw.startsWith('지난');
        if (past) return true;
        const mondayOffset = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7;
        result.due = addDays(today, (raw.startsWith('다음') ? 7 : 0) + '월화수목금토일'.indexOf(day[1]) - mondayOffset);
        return false;
      }
    }
    const deadline = /^(오늘|내일|모레|[일월화수목금토]요일|\d{1,2}\/\d{1,2})까지$/.exec(raw);
    const part = deadline ? '~' + deadline[1].replace(/요일$/, '') : raw;
    if ([/^@./, /^제품:./, /^에픽:./].some(mark => mark.test(part) && later(index, mark))) return true;
    if (part.startsWith('@') && part.length > 1) result.requester = part.slice(1);
    else if (part.startsWith('제품:') && part.length > 3) result.product = part.slice(3);
    else if (part.startsWith('에픽:') && part.length > 3) result.epic = part.slice(3);
    else if (/^#[\p{L}_][\p{L}\p{N}_/-]*$/u.test(part)) (result.labels ??= []).push(part.slice(1));
    else if (/^~[일월화수목금토]$/.test(part)) {
      const weekday = new Date(today + 'T00:00:00Z').getUTCDay();
      result.due = addDays(today, ('일월화수목금토'.indexOf(part[1]) - weekday + 7) % 7);
    }
    else if (part === '!') result.urgent = true;
    else if (part === '~오늘') result.due = today;
    else if (part === '~내일') result.due = addDays(today, 1);
    else if (part === '~모레') result.due = addDays(today, 2);
    else {
      const match = /^~(\d{1,2})\/(\d{1,2})$/.exec(part);
      if (!match) return true;
      // Without a year the nearest date is meant: 1/6 written in late December is next year.
      const year = Number(today.slice(0, 4));
      const suffix = '-' + match[1].padStart(2, '0') + '-' + match[2].padStart(2, '0');
      // Leap days can be eight years apart across a non-leap century.
      const offsets = suffix === '-02-29' ? [0, 1, -1, 2, -2, 3, -3, 4, -4] : [0, 1, -1];
      const dates = offsets.map(offset => String(year + offset).padStart(4, '0') + suffix).filter(isDateKey);
      if (!dates.length) throw new Error('납기 날짜가 올바르지 않아요. 월과 일을 확인하세요.');
      const distance = (date: string) => Math.abs(Date.parse(date) - Date.parse(today));
      result.due = dates.reduce((best, date) => distance(date) < distance(best) ? date : best);
    }
    return false;
  });
  if (result.labels) result.labels = normalizeLabels(result.labels);
  result.title = parts.join('').trim();
  return result;
}

export function taskPreview(text:string, today:string):string {
  try {
    const t = parseTaskTokens(text,today);
    const bad = taskWords(t.title).map(word => word.trimStart()).find(part => /^~./.test(part));
    if (bad) return bad + ' 날짜를 읽지 못했어요. ~금이나 ~12/30처럼 적어 주세요';
    const date = t.due && new Date(t.due+'T00:00:00Z');
    return [date && `${date.getUTCMonth()+1}월 ${date.getUTCDate()}일 ${'일월화수목금토'[date.getUTCDay()]}요일`,
      t.requester && t.requester + ' 요청', t.product && '제품 ' + t.product, t.epic && '에픽 ' + t.epic,
      t.urgent && '긴급', t.labels?.map(label=>'#'+label).join(' ')].filter(Boolean).join(', ');
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes('날짜')) throw error;
    return '날짜를 읽지 못했어요. ~금이나 ~12/30처럼 적어 주세요';
  }
}

export function parentTask(lines: readonly Line[], tasks: Map<number, TaskLine>, line: number, indent: string, hasIssue: (id: string) => boolean): string {
  const childDepth = depth(indent);
  for (const [index, task] of [...tasks].reverse()) {
    if (index >= line || depth(task.indent) >= childDepth) continue;
    if (task.id && hasIssue(task.id) && subtreeEnd(lines, index, task.indent) > line) return task.id;
  }
  return '';
}
