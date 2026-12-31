import { isMine } from '../core/today';
import { tomorrowKey } from './issueMenu';
import type { Context, Issue } from '../contract';
import { splitDocument, taskLines } from '../core/journal/link';
import { ring } from '../ui/ring';
import { issueTone } from '../ui/tones';
import { escapeHTML, eventTarget, inspect, toggleIssue } from './today';

export function journalRecord(text: string | null) {
  const { lines } = splitDocument(text ?? '');
  return {
    hasText: lines.some(line => !!line.text.trim()),
    linked: new Set([...taskLines(lines).values()].map(task => task.id).filter(Boolean)),
  };
}

export function plannedTasks<T extends Pick<Issue, 'id' | 'planned'> & {assignee?:string}>(issues: Iterable<T>, date: string, linked: Set<string>, me = '', unassigned = false): T[] {
  return [...issues].filter(issue => issue.planned === date && !linked.has(issue.id) && (!me || isMine(issue.assignee,me,unassigned)));
}

const rendered = new WeakMap<HTMLElement, {html:string; date:string; me:string; unassigned:boolean}>();

export function drawDayTasks(host: HTMLElement, ctx: Context, date: string, linked: Set<string>, issues: Issue[], me = '', unassigned = false) {
  const tasks = plannedTasks(issues, date, linked, me, unassigned);
  const rows = tasks.map(issue => {
    const done = issue.status === 'done';
    const title = escapeHTML(issue.title);
    const mark = issue.mark === 'star' ? '<span title="중요" class="jr-star">★</span>' :
      issue.mark === 'urgent' ? '<span title="긴급" class="jr-urgent">!</span>' : '';
    return `<div data-iss="${escapeHTML(issue.id)}" draggable="true">
      <button type="button" data-jr-check data-tooltip-position="left" aria-label="${done ? '완료 해제' : '완료'} · ${title}">${ring(issue.status, issueTone(ctx.data, issue))}</button>
      <button type="button" data-jr-inspect title="${title}">${title}${mark}</button></div>`;
  });
  const html = rows.join('');
  // SVG and boolean attributes do not round-trip through innerHTML verbatim.
  const prior = rendered.get(host);
  if (prior?.html === html && prior.date === date && prior.me === me && prior.unassigned === unassigned) return;
  const batch = {html,date,me,unassigned};
  rendered.set(host,batch);
  const active = host.ownerDocument.activeElement;
  const id = active && host.contains(active) && active.closest<HTMLElement>('[data-iss]')?.dataset.iss;
  const focused = id ? tasks.findIndex(issue=>issue.id===id) : -1;
  let end = Math.max(24,focused+1,host.childElementCount);
  host.innerHTML = rows.slice(0,end).join('');
  host.hidden = !html;
  if (focused >= 0) {
    const selector = active?.hasAttribute('data-jr-check') ? '[data-jr-check]' : '[data-jr-inspect]';
    host.children[focused].querySelector<HTMLElement>(selector)?.focus({preventScroll:true});
  }
  const append = () => {
    if (!host.isConnected || rendered.get(host) !== batch) return;
    host.insertAdjacentHTML('beforeend',rows.slice(end,end+16).join(''));
    end += 16;
    if (end < rows.length) host.ownerDocument.defaultView!.requestAnimationFrame(append);
  };
  if (end < rows.length) host.ownerDocument.defaultView!.requestAnimationFrame(append);
}

export function bindDayTasks(host: HTMLElement, ctx: Context, signal: AbortSignal, flush: () => Promise<void>, report: (error: unknown) => void) {
  host.addEventListener('keydown', event => {
    tomorrowKey(event,ctx,host,eventTarget(event,'.jr-day-tasks [data-iss]')?.dataset.iss,flush);
  },{signal});
  host.addEventListener('click', event => {
    const button = eventTarget(event, '[data-jr-check], [data-jr-inspect]');
    if (!button) return;
    const id = button.closest<HTMLElement>('[data-iss]')!.dataset.iss!;
    const issue = ctx.data.issues.get(id);
    if (!issue) return;
    if (button.hasAttribute('data-jr-inspect')) return inspect(ctx, issue);
    void flush().then(() => {
      if (!signal.aborted) return toggleIssue(ctx, issue, host.closest<HTMLElement>('.mi-jr')!);
    }).catch(report);
  }, { signal });
}
