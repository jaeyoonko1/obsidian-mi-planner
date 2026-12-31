import test from 'node:test';
import assert from 'node:assert/strict';
import type { Context, Note, Write } from '../src/contract';
import { createIssuePage } from '../src/actions';
import { sha256 } from '../src/core/hash';
import { noteTree, notesRoot } from '../src/core/noteTree';
import { pageFamily, pageFolder, pageName, placement, previewFolders } from '../src/views/pageModel';
import { linkAddress, pageBlock, pageLink, pageLinkIcon, pageStyle } from '../src/editor/pageFormat';
import { plainText, serializeInline, styledChars } from '../src/core/markdown/inline';
import { makeRow, rowSource } from '../src/core/markdown/serialize';

const root = notesRoot + '/';

test('page text menu applies and removes links without accepting active content or losing surrounding text', () => {
  const linked = pageLink('앞 글 뒤',2,3,'https://example.invalid/a(b)');
  assert.equal(linked,'앞 [글](https://example.invalid/a%28b%29) 뒤');
  assert.equal(pageLink(linked,2,3,null),'앞 글 뒤');
  assert.throws(() => pageLink('내용',0,2,'javascript:alert(1)'));
  assert.throws(() => pageLink('내용',0,2,'data:text/html,x'));
  assert.throws(() => pageLink('내용',0,0,'https://example.invalid'));
  assert.equal(pageStyle('문장',0,1,{size:18}),'<span style="font-size:18px">문</span>장');
  const row = makeRow({text:'확인'});
  pageBlock(row,'n',3);
  assert.equal(rowSource(row),'3. 확인');
  pageBlock(row,'check',1);
  assert.equal(rowSource(row),'- [ ] 확인');
  row.link='T-0003';
  assert.throws(() => pageBlock(row,'p',1),/이슈/);
});
const example = (path: string, order: number, issue = ''): Note =>
  ({ path: root + path, title: path.split('/').pop()!.slice(0, -3), id: 'N-' + order, order, issue, step: '' });

test('page menu uses ordered siblings, folder bodies and protected descendants', () => {
  const nodes = noteTree([example('가/가.md', 0), example('가/나.md', 2),
    example('가/다/라.md', 3, 'T-0003'), example('가/다/다.md', 1)], { [root + '일지']: 2 }, {files:[],folders:[root+'일지']});
  assert.equal(pageFamily(nodes,root + '가/나.md').prev.path,root + '가/다');
  assert.equal(pageFamily(nodes,root + '가/나.md').outdent,false);
  assert.equal(pageFamily(nodes,root + '가/다/라.md').outdent,true);
  assert.equal(pageFamily(nodes,root + '가').count,3);
  assert.equal(pageFamily(nodes,root + '가').blocked,'');
  assert.equal(pageFamily(nodes,root + '가').linked,true);
  assert.equal(pageFamily(nodes,root + '가/나.md').linked,false);
  assert.match(pageFamily(nodes,root + '일지').blocked,/시스템/);
  assert.match(pageFamily(noteTree([], {}, {files:[],folders:[root+'한 개']}),root + '한 개').blocked,/하나/);
  assert.throws(() => pageFamily(nodes,root + '없음'),/이동/);
});

test('page sheet validates Windows names and never lets the preview escape the notes folder', () => {
  for (const bad of ['..','NUL.txt','LPT1','.숨김','폴더/파일','마침.','a:b','a#b']) assert.throws(() => pageName(bad));
  assert.throws(() => pageName('[공유] 회의: 1차'), /\[ \] : 글자/);
  for (const bad of ['','../보관','/','x//y','a/..','a/COM2','A:\\a']) assert.throws(() => pageFolder(bad));
  assert.equal(pageFolder('의견/결과'), root + '의견/결과');
  assert.equal(pageFolder(root + '의견/결과'), root + '의견/결과');
});

test('page preview selects first matching rule, override, and month without creating folders', () => {
  const issue = { id:'T-0004', fields: { f_area: ['동쪽','서쪽'] }, planned: '2027-01-02' };
  const config = { locations: [{ when: {}, path:'기본', priority:0 },
    { when:{ f_area:'동쪽' }, path:'자료/{f_area}/{issue}', priority:2 }] };
  const auto = placement('auto','','2026-12-15',issue,config);
  assert.equal(auto.folder,root + '자료/동쪽/T-0004');
  assert.equal(placement('folder','별도','2026-12-15',issue,config).folder,root + '별도');
  assert.equal(placement('journal','','2026-12-15',issue,config).folder,root + '일지/2027/2027-01');
  const nodes = noteTree([], {}, {files:[],folders:[root+'자료']});
  assert.deepEqual(previewFolders(auto.folder,nodes),['동쪽','T-0004']);
  assert.equal(nodes.size,2);
});

