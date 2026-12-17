import { mkdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { fromMockupChart } from './sample-chart.mjs';
import { frontmatter, issueMarkdown, planSidecar, repo, timestamp, writeFixture } from './vault-fixtures.mjs';

const levels = ['epic', 'type', 'project', 'issue'];
const statuses = { 할일: 'todo', 진행: 'doing', 보류: 'hold', 완료: 'done' };
const priorities = { 높음: 'high', 보통: 'normal', 낮음: 'low' };
const markers = { todo: ' ', star: '*', urgent: '!', done: 'x' };
const productIds = { 'DEMO-HBM12': 'P-3QK8ZA', 'DEMO-HBM16': 'P-M4K2JE', 'DEMO-3DTV': 'P-F6T2V7' };
const planIds = { 'DEMO-HBM12/R12A': 'PL-7W2D4M', 'DEMO-HBM12/R12B': 'PL-5G8M1Q', 'DEMO-HBM16/R16A': 'PL-9J4F6T', 'DEMO-3DTV/TV01': 'PL-K6V3DZ' };

export async function readMockup() {
  const source = (await readFile(join(repo, 'design/mi-obsidian-mockup.html'), 'utf8')).replaceAll('\r\n', '\n');
  const declarations = [
    'const TODAY=', 'const I=', 'let issues=', 'const mk=', 'const grp=', 'const PLANS=',
    'const L=', 'const JR=', 'const NOTES=', 'let TREE=',
  ];
  const dataSource = declarations.map(prefix => {
    const start = source.indexOf(`\n${prefix}`);
    const end = source.indexOf(';\n', start);
    if (start < 0 || end < 0) throw new Error(`Missing mockup declaration: ${prefix}`);
    return source.slice(start, end + 1);
  }).join('\n');
  let nextLine = 0;
  const data = runInNewContext(`${dataSource}\nJSON.stringify({ issues, PLANS, JR, NOTES, TREE })`, {
    uid: () => ++nextLine,
  }, { timeout: 1000, contextCodeGeneration: { strings: false, wasm: false } });
  return { ...JSON.parse(data), source };
}

function issueFiles(issues) {
  const siblingOrders = new Map();
  return issues.map(issue => {
    const order = siblingOrders.get(issue.parent) ?? 0;
    siblingOrders.set(issue.parent, order + 1);
    return [`MI/이슈/${issue.id}.md`, issueMarkdown(issue, {
      level: levels[issue.level], order, status: statuses[issue.status], priority: priorities[issue.pri],
    })];
  });
}

function excelBlock(source) {
  const table = /tbl:\(\)=>`[^\n]*?<table class="xt">(.*?)<\/table>/.exec(source)?.[1];
  if (!table) throw new Error('Missing mockup Excel table.');
  const rows = [...table.matchAll(/<tr>(.*?)<\/tr>/g)].map(([, row], index) => ({
    id: `r${index + 1}`,
    cells: [...row.matchAll(/<t[hd]>(.*?)<\/t[hd]>/g)].map(([, displayText]) => ({
      displayText,
      value: /^\d+$/.test(displayText) ? { type: 'number', raw: displayText } : { type: 'text', raw: displayText },
    })),
  }));
  return `\`\`\`mi-excel-table\n${JSON.stringify({ version: 1, id: 't1', columns: ['c1', 'c2', 'c3', 'c4'], rows }, null, 2)}\n\`\`\``;
}

function documentBody(lines, table) {
  return lines.map(line => {
    const indent = '  '.repeat(line.d);
    if (line.k === 'img') return `${indent}![[MI/첨부/w03-edge-compare.png|480]]`;
    if (line.k === 'tbl') return `\n${table}\n`;
    const text = line.h.replace(/<b>(.*?)<\/b>/g, '**$1**').replace(/<mark>(.*?)<\/mark>/g, '==$1==')
      .replace(/<span class="meta">(.*?)<\/span>/g, '$1');
    if (line.m) return `${indent}- [${markers[line.m]}] ${text}${line.t ? ` [[${line.t}]]` : ''}`;
    const prefix = { p: '', b: '- ', h2: '## ' }[line.k];
    if (prefix === undefined) throw new Error(`Unknown mockup line type: ${line.k}`);
    return `${indent}${prefix}${text}`;
  }).join('\n');
}

function noteFiles(tree, notes, table) {
  const files = [];
  const folderOrder = {};
  function visit(nodes, folder) {
    nodes.forEach((node, index) => {
      if (node.type === 'note') {
        const note = notes[node.ref];
        const number = Number(note.id.slice(2));
        const fields = { mi_type: 'note', mi_id: `N-${String(number).padStart(4, '0')}`, mi_order: index, tags: ['mi'] };
        if (note.step) fields.mi_step = note.step;
        files.push([`${folder}/${note.title}.md`, frontmatter(fields, documentBody(note.lines, table))]);
      } else {
        const child = `${folder}/${node.name}`;
        folderOrder[child] = index;
        visit(node.kids, child);
      }
    });
  }
  visit(tree.filter(node => node.type === 'sec' && node.name !== '일지'), 'MI/노트');
  return { files, folderOrder };
}

function productFiles(plans) {
  const files = new Map();
  for (const [key, definition] of Object.entries(plans)) {
    const { product, plan, owner, pack, packAt, rows } = definition;
    const mi_pack = { owner, ver: Number(pack.slice(1)) };
    const productPath = `MI/제품/${product}/_제품.md`;
    if (!files.has(productPath)) {
      files.set(productPath, frontmatter({ mi_type: 'product', mi_id: productIds[product], name: product,
        mi_pack: { ...mi_pack, exported: `2026-${packAt.replace('/', '-')}T18:02:00+09:00` } }));
    }
    const source = { file: `${product}_공정흐름_합성.xlsx`, sheet: plan, header_row: 3, imported: timestamp };
    const stepsFile = `${plan}.steps.tsv`;
    files.set(`MI/제품/${key}.md`, frontmatter({ mi_type: 'plan', mi_id: planIds[key], product: productIds[product],
      plan, source, mi_pack, steps_file: stepsFile }));
    files.set(`MI/제품/${product}/${stepsFile}`, planSidecar(
      rows.map(row => row.kind === 'proc' ? { ...row, id: `G-${row.code}` } : row)));
  }
  return files;
}

export async function generateSample(output = join(repo, 'sample-vault')) {
  const { issues, JR, NOTES, PLANS, TREE, source } = await readMockup();
  const notes = noteFiles(TREE, NOTES, excelBlock(source));
  const journal = Object.entries(JR).map(([day, lines]) => [
    `MI/일지/${day.slice(0, 4)}/${day}.md`, frontmatter({ mi_type: 'journal', mi_id: `jr/${day}` }, documentBody(lines)),
  ]);
  const json = data => `${JSON.stringify(data, null, 2)}\n`;
  const files = [
    ...issueFiles(issues), ...journal, ...notes.files, ...productFiles(PLANS),
    ['MI/첨부/w03-edge-compare.png', fromMockupChart(source)],
    ['MI/.mi/ids.json', json({ T: Math.max(...issues.map(issue => Number(issue.id.slice(2)))), N: Object.keys(NOTES).length })],
    ['MI/.mi/tree.json', json(notes.folderOrder)],
    ['.obsidian/community-plugins.json', json(['mi-planner'])],
    ['.obsidian/app.json', json({ attachmentFolderPath: 'MI/첨부', alwaysUpdateLinks: true })],
  ];
  await Promise.all([
    ...files.map(([path, content]) => writeFixture(output, path, content)),
    ...Object.keys(notes.folderOrder).map(path => mkdir(join(output, path), { recursive: true })),
  ]);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await generateSample(process.argv[2] && resolve(process.argv[2]));
}
