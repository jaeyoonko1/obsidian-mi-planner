import { objectParticle } from '../core/korean';

import { readZip, safeSegment, type WorkbookRanges } from './zip';

export interface Sheet {
  name: string;
  rows: string[][];
  tableDisplay?: Record<number,string[]>;
  display?: Record<number,string[]>;
  errors?: Record<number,number[]>;
  protected?: boolean;
  merges?: {row:number;col:number;rowSpan:number;colSpan:number}[];
  covered?: Record<number,Set<number>>;
  rowNumbers: number[];
  date1904?: boolean;
}

function xml(bytes: Uint8Array | undefined, path: string, parser: DOMParser): Document {
  if (!bytes) throw new Error('엑셀 파일에서 ' + path + objectParticle(path) + ' 찾을 수 없어요. 파일을 확인하세요.');
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error('엑셀 XML 형식을 확인하세요.');
  const doc = parser.parseFromString(source, 'application/xml');
  if (doc.getElementsByTagNameNS('*', 'parsererror').length) throw new Error('엑셀 XML 파일이 손상됐어요.');
  return doc;
}

function children(parent: Element, name: string): Element[] {
  return Array.from(parent.children).filter(child => child.localName === name);
}

function richText(node: Element): string {
  return Array.from(node.children).flatMap(item => item.localName === 't' ? [item]
    : item.localName === 'r' ? children(item, 't') : [])
    .map(text => (text.textContent ?? '').replace(/_x([0-9a-fA-F]{4})_/g,
      (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))).join('');
}

function sheetPath(target: string): string {
  const path = target.startsWith('/') ? target.slice(1) : 'xl/' + target;
  if (!path.startsWith('xl/') || !path.split('/').every(safeSegment) || !path.endsWith('.xml')) {
    throw new Error('엑셀 시트 경로를 확인하세요.');
  }
  return path;
}

function columnIndex(reference: string, rowNumber: number): number {
  const match = /^([A-Z]{1,3})([1-9]\d{0,6})$/.exec(reference);
  if (!match || Number(match[2]) !== rowNumber) throw new Error('엑셀 셀 주소를 확인하세요.');
  let number = 0;
  for (const char of match[1]) number = number * 26 + char.charCodeAt(0) - 64;
  return number - 1;
}

const rowLimit = 100_000;
const columnLimit = 16_384;

// Integer identifier masks only. Date serials, percentages and formulas without
// a cached number must still reach the existing field-specific converters.
function identifierMask(format: string) {
  const positive = format.split(';',1)[0];
  if (!positive || positive.length > 255 || !/^(?:[0 ()-]|"[^"]*"|\\.)+$/.test(positive)) return;
  const parts = positive.match(/0+|"(?:[^"]*)"|\\.|[- ()]+/g)!;
  const first = parts.findIndex(part => part.startsWith('0'));
  if (first < 0 || positive === '0') return;
  return (value:string) => {
    const exponent = /^(\d+)(?:\.(\d+))?[Ee]\+?(\d{1,3})$/.exec(value);
    if (exponent) {
      const fraction = exponent[2] ?? '';
      const shift = Number(exponent[3]);
      if (shift > 308 || /[1-9]/.test(fraction.slice(shift))) return;
      value = (exponent[1] + fraction.slice(0, shift).padEnd(shift, '0')).replace(/^0+(?=\d)/, '');
    }
    if (!/^\d+(?:\.0+)?$/.test(value)) return;
    let digits = value.split('.')[0];
    const formatted = parts.slice();
    for (let i = parts.length - 1; i >= 0; i--) {
      const part = parts[i];
      if (part.startsWith('0')) {
        formatted[i] = (i === first ? digits : digits.slice(-part.length)).padStart(part.length,'0');
        digits = digits.slice(0,-part.length);
      } else if (part.startsWith('"')) formatted[i] = part.slice(1,-1);
      else if (part.startsWith('\\')) formatted[i] = part.slice(1);
    }
    return formatted.join('');
  };
}

