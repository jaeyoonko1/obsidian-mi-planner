import assert from 'node:assert/strict';
import test from 'node:test';
import { addDays, dDay, isoWeek, todayInSeoul } from '../src/core/dates';
import { sha256, shortHash } from '../src/core/hash';
import { nextRandomId, nextSequentialId } from '../src/core/ids';
import {
  applyMark, issueFromFrontmatter, issueToFrontmatter, ISSUE_STATUS_LABELS, keyForLabel,
  markOf, noteFromFrontmatter, noteToFrontmatter, planFromFrontmatter, planToFrontmatter, stageForLabel,
} from '../src/core/model';
import { stepRisk, summarizeSetup } from '../src/core/plan/risk';
import { parsePlanTable, PLAN_COLUMNS, serializePlanTable } from '../src/core/plan/table';

test('sequential IDs honor both saved sequence and the indexed maximum', () => {
  assert.deepEqual(nextSequentialId('T', 81, ['T-0099', 'T-0100', 'N-9999']), { id: 'T-0101', sequence: 101 });
  assert.deepEqual(nextSequentialId('N', 9999, ['N-0001']), { id: 'N-10000', sequence: 10000 });
  assert.throws(() => nextSequentialId('T', Number.MAX_SAFE_INTEGER, []), /exhausted/);
});

test('random IDs have Crockford form and retry collisions', () => {
  let draws = 0;
  const id = nextRandomId('PL', id => id === 'PL-000000', () => new Uint8Array(6).fill(draws++ ? 255 : 0));
  assert.equal(id, 'PL-ZZZZZZ');
  assert.equal(draws, 2);
  for (const prefix of ['P', 'PL', 'S'] as const) {
    assert.match(nextRandomId(prefix, () => false), new RegExp(`^${prefix}-[0-9A-HJKMNP-TV-Z]{6}$`));
  }
  assert.throws(() => nextRandomId('S', () => true), /128 attempts/);
});

test('Seoul calendar days and ISO week-year boundaries', () => {
  assert.equal(todayInSeoul(Date.parse('2026-12-31T14:59:59Z')), '2026-12-31');
  assert.equal(todayInSeoul(Date.parse('2026-12-31T15:00:00Z')), '2027-01-01');
  assert.equal(addDays('2024-02-28', 1), '2024-02-29');
  assert.throws(() => addDays('2026-02-29', 1), RangeError);
  assert.equal(dDay('2026-03-01', '2026-02-28'), 1);
  assert.equal(dDay('2026-02-30', '2026-02-28'), null);
  assert.deepEqual(isoWeek('2021-01-01'), { year: 2020, week: 53, monday: '2020-12-28', sunday: '2021-01-03' });
  assert.deepEqual(isoWeek('2018-12-31'), { year: 2019, week: 1, monday: '2018-12-31', sunday: '2019-01-06' });
});

test('hash accepts UTF-8 text and binary bytes', () => {
  const hash = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
  assert.equal(sha256('abc'), hash);
  assert.equal(sha256(Uint8Array.of(97, 98, 99)), hash);
  assert.equal(sha256('합성'), sha256(new TextEncoder().encode('합성')));
  assert.equal(shortHash('abc'), hash.slice(0, 12));
  assert.throws(() => shortHash('abc', 65), RangeError);
});

test('native issue frontmatter preserves keys and synchronizes the title alias', () => {
  const raw = {
    mi_type: 'issue', mi_id: 'T-0001', level: 'custom', title: '합성 이슈',
    status: 'doing', priority: 'normal', mark: 'star', parent: '[[T-0002]]',
    aliases: ['합성 이슈', '검색 별칭'], planned: '2026-12-15', due: null, f_example: ['합성 값'],
  };
  const issue = issueFromFrontmatter(raw);
  assert.ok(issue);
  assert.deepEqual(issueToFrontmatter(issue), raw);
  assert.deepEqual(issueToFrontmatter({ ...issue, title: '새 제목' }).aliases, ['새 제목', '검색 별칭']);
  assert.equal(issueFromFrontmatter({ ...raw, status: '진행' }), null);
  assert.equal(issueFromFrontmatter({ ...raw, planned: '2026-02-30' }), null);
  assert.equal(issueFromFrontmatter({ ...raw, planned: new Date() }), null);
  assert.equal(markOf(issue), '[*]');
  assert.equal(markOf(applyMark(issue, '[x]')), '[x]');
  assert.equal(applyMark(applyMark(issue, '[x]'), '[ ]').status, 'todo');
  assert.equal(applyMark(issue, '[!]').status, 'doing');
  assert.equal(ISSUE_STATUS_LABELS.todo, '할 일');
  assert.equal(keyForLabel(ISSUE_STATUS_LABELS, '보류'), 'hold');
  assert.equal(stageForLabel('안정'), 6);
});

