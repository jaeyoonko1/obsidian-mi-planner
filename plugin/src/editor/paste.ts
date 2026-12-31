import { physicalLines, segment, joinBlocks } from '../core/markdown/blocks';
import { emptyStyle, escapePlain, inlineToHtml, serializeInline, styledChars, type Style, type StyledChar } from '../core/markdown/inline';
import { buildLine, parseLine } from '../core/markdown/lines';
import { mathBlocks } from '../core/markdown/math';
import { COLORS, HIGHLIGHTS, SIZES, escapeHtml, palette, safeHref } from '../core/markdown/sanitize';
import { rowSource, type Row } from '../core/markdown/serialize';
import { excelClipboardDocument, excelTableBlockHtml, noteTableBlockHtml } from './excel/bridge.js';
import type { Data } from '../contract';
import { isPresentation } from '../core/noteTree';
import { presentationUrl } from '../core/markdown/fileLink';
import { isZip } from '../office/source/signature';
import { attachClipboardImage } from './images';

const blocked = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH', 'NOSCRIPT',
  'TEMPLATE', 'META', 'LINK', 'HEAD', 'TITLE', 'VIDEO', 'AUDIO', 'IMG']);
const supportedBlocks = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'BLOCKQUOTE', 'TR', 'PRE',
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HR']);

function pasteStyle(el: Element, style: Style): Style {
  const css = el.getAttribute('style') || '';
  const field = (name: string) => new RegExp('(?:^|;)\\s*' + name + '\\s*:\\s*([^;]+)', 'i').exec(css)?.[1]?.trim() || '';
  const asHex = (value: string) => {
    const rgb = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i.exec(value);
    return rgb && rgb.slice(1).every(channel => Number(channel) <= 255)
      ? '#' + rgb.slice(1).map(channel => Number(channel).toString(16).padStart(2, '0')).join('') : value;
  };
  const decoration = field('text-decoration') + ' ' + field('text-decoration-line');
  const size = /^(\d{1,2})px$/.exec(field('font-size'))?.[1];
  const tag = el.tagName;
  const weight = field('font-weight');
  return {
    bold: style.bold || tag === 'B' || tag === 'STRONG' || /^(?:bold|[6-9]00)$/.test(weight),
    italic: style.italic || tag === 'I' || tag === 'EM' || field('font-style') === 'italic',
    underline: style.underline || tag === 'U' || decoration.includes('underline'),
    strike: style.strike || ['S', 'STRIKE', 'DEL'].includes(tag) || decoration.includes('line-through'),
    highlight: palette(asHex(field('background-color') || field('background')), HIGHLIGHTS) ||
      (tag === 'MARK' ? HIGHLIGHTS[0] : style.highlight),
    color: palette(asHex(field('color')), COLORS) || style.color,
    size: size && SIZES.includes(Number(size)) ? Number(size) : style.size,
  };
}

