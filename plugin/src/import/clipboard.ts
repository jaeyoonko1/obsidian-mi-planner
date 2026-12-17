
import type { Sheet } from './xlsx';

const limit = 16 * 1024 * 1024;

export function parseTsv(text: string): string[][] {
  if (text.length > limit) throw new Error('복사한 범위가 너무 커요. 여러 번에 나눠 붙여 넣으세요.');
  const rows: string[][] = [];
  let row: string[] = [];
  let value = '';
  let quoted = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          value += '"';
          index++;
        } else quoted = false;
      } else value += char;
    } else if (char === '"' && !value) {
      quoted = true;
    } else if (char === '\t' || char === '\r' || char === '\n') {
      row.push(value);
      value = '';
      if (char !== '\t') {
        if (char === '\r' && text[index + 1] === '\n') index++;
        rows.push(row);
        row = [];
      }
    } else value += char;
  }
  if (quoted) throw new Error('붙여넣은 표에 닫히지 않은 따옴표가 있어요. Excel에서 범위를 다시 복사하세요.');
  if (row.length || value) rows.push([...row, value]);
  return rows;
}

function fromHtml(html: string, document: Document): string[][] {
  // Template content stays inert and is never attached to any browsing context.
  const template = document.createElement('template');
  template.innerHTML = html;
  const table = template.content.querySelector('table');
  if (!table) return [];
  template.content.querySelectorAll('script,style,iframe,object').forEach(element => element.remove());
  const rows: string[][] = [];
  let cells = 0;
  Array.from(table.rows).forEach((source, rowIndex) => {
    const row = rows[rowIndex] ?? (rows[rowIndex] = []);
    let column = 0;
    for (const cell of Array.from(source.cells)) {
      while (row[column] !== undefined) column++;
      const width = Math.min(256, cell.colSpan);
      const height = Math.min(table.rows.length - rowIndex, cell.rowSpan || table.rows.length - rowIndex);
      cells += width * height;
      if (cells > 2_000_000 || column + width > 16_384) {
        throw new Error('복사한 범위가 너무 커요. 필요한 셀만 복사하세요.');
      }
      for (const br of Array.from(cell.querySelectorAll('br'))) br.replaceWith('\n');
      row[column] = cell.textContent?.trim() ?? '';
      for (let dy = 0; dy < height; dy++) {
        const target = rows[rowIndex + dy] ?? (rows[rowIndex + dy] = []);
        for (let dx = 0; dx < width; dx++) {
          if (target[column + dx] === undefined) target[column + dx] = '';
        }
      }
      column += width;
    }
  });
  return rows;
}

export function parseClipboard(html: string, plain: string, name: string, document: Document): Sheet {
  if (html.length > limit) throw new Error('복사한 범위가 너무 커요. 여러 번에 나눠 붙여 넣으세요.');
  const table = html ? fromHtml(html, document) : [];
  const rows = table.length ? table : parseTsv(plain);
  if (!rows.some(row => row.some(value => value.trim()))) throw new Error('붙여넣을 셀이 없어요. Excel에서 범위를 복사하세요.');
  return { name, rows, rowNumbers: rows.map((_, index) => index + 1) };
}
