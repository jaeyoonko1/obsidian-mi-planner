import assert from 'node:assert/strict';
import test from 'node:test';
import type { Data } from '../src/contract';
import { invalidateBodies, journalQuery, loadPaletteBodies, orderedGroups, PalettePage, snippet } from '../src/editor/paletteSearch';

test('day searches accept whole dates and use the task calendar across year boundaries', () => {
  const today = '2026-12-30';
  for (const [query,date] of Object.entries({
    그제:'2026-12-28', 어제:'2026-12-29', 오늘:today, 내일:'2026-12-31', 월요일:'2027-01-04', 수요일:today,
    '12월 29일':'2026-12-29', '12/29':'2026-12-29', '12.29':'2026-12-29', '1/1':'2027-01-01',
    '2026-12-29':'2026-12-29',
  })) assert.equal(journalQuery(query,today),date,query);
  for (const text of ['오늘 할 일','12/32','2026-02-29','2.30','어제까지','1046','']) {
    assert.equal(journalQuery(text,today),undefined,text);
  }
});

function notes(texts: string[]) {
  const entries = texts.map((_, i) => ({
    key: 'N-' + i, group: '노트' as const, path: i + '.md', haystack: '경로 ' + i,
  }));
  const reads: string[] = [];
  const data = {
    notes: new Map(entries.map(e => [e.key, {id:e.key, path:e.path}])),
    journals: new Map<string,string>(),
    async read(path: string) { reads.push(path); return texts[parseInt(path)]; },
  } as unknown as Data;
  return {data, entries, reads};
}

test('plain files, issue copies and issue bodies load lazily and exclude frontmatter',async()=>{
  const {data,reads}=notes([]);
  const paths=['MI/노트/글.md','MI/이슈/복사.md','MI/이슈/T-0001.md'];
  Object.assign(data,{tree:{files:new Set([paths[0],'MI/노트/표.pdf']),duplicates:new Map([[paths[1],'T-0001']])},
    issues:new Map([['T-0001',{id:'T-0001',path:paths[2]}]])});
  data.read=async path=>{reads.push(path);return '\ufeff---\r\nsecret: 숨김\r\n---\r\n합성 본문'};
  assert.deepEqual(reads,[]);
  const bodies=await loadPaletteBodies(data);
  await loadPaletteBodies(data);
  assert.deepEqual(reads.sort(),paths.slice().sort());
  for(const path of paths) for(const query of ['숨김','합성']){
    const page=new PalettePage([{key:path,group:path===paths[2]?'이슈':'노트',path,haystack:''}],query,6);
    page.advance(bodies);
    assert.equal(page.rows.length,Number(query==='합성'));
  }
  invalidateBodies(data,'MI/노트');
  assert.equal(bodies.has(paths[0]),false);
  assert.equal(bodies.has(paths[2]),true);
});

test('normal order, exact IDs and full command titles promote their group and row', () => {
  const groups = ['노트','기록','이슈','Step','명령'] as const;
  const pages = (query: string) => groups.map(group => new PalettePage([
    {group, key:'partial', haystack:'t-0509 설정 찾기 팔레트'},
    {group, key:group==='이슈' ? 'T-0509' : 'other', haystack:'mi: 설정'},
    {group, key:'palette', haystack:'mi: 찾기 팔레트'},
  ],query,8));
  assert.deepEqual(orderedGroups(pages('설정 찾기').reverse()).map(p=>p.group),groups);
  for (const [query,group,key] of [['t-0509','이슈','T-0509'],['설정','명령','other'],['찾기 팔레트','명령','palette']]) {
    const first = orderedGroups(pages(query))[0];
    first.advance();
    assert.equal(first.group,group);
    assert.equal(first.rows[0].key,key);
  }
});

test('journal body hits use visible text, share the note cache and refresh by path', async () => {
  const {data, reads} = notes(['노트']);
  const path = 'MI/일지/2026-12-23.md';
  data.journals.set('2026-12-23',path);
  let raw = '---\nmi_type: journal\n---\n- **합성**기록 하나\n- 둘';
  const read = data.read;
  data.read = async p => {
    if (p !== path) return read(p);
    reads.push(p);
    return raw;
  };
  const search = async (query:string) => {
    const page = new PalettePage([{group:'기록',key:'2026-12-23',path,haystack:''}],query,5);
    page.advance(await loadPaletteBodies(data));
    return page.rows.map(row=>row.hit?.text);
  };
  assert.deepEqual(await search('합성기록 둘'),['합성기록 하나']);
  assert.deepEqual(await search('mi_type'),[]);
  assert.deepEqual(reads,['0.md',path]);
  raw = '- 새 기록';
  invalidateBodies(data,path);
  assert.deepEqual(await search('합성기록'),[]);
  assert.deepEqual(await search('새'),['새 기록']);
  assert.deepEqual(reads,['0.md',path,path]);
});

