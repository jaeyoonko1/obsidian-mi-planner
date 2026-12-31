import type { Issue } from '../contract';
import { addDays, isoWeek, todayInSeoul } from './dates';
import { ISSUE_STATUS_LABELS } from './model';
import { splitDocument, taskLines } from './journal/link';

export const reportFolder = 'MI/노트/주간 보고';

export function reportTitle(date: string, number = 1): string {
  const { year, week, monday, sunday } = isoWeek(date);
  const short = (key:string) => Number(key.slice(5,7)) + '.' + Number(key.slice(8));
  return `주간 보고 ${year}-W${String(week).padStart(2,'0')} (${short(monday)}~${short(sunday)})` +
    (number > 1 ? ' (' + number + ')' : '');
}

type Section = Map<string,string[]>;
function append(section:Section, product:string, text:string) {
  if (!section.has(product)) section.set(product,[]);
  section.get(product)!.push('- ' + text);
}

function sectionText(section:Section) {
  if (!section.size) return '없음';
  const group = [...section.keys()].filter(Boolean).length > 1;
  return [...section].map(([product,lines]) =>
    (group ? '### ' + (product || '제품 미지정') + '\n' : '') + lines.join('\n')).join(group ? '\n\n' : '\n');
}

export function weekReport(date:string, issues:Iterable<Issue>, journals:ReadonlyMap<string,string>,
  products:ReadonlyMap<string,string> = new Map(), me = ''):string {
  const { monday, sunday } = isoWeek(date);
  const end = addDays(sunday,7);
  const thisWeek = (key:string) => key >= monday && key <= sunday;
  const nextWeek = (key:string) => key > sunday && key <= end;
  const done:Section = new Map(), open:Section = new Map(), blocked:Section = new Map(), next:Section = new Map();
  const todo:Section = new Map();
  let excluded = 0;
  const days = Array.from({length:7}, (_,i)=>addDays(monday,i)).map(day=>{
    const { lines } = splitDocument(journals.get(day) ?? '');
    return { day, lines, tasks:taskLines(lines) };
  });
  const linked = new Set(days.flatMap(({tasks})=>[...tasks.values()].map(task=>task.id).filter(Boolean)));
  for (const issue of issues) {
    const { id, title, planned, due, status, step } = issue;
    const timestamp = issue.updated || issue.created || '';
    const at = Date.parse(timestamp);
    // The file format has no separate completion timestamp.
    const touched = Number.isFinite(at) && thisWeek(todayInSeoul(at));
    const current = status === 'done' ? touched || (linked.has(id) && !timestamp)
      : touched || thisWeek(planned) || linked.has(id) || (status === 'hold' && thisWeek(due));
    const upcoming = status !== 'done' && (nextWeek(planned) || nextWeek(due));
    if (!current && !upcoming) continue;
    if (me && issue.assignee && issue.assignee !== me) { excluded++; continue; }
    const product = products.get(step) ?? '';
    const text = title + ' [[' + id + ']]' + (me && issue.assignee ? '' : ' · ' + (issue.assignee || '담당 미지정'));
    if (status === 'done') {
      append(done,product,text);
      continue;
    }
    const details = text + ' · ' + ISSUE_STATUS_LABELS[status] + ' · 납기 ' + (due || '미정');
    if (current && !(status === 'todo' && upcoming)) {
      append(status === 'hold' ? blocked : status === 'doing' ? open : todo,product,details);
    }
    if (upcoming) {
      append(next,product,details + (planned ? ' · 할 날 ' + planned : ''));
    }
  }
  const records:string[] = [];
  for (const {day,lines} of days) {
    // Copy physical lines as one block. Re-listing a line loses indentation and splits tables.
    const items = lines.map(line => line.text);
    if (items.some(line => line.trim())) records.push('### [[' + day + ']]\n' + items.join('\n'));
  }
  const summary = excluded ? '다른 담당자 이슈 ' + excluded + '개 제외 · 내 일지 기록은 모두 포함\n\n' : '';
  return summary + ['## 한 일\n' + sectionText(done), '## 진행 중\n' + sectionText(open),
    '## 할 일\n' + sectionText(todo), '## 막힌 일\n' + sectionText(blocked), '## 다음 주\n' + sectionText(next),
    '## 이번 주 기록\n' + (records.join('\n\n') || '없음')].join('\n\n') + '\n';
}
