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

export function replaceFrontmatter(text: string, fields: RecordFields, yaml: Yaml): string {
  const { prefix, body } = splitDocument(text, yaml);
  const newline = (prefix || text).includes('\r\n') ? '\r\n' : '\n';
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
