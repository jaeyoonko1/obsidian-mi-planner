
import assert from 'node:assert/strict';
import test from 'node:test';
import { deflateRawSync } from 'node:zlib';
import type { Step } from '../src/contract';
import { sha256 } from '../src/core/hash';
import { Plans } from '../src/data/plans';
import type { Store } from '../src/data/store';
import { parseTsv } from '../src/import/clipboard';
import { detectHeader, guessColumns } from '../src/import/headers';
import { defaultRule, mapRows, previewImport, importTargets, targetKey } from '../src/import/mapping';
import { crc32, readZip, safeSegment, writeZip } from '../src/import/zip';
import { excelDate, type Sheet } from '../src/import/xlsx';
import { buildPack, packLogPath, packWrites, previewPack, unpack } from '../src/pack/pack';

const enc = new TextEncoder();
const dec = new TextDecoder();
const mockFields = (text: string) => JSON.parse(text.replace(/^\uFEFF/, ''));
const strings = (values: Record<string, string>) => new Map(Object.entries(values).map(([key, value]) => [key, enc.encode(value)]));

function step(code: string, fields: Partial<Step> = {}): Step {
  return { id: 'S-' + code, code, name: code, kind: 'mi', stage: '4', owner: '합성 담당', next_lot: '2026-12-18',
    tool_group: '', method: '검사', tool: '', ppid: '', note: '기존 메모', ...fields };
}

function sheet(rows: string[][]): Sheet {
  return { name: '합성 Plan', rows, rowNumbers: rows.map((_, index) => index + 1) };
}

test('loop2 Excel destination is independent of the sheet and scoped to its product', () => {
  const plans = ['A','B','C'].map(plan => ({ productName: '제품', plan }));
  plans.push({ productName: '다른 제품', plan: 'D' });
  for (const name of ['계획','B']) {
    const options = importTargets({product:'제품', plan:name}, plans, plans[0]);
    assert.equal(options.preferred, targetKey('제품','A'));
    assert.deepEqual([...options.existing.values()], ['A','B','C']);
    assert.equal(options.suggestion, name === 'B' ? 'B' : '');
  }
  assert.equal(importTargets({product:'다른 제품',plan:'D'}, plans, plans[0]).preferred, targetKey('다른 제품','D'));
});

test('I1 · opt-in estimates use numeric neighbours and leave ambiguous codes unclassified', () => {
  const current = [step('100000',{kind:'proc'}),step('100010'),step('100030'),step('900000',{kind:'proc'}),step('900010')];
  const input = sheet([['Step','PPID'],['100010',''],['100030','R'],['700010',''],['100020',''],['?','']]);
  const mapped = mapRows(input, 0, guessColumns(input.rows[0]), '제품', 'all-mi');
  const preview = previewImport(mapped,current,{estimate:true});
  assert.deepEqual(preview.rows.map(r=>r.code),['?','100000','100010','100020','100030','700010','900000','900010']);
  assert.deepEqual(preview.counts,{new:3,changed:1,same:1,missing:2,review:0});
  assert.equal(preview.affected,6);
  assert.equal(previewImport(mapped,preview.rows).changed,false);
  const unsorted = previewImport(mapped.slice(3,4),[step('30'),step('10')]);
  assert.deepEqual(unsorted.rows.map(r=>r.code),['30','10','100020']);
});

test('loop1 D5 maps Korean process sheets with only a product name', () => {
  const input = sheet([['Step', '공정명', '장비', 'PPID', '담당자', '비고'], ['001', '검사', 'A', 'B', '합성', '확인']]);
  const columns = guessColumns(input.rows[0]);
  assert.deepEqual(columns, { code: 0, name: 1, tool: 2, ppid: 3, owner: 4, note: 5 });
  const rows = mapRows(input, 0, columns, '제품 A', defaultRule(columns));
  assert.equal(rows[0].plan, input.name);
  const preview = previewImport(rows, []);
  assert.equal(preview.affected, 1);
  assert.equal(preview.rows[0].kind, 'mi');
  assert.equal(preview.rows[0].owner, '합성');
  assert.equal(defaultRule({ method: 0 }), 'method');
});

