import test from 'node:test';
import assert from 'node:assert/strict';
import { generate, screens, step } from '../../qa/fuzz/operations';
import { armLate, consumeLate, draftBodies, minimize, paneMatches, violations, type Observation } from '../../qa/fuzz/model';
import { matches, matchesSource, routedInput, shownSource, warned, type View } from '../../qa/fuzz/observe';
import { evidenceFailures, failureGroup, seedStatus, type Evidence } from '../../qa/fuzz/model';
import { hazards, visits } from '../../qa/fuzz/operations';
import { copyOf, intact,statePath,draftPath } from '../../qa/fuzz/recovery';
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

test('an empty Excel cell occupies a position and cannot hide a shifted value',()=>{
  const path=note('excel');
  const text=fixtures('2026-12-31')[path].replace(/\{\s*"displayText": "a1",\s*"value": \{[^}]+\}\s*\}/,'null');
  const view={source:{path,text},values:['','a2','b1','b2']} as View;
  assert.equal(matches(view,text,step('excel','key')),true);
  assert.equal(matches({...view,values:['a2','','b1','b2']},text,step('excel','key')),false);
  const newCell=shownSource({...view,excelEdit:{row:'a',column:'c1',value:'x'}});
  assert.equal(newCell?.text,text.replace('null','{\n          "displayText": "x",\n          "value": null\n        }'));
});

test('an Excel preview may replace only the active cell in the exact draft',()=>{
  const path=note('excel'),text=fixtures('2026-12-31')[path];
  const v={source:{path,text},excelEdit:{row:'a',column:'c1',value:'vv\nx'}} as View;
  const preview=text.replace(/"displayText": "a1",\s*"value": \{[^}]+\}/,
    '"displayText": "vv\\nx",\n          "value": null');
  assert.equal(matchesSource(v,path,preview),true);
  const late={};
  armLate(late,shownSource(v)!,path,{[path]:'older'});
  assert.deepEqual(late,{[path]:preview});
  assert.deepEqual(violations({...ok,late,after:{...ok.after,[path]:text}}),['R1']);
  for(const bad of [text,preview.replace('N-84','N-85'),preview.replace('a2','gone'),
    preview.replace('vv','v'),preview.replace('null','42'),preview+'\n'])
    assert.equal(matchesSource(v,path,bad),false);
});

test('a late save consumes only the exact editor bytes at the original path',()=>{
  const text='---\nmi_id: N-1\n---\n> **one**\n> two\n';
  const state={...ok,late:{b:text},after:{...ok.after,b:text}};
  assert.deepEqual(violations(state),[]);
  for(const b of [text+'extra',text.trimEnd(),text.replace('one','two'),text.replaceAll('**',''),
      text.replace('N-1','N-2'),text.replace('> two',''),text.replaceAll('\n','\r\n')])
    assert.deepEqual(violations({...state,after:{...state.after,b}}),['R1']);
  assert.deepEqual(violations({...state,after:{a:'first\nlast!'}}),['R1']);
  assert.deepEqual(violations({...state,after:{...state.after,c:text}}),['R1']);
});

test('opening a stale read-only view cannot authorize reverting an outside edit',()=>{
  const late={};
  armLate(late,{path:'b',text:'old'},undefined,ok.before);
  assert.deepEqual(violations({...ok,late,after:{...ok.after,b:'old'}}),['R1']);
  armLate(late,{path:'b',text:'old'},'b',ok.before);
  assert.deepEqual(late,{b:'old'});
});

test('a visible save during IME blur does not spend the later commit on another screen',()=>{
  const late={b:'committed한'};
  const after={...ok.after,b:'committed'};
  consumeLate(late,{...ok,allowed:['b'],after,late});
  assert.deepEqual(late,{b:'committed한'});
  const hidden={...ok,before:after,after:{...after,b:'committed한'},late};
  assert.deepEqual(violations(hidden),[]);
  assert.deepEqual(violations({...hidden,after:{...after,b:'committed하'}}),['R1']);
});

test('switching via the race fixture preserves one late save, never a second rewrite',()=>{
  const state={...ok,late:{b:'latest'},after:{...ok.after}};
  const pending={...state.late};
  consumeLate(pending,state);
  assert.deepEqual(pending,{b:'latest'});
  const write={...state,after:{...ok.after,b:'latest'},late:pending};
  assert.deepEqual(violations(write),[]);
  consumeLate(pending,write);
  assert.deepEqual(pending,{});
  assert.deepEqual(violations({...write,after:{...ok.after,b:'stale'}}),['R1']);
});

test('loading an unchanged detail is inert, pasting into its unfocused title is not',()=>{
  const panel={owned:true,modal:true,editing:false,field:false,active:'DIV.mi-peek',lines:[],values:[],plan:[]} as unknown as View;
  const loaded={...panel,issue:'F84'};
  const disk='---\ntitle: "F84"\n---\nbody';
  assert.equal(routedInput(panel,loaded,disk),true);
  assert.equal(routedInput(panel,{...loaded,issue:'F84qq'},disk),false);
  assert.equal(routedInput(panel,{...loaded,lines:['qq']},disk),false);
  assert.equal(routedInput({...panel,owned:false},loaded,disk),false);
});

