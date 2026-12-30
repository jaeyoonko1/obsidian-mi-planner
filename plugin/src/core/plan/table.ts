import { separateFrontmatter } from '../markdown/serialize';
import { isStage, type Step } from '../model';

export const PLAN_COLUMNS = [
  'id', 'code', 'name', 'kind', 'method', 'tool_group', 'tool', 'ppid', 'stage', 'owner', 'next_lot', 'note',
] as const;
type PlanColumn = typeof PLAN_COLUMNS[number];
const knownColumns: ReadonlySet<string> = new Set(PLAN_COLUMNS);

export interface PlanTable {
  columns: readonly string[];
  rows: readonly Step[];
  /** Exact content after the table, including its leading line break. */
  remainder: string;
  lineEnding: '\n' | '\r\n';
}

function splitCells(line: string): string[] {
  const cells: string[] = [];
  let cell = '';
  for (let index = 1; index < line.length; index++) {
    const char = line[index];
    const next = line[index + 1];
    if (char === '\\' && (next === '|' || next === '\\')) {
      cell += next;
      index++;
    } else if (char === '\\' && line.startsWith('<br>', index + 1)) {
      cell += '<br>';
      index += 4;
    } else if (char === '<' && line.startsWith('<br>', index)) {
      cell += '\n';
      index += 3;
    } else if (char === '|') {
      cells.push(cell.replace(/^[ \t]+|[ \t]+$/g, ''));
      cell = '';
      if (index === line.length - 1) return cells;
    } else {
      cell += char;
    }
  }
  throw new Error('Plan table lines must end with an unescaped pipe.');
}

function encodeCell(cell: string): string {
  return cell.replace(/\\|\||<br>|\r\n?|\n/g, match => {
    if (match[0] === '\r' || match === '\n') return '<br>';
    return '\\' + match;
  });
}

function validateColumns(columns: readonly string[]): void {
  const unique = new Set(columns);
  if (unique.size !== columns.length || columns.some(column => !column) ||
      !unique.has('id') || !unique.has('kind')) {
    throw new Error('Plan table requires unique, nonempty column keys including id and kind.');
  }
}

/** Parse one table at the beginning of a Plan body, after any blank lines. */
export function parsePlanTable(body: string): PlanTable {
  const lines = body.split('\n');
  const start = lines.findIndex(line => line.trim() !== '');
  const header = lines[start]?.trim();
  const divider = lines[start + 1]?.trim();
  if (!header?.startsWith('|') || !divider?.startsWith('|')) {
    throw new Error('Plan table header or divider is missing.');
  }
  const columns = splitCells(header);
  validateColumns(columns);
  const alignment = splitCells(divider);
  if (alignment.length !== columns.length || alignment.some(cell => !/^:?-+:?$/.test(cell))) {
    throw new Error('Plan table divider does not match its columns.');
  }
  const input: string[][] = [];
  let index = start + 2;
  for (; index < lines.length; index++) {
    const line = lines[index].trim();
    if (!line.startsWith('|')) break;
    input.push(splitCells(line));
  }
  const lineEnding = lines[start].endsWith('\r') ? '\r\n' : '\n';
  const remainder = index < lines.length
    ? (lines[index - 1].endsWith('\r') ? '\r\n' : '\n') + lines.slice(index).join('\n')
    : '';
  return { columns, rows: parsePlanRows(columns, input), remainder, lineEnding };
}

export function parsePlanRows(columns: readonly string[], input: Iterable<readonly string[]>): Step[] {
  validateColumns(columns);
  const positions = new Map(columns.map((column, index) => [column, index]));
  const extras = columns.flatMap((column, index) => knownColumns.has(column) ? [] : [{ column, index }]);
  const rows: Step[] = [];
  const ids = new Set<string>();
  for (const cells of input) {
    if (cells.length !== columns.length) throw new Error(`Plan table row ${rows.length + 1} has the wrong cell count.`);
    const get = (column: PlanColumn): string => cells[positions.get(column) ?? -1] ?? '';
    const id = get('id');
    const kind = get('kind');
    const rawStage = get('stage');
    const stage = rawStage === '' ? null : Number(rawStage);
    if (!id || ids.has(id) || (kind !== 'mi' && kind !== 'proc') ||
        (stage !== null && (!/^[1-6]$/.test(rawStage) || !isStage(stage)))) {
      throw new Error(`Plan table row ${rows.length + 1} has an invalid or duplicate ID, kind, or stage.`);
    }
    ids.add(id);
    rows.push({
      id, code: get('code'), name: get('name'), kind, method: get('method'),
      tool_group: get('tool_group'), tool: get('tool'), ppid: get('ppid'), stage,
      owner: get('owner'), next_lot: get('next_lot'), note: get('note'),
      extra: Object.fromEntries(extras.map(({ column, index }) => [column, cells[index]])),
    });
  }
  return rows;
}

export function serializePlanTable(table: PlanTable): string {
  validateColumns(table.columns);
  const columns = [
    ...table.columns.filter(column => knownColumns.has(column)),
    ...table.columns.filter(column => !knownColumns.has(column)),
  ];
  const line = (cells: readonly string[]): string => `| ${cells.map(encodeCell).join(' | ')} |`;
  const lines = [line(columns), line(columns.map(() => '---'))];
  const ids = new Set<string>();
  for (const row of table.rows) {
    if (!row.id || ids.has(row.id) || (row.kind !== 'mi' && row.kind !== 'proc') ||
        (row.stage !== null && !isStage(row.stage))) {
      throw new Error(`Plan table row ${lines.length - 1} has an invalid or duplicate ID, kind, or stage.`);
    }
    ids.add(row.id);
    lines.push(line(columns.map(column => {
      if (knownColumns.has(column)) return String(row[column as PlanColumn] ?? '');
      return Object.prototype.hasOwnProperty.call(row.extra, column) ? row.extra[column] : '';
    })));
  }
  return lines.join(table.lineEnding) + table.remainder;
}

export function withStepGuide(text:string, sidecar:string): string {
  if (separateFrontmatter(text).body.trim()) return text;
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  return text + (text.endsWith('\n') ? '' : eol) +
    'Step 표는 같은 폴더의 ' + sidecar + '에 있어요. Excel이나 메모장으로 열 수 있어요.' + eol;
}
