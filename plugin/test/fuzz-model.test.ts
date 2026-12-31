import test from 'node:test';
import assert from 'node:assert/strict';
import { generate, screens, step } from '../../qa/fuzz/operations';
import { draftBodies, minimize, violations, type Observation } from '../../qa/fuzz/model';
import { matches, warned, type View } from '../../qa/fuzz/observe';
import { evidenceFailures, failureGroup, seedStatus, type Evidence } from '../../qa/fuzz/model';
import { hazards, visits } from '../../qa/fuzz/operations';
import { intact,statePath,draftPath } from '../../qa/fuzz/recovery';
import { rewrite,externalTag } from '../../qa/fuzz/outside';
import { note,fixtures,issue,plan } from '../../qa/fuzz/fixtures';
import { largeFixtures } from '../../qa/fuzz/large';

test('replay includes exact targets, sizes, keys and delays', () => {
  const a = generate(84, 5000);
  assert.deepEqual(generate(84, 5000), a);
  assert.deepEqual(a.slice(0, 200), generate(84, 200));
  assert.notDeepEqual(a, generate(85, 5000));
  assert.equal(a.length, 5000);
  assert.deepEqual(new Set(a.map(x => x.screen)), new Set(screens));
  assert.ok(a.every(x => x.target && x.keys && x.wait >= 0 && x.size > 0));
  assert.ok(generate(0, 25, ['plan']).every(x => x.screen === 'plan'));
});

test('halve prefixes then remove individual steps within the replay budget', async () => {
  let runs = 0;
  const shortest = await minimize([1,2,3,4,5,6,7,8], async steps => {
    runs++;
    return steps.includes(2) && steps.includes(4);
  });
  assert.deepEqual(shortest, [2,4]);
  assert.ok(runs <= 12);
  runs = 0;
  await minimize(Array.from({length:200}, (_,i)=>i), async () => { runs++; return false; });
  assert.ok(runs <= 12);
});


const ok: Observation = {
  before:{a:'first\nlast',b:'hidden'},after:{a:'first\nlast!',b:'hidden'},allowed:['a'],
  lines:['first','last'],rendered:['first','last!'],selection:[1,1],
  settled:true, same:true, warning:false, draft:false, errors:[], focus:true, routed:true,
};
for (const [rule, bad] of Object.entries({
  R1:{rendered:['irst','last!']}, R2:{expected:{a:'first\nlast'}},
  R3:{same:false,warning:true}, R4:{refused:true}, R5:{focus:false},
  R6:{accepted:'new',checkpoint:'reload',recovery:[]},
})) test(rule+' detects a bad state in isolation',()=>{
  assert.deepEqual(violations(ok),[]);
  assert.deepEqual(violations({...ok,...bad}),[rule]);
});
test('hidden file, external edit, draft, console, routing and recovery',()=>{
  assert.deepEqual(violations({...ok,after:{...ok.after,b:''}}),['R1']);
  assert.deepEqual(violations({...ok,expected:{a:'external'}}),['R2']);
  assert.deepEqual(violations({...ok,same:false,warning:true,draft:true}),[]);
  assert.deepEqual(violations({...ok,errors:['uncaught']}),['R4']);
  assert.deepEqual(violations({...ok,routed:false}),['R5']);
  assert.deepEqual(violations({...ok,accepted:'new',checkpoint:'close',recovery:['trash new']}),[]);
});

test('disk matching compares the title, not a matching alias, and reads displayed markup',()=>{
  const detail = { issue:'F84 issue' } as View;
  assert.equal(matches(detail,'title: F84 issue\naliases: []',step('detail','open')),true);
  assert.equal(matches(detail,'title: other\naliases: ["F84 issue"]',step('detail','open')),false);
  const split = {lines:['left','right'],values:[]} as unknown as View;
  assert.equal(matches(split,'left\n  **right**',step('split','open')),true);
  assert.equal(matches(split,'left\n  **wrong**',step('split','open')),false);
});

test('same row movement is allowed but a hidden prefix or suffix is preserved',()=>{
  assert.deepEqual(violations({...ok,selection:[0,0],rendered:['first!','new','last']}),[]);
  assert.deepEqual(violations({...ok,selection:[0,0],rendered:['first!','new','last!']}),['R1']);
});
test('a late adjacent trigger shrinks without replaying the entire seed twelve times',async()=>{
  const trace=Array.from({length:200},(_,i)=>i);
  let attempts=0;
  const small=await minimize(trace,async c=>{attempts++;return c.includes(198)&&c.includes(199);});
  assert.deepEqual(small,[198,199]);
  assert.ok(attempts<=12);
});

test('a warning or a draft for a different note cannot end a save wait',()=>{
  const view={notice:'저장 안 됨 · F84-race.md',warning:true} as View;
  assert.equal(warned(view,'MI/F84-plain.md'),false);
  assert.equal(warned(view,'MI/F84-race.md'),true);
  const raw=JSON.stringify({draft:{path:'renamed.md',before:'old',text:'new'}});
  assert.deepEqual(draftBodies(raw,'another.md'),[]);
  assert.deepEqual(draftBodies(raw,'first.md',['renamed.md']),['new']);
});

test('published regression seeds still target the two original defects',()=>{
  assert.deepEqual(generate(89,2,['picture']).map(a=>a.op),['open','convert']);
  assert.deepEqual(generate(6,2,['plan']).map(a=>a.op),['open','planUndo']);
});

