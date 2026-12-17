import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { promisify } from 'node:util';

const repo = resolve('..');
const canonical = join(repo, 'sample-vault');
let scratch: string;
let sample: string;

before(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'mi-planner-unit-'));
  sample = join(scratch, 'sample-vault');
  await promisify(execFile)(process.execPath, [join(repo, 'tools/gen-sample.mjs'), sample]);
});

after(async () => {
  if (scratch) await rm(scratch, { recursive: true, force: true, maxRetries: 3 });
});

async function files(root: string, path = ''): Promise<string[]> {
  const entries = await readdir(join(root, path), { withFileTypes: true });
  const children = await Promise.all(entries.map(entry => {
    const relative = join(path, entry.name);
    return entry.isDirectory() ? files(root, relative) : relative;
  }));
  return children.flat().sort();
}

test('generator reproduces the checked-in vault and enables MI-Planner', async () => {
  const generated = await files(sample, 'MI');
  assert.deepEqual(await files(canonical, 'MI'), generated);
  for (const path of [...generated, '.obsidian/community-plugins.json', '.obsidian/app.json']) {
    assert.deepEqual(await readFile(join(sample, path)), await readFile(join(canonical, path)), path);
  }
  assert.deepEqual(JSON.parse(await readFile(join(sample, '.obsidian/community-plugins.json'), 'utf8')), ['mi-planner']);
});

test('issues preserve the mockup IDs and frontmatter, with T-0516 isolated to QA', async () => {
  const mockup = await readFile(join(repo, 'design/mi-obsidian-mockup.html'), 'utf8');
  const ids = [...mockup.matchAll(/\bI\('(T-\d{4})',/g)].map(([, id]) => `${id}.md`).sort();
  const issuePath = join(sample, 'MI', '이슈');
  assert.equal(ids.length, 21);
  assert.deepEqual((await readdir(issuePath)).sort(), ids);
  assert.ok(!ids.includes('T-0516.md'));
  const fixture = await readFile(join(repo, 'qa/fixtures/T-0516.md'), 'utf8');
  assert.match(fixture, /^mi_id: T-0516$/m);

  const issue = await readFile(join(issuePath, 'T-0509.md'), 'utf8');
  assert.match(issue, /^---\nmi_type: "issue"\nmi_id: "T-0509"\n/);
  assert.match(issue, /^title: "설비사 간 검출력 비교"\naliases: \["설비사 간 검출력 비교"\]$/m);
  assert.match(issue, /^level: "issue"\nparent: "\[\[T-0503\]\]"$/m);
  assert.match(issue, /^status: "doing"\npriority: "normal"$/m);
  assert.match(issue, /^step: "S-28JT97"$/m);
  assert.match(issue, /\n---\n동일 시편 외곽에서 설비 B 검출 건수가 많음\./);
});

test('journal and note serialization preserve issue links, inline formatting, and attachments', async () => {
  assert.equal((await files(sample, 'MI/일지')).length, 5);
  assert.equal((await files(sample, 'MI/노트')).length, 4);
  const journal = await readFile(join(sample, 'MI/일지/2026/2026-12-15.md'), 'utf8');
  assert.match(journal, /^mi_id: "jr\/2026-12-15"$/m);
  assert.match(journal, /^- \*\*09:10\*\* S-28JT97/m);
  assert.match(journal, /^  - 같은 위치 ==3점 재측정==, 정리는 \[\[TSV Reveal 설비사 간 검출력 비교\]\]$/m);
  assert.match(journal, /^  - \[\*\] 외곽 오검출 원인 분류 \[\[T-0510\]\]$/m);
  assert.match(journal, /^- \[x\] 기준 시편 이미지 정리 \[\[T-0517\]\]$/m);

  const note = await readFile(join(sample, 'MI/노트/MI 공정업무/설비사 평가/TSV Reveal 설비사 간 검출력 비교.md'), 'utf8');
  assert.match(note, /^mi_id: "N-0001"$/m);
  assert.match(note, /^!\[\[MI\/첨부\/w03-edge-compare\.png\|480\]\]$/m);
  const chart = await readFile(join(sample, 'MI/첨부/w03-edge-compare.png'));
  assert.equal(chart.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(chart.readUInt32BE(16), 480);
  const table = JSON.parse(/```mi-excel-table\n([\s\S]*?)\n```/.exec(note)?.[1] ?? 'null');
  assert.equal(table.version, 1);
  assert.deepEqual(table.rows[3].cells.map((cell: { displayText: string }) => cell.displayText), ['외곽 5mm 링', '96', '132', '+38%']);
});

test('Plan sidecars retain the mockup Step IDs and architecture header', async () => {
  const mockup = await readFile(join(repo, 'design/mi-obsidian-mockup.html'), 'utf8');
  const initialPlans = mockup.slice(mockup.indexOf('const PLANS='), mockup.indexOf('const STEPS='));
  const expected = [...initialPlans.matchAll(/\bmk\('(S-[0-9A-HJKMNP-TV-Z]{6})',/g)].map(([, id]) => id).sort();
  assert.equal(expected.length, 23);
  const productFiles = await files(sample, 'MI/제품');
  const products = productFiles.filter(path => path.endsWith('_제품.md'));
  const plans = productFiles.filter(path => path.endsWith('.md') && !path.endsWith('_제품.md'));
  const sidecars = productFiles.filter(path => path.endsWith('.steps.tsv'));
  assert.equal(products.length, 3);
  assert.equal(plans.length, 4);
  assert.equal(sidecars.length, 4);
  const ids: string[] = [];
  for (const path of plans) {
    const plan = await readFile(join(sample, path), 'utf8');
    assert.match(plan, /^mi_id: "PL-[0-9A-HJKMNP-TV-Z]{6}"$/m);
    assert.match(plan, /^product: "P-[0-9A-HJKMNP-TV-Z]{6}"$/m);
    const sidecarPath = path.replace(/\.md$/, '.steps.tsv');
    assert.match(plan, /^steps_file: ".+\.steps\.tsv"$/m);
    assert.ok(plan.includes(`steps_file: "${sidecarPath.split(/[/\\]/).at(-1)}"`));
    const tsv = await readFile(join(sample, sidecarPath), 'utf8');
    assert.ok(tsv.startsWith('id\tcode\tname\tkind\tmethod\ttool_group\ttool\tppid\tstage\towner\tnext_lot\tnote\n'));
    ids.push(...[...tsv.matchAll(/^(S-[0-9A-HJKMNP-TV-Z]{6})\t/gm)].map(([, id]) => id));
  }
  assert.deepEqual(ids.sort(), expected);
  assert.equal(new Set(ids).size, ids.length);
});
