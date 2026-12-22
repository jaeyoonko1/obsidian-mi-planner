import type { Issue } from '../contract';
import { dDay } from './dates';

const ids = new Intl.Collator('en', { numeric: true });

export type TodayBucket = 'late' | 'today' | 'soon' | 'later';

function scheduled(issue: Pick<Issue, 'due' | 'planned'>, today: string): string {
  return issue.planned > today ? issue.planned : issue.due;
}

export function todayBucket(issue: Pick<Issue, 'due' | 'planned' | 'mark'>, today: string): TodayBucket {
  const date = scheduled(issue, today);
  if (date && date < today) return 'late';
  if (date === today || issue.planned && issue.planned <= today) return 'today';
  return (dDay(date, today) ?? Infinity) <= 3 ? 'soon' : 'later';
}

export function todayGroups(issues: Issue[], today: string, me: string, scope: { all: boolean; marked: boolean }): Record<TodayBucket, Issue[]> {
  const groups: Record<TodayBucket, Issue[]> = { late: [], today: [], soon: [], later: [] };
  for (const issue of issues) {
    if (issue.level !== 'issue' || issue.status === 'done' || scope.marked && !issue.mark) continue;
    if (!scope.all && me && issue.assignee && issue.assignee !== me) continue;
    groups[todayBucket(issue, today)].push(issue);
  }
  // Data maps reorder an issue when its file is rewritten; a row must not jump.
  for (const group of Object.values(groups)) group.sort((a, b) => ids.compare(a.id, b.id));
  for (const group of [groups.late, groups.soon, groups.later]) {
    group.sort((a, b) => {
      const left = scheduled(a, today);
      const right = scheduled(b, today);
      return Number(!left) - Number(!right) || left.localeCompare(right);
    });
  }
  return groups;
}