test('a focused search field or another editor cannot type into a background note',()=>{
  const search={owned:true,field:true,modal:true,editor:0,lines:['untouched'],values:[],plan:[]} as unknown as View;
  const wrong={...search,lines:['untouched한']};
  assert.equal(routedInput(search,wrong,undefined),false);
  const editor={...search,modal:false,editing:true};
  assert.equal(routedInput(editor,{...editor,lines:wrong.lines},undefined),true);
  assert.equal(routedInput(editor,{...editor,editor:1,lines:wrong.lines},undefined),false);
  assert.equal(routedInput(editor,{...editor,issue:'untouched한'},undefined),false);
});

test('a key from the active note pane may resume only its own mounted editor',()=>{
  const pane={owned:true,resume:true,editor:0,source:{path:'a',text:'note'},lines:['note'],values:[],plan:[]} as unknown as View;
  const receiving={...pane,editing:true,lines:['noteq'],source:{path:'a',text:'noteq'}};
  assert.equal(routedInput(pane,receiving,undefined),true);
  assert.equal(routedInput(pane,{...receiving,source:{path:'b',text:'noteq'}},undefined),false);
  assert.equal(routedInput(pane,{...receiving,editor:1},undefined),false);
  assert.equal(routedInput({...pane,resume:false},receiving,undefined),false);
});

test('a conflict badge cannot hide a stale pane or a missing line in a peer draft',()=>{
  const path=note('split'), text=fixtures('2026-12-31')[path]+'A';
  const draft=(path:string,text:string)=>JSON.stringify({pane:{path,text}});
  assert.equal(paneMatches(path,text,text,false,[]),true);
  assert.equal(paneMatches(path,text,'old',true,[draft(path,text)]),true);
  assert.equal(paneMatches(path,text,'old',false,[draft(path,text)]),false);
  assert.equal(paneMatches(path,text,'old',true,[draft(note('plain'),text)]),false);
  assert.equal(paneMatches(path,text,'old',true,[draft(path,text.replace('F84 middle\n',''))]),false);
});

test('disk matching compares the title, not a matching alias, and reads displayed markup',()=>{
  const detail = { issue:'F84 issue' } as View;
  assert.equal(matches(detail,'title: F84 issue\naliases: []',step('detail','open')),true);
  assert.equal(matches(detail,'title: other\naliases: ["F84 issue"]',step('detail','open')),false);
  const split = {lines:['left','right'],values:[]} as unknown as View;
  assert.equal(matches(split,'left\n  **right**',step('split','open')),true);
  assert.equal(matches(split,'left\n  **wrong**',step('split','open')),false);
});

test('an image name is exact even when the expected filename is a prefix',()=>{
  const image={lines:['F84.png.bak'],values:[]} as unknown as View;
  assert.equal(matches(image,'![[F84.png]]',step('picture','convert')),false);
  assert.equal(matches({...image,lines:['F84.png']},'![[F84.png]]',step('picture','convert')),true);
});

test('a caret slot is not a paragraph, but inserting a real line away from the selection fails',()=>{
  const state={...ok,lines:['first','image'],rendered:['first','image',''],selection:[0,0] as [number,number]};
  assert.deepEqual(violations({...state,edgeAfter:2}),[]);
  assert.deepEqual(violations(state),['R1']);
  assert.deepEqual(violations({...state,edgeAfter:2,rendered:['first','image','x']}),['R1']);
});

test('folded children stay in the source and only their explicitly collapsed rows may be invisible',()=>{
  const disk='parent\n  child\nnext';
  const view={lines:['parent','next'],values:[],closed:[0],source:{path:'a',text:disk}} as unknown as View;
  assert.equal(matches(view,disk,step('split','key')),true);
  assert.equal(matches({...view,closed:[]},disk,step('split','key')),false);
  assert.equal(matches(view,disk.replace('child','lost'),step('split','key')),false);
  assert.equal(matches({...view,lines:['parent']},disk,step('split','key')),false);
});

test('archive recovery rejects a copy of a different note with the same filename',()=>{
  const path=note('race');
  assert.equal(copyOf('2026-12-31/153000 F84-race.md id/'+path+'.bak',path),true);
  assert.equal(copyOf('2026-12-31/153000 F84-race.md id/MI/other/F84-race.md.bak',path),false);
  assert.equal(copyOf('F84-123-F84-race.md',path),true);
  assert.equal(copyOf('F84-123-F84-race.md.extra',path),false);
});

test('a marker in the wrong file does not recover a lost close',()=>{
  assert.deepEqual(violations({...ok,accepted:'hidden',checkpoint:'close'}),['R6']);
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
