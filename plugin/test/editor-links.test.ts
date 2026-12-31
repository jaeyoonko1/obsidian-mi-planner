import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test, { type TestContext } from 'node:test';
import type { App, Plugin } from 'obsidian';
import type { Context } from '../src/contract';
import { createWorkspaceData } from '../src/data/workspace';
import { completeLink, followLink, linkCandidates, openExternalLink, previewLink } from '../src/editor/links';
import { inlineToHtml, serializeInline, styledChars } from '../src/core/markdown/inline';
import { standalonePresentation } from '../src/core/markdown/lines';
import { readDocument, writeDocument } from '../src/core/markdown/serialize';
import { attachNoteFiles, inspectPpt, noteFiles } from '../src/editor/paste';

const note = (title: string, id: number, mtime = 1, aliases?: string | string[]) => ({
  path: 'MI/노트/' + title + '.md', stat: { mtime },
  frontmatter: { mi_type: 'note', mi_id: 'N-' + (1000 + id), aliases },
});

async function fixture(t: TestContext, files: { path: string; stat: { mtime: number }; frontmatter: object }[],
                       recent: string[] = [], presentations: string[] = []) {
  const workspace = Object.assign(new EventEmitter(), { getLastOpenFiles: () => recent });
  const app = {
    workspace,
    vault: Object.assign(new EventEmitter(), {
      adapter: { exists: async () => false },
      getMarkdownFiles: () => files,
      getFiles: () => presentations.map(path => ({ path, stat: { mtime: 5 } })),
      getFileByPath: (path: string) => files.find(file => file.path === path),
    }),
    metadataCache: Object.assign(new EventEmitter(), { getFileCache: (file: object) => file }),
  } as unknown as App;
  const plugin = { registerEvent() {}, register: (fn: () => void) => t.after(fn) } as unknown as Plugin;
  const data = await createWorkspaceData(app, plugin, { parse: JSON.parse, stringify: JSON.stringify });
  const opened: string[][] = [];
  const ctx = { data, open: (...args: string[]) => opened.push(args) } as unknown as Context;
  return { ctx, cache:app.metadataCache, workspace, opened, vault: app.vault as unknown as EventEmitter,
    targets: (query: string) => linkCandidates(ctx, query).map(item => item.target) };
}

test('a mention uses the original filename, including capitals', async t => {
  const from = note('MySource',1), to = note('Target',2);
  const { ctx, cache } = await fixture(t,[from,to]);
  cache.resolvedLinks = { [from.path]: { [to.path]: 1 } };
  assert.equal(ctx.data.mentions!.find(to.path)[0]?.title,'MySource');
});

test('Standalone slides use the embed UI without changing wiki source or list syntax', () => {
  const lines = ['[[발표.pptx]]', '  - [[자료/발표.PPTX#3]]  ', '1. [x] [[발표.pptx#id=257]]', '- [ ] [[발표.pptx]]'];
  const source = lines.join('\r\n') + '\r\n끝';
  const doc = readDocument(source);
  for (const [i, line] of lines.entries()) {
    const row = doc.rows[i];
    assert.ok(row.type === 'line');
    assert.equal(standalonePresentation(line), row.text.trim().slice(2,-2));
    assert.match(inlineToHtml(row.text), /data-office-embed/);
    assert.doesNotMatch(inlineToHtml(row.text,true,false), /data-office-embed/);
    row.text = serializeInline(styledChars(row.text));
  }
  const end = doc.rows.at(-1)!;
  assert.ok(end.type === 'line');
  end.text += '!';
  assert.equal(writeDocument(doc), source + '!');
  for (const line of ['[[발표.pptx|발표]]','[[발표.pptx|발표.pptx]]','참고 [[발표.pptx]]','[[발표.pptx]] 설명',
    '[[발표.pptx]][[다른.pptx]]','[[발표.potx]]','[[발표.pptx#abc]]','## [[발표.pptx]]','- [ ] [[발표.pptx]] [[T-1234]]']) {
    assert.equal(standalonePresentation(line), undefined);
    assert.doesNotMatch(inlineToHtml(line), /data-office-embed/);
  }
});

