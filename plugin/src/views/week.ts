import { caretRange, collapseAt } from '../editor/selection';
import { listContext } from '../actions';
import type { Context } from '../contract';
import { isDateKey } from '../core/dates';
import { eventTarget, notifyError, shortDate } from './today';
import { offerUndo, showDialog } from './structure';
import { createReport, reportsForWeek } from './reportFiles';
import { reportTitle } from '../core/weekReport';
import { focusCreatedNote } from './pageDialog';
import { escapeValue } from '../core/markdown/sanitize';

const DRAG_TYPE = 'application/x-mi-issue';

export const journalReporter = (ctx: Context, signal: AbortSignal) =>
  (error: unknown) => { if (!signal.aborted) notifyError(ctx, error); };

export function bindCalendarDrop(view: HTMLElement, ctx: Context, signal: AbortSignal, redraw: () => void, flush?: () => Promise<void>): void {
  let drag = '';
  let fromList = false;
  let highlighted: HTMLElement | null = null;
  let busy = false;
  const report = journalReporter(ctx,signal);
  const highlight = (day: HTMLElement | null) => {
    highlighted?.classList.remove('drop-in');
    highlighted = day;
    highlighted?.classList.add('drop-in');
  };
  // Arm only this gesture. In the day being written, dragging over the text selects it.
  let armed:HTMLElement | undefined;
  function disarm() {
    armed?.removeAttribute('draggable');
    armed = undefined;
  }
  view.addEventListener('pointerdown',event=>{
    disarm();
    if (event.button || event.altKey || event.shiftKey || event.ctrlKey || event.metaKey) return;
    const part = eventTarget(event,'[data-layout=week] .le-l > .le-t, [data-layout=week] .le-l > .le-m');
    const chip = part?.parentElement?.querySelector<HTMLElement>(':scope > .tchip[data-issue]');
    if (!part || !chip || !ctx.data.issues.has(chip.dataset.issue!)) return;
    if (part.matches('.le-t') && part.closest('.le')?.contains(view.ownerDocument.activeElement)) return;
    armed = part;
    armed.draggable = true;
  },{capture:true,signal});
  view.ownerDocument.addEventListener('pointerup',disarm,{capture:true,signal});
  view.addEventListener('dragstart', event => {
    if (eventTarget(event, '[data-inline-field], [data-inline-editor], [data-inline-add]')) return;
    const line = armed && event.target === armed ? armed.parentElement : null;
    const item = line?.querySelector<HTMLElement>(':scope > .tchip[data-issue]') ??
      eventTarget(event, '[data-iss][draggable="true"], .tchip');
    const id = item?.dataset.iss ?? item?.dataset.issue ?? item?.dataset.t ?? item?.textContent?.trim() ?? '';
    if (!ctx.data.issues.has(id) || !event.dataTransfer) return;
    drag = id;
    fromList = !!item?.closest('.jr-pane, .jr-day-tasks, [data-layout=week] .le-l');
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
  view.addEventListener('dragend', () => { disarm(); drag = ''; highlight(null); }, { signal });
  view.addEventListener('drop', event => {
    if (event.defaultPrevented) return;
    const day = eventTarget(event, '[data-day]')?.dataset.day;
    const id = event.dataTransfer?.getData(DRAG_TYPE) || drag;
    const source = drag === id && fromList ? listContext(ctx) : ctx;
    const issue = ctx.data.issues.get(id);
    highlight(null);
    drag = '';
    if (!id) return;
    event.preventDefault();
    if (!day || !isDateKey(day) || !issue || busy) return;
    event.stopPropagation();
    if (day === issue.planned) return;
    busy = true;
    const planned = issue.planned;
    const from = planned ? shortDate(planned) : '없음';
    const move = async () => {
      await flush?.();
      if (signal.aborted) return;
      if (ctx.data.issues.get(id)?.planned !== planned) throw Error('할 날이 바뀌었어요. 날짜를 확인하고 다시 옮기세요.');
      await source.patchIssue(id, { planned: day });
    };
    void move().then(() => {
      if (signal.aborted) return;
      redraw();
      offerUndo(view, ctx, `${id} 할 날 ${from} → ${shortDate(day)} · 줄도 옮김 · 납기 그대로`);
    }, report).finally(() => { busy = false; });
  }, { signal });
}

export async function collectWeek(host:HTMLElement, ctx:Context, date:string, me = ctx.me, unassigned = false) {
  const { data } = ctx;
  const scope = me ? unassigned ? '나와 미지정' : '내 일' : '모두';
  async function openReport(id:string) {
    await focusCreatedNote(host,ctx,id);
    const doc = host.ownerDocument;
    const editor = doc.activeElement;
    if (!editor?.matches('.mi-note[data-note-id="'+CSS.escape(id)+'"] .le')) return;
    const line = editor.querySelectorAll('.le-t')[1];
    const range = caretRange(editor);
    if (line && range?.collapsed && !range.startContainer.textContent) collapseAt(line);
  }
  async function create(n:number) {
    const note = await createReport(ctx,date,me,n,unassigned);
    await openReport(note.id);
  }
  const reports = await reportsForWeek(data,date);
  if (!reports.length) return create(1);
  reports.sort((a,b)=>Number(b.scope === scope) - Number(a.scope === scope)
    || b.time.localeCompare(a.time) || b.number - a.number);
  const used = new Set(reports.map(report=>report.number));
  let n = 1;
  while (used.has(n)) n++;
  const dialog = showDialog(host,'이번 주 보고가 있어요','<p>' + reportTitle(date) + '</p>'
    + '<label class="mi-dialog-label">보고 범위 · 작성 시각<select name="report" size="' + Math.min(6,reports.length) + '">'
    + reports.map(({number,scope,time},i)=>'<option value="' + i + '"' + (i ? '' : ' selected') + '>'
      + escapeValue(scope + ' · ' + time + ' · ' + number + '번') + '</option>').join('') + '</select></label>',
    async (form,button) => {
      if (button?.hasAttribute('data-copy')) {
        dialog.close();
        await create(n).catch(error=>notifyError(ctx,error));
      } else {
        const {file,id} = reports[Number(new FormData(form).get('report'))];
        if (data.noteIdAt?.(file) !== id || await data.read(file) === null)
          throw new Error('보고가 바뀌었어요. 목록을 다시 여세요.');
        dialog.close();
        if (id) await openReport(id);
        else ctx.source(file);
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
