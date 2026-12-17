import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { frontmatter, issueMarkdown, planMarkdown, repo, timestamp, writeFixture } from './vault-fixtures.mjs';

const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const product = 'P-PE2F01';
export const planSizes = [1000, 9549];
export const perfPlanPath = size => `MI/제품/합성/Plan-${size}.md`;

function stepId(number) {
  const digits = [];
  for (let i = 0; i < 6; i++) {
    digits.unshift(alphabet[number % alphabet.length]);
    number = Math.floor(number / alphabet.length);
  }
  return `S-${digits.join('')}`;
}

function planData(size, index) {
  const plan = `Plan-${size}`;
  const rows = Array.from({ length: size }, (_, row) => {
    const number = 100000 + row;
    if (row > 0 && row % 20 === 0) {
      return { id: `G-${number}`, code: number, name: 'Synthetic process', kind: 'proc' };
    }
    return {
      id: stepId(index * 10000 + row), code: number, name: '2D INSP', kind: 'mi',
      meth: '광학 검사', tg: 'OP', tool: 'OP-12', ppid: 'SYN', stage: row % 6 + 1,
      owner: '나', lot: row % 2 === 0 ? '2026-12-20' : '', note: row === 0 ? 'O22-000' : '',
    };
  });
  const source = { file: '성능_합성.xlsx', sheet: plan, header_row: 3, imported: timestamp };
  return { fields: { mi_id: `PL-PE2F0${index}`, product, plan, source, mi_pack: { owner: '합성', ver: 1 } }, rows };
}

export function planFixture(size, index) {
  const { fields, rows } = planData(size, index);
  return planMarkdown(fields, rows);
}

export function planSidecarFixture(size, index) {
  const { fields, rows } = planData(size, index);
  const { plan } = fields;
  const stepsFile = `${plan}.steps.tsv`;
  const row = values => values.map(value => String(value ?? '').replace(/\\|\t|\r\n?|\n/g, character => {
    if (character === '\\') return '\\\\';
    if (character === '\t') return '\\t';
    return '\\n';
  })).join('\t');
  const header = ['id', 'code', 'name', 'kind', 'method', 'tool_group', 'tool', 'ppid', 'stage', 'owner', 'next_lot', 'note'];
  const data = rows.map(step => row([
    step.id, step.code, step.name, step.kind, step.meth, step.tg, step.tool, step.ppid, step.stage, step.owner, step.lot, step.note,
  ]));
  return [
    [perfPlanPath(size), frontmatter({ mi_type: 'plan', ...fields, steps_file: stepsFile })],
    [`MI/제품/합성/${stepsFile}`, [row(header), ...data].join('\n') + '\n'],
  ];
}

export async function generatePerf(output = join(repo, 'perf-vault'), options = {}) {
  const files = options.markdownControl
    ? planSizes.map((size, index) => [perfPlanPath(size), planFixture(size, index)])
    : planSizes.flatMap((size, index) => planSidecarFixture(size, index));
  files.push(['MI/제품/합성/_제품.md', frontmatter({ mi_type: 'product', mi_id: product, name: '합성' })]);
  for (let index = 1; index <= 5000; index++) {
    const number = String(index).padStart(4, '0');
    files.push([`MI/노트/합성/N-${number}.md`, frontmatter({ mi_type: 'note', mi_id: `N-${number}`, mi_order: index, tags: ['mi'] },
      `# 성능 검증 합성 노트 ${number}\n\n- 관련 이슈 [[T-${String((index - 1) % 1000 + 1).padStart(4, '0')}]]`)]);
  }
  for (let index = 1; index <= 1000; index++) {
    const id = `T-${String(index).padStart(4, '0')}`;
    files.push([`MI/이슈/${id}.md`, issueMarkdown({ id, title: `성능 검증 합성 이슈 ${id}` },
      { level: 'issue', order: index, status: 'todo', priority: 'normal' })]);
  }
  for (let start = 0; start < files.length; start += 128) {
    await Promise.all(files.slice(start, start + 128).map(([path, text]) => writeFixture(output, path, text)));
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await generatePerf(process.argv[2] && resolve(process.argv[2]));
}