test('Vault PPT candidates share the cap, preserve paths and consume only one embed prefix', async t => {
  const files = ['A/발표.pptx','B/발표.pptx','MI/첨부/소개.PPTX','미리.potx', 'bad[1].pptx'];
  const { ctx, targets, vault } = await fixture(t, [note('발표',1,10)], [], files);
  assert.deepEqual(targets('발표'), ['발표', ...files.slice(0,2)]);
  const [ppt] = linkCandidates(ctx, '소개');
  assert.match(ppt.label, /PPT/);
  assert.equal(ppt.target, files[2]);
  assert.deepEqual(linkCandidates(ctx,'발표',true).map(row=>row.target),files.slice(0,2));
  const [slide] = linkCandidates(ctx,'소개#2',true);
  assert.equal(completeLink('/PPT 소개#2',0,9,slide).text,'![[MI/첨부/소개.PPTX#2]]');
  assert.deepEqual(linkCandidates(ctx,'소개#0',true),[]);
  for (const prefix of ['[[','![[']) {
    const text = '앞 ' + prefix + '소개 뒤';
    assert.deepEqual(completeLink(text, text.indexOf('[['), text.indexOf(' 뒤'), ppt),
      { text:'앞 ![[MI/첨부/소개.PPTX]] 뒤', offset:2 + ppt.target.length });
  }
  assert.equal(completeLink('[[발',0,3,linkCandidates(ctx,'발')[0]).text,'[[발표]]');
  assert.deepEqual(targets('미리'), []);
  assert.deepEqual(targets('bad'), []);
  vault.emit('rename',{path:'C/이동.pptx',stat:{mtime:2}}, files[0]);
  vault.emit('delete',{path:files[1]});
  assert.deepEqual(targets('발표'), ['발표']);
  assert.deepEqual(targets('이동'), ['C/이동.pptx']);
  for (let i=0;i<9;i++) vault.emit('create',{path:'예시'+i+'.pptx',stat:{mtime:i}});
  assert.equal(targets('예시').length,8);
  Object.assign(ctx,{officeEnabled:false});
  assert.deepEqual(targets('pptx'), []);
});

test('File batches keep original PPT bytes and order and reject partial insertion', async () => {
  const files = [new File(['PK\x03\x04one'],'가.PPTX'), new File(['PK\x03\x04two'],'나.pptx'),new File(['x'],'다.potx')];
  const transfer = { files } as unknown as DataTransfer;
  assert.deepEqual(noteFiles(transfer,false), []);
  const batch = noteFiles(transfer,true);
  assert.deepEqual(batch,files.slice(0,2));
  const copied: string[] = [];
  const data = { async attach(file: Blob,name:string) { copied.push(await file.text()); return 'MI/첨부/'+name; } };
  const choice = {decks:await inspectPpt(batch),folder:'MI/첨부'};
  assert.equal(await attachNoteFiles(data,batch,choice), '![[MI/첨부/가.PPTX]]\n![[MI/첨부/나.pptx]]');
  assert.deepEqual(copied,['PK\x03\x04one','PK\x03\x04two']);
  await assert.rejects(attachNoteFiles({async attach(_,name) {
    if (name === '나.pptx') throw Error('쓰기 실패');
    return name;
  }}, batch,choice), /쓰기 실패/);
});

test('Recent files rank opens and edits together and filter before limiting', async t => {
  const a = note('Demo A', 1), b = note('Demo B', 2, 12);
  const journal = { path: 'MI/일지/2026-12-15.md', stat: { mtime: 19 },
    frontmatter: { mi_type: 'journal', mi_id: 'jr/2026-12-15' } };
  const issue = { path: 'MI/이슈/T-2001.md', stat: { mtime: 14 },
    frontmatter: { mi_type: 'issue', mi_id: 'T-2001', title: 'Demo Task', level: 'issue', status: 'todo' } };
  const { ctx: {data}, workspace } = await fixture(t, [b, issue, journal, a], [a.path]);
  assert.deepEqual(data.recentFiles(3).map(x => x.title), ['Demo A', '2026-12-15', 'Demo Task']);
  workspace.emit('file-open', b);
  assert.deepEqual(data.recentFiles(2, 'note').map(x => x.path), [b.path, a.path]);
  journal.stat.mtime = Date.now() + 500;
  assert.equal(data.recentFiles(1)[0].recent, data.linkInfo(journal.path)?.recent);
  assert.equal(data.recentFiles(1, 'issue')[0].mtime, 14);
  assert.equal(data.recentFiles(1, 'journal')[0].id, '2026-12-15');
  assert.deepEqual(data.recentFiles(0), []);
});

