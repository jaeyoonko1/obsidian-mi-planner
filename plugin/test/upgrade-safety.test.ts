// 0.8.20에서 실패하는 시험. plugin/test/에 복사하고 `npm test`로 돌린다. 자료는 모두 가상이다.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { createRequire } from 'node:module';
import { withStepGuide } from '../src/core/plan/table';
import { Store } from '../src/data/store';
import type { App, Plugin } from 'obsidian';
import type { Context } from '../src/contract';
import { actions } from '../src/actions';
import { agentPreview } from '../src/data/agents';
import { replaceFrontmatter, splitDocument } from '../src/data/document';
import { createWorkspaceData } from '../src/data/workspace';

// Coerces bare numbers like Obsidian's YAML reader does.
const yaml = {
  parse: (text: string) => Object.fromEntries(text.split(/\r?\n/).filter(line => /^\w+:/.test(line)).map(line => {
    const at = line.indexOf(':'), raw = line.slice(at + 1).trim();
    return [line.slice(0, at), /^["[{]/.test(raw) ? JSON.parse(raw) : /^\d+(\.\d+)?$/.test(raw) ? Number(raw) : raw];
  })),
  stringify: (fields: object) => Object.entries(fields).map(([key, value]) =>
    key + ': ' + (typeof value === 'string' && !/^\d/.test(value) ? value : JSON.stringify(value))).join('\n') + '\n',
};

// Files are bytes, so a wrong decode is as destructive here as on disk.
function fixture(initial: Record<string, string | Uint8Array>) {
  const files = new Map(Object.entries(initial).map(([path, value]) => [path, Buffer.from(value as string)]));
  const folders = new Set(['MI', 'MI/.mi', 'MI/노트', 'MI/이슈', 'MI/제품', 'MI/제품/합성']);
  const metadata = new EventEmitter(), events = new EventEmitter();
  const notices: string[] = [], cleanups: (() => void)[] = [];
  const hidden = (path: string) => path.split('/').some(part => part.startsWith('.'));
  const read = (path: string) => { assert.ok(files.has(path), 'missing ' + path); return files.get(path)!.toString('utf8'); };
  const stats = new Map<string, object>();
  const entry = (path: string) => {
    if (!stats.has(path)) stats.set(path, { path, stat: { mtime: 1, ctime: 1, size: files.get(path)!.length } });
    return stats.get(path)!;
  };
  const file = (path: string) => files.has(path) && !hidden(path) ? entry(path) : null;
  const folder = (path: string) => folders.has(path) ? { path, children: [] } : null;
  const put = (path: string, text: string) => { files.set(path, Buffer.from(text)); };
  const visible = () => [...files.keys()].filter(path => !hidden(path));
  const vault = {
    adapter: {
      exists: async (path: string) => files.has(path) || folders.has(path),
      read: async (path: string) => read(path), write: async (path: string, text: string) => put(path, text),
      readBinary: async (path: string) => new Uint8Array(files.get(path)!).buffer,
      process: async (path: string, fn: (text: string) => string) => { const next = fn(read(path)); put(path, next); return next; },
      mkdir: async (path: string) => { folders.add(path); },
      copy: async (from: string, to: string) => { files.set(to, files.get(from)!); },
      rename: async (from: string, to: string) => { files.set(to, files.get(from)!); files.delete(from); },
      trashSystem: async () => false, trashLocal: async (path: string) => { files.delete(path); },
      list: async () => ({ files: [], folders: [] }),
    },
    getFileByPath: file, getFolderByPath: folder, getAbstractFileByPath: (path: string) => file(path) ?? folder(path),
    getFiles: () => visible().map(entry), getAllFolders: () => [...folders].map(folder),
    getMarkdownFiles: () => visible().filter(path => path.endsWith('.md')).map(entry),
    read: async ({ path }: { path: string }) => read(path), cachedRead: async ({ path }: { path: string }) => read(path),
    readBinary: async ({ path }: { path: string }) => new Uint8Array(files.get(path)!).buffer,
    createFolder: async (path: string) => { folders.add(path); }, trash: async ({ path }: { path: string }) => { files.delete(path); },
    create: async (path: string, text: string) => { assert.ok(!files.has(path)); put(path, text); return entry(path); },
    createBinary: async (path: string, bytes: ArrayBuffer) => { files.set(path, Buffer.from(bytes)); return entry(path); },
    copy: async ({ path }: { path: string }, to: string) => { files.set(to, files.get(path)!); return entry(to); },
    process: async ({ path }: { path: string }, fn: (text: string) => string) => { const next = fn(read(path)); put(path, next); return next; },
    on: events.on.bind(events),
  };
  const app = {
    vault, fileManager: { trashFile: async ({ path }: { path: string }) => { files.delete(path); return true; } },
    metadataCache: { on: metadata.on.bind(metadata), resolvedLinks: {}, getFileCache: ({ path }: { path: string }) => {
      try { return { frontmatter: splitDocument(read(path), yaml).fields }; } catch { return {}; }
    } },
  } as unknown as App;
  const plugin = { registerEvent() {}, register: (fn: () => void) => cleanups.push(fn) } as unknown as Plugin;
  return { files, read, notices, app, close: () => cleanups.forEach(fn => fn()),
    setup: () => createWorkspaceData(app, plugin, yaml, (message => { notices.push(message); }) as never) };
}

const notePath = 'MI/노트/합성.md';
const note = '---\nmi_type: note\nmi_id: N-0001\n---\n처음 글\n';
const context = (data: Awaited<ReturnType<ReturnType<typeof fixture>['setup']>>) =>
  ({ data, notify() {}, me: '합성인' }) as unknown as Context;
const issueText = (id: string, extra = '') => `---\nmi_type: issue\nmi_id: ${id}\ntitle: 합성\nlevel: issue\nstatus: todo\n${extra}---\n`;

test('기준 · 정상 볼트에서는 노트와 이슈가 저장된다', async t => {
  const f = fixture({ [notePath]: note }); t.after(f.close);
  const data = await f.setup();
  await data.commit('노트 편집', [{ path: notePath, text: note + '새 글\n', expected: note }]);
  await actions(context(data)).createIssue({ title: '합성 이슈' });
  assert.match(f.read(notePath), /새 글/);
  assert.equal(data.issues.size, 1);
});

for (const [name, broken] of [['빈 파일', ''], ['잘린 파일', '{"a":{"la'], ['0으로 채워진 파일', '\0'.repeat(64)], ['배열', '[]']]) {
  test('U-01 · recovery.json이 ' + name + '이어도 저장된다', async t => {
    const f = fixture({ [notePath]: note, 'MI/.mi/recovery.json': broken }); t.after(f.close);
    const data = await f.setup();
    await data.commit('노트 편집', [{ path: notePath, text: note + '새 글\n', expected: note }]);
    assert.match(f.read(notePath), /새 글/);
  });
}

test('U-02 · 저장 중 꺼져 빈 노트가 되면 recovery.json의 글을 알리거나 초안으로 보여 준다', async t => {
  const text = note + '꺼지기 직전 글\n';
  const f = fixture({ [notePath]: '', 'MI/.mi/recovery.json': JSON.stringify({
    '11111111-1111-4111-8111-111111111111': { label: '노트 편집', writes: [{ path: notePath, text, expected: note }], before: [note] } }) });
  t.after(f.close);
  const data = await f.setup();
  assert.ok(data.drafts!.paths.includes(notePath) || f.notices.length > 0, '초안도 알림도 없다');
});

const cp949 = Buffer.from([0xC7,0xD1,0xB1,0xDB]); // '한글'
const kept = (files: Map<string, Buffer>, bytes: Buffer) => [...files.values()].some(value => value.includes(bytes));
test('U-03 · CP949 노트를 고쳐도 원래 바이트가 파일이나 보관본에 남는다', async t => {
  const f = fixture({ [notePath]: Buffer.concat([Buffer.from('---\nmi_type: note\nmi_id: N-0001\n---\n'), cp949, Buffer.from('\n')]) });
  t.after(f.close);
  const data = await f.setup();
  const before = (await data.read(notePath))!;
  await data.commit('노트 편집', [{ path: notePath, text: before + 'x\n', expected: before }]).catch(() => undefined);
  assert.ok(kept(f.files, cp949), '한글 원본 바이트가 어디에도 없다');
});

test('U-03 · CP949 Step 표를 고쳐도 원래 바이트가 파일이나 보관본에 남는다', async t => {
  const plan = 'MI/제품/합성/R1.md', table = 'MI/제품/합성/R1.steps.tsv';
  const f = fixture({ [plan]: '---\nmi_type: plan\nmi_id: PL-000001\nproduct: P-000001\nplan: R1\nsteps_file: R1.steps.tsv\n---\n표 안내\n',
    [table]: Buffer.concat([Buffer.from('id\tkind\tname\nS-000001\tmi\t'), cp949, Buffer.from('\n')]) });
  t.after(f.close);
  const data = await f.setup();
  let rows; try { rows = await data.steps('PL-000001'); } catch { return; } // Refusing to open is also safe.
  await data.writeSteps('PL-000001', rows.map(row => ({ ...row, owner: 'kim' })), rows).catch(() => undefined);
  assert.ok(kept(f.files, cp949), '한글 원본 바이트가 어디에도 없다');
});

for (const [name, broken] of [['빈 파일', ''], ['글자로 적힌 번호', '{"T":"3","N":"1"}']]) {
  test('U-04 · ids.json이 ' + name + '이어도 새 이슈를 만든다', async t => {
    const f = fixture({ 'MI/이슈/T-0003.md': issueText('T-0003'), 'MI/.mi/ids.json': broken }); t.after(f.close);
    const data = await f.setup();
    await actions(context(data)).createIssue({ title: '합성 새 이슈' });
    assert.ok(f.files.has('MI/이슈/T-0004.md'));
  });
}

test('U-05 · 읽지 못한 이슈 파일이 다음 번호를 쓰고 있어도 새 이슈를 만든다', async t => {
  const broken = '---\nmi_type: issue\nmi_id: T-0002\ntitle: 합성\n---\n'; // No level and status.
  const f = fixture({ 'MI/이슈/T-0001.md': issueText('T-0001'), 'MI/이슈/T-0002.md': broken, 'MI/.mi/ids.json': '{"T":1}' });
  t.after(f.close);
  const data = await f.setup();
  await actions(context(data)).createIssue({ title: '합성 새 이슈' });
  assert.equal(f.read('MI/이슈/T-0002.md'), broken);
  assert.ok(f.files.has('MI/이슈/T-0003.md'));
});

test('U-06 · state.json이 비어도 보기 설정을 저장한다', async t => {
  const f = fixture({ [notePath]: note, 'MI/.mi/state.json': '' }); t.after(f.close);
  const data = await f.setup();
  await data.remember('issueColumns', ['due']);
  assert.deepEqual(JSON.parse(f.read('MI/.mi/state.json')).issueColumns, ['due']);
});

test('U-07 · 상태만 바꾼 이슈의 다른 속성 값은 그대로다', () => {
  const text = issueText('T-0001', 'f_lot: 00123\nf_rev: 1.10\nf_serial: 12345678901234567890\n');
  const fields = { ...splitDocument(text, yaml).fields, status: 'doing' };
  const next = replaceFrontmatter(text, fields, yaml);
  assert.match(next, /^status: doing$/m);
  for (const line of ['f_lot: 00123', 'f_rev: 1.10', 'f_serial: 12345678901234567890']) assert.ok(next.includes(line + '\n'), line + ' 이 바뀜');
});

test('U-08 · 생성 시각이 같으면 T-0001.md가 충돌 사본보다 먼저다', async t => {
  const f = fixture({ 'MI/이슈/T-0001 (충돌 사본).md': issueText('T-0001'), 'MI/이슈/T-0001.md': issueText('T-0001') }); t.after(f.close);
  const data = await f.setup();
  assert.equal(data.issues.get('T-0001')?.path, 'MI/이슈/T-0001.md');
});

test('U-09 · AI 연결을 해제해도 앞뒤 줄이 한 줄로 붙지 않는다', () => {
  const connected = agentPreview('AGENTS.md', '마지막 규칙').connect! + '나중에 쓴 규칙\n';
  assert.equal(agentPreview('AGENTS.md', connected).disconnect, '마지막 규칙\n나중에 쓴 규칙\n');
});

test('K2 a child detached since confirmation survives Structure trash', async t => {
  const parent='MI/이슈/T-0001.md', child='MI/이슈/T-0002.md';
  const f=fixture({[parent]:issueText('T-0001'),[child]:issueText('T-0002','parent: "[[T-0001]]"\n')});
  t.after(f.close);
  const data=await f.setup();
  assert.equal(data.issues.get('T-0002')?.parent,'T-0001');
  f.files.set(child,Buffer.from(issueText('T-0002')));
  const {buildSync}=createRequire(process.cwd()+'/package.json')('esbuild');
  const code=buildSync({entryPoints:['src/views/structure/records.ts'],bundle:true,platform:'node',external:['obsidian'],write:false}).outputFiles[0].text;
  const mod={exports:{} as typeof import('../src/views/structure/records')};
  new Function('module','require',code)(mod,(id:string)=>id==='obsidian'?{parseYaml:yaml.parse,stringifyYaml:yaml.stringify}:require(id));
  await assert.rejects(mod.exports.trashBranch(data,['T-0001'],['T-0001','T-0002']),/바뀌/);
  assert.ok(f.files.has(parent));
  assert.equal(f.read(child),issueText('T-0002'));
});

test('K5 a move cannot append to a note at a journal destination',async t=>{
  const dest='MI/일지/2026/2026-12-30.md';
  const f=fixture({[dest]:note,[notePath]:note+'이동\n'}); t.after(f.close);
  const data=await f.setup();
  await assert.rejects(data.commit('다음 날로 이동',[
    {path:notePath,text:note,expected:note+'이동\n'},
    {path:dest,text:note+'이동\n',expected:note},
  ]),{name:'Conflict'});
  assert.equal(f.read(dest),note);
  assert.equal(f.read(notePath),note+'이동\n');
});

test('K9 redirecting steps_file during the TSV write rolls back the detached table', async t=>{
  const path='MI/제품/합성/R1.md', tsv='MI/제품/합성/R1.steps.tsv';
  const document=withStepGuide('---\nmi_type: plan\nmi_id: PL-000001\nproduct: P-000001\nplan: R1\nsteps_file: R1.steps.tsv\n---\n','R1.steps.tsv');
  const table='id\tkind\tname\nS-000001\tmi\t합성\n';
  const f=fixture({[path]:document,[tsv]:table}); t.after(f.close);
  const data=await f.setup(), rows=await data.steps('PL-000001');
  const outside=document.replace('R1.steps.tsv','other.steps.tsv');
  const processFile=f.app.vault.process;
  f.app.vault.process=async (file,fn,options)=>{
    const result=await processFile(file,fn,options);
    if(file.path===tsv) f.files.set(path,Buffer.from(outside));
    return result;
  };
  await assert.rejects(data.writeSteps('PL-000001',rows.map(row=>({...row,name:'수정'})),rows),{name:'Conflict'});
  assert.equal(f.read(path),outside);
  assert.equal(f.read(tsv),table);
});

for (const [name,broken] of [
  ['ids.json',''],['ids.json','{"T":"90","N":null,"extra":1}'],
  ['state.json','{"todayScope":null,"navigationOpen":{},"extra":1}'],['state.json','[]'],
  ['tree.json','<<<<<<<'],['tree.json','{"MI/노트/A":false,"MI/노트/B":3}'],
  ['structure.json','{"fields":{},"levels":null,"extra":1}'],['structure.json','{'],
  ['data.json','{"name":5,"extra":1}'],['data.json','{"name":'],
]) test('state repair once '+name+' '+broken,async t=>{
  const path=name==='data.json'?'.obsidian/plugins/mi-planner/data.json':'MI/.mi/'+name;
  const f=fixture({[path]:broken,[notePath]:note,'MI/이슈/T-0004.md':issueText('T-0004'),'MI/이슈/T-0007.md':'미등록'});
  t.after(f.close);
  const data=await f.setup();
  const store=new Store(f.app,()=>{},yaml,message=>f.notices.push(message));
  const load=()=>name==='data.json'?store.readPreferences(path,raw=>({name:typeof raw.name==='string'?raw.name:'나'})):data.read(path);
  await Promise.all([load(),load()]);
  await load();
  const saved=JSON.parse(f.read(path));
  if (name==='ids.json') assert.deepEqual([saved.T,saved.N],[7,1]);
  if (name==='state.json') {
    assert.deepEqual(data.state('navigationOpen',[]),[]);
    assert.deepEqual(data.state('todayScope',{}),{});
    await data.remember('calendarWeekends',false);
  }
  if (broken.includes('extra')) assert.equal(saved.extra,1);
  if (broken.includes('노트/B')) assert.deepEqual(saved,{'MI/노트/B':3});
  if (name==='structure.json') assert.deepEqual(saved,broken.includes('extra')?{extra:1}:{});
  if (name==='data.json') assert.equal(saved.name,'나');
  assert.equal([...f.files].filter(([key,text])=>key.startsWith('MI/.mi/archive/') && text.toString()===broken).length,1);
  assert.equal(f.notices.filter(message=>message.includes(name)).length,1);
});

test('valid state and counter retain CRLF and unknown keys on save',async t=>{
  const raw='{\r\n  "future": {"kept":true}\r\n}\r\n';
  const f=fixture({'MI/.mi/state.json':raw,'MI/.mi/ids.json':raw});
  t.after(f.close);
  const data=await f.setup();
  await data.remember('navigationOpen',[]);
  await actions(context(data)).createIssue({title:'합성'});
  for(const path of ['MI/.mi/state.json','MI/.mi/ids.json']){
    const text=f.read(path);
    assert.equal(JSON.parse(text).future.kept,true);
    assert.ok(text.endsWith('\r\n') && !/(?<!\r)\n/.test(text));
  }
  assert.equal(f.notices.length,0);
});

test('U-05 occupied paths missing from the Vault index are skipped',async t=>{
  const f=fixture({}); t.after(f.close);
  const data=await f.setup();
  const get=f.app.vault.getFileByPath;
  const path='MI/이슈/T-0001.md';
  f.files.set(path,Buffer.from('외부'));
  f.app.vault.getFileByPath=p=>p===path?null:get(p);
  await actions(context(data)).createIssue({title:'합성'});
  assert.ok(f.files.has('MI/이슈/T-0002.md'));
  assert.equal(f.read(path),'외부');
});

test('U-12 an unsafe integer does not exhaust issue numbers',async t=>{
  const id='T-20261231070512123456';
  const f=fixture({['MI/이슈/'+id+'.md']:issueText(id)}); t.after(f.close);
  const data=await f.setup();
  assert.ok(data.issues.has(id));
  await actions(context(data)).createIssue({title:'합성'});
  assert.ok(f.files.has('MI/이슈/T-0001.md'));
});

test('U-08 an older conflict copy never takes the canonical file',async t=>{
  const path='MI/이슈/T-0001.md';
  const f=fixture({'MI/이슈/T-0001 (사본).md':issueText('T-0001'),[path]:issueText('T-0001')}); t.after(f.close);
  f.app.vault.getFileByPath(path)!.stat.ctime=8;
  assert.equal((await f.setup()).issues.get('T-0001')?.path,path);
});

test('U-09 disconnecting CLAUDE preserves CRLF and exact no-suffix text',()=>{
  const before='앞\r\n끝', connected=agentPreview('CLAUDE.md',before).connect!;
  assert.equal(agentPreview('CLAUDE.md',connected).disconnect,before);
  assert.equal(agentPreview('CLAUDE.md',connected+'뒤').disconnect,before+'\r\n뒤');
});

test('U-11 a settings patch preserves fresh outside and unknown values, and rejects a later race',async t=>{
  const path='.obsidian/plugins/mi-planner/data.json';
  const raw='{\r\n  "name":"외부","future":true\r\n}\r\n';
  const f=fixture({[path]:raw}); t.after(f.close);
  const store=new Store(f.app,()=>{},yaml);
  await store.savePreferences(path,raw,{density:'normal'});
  assert.deepEqual(JSON.parse(f.read(path)),{name:'외부',future:true,density:'normal'});
  assert.ok(f.read(path).endsWith('\r\n') && !/(?<!\r)\n/.test(f.read(path)));
  const saved=f.read(path);
  await assert.rejects(store.savePreferences(path,raw,{density:'cozy'}),{name:'Conflict'});
  assert.equal(f.read(path),saved);
});

test('U-14 startup clears exact saved drafts only and keeps different drafts',async t=>{
  const path='MI/.mi/drafts.json';
  const other='MI/노트/다른.md';
  const original={'11111111-1111-4111-8111-111111111111':{path:notePath,before:'이전',text:note},
    '22222222-2222-4222-8222-222222222222':{path:other,noteId:'N-0001',before:'이전',text:note+'더'}};
  const f=fixture({[path]:JSON.stringify(original),[notePath]:note,[other]:note}); t.after(f.close);
  const data=await f.setup();
  assert.deepEqual(data.drafts!.paths,[other]);
  assert.equal([...data.drafts!.states].at(-1)!.draft!.text,note+'더');
  assert.deepEqual(Object.keys(JSON.parse(f.read(path))),['22222222-2222-4222-8222-222222222222']);
  // The save that was still running when the app reloaded arrives now.
  await data.commit('이전 창의 저장',[{path:other,text:note+'더',expected:note}]);
  await new Promise(resolve=>setTimeout(resolve,50));
  await data.drafts!.flush();
  assert.deepEqual(data.drafts!.paths,[]);
});

test('Plan editing one cell preserves CRLF including logical undo and redo',async t=>{
  const path='MI/제품/합성/R1.md', table='MI/제품/합성/R1.steps.tsv';
  const document=withStepGuide('---\nmi_type: plan\nmi_id: PL-000001\nproduct: P-000001\nplan: R1\nsteps_file: R1.steps.tsv\n---\n','R1.steps.tsv');
  const original='id\tcode\tname\tkind\tmethod\ttool_group\ttool\tppid\tstage\towner\tnext_lot\tnote\r\nS-000001\t\t합성\tmi\t\t\t\t\t\t\t\t\r\n';
  const f=fixture({[path]:document,[table]:original}); t.after(f.close);
  const data=await f.setup(), rows=await data.steps('PL-000001');
  const next=rows.map(row=>({...row,name:'수정'}));
  await data.writeSteps('PL-000001',next,rows);
  assert.equal(f.read(table),original.replace('합성','수정'));
  await data.undo();
  assert.equal(f.read(table),original);
  await data.redo();
  assert.equal(f.read(table),original.replace('합성','수정'));
});

test('CR-only documents keep one header, comments and body on property edits',()=>{
  const text='\uFEFF---\rmi_type: issue\rmi_id: T-0001\r# 그대로\rstatus: todo\rf_no: 0012\r---\r본문\r둘\r';
  const doc=splitDocument(text,yaml);
  assert.equal(doc.body,'본문\r둘\r');
  assert.equal(doc.fields.mi_id,'T-0001');
  assert.equal(replaceFrontmatter(text,{...doc.fields,status:'done'},yaml),text.replace('todo','done'));
});
