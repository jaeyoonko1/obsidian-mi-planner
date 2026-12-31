import type { Context, Data } from '../contract';
import { createIssuePage } from '../actions';
import { addDays, isoWeek, todayInSeoul } from '../core/dates';
import { journalPath } from '../core/journal/link';
import { memoLine, planReport, reportBody, reportFolder, reportInfo, reportTitle } from '../core/weekReport';
import { editorsFor } from '../editor/findDocuments';

const clock = new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',second:'2-digit'});
const stamp = (at:number) => todayInSeoul(at) + ' ' + clock.format(at);

export async function readWeek(data:Data, date:string) {
  const {monday} = isoWeek(date);
  const entries = await Promise.all(Array.from({length:7},async (_,i)=>{
    const day = addDays(monday,i);
    const path = data.journals.get(day) ?? journalPath(day);
    const open = editorsFor(data,path)[0];
    return {day,path,text:open ? open.text() : await data.read(path) ?? ''};
  }));
  // A split can open or change while any of the seven reads is pending.
  return new Map(entries.map(({day,path,text})=>{
    const live = editorsFor(data,path).map(editor=>editor.text());
    if (live.some(value=>value!==live[0])) throw Error('열린 일지의 글이 달라요. 두 창을 확인하세요.');
    return [day,live[0] ?? text] as const;
  }));
}

export async function createReport(ctx:Context, date:string, me:string, number:number, unassigned = false, time = stamp(Date.now())) {
  const {data} = ctx;
  const journals = await readWeek(data,date);
  const plan = planReport(date,data.issues.values(),journals,me,unassigned);
  const memos = new Map<string,string>();
  let failed = 0;
  for (let i=0;i<plan.memoIssues.length;i+=8) {
    await Promise.all(plan.memoIssues.slice(i,i+8).map(async issue=>{
      let text:string|null;
      try { text = await data.read(issue.path); }
      catch { failed++; return; } // A locked issue still belongs in the report.
      if (text===null) failed++;
      else memos.set(issue.id,memoLine(text));
    }));
  }
  const note = await createIssuePage(ctx,reportTitle(date,number),reportFolder,'',undefined,
    reportBody(plan,ctx.today,memos),{
      mi_report_scope:me ? unassigned ? '나와 미지정' : '내 일' : '모두',mi_report_at:time,mi_report_excluded:plan.excluded,
    });
  if (failed) ctx.notify('메모 '+failed+'건을 읽지 못해 뺐어요. 이슈 파일을 확인하세요.');
  return note;
}

export async function reportsForWeek(data:Data, date:string) {
  const path = (n:number) => reportFolder + '/' + reportTitle(date,n) + '.md';
  // Reports can have gaps after a move or deletion. Read only this week's candidates.
  const base = path(1).slice(0,-3);
  const numbers = new Set<number>([1]);
  for (const note of data.notes.values()) {
    if (!note.path.startsWith(base)) continue;
    const number = Number(/^ \((\d+)\)\.md$/.exec(note.path.slice(base.length))?.[1]);
    if (Number.isSafeInteger(number) && number > 1) numbers.add(number);
  }
  const reports: { number:number; file:string; id?:string; scope:string; time:string }[] = [];
  for (const number of numbers) {
    const file = path(number);
    const text = await data.read(file);
    if (text === null) continue;
    const mark = reportInfo(text);
    const created = data.linkInfo(file)?.created;
    reports.push({ number, file, id:data.noteIdAt?.(file), scope:mark?.scope ?? '범위 미상',
      time:mark?.time ?? (created ? stamp(created) : '시간 미상') });
  }
  return reports;
}
