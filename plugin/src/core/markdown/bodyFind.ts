import { physicalLines } from './blocks';
import { columnDocument } from './columnLayout';
import { isExcelBlock, readExcelBlock } from './excelBlock';
import { cellText, parseNoteTable } from './excel/note-table-model.js';
import { escapePlain, plainText, runs, styledChars, type SourceSpan } from './inline';
import { readDocument, rowSeparator, separateFrontmatter, type EditableRow } from './serialize';

export interface BodyHit {
  column: number; row: number; line: number; start: number; end: number;
  from: number; to: number; text: string; reason?: string;
  cell?: [number,number]; chip?: boolean; blockOffset?: number; wrapper?: number;
}

const identifiers = /\b(?:T-\d{4,}|S-[A-Z0-9]{4,})\b|(?:[a-z][a-z0-9+.-]*:\/\/|(?:mailto|onenote|https?|ftp):|www\.)[^\s<>]+/gi;
const structural = '본문 구조가 달라져요. 원문을 확인하세요.';
const fold = (s: string, sensitive: boolean) => sensitive ? s.normalize('NFC') : s.normalize('NFC').toLowerCase();

// Map normalized UTF-16 boundaries back to the original graphemes, including decomposed Hangul.
function matches(value: string, term: string, sensitive: boolean, emit: (start: number,end: number)=>void) {
  const text = fold(value,sensitive);
  let at = text.indexOf(term);
  if (at < 0) return;
  const offsets = new Map<number, number>();
  if (text.length !== value.length || value !== value.normalize('NFC')) {
    const Segmenter = (Intl as unknown as { Segmenter: new () => {
      segment(text:string): Iterable<{index:number;segment:string}> } }).Segmenter;
    let pos = 0;
    for (const {index,segment} of new Segmenter().segment(value)) {
      offsets.set(pos,index);
      pos += fold(segment,sensitive).length;
    }
    offsets.set(pos,value.length);
  }
  while (at >= 0) {
    const end = at + term.length;
    if (!offsets.size) emit(at,end);
    else if (offsets.has(at) && offsets.has(end)) emit(offsets.get(at)!,offsets.get(end)!);
    at = text.indexOf(term,end);
  }
}

