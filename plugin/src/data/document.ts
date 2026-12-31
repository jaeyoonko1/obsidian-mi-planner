import { isDeepStrictEqual } from 'node:util';
import type { Data, RecordFields } from '../contract';

export function propertyLocation(text:string, field?:'mi_id', markedLine?:number):string {
  const lines = text.split(/\r\n?|\n/);
  if (!/^\uFEFF?---[ \t]*$/.test(lines[0])) return '머리말';
  const end = lines.findIndex((line,i)=>i>0 && /^(?:---|\.\.\.)[ \t]*$/.test(line));
  if (end<2) return '머리말';
  const properties = lines.slice(1,end);
  const index = field ? properties.findIndex(line=>/^mi_id\s*:/.test(line)) : markedLine;
  // A YAML parser can point to EOF or the next key when a flow value isn't closed.
  if (index !== undefined && index>=0 && index<properties.length &&
      (field || !properties.slice(0,index).some(line=>/:\s*[\[{][^\]}]*$/.test(line)))) return (index+2)+'행';
  return end===2 ? '2행' : '2~'+end+'행';
}

export type Yaml = { parse(text: string): unknown; stringify(fields: RecordFields): string };

export function splitDocument(text: string, yaml: Yaml): { prefix: string; body: string; fields: RecordFields } {
  const header = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/m.exec(text);
  if (!header || header.index !== 0) return { prefix: '', body: text, fields: {} };
  const value: unknown = yaml.parse(header[1]);
  if (value != null && (typeof value !== 'object' || Array.isArray(value))) {
    throw new Error('파일 속성을 확인하세요.');
  }
  return { prefix: header[0], body: text.slice(header[0].length), fields: (value ?? {}) as RecordFields };
}

/** Rewrite only the properties that changed. Writing the rest back would turn 00123 into 123 and drop comments. */
function patchProperties(header: string, before: RecordFields, fields: RecordFields, yaml: Yaml, newline: string): string | undefined {
  const key = /^(?:"[^"]*"|'[^']*'|[^\s#'"[\]{}&*!|>%@`-][^#]*?|-[^\s#][^#]*?)\s*:(?:\s|$)/;
  const blocks: { key?: string; text: string }[] = [];
  let open = false;
  for (const line of header.match(/[^\n]*\n|[^\n]+$/g) ?? []) {
    const starts = key.test(line);
    // Nested values are indented. A list may also start at the margin.
    if (!starts && open && (/^(?:[ \t]+\S|-\s)/.test(line) || !line.trim())) blocks[blocks.length - 1].text += line;
    else blocks.push({ text: line, key: starts ? '' : undefined });
    open = starts || open && !/^#/.test(line);
  }
  try {
    for (const block of blocks) if (block.key !== undefined) {
      const names = Object.keys(yaml.parse(block.text) as RecordFields);
      if (names.length !== 1) return;
      block.key = names[0];
    }
    const write = (name: string) => yaml.stringify({ [name]: fields[name] }).trimEnd().replace(/\r?\n/g, newline) + newline;
    const seen = new Set(blocks.map(block => block.key));
    const kept = blocks.map(block => {
      if (block.key === undefined || block.key in fields && isDeepStrictEqual(before[block.key], fields[block.key])) return block.text;
      return block.key in fields ? write(block.key) + (/(?:\r?\n[ \t]*)*\r?\n$/.exec(block.text)?.[0].replace(/^\r?\n/, '') ?? '') : '';
    }).join('');
    const result = kept + Object.keys(fields).filter(name => !seen.has(name)).map(write).join('');
    if (isDeepStrictEqual(yaml.parse(result) ?? {}, fields)) return result;
  } catch { /* Anchors and other rare YAML need the whole header. */ }
}

export function replaceFrontmatter(text: string, next: RecordFields, yaml: Yaml): string {
  const { prefix, body, fields: before } = splitDocument(text, yaml);
  const fields = Object.fromEntries(Object.entries(next).filter(([, value]) => value !== undefined));
  const newline = (prefix || text).includes('\r\n') ? '\r\n' : '\n';
  const lines = /^([^\n]*\n)([\s\S]*?)(^(?:---|\.\.\.)[ \t]*(?:\r?\n|$))/m.exec(prefix);
  const patched = lines && patchProperties(lines[2], before, fields, yaml, newline);
  if (lines && patched !== undefined) return lines[1] + patched + lines[3] + body;
  const formatted = yaml.stringify(fields).trimEnd().replace(/\r?\n/g, newline);
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : '';
  return `${bom}---${newline}${formatted}${newline}---${newline}${prefix ? body : body.slice(bom.length)}`;
}

export const workspaceYaml = new WeakMap<Data['issues'], Yaml>();

export function workspaceParser(data: Data): Yaml {
  const yaml = workspaceYaml.get(data.issues);
  if (!yaml) throw new Error('이슈 속성을 읽을 수 없어요. 볼트를 다시 여세요.');
  return yaml;
}

export function readIssueHeader(data: Data, text: string): RecordFields {
  return splitDocument(text, workspaceParser(data)).fields;
}
