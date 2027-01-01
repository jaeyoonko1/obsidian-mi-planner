import { isoWeek } from './dates';
import { joinDocument, splitDocument, subtreeEnd, type Line } from './journal/link';
import { blockEnd, physicalLines, segment } from './markdown/blocks';
import { plainText, runs, styledChars } from './markdown/inline';
import { parseLine } from './markdown/lines';
import { separateFrontmatter } from './markdown/serialize';

export interface JournalItem { day:string; text:string; source:string }

export function issueLinks(line:string) {
  if (!line.includes('[[')) return [];
  return runs(styledChars(line)).flatMap(({atom})=>{
    const id = atom?.kind==='wiki' && /(?:^|\/)(T-\d{4,})(?:\.md)?(?:#.*)?$/.exec(atom.target)?.[1];
    return id ? [id] : [];
  });
}

function label(value:string) {
  const text = parseLine(value).text.replace(/ \[\[T-\d{4,}\]\](?: · .*)?$/,'');
  return (/[\\*\x60~=<[$]/.test(text) ? plainText(text) : text).trim();
}

function blockSource(lines:Line[], start:number, end:number) {
  return lines.slice(start,end).map(({text,end:eol},i)=>text+(start+i+1<end ? eol : '')).join('');
}

export function journalItems(date:string, journals:ReadonlyMap<string,string>) {
  const {monday,sunday} = isoWeek(date);
  const items:JournalItem[] = [];
  for (const day of [...journals.keys()].sort()) {
    if (day<monday || day>sunday) continue;
    const {lines} = splitDocument(journals.get(day)!);
    const physical = lines.map(({text,end})=>({src:text,eol:end}));
    for (let i=0;i<lines.length;) {
      const start = i, raw = lines[i].text;
      if (!raw.trim()) { i++; continue; }
      const block = /^[ \t]*(?:[-+*]|\d+[.)])\s/.test(raw) ? undefined : blockEnd(physical,i);
      if (block && ['code','html','comment','hr','h','deep'].includes(block.kind)) {
        i = block.end+1;
        continue;
      }
      const indent = /^[ \t]*/.exec(raw)![0];
      i = block?.kind==='table' ? block.end+1 : subtreeEnd(lines,i,indent);
      // Pasted tables and images often start at column zero, even below a list item.
      for (;;) {
        let next = i;
        while (next<lines.length && !lines[next].text.trim()) next++;
        if (next===lines.length) break;
        const value = lines[next].text.trimStart();
        if (/^!\[/.test(value)) i = next+1;
        else if (/^\||^(\x60{3,}|~{3,})mi-excel-table/.test(value) ||
            (value.includes('|') && /^\s*\|?\s*:?-+/.test(lines[next+1]?.text ?? ''))) {
          const attachment = blockEnd(physical,next);
          if (attachment.kind!=='table' && attachment.kind!=='code') break;
          i = attachment.end+1;
        } else break;
        i = subtreeEnd(lines,i-1,indent);
      }
      if (issueLinks(raw).length) continue;
      const text = label(raw);
      if (text) items.push({day,text,source:blockSource(lines,start,i)});
    }
  }
  return items;
}

export function remainingItems(items:JournalItem[], report:string) {
  if (!items.length) return [];
  const {lines} = splitDocument(report);
  const matches = new Map<string,number[]>();
  for (const [i,line] of lines.entries()) {
    const key = label(line.text);
    if (!matches.has(key)) matches.set(key,[]);
    matches.get(key)!.push(i);
  }
  // A shorter entry can be the first line of a longer one. Reserve longer matches first.
  const matched = new Set<JournalItem>();
  for (const item of [...items].sort((a,b)=>b.source.length-a.source.length)) {
    const positions = matches.get(item.text);
    if (!positions?.length) continue;
    const source = listed(item.source);
    const size = physicalLines(source).length;
    const exact = positions.findIndex(i=>blockSource(lines,i,i+size)===source);
    if (exact<0) continue;
    positions.splice(exact,1);
    matched.add(item);
  }
  return items.filter(item=>!matched.has(item) && matches.get(item.text)?.pop()===undefined);
}

function listed(source:string) {
  return /^\s*(?:[-*+]|\d+[.)])\s/.test(source) ? source : '- '+source;
}

/** An open checkbox is work still to do. Everything else in a journal already happened. */
export function itemSection(source:string) {
  return /^\s*(?:[-*+]|\d+[.)])\s+\[[ *!]\](?:\s|$)/.test(source) ? '다음 주' : '한 일';
}

export function insertItem(report:string, source:string) {
  const section = '### '+itemSection(source);
  const doc = splitDocument(report);
  const {lines,end} = doc;
  const {pre,blocks} = segment(separateFrontmatter(report).body);
  let index = physicalLines(pre).length, group = -1, done = -1, held = -1, at = lines.length;
  for (const block of blocks) {
    if (block.kind==='h') {
      const title = block.src.trimEnd();
      if (group<0 && title==='## 그 밖의 일') group = index;
      else if (group>=0 && /^#{1,2}\s/.test(title)) { at = index; break; }
      else if (group>=0 && done<0 && title===section) done = index;
      else if (group>=0 && done<0 && title==='### 막힌 일') held = index;
      else if (done>=0 && /^###\s/.test(title)) { at = index; break; }
    }
    index += physicalLines(block.src+block.gap).length;
  }
  // A missing section goes where a collected report would have it.
  if (group>=0 && done<0) at = section==='### 한 일' ? group+1 : held<0 ? at : held;
  const prefix = group<0 ? '## 그 밖의 일'+end+section+end : done<0 ? section+end : '';
  const before = lines[at-1];
  if (before && !before.end) before.end = end;
  if (!before && doc.header.length>1 && !/[\r\n]$/.test(doc.header)) doc.header += end;
  const entry = listed(source);
  // A sentinel heading must remain a heading on both sides of the insertion.
  const boundary = '### 한 일';
  const open = (value:string) => segment(value+end+boundary).blocks.at(-1)?.kind!=='h';
  if (open(lines.slice(0,at).map(line=>line.text+line.end).join('')) || open(entry))
    throw Error('코드나 주석이 닫히지 않았어요. 원문을 확인하세요.');
  lines.splice(at,0,{text:prefix+entry,end});
  return joinDocument(doc);
}
