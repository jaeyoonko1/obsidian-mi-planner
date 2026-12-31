import { safeHref, safeImagePath } from './sanitize';

export type ImageWidth = number | 'orig' | null;
export interface EditorImage { path: string; alt: string; width: ImageWidth }
export const clampWidth = (width: number) => Math.max(60,Math.min(2400,Math.round(width)));

const wiki = /^!\[\[([^|\]\r\n]+)(?:\|(\d{1,4}|orig))?\]\]/;
const markdown = /^!\[([^\]\r\n]*)\]\([ \t]*(?:<([^>\r\n]+)>|((?:[^()\s<>]|\([^()\s]*\))+))(?:[ \t]+(?:"[^"\r\n]*"|'[^'\r\n]*'|\([^()\r\n]*\)))?[ \t]*\)(?:\{(?:width=(\d{1,4})|size=(small|orig))\})?/;

export function imageToken(text:string) {
  const w = wiki.exec(text);
  const md = w ? null : markdown.exec(text);
  if (!w && !md) return;
  const raw = w ? w[0] : md![0];
  const target = w ? w[1] : md![2] || md![3];
  if (safeHref(target)) return {raw,href:target};
  let path = target;
  try { path = decodeURIComponent(path); } catch { /* Literal percent in a vault filename. */ }
  if (!safeImagePath(path.replace(/^(?:\.\.?\/)+/,''))) return;
  const width = w ? w[2] : md![4] || md![5];
  const image:EditorImage = {path,alt:md && md[1] || path.split('/').pop()!,
    width:width === 'orig' ? 'orig' : width === 'small' ? 240 : width ? clampWidth(Number(width)) : null};
  return {raw,image};
}

export function parseImage(text:string): EditorImage | null {
  const token = imageToken(text);
  return token?.image && token.raw.length === text.trimEnd().length ? token.image : null;
}

export function imagePaths(path:string, note:string, wiki:boolean): string[] {
  if (path.startsWith('MI/')) return safeImagePath(path) ? [path] : [];
  const parts = note.split('/').slice(0,-1);
  for (const part of path.split('/')) {
    if (part === '.') continue;
    if (part === '..') { if (!parts.pop()) return []; }
    else parts.push(part);
  }
  const relative = parts.join('/');
  const attachment = 'MI/첨부/' + path.replace(/^files\//,'');
  const paths = wiki || path.startsWith('files/') ? [attachment,relative,path] : [relative,path,attachment];
  return [...new Set(paths.filter(safeImagePath))];
}

export function resizeEmbed(raw:string, value:string) {
  const width = value === 'auto' || value === 'orig' ? value : String(clampWidth(Number(value)));
  if (raw.startsWith('![[')) return raw.replace(/(?:\|(?:\d+|orig))?\]\]$/, (width === 'auto' ? '' : '|'+width)+']]');
  return raw.replace(/\{(?:width=\d+|size=\w+)\}$/,'') +
    (width === 'auto' ? '' : width === 'orig' ? '{size=orig}' : '{width='+width+'}');
}
