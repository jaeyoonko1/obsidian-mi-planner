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
  const header = /^\uFEFF?---[ \t]*(?:\r\n?|\n)([\s\S]*?)^(?:---|\.\.\.)[ \t]*(?:\r\n?|\n|$)/m.exec(text);
  if (!header || header.index !== 0) return { prefix: '', body: text, fields: {} };
  const value: unknown = yaml.parse(header[1].replace(/\r(?!\n)/g,'\n'));
  if (value != null && (typeof value !== 'object' || Array.isArray(value))) {
    throw new Error('파일 속성을 확인하세요.');
  }
  return { prefix: header[0], body: text.slice(header[0].length), fields: (value ?? {}) as RecordFields };
}

// Keep untouched flow values verbatim, including integers beyond JS number precision.
function patchFlow(source:string, before:RecordFields, fields:RecordFields, yaml:Yaml) {
  const changed = new Set([...Object.keys(before),...Object.keys(fields)]
    .filter(key=>!isDeepStrictEqual(before[key],fields[key])));
  const start = source.indexOf('{'), end = source.lastIndexOf('}');
  const parts:string[] = [];
  let depth=0, offset=start+1;
  for (const token of source.matchAll(/"(?:\\.|[^"\\])*"|'(?:''|[^'])*'|[{}\[\],]/g)) {
    const ch = token[0];
    if (ch==='{' || ch==='[') depth++;
    if (ch==='}' || ch===']') depth--;
    if (!(ch===',' && depth===1) && token.index!==end) continue;
    const part = source.slice(offset,token.index);
    offset = token.index!+1;
    const pair = /^(\s*(?:"([\w-]+)"|'([\w-]+)'|([\w-]+))\s*:\s*)([\s\S]*?)(\s*)$/.exec(part);
    const key = pair && (pair[2] ?? pair[3] ?? pair[4]);
    if (!pair || !key || !changed.delete(key)) {
      if (part.trim()) parts.push(part);
    } else if (Object.prototype.hasOwnProperty.call(fields,key)) {
      if (/(?:^|\s)#/.test(pair[5]) && !/^"(?:\\.|[^"\\])*"$/.test(pair[5])) throw unsafeHeader();
      parts.push(pair[1]+JSON.stringify(fields[key])+pair[6]);
    }
  }
  for (const key of changed) parts.push(JSON.stringify(key)+':'+JSON.stringify(fields[key]));
  const result = source.slice(0,start+1)+parts.join(',')+source.slice(end);
  if (!isDeepStrictEqual({...yaml.parse(result) as RecordFields},fields)) throw unsafeHeader();
  return result;
}

function unsafeHeader() { return Error('머리말을 안전하게 고칠 수 없어요. 원문에서 속성을 확인하세요.'); }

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
    for (const [i, block] of blocks.entries()) if (block.key !== undefined) {
      let names: string[] | undefined;
      while (!names) {
        try { names = Object.keys(yaml.parse(block.text) as RecordFields); }
        catch (error) {
          // A list in brackets can go on for several lines, down to a closing bracket at the margin.
          if (i + 1 >= blocks.length) throw error;
          block.text += blocks.splice(i + 1, 1)[0].text;
        }
      }
      if (names.length !== 1) return;
      block.key = names[0];
    }
    const write = (name: string) => yaml.stringify({ [name]: fields[name] }).trimEnd().replace(/\r?\n/g, newline) + newline;
    const seen = new Set(blocks.map(block => block.key));
    const kept = blocks.map(block => {
      if (block.key === undefined || block.key in fields && isDeepStrictEqual(before[block.key], fields[block.key])) return block.text;
      // A remark after a one-line value stays with its property.
      const remark = /^[^\n]*?:[ \t]*(?:"(?:\\.|[^"\\])*"|'(?:''|[^'])*'|[^\s#'"|>[{&*!][^\n]*?)?([ \t]+#[^\r\n]*)\r?\n\s*$/.exec(block.text)?.[1];
      const line = block.key in fields ? write(block.key) : '';
      if (remark && line.indexOf('\n') === line.length - 1) return line.slice(0, -newline.length) + remark + newline;
      return block.key in fields ? line + (/(?:\r?\n[ \t]*)*\r?\n$/.exec(block.text)?.[0].replace(/^\r?\n/, '') ?? '') : '';
    }).join('');
    const result = kept + Object.keys(fields).filter(name => !(name in before) && !seen.has(name)).map(write).join('');
    if (isDeepStrictEqual(yaml.parse(result) ?? {}, fields)) return result;
  } catch { /* Anchors and other rare YAML do not split into properties. */ }
  // Then touch only whole one-line values, and only when everything else still reads the same.
  let result = header;
  for (const name of new Set([...Object.keys(before), ...Object.keys(fields)])) {
    if (isDeepStrictEqual(before[name], fields[name]) && name in before === name in fields) continue;
    const text = name in fields ? yaml.stringify({ [name]: fields[name] }).trimEnd().replace(/\r?\n/g, newline) + newline : '';
    const line = new RegExp('^' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[ \\t]*:[^\\n]*\\n', 'm');
    result = name in before ? result.replace(line, () => text) : result + text;
  }
  try { if (isDeepStrictEqual(yaml.parse(result) ?? {}, fields)) return result; } catch { /* Refused below. */ }
}

export function replaceFrontmatter(text: string, next: RecordFields, yaml: Yaml): string {
  const { prefix, body, fields: before } = splitDocument(text, yaml);
  const fields = Object.fromEntries(Object.entries(next).filter(([, value]) => value !== undefined));
  const newline = (prefix || text).match(/\r\n?|\n/)?.[0] ?? '\n';
  if (prefix && newline === '\r') {
    const header = replaceFrontmatter(prefix.replace(/\r/g,'\n'),fields,yaml);
    return header.replace(/\n/g,'\r') + body;
  }
  if (!prefix && /^\uFEFF?---[ \t]*(?:\r\n?|\n|$)/.test(text)) throw unsafeHeader();
  if (prefix && isDeepStrictEqual(before, fields)) return text;
  const lines = /^([^\n]*\n)([\s\S]*?)(^(?:---|\.\.\.)[ \t]*(?:\r?\n|$))/m.exec(prefix);
  const patched = lines && (lines[2].trimStart().startsWith('{') ? patchFlow(lines[2], before, fields, yaml) :
    patchProperties(lines[2], before, fields, yaml, newline));
  if (lines && patched !== undefined) return lines[1] + patched + lines[3] + body;
  // Writing the whole header again would change values nobody touched.
  if (prefix) throw unsafeHeader();
  const formatted = yaml.stringify(fields).trimEnd().replace(/\r?\n/g, newline);
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : '';
  return `${bom}---${newline}${formatted}${newline}---${newline}${body.slice(bom.length)}`;
}

export const workspaceYaml = new WeakMap<Data['issues'] | Data['journals'], Yaml>();

export function workspaceParser(data: Data): Yaml {
  const yaml = workspaceYaml.get(data.issues) ?? workspaceYaml.get(data.journals);
  if (!yaml) throw new Error('이슈 속성을 읽을 수 없어요. 볼트를 다시 여세요.');
  return yaml;
}

export function readIssueHeader(data: Data, text: string): RecordFields {
  return splitDocument(text, workspaceParser(data)).fields;
}