test('new task and page commit a single ID snapshot, journal link and page together', async () => {
  const saved = '{"T":2,"N":7}';
  const commits: Write[][] = [];
  const ctx = { data: { issues: new Map(), notes: new Map(),
    read: async (path: string) => path.endsWith('ids.json') ? saved : null,
    commit: async (_: string, writes: Write[]) => commits.push(writes),
  } } as unknown as Context;
  const note = await createIssuePage(ctx, '분류', '자료', {title:'분류',planned:'2026-12-15',fields:{f_kind:'검토'}});
  assert.equal(commits.length,1);
  assert.equal(commits[0].length,4);
  const byPath = new Map(commits[0].map(w => [w.path, 'text' in w ? w.text : '']));
  assert.deepEqual(JSON.parse(byPath.get('MI/.mi/ids.json')!),{T:3,N:8});
  assert.equal(commits[0].find(w => w.path.endsWith('ids.json'))!.expected,sha256(saved));
  assert.match(byPath.get('MI/이슈/T-0003.md')!,/f_kind: "검토"/);
  assert.match(byPath.get('MI/일지/2026/2026-12-15.md')!,/\[\[T-0003\]\]/);
  assert.match(byPath.get(root + '자료/분류.md')!,/mi_issue: "T-0003"/);
  assert.equal(note.id,'N-0008');
});

test('a duplicate title never allocates an orphan issue', async () => {
  let commits = 0;
  const ctx = { data: { read: async () => '기존 내용', commit: async () => commits++ } } as unknown as Context;
  await assert.rejects(createIssuePage(ctx,'기존',notesRoot,{ title:'다른 이슈' }),/같은 이름/);
  assert.equal(commits,0);
});

test('a stale issue number in a preview aborts before any write', async () => {
  let commits = 0;
  const ctx = { data: { issues: new Map(), notes: new Map(),
    read: async (path: string) => path.endsWith('ids.json') ? '{"T":8}' : null,
    commit: async () => commits++,
  } } as unknown as Context;
  await assert.rejects(createIssuePage(ctx, '분류', '자료/T-0008', { id:'T-0008', title:'분류' }), /번호가 바뀌었어요/);
  assert.equal(commits,0);
});

test('WP-57 · PPT leaves count in confirmation and cannot protect or replace the last root',()=>{
  const deck=root+'폴더/하위/발표.pptx';
  const nodes=noteTree([],{},{files:[deck,root+'자료.pptx'],folders:[]});
  const family=pageFamily(nodes,root+'폴더');
  assert.equal(family.count,2);
  assert.deepEqual(family.files,[deck]);
  assert.match(family.blocked,/하나/);
  assert.equal(pageFamily(nodes,root+'자료.pptx').blocked,'');
  assert.equal(pageFamily(nodes,deck).outdent,true);
});

test('a typed address becomes a link and keeps its text; other text does not',()=>{
  const link = (text:string) => { const chars = styledChars(text); return linkAddress(chars,chars.length) ? serializeInline(chars) : null; };
  assert.equal(link('참고 https://example.com/a?b=1'),'참고 [https://example.com/a?b=1](https://example.com/a?b=1)');
  assert.equal(link('(https://example.com/a).'),'([https://example.com/a](https://example.com/a)).');
  assert.equal(link('https://example.com/a_(b)'),'[https://example.com/a_(b)](https://example.com/a_%28b%29)');
  assert.equal(link('www.example.com'),'[www.example.com](https://www.example.com)');
  assert.equal(link('https://pc-1:8080/x'),'[https://pc-1:8080/x](https://pc-1:8080/x)');
  for (const text of ['http://','https://...','www.','글https','[글](https://example.com)','`https://example.com`','javascript:alert(1)']) assert.equal(link(text),null,text);
  const once = link('https://example.com/a_b_c')!;
  assert.equal(plainText(once),'https://example.com/a_b_c');
  assert.equal(serializeInline(styledChars(once)),once);
});

test('a link turns into an icon and back without losing its words',()=>{
  for (const [text,icon] of [['앞 [보고 "A" & B](https://example.com/a) 뒤','앞 [🔗](https://example.com/a "보고 &quot;A&quot; &amp; B") 뒤'],
    ['앞 [https://example.com](https://example.com) 뒤','앞 [🔗](https://example.com) 뒤']]) {
    const label = plainText(text).length - 4;
    const on = pageLinkIcon(text,2,2+label);
    assert.equal(on.text,icon);
    assert.equal(serializeInline(styledChars(icon)),icon);
    assert.equal(pageLinkIcon(on.text,2,on.end).text,text);
    assert.equal(plainText(pageLink(on.text,2,on.end,null)),plainText(text));
  }
});
