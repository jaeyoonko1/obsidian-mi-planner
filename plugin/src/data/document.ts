import type { RecordFields } from '../contract';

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
