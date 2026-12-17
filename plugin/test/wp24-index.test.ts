import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { App } from 'obsidian';
import { coldIndex } from '../src/data/coldIndex';

test('Cold desktop index reads only known Markdown headers, never bodies or outside paths', async t => {
  const base = await mkdtemp(join(tmpdir(), 'mi-wp24-'));
  t.after(() => rm(base,{recursive:true,force:true}));
  await mkdir(join(base,'MI/노트'),{recursive:true});
  const files = Array.from({length:512},(_,i)=>'MI/노트/N-'+i+'.md');
  for (let i=0;i<files.length;i+=32) {
    await Promise.all(files.slice(i,i+32).map(file=>writeFile(join(base,file),'---\nmi_type: note\nmi_id: '+file+'\n---\nprivate body')));
  }
  const known = new Map(files.map(path=>[path,{path,stat:{size:150}}]));
  const app = {vault:{adapter:{getBasePath:()=>base},
    getFileByPath:(path:string)=>known.get(path) ?? null}} as unknown as App;
  const seen = new Map<string,string>();
  const collect = (path:string, header:string) => {seen.set(path,header);};
  assert.equal(await coldIndex(app,[...files,'MI/노트/unknown.md'],collect,()=>false),512);
  assert.equal(seen.size,512);
  for(const file of files) assert.equal(seen.get(file),'---\nmi_type: note\nmi_id: '+file+'\n---\n');
  await assert.rejects(coldIndex(app,[...files,'MI/../foreign.md'],collect,()=>false));
  assert.equal(await coldIndex(app,files.slice(0,10),collect,()=>false),0);
});
