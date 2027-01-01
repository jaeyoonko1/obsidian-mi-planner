import { isMine } from './today';
import type { Issue } from '../contract';
import { addDays, isoWeek } from './dates';
import { buildTree, visibleRows, ancestors } from './structure/tree';
import { escapePlain, runs, styledChars } from './markdown/inline';
import { parseLine } from './markdown/lines';
import { escapeHtml } from './markdown/sanitize';
import { separateFrontmatter } from './markdown/serialize';
import { segment } from './markdown/blocks';
import { issueLinks } from './reportJournal';

export const reportFolder = 'MI/노트/주간 보고';

export function reportTitle(date: string, number = 1): string {
  const { year, week, monday, sunday } = isoWeek(date);
  const short = (key:string) => Number(key.slice(5,7)) + '.' + Number(key.slice(8));
  return `주간 보고 ${year}-W${String(week).padStart(2,'0')} (${short(monday)}~${short(sunday)})` +
    (number > 1 ? ' (' + number + ')' : '');
}

export function reportDate(title:string) {
  const match = /^주간 보고 (\d{4})-W(\d\d)\b/.exec(title);
  if (!match || !Number(match[1]) || +match[2] < 1 || +match[2] > 53) return;
  const monday = addDays(isoWeek(match[1]+'-01-04').monday,(Number(match[2])-1)*7);
  if (isoWeek(monday).year === Number(match[1])) return monday;
}

export interface ReportFields {
  mi_report_scope: '내 일'|'나와 미지정'|'모두';
  mi_report_at: string;
  mi_report_excluded: number;
}