function htmlToMarkdown(doc: Document, html: string, formatted = true): string {
  const template = doc.createElement('template');
  template.innerHTML = html;
  const output: string[] = [];
  let chars: StyledChar[] = [];
  let prefix = '';
  const flush = () => {
    while (chars.length && /\s/.test(chars[chars.length - 1].ch)) chars.pop();
    if (chars.length || prefix) output.push(prefix + serializeInline(chars));
    chars = [];
    prefix = '';
  };
  const append = (text: string, style: Style) => {
    for (const ch of text.replace(/[\t\r\n\u00a0 ]+/g, ' ').split('')) {
      if (ch === ' ' && (chars.length === 0 || chars[chars.length - 1].ch === ' ')) continue;
      chars.push({ ch, style });
    }
  };
  const walk = (node: Node, depth: number, style: Style, nesting: number) => {
    if (nesting > 100) return;
    if (node.nodeType === 3) {
      append(node.textContent || '', style);
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    const tag = el.tagName;
    const css = el.getAttribute('style') || '';
    if (blocked.has(tag) || el.hasAttribute('hidden') ||
      /(?:^|;)\s*(?:display:\s*none|visibility:\s*hidden|mso-list:\s*ignore)\s*(?:;|$)/i.test(css)) return;
    const next = formatted ? pasteStyle(el, style) : style;
    if (tag === 'BR') { flush(); return; }
    if (tag === 'UL' || tag === 'OL') {
      flush();
      const start = Number(el.getAttribute('start') || 1);
      let number = Number.isSafeInteger(start) && start >= 0 && start <= 999999999 ? start : 1;
      for (const item of Array.from(el.children)) {
        if (item.tagName !== 'LI') continue;
        prefix = '  '.repeat(depth) + (tag === 'UL' ? '- ' : number++ + '. ');
        Array.from(item.childNodes).forEach(child => walk(child, depth + 1, next, nesting + 1));
        flush();
      }
      return;
    }
    if (tag === 'A' && formatted && !el.querySelector(':is(img,svg,object,iframe)')) {
      const href = safeHref(el.getAttribute('href') || '');
      const label = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (href && label && !/[\[\]]/.test(label)) {
        const destination = href.replace(/[()\\]/g, char => '%' + char.charCodeAt(0).toString(16));
        chars.push(...styledChars('[' + label + '](' + destination + ')').map(char => ({ ...char, style: next })));
        return;
      }
    }
    const block = supportedBlocks.has(tag);
    if (block && chars.length) flush();
    if (tag === 'P' && !prefix) {
      const officeList = /(?:^|;)\s*mso-list\s*:[^;]*\blevel([1-9])\b/i.exec(css);
      if (officeList) {
        const bullet = Array.from(el.querySelectorAll('[style]')).find(child =>
          /\bmso-list:\s*ignore\b/i.test(child.getAttribute('style') || ''));
        const number = /^\s*(\d{1,9})[.)]/.exec(bullet?.textContent || '')?.[1];
        prefix = '  '.repeat(Number(officeList[1]) - 1) + (number ? number + '. ' : '- ');
      }
    }
    if (block && !prefix && /^H[1-3]$/.test(tag)) prefix = '#'.repeat(Number(tag[1])) + ' ';
    if ((tag === 'TD' || tag === 'TH') && chars.length) append(' ', next);
    Array.from(el.childNodes).forEach(child => walk(child, depth, next, nesting + 1));
    if (block) flush();
  };
  Array.from(template.content.childNodes).forEach(node => walk(node, 0, emptyStyle, 0));
  flush();
  return output.join('\n');
}

export function withoutCopiedIssueLinks(text: string): string {
  return physicalLines(text).map(({ src, eol }) => {
    const row = parseLine(src.replace(/\\([\[\]])/g, '$1'));
    if (!row.link) return src + eol;
    const match = /\s+(?:\\?\[){2}T-\d{4,}(?:\\?\]){2}[ \t]*$/.exec(src);
    return (match ? src.slice(0, match.index) : buildLine({ ...row, link: '' })) + eol;
  }).join('');
}

export function tableSelectionHtml(rows: Row[], lines: string[]): string | undefined {
  if (!rows.some(row => row.type === 'raw')) return;
  const parts: string[] = [];
  let table = false;
  let list = '';
  for (const [i, row] of rows.entries()) {
    const line = lines[i];
    const next = row.type === 'line' && line.trim() ? row.kind === 'b' ? 'ul' : row.kind === 'n' ? 'ol' : '' : '';
    if (list && list !== next) parts.push('</' + list + '>');
    if (next && list !== next) parts.push('<' + next + '>');
    list = next;
    if (!line.trim()) { parts.push('<br>'); continue; }
    if (row.type === 'line') {
      const full = line === rowSource(row);
      const tag = list ? 'li' : row.kind.startsWith('h') ? row.kind : 'p';
      const text = full && !row.mark && !row.link && !row.callout ? row.text : line;
      parts.push('<' + tag + '>' + inlineToHtml(text, false) + '</' + tag + '>');
      continue;
    }
    if (!row.block || row.src !== line) return;
    const html = row.block.kind === 'table' ? noteTableBlockHtml(line) : excelTableBlockHtml({ ...row.block, src: line });
    if (!html) return;
    table = true;
    parts.push(html);
  }
  if (list) parts.push('</' + list + '>');
  return table ? excelClipboardDocument('<div data-mi-table-source="1">' + parts.join('') + '</div>') : undefined;
}

// The ribbon's async clipboard fallback can only read standard MIME types.
export function tableClipboardSource(data: DataTransfer): string {
  if (!data.getData('text/html').includes('<div data-mi-table-source="1"')) return '';
  const source = data.getData('application/x-mi-lines') || data.getData('text/plain');
  return /^(?:\x60{3,}|~{3,})mi-excel-table[ \t]*$/m.test(source) ||
    (source.includes('|') && /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\||$)/m.test(source)) ? source : '';
}

