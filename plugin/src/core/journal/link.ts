import type { Issue } from '../../contract';
import { isDateKey } from '../dates';
import { blockEnd, physicalLines, segment } from '../markdown/blocks';
import { separateFrontmatter } from '../markdown/serialize';
import { markOf, type JournalMark } from '../model';

export interface Line { text: string; end: string }
export interface Document { header: string; lines: Line[]; end: string }
export interface TaskLine {
  indent: string; bullet: string; mark: JournalMark; title: string;
  id: string; trailing: string; afterMark?: string; beforeLink?: string;
}

export function journalPath(date: string): string {
  if (!isDateKey(date)) throw new Error('일지 날짜가 올바르지 않아요. 날짜를 확인하세요.');
  return `MI/일지/${date.slice(0, 4)}/${date}.md`;
}

export function journalDate(path: string): string {
  const date = /(?:^|\/)(\d{4}-\d{2}-\d{2})\.md$/.exec(path)?.[1];
  if (!date || path !== journalPath(date)) throw new Error('일지 경로를 확인하세요.');
  return date;
}

export function newJournal(date: string, end = '\n'): string {
  return ['---', 'mi_type: journal', `mi_id: jr/${date}`, '---', ''].join(end);
}

export function splitDocument(text: string): Document {
  const { header, body } = separateFrontmatter(text);
  const lines = physicalLines(body).map(({ src, eol }) => ({ text: src, end: eol }));
  return { header, lines, end: /\r\n|\n|\r/.exec(text)?.[0] ?? '\n' };
}

export function joinDocument(doc: Document): string {
  return doc.header + doc.lines.map(line => line.text + line.end).join('');
}

export function taskLines(lines: readonly Line[]): Map<number, TaskLine> {
  const tasks = new Map<number, TaskLine>();
  const { pre, blocks } = segment(lines.map(line => line.text + line.end).join(''));
  let position = physicalLines(pre).length;
  for (const block of blocks) {
    const source = physicalLines(block.src);
    if (block.kind === 'list') source.forEach(({ src }, offset) => {
      const row = /^([\t ]*)((?:[-+*]|\d{1,9}[.)])[\t ]+)\[([ xX*!])\]([\t ]+|$)(.*)$/.exec(src);
      if (!row) return;
      const [, indent, bullet, mark, afterMark, body] = row;
      const link = /(?:^|[\t ]+)\[\[(T-\d{4,})\]\]([\t ]*)$/.exec(body);
      const title = link ? body.slice(0, link.index).trim() : body.trim();
      tasks.set(position + offset, { indent, bullet, mark: `[${mark.toLowerCase()}]` as JournalMark, title, id: link?.[1] ?? '',
        afterMark, beforeLink: link?.[0].match(/^[\t ]+/)?.[0], trailing: link?.[2] ?? /[\t ]*$/.exec(body)![0] });
    });
    const contentLength = source.length || 1;
    position += contentLength + Math.max(0, physicalLines(block.gap).length - 1);
  }
  return tasks;
}

export function linkedText(task: TaskLine, issue: Pick<Issue, 'title' | 'status' | 'mark' | 'id'>): string {
  if (/[\r\n]/.test(issue.title)) throw Error('이슈 제목이 여러 줄이에요. 원문에서 한 줄로 고치세요.');
  const mark = markOf(issue);
  return `${task.indent}${task.bullet}${mark}${task.afterMark || ' '}${issue.title}${task.beforeLink || ' '}[[${issue.id}]]${task.trailing}`;
}

export function unlinkText(text: string): string {
  return text.replace(/[\t ]+\[\[T-\d{4,}\]\]([\t ]*)$/, '$1');
}

export function depth(indent: string): number {
  return indent.replace(/\t/g, '  ').length;
}

export function subtreeEnd(lines: readonly Line[], index: number, indent: string): number {
  let end = index + 1;
  let physical: ReturnType<typeof physicalLines> | undefined;
  for (let i = end; i < lines.length; i++) {
    const text = lines[i].text;
    if (!text.trim()) continue;
    if (depth(/^[\t ]*/.exec(text)![0]) <= depth(indent)) break;
    // Raw contents need not share the opening marker's indentation.
    if (/^[ \t]*(?:\x60{3,}|~{3,}|<(?:pre|script|style|textarea)\b)/i.test(text) || text.includes('<!--')) {
      physical ??= lines.map(line => ({ src: line.text, eol: line.end }));
      const block = blockEnd(physical, i);
      if (block.kind === 'code' || block.kind === 'comment' || block.kind === 'html') i = block.end;
    }
    end = i + 1;
  }
  return end;
}

export function appendLines(doc: Document, lines: readonly Line[]): void {
  if (!lines.length) return;
  const last = doc.lines[doc.lines.length - 1];
  if (last) {
    const body = doc.lines.map(line => line.text + line.end).join('');
    // Check whether the Markdown parser would absorb the new row into a raw block.
    const tail = segment(body + (last.end ? '' : doc.end) + '- [ ]').blocks.at(-1);
    if (tail?.kind === 'html' && segment(body + doc.end + doc.end + '- [ ]').blocks.at(-1)?.kind === 'list') {
      doc.lines.push({ text: '', end: doc.end });
    } else if (tail?.kind !== 'list') throw Error('일지 끝에 닫히지 않은 코드나 주석, HTML이 있어요. 원문을 확인하세요.');
  }
  if (last && !last.end) last.end = doc.end;
  if (!last && doc.header.length > 1 && !/[\r\n]$/.test(doc.header)) doc.header += doc.end;
  doc.lines.push(...lines.map((line, i) => ({ text: line.text, end: line.end || (i < lines.length - 1 ? doc.end : '') })));
}

export function issueLine(issue: Issue, end: string): Line {
  if (/[\r\n]/.test(issue.title)) throw Error('이슈 제목이 여러 줄이에요. 원문에서 한 줄로 고치세요.');
  return { text: `- ${markOf(issue)} ${issue.title} [[${issue.id}]]`, end };
}