test('note and plan frontmatter retain native links and unknown metadata', () => {
  const note = { mi_type: 'note', mi_id: 'N-0001', mi_step: 'S-000001', mi_issue: 'T-0001', tags: ['mi'], extra: null };
  const plan = {
    mi_type: 'plan', mi_id: 'PL-000001', product: 'P-000001', plan: 'Synthetic',
    source: { file: 'synthetic.xlsx', sheet: 'Synthetic', header_row: 3, imported: '2026-12-15T10:00:00+09:00' },
    mi_pack: { owner: '합성', ver: 2 }, unknown: { key: 'value' },
  };
  const noteRecord = noteFromFrontmatter(note);
  const planRecord = planFromFrontmatter(plan);
  assert.ok(noteRecord);
  assert.ok(planRecord);
  assert.deepEqual(noteToFrontmatter(noteRecord), note);
  assert.deepEqual(planToFrontmatter(planRecord), plan);
});

test('optional note fields are tolerant without weakening identity or mutating the source', () => {
  const raw={mi_type:'note',mi_id:'N-0001',tags:' ai, mi-table, ',mi_issue:123,mi_step:[],mi_order:'bad'};
  assert.deepEqual(noteFromFrontmatter(raw),{mi_type:'note',mi_id:'N-0001',tags:['ai','mi-table']});
  assert.equal(raw.tags,' ai, mi-table, ');
  assert.deepEqual(noteFromFrontmatter({...raw,tags:[123,'#ai']})?.tags,['ai']);
  assert.equal(noteFromFrontmatter({...raw,mi_id:'T-0001'}),null);
  assert.equal(noteFromFrontmatter({...raw,mi_type:'invalid'}),null);
});

test('Plan Markdown round-trips stable IDs, escapes, extra columns and memo', () => {
  const source = String.raw`| id | kind | name | stage | unknown | __proto__ |
| --- | --- | --- | --- | --- | --- |
| G-000001 | proc | 합성 그룹 |  |  |  |
| S-000001 | mi | A\|B<br>C | 4 | literal \<br> and \\ | keep |

합성 메모
| 그대로 |
`.replace(/\r?\n/g, '\r\n');
  const table = parsePlanTable(source);
  assert.equal(table.rows[1].id, 'S-000001');
  assert.equal(table.rows[1].name, 'A|B\nC');
  assert.equal(table.rows[1].extra.unknown, 'literal <br> and \\');
  assert.equal(table.rows[1].extra.__proto__, 'keep');
  assert.equal(serializePlanTable(table), source);
  assert.equal(parsePlanTable(serializePlanTable(table)).remainder, '\r\n\r\n합성 메모\r\n| 그대로 |\r\n');
  assert.throws(() => parsePlanTable(source.replace('| 4 |', '| 7 |')), /invalid/);
  assert.throws(() => parsePlanTable(source.replace('G-000001', 'S-000001')), /duplicate/);
});

test('risk covers D-3, today, overdue, stabilized and grouped rows', () => {
  const today = '2026-12-15';
  const rows = [
    { kind: 'mi', stage: 4, next_lot: '2026-12-18' },
    { kind: 'mi', stage: 4, next_lot: '2026-12-15' },
    { kind: 'mi', stage: 4, next_lot: '2026-12-14' },
    { kind: 'mi', stage: 5, next_lot: '2026-12-14' },
    { kind: 'mi', stage: 6, next_lot: '2026-12-14' },
    { kind: 'mi', stage: 3, next_lot: '2026-12-19' },
    { kind: 'mi', stage: null, next_lot: '' },
    { kind: 'proc', stage: null, next_lot: '2026-12-14' },
  ] as const;
  assert.deepEqual(rows.map(row => stepRisk(row, today)), ['warn', 'warn', 'bad', 'ok', 'ok', 'none', 'none', 'none']);
  assert.deepEqual(summarizeSetup(rows, today), {
    total: 7, ready: 2, ratio: 2 / 7, warn: 2, bad: 1, byStage: [0, 0, 1, 3, 1, 1],
  });
  assert.equal(summarizeSetup([], today).ratio, 0);
});

test('9,549 synthetic Plan rows parse within 150 ms', context => {
  const count = 9_549;
  const fixture = [
    `| ${[...PLAN_COLUMNS, 'extra_key'].join(' | ')} |`,
    `| ${Array(PLAN_COLUMNS.length + 1).fill('---').join(' | ')} |`,
    ...Array.from({ length: count }, (_, index) => {
      const suffix = String(index).padStart(6, '0');
      return `| S-${suffix} | ${index} | A\\|B | mi | 광학 | G | T | PP | 4 | 합성 | 2026-12-16 | A<br>B | ${index} |`;
    }),
  ].join('\n');
  const measures: number[] = [];
  for (let run = 0; run < 5; run++) {
    const start = performance.now();
    const parsed = parsePlanTable(fixture);
    measures.push(performance.now() - start);
    assert.equal(parsed.rows.length, count);
    assert.equal(parsed.rows[count - 1].extra.extra_key, '9548');
  }
  context.diagnostic(`Parser timings (ms): ${measures.map(value => value.toFixed(2)).join(', ')}`);
  assert.ok(Math.max(...measures) < 150);
});
