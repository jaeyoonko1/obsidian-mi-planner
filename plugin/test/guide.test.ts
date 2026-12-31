import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { updateGuide, vaultSchema } from '../src/core/vaultGuide';

test('issue guide documents optional assignee and labels', () => {
  const fields = vaultSchema({}).files.issue.fields;
  assert.equal(fields.assignee.type, 'string');
  assert.equal(fields.labels.type, 'string[]');
  assert.doesNotMatch(updateGuide(null, {}),/T-0510/);
  assert.match(updateGuide(null, {}), /assignee.*labels/);
});

test('schema matches every sample MI document and every Step column', async () => {
  const root = '../sample-vault/MI';
  const {files} = vaultSchema({});
  const paths = await readdir(root, {recursive:true,withFileTypes:true});
  let count = 0, rows = 0;
  const check = (fields: Record<string,{type:string; allowed?:(number|string)[]}>, key:string, value:unknown, path:string) => {
    const field = fields[key];
    const msg = path + ' / ' + key;
    assert.ok(field, msg);
    if (value === null || value === '') return;
    if (field.allowed) assert.ok(field.allowed.includes(value as string), msg);
    if (field.type === 'string[]') assert.ok(Array.isArray(value) && value.every(v => typeof v === 'string'), msg);
    else if (field.type === 'integer') assert.ok(Number.isInteger(value), msg);
    else if (field.type.startsWith('date')) assert.ok(typeof value === 'string' && Number.isFinite(Date.parse(value)), msg);
    else assert.equal(typeof value,field.type,msg);
  };
  for (const entry of paths.filter(e => e.isFile())) {
    const path = join(entry.parentPath, entry.name);
    if (entry.name.endsWith('.png')) {
      assert.match(path,/첨부/);
      assert.equal((await readFile(path)).readUInt32BE(0),0x89504e47);
      continue;
    }
    const raw = await readFile(path,'utf8');
    if (path.endsWith('.json')) {
      const map = JSON.parse(raw);
      if (entry.name === 'ids.json') assert.deepEqual(Object.keys(map).sort(), ['N','T']);
      else {
        assert.equal(entry.name, 'tree.json');
        for (const key of Object.keys(map)) assert.match(key, /^MI\/노트\//);
      }
      for (const n of Object.values(map)) assert.ok(Number.isSafeInteger(n) && Number(n) >= 0);
    } else if (path.endsWith('.steps.tsv')) {
      const [header,...lines] = raw.trimEnd().split(/\r?\n/);
      const keys = header.split('\t');
      assert.deepEqual(keys,files.step.columns);
      for (const row of lines) {
        const values = row.split('\t');
        keys.forEach((key,i) => check(files.step.fields,key,key === 'stage' && values[i] ? Number(values[i]) : values[i] ?? '',path));
        rows++;
      }
    } else {
      assert.match(path,/\.md$/);
      const lines = raw.split(/\r?\n---\r?\n/)[0].split(/\r?\n/).slice(1);
      const fields = Object.fromEntries(lines.map(line => {
        const i = line.indexOf(':');
        return [line.slice(0,i), JSON.parse(line.slice(i+1).trim() || 'null')];
      }));
      const kind = fields.mi_type as 'issue'|'product'|'journal'|'plan'|'note';
      assert.ok(files[kind] && fields.mi_id, path);
      for (const [k,v] of Object.entries(fields)) check(files[kind].fields,k,v,path);
    }
    count++;
  }
  assert.ok(count > 30 && rows > 0);
  console.log({count,rows});
});

test('generated block respects user text, edited markers and custom definition labels', () => {
  const original = updateGuide(null,{});
  const defs = { levels:[{name:'조사', key:'study', icon:'star', color:'red', rank:1}],
    fields:[{key:'f_kind', type:'select', name:'분류', options:['A','B']}] };
  const custom = vaultSchema(defs);
  assert.equal(custom.files.issue.fields.level.labels!.study,'조사');
  assert.deepEqual((custom.files.issue.fields as Record<string,{allowed?:unknown}>).f_kind.allowed,['A','B']);
  const text = '사용자 설명\n' + original + '사용자 꼬리';
  assert.match(updateGuide(text,defs),/^사용자 설명[\s\S]*study 조사[\s\S]*사용자 꼬리$/);
  const edited = text.replace('기계가','사람이');
  assert.equal(updateGuide(edited,defs),edited);
  assert.equal(updateGuide('기존 설명서',defs),'기존 설명서');
  assert.equal(updateGuide(original,{}),original);
});