test('loop1 D5 accepts every Step header variant and keeps explicit Plan and group columns', () => {
  for (const [field, variants] of Object.entries({
    code: ['Step', '스텝', 'Step No', '공정번호'], name: ['공정명', '공정', 'Step명', '이름'],
    tool: ['장비', '설비'], owner: ['담당자', '담당', 'Owner'], ppid: ['PPID', 'Recipe', '레시피'],
    note: ['비고', '메모', 'Remark'],
  })) for (const label of variants) assert.deepEqual(guessColumns([label]), { [field]: 0 }, label);
  assert.deepEqual(guessColumns(['공정명', '공정 묶음', '공정 Plan', 'Step']), { name: 0, group: 1, plan: 2, code: 3 });
});

test('loop1 D5 automatic owners apply to new rows without replacing existing assignments', () => {
  const input = sheet([['Step', '담당자'], ['01', ''], ['02', '합성 신규']]);
  const rows = mapRows(input, 0, guessColumns(input.rows[0]), '제품 A', 'all-mi');
  const preview = previewImport(rows, [step('01')], { preserveOwner: true });
  assert.deepEqual(preview.rows.map(row => row.owner), ['합성 담당', '합성 신규']);
  assert.equal(previewImport(rows, [step('01')]).rows[0].owner, '');
});

test('Excel header aliases, carry-forward and first row of a new product', () => {
  const input = sheet([
    ['작성 안내'], ['제품명', '공정 Plan', 'STEP_ID', 'Step', 'MODULE', 'MI_TYPE', '다음 Lot'],
    ['제품 A', 'Plan 1', '010020', '검사', '묶음 1', '광학 검사', '46371'],
    ['', '', '010030', '계측', '', '계측', ''],
    ['제품 B', '', '010040', '후공정', '', '검사', '2026-12-16'],
  ]);
  const header = detectHeader(input.rows);
  assert.deepEqual(header, { index: 1, score: 7 });
  const rows = mapRows(input, header.index, guessColumns(input.rows[header.index]), '', 'method');
  assert.deepEqual(rows.map(row => [row.product, row.plan, row.group, row.code]), [
    ['제품 A', 'Plan 1', '묶음 1', '010020'],
    ['제품 A', 'Plan 1', '', '010030'],
    ['제품 B', '합성 Plan', '', '010040'],
  ]);
  assert.equal(rows[0].patch.name, '검사');
  assert.equal(rows[0].patch.next_lot, '2026-12-15');
});

test('identifier display values follow column mapping without changing date serials or numeric stages', () => {
  const input = sheet([['Step','제품','PPID','Lot','셋업'],['14','71','1234','32','2']]);
  input.display = {1:['000014','000071','001234','000032','000002']};
  const columns = guessColumns(input.rows[0]);
  const [row] = mapRows(input,0,columns,'기본','all-mi');
  assert.deepEqual([row.code,row.product,row.patch.ppid,row.patch.next_lot,row.patch.stage],
    ['000014','000071','001234','000032','2']);
  assert.match(previewImport([row],[]).results[0].display!,/PPID 1234 → 001234/);
  const [remapped] = mapRows(input,0,{code:2,ppid:0,stage:4},'기본','all-mi');
  assert.deepEqual([remapped.code,remapped.patch.ppid,remapped.product],['001234','000014','기본']);
});

test('Excel preview classifies changes and keeps stable IDs, local fields and absent rows', () => {
  const current = [step('01', { ppid: 'A' }), step('02', { ppid: 'B' }), step('03')];
  const input = sheet([
    ['Step Code', 'PPID', '비고 외'], ['01', 'X', '보조 값'], ['02', 'B', ''], ['04', 'D'], ['04', 'E'], ['', 'F'],
  ]);
  const mapped = mapRows(input, 0, guessColumns(input.rows[0]), '제품 A', 'all-mi');
  const change = previewImport(mapped, current);
  assert.deepEqual(change.results.map(row => row.result), ['changed', 'same', 'new', 'review', 'review', 'missing']);
  assert.deepEqual(change.rows.map(row => [row.code, row.ppid]), [['01', 'X'], ['02', 'B'], ['03', ''], ['04', 'D']]);
  assert.equal(change.rows[0].id, current[0].id);
  assert.equal(change.rows[0].owner, '합성 담당');
  assert.equal(change.rows[0].stage, '4');
  assert.equal(change.rows[0].next_lot, '2026-12-18');
  assert.equal(change.rows[0].note, '기존 메모');
  assert.equal(change.rows[0].import_extra, '비고 외: 보조 값');
  assert.equal(change.rows[2].stale, 'true');
  assert.equal(current[2].stale, undefined);
  assert.match(change.rows[3].id, /^S-[0-9A-Z]{6}$/);
  assert.equal(previewImport(mapped, change.rows).changed, false);
});

