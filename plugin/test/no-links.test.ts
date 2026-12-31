import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { transferFile } from '../src/data/dropStream';

for (const code of ['EPERM','EISDIR','ENOTSUP']) test('a disk without hard links still takes a dropped file · '+code,async t=>{
  const dir = await fs.mkdtemp(join(tmpdir(),'mi-links-'));
  t.after(()=>fs.rm(dir,{recursive:true}));
  const source = join(dir,'원본.bin'), dest = join(dir,'복사.bin');
  await fs.writeFile(source,'synthetic');
  const disk = {...fs,link:async()=>{ throw Object.assign(Error(code),{code}); }};
  await transferFile(source,dest,9,{},disk);
  assert.equal(await fs.readFile(dest,'utf8'),'synthetic');
  await fs.writeFile(dest,'someone else');
  await assert.rejects(transferFile(source,dest,9,{},disk),/같은 이름/);
  assert.equal(await fs.readFile(dest,'utf8'),'someone else');
  assert.deepEqual((await fs.readdir(dir)).sort(),['복사.bin','원본.bin'].sort());
});