function inline(row: EditableRow) {
  const spans: SourceSpan[] = [];
  const chars = styledChars(row.text,spans);
  const text = chars.map(c => c.ch).join('');
  const reasons: string[] = chars.map(c => c.atom ? c.atom.kind === 'code' ? '코드' : '링크' : '');
  function protect(value: string, offset: number) {
    for (const match of value.matchAll(identifiers)) {
      const start = offset + match.index!;
      reasons.fill('ID 또는 주소',start,start + match[0].length);
    }
  }
  protect(text,0);
  // The renderer also recognizes IDs at the edge of each independently styled run.
  if (text !== row.text) {
    let offset = 0;
    for (const run of runs(chars)) {
      if (!run.atom) protect(run.text,offset);
      offset += run.text.length;
    }
  }
  // The inline parser deliberately leaves unsupported syntax as literal characters.
  const uncertain = chars.some((c,i) => !c.atom && /[\x60<>\[\]]/.test(c.ch) && spans[i].end - spans[i].start === 1);
  const reason = row.link ? '연결된 할 일' : /^(?: {4}|\t)/.test(row.src) && row.kind==='p' ? '들여쓴 코드' : /!\[/.test(row.text) ? '이미지' : uncertain ? '확인할 수 없는 문법' : '';
  return { text, chars, spans, reasons, reason };
}

// A blank line can end a raw HTML block before the enclosing element closes.
function trackTags(tags: string[], source: string) {
  for (const match of source.matchAll(/<(\/?)([a-z][\w-]*)\b[^>]*>/gi)) {
    const name = match[2].toLowerCase();
    if (match[1]) {
      if (tags[tags.length-1] === name) tags.pop();
    } else if (!match[0].endsWith('/>') && !/^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/.test(name)) {
      tags.push(name);
    }
  }
}

export function findBody(source: string, query: string, matchCase: boolean, html = false): BodyHit[] {
  const term = fold(query,matchCase);
  const hits: BodyHit[] = [];
  if (!term || /[\r\n]/.test(term)) return hits;
  const {header,body} = separateFrontmatter(source);
  let offset = header.length, line = 1 + (header.match(/\r\n?|\n/g)?.length ?? 0);
  if (html || /^mi_page:\s*["']?html["']?\s*$/m.test(header)) {
    for (const {src,eol} of physicalLines(body)) {
      matches(src,term,matchCase,(start,end)=>hits.push({column:0,row:line,line,start,end,from:offset+start,
        to:offset+end,text:src,reason:'HTML 원문'}));
      offset += src.length + eol.length; line++;
    }
    return hits;
  }
  const {columns} = columnDocument(source);
  const unclosedHeader = header.length<=1 && /^---[ \t]*(?:\r\n?|\n)/.test(body);
  const tags: string[] = [];
  columns.parts.forEach((part,column)=>{
    const doc = readDocument(part);
    offset += doc.header.length;
    line += doc.header.match(/\r\n?|\n/g)?.length ?? 0;
    doc.rows.forEach((item,row)=>{
      const base = {column,row,line};
      if (item.type === 'line') {
        const {text,spans,reasons,reason,chars} = inline(item);
        const protectedBlock = unclosedHeader || tags.length > 0;
        if (text.includes('<')) trackTags(tags,chars.map((c,i)=>
          c.atom || spans[i].end-spans[i].start > 1 ? ' ' : c.ch).join(''));
        const prefix = item.src.lastIndexOf(item.text,item.link ? item.src.lastIndexOf('[[')-item.text.length : item.src.length);
        matches(text,term,matchCase,(start,end)=>{
          const left = spans[start].start, right = spans[end-1].end;
          const split = spans.slice(start+1,end).some((s,i)=>s.start !== spans[start+i].end);
          const style = chars[start].style;
          const marker = style.bold && style.italic ? '***' : style.bold ? '**' : style.italic ? '*' :
            style.strike ? '~~' : style.highlight ? '==' : '';
          const wrapper = marker && item.text.slice(left-marker.length,left)===marker &&
            item.text.startsWith(marker,right) ? marker.length : 0;
          hits.push({...base,start,end,text,wrapper,from:offset+prefix+left,to:offset+prefix+right,
            reason:reason || (protectedBlock ? '확인할 수 없는 문법' : '') || reasons.slice(start,end).find(Boolean) || (split ? '서식 경계' : undefined)});
        });
        if (item.link) matches(item.link,term,matchCase,(start,end)=>{
          const pos = offset+item.src.lastIndexOf(item.link);
          hits.push({...base,start,end,text:item.link,chip:true,from:pos+start,to:pos+end,reason:'연결된 할 일'});
        });
      } else if (item.block) {
        const block = item.block;
        if (block.kind === 'html') trackTags(tags,item.src);
        const cell = (text:string,y:number,x:number) => {
          let local = 0;
          for (const {src,eol} of physicalLines(text)) {
            matches(src,term,matchCase,(start,end)=>hits.push({...base,start,end,text:src,cell:[y,x],blockOffset:local,
              from:offset,to:offset+item.src.length,reason:'표 셀'}));
            local += src.length+eol.length;
          }
        };
        if (isExcelBlock(block)) {
          readExcelBlock(block)?.rows.forEach((cells,y)=>cells.forEach((c,x)=>{ if (c) cell(c.displayText,y,x); }));
        } else if (block.kind === 'table') {
          parseNoteTable(item.src)?.rows.forEach((r,y)=>r.cells.forEach((c,x)=>cell(plainText(cellText(c)),y,x)));
        } else if (block.kind !== 'comment' && !/^(?:~~~|\x60\x60\x60)mi-excel-chart/.test(item.src)) {
          let local = 0, dom = 0;
          physicalLines(item.src).forEach(({src,eol},i)=>{
            matches(src,term,matchCase,(start,end)=>hits.push({...base,line:line+i,start,end,text:src,blockOffset:dom,
              from:offset+local+start,to:offset+local+end,reason:block.kind === 'code' ? '코드' : '읽기 전용'}));
            local += src.length+eol.length; dom += src.length+1;
          });
        }
      }
      const gap = rowSeparator(item,doc.rows[row+1],doc.eol);
      if (gap) { offset += gap.length; line++; }
      offset += item.src.length + item.eol.length;
      line += item.type === 'line' ? 1 : item.physical;
    });
    const separator = columns.separators[column];
    if (separator) { offset += separator.length; line++; }
  });
  return hits;
}

export function replaceBody(source: string, hits: readonly BodyHit[], replacement: string): string {
  if (/[\r\n\0]/.test(replacement)) throw Error(structural);
  const changes = hits.filter(h=>!h.reason && h.text.slice(h.start,h.end)!==replacement).sort((a,b)=>b.from-a.from);
  if (!changes.length) return source;
  const expected = new Map<string,string>();
  let after = source, boundary = source.length;
  for (const h of changes) {
    if (h.to>boundary || h.from<0 || h.from>=h.to || plainText(source.slice(h.from,h.to))!==h.text.slice(h.start,h.end)) throw Error(structural);
    const key = h.column+'/'+h.row;
    const value = expected.get(key) ?? h.text;
    expected.set(key,value.slice(0,h.start)+replacement+value.slice(h.end));
    // Empty paired delimiters would turn into visible punctuation or a horizontal rule.
    const trim = replacement ? 0 : h.wrapper ?? 0;
    if (h.to+trim>boundary) throw Error(structural);
    after = after.slice(0,h.from-trim)+escapePlain(replacement)+after.slice(h.to+trim);
    boundary = h.from-trim;
  }
  const before = columnDocument(source), next = columnDocument(after);
  if (before.header!==next.header || JSON.stringify(before.columns.separators)!==JSON.stringify(next.columns.separators)) throw Error(structural);
  before.columns.parts.forEach((part,column)=>{
    const a = readDocument(part), b = readDocument(next.columns.parts[column]);
    const last = a.rows.length-1;
    const removedTail = last===b.rows.length && expected.get(column+'/'+last)==='' &&
      a.rows[last].type==='line' && a.rows[last].kind==='p' && !a.rows[last].eol;
    if (a.header!==b.header || (!removedTail && a.rows.length!==b.rows.length)) throw Error(structural);
    a.rows.forEach((row,i)=>{
      if (removedTail && i===last) return;
      const other = b.rows[i], value = expected.get(column+'/'+i);
      if (value === undefined) {
        if (row.type!==other.type || row.src!==other.src) throw Error(structural);
        return;
      }
      if (row.type!=='line' || other.type!=='line' || row.kind!==other.kind || row.depth!==other.depth ||
          row.link!==other.link || row.mark!==other.mark || row.number!==other.number) throw Error(structural);
      const left = inline(row), right = inline(other);
      const protectedText = (data:ReturnType<typeof inline>)=>data.chars.map((c,j)=>{
        if (c.atom) return c.atom===data.chars[j-1]?.atom ? '' : c.atom.raw;
        return data.reasons[j] ? c.ch : '';
      }).join('');
      if (left.reason || right.reason || right.text!==value || protectedText(left)!==protectedText(right)) throw Error(structural);
    });
  });
  return after;
}