test('recovering the original after undo must preserve all bytes and outside edits',()=>{
  const state={...ok,expected:{a:'first\r\nlast!',b:'external'}};
  assert.deepEqual(violations({...state,before:{...ok.before,b:'external'},after:{...ok.after,b:'external'}}),['R2']);
  assert.deepEqual(violations({...state,before:{...ok.before,b:'external'},after:state.expected}),[]);
});

test('all fault families mix deterministically with ordinary input',()=>{
  const trace=generate(342,12000,[...screens,'crash']);
  assert.deepEqual(trace,generate(342,12000,[...screens,'crash']));
  assert.ok(trace.some(a=>a.op==='letter'));
  for(const [screen,ops] of Object.entries(visits)) {
    const sample=generate(82,500,[screen as keyof typeof visits]);
    for(const op of ops) assert.ok(sample.some(a=>a.op===op),screen+'/'+op);
  }
  for(const a of trace) {
    if(a.op==='lock') assert.ok(a.size>=200 && a.size<=3000);
    if(a.op==='kill') assert.ok(a.size>=0 && a.size<=3000);
  }
  assert.equal(hazards.length,13);
});

const saved={path:'a',text:'ABC',age:2001,deadline:2000};
for(const [name,rule,bad] of [
  ['outside bytes replaced','R2',{external:false}],
  ['tree undo left a second copy','R2',{restored:false}],
  ['peer still stale','R3',{converged:false}],
  ['refusal without notice','R4',{silent:true}],
  ['letter routed to other pane','R5',{routed:false}],
  ['second writer lost','R6',{accepted:[saved,{...saved,text:'Z'}]}],
  ['one old letter missing after kill','R6',{accepted:[saved],copies:{a:['AB','other C']}}],
  ['half write even before deadline','R6',{intact:false}],
] as const) test(name,()=>{
  assert.deepEqual(evidenceFailures({copies:{a:['ABC']},...bad} as Evidence),[rule]);
});
test('only complete, correctly scoped, due copies count',()=>{
  assert.deepEqual(evidenceFailures({accepted:[saved],copies:{b:['ABC']}}),['R6']);
  assert.deepEqual(evidenceFailures({accepted:[saved],copies:{a:['partial','draft ABC']}}),[]);
  assert.deepEqual(evidenceFailures({accepted:[{...saved,age:1999}],copies:{}}),[]);
});
test('test crash and incomplete seed are never a pass, groups ignore seed',()=>{
  assert.equal(seedStatus(4,4,0,true),'crash');
  assert.equal(seedStatus(4,3,0,false),'crash');
  assert.equal(seedStatus(4,4,1,false),'fail');
  assert.equal(failureGroup('R2',step('outsideNote','rename')),'R2/outsideNote/rename');
});
test('large fixture contains distinct notes, issues and calendar days',()=>{
  const files=largeFixtures('2026-12-31');
  for(const [kind,n] of [['note',5000],['issue',3000],['journal',400]] as const){
    const rows=Object.values(files).filter(x=>x.includes('mi_type: "'+kind+'"'));
    assert.equal(rows.length,n);
    assert.equal(new Set(rows.map(x=>x.match(/^mi_id: .+$/m)?.[0])).size,n);
  }
});

test('kill rejects a torn note, missing state, truncated JSON or partial draft',()=>{
  const before={a:'old',[statePath]:'{}',[draftPath]:'{}'};
  const valid={...before,a:'oldABC'};
  assert.equal(intact(before,valid,'a',['oldABC']),true);
  for(const bad of [{...before,a:'oldA'},{a:'old',[draftPath]:'{}'},
    {...before,[statePath]:'{'},{...before,[draftPath]:'[]'}])
    assert.equal(intact(before,bad,'a',['oldABC']),false);
});
test('each external edit actually changes the intended bytes',()=>{
  assert.equal(externalTag('F84Q1Z').includes('F84Q1Z'),false);
  const files:Record<string,string>={...fixtures('2026-12-31'),[statePath]:'{}\n'};
  for(const path of [note('race'),issue,plan,statePath]) {
    const before=files[path];
    for(const op of ['append','replace','truncate','atomic','eol','frontmatter']) {
      const target=op==='frontmatter'&&path===plan?plan.replace('.steps.tsv','.md'):path;
      const next=rewrite(target,files[target],op,'EXTERNAL');
      assert.notEqual(next,files[target]);
      if(op==='eol') assert.equal(next.replaceAll('\r\n','\n'),before);
      else assert.ok(next.includes('EXTERNAL'));
      if(op==='frontmatter'&&path!==statePath) assert.equal(next.split('---\n').at(-1),files[target].split('---\n').at(-1));
      if(path===statePath) assert.doesNotThrow(()=>JSON.parse(next));
    }
  }
});

test('store recovery accepts only matching writes, never expected bytes or another Plan',()=>{
  const raw=JSON.stringify({a:{writes:[{path:plan,text:'new',expected:'old'},{path:issue,text:'other'}]},
    b:{draft:{planId:'other',rows:['wrong']}}});
  assert.deepEqual(draftBodies(raw,plan),['new']);
  assert.deepEqual(draftBodies(raw,note('race')),[]);
  assert.deepEqual(draftBodies(JSON.stringify({a:{draft:{planId:'PL-FZAA84',rows:['value']}}}),plan),['["value"]']);
});
