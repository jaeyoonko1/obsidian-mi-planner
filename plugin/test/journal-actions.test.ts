import assert from 'node:assert/strict';
import test from 'node:test';
import { actions, commitJournal, listContext, promote, quickAdd } from '../src/actions';
import type { Context, Data, Issue, Note, RecordFields, Write } from '../src/contract';
import { joinDocument, journalPath, newJournal, splitDocument, taskLines } from '../src/core/journal/link';
import { parseTaskTokens } from '../src/core/journal/promote';
import { todayGroups } from '../src/core/today';
import { workspaceYaml } from '../src/data/document';
import { assertCurrent } from '../src/data/conflict';

const today = '2026-12-15';
const tomorrow = '2026-12-16';
const firstPath = journalPath(today);
const nextPath = journalPath(tomorrow);

function fieldsOf(text: string): RecordFields {
  const { header } = splitDocument(text);
  return Object.fromEntries(header.trimEnd().split(/\r?\n/).slice(1, -1).map(line => {
    const separator = line.indexOf(':');
    const value = line.slice(separator + 1).trim();
    try { return [line.slice(0, separator), JSON.parse(value)]; }
    catch { return [line.slice(0, separator), value]; }
  }));
}

function frontmatter(fields: RecordFields): string {
  return `---\n${Object.entries(fields).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join('\n')}\n---\n`;
}

