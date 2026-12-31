import type { Issue } from '../contract';
import { addDays, dDay, isoWeek } from './dates';

const ids = new Intl.Collator('en', { numeric: true });

export type TodayBucket = 'late' | 'today' | 'week' | 'next' | 'later';
type Scope = { all: boolean; marked: boolean };

export function issueDueDays(issue: Pick<Issue, 'due' | 'status'>, today: string): number | null {
  return issue.status === 'done' ? null : dDay(issue.due, today);
}

export function isMine(assignee:string | undefined, me = '', includeUnassigned = false):boolean {
  const name = assignee?.trim();
  return name ? name.normalize('NFC').toLowerCase() === me.trim().normalize('NFC').toLowerCase() : includeUnassigned;
}

export function inScope(issue:Issue, me:string, scope?:Scope):boolean {
  return issue.level === 'issue' && (!scope?.marked || !!issue.mark) &&
    (!scope || scope.all || !me || isMine(issue.assignee,me,true));
}

// Planned work and overdue deadlines are independent. A task can contribute to both.
export function todayCounts(issues: Iterable<Issue>, date: string, me = '', scope?: Scope) {
  let carry = 0, today = 0, tasks = 0, overdue = 0;
  for (const issue of issues) {
    if (!inScope(issue,me,scope) || issue.status === 'done') continue;
    tasks++;
    if (issue.due && issue.due < date) overdue++;
    if (issue.planned === date) today++;
    else if (issue.planned && issue.planned < date) carry++;
  }
  return { carry, today, tasks, overdue };
}

export function todaySummary({ carry, today }: ReturnType<typeof todayCounts>) {
  return `이월 ${carry} · 오늘 ${today}`;
}

function boundaries(today: string) {
  const { sunday } = isoWeek(today);
  return { sunday, nextSunday: addDays(sunday, 7) };
}

export function todayBucket({ due, planned }: Pick<Issue, 'due' | 'planned'>, today: string,
  { sunday, nextSunday } = boundaries(today)): TodayBucket {
  if (due && due < today) return 'late';
  const date = planned || due;
  if (!date) return 'later';
  if (date <= today) return 'today';
  if (date <= sunday) return 'week';
  return date <= nextSunday ? 'next' : 'later';
}

export function todayGroups(issues: Issue[], today: string, me: string, scope: Scope,
  completed?: ReadonlySet<string>): Record<TodayBucket, Issue[]> {
  const groups: Record<TodayBucket, Issue[]> = { late: [], today: [], week: [], next: [], later: [] };
  const week = boundaries(today);
  for (const issue of issues) {
    if (!inScope(issue,me,scope)) continue;
    if (issue.status === 'done') {
      if (issue.planned === today || completed?.has(issue.id)) groups.today.push(issue);
    } else groups[todayBucket(issue, today, week)].push(issue);
  }
  // Rewriting a file changes map order. Break date ties by issue number.
  for (const group of Object.values(groups)) group.sort((a, b) =>
    Number(a.status === 'done') - Number(b.status === 'done') ||
    Number(!a.due) - Number(!b.due) || a.due.localeCompare(b.due) ||
    Number(!a.planned) - Number(!b.planned) || a.planned.localeCompare(b.planned) || ids.compare(a.id, b.id));
  return groups;
}
