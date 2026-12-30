import { listContext } from '../actions';
import type { Context } from '../contract';
import { isDateKey } from '../core/dates';
import { eventTarget, notifyError, shortDate } from './today';
import { offerUndo } from './structure';

const DRAG_TYPE = 'application/x-mi-issue';

export function bindCalendarDrop(view: HTMLElement, ctx: Context, signal: AbortSignal, redraw: () => void, flush?: () => Promise<void>): void {
  let drag = '';
  let fromList = false;
  let highlighted: HTMLElement | null = null;
  let busy = false;
  const report = (error: unknown) => { if (!signal.aborted) notifyError(ctx, error); };
  const highlight = (day: HTMLElement | null) => {
    highlighted?.classList.remove('drop-in');
    highlighted = day;
    highlighted?.classList.add('drop-in');
  };
  view.addEventListener('dragstart', event => {
    if (eventTarget(event, '[data-inline-field], [data-inline-editor], [data-inline-add]')) return;
    const item = eventTarget(event, '[data-iss][draggable="true"], .tchip');
    const id = item?.dataset.iss ?? item?.dataset.issue ?? item?.dataset.t ?? item?.textContent?.trim() ?? '';
    if (!ctx.data.issues.has(id) || !event.dataTransfer) return;
    drag = id;
    fromList = !!item?.closest('.jr-pane, .jr-day-tasks');
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData(DRAG_TYPE, id);
    event.dataTransfer.setData('text/plain', id);
  }, { signal });
  view.addEventListener('dragover', event => {
    const day = eventTarget(event, '[data-day]');
    if (!day || busy || (!drag && !event.dataTransfer?.types.includes(DRAG_TYPE))) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    if (day !== highlighted) highlight(day);
  }, { signal });
  view.addEventListener('dragleave', event => {
    if (!highlighted?.contains(event.relatedTarget as Node | null)) highlight(null);
  }, { signal });
  view.addEventListener('dragend', () => { drag = ''; highlight(null); }, { signal });
  view.addEventListener('drop', event => {
    if (event.defaultPrevented) return;
    const day = eventTarget(event, '[data-day]')?.dataset.day;
    const id = event.dataTransfer?.getData(DRAG_TYPE) || drag;
    const source = drag === id && fromList ? listContext(ctx) : ctx;
    const issue = ctx.data.issues.get(id);
    highlight(null);
    drag = '';
    if (!day || !isDateKey(day) || !issue || busy) return;
    event.preventDefault();
    event.stopPropagation();
    if (day === issue.planned) return;
    busy = true;
    const from = issue.planned ? shortDate(issue.planned) : '없음';
    const move = async () => {
      await flush?.();
      if (!signal.aborted) await source.patchIssue(id, { planned: day });
    };
    void move().then(() => {
      if (signal.aborted) return;
      redraw();
      offerUndo(view, ctx, `${id} 할 날 ${from} → ${shortDate(day)} · 줄도 옮김 · 납기 그대로`);
    }, report).finally(() => { busy = false; });
  }, { signal });
}
