import type { Issue } from '../../contract';
import { markOf } from '../model';
import { appendLines, issueLine, linkedText, subtreeEnd, taskLines, unlinkText, type Document, type Line, type TaskLine } from './link';

export function changedIssueFields(issue: Issue, before: TaskLine, after: TaskLine): Partial<Issue> {
  const fields: Partial<Issue> = {};
  if (after.title && before.title !== after.title) fields.title = after.title;
  if (before.mark !== after.mark) {
    if (after.mark === '[x]') fields.status = 'done';
    else {
      if (issue.status === 'done') fields.status = 'todo';
      fields.mark = after.mark === '[*]' ? 'star' : after.mark === '[!]' ? 'urgent' : '';
    }
  }
  return fields;
}

export function rewriteLinks(doc: Document, issue: Issue, unlink = false): void {
  for (const [index, row] of taskLines(doc.lines)) {
    if (row.id !== issue.id) continue;
    if (unlink) doc.lines[index].text = unlinkText(doc.lines[index].text);
    else if (row.title !== issue.title || row.mark !== markOf(issue)) doc.lines[index].text = linkedText(row, issue);
  }
}

export function takeLinks(doc: Document, issue: Issue, keepOnClear: boolean): Line[][] {
  const blocks: Line[][] = [];
  const matches = [...taskLines(doc.lines)].filter(([, row]) => row.id === issue.id);
  let offset = 0;
  let endOfRemoved = -1;
  for (const [original, row] of matches) {
    if (original < endOfRemoved) continue;
    const index = original - offset;
    const end = subtreeEnd(doc.lines, index, row.indent);
    if (keepOnClear && end > index + 1) {
      doc.lines[index].text = unlinkText(doc.lines[index].text);
      continue;
    }
    const block = doc.lines.splice(index, end - index);
    blocks.push(block.map(line => ({ ...line, text: line.text.startsWith(row.indent) ? line.text.slice(row.indent.length) : line.text })));
    offset += block.length;
    endOfRemoved = original + block.length;
  }
  return blocks;
}

export function addIssueLink(doc: Document, issue: Issue, blocks: readonly Line[][]): void {
  const links = [...taskLines(doc.lines).values()].some(row => row.id === issue.id);
  if (!links && !blocks.length) appendLines(doc, [issueLine(issue, doc.end)]);
  for (const block of blocks) appendLines(doc, block);
  rewriteLinks(doc, issue);
}
