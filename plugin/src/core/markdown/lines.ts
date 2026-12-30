export type Mark = '' | ' ' | 'x' | '*' | '!';
export type LineKind = 'p' | 'b' | 'n' | 'h1' | 'h2' | 'h3' | 'quote';

export interface Line {
  depth: number;
  kind: LineKind;
  mark: Mark;
  text: string;
  link: string;
  number: number;
}

export const MARK_ORDER: readonly Mark[] = ['', ' ', 'x', '*', '!'];

// Escaped list punctuation is syntax only at the start of a pasted paragraph.
export function taskTitle(text:string):string {
  return text.replace(/^\\([-+*#>])(?=\s)/,'$1').replace(/^(\d{1,9})\\([.)])(?=\s)/,'$1$2');
}

export function newLine(fields: Partial<Line> = {}): Line {
  return { depth: 0, kind: 'p', mark: '', text: '', link: '', number: 1, ...fields };
}

const trailingIssue = /(?:^|[ \t]+)\[\[(T-\d{4,})\]\][ \t]*$/;

export function lineIssue(line: Line): string | undefined {
  return line.link || trailingIssue.exec(line.text)?.[1];
}

export function adoptTaskLink(line: Line): boolean {
  if (!line.mark || line.link || !line.text.includes('[[T-')) return false;
  const link = trailingIssue.exec(line.text);
  if (!link) return false;
  line.link = link[1];
  line.text = line.text.slice(0, link.index);
  return true;
}

// A dotted calendar date at the start of a paragraph is not a list counter.
export const numberedDate = /^\d{4}\.\s+\d{1,2}\.\s+\d{1,2}(?:\.|\s|$)/;

export function parseLine(raw: string): Line {
  const indent = /^[ \t]*/.exec(raw)![0];
  let text = raw.slice(indent.length);
  const line = newLine({ depth: Math.floor(indent.replace(/\t/g, '  ').length / 2) });
  const heading = /^(#{1,3})(?:[ \t]+|$)/.exec(text);
  const list = /^([-*+]|\d{1,9}[.)])(?:[ \t]+|$)/.exec(text);
  if (text.startsWith('> ')) {
    line.kind = 'quote';
    text = text.slice(2);
  } else if (heading) {
    line.kind = ('h' + heading[1].length) as LineKind;
    text = text.slice(heading[0].length);
  } else if (list && !numberedDate.test(text)) {
    line.kind = /^\d/.test(list[1]) ? 'n' : 'b';
    if (line.kind === 'n') line.number = Number.parseInt(list[1], 10);
    text = text.slice(list[0].length);
    const mark = /^\[([ xX*!])\](?:[ \t]+|$)/.exec(text);
    if (mark) {
      line.mark = mark[1].toLowerCase() as Mark;
      text = text.slice(mark[0].length);
    }
  }
  // A single residual space is content, not another level of indentation.
  line.text = line.kind === 'p' && indent.replace(/\t/g,'  ').length % 2 ? ' ' + text : text;
  adoptTaskLink(line);
  return line;
}

export function standalonePresentation(raw: string): string | undefined {
  if (!raw.includes('[[')) return;
  const line = parseLine(raw);
  if (line.link || line.kind.startsWith('h')) return;
  return /^\[\[([^[\]\\|#\x00-\x1f]+\.pptx(?:#(?:\d+|id=\d+))?)\]\]$/i.exec(line.text.trim())?.[1];
}

export function buildLine(line: Line): string {
  const kind = line.mark && line.kind !== 'n' ? 'b' : line.kind;
  const prefix = kind === 'b' ? '- ' : kind === 'n' ? line.number + '. ' :
    kind === 'p' ? '' : kind === 'quote' ? '> ' : '#'.repeat(Number(kind.slice(1))) + ' ';
  const marker = line.mark ? '[' + line.mark + '] ' : '';
  const link = line.mark && line.link ? (line.text ? ' ' : '') + '[[' + line.link + ']]' : '';
  return '  '.repeat(line.depth) + prefix + marker + line.text + link;
}