test('Excel explicit assignments clear cell values and invalid dates do not alter stored values', () => {
  const input = sheet([['code', '담당', '셋업', '다음 Lot', '메모'], ['01', '', '안정', '', ''], ['02', '', '2', '2026-02-30', '']]);
  const current = [step('01'), step('02')];
  const result = previewImport(mapRows(input, 0, guessColumns(input.rows[0]), '제품 A', 'all-mi'), current);
  assert.deepEqual(result.rows.map(row => [row.owner, row.stage, row.next_lot, row.note]), [
    ['', '6', '', ''], ['합성 담당', '4', '2026-12-18', '기존 메모'],
  ]);
  assert.match(result.results[1].detail, /다음 Lot/);
});

test('Excel allocates and retains distinct process groups, and stamps missing rows only from a valid source', () => {
  const input = sheet([['code', 'group', 'method'], ['10', 'A', '검사'], ['11', '', '검사'], ['20', 'B', '측정']]);
  const mapped = mapRows(input, 0, guessColumns(input.rows[0]), '제품 A', 'method');
  const first = previewImport(mapped, []);
  const second = previewImport(mapped, first.rows);
  const third = previewImport([{ ...mapped[0], problem: '오류' }], first.rows);
  assert.deepEqual(first.rows.map(row => [row.kind, row.code]), [
    ['mi', '11'], ['proc', 'A'], ['mi', '10'], ['proc', 'B'], ['mi', '20'],
  ]);
  assert.equal(second.changed, false);
  assert.equal(third.changed, false);
  assert.deepEqual(third.rows, first.rows);
});

test('Excel TSV quotes, CRLF and serial dates', () => {
  assert.deepEqual(parseTsv('Step\t설명\r\n01\t"줄\t하나\r\n그리고 ""둘"""\r\n02\t\r\n'),
    [['Step', '설명'], ['01', '줄\t하나\r\n그리고 "둘"'], ['02', '']]);
  assert.throws(() => parseTsv('A\t"잘못 닫힌 값'), /따옴표/);
  assert.equal(excelDate('1'), '1900-01-01');
  assert.equal(excelDate('59'), '1900-02-28');
  assert.equal(excelDate('60'), '');
  assert.equal(excelDate('61'), '1900-03-01');
  assert.equal(excelDate('0.5', true), '1904-01-01');
  assert.equal(excelDate('2026/2/3'), '2026-02-03');
});

test('The native Plan writer coalesces ten Step changes into one TSV write', async () => {
  const path = 'MI/제품/합성/Plan 1.md';
  const sidecar = 'MI/제품/합성/Plan 1.steps.tsv';
  const markdown = '---\n{"steps_file":"Plan 1.steps.tsv"}\n---\n합성 Plan 메모\n';
  const content = new Map([
    [path, markdown],
    [sidecar, 'id\tkind\tstage\n' + Array.from({ length: 10 }, (_, index) => 'S-' + index + '\tmi\t2\n').join('')],
  ]);
  const committed: string[] = [];
  const writer = {
    read: async (path: string) => content.get(path) ?? null,
    enqueue: <T>(work: () => Promise<T>) => work(),
    commitQueued: async (_label: string, writes: { path: string; text: string; expected: string }[]) => {
      for (const write of writes) {
        assert.equal(content.get(write.path), write.expected);
        committed.push(write.path);
        content.set(write.path, write.text);
      }
    },
  } as unknown as Store;
  const plan = new Plans(writer, () => path, { parse: JSON.parse, stringify: JSON.stringify });
  const rows = await plan.steps('PL-ABCD12');
  const edits = rows.map((row, index) => {
    rows[index] = { ...row, stage: '1' };
    return plan.write('PL-ABCD12', rows);
  });
  await Promise.all(edits);
  assert.deepEqual(committed, [sidecar]);
  assert.deepEqual((await plan.steps('PL-ABCD12')).map(row => row.stage), Array(10).fill('1'));
  assert.equal(content.get(path), markdown);
});

