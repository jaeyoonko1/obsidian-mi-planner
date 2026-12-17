import type { Context, Render } from '../contract';
import { addDays, isDateKey, isoWeek } from '../core/dates';
import { journalPath, splitDocument, taskLines } from '../core/journal/link';
import { flushEditor, mountEditor } from '../editor/LineEditor';
import { bindIssueList, dayName, dueOrder, empty, eventTarget, icon, icons, issueRow, notifyError, shortDate, viewRoot } from './today';
import { offerUndo } from './structure';
import { addRow, bindInline } from './issueInline';

const DRAG_TYPE = 'application/x-mi-issue';

export function bindCalendarDrop(view: HTMLElement, ctx: Context, signal: AbortSignal, redraw: () => void, flush?: () => Promise<void>): void {
  let drag = '';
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
    const day = eventTarget(event, '[data-day]')?.dataset.day;
    const id = event.dataTransfer?.getData(DRAG_TYPE) || drag;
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
      if (!signal.aborted) await ctx.patchIssue(id, { planned: day });
    };
    void move().then(() => {
      if (signal.aborted) return;
      redraw();
      offerUndo(view, ctx, `${id} 계획 ${from} → ${shortDate(day)} · 줄도 옮김 · 납기 그대로`);
    }, report).finally(() => { busy = false; });
  }, { signal });
}

