import type { Issue } from '../../contract';
import { markOf } from '../model';
import { appendLines, issueLine, linkedText, subtreeEnd, taskLines, unlinkText, type Document, type Line, type TaskLine } from './link';

export function changedIssueFields(issue: Issue, before: TaskLine, after: TaskLine): Partial<Issue> {
  const fields: Partial<Issue> = {};
  if (before.title === issue.title && after.title && before.title !== after.title) fields.title = after.title;
  if (before.mark !== after.mark) {
    if (after.mark === '[x]') fields.status = 'done';
    else {
      if (issue.status === 'done') fields.status = 'todo';
      fields.mark = after.mark === '[*]' ? 'star' : after.mark === '[!]' ? 'urgent' : '';
    }
  }
  return fields;
}

export function syncLinkedLine(line: Line, row: TaskLine, issue: Issue, previousTitle: string): void {
  if (row.title === previousTitle && row.title !== issue.title) {
    line.text = linkedText(row, issue);
  } else if (row.mark !== markOf(issue)) {
    // Preserve authored text, including the spacing around it and the link.
    const offset = row.indent.length + row.bullet.length;
    line.text = line.text.slice(0, offset) + markOf(issue) + line.text.slice(offset + row.mark.length);
  }
}

export function rewriteLinks(doc: Document, issue: Issue, previousTitle = issue.title, unlink = false): number {
  let titles = 0;
  for (const [index, row] of taskLines(doc.lines)) {
    if (row.id !== issue.id) continue;
    if (unlink) doc.lines[index].text = unlinkText(doc.lines[index].text);
    else {
      if (row.title === previousTitle && row.title !== issue.title) titles++;
      syncLinkedLine(doc.lines[index], row, issue, previousTitle);
    }
  }
  return titles;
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
    if (keepOnClear && (end > index + 1 || row.title !== issue.title)) {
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
  let linked = [...taskLines(doc.lines).values()].some(row => row.id === issue.id);
  if (!linked && !blocks.length) appendLines(doc, [issueLine(issue, doc.end)]);
  for (const block of blocks) {
    if (linked) {
      // Returning to a day with a backlink must not duplicate it or discard a note or subtree.
      if (block.length === 1 && taskLines(block).get(0)?.title === issue.title) continue;
      block[0].text = unlinkText(block[0].text);
    }
    appendLines(doc, block);
    linked = true;
  }
  rewriteLinks(doc, issue);
}
