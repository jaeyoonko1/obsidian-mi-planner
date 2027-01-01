import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorSave, recoverEditorDraft, type Draft } from '../src/editor/save';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

test('a return to the original bytes during a write stays in recovery until the second write',async()=>{
  const started=deferred(), release=deferred();
  const env=fixture({commit:async(_,after)=>{started.resolve();await release.promise;env.file=after;}});
  env.save.edit('중간');
  const saving=env.save.flush();
  await started.promise;
  env.save.edit('원본');
  const kept=env.recovery;
  release.resolve();
  assert.ok(await saving);
  assert.equal(kept?.text,'원본');
  assert.equal(env.file,'원본');
  assert.equal(env.recovery,undefined);
});

test('a queued edit from the save notification cannot get stuck in saving on close',async()=>{
  let file='원본', once=true, closing:Promise<boolean>|undefined;
  const save=new EditorSave({initial:file,read:async()=>file,commit:async(_,text)=>{file=text;},
    recover:()=>{},apply:()=>{},status:state=>{
      if (state==='saved' && once) {
        once=false;
        queueMicrotask(()=>{ save.edit('두 번째'); closing=save.close(); });
      }
    }});
  save.edit('첫 번째');
  const pending=save.flush();
  await pending;
  assert.ok(await closing);
  assert.equal(file,'두 번째');
  assert.equal(save.state,'saved');
});

test('a stale competing read rejection cannot mark a newer successful reload failed',async()=>{
  const gate=deferred();
  let first=true;
  const save=new EditorSave({initial:'원본',read:async()=>{
    if(first) {first=false;await gate.promise;throw Error('locked');}
    return '외부';
  },commit:async()=>{},recover:()=>{},apply:()=>{},status:()=>{}});
  const stale=save.changedOutside();
  save.edit('내 글');
  await save.changedOutside();
  gate.resolve();
  await stale;
  assert.equal(save.state,'conflict');
  assert.equal(save.outside,'외부');
  assert.equal(await save.flush(),false);
});

test('a failed queued save on close retains the latest long draft across midnight',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-31T23:59:59+09:00')});
  const started=deferred(), release=deferred();
  const env=fixture({commit:async(_,after)=>{
    if(after.length>100) throw Object.assign(Error('disk full'),{code:'ENOSPC'});
    started.resolve();await release.promise;env.file=after;
  }});
  env.save.edit('첫째');
  const saving=env.save.flush();
  await started.promise;
  const last='한'.repeat(700000);
  t.mock.timers.tick(2000);
  env.save.edit(last);
  const closed=env.save.close();
  release.resolve();
  assert.equal(await closed,false);
  assert.equal(await saving,false);
  assert.deepEqual(env.recovery,{before:'첫째',text:last});
});

function fixture(options: { initial?: string | null; delay?: number;
  commit?: (before: string | null, after: string) => Promise<void> } = {}) {
  const initial = options.initial === undefined ? '원본' : options.initial;
  let file = initial;
  let recovery: Draft | undefined;
  const applied: (string | null)[] = [];
  const writes: Draft[] = [];
  const save = new EditorSave({
    initial, delay: options.delay ?? 60000,
    read: async () => file,
    commit: async (before, after) => {
      writes.push({ before, text: after });
      if (before !== file) throw new Error('이미 바뀌었어요.');
      if (options.commit) await options.commit(before, after);
      else file = after;
    },
    apply: data => applied.push(data),
    status: () => {},
    recover: draft => { recovery = draft; },
  });
  return {
    save, writes, applied,
    get file() { return file; }, set file(value) { file = value; },
    get recovery() { return recovery; },
  };
}

test('debounces a burst of edits and refreshes after a clean external change', async () => {
  const env = fixture({ delay: 5 });
  env.save.edit('편집');
  env.save.edit('최종');
  await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(await env.save.flush(), true);
  assert.deepEqual(env.writes, [{ before: '원본', text: '최종' }]);
  env.file = '외부';
  await env.save.changedOutside();
  assert.deepEqual(env.applied, ['외부']);
  assert.equal(env.save.draft, '외부');
  assert.equal(env.recovery, undefined);
});

