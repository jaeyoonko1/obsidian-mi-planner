import type { Block } from './blocks';

interface ExcelCell { displayText: string; rowSpan: number; colSpan: number }
interface ExcelTable { id: string; rows: (ExcelCell | null)[][] }

const validId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value);

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function dimension(value: unknown, limit: number): number {
  return value === undefined ? 1 :
    typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= limit ? value : 0;
}

// Interpret only the display fields. The original JSON remains the source.
export function parseExcelTable(source: string): ExcelTable | null {
  if (source.length > 4 * 1024 * 1024) return null;
  let value: unknown;
  try { value = JSON.parse(source); } catch { return null; }
  if (!record(value) || value.version !== 1 || !validId(value.id) ||
      !Array.isArray(value.columns) || !Array.isArray(value.rows)) return null;
  const { id, columns, rows } = value;
  const width = columns.length;
  if (!width || width > 60 || !rows.length || rows.length > 1000 ||
      rows.length * width > 20000 || !columns.every(validId) || new Set(columns).size !== width) return null;
  const occupied = new Uint8Array(rows.length * width);
  const seen = new Set<string>();
  const grid: ExcelTable['rows'] = [];
  for (const [y, row] of rows.entries()) {
    if (!record(row) || !validId(row.id) || seen.has(row.id) ||
        !Array.isArray(row.cells) || row.cells.length !== width) return null;
    seen.add(row.id);
    const output: (ExcelCell | null)[] = [];
    for (const [x, cell] of row.cells.entries()) {
      if (cell === null) {
        if (!occupied[y * width + x]) output.push(null);
        continue;
      }
      if (!record(cell) || typeof cell.displayText !== 'string') return null;
      const rowSpan = dimension(cell.rowSpan, rows.length - y);
      const colSpan = dimension(cell.colSpan, width - x);
      if (!rowSpan || !colSpan) return null;
      for (let j = y; j < y + rowSpan; j++) {
        for (let k = x; k < x + colSpan; k++) {
          if (occupied[j * width + k]) return null;
          occupied[j * width + k] = 1;
        }
      }
      output.push({ displayText: cell.displayText, rowSpan, colSpan });
    }
    grid.push(output);
  }
  return { id, rows: grid };
}

export function isExcelBlock(block: Block): boolean {
  return block.kind === 'code' && /^ {0,3}(?:\x60{3,}|~{3,})mi-excel-table[ \t]*(?:\r\n|\r|\n|$)/.test(block.src);
}

export function readExcelBlock(block: Block): ExcelTable | null {
  if (!isExcelBlock(block)) return null;
  const lines = block.src.split(/\r\n|\r|\n/);
  const opener = /^ {0,3}(\x60+|~+)/.exec(lines[0])![1];
  const close = new RegExp('^ {0,3}' + opener[0] + '{' + opener.length + ',}[ \t]*$');
  if (lines.length < 3 || !close.test(lines[lines.length - 1])) return null;
  return parseExcelTable(lines.slice(1, -1).join('\n'));
}
