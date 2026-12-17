import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const repo = fileURLToPath(new URL('../', import.meta.url));
export const timestamp = '2026-12-15T09:00:00+09:00';

export async function writeFixture(root, path, content) {
  const file = join(root, path);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, content);
}

export function frontmatter(fields, body = '') {
  const properties = Object.entries(fields).map(([key, value]) => `${key}: ${value === '' ? '' : JSON.stringify(value)}`.trimEnd());
  return ['---', ...properties, '---', body].join('\n').trimEnd() + '\n';
}

export function issueMarkdown(issue, fields) {
  return frontmatter({
    mi_type: 'issue', mi_id: issue.id, title: issue.title, aliases: [issue.title],
    level: fields.level, parent: issue.parent ? `[[${issue.parent}]]` : '', mi_order: fields.order,
    status: fields.status, priority: fields.priority, mark: issue.mark ?? '', planned: issue.planned ?? '',
    due: issue.due ?? '', requester: issue.req ?? '', step: issue.step ?? '', created: timestamp, updated: timestamp,
  }, issue.memo);
}

const columns = ['id', 'code', 'name', 'kind', 'method', 'tool_group', 'tool', 'ppid', 'stage', 'owner', 'next_lot', 'note'];
function planCells(row) {
  return [row.id, row.code, row.name, row.kind, row.meth, row.tg, row.tool, row.ppid, row.stage, row.owner, row.lot, row.note];
}

function tableRow(cells) {
  return `| ${cells.map(cell => String(cell ?? '').replaceAll('|', '\\|').replace(/\r\n?|\n/g, '<br>')).join(' | ')} |`;
}

export function planMarkdown(fields, rows) {
  const data = rows.map(row => tableRow(planCells(row)));
  return frontmatter({ mi_type: 'plan', ...fields }, [tableRow(columns), tableRow(columns.map(() => '---')), ...data].join('\n'));
}

export function planSidecar(rows) {
  const encode = cell => String(cell ?? '').replaceAll('\\', '\\\\').replaceAll('\t', '\\t').replace(/\r\n?|\n/g, '\\n');
  return [columns.join('\t'), ...rows.map(row => planCells(row).map(encode).join('\t')), ''].join('\n');
}