test('ZIP store reads exact bytes and rejects path aliases and damaged CRC', async () => {
  assert.equal(crc32(enc.encode('123456789')), 0xcbf43926);
  for (const segment of ['..', '.Obsidian', 'C:', 'NUL.txt', 'foo. ', 'foo\\bar']) assert.equal(safeSegment(segment), false);
  const files = strings({ '합성.md': '\uFEFF원문\r\n', 'xl/test.xml': '<root>42</root>' });
  const zip = writeZip(files);
  assert.deepEqual(await readZip(zip), files);
  const badCrc = zip.slice();
  badCrc[30 + enc.encode('합성.md').length] ^= 1;
  await assert.rejects(readZip(badCrc), /손상/);
  const directoryOffset = new DataView(zip.buffer).getUint32(zip.length - 6, true);
  const localNameMismatch = zip.slice();
  localNameMismatch[directoryOffset + 46] = 65;
  await assert.rejects(readZip(localNameMismatch), /경로|형식/);
  const nested = writeZip(strings({ 'ok/a.md': 'sample' }));
  const cd = new DataView(nested.buffer).getUint32(nested.length - 6, true);
  nested.set(enc.encode('../a.md'), 30);
  nested.set(enc.encode('../a.md'), cd + 46);
  await assert.rejects(readZip(nested), /경로|형식/);
  for (const path of ['../a.md', '/a.md', 'c:/a.md', '.obsidian/a.md', 'nested\\a.md']) {
    assert.throws(() => writeZip(strings({ [path]: 'sample' })), /경로|형식/);
  }
  assert.throws(() => writeZip(strings({ 'Data.md': 'one', 'data.md': 'two' })), /경로|형식/);
});

function deflated(name: string, text: string, sizeOverride?: number): Uint8Array {
  const nameBytes = enc.encode(name);
  const raw = enc.encode(text), payload = deflateRawSync(raw);
  const result = Buffer.alloc(30 + nameBytes.length + payload.length + 16 + 46 + nameBytes.length + 22);
  const crc = crc32(raw), size = sizeOverride ?? raw.length;
  result.writeUInt32LE(0x04034b50, 0);
  result.writeUInt16LE(20, 4);
  result.writeUInt16LE(8, 6);
  result.writeUInt16LE(8, 8);
  result.writeUInt16LE(nameBytes.length, 26);
  result.set(nameBytes, 30);
  result.set(payload, 30 + nameBytes.length);
  const descriptor = 30 + nameBytes.length + payload.length;
  result.writeUInt32LE(0x08074b50, descriptor);
  result.writeUInt32LE(crc, descriptor + 4);
  result.writeUInt32LE(payload.length, descriptor + 8);
  result.writeUInt32LE(size, descriptor + 12);
  const central = descriptor + 16;
  result.writeUInt32LE(0x02014b50, central);
  result.writeUInt16LE(20, central + 6);
  result.writeUInt16LE(8, central + 8);
  result.writeUInt16LE(8, central + 10);
  result.writeUInt32LE(crc, central + 16);
  result.writeUInt32LE(payload.length, central + 20);
  result.writeUInt32LE(size, central + 24);
  result.writeUInt16LE(nameBytes.length, central + 28);
  result.set(nameBytes, central + 46);
  const end = central + 46 + nameBytes.length;
  result.writeUInt32LE(0x06054b50, end);
  result.writeUInt16LE(1, end + 8);
  result.writeUInt16LE(1, end + 10);
  result.writeUInt32LE(end - central, end + 12);
  result.writeUInt32LE(central, end + 16);
  return result;
}

test('ZIP inflate checks raw deflate, descriptors and declared decompressed length', async () => {
  const text = '합성 XLSX '.repeat(512);
  const archive = await readZip(deflated('sheet.xml', text));
  assert.equal(dec.decode(archive.get('sheet.xml')), text);
  await assert.rejects(readZip(deflated('sheet.xml', text, 16)), /형식/);
});