test('flush waits for the latest draft, including edits during an in-flight write', async () => {
  const entered = deferred();
  const release = deferred();
  const env = fixture({ commit: async (_before, after) => {
    if (after === '첫 번째') { entered.resolve(); await release.promise; }
    env.file = after;
  } });
  env.save.edit('첫 번째');
  const saving = env.save.flush();
  await entered.promise;
  env.save.edit('마지막');
  assert.equal(env.save.flush(), saving);
  release.resolve();
  assert.equal(await saving, true);
  assert.deepEqual(env.writes, [{ before: '원본', text: '첫 번째' }, { before: '첫 번째', text: '마지막' }]);
  assert.equal(env.file, '마지막');
  assert.equal(env.recovery, undefined);
});

test('a slash command preserves its undo boundary even as typing continues during a delayed save', async () => {
  const entered = deferred();
  const release = deferred();
  const env = fixture({ commit: async (_before, after) => {
    if (after === '앞') { entered.resolve(); await release.promise; }
    env.file = after;
  } });
  env.save.edit('앞');
  const saving = env.save.flush();
  await entered.promise;
  env.save.edit('앞 /h2');
  env.save.checkpoint();
  env.save.edit('## 앞 ');
  env.save.edit('## 앞 제목');
  release.resolve();
  assert.equal(await saving, true);
  assert.deepEqual(env.writes.map(w => w.text), ['앞','앞 /h2','## 앞 제목']);
  assert.equal(env.file, '## 앞 제목');
});

test('a periodic write leaves newer keystrokes pending without forcing a write for every key',async ()=>{
  const env = fixture({commit:async (_,after)=>{
    if (after==='first') env.save.edit('second');
    env.file=after;
  }});
  env.save.edit('first');
  await env.save.flush(false,true);
  assert.equal(env.file,'first');
  assert.equal(env.save.state,'pending');
  assert.deepEqual(env.recovery,{before:'first',text:'second'});
  assert.ok(await env.save.close());
  assert.equal(env.file,'second');
});

test('IME recovery is current while the pending file save waits for commit or cancellation', async () => {
  const env = fixture({delay:5});
  env.save.edit('본문');
  env.save.compose('본문ㅎ');
  env.save.compose('본문한');
  await new Promise(resolve=>setTimeout(resolve,25));
  assert.equal(await env.save.flush(),false);
  assert.equal(env.file,'원본');
  assert.deepEqual(env.recovery,{before:'원본',text:'본문한'});
  env.save.compose();
  env.save.edit('본문한');
  assert.ok(await env.save.flush());
  assert.deepEqual(env.writes,[{before:'원본',text:'본문한'}]);
  env.save.compose('본문한글');
  env.save.compose();
  assert.equal(env.recovery,undefined);
  assert.equal(env.writes.length,1);
});

test('conflict compares bytes and deliberate overwrite still checks the observed external version', async () => {
  const env = fixture();
  env.save.edit('내 초안');
  env.file = '바깥 첫째';
  await env.save.changedOutside();
  assert.equal(env.save.state, 'conflict');
  assert.equal(await env.save.flush(), false);
  assert.deepEqual(env.writes, []);
  assert.deepEqual(env.recovery, { before: '원본', text: '내 초안' });
  env.file = '바깥 둘째';
  assert.equal(await env.save.flush(true), false);
  assert.equal(env.save.outside, '바깥 둘째');
  assert.equal(env.file, '바깥 둘째');
  assert.equal(await env.save.flush(true), true);
  assert.equal(env.file, '내 초안');
  assert.equal(env.recovery, undefined);
});

test('a competing create keeps the new journal draft intact', async () => {
  const env = fixture({ initial: null });
  env.save.edit('일지 첫 줄');
  env.file = '다른 창에서 만든 일지';
  assert.equal(await env.save.close(), false);
  assert.equal(env.file, '다른 창에서 만든 일지');
  assert.equal(env.save.state, 'conflict');
  assert.deepEqual(env.recovery, { before: null, text: '일지 첫 줄' });
  env.save.useOutside();
  assert.equal(env.save.draft, env.file);
});

test('a failed write retains the draft and a late acknowledgement does not duplicate the write', async () => {
  let calls = 0;
  const env = fixture({ commit: async (_before, after) => {
    if (++calls === 2) env.file = after;
    throw new Error('저장 응답 없음');
  } });
  env.save.edit('초안');
  assert.equal(await env.save.flush(), false);
  assert.equal(env.save.state, 'failed');
  assert.deepEqual(env.recovery, { before: '원본', text: '초안' });
  assert.equal(await env.save.flush(), true);
  assert.equal(env.save.state, 'saved');
  assert.equal(calls, 2);
});

