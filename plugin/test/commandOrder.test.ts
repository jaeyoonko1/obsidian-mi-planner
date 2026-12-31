import assert from 'node:assert/strict';
import test from 'node:test';
import { commandOrder, recordRun, readUsage, usageLimit, halveAt } from '../src/core/commandOrder';
import { slashMatches } from '../src/core/tocSlash';
import { PalettePage, orderedGroups } from '../src/editor/paletteSearch';

const ids = new Set(['h1','h2','h3','tasks','week','today','issues']);
const empty = readUsage(null,ids);
const twice = recordRun(recordRun(empty,'h2',100,ids),'h2',100,ids);
const used = recordRun(twice,'h3',100,ids);

test('frequency, last run even within one millisecond, and original unused order',()=>{
  assert.deepEqual(commandOrder(used),['h2','h3']);
  assert.deepEqual(commandOrder({...used,mode:'recent'}),['h3','h2']);
  assert.deepEqual(commandOrder(recordRun(used,'h3',110,ids)),['h3','h2']);
  assert.deepEqual(slashMatches('제목',commandOrder(used)).map(c=>c.id),['h2','h3','h1']);
  assert.equal(slashMatches('링크',['note'])[0].id,'link');
  assert.deepEqual(empty.runs,[]);
});

test('all counts decay together and a cold command can catch up',()=>{
  let data = used;
  for (let i=2;i<halveAt;i++) data = recordRun(data,'h2',200+i,ids);
  assert.deepEqual(data.runs.map(r=>r.count).sort((a,b)=>a-b),[0,halveAt/2]);
  assert.deepEqual(commandOrder(data),['h2','h3']);
});

test('invalid data resets, obsolete IDs survive until the bound is exceeded',()=>{
  for (const broken of [null,{},'bad',{mode:'other',runs:[]}, {mode:'recent',runs:[null]},
      {...used,runs:[used.runs[0],used.runs[0]]}, ...[ {count:-1},{count:Infinity},{last:NaN},{id:'private text'} ]
        .map(change=>({...used,runs:[{...used.runs[0],...change}]}))])
    assert.deepEqual(readUsage(broken,ids),{mode:'frequency',runs:[],recentCount:5});
  const runs = Array.from({length:usageLimit},(_,i)=>({id:'old-'+i,count:2,last:i+1}));
  const full = readUsage({...used,runs},ids);
  assert.equal(full.runs.length,usageLimit);
  assert.deepEqual(commandOrder(recordRun(full,'h1',300,ids)),['h1']);
  assert.deepEqual(readUsage({...used,runs:[...runs,...used.runs]},ids),used);
});

test('recent note count shares device usage and accepts 0.8.17 records',()=>{
  const legacy = {mode:'recent',runs:used.runs};
  for (const recentCount of [undefined,null,'20',0,7,21,{},NaN])
    assert.deepEqual(readUsage({...legacy,recentCount},ids),{...legacy,recentCount:5});
  assert.deepEqual(readUsage(legacy,ids),{...legacy,recentCount:5});
  for (const recentCount of [5,10,20]) {
    const usage = readUsage({...legacy,recentCount},ids);
    assert.equal(readUsage(recordRun(usage,'today',200,ids),ids).recentCount,recentCount);
  }
});

test('palette prioritizes quality before usage, exact screens first and general notes first',()=>{
  const commands = ['새 노트','노트 링크','노트 열기','노트 추가'].map((name,i)=>({
    group:'명령' as const,key:String(i),haystack:'mi: '+name,title:'MI: '+name,
  }));
  const notes = [{group:'노트' as const,key:'n',haystack:'노트',title:'노트'}];
  type Item = typeof commands[number] | typeof notes[number];
  const page = (query:string) => new PalettePage<Item>(commands,query,8,['0','3']);
  const exact = page('노트');
  exact.advance();
  assert.deepEqual(exact.rows.map(e=>e.key),['2','3','1','0']);
  assert.equal(orderedGroups([new PalettePage<Item>(notes,'노트',8),exact])[0].group,'명령');
  assert.equal(orderedGroups([page('노'),new PalettePage<Item>(notes,'노',8)])[0].group,'노트');
});