const builtins: Record<string,string> = {
  9:'0%', 10:'0.00%', 14:'yyyy-mm-dd', 15:'d-mmm-yy', 16:'d-mmm', 17:'mmm-yy',
  18:'h:mm AM/PM', 19:'h:mm:ss AM/PM', 20:'hh:mm', 21:'hh:mm:ss', 22:'yyyy-mm-dd hh:mm',
  45:'mm:ss', 46:'[h]:mm:ss', 47:'mm:ss.0',
  // Korean, Japanese and Chinese Excel keep these numbers for their own dates and times.
  ...Object.fromEntries([27,28,29,30,31,34,35,36,50,51,52,53,54,55,56,57,58].map(id => [id,'yyyy-mm-dd'])),
  32:'h:mm', 33:'h:mm:ss',
};

// Excel stores most dates with escapes, quoted units, a locale and more sections: [$-412]yyyy"년"\ m"월";@
function tableMask(format:string, date1904:boolean) {
  const section = /^(?:"[^"]*"|\\.|\[[^\]]*\]|[^;"\\[])*/.exec(format)![0];
  // A condition such as [<1] picks a section by value. Leave those cells numeric.
  if (/\[[<>=]/.test(section)) return;
  const spaced = section.replace(/"[^"]*"|\\[^ ]|[_*].|\[(?!h+\]|m+\]|s+\])[^\]]*\]/gi,'\0').replace(/\\ /g,' ').toLowerCase();
  const percent = /^[#,0]*0(?:\.([0#]{1,15}))?( *)%$/.exec(spaced.replace(/\0/g,'').trim());
  if (percent) {
    const places = percent[1]?.length ?? 0;
    const formatter = new Intl.NumberFormat('en-US',{style:'percent',useGrouping:false,
      minimumFractionDigits:percent[1]?.replace(/#/g,'').length ?? 0,maximumFractionDigits:places});
    return (raw:string) => raw && Number.isFinite(Number(raw)) ? formatter.format(Number(raw)).replace('%',percent[2]+'%') : undefined;
  }
  const code = spaced.replace(/am\/pm|a\/p/,'p').replace(/(s\]?)\.0+/,'$1');
  if (/[^ymdhsap\s\0[\]:./,()-]/.test(code)) return;
  const tokens = code.match(/\[?(?:y+|m+|d+|h+|s+|a+|p)\]?/g) ?? [];
  // m is a minute after an hour or before a second, a month anywhere else.
  const units = tokens.map((token,i) => {
    const unit = token.replace(/\W/g,'')[0], near = (at:number) => tokens[at]?.replace(/\W/g,'')[0];
    return unit === 'm' && (token[0] === '[' || near(i-1) === 'h' || near(i+1) === 's') ? 'n' : unit;
  });
  const has = (unit:string) => units.includes(unit);
  const date = has('y') || has('m') || has('d'), time = has('h') || has('n') || has('s');
  if (!date && !time) return;
  const seconds = has('s'), ampm = has('p'), elapsed = tokens.find(token => token[0] === '[')?.[1];
  const wide = tokens.some(token => token.includes('hh'));
  return (raw:string) => {
    const value = Number(raw);
    if (!raw || !Number.isFinite(value) || value < 0 || value > 2958466) return;
    // Whole seconds first: a minute shown without its seconds is cut, never rounded up to the next one.
    const total = Math.round(value * 86400);
    const day = date ? excelDate(String(Math.floor(time ? total / 86400 : value)),date1904) : '';
    if (date && !day) return;
    // Without a day in the format the first of the month would be invented.
    const shownDay = has('d') || !has('y') ? day : has('m') ? day.slice(0,7) : day.slice(0,4);
    if (!time) return shownDay;
    const pad = (n:number) => String(n).padStart(2,'0');
    const hour = Math.floor(total / 3600) % 24;
    const h = elapsed === 'h' ? Math.floor(total / 3600) : ampm ? hour % 12 || 12 : hour;
    const minute = Math.floor(total / 60) % (elapsed === 'm' ? Infinity : 60);
    const clock = elapsed === 's' ? String(total) : (has('h') ? (wide ? pad(h) : h) + ':' : '') + pad(minute) + (seconds ? ':' + pad(total % 60) : '');
    return (shownDay ? shownDay + ' ' : '') + clock + (ampm ? hour < 12 ? ' AM' : ' PM' : '');
  };
}

export async function parseXlsx(bytes: Uint8Array | WorkbookRanges, parser: DOMParser = new DOMParser()): Promise<Sheet[]> {
  const entries = await readZip(bytes);
  const workbook = xml(entries.get('xl/workbook.xml'), '통합 문서', parser).documentElement;
  const workbookRels = xml(entries.get('xl/_rels/workbook.xml.rels'), '시트 목록', parser).documentElement;
  const relations = new Map(children(workbookRels, 'Relationship')
    .filter(rel => rel.getAttribute('TargetMode') !== 'External')
    .map(rel => [rel.getAttribute('Id'), rel]));
  const stringsRel = [...relations.values()].find(rel => rel.getAttribute('Type')?.endsWith('/sharedStrings'));
  const stringsPath = stringsRel ? sheetPath(stringsRel.getAttribute('Target') ?? '') : 'xl/sharedStrings.xml';
  const shared = entries.has(stringsPath)
    ? children(xml(entries.get(stringsPath), '공유 문자열', parser).documentElement, 'si').map(richText)
    : [];
  const stylesRel = [...relations.values()].find(rel => rel.getAttribute('Type')?.endsWith('/styles'));
  const stylesPath = stylesRel ? sheetPath(stylesRel.getAttribute('Target') ?? '') : 'xl/styles.xml';
  const styles = entries.has(stylesPath) ? xml(entries.get(stylesPath), '셀 서식', parser).documentElement : undefined;
  const formats = new Map(styles && children(styles,'numFmts').flatMap(list => children(list,'numFmt'))
    .map(fmt => [fmt.getAttribute('numFmtId'),fmt.getAttribute('formatCode') ?? ''] as const));
  const date1904 = /^(1|true)$/i.test(children(workbook, 'workbookPr')[0]?.getAttribute('date1904') ?? '');
  const masks = styles && children(styles,'cellXfs').flatMap(list => children(list,'xf')).map(xf => {
    const id = xf.getAttribute('numFmtId') ?? '0';
    const code = formats.get(id) ?? builtins[Number(id)] ?? '';
    return { identifier:identifierMask(code), table:tableMask(code,date1904) };
  });
  const locked = children(workbook,'workbookProtection').some(node =>
    ['lockStructure','lockWindows','lockRevision'].some(key => /^(1|true)$/i.test(node.getAttribute(key) ?? '')) ||
    ['workbookPassword','revisionsPassword','workbookHashValue','revisionsHashValue'].some(key => node.getAttribute(key)?.trim()));
  const descriptors = children(workbook, 'sheets').flatMap(sheets => children(sheets, 'sheet'));
  const results: Sheet[] = [];
  let cellsRead = 0;
  for (const item of descriptors) {
    if (['hidden', 'veryHidden'].includes(item.getAttribute('state') ?? '')) continue;
    const id = Array.from(item.attributes).find(attribute => attribute.localName === 'id' && attribute.namespaceURI)?.value;
    const rel = relations.get(id ?? '');
    if (!rel && 'read' in bytes) throw Error('시트 정보가 손상됐어요. 파일을 복사하세요.');
    if (!rel || !rel.getAttribute('Type')?.endsWith('/worksheet')) continue;
    const path = sheetPath(rel.getAttribute('Target') ?? '');
    const root = xml(entries.get(path), '시트', parser).documentElement;
    const sheet: Sheet = { name: item.getAttribute('name') ?? '', rows: [], rowNumbers: [], date1904 };
    if (locked || children(root,'sheetProtection').length) sheet.protected = true;
    let rowNumber = 0;
    for (const row of children(root, 'sheetData').flatMap(data => children(data, 'row'))) {
      const previous = rowNumber;
      rowNumber = Number(row.getAttribute('r') ?? previous + 1);
      if (!Number.isInteger(rowNumber) || rowNumber <= previous || rowNumber > 1_048_576) throw new Error('엑셀 행 번호를 확인하세요.');
      if (/^(1|true)$/.test(row.getAttribute('hidden') ?? '')) continue;
      if (sheet.rows.length >= rowLimit) throw new Error('엑셀 범위가 너무 커요. 시트를 나누세요.');
      const cells: string[] = [];
      for (const cell of children(row, 'c')) {
        const reference = cell.getAttribute('r');
        const col = reference ? columnIndex(reference, rowNumber) : cells.length;
        if (col >= columnLimit || ++cellsRead > 2_000_000) throw new Error('엑셀 범위가 너무 커요. 필요한 열만 가져오세요.');
        if (cells[col] !== undefined) throw new Error('엑셀 셀 주소가 겹쳐요. 원본 시트를 확인하세요.');
        const type = cell.getAttribute('t');
        const cached = children(cell, 'v')[0];
        let value = cached?.textContent ?? '';
        if (type === 'e' || (children(cell, 'f').length && (!cached || (!value && type !== 'str')))) {
          ((sheet.errors ??= {})[sheet.rows.length] ??= []).push(col);
          value = '';
        } else if (type === 'inlineStr') {
          value = children(cell, 'is').map(richText).join('');
        } else if (type === 's') {
          if (!/^\d+$/.test(value) || shared[Number(value)] === undefined) throw new Error('엑셀 공유 문자열의 번호를 확인하세요.');
          value = shared[Number(value)];
        } else if (type === 'b') {
          value = /^(1|true)$/i.test(value) ? 'TRUE' : 'FALSE';
        } else if (!type || type === 'n') {
          const mask = masks?.[Number(cell.getAttribute('s'))];
          const formatted = mask?.table?.(value);
          if (formatted !== undefined) ((sheet.tableDisplay ??= {})[sheet.rows.length] ??= [])[col] = formatted;
          const display = mask?.identifier?.(value);
          if (display !== undefined) ((sheet.display ??= {})[sheet.rows.length] ??= [])[col] = display;
        }
        cells[col] = value;
      }
      sheet.rows.push(cells);
      sheet.rowNumbers.push(rowNumber);
    }
    // Covered cells are not explicit empty values. Do not clear them on re-import.
    const merges = children(root, 'mergeCells').flatMap(list => children(list, 'mergeCell'));
    if (merges.length) {
      const visible = new Map(sheet.rowNumbers.map((number, index) => [number, index]));
      let area = 0;
      for (const merge of merges) {
        const [start, end] = (merge.getAttribute('ref') ?? '').split(':');
        const top = Number(start.match(/\d+$/)?.[0]), bottom = Number(end?.match(/\d+$/)?.[0]);
        const left = columnIndex(start, top), right = columnIndex(end ?? start, bottom);
        area += (bottom - top + 1) * (right - left + 1);
        if (bottom < top || right < left || bottom > 1_048_576 || right >= columnLimit || area > 2_000_000) {
          throw new Error('엑셀 병합 범위를 확인하세요. 필요한 셀만 복사하세요.');
        }
        const first = visible.get(top);
        let rowSpan = 0;
        for (let y = top; y <= bottom; y++) {
          const index = visible.get(y);
          if (index === undefined) continue;
          rowSpan++;
          const covered = (sheet.covered ??= {})[index] ??= new Set<number>();
          for (let x = y === top ? left + 1 : left; x <= right; x++) covered.add(x);
        }
        if (first !== undefined) (sheet.merges ??= []).push({row:first,col:left,rowSpan,colSpan:right-left+1});
      }
    }
    results.push(sheet);
  }
  if (!results.length) throw new Error('가져올 수 있는 엑셀 시트가 없어요. 숨김 설정을 확인하세요.');
  return results;
}

export function excelDate(value: string, date1904 = false): string {
  if (!value) return '';
  let date: Date;
  if (/^\d+(?:\.\d+)?$/.test(value)) {
    const serial = Math.floor(Number(value));
    if ((!date1904 && (serial < 1 || serial === 60)) || serial > 2_958_465) return '';
    const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, serial < 60 ? 31 : 30);
    date = new Date(epoch + serial * 86_400_000);
  } else {
    const ymd = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ](?:(?:오전|오후|AM|PM) )?(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?: ?[AP]M|Z|[+-]\d{2}:?\d{2})?)?$/i.exec(value);
    if (!ymd) return '';
    const iso = ymd[1] + '-' + ymd[2].padStart(2, '0') + '-' + ymd[3].padStart(2, '0');
    date = new Date(iso + 'T00:00:00Z');
    return Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== iso ? '' : iso;
  }
  return Number.isNaN(date.valueOf()) || date.getUTCFullYear() > 9999 ? '' : date.toISOString().slice(0, 10);
}