test('palette ranks journal visits, note opens and edits after excluding current, missing and system files', async t => {
  const a = note('Demo A',1), b = note('Demo B',2), gone = note('Gone',3,500);
  const journal = {path:'MI/일지/2026-12-15.md',stat:{mtime:5},frontmatter:{mi_type:'journal',mi_id:'jr/2026-12-15'}};
  const files = [a,b,gone,journal,{...note('Hidden',4,600),path:'MI/노트/.휴지통/Hidden.md'},
    {...note('Backup',5,700),path:'MI/보관/Backup.md'},
    {path:'MI/이슈/T-2001.md',stat:{mtime:800},frontmatter:{mi_type:'issue',mi_id:'T-2001',title:'Demo',level:'issue',status:'todo'}}];
  const {ctx:{data},workspace} = await fixture(t,files);
  files.splice(files.indexOf(gone),1);
  assert.deepEqual(data.recentFiles(2,'documents',a.path).map(x=>x.path),[journal.path,b.path]);
  workspace.emit('file-open',a);
  data.visitJournal('2026-12-15');
  workspace.emit('file-open',b);
  assert.deepEqual(data.recentFiles(5,'documents',b.path).map(x=>x.path),[journal.path,a.path]);
  a.stat.mtime = Date.now()+500;
  assert.deepEqual(data.recentFiles(2,'documents').map(x=>x.path),[a.path,b.path]);
});

test('palette gets twenty recent notes from 3000 documents without reading bodies', async t => {
  const files = Array.from({length:3000},(_,i)=>note('Demo '+i,i,(i*997)%3000));
  const {ctx:{data}} = await fixture(t,files);
  data.read = async()=>assert.fail('Unexpected body read');
  const expected = [...files].sort((a,b)=>b.stat.mtime-a.stat.mtime).slice(0,20).map(file=>file.path);
  const samples = Array.from({length:3},()=>{
    const start = performance.now();
    const items = data.recentFiles(20,'documents');
    const elapsed = performance.now()-start;
    assert.deepEqual(items.map(item=>item.path),expected);
    return elapsed;
  }).sort((a,b)=>a-b);
  t.diagnostic('recentFiles(20) / 3000 docs (ms): median='+samples[1].toFixed(2));
});

test('Recent shelf keeps the top eight on a 6000-document index without reads', async t => {
  const files = Array.from({ length: 6000 }, (_, i) => note('Demo ' + i, i, i));
  const { ctx: {data} } = await fixture(t, files);
  const samples = Array.from({ length: 60 }, () => {
    const start = performance.now();
    const items = data.recentFiles(8);
    const elapsed = performance.now() - start;
    assert.equal(items.length, 8);
    assert.equal(items[0].path, files[5999].path);
    assert.equal(items[7].path, files[5992].path);
    return elapsed;
  }).sort((a,b) => a - b);
  t.diagnostic('recentFiles(8) / 6000 docs (ms): p95=' + samples[56].toFixed(2));
});

test('Notes come before newer tasks and journals for a short keyword', async t => {
  const tasks = Array.from({ length: 8 }, (_, i) => ({ path: `MI/이슈/T-${2000 + i}.md`, stat: { mtime: 100 + i },
    frontmatter: { mi_type: 'issue', mi_id: `T-${2000 + i}`, title: 'HBM 측정 ' + i, level: 'issue', status: 'todo' } }));
  const { targets } = await fixture(t, [...tasks, note('오늘 평가 hbm', 1, 1), note('HBM 정리', 2, 2)]);
  assert.deepEqual(targets('hbm').slice(0, 2), ['HBM 정리', '오늘 평가 hbm']);
  assert.equal(targets('hbm').length, 8);
  assert.deepEqual(targets('평가 HBM'), ['오늘 평가 hbm']);
  assert.ok(targets('측정').every(target => target.startsWith('T-')));
});

test('More than eight matching notes leave no room for tasks', async t => {
  const task = { path: 'MI/이슈/T-3000.md', stat: { mtime: 999 },
    frontmatter: { mi_type: 'issue', mi_id: 'T-3000', title: 'hbm 작업', level: 'issue', status: 'todo' } };
  const { targets } = await fixture(t, [task, ...Array.from({ length: 9 }, (_, i) => note('hbm ' + i, i, i))]);
  assert.deepEqual(targets('hbm'), ['hbm 8', 'hbm 7', 'hbm 6', 'hbm 5', 'hbm 4', 'hbm 3', 'hbm 2', 'hbm 1']);
});

