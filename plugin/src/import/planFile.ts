
import type { Data, Plan, RecordFields, Step, Write } from '../contract';
import { PLAN_COLUMNS, parsePlanRows, parsePlanTable, withStepGuide, type PlanTable } from '../core/plan/table';
import { splitDocument } from '../data/markdown';
import { importColumns } from './mapping';
import { safeSegment } from './zip';

export function pathSegment(value: string): boolean {
  return value === value.trim() && value.length <= 140 && safeSegment(value) && !value.startsWith('.');
}

export function patchHeader(text: string, key: 'source' | 'mi_pack' | 'steps_file', value: RecordFields | string): string {
  const { prefix, body } = splitDocument(text);
  if (!prefix) throw new Error('파일의 속성 머리글을 확인하세요.');
  const eol = prefix.includes('\r\n') ? '\r\n' : '\n';
  const lines = prefix.split(/\r?\n/);
  const close = lines.findIndex((line, index) => index > 0 && /^---[ \t]*$/.test(line));
  const start = lines.findIndex((line, index) => index < close && new RegExp('^' + key + '\\s*:').test(line));
  const replacement = key + ': ' + JSON.stringify(value);
  if (start < 0) lines.splice(close, 0, replacement);
  else {
    let end = start + 1;
    while (end < close && /^[ \t]+\S/.test(lines[end])) end++;
    lines.splice(start, end - start, replacement);
  }
  const output = lines.join(eol);
  const checked = splitDocument(output).fields[key];
  const valid = typeof value === 'string' ? checked === value : !!checked && typeof checked === 'object'
    && Object.entries(value).every(([field, input]) => (checked as RecordFields)[field] === input);
  if (!valid) {
    throw new Error('파일의 ' + key + ' 속성을 갱신할 수 없어요. 원문을 확인하세요.');
  }
  return output + (output.endsWith(eol) || !body ? '' : eol) + body;
}

export function frontmatter(fields: RecordFields): string {
  return '---\n' + Object.entries(fields).map(([key, value]) => key + ': ' + JSON.stringify(value)).join('\n') + '\n---\n';
}

function tsvTable(text: string): PlanTable {
  const lines = text.replace(/\r?\n$/, '').split(/\r?\n/);
  const split = (line: string) => line.split('\t').map(value => value.replace(/\\([\\tn])/g,
    (_, escape: string) => escape === 't' ? '\t' : escape === 'n' ? '\n' : '\\'));
  const columns = split(lines.shift() ?? '');
  return { columns, rows: parsePlanRows(columns, lines.map(split)), lineEnding: text.includes('\r\n') ? '\r\n' : '\n', remainder: '' };
}

function rowsFromTable(table: PlanTable): Step[] {
  return table.rows.map(({ extra, stage, ...values }) => ({ ...extra, ...values, stage: stage === null ? '' : String(stage) }));
}

export interface Snapshot {
  original: string;
  leading: string;
  table: PlanTable;
  rows: Step[];
  sidecar?: { path: string; original: string };
}

export async function snapshotPlan(data: Data, plan: Plan): Promise<Snapshot> {
  const original = await data.read(plan.path);
  if (original === null) throw new Error('Plan 파일이 바뀌었어요. 다시 열어 주세요.');
  const { fields, body } = splitDocument(original);
  const leading = /^(?:[ \t]*\r?\n)*/.exec(body)![0];
  if (typeof fields.steps_file === 'string') {
    if (!pathSegment(fields.steps_file) || !fields.steps_file.endsWith('.steps.tsv')) throw new Error('Step 옆 파일 경로를 확인하세요.');
    const path = plan.path.slice(0, plan.path.lastIndexOf('/') + 1) + fields.steps_file;
    const tsv = await data.read(path);
    if (tsv === null) throw new Error('Step 옆 파일을 찾을 수 없어요.');
    const table = tsvTable(tsv);
    return { original, leading, table, rows: rowsFromTable(table), sidecar: { path, original: tsv } };
  }
  const table = parsePlanTable(body);
  return { original, leading, table, rows: rowsFromTable(table) };
}

function checkedText(text: string): string {
  if (new TextEncoder().encode(text).length > 4 * 1024 * 1024) throw new Error('Plan이 4MB를 넘어요. 시트를 나눠 반영하세요.');
  return text;
}

export function importWrites(plan: Plan, snapshot: Snapshot | undefined, rows: Step[], source: RecordFields | null): Write[] {
  const columns = importColumns(rows, snapshot?.table.columns ?? PLAN_COLUMNS);
  const eol = snapshot?.table.lineEnding ?? '\n';
  parsePlanRows(columns, rows.map(row => columns.map(key => row[key] ?? '')));
  if (!snapshot) {
    const sidecar = plan.plan + '.steps.tsv';
    const text = frontmatter({ mi_type: 'plan', mi_id: plan.id, product: plan.productId, plan: plan.plan,
      mi_pack: { owner: plan.owner, ver: plan.packVer }, ...(source && { source }), steps_file: sidecar });
    return [
      { path: plan.path.slice(0, plan.path.lastIndexOf('/') + 1) + sidecar, text: formatTsv(columns, rows, '\n'), expected: null },
      { path: plan.path, text: checkedText(withStepGuide(text,sidecar)), expected: null },
    ];
  }
  if (!source) throw new Error('기존 Plan을 바꾸려면 가져올 파일을 선택하세요.');
  const updated = patchHeader(snapshot.original, 'source', source);
  if (!snapshot.sidecar) {
    const sidecar = plan.path.slice(plan.path.lastIndexOf('/') + 1).replace(/\.md$/i, '.steps.tsv');
    if (!pathSegment(sidecar) || !sidecar.endsWith('.steps.tsv')) throw new Error('Plan Step 옆 파일 이름을 확인하세요.');
    const memo = snapshot.table.remainder.replace(/^\r?\n/, '');
    const text = splitDocument(patchHeader(updated, 'steps_file', sidecar)).prefix + snapshot.leading + memo;
    return [
      { path: plan.path.slice(0, plan.path.lastIndexOf('/') + 1) + sidecar, text: formatTsv(columns, rows, eol), expected: null },
      { path: plan.path, text: checkedText(withStepGuide(text,sidecar)), expected: snapshot.original },
    ];
  }
  const tsvEol = snapshot.sidecar.original.includes('\r\n') ? '\r\n' : '\n';
  return [
    { path: snapshot.sidecar.path, text: formatTsv(columns, rows, tsvEol), expected: snapshot.sidecar.original },
    { path: plan.path, text: checkedText(withStepGuide(updated,snapshot.sidecar.path.split('/').at(-1)!)), expected: snapshot.original },
  ];
}

function formatTsv(columns: string[], rows: Step[], eol: string): string {
  const escape = (value: string) => value.replace(/\\|\t|\r\n?|\n/g, char => {
    if (char === '\\') return '\\\\';
    return char === '\t' ? '\\t' : '\\n';
  });
  const line = (values: string[]) => values.map(escape).join('\t');
  return checkedText([line(columns), ...rows.map(row => line(columns.map(key => row[key] ?? '')))].join(eol) + eol);
}