const owner = '합성 담당';
const product = { id: 'P-ABCD12', name: '합성 제품' };
const packInfo = { product, owner, ver: 2, exported_at: '2026-12-15T01:00:00.000Z' };
const packModel = { owner, ver: 2 };
const files = new Map([
  ['_제품.md', JSON.stringify({ mi_type: 'product', mi_id: product.id, name: product.name, mi_pack: packModel })],
  ['Plan 1.md', JSON.stringify({ mi_type: 'plan', mi_id: 'PL-ABCD12', plan: 'Plan 1', product: product.id, mi_pack: packModel, steps_file: 'Plan 1.steps.tsv' })],
  ['Plan 1.steps.tsv', '\uFEFFid\tcode\r\nS-ABCD12\t000010\r\n'],
]);

test('Product pack round-trip preserves UTF-8 BOM and CRLF byte for byte', async () => {
  const exported = buildPack(packInfo, files, mockFields);
  const imported = await unpack(exported.bytes, mockFields);
  assert.deepEqual(imported.files, files);
  assert.deepEqual(imported.manifest, exported.manifest);
  assert.deepEqual(enc.encode(imported.files.get('Plan 1.steps.tsv')), enc.encode(files.get('Plan 1.steps.tsv')));
  assert.throws(() => buildPack(packInfo, new Map([...files].filter(([path]) => !path.endsWith('tsv'))), mockFields), /Step 옆 파일/);
  assert.throws(() => buildPack({ ...packInfo, owner: '다른 합성 담당' }, files, mockFields), /담당 또는 버전/);
});

test('Product pack rejects changed SHA-256 even if the ZIP CRC was rebuilt', async () => {
  const exported = buildPack(packInfo, files, mockFields);
  const zipped = await readZip(exported.bytes);
  zipped.set('Plan 1.steps.tsv', enc.encode('바꾼 원본'));
  await assert.rejects(unpack(writeZip(zipped), mockFields), /해시/);
  zipped.set('Plan 1.steps.tsv', enc.encode(files.get('Plan 1.steps.tsv')));
  zipped.set('extra.md', enc.encode('목록에 없는 파일'));
  await assert.rejects(unpack(writeZip(zipped), mockFields), /목록/);
});

test('Product pack preview checks local changes and retains optimistic snapshots for a single commit', async () => {
  const exported = buildPack(packInfo, files, mockFields);
  const pack = await unpack(exported.bytes, mockFields);
  const prefix = 'MI/제품/' + product.name + '/';
  const baseline = { ver: 1, owner, files: { 'Plan 1.md': sha256('이전 파일'), 'Plan 1.steps.tsv': sha256('이전 Step') } };
  const previous = new Map([
    [prefix + 'Plan 1.md', '이전 파일'], [prefix + 'Plan 1.steps.tsv', '로컬 Step 변경'],
    [packLogPath, JSON.stringify({ [product.id]: baseline })],
  ]);
  const preview = await previewPack(pack, async path => previous.get(path) ?? null);
  assert.deepEqual(preview.entries.map(item => item.status), ['new', 'changed', 'local']);
  assert.equal(preview.priorVersion, 1);
  const writes = packWrites(preview);
  assert.equal(writes[0].path, prefix + 'Plan 1.steps.tsv');
  assert.equal(writes.at(-1)?.path, packLogPath);
  assert.deepEqual(writes.slice(0, -1).map(write => 'expected' in write && write.expected), ['로컬 Step 변경', null, '이전 파일']);
  const allSame = await previewPack(pack, async path => pack.files.get(path.slice(prefix.length)) ?? null);
  assert.deepEqual(allSame.entries.map(item => item.status), ['same', 'same', 'same']);
});