test('Recent opens and edits outrank eight prefix hits, including for an empty query', async t => {
  const files = Array.from({ length: 8 }, (_, i) => note('HBM ' + i, i));
  const last = note('오늘 평가 hbm', 8, 10);
  const { targets, workspace } = await fixture(t, [...files, last], [last.path, files[5].path]);
  assert.equal(targets('hbm').length, 8);
  assert.deepEqual(targets('hbm').slice(0, 2), ['오늘 평가 hbm', 'HBM 5']);
  workspace.emit('file-open', files[7]);
  assert.deepEqual(targets('  ').slice(0, 2), ['HBM 7', '오늘 평가 hbm']);
  last.stat.mtime = Date.now() + 100;
  assert.equal(targets('hbm')[0], '오늘 평가 hbm');
});

test('Equal timestamps favor title, word and interior matches, then aliases', async t => {
  const { targets } = await fixture(t, [
    note('가hbm', 1), note('다 HBM', 2), note('hBm 시작', 3), note('가나다', 4, 1, 'HBM'),
  ]);
  assert.deepEqual(targets('hbM'), ['hBm 시작', '다 HBM', '가hbm', '가나다']);
});

test('All words must match across normalized titles, paths, aliases and issue IDs', async t => {
  const { targets } = await fixture(t, [
    note('A/오늘 평가 hbm', 1, 2, ['합성 별명', '비교']), note('B/오늘 평가 hbm', 2),
    note('평가', 3), note('평가[검사]', 4),
    { path: 'MI/이슈/T-1001.md', stat: { mtime: 3 },
      frontmatter: { mi_type: 'issue', mi_id: 'T-1001', title: '일정', aliases: ['기한'], level: 'issue', status: 'todo' } },
  ]);
  assert.deepEqual(targets('HBM   평가'.normalize('NFD')), ['MI/노트/A/오늘 평가 hbm', 'MI/노트/B/오늘 평가 hbm']);
  assert.deepEqual(targets('별명 비교 오늘'), ['MI/노트/A/오늘 평가 hbm']);
  assert.deepEqual(targets('A/오늘'), ['MI/노트/A/오늘 평가 hbm']);
  assert.deepEqual(targets('기한 t-1001'), ['T-1001']);
  assert.deepEqual(targets('검사'), []);
});

test('Web links request the external action without opening a note', async t => {
  const { ctx, opened } = await fixture(t, []);
  const url = 'https://example.com/a?b=1';
  const actions: unknown[][] = [];
  ctx.action = (...args) => { actions.push(args); };
  followLink(ctx, url);
  assert.deepEqual(actions, [['open-link', url]]);
  assert.deepEqual(opened, []);
});

test('Only safe URLs reach the shell and launch errors propagate', async () => {
  const sent: string[] = [];
  const shell = { async openExternal(url: string) { sent.push(url); }, openPath:assert.fail };
  const safe = ['https://example.com/a?b=1', 'mailto:test@example.com'];
  for (const url of safe) await openExternalLink(url, shell);
  for (const url of ['javascript:alert(1)', 'file:///test', 'data:text/plain,test', 'https://example.com/\n']) {
    await assert.rejects(openExternalLink(url, shell));
  }
  assert.deepEqual(sent, safe);
  await assert.rejects(openExternalLink(safe[0], { ...shell, async openExternal() { throw new Error('failed'); } }), /failed/);
});

test('An alias selects the right note even when another title differs only in case', async t => {
  const first = note('A/HBM', 1);
  const { targets, ctx, opened, vault } = await fixture(t, [first, note('B/hbm', 2, 1, ['합성별명'])]);
  const [target] = targets('합성별명');
  followLink(ctx, target);
  assert.deepEqual(opened, [['note', 'N-1002']]);
  assert.equal(target, 'MI/노트/B/hbm');
  assert.deepEqual(targets('HBM').sort(), ['MI/노트/A/HBM', 'MI/노트/B/hbm']);
  vault.emit('delete', first);
  assert.deepEqual(targets('합성별명'), ['hbm']);
});