test('metadata precedes body, terms span fields and lines, formatting and NFD preserve hit offsets', async () => {
  const {data,entries} = notes([
    '앞 **한**글\\*AbC 뒤\n다음 줄'.normalize('NFD'), '한글*abc 다음',
    '---\nkey: 한글*abc 다음\n---\n본문', '한글*abc', '다음',
  ]);
  entries[1].haystack += ' 한글*abc 다음';
  entries[4].haystack += ' 한글*abc';
  const page = new PalettePage(entries,'경로 한글*ABC 다음',8);
  page.advance(await loadPaletteBodies(data));
  assert.deepEqual(page.rows.map(r=>r.key),['N-1','N-0','N-4']);
  assert.equal(page.rows[0].hit,undefined);
  assert.equal(snippet(page.rows[1].hit!).normalize('NFC'),'앞 <mark>한글*AbC</mark> 뒤');
});

test('only visible rows plus lookahead are collected, false candidates yield and resume', async () => {
  const {data,entries} = notes(['---\ntag: 검색\n---\n없음', ...Array(18).fill('검색 **')]);
  const bodies = await loadPaletteBodies(data);
  const page = new PalettePage(entries,'검색',8);
  assert.equal(page.advance(bodies,0),true);
  assert.equal(page.rows.length,0);
  assert.equal(page.advance(bodies),false);
  assert.equal(page.rows.length,9);
  page.visible += 8;
  page.advance(bodies);
  assert.equal(page.rows.length,17);
  const symbols = new PalettePage(entries,'**',8);
  symbols.advance(bodies);
  assert.equal(symbols.rows.length,0);
});

test('cached reads are scoped to Data and invalidated by path or all', async () => {
  const {data,reads} = notes(['하나','둘']);
  await Promise.all([loadPaletteBodies(data),loadPaletteBodies(data)]);
  await loadPaletteBodies(data);
  invalidateBodies(data,'1.md');
  await loadPaletteBodies(data);
  assert.deepEqual(reads,['0.md','1.md','1.md']);
  invalidateBodies(data,'');
  await loadPaletteBodies(data);
  assert.equal(reads.length,5);
});

test('the index bounds concurrent reads and skips failures without dropping other notes', async t => {
  const {data,entries} = notes(Array(70).fill('합성'));
  const warn = t.mock.method(console,'warn',()=>{});
  let outstanding = 0, peak = 0;
  data.read = async path=>{
    peak = Math.max(peak,++outstanding);
    await Promise.resolve();
    outstanding--;
    if (path==='1.md') throw Error('unavailable');
    return '합성';
  };
  const page = new PalettePage(entries,'합성',70);
  page.advance(await loadPaletteBodies(data));
  assert.equal(peak,32);
  assert.equal(warn.mock.callCount(),1);
  assert.equal(page.rows.length,69);
});

test('table cells match without exposing their JSON keys', async () => {
  const table = {version:1,id:'grid',columns:['a'],rows:[{id:'row',cells:[{displayText:'표시값'}]}]};
  const {data,entries} = notes(['~~~mi-excel-table\n'+JSON.stringify(table)+'\n~~~']);
  const bodies = await loadPaletteBodies(data);
  for (const query of ['displayText','표시값']) {
    const page = new PalettePage(entries,query,8);
    page.advance(bodies);
    assert.equal(page.rows.length,query==='표시값' ? 1 : 0);
  }
});

test('a long AND query can pause between findBody calls in one document', async () => {
  const {data,entries} = notes(['하나 둘 셋']);
  const page = new PalettePage(entries,'하나 둘 셋',8);
  const bodies = await loadPaletteBodies(data);
  assert.equal(page.advance(bodies,0),true);
  assert.equal(page.rows.length,0);
  assert.equal(page.advance(bodies),false);
  assert.equal(page.rows.length,1);
});

test('invalidating an in-flight read cannot resurrect old content', async () => {
  const {data,entries} = notes(['옛글']);
  let finish!: (value:string)=>void;
  data.read = () => new Promise(resolve=>{finish=resolve;});
  const first = loadPaletteBodies(data);
  invalidateBodies(data,'0.md');
  data.read = async ()=>'새글';
  const next = loadPaletteBodies(data);
  finish('옛글');
  await first;
  const bodies = await next;
  for (const query of ['옛글','새글']) {
    const page = new PalettePage(entries,query,8);
    page.advance(bodies);
    assert.equal(page.rows.length,query==='새글' ? 1 : 0);
  }
});

test('snippet crops around the hit and escapes all three parts', () => {
  const text = '가'.repeat(300)+'<&"찾기">끝'+'나'.repeat(300);
  const html = snippet({text,start:302,end:306});
  assert.match(html,/^…가+&lt;&amp;<mark>&quot;찾기&quot;<\/mark>&gt;끝나+…$/);
  assert.ok(html.length<100);
});

test('exact command precedes the matching note, which still beats partial titles', () => {
  const entry = (group: '노트' | '명령', key: string, title: string) => ({group,key,title,haystack:title.toLowerCase()});
  const notes = new PalettePage([entry('노트','N-1','설정 모음'),entry('노트','N-2','설정')],'설정',8);
  const commands = new PalettePage([entry('명령','settings','MI: 설정')],'설정',8);
  notes.advance();
  assert.deepEqual(orderedGroups([commands,notes]).map(page=>page.group),['명령','노트']);
  assert.deepEqual(notes.rows.map(row=>row.key),['N-2','N-1']);
});

