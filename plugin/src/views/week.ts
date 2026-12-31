import { caretRange, collapseAt } from '../editor/selection';
import { createIssuePage, listContext } from '../actions';
import type { Context } from '../contract';
import { addDays, isoWeek, isDateKey, todayInSeoul } from '../core/dates';
import { eventTarget, loadSteps, notifyError, shortDate } from './today';
import { offerUndo, showDialog } from './structure';
import { journalPath } from '../core/journal/link';
import { reportFolder, reportTitle, weekReport } from '../core/weekReport';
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
  const scope = me ? '내 일' : '모두';
  const clock = new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',second:'2-digit'});
  const stamp = (at:number) => todayInSeoul(at) + ' ' + clock.format(at);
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
    const { monday } = isoWeek(date);
    const days = Array.from({length:7},(_,i)=>addDays(monday,i));
    const [entries,steps] = await Promise.all([
      Promise.all(days.map(async day => [day,await data.read(data.journals.get(day) ?? journalPath(day)) ?? ''] as const)),
      loadSteps(ctx),
    ]);
    const products = new Map(steps.map(({step,plan})=>[step.id,plan.productName]));
    const body = '보고 범위 · ' + scope + ' · 작성 ' + stamp(Date.now()) + '\n\n'
      + weekReport(date,data.issues.values(),new Map(entries),products,me);
    const note = await createIssuePage(ctx,reportTitle(date,n),reportFolder,'',undefined,body);
    await openReport(note.id);
  }
  // Reports can have gaps after a move or deletion. Read only this week's candidates.
  const base = path(1).slice(0,-3);
  const numbers = new Set<number>([1]);
  for (const note of data.notes.values()) {
    if (!note.path.startsWith(base)) continue;
    const number = Number(/^ \((\d+)\)\.md$/.exec(note.path.slice(base.length))?.[1]);
    if (Number.isSafeInteger(number) && number > 1) numbers.add(number);
  }
  const reports: { number:number; file:string; id?:string; scope:string; time:string }[] = [];
  for (const number of numbers) {
    const file = path(number);
    const text = await data.read(file);
    if (text === null) continue;
    const mark = /^보고 범위 · (내 일|모두) · 작성 (\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)$/m.exec(text);
    const created = data.linkInfo(file)?.created;
    reports.push({ number, file, id:data.noteIdAt?.(file), scope:mark?.[1] ?? '범위 미상',
      time:mark?.[2] ?? (created ? stamp(created) : '시간 미상') });
  }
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
