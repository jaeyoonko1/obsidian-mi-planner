import { addDays, isDateKey } from '../dates';
import { depth, subtreeEnd, type Line, type TaskLine } from './link';

export interface TaskTokens {
  title: string; requester?: string; due?: string; urgent?: boolean; product?: string; epic?: string;
}

export function parseTaskTokens(text: string, today: string): TaskTokens {
  const result: TaskTokens = { title: '' };
  const parts = text.trim().split(/\s+/).filter(part => {
    if (part.startsWith('@') && part.length > 1) result.requester = part.slice(1);
    else if (part.startsWith('제품:') && part.length > 3) result.product = part.slice(3);
    else if (part.startsWith('에픽:') && part.length > 3) result.epic = part.slice(3);
    else if (part === '!') result.urgent = true;
    else if (part === '~오늘') result.due = today;
    else if (part === '~내일') result.due = addDays(today, 1);
    else if (part === '~모레') result.due = addDays(today, 2);
    else {
      const match = /^~(\d{1,2})\/(\d{1,2})$/.exec(part);
      if (!match) return true;
      const date = `${today.slice(0, 4)}-${match[1].padStart(2, '0')}-${match[2].padStart(2, '0')}`;
      if (!isDateKey(date)) throw new Error('납기 날짜가 올바르지 않아요. 월과 일을 확인하세요.');
      result.due = date;
    }
    return false;
  });
  result.title = parts.join(' ');
  return result;
}

export function parentTask(lines: readonly Line[], tasks: Map<number, TaskLine>, line: number, indent: string, hasIssue: (id: string) => boolean): string {
  const childDepth = depth(indent);
  for (const [index, task] of [...tasks].reverse()) {
    if (index >= line || depth(task.indent) >= childDepth) continue;
    if (task.id && hasIssue(task.id) && subtreeEnd(lines, index, task.indent) > line) return task.id;
  }
  return '';
}