test('I1 · blank group cells stay unclassified even between explicit assignments', () => {
  const current = [step('100000',{kind:'proc',name:'A'}),step('100010'),step('600000',{kind:'proc',name:'B'})];
  const input = sheet([['Step','공정 묶음','셋업'],['710000','B','1'],['710001','',''],['710002','A',''],['710003','','2'],['100010','','4']]);
  const rows = mapRows(input,0,guessColumns(input.rows[0]),'제품','all-mi');
  const before = previewImport(rows,current);
  assert.deepEqual(before.rows.map(s=>s.code),['710001','710003','100000','100010','710002','600000','710000']);
  assert.equal(before.noGroup,2);
  assert.equal(before.noStage,2);
  assert.match(before.results[0].detail,/600000 B · 열/);
  assert.match(before.results[1].detail,/미분류 · 없음/);
  const chosen = previewImport(rows,current,{fallback:'600000'});
  assert.deepEqual(chosen.rows.map(s=>s.code),['100000','100010','710002','600000','710000','710001','710003']);
  assert.deepEqual(chosen.destinations.map(g=>[g.label,g.before,g.after]),[['100000 A',1,2],['600000 B',0,3]]);
  assert.equal(chosen.noGroup,0);
  assert.equal(previewImport(rows,chosen.rows).changed,false);
});

test('I1 · estimate is opt-in and accounts for all 550 rows', () => {
  const current = [step('600000',{kind:'proc'}),step('600010'),step('900000',{kind:'proc'})];
  const rows = mapRows(sheet([['Step'],...Array.from({length:550},(_,i)=>[String(710000+i)])]),0,{code:0},'제품','all-mi');
  const preview = previewImport(rows,current);
  assert.equal(preview.noGroup,550);
  assert.equal(preview.noStage,550);
  assert.equal(preview.rows[550].code,'600000');
  const guessed = previewImport(rows,current,{estimate:true});
  assert.equal(guessed.destinations[0].after,551);
  assert.match(guessed.results[0].detail,/추정/);
});

test('I10 · only whitespace-only Plan bodies get a sidecar pointer',async()=>{
  const {withStepGuide}=await import('../src/core/plan/table');
  const header='---\r\nplan: A\r\n---\r\n';
  const result=withStepGuide(header,'A.steps.tsv');
  assert.equal(result,header+'Step 표는 같은 폴더의 A.steps.tsv에 있어요. Excel이나 메모장으로 열 수 있어요.\r\n');
  assert.equal(withStepGuide(result,'A.steps.tsv'),result);
  assert.equal(withStepGuide(header+'메모','A.steps.tsv'),header+'메모');
});

test('I11 · object particles follow the last syllable',async()=>{
  const {objectParticle}=await import('../src/core/korean');
  for(const word of ['시트','할 일로 만들기','페이지']) assert.equal(objectParticle(word),'를');
  for(const word of ['통합 문서함','시트 목록','공유 문자열']) assert.equal(objectParticle(word),'을');
});

test('I1 · a new Plan can place blank rows in a group defined later in that sheet',()=>{
  const rows=mapRows(sheet([['Step','group'],['10',''],['20','A']]),0,{code:0,group:1},'제품','all-mi');
  const preview=previewImport(rows,[]);
  assert.deepEqual(preview.choices,[{code:'A',label:'A'}]);
  const assigned=previewImport(rows,[],{fallback:'A'});
  assert.deepEqual(assigned.rows.map(row=>row.code),['A','10','20']);
  assert.equal(assigned.noGroup,0);
});

test('stage choices handle new and existing rows without silently clearing a stage or duplicating notes', () => {
  const input = sheet([['Step 코드','셋업'],['01','계획'],['02','보류'],['03','안정'],['04','보류'],['05','기타'],['06','']]);
  const columns = guessColumns(input.rows[0]);
  const mapped = mapRows(input,0,columns,'합성','all-mi',new Map([['보류','2']]));
  const current = [step('01'),step('02'),step('05'),step('06')];
  const result = previewImport(mapped,current);
  const byCode = new Map(result.rows.map(row=>[row.code,row]));
  assert.deepEqual(['01','02','03','04','05','06'].map(code=>byCode.get(code)?.stage),['1','2','6','2','4','4']);
  assert.equal(byCode.get('05')?.note,'기존 메모\n셋업: 기타');
  assert.equal(byCode.get('02')?.note,'기존 메모');
  assert.equal(previewImport(mapped,result.rows).rows.find(row=>row.code==='05')?.note,'기존 메모\n셋업: 기타');
  assert.deepEqual(result.unmatched,['보류','기타']);
});