export function reportInfo(text:string) {
  const {header,body} = separateFrontmatter(text);
  const scope = /^mi_report_scope:[ \t]*["']?(내 일|나와 미지정|모두)["']?[ \t]*$/m.exec(header)?.[1];
  const time = /^mi_report_at:[ \t]*["']?(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)["']?[ \t]*$/m.exec(header)?.[1];
  const excluded = Number(/^mi_report_excluded:[ \t]*(\d+)/m.exec(header)?.[1] ?? 0);
  if (scope && time) return {scope,time,excluded};
  const old = /^보고 범위 · (내 일|나와 미지정|모두) · 작성 (\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)$/m.exec(body);
  if (old) return {scope:old[1],time:old[2],excluded:Number(/^다른 담당자 이슈 (\d+)개 제외/m.exec(body)?.[1] ?? 0)};
}

export function memoLine(text:string) {
  return separateFrontmatter(text).body.trimStart().split(/\r\n?|\n/,1)[0].trimEnd();
}

const columns = {done:'한 일',doing:'진행 중',todo:'다음 주',hold:'막힌 일'};
type Group = {title:string; rows:Map<Issue['status'], Issue[]>};
const container = (i:Issue) => ['project','type','epic'].includes(i.level);

export function planReport(date:string, issues:Iterable<Issue>, journals:ReadonlyMap<string,string>, me = '', unassigned = true) {
  const {monday,sunday} = isoWeek(date);
  const end = addDays(sunday,7);
  const current = (key:string) => key >= monday && key <= sunday;
  const upcoming = (key:string) => key > sunday && key <= end;
  const startMs = Date.parse(monday+'T00:00:00+09:00');
  const endMs = Date.parse(sunday+'T23:59:59.999+09:00');
  const linked = new Set<string>();
  for (const [day,text] of journals) if (current(day)) {
    for (const block of segment(separateFrontmatter(text).body).blocks) {
      if (['code','html','comment'].includes(block.kind)) continue;
      for (const line of block.src.split(/\r\n?|\n/)) for (const id of issueLinks(line)) linked.add(id);
    }
  }
  const tree = buildTree(issues);
  const order = visibleRows(tree,new Set());
  const groups = new Map<string,Group>();
  for (const {issue} of order) if (container(issue) && tree.children.has(issue.id))
    groups.set(issue.id,{title:issue.title,rows:new Map()});
  groups.set('',{title:'그 밖의 일',rows:new Map()});
  const owners = new Map<string,{project?:Issue; fallback?:Issue}>();
  const memoIssues:Issue[] = [];
  let excluded = 0;
  for (const {issue} of order) {
    const {id,parent,planned,due,status} = issue;
    // Structure normally visits parents first. A disconnected cycle can start at any node.
    let owner = owners.get(parent);
    if (!owner && tree.nodes.has(parent)) {
      const chain = ancestors(tree,id).reverse();
      owner = {project:chain.find(i=>i.level==='project'),fallback:chain.find(container)};
    }
    owners.set(id,container(issue) ? {project:issue.level==='project' ? issue : owner?.project,fallback:issue} : owner ?? {});
    if (groups.has(id)) continue;
    const timestamp = issue.updated || issue.created || '';
    const at = timestamp ? Date.parse(timestamp) : NaN;
    const touched = at >= startMs && at <= endMs;
    const scheduled = current(planned) || linked.has(id) || upcoming(planned) || upcoming(due);
    const include = status === 'done' ? touched || (!timestamp && linked.has(id))
      : status === 'todo' ? scheduled || current(due)
      : scheduled || touched || (status === 'hold' && current(due));
    if (!include) continue;
    if (me && !isMine(issue.assignee,me,unassigned)) { excluded++; continue; }
    const group = groups.get((owner?.project ?? owner?.fallback)?.id ?? '')!;
    if (!group.rows.has(status)) group.rows.set(status,[]);
    group.rows.get(status)!.push(issue);
    if (status !== 'todo') memoIssues.push(issue);
  }
  return {groups:[...groups.values()].filter(group=>group.rows.size),excluded,memoIssues,current,me};
}

function literal(text:string) {
  return escapePlain(text.replace(/[\r\n]+/g,' ')).replace(/^\[([ xX*!])\](?=\s|$)/,'\\[$1]');
}

function reportLine(issue:Issue, today:string, plan:ReturnType<typeof planReport>) {
  const {id,title,assignee,requester,due,status} = issue;
  const parts = [literal(title)+' [['+id+']]'];
  if (!plan.me && assignee) parts.push(literal(assignee));
  if (status==='hold' && requester) parts.push(literal(requester)+' 요청');
  if (due) {
    const day = Number(due.slice(5,7))+'월 '+Number(due.slice(8))+'일';
    // A finished issue has no deadline left to miss.
    parts.push(due<today ? '납기 '+day+(status==='done' ? '' : ' 지남') : day+'까지');
    if (status==='todo' && plan.current(due)) parts.push('이월');
  }
  return '- '+parts.join(' · ');
}

export function reportBody(plan:ReturnType<typeof planReport>, today:string, memos:ReadonlyMap<string,string>) {
  const lines:string[] = [];
  for (const group of plan.groups) {
    lines.push('## '+literal(group.title));
    for (const status of Object.keys(columns) as Issue['status'][]) {
      const issues = group.rows.get(status);
      if (!issues) continue;
      lines.push('### '+columns[status]);
      for (const issue of issues) {
        lines.push(reportLine(issue,today,plan));
        // The memo may itself begin as a list or a heading.
        const memo = memos.get(issue.id)?.replace(/^(?:(?:[-*+]|\d+[.)]|#{1,6})\s+)+/,'').trim();
        if (status!=='todo' && memo) lines.push('  - '+memo);
      }
    }
  }
  return lines.length ? lines.join('\n')+'\n' : '';
}

export function weekReport(date:string, issues:Iterable<Issue>, journals:ReadonlyMap<string,string>,
  memos:ReadonlyMap<string,string> = new Map(), me = ''):string {
  return reportBody(planReport(date,issues,journals,me),date,memos);
}

export function reportCopy(text:string) {
  const plain:string[] = [], html:string[] = [];
  let depth = 0;
  function close(level:number) {
    while (depth>level) { html.push('</li></ul>'); depth--; }
  }
  for (const raw of separateFrontmatter(text).body.split(/\r\n?|\n/)) {
    const row = parseLine(raw);
    const mark = row.mark ? '['+row.mark+'] ' : '';
    const value = mark+runs(styledChars(row.text)).map(({atom,text}) =>
      atom?.kind==='wiki' && atom.label===atom.target && /(?:^|\/)T-\d{4,}(?:\.md)?(?:#.*)?$/.test(atom.target)
        ? '' : text).join('')
      .replace(/\bT-\d{4,}\b/g,'').replace(/https?:\/\/\S+/gi,'').replace(/ +·/g,' ·').trim();
    if (!value) continue;
    const safe = escapeHtml(value);
    if (row.kind==='b' || row.kind==='n') {
      const level = Math.min(depth+1,row.depth+1);
      close(level);
      if (depth===level) html.push('</li>');
      else { html.push('<ul>'); depth++; }
      html.push('<li>'+safe);
      plain.push('    '.repeat(row.depth)+'- '+value);
    } else {
      close(0);
      const tag = row.kind.startsWith('h') ? row.kind : 'p';
      html.push('<'+tag+'>'+safe+'</'+tag+'>');
      if (tag==='h2' && plain.length) plain.push('');
      plain.push(value);
    }
  }
  close(0);
  return {plain:plain.join('\n'),html:html.join('')};
}
