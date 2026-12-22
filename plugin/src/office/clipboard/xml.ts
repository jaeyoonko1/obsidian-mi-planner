// Keep raw tags, comments, CDATA and text. Only edited names and attributes are serialized anew.
export type Child = Xml | string;
export interface Xml { name: string; open: string; children: Child[]; close: string }
export const elements = (node: Xml) => node.children.filter((c): c is Xml => typeof c !== 'string');
export const local = (node: Xml) => node.name.slice(node.name.indexOf(':') + 1);
export const child = (node: Xml, name: string) => elements(node).find(c => local(c) === name);
export const render = (node: Child): string => typeof node === 'string' ? node :
  node.open + node.children.map(render).join('') + node.close;

export function* walk(node: Xml): Generator<Xml> {
  yield node;
  for (const c of elements(node)) yield* walk(c);
}

export function rename(node: Xml, name: string): void {
  node.open = '<' + name + node.open.slice(1 + node.name.length);
  if (node.close) node.close = '</' + name + '>';
  node.name = name;
}

export function escape(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function unescape(value: string): string {
  const predefined: Record<string, string> = { amp: '&', quot: '"', lt: '<', gt: '>', apos: "'" };
  return value.replace(/&(amp|quot|lt|gt|apos|#x[\da-fA-F]+|#\d+);/g, (_, ref: string) => {
    if (ref[0] !== '#') return predefined[ref];
    const code = ref[1] === 'x' ? parseInt(ref.slice(2), 16) : Number(ref.slice(1));
    if (code > 0x10ffff) malformed();
    return String.fromCodePoint(code);
  });
}

export function attrs(node: Xml): Record<string, string> {
  const result = Object.create(null);
  for (const m of node.open.matchAll(/\s+([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    result[m[1]] = unescape(m[2] ?? m[3]);
  }
  return result;
}

function malformed(): never {
  throw new Error('클립보드 XML 구조가 잘못되었습니다. 원본을 다시 복사하세요.');
}

export function parse(xml: string): Xml {
  const root: Xml = { name: '', open: '', close: '', children: [] };
  const stack = [root];
  const token = /[^<]+|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([\w:.-]+)(?:[^<>"']|"[^"]*"|'[^']*')*>/gy;
  for (let i = 0; i < xml.length;) {
    const m = token.exec(xml);
    if (!m) malformed(); // Includes DTDs and entity declarations.
    i = token.lastIndex;
    const parent = stack[stack.length - 1];
    if (!m[2]) {
      if (parent === root && m[0].trim() && !m[0].startsWith('<')) malformed();
      parent.children.push(m[0]);
    } else if (m[1]) {
      if (parent.name !== m[2]) malformed();
      parent.close = m[0];
      stack.pop();
    } else {
      const node: Xml = { name: m[2], open: m[0], children: [], close: '' };
      parent.children.push(node);
      if (!m[0].endsWith('/>')) stack.push(node);
      if (stack.length > 256) malformed();
    }
  }
  if (stack.length !== 1 || elements(root).length !== 1) malformed();
  return elements(root)[0];
}