test('Journal links use the indexed path for insertion, preview and day navigation', async t => {
  const path = 'MI/일지/2026/2026-12-15.md';
  const { targets, ctx, opened } = await fixture(t, [
    { path, stat: { mtime: 5 }, frontmatter: { mi_type: 'journal', mi_id: 'jr/2026-12-15', aliases: '기록' } },
  ]);
  const target = 'MI/일지/2026/2026-12-15';
  assert.deepEqual(targets('기록 12-15'), [target]);
  assert.equal(previewLink(ctx, target).title, '2026-12-15');
  followLink(ctx, target);
  assert.deepEqual(opened, [['day', '2026-12-15']]);
  followLink(ctx, '2026-12-15');
  assert.deepEqual(opened[1], ['day', '2026-12-15']);
});

test('Link completion stays capped on a 6000-document index without reading files', async t => {
  const files = Array.from({ length: 6000 }, (_, i) => note('합성 평가 HBM ' + i, i, i, ['별명 ' + i]));
  const { targets } = await fixture(t, files);
  const samples: number[] = [];
  for (let i = 0; i < 60; i++) {
    const start = performance.now();
    const results = targets(['', 'hbm', 'HBM 평가', '별명'][i % 4]);
    samples.push(performance.now() - start);
    assert.equal(results.length, 8);
    assert.equal(results[0], '합성 평가 HBM 5999');
  }
  samples.sort((a, b) => a - b);
  t.diagnostic('6000 docs / 60 queries (ms): p95=' + samples[56].toFixed(2) + ', max=' + samples[59].toFixed(2));
});

test('outside titles · MI first, folder disambiguation, exclusions and native source only',async t=>{
  const files=[note('기록',1),...['A/기록.md','B/기록.md','기록.md','기록/제목.md','비공개/기록.md',
    '.trash/기록.md','MI/보관/기록.md','A/.숨김/기록.md','휴지통/기록.md','A/test.txt']
    .map(path=>({path,stat:{mtime:1},frontmatter:{}}))];
  const {ctx,cache,opened,vault}=await fixture(t,files);
  Object.assign(cache,{isUserIgnored:(path:string)=>path.startsWith('비공개/')});
  ctx.source=path=>{opened.push(['source',path])};
  ctx.notify=text=>{opened.push(['notice',text])};
  const choices=linkCandidates(ctx,'기록');
  assert.deepEqual(choices.map(c=>c.target),['기록','A/기록.md','B/기록.md','기록.md']);
  assert.deepEqual(choices.slice(1).map(c=>c.folder),['A','B','볼트 최상위']);
  assert.equal(ctx.data.notes.size,1);
  assert.equal(linkCandidates(ctx,'기록',true).length,0);
  for (const item of choices.slice(1)) {
    const link=completeLink('[[기록',0,4,item);
    assert.equal(link.text,'[['+item.target+']]');
    assert.equal(previewLink(ctx,item.target).title,'기록');
    followLink(ctx,item.target);
    assert.deepEqual(opened.pop(),['source',item.target]);
  }
  followLink(ctx,'기록');
  assert.deepEqual(opened.pop(),['note','N-1001']);
  vault.emit('delete',files[1]);
  assert.ok(!linkCandidates(ctx,'기록').some(c=>c.target==='A/기록.md'));
  const added={path:'D/새글.md',stat:{mtime:2},frontmatter:{}};
  files.push(added);vault.emit('create',added);
  assert.equal(linkCandidates(ctx,'새글')[0]?.target,added.path);
  const old=added.path;added.path='D/바꿈.md';vault.emit('rename',added,old);
  assert.deepEqual(linkCandidates(ctx,'새글'),[]);
  assert.equal(linkCandidates(ctx,'바꿈')[0]?.target,added.path);
});

test('outside titles · 5000 files, bounded first page and per-key medians',async t=>{
  const files=Array.from({length:5000},(_,i)=>({path:'합성/기록'+i+'.md',stat:{mtime:i},frontmatter:{}}));
  const {ctx}=await fixture(t,files);
  for(const query of ['', '기','기록','기록4','기록49','기록4999','없음']) {
    const samples=[];
    for(let i=0;i<31;i++) {
      const start=performance.now();
      const items=linkCandidates(ctx,query);
      samples.push(performance.now()-start);
      assert.equal(items.length,query==='없음'?0:query==='기록4999'?1:8);
    }
    const median=samples.sort((a,b)=>a-b)[15];
    t.diagnostic(JSON.stringify({query,median}));
    assert.ok(median<10);
  }
});