test('a normalized save is adopted only when no newer local edits would be overwritten', async () => {
  const stored = '정규화된 파일';
  const entered = deferred();
  const release = deferred();
  const env = fixture({ commit: async () => {
    entered.resolve();
    await release.promise;
    env.file = stored;
  } });
  env.save.edit('초안');
  const saving = env.save.flush();
  await entered.promise;
  env.save.edit('다음 초안');
  release.resolve();
  assert.equal(await saving, false);
  assert.equal(env.save.draft, '다음 초안');
  assert.equal(env.save.outside, stored);
  assert.deepEqual(env.applied, []);
  env.save.useOutside();
  assert.deepEqual(env.applied, [stored]);
});

test('detached editors hand off separate drafts for the same path without stealing from active editors', () => {
  const scope = {};
  const path = 'MI/노트/합성.md';
  const one = recoverEditorDraft(scope, path);
  one.update({ before: '', text: '첫째' });
  const two = recoverEditorDraft(scope, path);
  assert.equal(two.draft, undefined);
  two.update({ before: '', text: '둘째' });
  one.retire();
  two.retire();
  const reopened = recoverEditorDraft(scope, path);
  assert.deepEqual(reopened.draft, { before: '', text: '둘째' });
  two.update({ before: '둘째', text: '늦은 응답' });
  assert.deepEqual(recoverEditorDraft(scope, path).draft, { before: '', text: '첫째' });
});

test('typing saves two seconds after a pause and every five seconds without one',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let clock=0;
  t.mock.method(performance,'now',()=>clock);
  const pass=async(ms:number)=>{ for(let i=0;i<ms;i+=100){ clock+=100; t.mock.timers.tick(100); await new Promise(r=>setImmediate(r)); } };
  let file='';
  const save=new EditorSave({initial:'',read:async()=>file,commit:async(_,text)=>{file=text;},apply(){},status(){},recover(){}});
  save.edit('a');
  await pass(1900);
  assert.equal(file,'');
  await pass(200);
  assert.equal(file,'a');
  for(let i=0;i<48;i++){ save.edit('b'+i); await pass(100); }
  assert.equal(file,'a');
  for(let i=48;i<53;i++){ save.edit('b'+i); await pass(100); }
  assert.match(file,/^b(49|50)$/);
  assert.ok(await save.close());
  assert.equal(file,'b52');
});

test('a letter typed and deleted again never ends in a question about an outside change',async()=>{
  const env=fixture();
  env.save.edit('원본 가');
  env.save.checkpoint();
  env.save.edit('원본');
  env.file='바깥 글';
  assert.ok(await env.save.flush());
  assert.equal(env.save.state,'saved');
  assert.equal(env.file,'바깥 글');
  assert.deepEqual(env.applied,['바깥 글']);
});

test('a draft cut off after its own write reached the file goes on, and a foreign change still asks',async()=>{
  const started=deferred();
  const env=fixture({commit:async(_,after)=>{env.file=after;started.resolve();await new Promise(()=>{});}});
  env.save.edit('원본 하나');
  void env.save.flush();
  await started.promise;
  env.save.edit('원본 하나 둘');
  const cut=JSON.parse(JSON.stringify(env.recovery)) as Draft;
  for (const [file,state] of [['원본 하나','pending'],['남의 글','conflict']] as const) {
    let now=file as string;
    const next=new EditorSave({initial:file,draft:cut,read:async()=>now,commit:async(before,after)=>{
      assert.equal(before,file); now=after; },apply(){},status(){},recover(){}});
    assert.equal(next.state,state);
    if (state==='pending') { assert.ok(await next.close()); assert.equal(now,'원본 하나 둘'); }
  }
});

test('a draft typed on the text still in the file is saved, not questioned',async()=>{
  let file:string|null='원본', recovery:Draft|undefined={before:'원본',text:'꺼지기 전 글'};
  const states:string[]=[];
  const save=new EditorSave({initial:file,draft:recovery,read:async()=>file,commit:async(_,text)=>{file=text;},
    apply(){},status:state=>states.push(state),recover:draft=>{recovery=draft;}});
  assert.equal(save.state,'pending');
  assert.equal(recovery?.text,'꺼지기 전 글');
  assert.ok(await save.close());
  assert.equal(file,'꺼지기 전 글');
  assert.equal(recovery,undefined);
  assert.ok(!states.includes('conflict'));
});