function fixture() {
  const files = new Map<string, string>();
  const issues = new Map<string, Issue>();
  workspaceYaml.set(issues, { parse: value => fieldsOf('---\n'+value+'---\n'), stringify: JSON.stringify });
  const notes = new Map<string, Note>();
  const journals = new Map<string, string>();
  const state = new Map<string, unknown>();
  const history: Array<Map<string, string>> = [];
  const listeners = new Set<(path: string) => void>();
  const index = () => {
    issues.clear(); journals.clear(); notes.clear();
    for (const [path, text] of files) {
      if (!path.endsWith('.md')) continue;
      const fields = fieldsOf(text);
      const id = String(fields.mi_id);
      if (fields.mi_type === 'journal') journals.set(id.slice(3), path);
      if (fields.mi_type === 'issue') issues.set(id, {
        path, id, fields, title: String(fields.title), level: String(fields.level),
        parent: String(fields.parent).replace(/^\[\[|\]\]$/g, ''), order: Number(fields.mi_order),
        status: fields.status as Issue['status'], priority: fields.priority as Issue['priority'], mark: fields.mark as Issue['mark'],
        planned: String(fields.planned), due: String(fields.due), requester: String(fields.requester), step: String(fields.step),
      });
      if (fields.mi_type === 'note') notes.set(id, {
        id, path, title: path.split('/').pop()!.slice(0, -3), order: Number(fields.mi_order),
        issue: String(fields.mi_issue ?? ''), step: String(fields.mi_step ?? ''),
      });
    }
  };
  const data: Data = {
    issues, journals, notes, plans: new Map(),
    read: async path => files.get(path) ?? null,
    steps: async () => [], writeSteps: async () => {},
    commit: async (_label: string, writes: Write[]) => {
      assert.equal(new Set(writes.map(write => write.path)).size, writes.length);
      for (const write of writes) if (write.expected !== undefined) assertCurrent(write.path, write.expected, files.get(write.path) ?? null);
      history.push(new Map(files));
      for (const write of writes) {
        if ('trash' in write) files.delete(write.path);
        else if ('text' in write) files.set(write.path, write.text);
        else {
          const old = files.get(write.path)!;
          const doc = splitDocument(old);
          doc.header = frontmatter({ ...fieldsOf(old), ...write.fields });
          files.set(write.path, joinDocument(doc));
        }
      }
      index();
      for (const write of writes) listeners.forEach(listener => listener(write.path));
    },
    undo: async () => {
      const before = history.pop();
      if (!before) return;
      files.clear(); before.forEach((value, path) => files.set(path, value)); index();
    },
    redo: async () => {},
    state: (key, fallback) => (state.get(key) ?? fallback) as typeof fallback,
    remember: async (key, value) => { state.set(key, value); },
    attach: async () => '', resource: () => '', move: async () => {},
    subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
  const ctx = {
    data, today, me: '', selection: {}, open() {}, source() {}, select() {}, refresh() {}, notify() {}, action() {},
  } as unknown as Context;
  Object.assign(ctx, actions(ctx));
  const set = (path: string, text: string) => { files.set(path, text); index(); };
  return { ctx, files, history, set };
}

test('tokens use valid Seoul calendar keys and preserve literal title words', () => {
  assert.deepEqual(parseTaskTokens('샘플 기록 @사용자 ~12/31 ! 제품:합성P 에픽:T-0501', today), {
    title: '샘플 기록', requester: '사용자', due: '2026-12-31', urgent: true, product: '합성P', epic: 'T-0501',
  });
  assert.deepEqual(parseTaskTokens('확인 @가 @나 제품:A 제품:B', today), { title: '확인 @가 제품:A', requester: '나', product: 'B' });
  assert.equal(parseTaskTokens('합성 ~오늘', today).due, today);
  assert.equal(parseTaskTokens('합성 ~내일', today).due, tomorrow);
  assert.equal(parseTaskTokens('합성 ~모레', '2026-12-31').due, '2027-01-02');
  assert.equal(parseTaskTokens('메일 uid@example.invalid !중요', today).title, '메일 uid@example.invalid !중요');
  assert.throws(() => parseTaskTokens('합성 ~2/30', today), /날짜/);
  for (const [day, text, due] of [['2026-12-31','~1/6','2027-01-06'], ['2026-12-31','~12/29','2026-12-29'],
    ['2027-01-04','~12/30','2026-12-30'], ['2026-07-15','~3/2','2026-03-02'], ['2027-12-20','~2/29','2028-02-29']])
    assert.equal(parseTaskTokens('합성 ' + text, day).due, due);
});

test('plain Korean deadlines use quick-add calendar rules and ignore code, links and URLs', () => {
  const day = '2026-12-31';
  for (const [plain, token] of [['금요일까지','~금'],['목요일까지','~목'],['오늘까지','~오늘'],['내일까지','~내일'],
    ['모레까지','~모레'],['12/30까지','~12/30'],['1/2까지','~1/2'],['2/29까지','~2/29']]) {
    assert.deepEqual(parseTaskTokens('확인  자료 '+plain+' @합성',day), parseTaskTokens('확인  자료 '+token+' @합성',day));
  }
  assert.throws(()=>parseTaskTokens('확인 2/30까지',day),/날짜/);
  for (const text of ['`일정 내일까지 확인`', '[[합성|일정 금요일까지 확인]]', '[일정 12/30까지 확인](https://example.invalid)',
    '[일정 내일까지 확인](local.md)', 'https://example.invalid/내일까지', '금요일까지는', '작업내일까지', '<code>확인 내일까지 회신</code>', '`일정 ~금 확인`']) {
    assert.deepEqual(parseTaskTokens(text,day),{title:text});
    assert.deepEqual(parseTaskTokens('오늘까지 '+text,day),{title:text,due:day});
  }
});

test('promotion uses physical body indices, links an ancestor, and serializes repeated requests', async () => {
  const { ctx, files, history, set } = fixture();
  const epic = await ctx.createIssue({ title: '합성 에픽', level: 'epic' });
  const before = newJournal(today, '\r\n') + `- [ ] 상위 ~내일 에픽:${epic.id}\r\n\r\n  - [*] 하위 @합성인 제품:합성P\r\n`;
  set(firstPath, before);
  await promote(ctx, firstPath, 0);
  await Promise.all([promote(ctx, firstPath, 2), promote(ctx, firstPath, 2)]);
  const rows = [...taskLines(splitDocument(files.get(firstPath)!).lines).values()];
  assert.equal(ctx.data.issues.size, 3);
  assert.equal(ctx.data.issues.get(rows[0].id)?.parent, epic.id);
  assert.equal(ctx.data.issues.get(rows[0].id)?.due, tomorrow);
  const child = ctx.data.issues.get(rows[1].id)!;
  assert.equal(child.parent, rows[0].id);
  assert.equal(child.status, 'todo');
  assert.equal(child.mark, 'star');
  assert.equal(child.requester, '합성인');
  assert.equal(child.fields.f_product, '합성P');
  assert.match(files.get(firstPath)!, /\r\n\r\n  - \[\*\] 하위/);
  assert.equal(history.length, 3);
});

test('issue changes synchronize every linked line, move children and keep due dates in one undo', async () => {
  const { ctx, files, history, set } = fixture();
  const issue = await ctx.createIssue({ title: '분류', planned: today, due: tomorrow });
  const child = await ctx.createIssue({ title: '추가 확인', planned: today, due: today });
  const sibling = await ctx.createIssue({ title: '별개 줄' });
  const header = newJournal(today, '\r\n');
  const extra = `- [ ] 별개 줄 [[${sibling.id}]]`;
  set(firstPath, `${header}- 글\r\n  - [ ] 분류 [[${issue.id}]]\r\n    - [ ] 추가 확인 [[${child.id}]]\r\n    - 원문 **유지**\r\n${extra}`);
  const earlier = journalPath('2026-12-14');
  set(earlier, `${newJournal('2026-12-14')}- [ ] 분류 [[${issue.id}]]\n`);
  const original = files.get(firstPath);
  const count = history.length;
  await ctx.patchIssue(issue.id, { title: '확인', status: 'doing', mark: 'urgent', planned: tomorrow });
  assert.equal(history.length, count + 1);
  assert.equal(files.get(firstPath), `${header}- 글\r\n${extra}`);
  assert.match(files.get(nextPath)!, new RegExp(`- \\[!\\] 확인 \\[\\[${issue.id}\\]\\]\\r?\\n  - \\[ \\] 추가 확인`));
  assert.equal(ctx.data.issues.get(issue.id)?.due, tomorrow);
  assert.equal(ctx.data.issues.get(child.id)?.planned, tomorrow);
  assert.equal(ctx.data.issues.get(child.id)?.due, today);
  assert.deepEqual(ctx.data.issues.get(issue.id)?.fields.aliases, ['확인']);
  await ctx.data.undo();
  assert.equal(files.get(firstPath), original);
  assert.equal(files.has(nextPath), false);
  assert.equal(ctx.data.issues.get(child.id)?.planned, today);
});

test('clearing a plan retains parents with children, trash removes only links, and due-only edits leave files byte-identical', async () => {
  const { ctx, files, set } = fixture();
  const issue = await ctx.createIssue({ title: '단일', planned: today });
  const before = `${newJournal(today)}- [ ] 단일 [[${issue.id}]]\n  - 원문\n- [ ] 단일 [[${issue.id}]]\n`;
  set(firstPath, before);
  await ctx.patchIssue(issue.id, { due: tomorrow });
  assert.equal(files.get(firstPath), before);
  await ctx.patchIssue(issue.id, { planned: '' });
  assert.equal(files.get(firstPath), `${newJournal(today)}- [ ] 단일\n  - 원문\n`);
  await ctx.patchIssue(issue.id, { planned: today, status: 'done', mark: 'star' });
  assert.match(files.get(firstPath)!, /- \[x\] 단일 \[\[T-0001\]\]/);
  await ctx.trashIssue(issue.id);
  assert.equal(ctx.data.issues.has(issue.id), false);
  assert.equal(files.get(firstPath), `${newJournal(today)}- [ ] 단일\n  - 원문\n- [x] 단일\n`);
  await ctx.data.undo();
  assert.equal(ctx.data.issues.get(issue.id)?.due, tomorrow);
});

test('journal saves preserve frontmatter and opaque blocks while syncing title and marks by ID', async () => {
  const { ctx, files, history, set } = fixture();
  const issue = await ctx.createIssue({ title: '합성', planned: today, mark: 'star', due: tomorrow });
  const header = `\uFEFF${newJournal(today, '\r\n').replace('---\r\nmi_type', '---\r\n# comment\r\nmi_type')}`;
  const opaque = `\r\n\`\`\`txt\r\n- [ ] 손대지 않음 [[${issue.id}]]\r\n\`\`\`\r\n`;
  const before = `${header}${opaque}- [*] 합성 [[${issue.id}]]\r\n`;
  set(firstPath, before);
  const secondary = `${newJournal(tomorrow)}- [*] 합성 [[${issue.id}]]\n`;
  set(nextPath, secondary);
  const updated = before.replace('[*] 합성', '[x] 이름 변경');
  const count = history.length;
  await commitJournal(ctx, firstPath, before, updated);
  assert.equal(files.get(firstPath), updated);
  assert.equal(files.get(nextPath), secondary.replace('[*] 합성', '[x] 이름 변경'));
  assert.equal(history.length, count + 1);
  assert.equal(ctx.data.issues.get(issue.id)?.status, 'done');
  assert.equal(ctx.data.issues.get(issue.id)?.mark, 'star');
  assert.equal(ctx.data.issues.get(issue.id)?.due, tomorrow);
  await assert.rejects(commitJournal(ctx, firstPath, before, 'stale'), { name: 'Conflict' });
  const reopened = updated.replace('[x]', '[!]');
  await commitJournal(ctx, firstPath, updated, reopened);
  assert.equal(ctx.data.issues.get(issue.id)?.status, 'todo');
  assert.equal(ctx.data.issues.get(issue.id)?.mark, 'urgent');
  await commitJournal(ctx, firstPath, reopened, header + opaque);
  assert.equal(ctx.data.issues.get(issue.id)?.planned, '');
  assert.equal(files.get(firstPath), header + opaque);
});

test('quick add creates a journal without inheriting hidden defaults; creating a note uses its own sequence', async () => {
  const { ctx, files, history } = fixture();
  const first = await quickAdd(ctx, '빠른 추가 @합성인 ~내일 ! 제품:합성P');
  assert.equal(history.length, 1);
  assert.match(files.get(firstPath)!, /^---\nmi_type: journal\nmi_id: jr\/2026-12-15\n---\n- \[!\] 빠른 추가 \[\[T-0001\]\]\n$/);
  const second = await quickAdd(ctx, '다음 할 일');
  assert.equal(first.requester, '합성인');
  assert.equal(first.fields.f_product, '합성P');
  assert.equal(second.requester, '');
  assert.equal(second.fields.f_product, undefined);
  const note = await ctx.newNote('합성 노트', second.id, 'MI/노트/분류');
  assert.equal(note.id, 'N-0001');
  assert.equal(note.path, 'MI/노트/분류/합성 노트.md');
  assert.equal(fieldsOf(files.get(note.path)!).mi_issue, second.id);
  assert.deepEqual(JSON.parse(files.get('MI/.mi/ids.json')!), { T: 2, N: 1 });
  await assert.rejects(ctx.newNote('합성 노트', second.id, '분류'), /같은 이름/);
});

test('adding for today, deferring and undoing keep one list row and one journal link', async () => {
  const { ctx, files } = fixture();
  const issue = await quickAdd(ctx, '합성 확인 ~내일');
  const groups = () => todayGroups([...ctx.data.issues.values()], today, ctx.me, {all:false, marked:false});
  assert.deepEqual(groups().today.map(i => i.id), [issue.id]);
  await ctx.patchIssue(issue.id, { planned: tomorrow });
  assert.deepEqual(groups().today, []);
  assert.deepEqual(groups().week.map(i => [i.id,i.due]), [[issue.id,tomorrow]]);
  assert.match(files.get(nextPath)!, /합성 확인/);
  await ctx.data.undo();
  assert.deepEqual(groups().week, []);
  assert.deepEqual(groups().today.map(i => [i.id,i.due]), [[issue.id,tomorrow]]);
  assert.equal(files.has(nextPath), false);
  assert.equal(files.get(firstPath), newJournal(today) + '- [ ] 합성 확인 [[T-0001]]\n');
});

test('quick add writes the selected plan and its journal together, keeping explicit deadlines', async () => {
  const { ctx, files, history } = fixture();
  const issue = await quickAdd(ctx, '선택한 날 ~오늘', 'star', tomorrow);
  assert.equal(issue.planned, tomorrow);
  assert.equal(issue.due, today);
  assert.equal(files.has(firstPath), false);
  assert.equal(files.get(nextPath), newJournal(tomorrow) + '- [*] 선택한 날 [[T-0001]]\n');
  assert.equal(history.length, 1);
});

test('quick add without a plan can set just the deadline or leave both dates empty', async () => {
  const { ctx, history } = fixture();
  const due = await quickAdd(ctx, '납기만', '', '', tomorrow);
  const undated = await quickAdd(ctx, '날짜 없음', '', '');
  assert.deepEqual([due.planned,due.due,undated.planned,undated.due], ['',tomorrow,'','']);
  assert.equal(ctx.data.journals.size, 0);
  assert.equal(history.length, 2);
});

test('quick add in the marked scope keeps the issue visible and gives explicit urgency precedence', async () => {
  const { ctx, files, history } = fixture();
  const star = await quickAdd(ctx, '중요 검증 ~내일', 'star');
  const urgent = await quickAdd(ctx, '긴급 검증 !', 'star');
  assert.equal(star.mark, 'star');
  assert.equal(star.planned, today);
  assert.equal(star.due, tomorrow);
  assert.equal(urgent.mark, 'urgent');
  assert.equal(history.length, 2);
  assert.equal(files.get(firstPath), newJournal(today) + '- [*] 중요 검증 [[T-0001]]\n- [!] 긴급 검증 [[T-0002]]\n');
});

test('inserting a link preserves prose, uses the indexed mark and retains one link per day', async () => {
  const { ctx, files, history } = fixture();
  const issue = await ctx.createIssue({ title: '정식 제목', planned: today, status: 'hold', mark: 'star', due: today });
  const previous = files.get(firstPath);
  const after = `${newJournal(tomorrow)}- [!] 임시 제목 [[${issue.id}]]\n- [ ] 중복 텍스트 [[${issue.id}]]\n`;
  const count = history.length;
  await commitJournal(ctx, nextPath, null, after);
  assert.equal(history.length, count + 1);
  // What was written on an earlier day stays linked, today included.
  assert.equal(files.get(firstPath), `${newJournal(today)}- [*] 정식 제목 [[${issue.id}]]\n`);
  assert.equal(files.get(nextPath), `${newJournal(tomorrow)}- [*] 임시 제목 [[${issue.id}]]\n- [ ] 중복 텍스트\n`);
  assert.equal(ctx.data.issues.get(issue.id)?.planned, tomorrow);
  assert.equal(ctx.data.issues.get(issue.id)?.due, today);
  assert.equal(ctx.data.issues.get(issue.id)?.status, 'hold');
  await ctx.data.undo();
  assert.equal(files.get(firstPath), previous);
  assert.equal(files.has(nextPath), false);
});

test('only prior mirrors sync titles, while all linked rows sync marks without losing prose', async () => {
  const {ctx,files,set} = fixture();
  const issue = await ctx.createIssue({title:'확인',planned:today});
  const earlier = journalPath('2026-12-14');
  const prose = newJournal('2026-12-14') + '- [ ]  회신: **재측정**  [['+issue.id+']]  \r\n';
  set(earlier,prose);
  const mirror = files.get(firstPath)!;
  set(nextPath,mirror.replace(today,tomorrow));
  const changed = prose.replace('재측정','추가 측정').replace('[ ]','[x]');
  await commitJournal(ctx,earlier,prose,changed);
  assert.equal(ctx.data.issues.get(issue.id)?.title,'확인');
  assert.equal(ctx.data.issues.get(issue.id)?.status,'done');
  const done = mirror.replace('[ ]','[x]');
  assert.equal(files.get(firstPath),done);
  await commitJournal(ctx,firstPath,done,done.replace('확인','검토'));
  assert.equal(files.get(nextPath),done.replace(today,tomorrow).replace('확인','검토'));
  assert.equal(files.get(earlier),changed);
  await ctx.patchIssue(issue.id,{title:'검증',status:'todo',mark:'urgent'});
  assert.equal(files.get(earlier),changed.replace('[x]','[!]'));
  assert.equal(files.get(nextPath),mirror.replace(today,tomorrow).replace('확인','검증').replace('[ ]','[!]'));
});

test('linking another day retains past backlinks and rescheduling only takes the previous plan', async () => {
  const {ctx,files} = fixture();
  const past = '2026-12-14', earlier = journalPath(past);
  const issue = await ctx.createIssue({title:'확인',planned:past});
  const original = files.get(earlier)!;
  const current = original.replace(past,today);
  await commitJournal(ctx,firstPath,null,current);
  assert.equal(files.get(earlier),original);
  assert.equal(ctx.data.issues.get(issue.id)?.planned,today);
  await ctx.patchIssue(issue.id,{planned:tomorrow});
  assert.equal(files.get(earlier),original);
  assert.equal(files.get(firstPath),newJournal(today));
  assert.equal(files.get(nextPath),current.replace(today,tomorrow));
});

test('inline title edits keep the file revision observed before the serial queue', async () => {
  const {ctx,files,history} = fixture();
  const row = await ctx.createIssue({title:'original'});
  const original = files.get(row.path)!;
  const external = original.replaceAll('original','external');
  files.set(row.path,external);
  const n = history.length;
  await assert.rejects(ctx.patchIssue(row.id,{title:'mine'}, {path:row.path,text:original}), {name:'Conflict'});
  assert.equal(files.get(row.path),external);
  assert.equal(history.length,n);
});

test('WP25-6 일지 치환은 중복 연결 할 일과 이슈를 보존한다', async () => {
  const {ctx,files,set} = fixture();
  const issue = await ctx.createIssue({title:'합성',planned:today});
  const before = newJournal(today)+'원문\n'+('- [ ] 합성 [['+issue.id+']]\n').repeat(2);
  const after = before.replace('원문','수정');
  set(firstPath,before);
  await commitJournal(ctx,firstPath,before,after,'body');
  assert.equal(files.get(firstPath),after);
  await assert.rejects(commitJournal(ctx,firstPath,after,after.replace('합성','다른 값'),'body'));
  assert.equal(files.get(firstPath),after);
  assert.equal(ctx.data.issues.get(issue.id)?.title,'합성');
});

test('clearing a plan keeps authored prose, and a move back to a linked day keeps one link', async () => {
  const {ctx,files,set} = fixture();
  const issue = await ctx.createIssue({title:'검토',planned:today});
  const original = files.get(firstPath)!;
  const prose = original.replace('검토','어제 받은 의견');
  set(firstPath,prose);
  await ctx.patchIssue(issue.id,{planned:''});
  assert.equal(files.get(firstPath),prose.replace(' [['+issue.id+']]',''));
  set(firstPath,prose);
  await ctx.patchIssue(issue.id,{planned:tomorrow});
  await ctx.patchIssue(issue.id,{planned:today});
  assert.equal(files.get(firstPath),prose);
});

test('journal title sync counts only matching lines in other days and offers the exact undo', async () => {
  const {ctx,files,set} = fixture();
  const issue = await ctx.createIssue({title:'기존',planned:today});
  set(nextPath,newJournal(tomorrow)+'- [ ] 기존 [['+issue.id+']]\n- [ ] 기록 [['+issue.id+']]\n');
  const before = files.get(firstPath)!;
  const notices: unknown[] = [];
  const commit = ctx.data.commit;
  ctx.data.commit = async (label,writes,detail) => { notices.push(detail); await commit(label,writes); };
  await commitJournal(ctx,firstPath,before,before.replace('기존','변경'));
  assert.equal(files.get(nextPath)!.includes('변경'),true);
  assert.equal(files.get(nextPath)!.includes('기록'),true);
  assert.deepEqual(notices,[{otherTitles:1}]);
});

test('list commands tag transactions without tagging edits from other surfaces',async()=>{
  const {ctx} = fixture();
  const list = listContext(ctx);
  const commit = ctx.data.commit;
  const labels: (string|undefined)[]=[];
  ctx.data.commit = async (name,writes,detail)=>{
    labels.push(detail?.listAction);
    await commit(name,writes);
  };
  const item=await list.createIssue({title:'합성'});
  await list.patchIssue(item.id,{status:'done'});
  await list.patchIssue(item.id,{planned:today});
  await list.patchIssue(item.id,{order:3});
  await list.patchIssue(item.id,{title:'수정'});
  await ctx.patchIssue(item.id,{title:'별도'});
  await list.trashIssue(item.id);
  assert.deepEqual(labels,['할 일 추가','할 일 완료','할 일 날짜 변경','할 일 순서 변경','할 일 제목 변경',undefined,'할 일 삭제']);
});

test('K1 and K7 reject a different issue at the indexed path', async () => {
  const { ctx, files } = fixture();
  const issue = await ctx.createIssue({ title:'합성' });
  const replacement = files.get(issue.path)!.replace(issue.id,'T-0002');
  files.set(issue.path,replacement);
  await assert.rejects(ctx.trashIssue(issue.id), { name:'Conflict' });
  await assert.rejects(ctx.patchIssue(issue.id,{status:'done'}), { name:'Conflict' });
  assert.equal(files.get(issue.path),replacement);
});

test('K6 keeps an outside title when editing a linked journal task', async () => {
  const { ctx, files } = fixture();
  const issue = await ctx.createIssue({ title:'합성', planned:today });
  const before = files.get(firstPath)!;
  const outside = files.get(issue.path)!.replace('합성','외부');
  files.set(issue.path,outside);
  await assert.rejects(commitJournal(ctx,firstPath,before,before.replace('합성','일지')), {name:'Conflict'});
  assert.equal(files.get(issue.path),outside);
  assert.equal(files.get(firstPath),before);
});

test('K4 replan refuses a note replacing the linked journal', async () => {
  const {ctx,files} = fixture();
  const issue = await ctx.createIssue({ title:'합성', planned:today });
  const note = frontmatter({mi_type:'note',mi_id:'N-0001'}) + '- [ ] 합성 [['+issue.id+']]\n';
  files.set(firstPath,note);
  await assert.rejects(ctx.patchIssue(issue.id,{planned:tomorrow}),{name:'Conflict'});
  assert.equal(files.get(firstPath),note);
  assert.equal(files.has(nextPath),false);
});

test('UX3 skip a misplaced journal once without blocking other task changes',async()=>{
  const {ctx,files,set}=fixture();
  const path='MI/일지/다른 폴더/'+today+'.md';
  const original=newJournal(today)+'다른 글';
  set(path,original);
  const notices:string[]=[];
  ctx.notify=message=>notices.push(message);
  const issue=await ctx.createIssue({title:'합성'});
  await ctx.patchIssue(issue.id,{status:'done'});
  assert.equal(ctx.data.issues.get(issue.id)?.status,'done');
  await ctx.patchIssue(issue.id,{status:'todo'});
  assert.equal(files.get(path),original);
  assert.equal(notices.filter(message=>message.includes(path)).length,1);
});
