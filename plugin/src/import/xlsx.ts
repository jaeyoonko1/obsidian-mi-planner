import { objectParticle } from '../core/korean';

import { readZip, safeSegment } from './zip';

export interface Sheet {
  name: string;
  rows: string[][];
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
    .map(text => text.textContent ?? '').join('');
}

function sheetPath(target: string): string {
  const path = target.startsWith('/') ? target.slice(1) : 'xl/' + target;
  if (!path.startsWith('xl/') || !path.split('/').every(safeSegment) || !path.endsWith('.xml')) {
    throw new Error('엑셀 시트 경로를 확인하세요.');
  }
  return path;
}

function columnIndex(reference: string): number {
  const match = /^([A-Z]{1,3})[1-9]\d{0,6}$/.exec(reference);
  if (!match) throw new Error('엑셀 셀 주소를 확인하세요.');
  let number = 0;
  for (const char of match[1]) number = number * 26 + char.charCodeAt(0) - 64;
  return number - 1;
}

const rowLimit = 100_000;
const columnLimit = 16_384;

export async function parseXlsx(bytes: Uint8Array, parser: DOMParser = new DOMParser()): Promise<Sheet[]> {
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
  const date1904 = /^(1|true)$/.test(children(workbook, 'workbookPr')[0]?.getAttribute('date1904') ?? '');
  const descriptors = children(workbook, 'sheets').flatMap(sheets => children(sheets, 'sheet'));
  const results: Sheet[] = [];
  let cellsRead = 0;
  for (const item of descriptors) {
    if (['hidden', 'veryHidden'].includes(item.getAttribute('state') ?? '')) continue;
    const id = Array.from(item.attributes).find(attribute => attribute.localName === 'id' && attribute.namespaceURI)?.value;
    const rel = relations.get(id ?? '');
    if (!rel || !rel.getAttribute('Type')?.endsWith('/worksheet')) continue;
    const path = sheetPath(rel.getAttribute('Target') ?? '');
    const root = xml(entries.get(path), '시트', parser).documentElement;
    const sheet: Sheet = { name: item.getAttribute('name') ?? '', rows: [], rowNumbers: [], date1904 };
    let rowNumber = 0;
    for (const row of children(root, 'sheetData').flatMap(data => children(data, 'row'))) {
      rowNumber = Number(row.getAttribute('r') ?? rowNumber + 1);
      if (!Number.isInteger(rowNumber) || rowNumber < 1 || rowNumber > 1_048_576) throw new Error('엑셀 행 번호를 확인하세요.');
      if (/^(1|true)$/.test(row.getAttribute('hidden') ?? '')) continue;
      if (sheet.rows.length >= rowLimit) throw new Error('엑셀 범위가 너무 커요. 시트를 나누세요.');
      const cells: string[] = [];
      for (const cell of children(row, 'c')) {
        const reference = cell.getAttribute('r');
        const col = reference ? columnIndex(reference) : cells.length;
        if (col >= columnLimit || ++cellsRead > 2_000_000) throw new Error('엑셀 범위가 너무 커요. 필요한 열만 가져오세요.');
        const type = cell.getAttribute('t');
        let value = children(cell, 'v')[0]?.textContent ?? '';
        if (type === 'inlineStr') {
          value = children(cell, 'is').map(richText).join('');
        } else if (type === 's') {
          if (!/^\d+$/.test(value) || shared[Number(value)] === undefined) throw new Error('엑셀 공유 문자열의 번호를 확인하세요.');
          value = shared[Number(value)];
        } else if (type === 'b') {
          value = value === '1' ? 'TRUE' : 'FALSE';
        } else if (type === 'e') {
          value = '';
        }
        cells[col] = value;
      }
      sheet.rows.push(cells);
      sheet.rowNumbers.push(rowNumber);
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
    const ymd = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/.exec(value);
    if (!ymd) return '';
    const iso = ymd[1] + '-' + ymd[2].padStart(2, '0') + '-' + ymd[3].padStart(2, '0');
    date = new Date(iso + 'T00:00:00Z');
    return Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== iso ? '' : iso;
  }
  return Number.isNaN(date.valueOf()) || date.getUTCFullYear() > 9999 ? '' : date.toISOString().slice(0, 10);
}
