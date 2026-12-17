export interface Area { r0: number; r1: number; c0: number; c1: number }
interface Cell {
  displayText: string;
  value: { type: 'number' | 'text'; raw: string } | null;
  styles?: Record<string,string>;
  rowSpan?: number;
  colSpan?: number;
}
export interface Sheet {
  version: 1; id:string; columns:string[];
  rows: { id: string; cells: (Cell | null)[] }[];
}
const blank = (): Cell => ({ displayText:'', value:null });
const wraps = (cell?: Cell | null) => /^(normal|pre-wrap|pre-line|break-spaces)$/i.test(cell?.styles?.['white-space'] ?? '');
const merged = (cell?: Cell | null) => (cell?.rowSpan ?? 1) > 1 || (cell?.colSpan ?? 1) > 1;

// The v1 format has no independent header flag. Reuse the first row's
// bold style and never mistake one emphasized cell for a whole header.
export function hasHeader(table:Sheet) {
  const populated = table.rows[0].cells.filter(cell => cell !== null);
  return populated.length > 0 && populated.every(cell => cell?.styles?.['font-weight'] === 'bold');
}

export function tableState(table: Sheet, {r0,c0}: Area) {
  const cell = table.rows[r0].cells[c0];
  const requested = cell?.styles?.['text-align'];
  const align = !requested || requested === 'general' ? (cell?.value?.type === 'number' ? 'right' : 'left') : requested;
  return { left: align === 'left', center: align === 'center', right: align === 'right',
    wrap: wraps(cell), merge: merged(cell),
    header: hasHeader(table) };
}

// Covered coordinates must remain null, including when styling the entire header.
export function styleTable(table: Sheet, area: Area, command: 'left'|'center'|'right'|'merge'|'wrap'|'header'): Sheet {
  const state = tableState(table,area);
  const {r0,r1,c0,c1} = command === 'header' ? {r0:0,r1:0,c0:0,c1:table.columns.length - 1} : area;
  const rows = table.rows.map(row => ({ ...row, cells:row.cells.slice() }));
  if (command === 'merge') {
    const cell = { ...rows[r0].cells[c0] ?? blank() };
    if ((cell.rowSpan ?? 1) === r1-r0+1 && (cell.colSpan ?? 1) === c1-c0+1) {
      if (!merged(cell)) throw Error('병합할 셀을 두 개 이상 선택하세요.');
      delete cell.rowSpan;
      delete cell.colSpan;
    } else {
      for (let r=r0; r<=r1; r++) for (let c=c0; c<=c1; c++) {
        if (r === r0 && c === c0) continue;
        const other = rows[r].cells[c];
        if (other && (other.displayText || other.value || Object.keys(other).length > 2)) {
          throw Error('값과 서식을 보존하려면 첫 셀 외에는 빈 셀을 선택하세요.');
        }
        rows[r].cells[c] = null;
      }
      cell.rowSpan = r1-r0+1;
      cell.colSpan = c1-c0+1;
    }
    rows[r0].cells[c0] = cell;
  } else {
    const covered = new Set<number>();
    const width = table.columns.length;
    for (let r=r0; r<=r1; r++) for (let c=c0; c<=c1; c++) {
      if (covered.has(r*width+c)) continue;
      const cell = rows[r].cells[c] ?? blank();
      for (let i=0; i<(cell.rowSpan ?? 1); i++) for (let j=0; j<(cell.colSpan ?? 1); j++) {
        covered.add((r+i)*width+c+j);
      }
      const styles = { ...cell.styles };
      if (command === 'header') {
        if (state.header) delete styles['font-weight'];
        else styles['font-weight'] = 'bold';
      } else if (command === 'wrap') styles['white-space'] = state.wrap ? 'nowrap' : 'pre-wrap';
      else styles['text-align'] = command;
      rows[r].cells[c] = { ...cell, styles };
    }
  }
  return { ...table, rows };
}

// A single cell totals its column. An explicit range totals only those rows.
// Never infer a number from text-typed values or a formatted display if raw is available.
export function sumCells(table: Sheet, {r0,r1,c0,c1}: Area): (Cell|null)[] {
  const cells = table.columns.map((_,c) => {
    if (c<c0 || c>c1) return null;
    const rows = r0 === r1 && c0 === c1 ? table.rows.slice(1) : table.rows.slice(r0,r1+1);
    let sum = 0, count = 0;
    for (const row of rows) {
      const cell = row.cells[c];
      if (!cell || cell.value?.type === 'text') continue;
      const raw = cell.value?.raw ?? cell.displayText.trim();
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw)) continue;
      sum += Number(raw);
      count++;
    }
    if (!Number.isFinite(sum)) throw Error('합계가 숫자 범위를 넘었어요. 선택 범위를 줄이세요.');
    if (!count) return null;
    const raw = String(sum);
    return { displayText:raw, value:{type:'number' as const, raw} };
  });
  if (!cells.some(Boolean)) throw Error('더할 숫자가 없어요. 숫자가 있는 본문 셀을 선택하세요.');
  return cells;
}