// Obsidian's HTML-to-Markdown conversion would flatten the stored table into a pipe table.
export function pasteTableSource(event: ClipboardEvent, editor: { replaceSelection(text: string): void }): void {
  const data = event.clipboardData;
  if (!data || event.defaultPrevented) return;
  const source = data.getData('text/plain');
  if (!source || !tableClipboardSource(data)) return;
  event.preventDefault();
  editor.replaceSelection(source);
}

export function clipboardMarkdown(doc: Document, data: DataTransfer, formatting: boolean): string {
  const own = data.getData('application/x-mi-lines') || tableClipboardSource(data);
  if (own) {
    const parts = segment(own);
    for (const block of parts.blocks) {
      if (block.kind === 'code') continue;
      if (block.kind === 'comment' && /^<!-- (column|row) -->$/.test(block.src)) block.src = '\\'+block.src;
      else block.src = withoutCopiedIssueLinks(block.src);
    }
    return joinBlocks(parts);
  }
  const html = data.getData('text/html');
  if (html && html.length <= 2_000_000) {
    const formatted = htmlToMarkdown(doc, html, formatting);
    if (formatted) return withoutCopiedIssueLinks(formatted);
  }
  const text = withoutCopiedIssueLinks(data.getData('text/plain'));
  const lines = physicalLines(text);
  const blocks = mathBlocks(lines.map(line => line.src));
  let block = 0;
  return lines.map(({ src, eol }, i) => {
    if (blocks[block]?.end < i) block++;
    if (blocks[block]?.start <= i) return src + eol;
    const row = parseLine(src);
    return (row.kind !== 'p' || row.depth ? buildLine({ ...row, text: escapePlain(row.text) }) :
      escapePlain(src)) + eol;
  }).join('');
}

export function noteFiles(data: DataTransfer, office: boolean, attachments = false): File[] {
  const files = Array.from(data.files ?? []);
  if (!files.length) {
    for (const item of Array.from(data.items ?? [])) {
      const file = item.kind === 'file' && item.getAsFile();
      if (file) files.push(file);
    }
  }
  return files.filter(file => isPresentation(file.name) ? office : attachments || file.type.startsWith('image/'));
}

export interface DroppedPpt { file:File; path:string; url:string; protected:boolean; denied:boolean }

export async function inspectPpt(files:File[], filePath?:(file:File)=>string):Promise<DroppedPpt[]> {
  return Promise.all(files.filter(file => isPresentation(file.name)).map(async file => {
    const path = filePath?.(file) ?? '';
    const url = presentationUrl(path);
    const header = await file.slice(0,4).arrayBuffer().catch((error:unknown) => {
      // A policy can deny a browser read while still allowing an original-location link.
      if (!(error instanceof DOMException) || !['NotReadableError','SecurityError','NotAllowedError'].includes(error.name)) throw error;
      return null;
    });
    return {file,path,url,protected:header !== null && !isZip(new Uint8Array(header)),denied:header === null};
  }));
}

export async function attachNoteFiles(data: Pick<Data,'attach'>, files: File[],
  choice:{decks:DroppedPpt[]; folder?:string; onChild?:(path:string)=>void}): Promise<string> {
  const lines: string[] = [];
  if (choice.folder && choice.decks.some(deck=>deck.denied)) throw Error('파일을 읽을 권한이 없어요. 링크로 넣으세요.');
  const decks = new Map(choice.decks.map(deck=>[deck.file,deck]));
  for (const file of files) {
    if (!isPresentation(file.name)) {
      if (/^image\/(?:png|jpeg|gif|webp|bmp|avif|x-icon)$/.test(file.type)) lines.push(await attachClipboardImage(data,file));
      else lines.push('[[' + await data.attach(file,file.name) + ']]');
      continue;
    }
    const deck = decks.get(file);
    if (!deck || (!choice.folder || deck.protected) && !deck.url) throw Error('파일 탐색기에서 끌어 놓으세요.');
    if (!choice.folder) {
      const label = file.name.slice(0,-5).replace(/[\[\]\r\n]/g,'_') || '발표';
      lines.push('['+label+']('+deck.url+')');
    } else {
      const options = {folder:choice.folder, powerPointSource:deck.protected ? deck.path : undefined};
      const path = await data.attach(file,file.name,options);
      if (choice.onChild) choice.onChild(path);
      else lines.push('![[' + path + ']]');
    }
  }
  return lines.join('\n');
}

export function clipboardImage(data: DataTransfer): File | null {
  for (const item of Array.from(data.items || [])) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) return file;
    }
  }
  return Array.from(data.files || []).find(file => file.type.startsWith('image/')) || null;
}
