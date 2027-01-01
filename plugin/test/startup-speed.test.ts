import assert from 'node:assert/strict';
import test from 'node:test';
import type { App, Plugin } from 'obsidian';
import { createWorkspaceData } from '../src/data/workspace';
import { treePath } from '../src/core/noteTree';

test('startup overlaps independent reads but returns only a checked workspace', async t => {
  const issues = Array.from({length:341}, (_, i) => {
    const id = 'T-' + (1000+i);
    return {path:'MI/이슈/'+id+'.md',frontmatter:{mi_type:'issue',mi_id:id,title:id,status:'todo',level:'issue'}};
  });
  const plain = {path:'MI/노트/일반.md'};
  const table = {path:'MI/제품/합성/합성.steps.tsv'};
  const files = [...issues,plain,table];
  const ranks = Object.fromEntries(Array.from({length:16},(_,i)=>['MI/노트/첨부'+i+'.bin',i]));
  const times:number[] = [];
  let peak=0, active=0, checkingTable=false, overlap=false;
  const delay=()=>new Promise(resolve=>setTimeout(resolve,5));
  const adapter = {
    getBasePath:()=>'.',
    exists:async (path:string)=>{ await delay(); return path===treePath; },
    read:async (path:string)=>{ assert.equal(path,treePath); await delay(); return JSON.stringify(ranks); },
    stat:async ()=>{ peak=Math.max(peak,++active); await delay(); active--; return {type:'file'}; },
  };
  const app = {
    vault:{adapter,on(){},getFiles:()=>files,getMarkdownFiles:()=>[...issues,plain],getFolderByPath:()=>null,
      getFileByPath:(path:string)=>files.find(file=>file.path===path),
      cachedRead:async()=>{ overlap ||= checkingTable; await delay(); return '합성'; },
      read:async()=>{ checkingTable=true; await delay(); checkingTable=false; return '잘못된 머리말'; }},
    metadataCache:{on(){},getFileCache:(file:object)=>file},
  } as unknown as App;
  for(let pass=0;pass<5;pass++) {
    const cleanup:(()=>void)[]=[];
    const plugin={registerEvent(){},register:(fn:()=>void)=>cleanup.push(fn)} as unknown as Plugin;
    const start=performance.now();
    const data=await createWorkspaceData(app,plugin,{parse:JSON.parse,stringify:JSON.stringify});
    times.push(Math.round(performance.now()-start));
    cleanup.forEach(fn=>fn());
    assert.equal(active,0);
    assert.equal(data.issues.size,341);
    assert.equal(data.tree?.kind(Object.keys(ranks)[15]),'file');
    assert.ok(data.problems?.has(table.path));
  }
  t.diagnostic(JSON.stringify({times,peak,overlap}));
  assert.ok(peak>1 && peak<=8);
  assert.ok(overlap);
});
