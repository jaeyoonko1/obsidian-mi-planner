import { createIssuePage, listContext } from '../actions';
import type { Context } from '../contract';
import { addDays, isoWeek, isDateKey } from '../core/dates';
import { eventTarget, loadSteps, notifyError, shortDate } from './today';
import { offerUndo, showDialog } from './structure';
import { journalPath } from '../core/journal/link';
import { reportFolder, reportTitle, weekReport } from '../core/weekReport';
import { focusCreatedNote } from './pageDialog';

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
  const over = (event: DragEvent) => {
    const day = eventTarget(event, '[data-day]');
    if (!day || busy || (!drag && !event.dataTransfer?.types.includes(DRAG_TYPE))) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    if (day !== highlighted) highlight(day);
  };
  view.addEventListener('dragenter', over, {signal});
  view.addEventListener('dragover', over, {signal});
  view.addEventListener('dragleave', event => {
    if (highlighted?.contains(event.target as Node) && !highlighted.contains(event.relatedTarget as Node | null)) highlight(null);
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

export async function collectWeek(host:HTMLElement, ctx:Context, date:string, me = ctx.me) {
  const { data } = ctx;
  const path = (n:number) => reportFolder + '/' + reportTitle(date,n) + '.md';
  async function openReport(id:string) {
    await focusCreatedNote(host,ctx,id);
    const doc = host.ownerDocument;
    const editor = doc.activeElement;
    if (!editor?.matches('.mi-note[data-note-id="'+CSS.escape(id)+'"] .le')) return;
    const line = editor.querySelectorAll('.le-t')[1];
    const selection = doc.getSelection();
    if (line && selection?.isCollapsed && !selection.focusNode?.textContent) selection.collapse(line,0);
  }
  async function create(n:number) {
    const { monday } = isoWeek(date);
    const days = Array.from({length:7},(_,i)=>addDays(monday,i));
    const [entries,steps] = await Promise.all([
      Promise.all(days.map(async day => [day,await data.read(data.journals.get(day) ?? journalPath(day)) ?? ''] as const)),
      loadSteps(ctx),
    ]);
    const products = new Map(steps.map(({step,plan})=>[step.id,plan.productName]));
    const body = weekReport(date,data.issues.values(),new Map(entries),products,me);
    const note = await createIssuePage(ctx,reportTitle(date,n),reportFolder,'',undefined,body);
    await openReport(note.id);
  }
  if (await data.read(path(1)) === null) return create(1);
  let n = 2;
  while (await data.read(path(n)) !== null) n++;
  const dialog = showDialog(host,'이번 주 보고가 있어요','<p>' + reportTitle(date) + '</p>',
    async (_,button) => {
      if (button?.hasAttribute('data-copy')) {
        dialog.close();
        await create(n).catch(error=>notifyError(ctx,error));
      } else {
        const id = data.noteIdAt?.(path(1));
        dialog.close();
        if (id) await openReport(id);
        else ctx.source(path(1));
      }
    },'기존 보고 열기');
  dialog.classList.add('mi-week-report');
  dialog.addEventListener('keydown',event=>{
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    event.preventDefault();
    if (!event.isComposing && event.keyCode !== 229) dialog.requestClose();
  });
  dialog.querySelector('.mf [type=submit]')!.insertAdjacentHTML('beforebegin',
    '<button class="btn" type="submit" data-copy>새로 만들기 (' + n + ')</button>');
}