test('an issue ID prefix lists issues before notes that mention it', () => {
  const page = (group: '노트' | '이슈', query: string) => new PalettePage([{group,key:'X',haystack:'t-0509'}],query,8);
  const groups = (query: string) => orderedGroups([page('노트',query),page('이슈',query)]).map(p=>p.group);
  assert.deepEqual(groups('T-05'),['이슈','노트']);
  assert.deepEqual(groups('t-value'),['노트','이슈']);
});

test('compact titles and Korean initials keep literal matches first without duplicate body hits', () => {
  const rows = ['검 출 력 비교', '검출력', '검출 력', 'ㄱㅊㄹ'].map((title,i)=>({
    group:'노트' as const, key:String(i), title, path:String(i), haystack:title
  }));
  for (const [query,expected] of [['검출력',['1','0','2']],['ㄱㅊㄹ',['3','0','1','2']],['ㄱ ㅊ ㄹ',['0','1','2','3']]] as const) {
    const page = new PalettePage(rows,query,8);
    page.advance(new Map([['0',{raw:'검출력',folded:'검출력',html:false}]]));
    assert.deepEqual(page.rows.map(row=>row.key),expected);
  }
});

test('a body match retains its position on line 49 of 66', () => {
  const raw = Array.from({length:66},(_,i)=>i===48?'test Needle885 here':'other').join('\n');
  const page = new PalettePage([{key:'1',group:'노트',path:'test',haystack:''}],'needle885',8);
  page.advance(new Map([['test',{raw,folded:raw.toLowerCase(),html:false}]]));
  const hit = page.rows[0].hit!;
  assert.deepEqual([hit.line,hit.row,hit.start,hit.end],[49,48,5,14]);
});

test('phrase before split terms across pages, groups and within a document', async () => {
  const query = '줄 45 측정값을 적는다';
  const split = '줄 1 측정값을 적는다\n45';
  const {data,entries} = notes([split,split,split,split+'\n'+query]);
  const bodies = await loadPaletteBodies(data);
  const page = new PalettePage(entries,query,1);
  while (page.advance(bodies,0)) { /* resume one verification at a time */ }
  assert.equal(page.rows[0].key,'N-3');
  assert.equal(page.rows[0].hit?.line,3);
  assert.equal(snippet(page.rows[0].hit!),'<mark>'+query+'</mark>');
  const journal = new PalettePage([{...entries[3],group:'기록' as const}],query,1);
  const partial = new PalettePage(entries.slice(0,2),query,1);
  journal.advance(bodies); partial.advance(bodies);
  assert.equal(orderedGroups([partial,journal])[0].group,'기록');
});

test('an exact issue title wins even when the label includes its ID', () => {
  const query = '배경: 검출력 비교';
  const issue = new PalettePage(['추가',''].map((suffix,i)=>({group:'이슈' as const,key:'T-'+i,
    title:'T-'+i+' '+query+suffix, haystack:query+suffix})),query,6);
  const note = new PalettePage([{group:'노트' as const,key:'N-1',title:query,haystack:query}],query,8);
  issue.advance();
  assert.equal(orderedGroups([note,issue])[0].group,'이슈');
  assert.equal(issue.rows[0].key,'T-1');
});

test('I2 · whole lines win across pages and inside a single note or journal',async()=>{
  for (const query of ['측정','측정 28']) {
    const {data,entries}=notes([query+' 인용',query+' 날짜',query+' 인용\n- '+query]);
    const bodies=await loadPaletteBodies(data);
    const page=new PalettePage(entries,query,1);
    while(page.advance(bodies,0)) { /* resume */ }
    assert.equal(page.rows[0].key,'N-2');
    assert.equal(page.rows[0].hit?.line,2);
    const journal=new PalettePage([{...entries[2],group:'기록' as const}],query,1);
    journal.advance(bodies);
    assert.equal(orderedGroups([page,journal])[0].group,'기록');
  }
});

test('a screen or unambiguous command prefix outranks identical content', () => {
  const first = (text:string) => {
    const page = new PalettePage(['할 일 열기','주간 일지 열기','주간 보고로 모으기','칸반 열기'].map(title =>
      ({key:title,group:'명령' as const,haystack:'mi: '+title})), text, 8);
    const issue = new PalettePage([{key:'T-1234',group:'이슈' as const,haystack:text,title:text}],text,8);
    return orderedGroups<{key:string;group:'명령'|'이슈';haystack:string}>([issue,page])[0].rows[0].key;
  };
  assert.equal(first('할 일'),'할 일 열기');
  assert.equal(first('주간 보고'),'주간 보고로 모으기');
  assert.equal(first('칸반'),'칸반 열기');
  assert.equal(first('주간'),'T-1234');
});
