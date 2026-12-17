// Exercise the manual rollback on a new synthetic vault only. No user path argument.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rename, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { constants } from 'node:fs';
const root = await mkdtemp('qa/.tmp/wp24-rollback-');
const date = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
const archive = join(root,'MI/보관',date,'structure-040');
const state = 'MI/.mi/state.json', board = 'MI/.mi/boards/default.json';
const newer = 'MI/.mi/boards/next.json', issue = 'MI/이슈/T-0001.md';
const previous = [state,board,issue];
const path = file => join(root,file);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const read = async file => readFile(path(file));
const put = async (file,data) => {
  await mkdir(dirname(path(file)),{recursive:true});
  await writeFile(path(file),data,{flag:'wx'});
};
const fingerprint = async files => Object.fromEntries(await Promise.all(files.map(async f => [f,hash(await read(f))])));
const oldView={mode:'free', folded:{free:['T-0001']}};
await put(state, JSON.stringify({structureView:oldView}));
await put(board, JSON.stringify({name:'전체',placements:{'T-0001':{parent:'', order:1}}}));
await put(issue,'---\nmi_id: T-0001\n---\n합성 이슈\n');
const dry = async () => {
  const current = JSON.parse(await read(state));
  return {changes:current.structureBoards ? [] : [state], hashes:await fingerprint(previous)};
};
const before = await dry();
assert.deepEqual(await dry(),before);
const apply = async plan => {
  assert.deepEqual(await fingerprint(previous),plan.hashes,'external change');
  if (!plan.changes.length) return 0;
  for (const file of previous) {
    const target = join(archive,'original',file);
    await mkdir(dirname(target),{recursive:true});
    await copyFile(path(file),target,constants.COPYFILE_EXCL);
    assert.equal(hash(await readFile(target)),plan.hashes[file]);
  }
  await writeFile(join(archive,'manifest.json'),JSON.stringify(plan),{flag:'wx'});
  const existing = JSON.parse(await read(state));
  const next = {...existing,structureBoards:{lastBoardId:'default',scope:'personal',
    lastByScope:{personal:'',department:''},byBoard:{default:existing.structureView}}};
  await put(state+'.stage',JSON.stringify(next));
  assert.deepEqual(await fingerprint(previous),plan.hashes);
  await rename(path(state+'.stage'),path(state));
  return 1;
};
await assert.rejects(apply({...before,hashes:{}}),/external change/);
assert.equal(await apply(before),1);
assert.deepEqual(JSON.parse(await read(state)).structureBoards.byBoard.default,oldView);
assert.equal(await apply(await dry()),0);
assert.equal(hash(await read(board)),before.hashes[board]);
await put(newer,JSON.stringify({name:'새 보드',scope:'department',issueIds:['T-0001'],placements:{}}));
await writeFile(path(issue),'추가한 합성 기록\n',{flag:'a'});
const after = await fingerprint([...previous,newer]);
for (const file of [...previous,newer]) {
  const target = join(archive,'candidate',file);
  await mkdir(dirname(target),{recursive:true});
  await rename(path(file),target);
  assert.equal(hash(await readFile(target)),after[file]);
  if (file !== newer) await copyFile(join(archive,'original',file),path(file),constants.COPYFILE_EXCL);
}
assert.deepEqual(await fingerprint(previous),before.hashes);
const result = {dryRun:before, secondChanges:0, rejectedStalePlan:true, candidatePreserved:after, restored:await fingerprint(previous)};
await writeFile('docs/review/board-rollback-0.4.0.json',JSON.stringify(result,null,2)+'\n');
console.log('Synthetic rollback verified, originals 3/3, candidate 4/4, repeat changes 0');
