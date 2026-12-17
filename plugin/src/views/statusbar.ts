import type { Context } from '../contract';
import { DENSITIES, type Density } from '../settings';
import { esc } from '../util/dom';

export function todayPlan(ctx: Context) {
  const date = ctx.today;
  return [...ctx.data.issues.values()].filter(issue => issue.planned === date);
}

export function counts(ctx: Context) {
  const open = [...ctx.data.issues.values()].filter(issue => issue.status !== 'done');
  const tasks = open.filter(issue => issue.level === 'issue');
  return { today: todayPlan(ctx).filter(issue => issue.status !== 'done').length, tasks: tasks.length,
    overdue: tasks.filter(issue => issue.due && issue.due < ctx.today).length };
}

export function renderStatusbar(host: HTMLElement, ctx: Context, density: Density, saving: string): void {
  const { today, overdue } = counts(ctx);
  host.innerHTML = `<span class="dot" aria-hidden="true"></span><span>${esc(saving)}</span><span>·</span><span>오늘 남음 ${today}</span>${overdue ? `<span class="red">지남 ${overdue}</span>` : ''}<span>·</span><button type="button" class="btn ghost" aria-label="밀도 바꾸기">${DENSITIES[density]}</button>`;
  host.querySelector('button')?.addEventListener('click', () => ctx.action('density'));
}