export const renderWeek: Render = (host, ctx, ref) => {
  const view = viewRoot(host);
  const controller = new AbortController();
  const { signal } = controller;
  let week = isoWeek(isDateKey(ref) ? ref : ctx.today);
  let weekends = ctx.data.state('calendarWeekends', true);
  type WeekFilter = 'p' | 'd' | 'n';
  let filter = ctx.data.state<WeekFilter>('weekFilter', 'p');
  let selectedDate = isDateKey(ref) ? ref : '';
  const mounted = new Map<string, { body: HTMLElement; count: HTMLElement; cleanup?: () => void; revision: number }>();
  view.innerHTML = `<div class="vh"><h1>주간 일지</h1><span class="sub tnum"></span><span class="sp"></span>
    <button type="button" class="btn ghost" data-a="prev" aria-label="이전 주">${icon('back')}</button><button type="button" class="btn" data-a="current">이번 주</button><button type="button" class="btn ghost" data-a="next" aria-label="다음 주">${icon('chev')}</button>
    <span class="vsep"></span><button type="button" class="chip" data-a="wkend">주말</button></div>
    <div class="wk"><div class="pscroll" id="days"></div><section class="pane"><div class="ph"><div class="seg" id="wseg"></div></div><div class="pscroll" id="wl"></div>${addRow('이슈 추가')}<div class="hint"><span>할일을 날짜로 끌면 계획일과 일지 줄이 옮겨져요 · 납기는 그대로</span></div></section></div>`;
  icons(view);
  const days = view.querySelector<HTMLElement>('#days')!;
  const list = view.querySelector<HTMLElement>('#wl')!;
  const seg = view.querySelector<HTMLElement>('#wseg')!;
  const report = (error: unknown) => { if (!signal.aborted) notifyError(ctx, error); };
  const countTasks = async (date: string) => {
    const record = mounted.get(date);
    if (!record) return;
    const revision = ++record.revision;
    const bytes = await ctx.data.read(journalPath(date));
    if (signal.aborted || mounted.get(date) !== record || revision !== record.revision) return;
    const count = [...taskLines(splitDocument(bytes ?? '').lines).values()].filter(row => row.id).length;
    record.count.textContent = count ? `할일 ${count}` : '';
  };
  const drawIssues = () => {
    if (signal.aborted) return;
    const open = [...ctx.data.issues.values()].filter(issue => issue.level === 'issue' && issue.status !== 'done');
    const inWeek = (date: string) => date >= week.monday && date <= week.sunday;
    const sets = { p: open.filter(issue => inWeek(issue.planned)).sort((a, b) => a.planned.localeCompare(b.planned) || dueOrder(a, b)), d: open.filter(issue => inWeek(issue.due)).sort(dueOrder), n: open.filter(issue => !issue.planned).sort(dueOrder) };
    seg.innerHTML = (['p', 'd', 'n'] as const).map((key, i) => `<button type="button" data-w="${key}" class="${filter === key ? 'on' : ''}" aria-pressed="${filter === key}">${['계획', '납기', '날짜 없음'][i]} <span class="n">${sets[key].length}</span></button>`).join('');
    if (list.querySelector('[data-inline-editor]')) return;
    list.innerHTML = sets[filter].map(issue => issueRow(ctx, issue, { planned: true, draggable: true })).join('') || empty();
    icons(list);
  };
  const drawDays = () => {
    const shown = Array.from({ length: weekends ? 7 : 5 }, (_, i) => addDays(week.monday, i));
    for (const [date, record] of mounted) {
      if (shown.includes(date)) continue;
      record.cleanup?.();
      record.body.parentElement?.remove();
      mounted.delete(date);
    }
    view.querySelector('.vh .sub')!.textContent = `${shortDate(week.monday)} – ${shortDate(week.sunday)} · ${week.week}주`;
    const toggle = view.querySelector('[data-a="wkend"]')!;
    toggle.classList.toggle('on', weekends);
    toggle.setAttribute('aria-pressed', String(weekends));
    shown.forEach((date, i) => {
      if (mounted.has(date)) return;
      const day = view.ownerDocument.createElement('div');
      day.className = `day${date === ctx.today ? ' today' : ''}${i > 4 ? ' wkend' : ''}`;
      day.dataset.day = date;
      day.innerHTML = `<div class="dh"><button type="button" class="btn ghost" data-week-date="${date}" aria-pressed="${date === selectedDate}" title="이슈 추가 날짜 선택"><b>${dayName(date)} ${shortDate(date)}</b></button>${date === ctx.today ? '<span class="meta">오늘</span>' : ''}<span class="meta" data-count></span></div><div class="dbody"></div>`;
      days.append(day);
      const record = { body: day.querySelector<HTMLElement>('.dbody')!, count: day.querySelector<HTMLElement>('[data-count]')!, revision: 0, cleanup: undefined as (() => void) | undefined };
      mounted.set(date, record);
      void countTasks(date).catch(report);
      void mountEditor(record.body, ctx, journalPath(date)).then((cleanup: () => void) => {
        if (signal.aborted || mounted.get(date) !== record) cleanup();
        else record.cleanup = cleanup;
      }, report);
    });
    for (const button of days.querySelectorAll<HTMLElement>('[data-week-date]')) {
      button.setAttribute('aria-pressed', String(button.dataset.weekDate === selectedDate));
    }
  };
  view.addEventListener('click', event => {
    const selected = eventTarget(event, '[data-week-date]')?.dataset.weekDate;
    if (selected) {
      selectedDate = selected;
      for (const button of days.querySelectorAll<HTMLElement>('[data-week-date]')) {
        button.setAttribute('aria-pressed', String(button.dataset.weekDate === selectedDate));
      }
      return;
    }
    const action = eventTarget(event, '.vh button[data-a]')?.dataset.a;
    if (action === 'wkend') {
      weekends = !weekends;
      void ctx.data.remember('calendarWeekends', weekends).catch(report);
      drawDays();
    } else if (action === 'prev' || action === 'next' || action === 'current') {
      week = isoWeek(action === 'current' ? ctx.today : addDays(week.monday, action === 'prev' ? -7 : 7));
      selectedDate = '';
      drawDays();
      drawIssues();
    }
    const next = eventTarget(event, 'button[data-w]')?.dataset.w;
    if (next === 'p' || next === 'd' || next === 'n') {
      filter = next;
      void ctx.data.remember('weekFilter', filter).catch(report);
      drawIssues();
    }
  }, { signal });
  const unsubscribe = ctx.data.subscribe(path => {
    if (!path || path.startsWith('MI/이슈/')) drawIssues();
    else for (const date of mounted.keys()) if (journalPath(date) === path) void countTasks(date).catch(report);
  });
  bindIssueList(list, ctx, drawIssues, signal);
  bindInline(view, ctx, {
    defaults: () => {
      const isCurrentWeek = ctx.today >= week.monday && ctx.today <= week.sunday;
      const date = mounted.has(selectedDate) ? selectedDate : isCurrentWeek ? ctx.today : week.monday;
      return { level: 'issue', status: 'todo', ...(filter === 'p' ? { planned: date } : filter === 'd' ? { due: date } : {}) };
    },
    create: async values => {
      const body = values.planned && mounted.get(values.planned)?.body;
      if (body && !await flushEditor(body)) throw new Error('일지 편집을 저장한 뒤 이슈를 추가하세요.');
      return ctx.createIssue(values);
    },
    saved: id => offerUndo(view, ctx, `${id} 저장`),
  }, signal);
  view.addEventListener('mi-inline-idle', () => {
    if (!list.querySelector('[data-inline-editor]')) drawIssues();
  }, { signal });
  bindCalendarDrop(view, ctx, signal, drawIssues, async () => {
    const saves = await Promise.all([...mounted.values()].map(record => flushEditor(record.body)));
    if (!saves.every(Boolean)) throw new Error('일지 편집을 저장한 뒤 계획일을 옮기세요.');
  });
  drawDays();
  drawIssues();
  return () => { controller.abort(); unsubscribe(); mounted.forEach(record => record.cleanup?.()); mounted.clear(); };
};
