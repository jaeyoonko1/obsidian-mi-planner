import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { App } from 'obsidian';

test('cold index finishes 3200 synthetic notes after losing a native callback', {timeout:30000}, async t => {
  const base = await mkdtemp(join(tmpdir(),'mi-wp52-'));
  t.after(() => rm(base,{recursive:true,force:true}));
  await mkdir(join(base,'MI/노트/합성'),{recursive:true});
  const files = new Map<string,{path:string;stat:{size:number}}>();
  for (let i=0;i<3200;i+=32) await Promise.all(Array.from({length:32}, async (_,j) => {
    const id = 'N-'+String(i+j+1).padStart(4,'0');
    const path = 'MI/노트/합성/'+id+'.md';
    const text = '---\nmi_type: note\nmi_id: '+id+'\n---\n합성 본문';
    files.set(path,{path,stat:{size:Buffer.byteLength(text)}});
    await writeFile(join(base,path),text);
  }));
  const app = {vault:{adapter:{getBasePath:()=>base},getFileByPath:(path:string)=>files.get(path)}} as unknown as App;
  // Install before coldIndex captures the callback API with promisify.
  const fs = require('node:fs') as typeof import('node:fs');
  const read = fs.readFile;
  let lost = 0;
  t.mock.method(fs,'readFile',(path:string,callback:Parameters<typeof read>[1]) => {
    if (path.endsWith('N-0128.md')) { lost++; return; }
    read(path,callback);
  });
  const {coldIndex} = await import('../src/data/coldIndex');
  const seen = new Set<string>();
  const count = await coldIndex(app,[...files.keys()],(path,header) => {
    assert.ok(!seen.has(path));
    assert.ok(header.includes(path.slice(-9,-3)));
    seen.add(path);
  },()=>false);
  assert.equal(lost,1);
  assert.equal(count,3200);
  assert.equal(seen.size,3200);
});
