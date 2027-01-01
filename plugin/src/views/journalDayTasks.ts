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

type Card = Pick<Issue,'id'|'title'|'status'|'mark'> & { tone:number };
const rendered = new WeakMap<HTMLElement, {cards:Card[]; frame:number}>();

export function stopDayTasks(host: HTMLElement) {
  const batch = rendered.get(host);
  if (!batch?.frame) return;
  host.ownerDocument.defaultView!.cancelAnimationFrame(batch.frame);
  rendered.delete(host);
  host.removeAttribute('aria-busy');
}

export function drawDayTasks(host: HTMLElement, ctx: Context, date: string, linked: Set<string>, issues: Issue[], me = '', unassigned = false) {
  const cards = plannedTasks(issues, date, linked, me, unassigned).map(issue => ({
    id:issue.id, title:issue.title, status:issue.status, mark:issue.mark, tone:issueTone(ctx.data,issue),
  }));
  const prior = rendered.get(host)?.cards;
  if (prior?.length === cards.length && cards.every((card,i) => {
    const old = prior[i];
    return old.id === card.id && old.title === card.title && old.mark === card.mark &&
      old.status === card.status && old.tone === card.tone;
  })) return;
  stopDayTasks(host);
  const batch = {cards,frame:0};
  rendered.set(host,batch);
  const markup = (start:number,end:number) => cards.slice(start,end).map(issue => {
    const done = issue.status === 'done';
    const title = escapeHTML(issue.title);
    const mark = issue.mark === 'star' ? '<span title="중요" class="jr-star">★</span>' :
      issue.mark === 'urgent' ? '<span title="긴급" class="jr-urgent">!</span>' : '';
    return `<div data-iss="${escapeHTML(issue.id)}" draggable="true">
      <button type="button" data-jr-check data-tooltip-position="left" aria-label="${done ? '완료 해제' : '완료'} · ${title}">${ring(issue.status, issue.tone)}</button>
      <button type="button" data-jr-inspect title="${title}">${title}${mark}</button></div>`;
  }).join('');
  const active = host.ownerDocument.activeElement;
  const id = active && host.contains(active) && active.closest<HTMLElement>('[data-iss]')?.dataset.iss;
  const focused = id ? cards.findIndex(issue=>issue.id===id) : -1;
  let end = Math.max(12,focused+1,host.childElementCount);
  host.innerHTML = markup(0,end);
  host.hidden = !cards.length;
  if (focused >= 0) {
    const selector = active?.hasAttribute('data-jr-check') ? '[data-jr-check]' : '[data-jr-inspect]';
    host.children[focused].querySelector<HTMLElement>(selector)?.focus({preventScroll:true});
  }
  const append = () => {
    if (!host.isConnected || rendered.get(host) !== batch) return;
    host.insertAdjacentHTML('beforeend',markup(end,end+8));
    end += 8;
    if (end < cards.length) batch.frame = host.ownerDocument.defaultView!.requestAnimationFrame(append);
    else { batch.frame = 0; host.removeAttribute('aria-busy'); }
  };
  if (end < cards.length) {
    host.setAttribute('aria-busy','true');
    batch.frame = host.ownerDocument.defaultView!.requestAnimationFrame(append);
  }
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
