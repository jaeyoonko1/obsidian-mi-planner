import { closeWithMotion, openWithMotion } from '../ui/motion';
import { Scope, type App } from 'obsidian';
import { flushEditor, mountEditor } from '../editor/LineEditor';
import type { Issue, Render } from '../contract';
import { addDays, isDateKey, isoWeek } from '../core/dates';
import { journalPath, splitDocument, taskLines } from '../core/journal/link';
import { bindIssueList, byIssueId, empty, escapeHTML, eventTarget, icons, issueRow, markHTML, notifyError, shortDate, viewRoot } from './today';
import { addRow, bindInline } from './issueInline';
import { offerUndo } from './structure/dialogs';
import { bindCalendarDrop } from './week';

function mondayColumns(month: string): string[] {
  const first = isoWeek(month).monday;
  const end = month.slice(0, 7);
  const columns = [first];
  for (let i = 1; i < 6; i++) {
    const monday = addDays(first, i * 7);
    if (!monday.startsWith(end)) break;
    columns.push(monday);
  }
  return columns;
}

export const renderMonth: Render = (host, ctx, ref) => {
  const view = viewRoot(host);
  const controller = new AbortController();
  const { signal } = controller;
  const reference = /^\d{4}-\d{2}$/.test(ref) ? `${ref}-01` : ref;
  let month = `${(isDateKey(reference) ? reference : ctx.today).slice(0, 7)}-01`;
  let weekends = ctx.data.state('calendarWeekends', true);
  let dates: string[] = [];
  const counts = new Map<string, number>();
  const versions = new Map<string, number>();
  view.innerHTML = '<div class="vh"><h1>월간 일지</h1><span class="sub"></span><span class="sp"></span><button type="button" class="btn" data-a="current">이번 달</button><button type="button" class="chip" data-a="wkend">주말</button></div><div class="mo"><div class="mog"></div></div>';
  const grid = view.querySelector<HTMLElement>('.mog')!;
  const weekendButton = view.querySelector<HTMLButtonElement>('[data-a="wkend"]')!;
  const currentButton = view.querySelector<HTMLButtonElement>('[data-a="current"]')!;
  const report = (error: unknown) => { if (!signal.aborted) notifyError(ctx, error); };
  const findCell = (date: string) => grid.querySelector<HTMLElement>(`[data-day="${date}"]`);
  const issuePanels = new Map<string, { panel: HTMLElement; draw: () => void; focusAdd: () => void }>();
  let shownIssues = '';
  let editing: {
    date: string; panel: HTMLElement; body: HTMLElement;
    ready: Promise<() => void>; cleanup?: () => void;
  } | undefined;
  const close = async () => {
    const active = editing;
    if (!active) return true;
    await active.ready;
    if (editing !== active || signal.aborted) return false;
    if (!await flushEditor(active.body) || editing !== active || signal.aborted) return false;
    editing = undefined;
    active.cleanup?.();
    closeWithMotion(active.panel);
    return true;
  };
  function toggleIssues(date: string, focus: boolean): void {
    if (shownIssues && shownIssues !== date) issuePanels.get(shownIssues)!.panel.hidden = true;
    let record = issuePanels.get(date);
    if (!record) {
      const panel = view.ownerDocument.createElement('section');
      panel.className = 'mi-month-issues';
      panel.setAttribute('aria-label', shortDate(date) + ' 이슈');
      panel.innerHTML = `<div class="ph"><b>${shortDate(date)} 이슈</b><span class="sp"></span>
        <button type="button" class="btn" data-month-issues-close>닫기</button></div>
        <div class="pscroll"></div>${addRow('이슈 추가')}`;
      view.append(panel);
      const list = panel.querySelector<HTMLElement>('.pscroll')!;
      const draw = () => {
        if (panel.hidden || signal.aborted || list.querySelector('[data-inline-editor]')) return;
        const rows = [...ctx.data.issues.values()].filter(issue => issue.planned === date || issue.due === date).sort(byIssueId);
        list.innerHTML = rows.map(issue => issueRow(ctx, issue, { planned: true, draggable: true })).join('') || empty();
        icons(list);
      };
      bindIssueList(list, ctx, draw, signal);
      const inline = bindInline(panel, ctx, {
        defaults: () => ({ level: 'issue', status: 'todo', planned: date }),
        create: async values => {
          if (editing?.date === date && !await flushEditor(editing.body)) {
            throw new Error('일지 편집을 저장한 뒤 이슈를 추가하세요.');
          }
          return ctx.createIssue(values);
        },
        saved: id => offerUndo(view, ctx, `${id} 저장`),
      }, signal);
      panel.addEventListener('mi-inline-idle', draw, { signal });
      panel.querySelector('[data-month-issues-close]')!.addEventListener('click', () => {
        panel.hidden = true;
        shownIssues = '';
        findCell(date)?.querySelector<HTMLElement>('[data-issues-day]')?.focus();
      }, { signal });
      record = { panel, draw, focusAdd: inline.focusAdd };
      issuePanels.set(date, record);
    }
    shownIssues = date;
    record.panel.hidden = false;
    record.draw();
    if (focus) record.focusAdd();
    else record.panel.querySelector<HTMLElement>('[data-month-issues-close]')?.focus();
  }
  const edit = async (date: string) => {
    if (editing?.date === date) {
      editing.body.querySelector<HTMLElement>('.le')?.focus();
      return;
    }
    if (!await close() || signal.aborted || editing) return;
    const cell = findCell(date);
    if (!cell) return;
    view.querySelector('.mi-month-edit.mi-closing')?.remove();
    const panel = view.ownerDocument.createElement('section');
    panel.className = 'mi-month-edit';
    panel.innerHTML = '<header><b></b><button class="btn" type="button">닫기</button></header><div data-ribbon-mini></div>';
    panel.querySelector('b')!.textContent = shortDate(date)+' 일지';
    const body = panel.querySelector<HTMLElement>('[data-ribbon-mini]')!;
    openWithMotion(panel);
    view.append(panel);
    const active = editing = { date, panel, body, ready: mountEditor(body, ctx, journalPath(date)) };
    const rect = cell.getBoundingClientRect();
    const area = view.getBoundingClientRect();
    panel.style.left = Math.max(0,Math.min(area.width-panel.offsetWidth,rect.left-area.left))+'px';
    panel.style.top = Math.max(0,Math.min(area.height-panel.offsetHeight,rect.bottom-area.top))+'px';
    const finish = () => void close().then(done => {
      if (done && !signal.aborted) (findCell(date)?.querySelector<HTMLButtonElement>('[data-day-open]') ?? weekendButton).focus();
    }).catch(report);
    panel.querySelector('button')!.onclick = finish;
    panel.addEventListener('mi-close-month-editor', finish);
    panel.addEventListener('keydown',event => {
      if (event.key === 'Escape' && (event.isComposing || event.keyCode === 229)) {
        event.stopPropagation();
      }
    }, {capture:true});
    panel.addEventListener('keydown',event => {
      if (event.key === 'Escape' && !event.isComposing && event.keyCode !== 229 && (!event.defaultPrevented || eventTarget(event, '.le'))) {
        event.stopPropagation();
        finish();
      }
    });
    try {
      const cleanup = await active.ready;
      if (signal.aborted || active !== editing) { cleanup(); return; }
      editing.cleanup = cleanup;
      body.querySelector<HTMLElement>('.le')?.focus();
    } catch (err) {
      if (editing === active) editing = undefined;
      panel.remove();
      throw err;
    }
  };
  // Obsidian dispatches rename before window keydown listeners. Scope only the grid.
  const app = (view.ownerDocument.defaultView as Window & { app?: App }).app;
  if (app) {
    const scope = new Scope(app.scope);
    let pushed = false;
    scope.register([], 'F2', event => {
      const cell = eventTarget(event, '[data-day]');
      if (!cell || !grid.contains(cell)) return;
      if (!event.isComposing && event.keyCode !== 229) void edit(cell.dataset.day!).catch(report);
      return false;
    });
    const pop = () => {
      if (pushed) app.keymap.popScope(scope);
      pushed = false;
    };
    grid.addEventListener('focusin', () => queueMicrotask(() => {
      if (!signal.aborted && !pushed && grid.contains(grid.ownerDocument.activeElement)) {
        app.keymap.pushScope(scope);
        pushed = true;
      }
    }), {signal});
    grid.addEventListener('focusout', pop, {signal});
    signal.addEventListener('abort', pop, {once:true});
  }
  view.ownerDocument.defaultView!.addEventListener('keydown',event => {
    if (event.defaultPrevented) return;
    const cell = eventTarget(event,'[data-day]');
    if (!cell || !grid.contains(cell) || event.key !== 'F2') return;
    // Keep a composing F2 away from the host's rename shortcut without cancelling the IME.
    if (event.isComposing || event.keyCode === 229) { event.stopPropagation(); return; }
    if (
      !event.altKey && !event.ctrlKey && !event.shiftKey && !event.metaKey) {
      event.preventDefault();
      event.stopPropagation();
      void edit(cell.dataset.day!).catch(report);
    }
  },{signal,capture:true});
  const updateCount = (date: string) => {
    const cell = grid.querySelector<HTMLElement>(`[data-day="${date}"] [data-count]`);
    const count = counts.get(date);
    if (cell) cell.textContent = count ? `· 기록 ${count}` : '';
  };
  const loadCount = async (date: string) => {
    const revision = (versions.get(date) ?? 0) + 1;
    versions.set(date, revision);
    const text = await ctx.data.read(journalPath(date));
    if (signal.aborted || versions.get(date) !== revision) return;
    const { lines } = splitDocument(text ?? '');
    const tasks = taskLines(lines);
    counts.set(date, lines.filter((line, i) => line.text.trim() && !tasks.get(i)?.id).length);
    updateCount(date);
  };
  const draw = () => {
    if (signal.aborted) return;
    const focused = grid.ownerDocument.activeElement;
    const focusedDate = focused && grid.contains(focused)
      ? focused.closest<HTMLElement>('[data-day]')?.dataset.day : undefined;
    const focusTarget = ['[data-mini-edit]', '[data-issues-day]', '[data-issues-expand]']
      .find(selector => focused?.matches(selector)) ?? '[data-day-open]';
    const cols = mondayColumns(month);
    const end = month.slice(0, 7);
    const issues = new Map<string, Issue[]>();
    for (const issue of ctx.data.issues.values()) {
      for (const date of new Set([issue.planned, issue.due])) {
        if (!date) continue;
        if (!issues.has(date)) issues.set(date, []);
        issues.get(date)!.push(issue);
      }
    }
    view.querySelector('.sub')!.textContent = `${+month.slice(0, 4)}년 ${+month.slice(5, 7)}월 · 열=주차, 행=요일`;
    weekendButton.classList.toggle('on', weekends);
    weekendButton.setAttribute('aria-pressed', String(weekends));
    grid.style.setProperty('--mi-month-weeks', String(cols.length));
    dates = [];
    grid.innerHTML = '<div class="hd"></div>' + cols.map(date => `<div class="hd">${isoWeek(date).week}주 · ${shortDate(date)}~</div>`).join('') +
      Array.from({ length: weekends ? 7 : 5 }, (_, i) => `<div class="wd">${'월화수목금토일'[i]}</div>` + cols.map(monday => {
        const date = addDays(monday, i);
        dates.push(date);
        const rows = issues.get(date)?.sort(byIssueId) ?? [];
        const count = counts.get(date);
        return `<div class="c${!date.startsWith(end) ? ' out' : ''}${date === ctx.today ? ' tod' : ''}" data-day="${date}" tabindex="-1">
          <button type="button" data-day-open aria-label="${shortDate(date)} 일지 열기" aria-keyshortcuts="F2" title="일지 열기 · F2 칸 편집">
          <span class="dn">${+date.slice(8)} <span class="meta" data-count>${count ? `· 기록 ${count}` : ''}</span></span>
          ${rows.slice(0, 3).map(issue => `<span class="it${issue.status === 'done' ? ' dn2' : ''}" draggable="true" data-iss="${escapeHTML(issue.id)}">${issue.due === date && issue.planned !== date ? '<span class="red">납기</span> ' : ''}${markHTML(issue.mark)}${escapeHTML(issue.title)}</span>`).join('')}
          </button><button type="button" data-mini-edit aria-label="${shortDate(date)} 일지 편집">편집</button>
          ${rows.length ? `<button type="button" class="meta" data-issues-expand="${date}" aria-label="${shortDate(date)} 이슈 펼치기">${rows.length > 3 ? '+' + (rows.length - 3) : '목록'}</button>` : ''}
          <div class="mi-month-issue-tools"><button type="button" class="btn ghost" data-issues-day="${date}" aria-label="${shortDate(date)} 이슈 추가">이슈 추가</button></div></div>`;
      }).join('')).join('');
    if (focusedDate) (findCell(focusedDate)?.querySelector<HTMLButtonElement>(focusTarget) ?? weekendButton).focus({preventScroll:true});
    for (const date of dates) if (!versions.has(date)) void loadCount(date).catch(report);
    if (shownIssues) issuePanels.get(shownIssues)?.draw();
  };
  const changeCalendar = async (nextMonth: string, showWeekends: boolean, trigger: HTMLButtonElement) => {
    const active = editing;
    const first = isoWeek(nextMonth).monday;
    const last = addDays(mondayColumns(nextMonth).at(-1)!, showWeekends ? 6 : 4);
    const hidesEditor = active && (active.date < first || active.date > last ||
      (!showWeekends && active.date > addDays(isoWeek(active.date).monday, 4)));
    if (hidesEditor && (!await close() || signal.aborted)) return;
    if (showWeekends !== weekends) {
      weekends = showWeekends;
      void ctx.data.remember('calendarWeekends', weekends).catch(report);
    }
    month = nextMonth;
    draw();
    if (shownIssues && !dates.includes(shownIssues)) {
      issuePanels.get(shownIssues)!.panel.hidden = true;
      shownIssues = '';
      trigger.focus();
    }
    if (hidesEditor) trigger.focus();
  };
  view.addEventListener('click', event => {
    if (eventTarget(event, '[data-a="wkend"]') === weekendButton) {
      void changeCalendar(month, !weekends, weekendButton).catch(report);
      return;
    }
    if (eventTarget(event, '[data-a="current"]') === currentButton) {
      void changeCalendar(`${ctx.today.slice(0, 7)}-01`, weekends, currentButton).catch(report);
      return;
    }
    const date = eventTarget(event, '[data-day]')?.dataset.day;
    if (!date) return;
    const add = eventTarget(event, '[data-issues-day]');
    if (add || eventTarget(event, '[data-issues-expand]')) {
      toggleIssues(date, !!add);
      return;
    }
    if (eventTarget(event, '[data-mini-edit]')) { void edit(date).catch(report); return; }
    void close().then(done => {
      if (done && !signal.aborted) ctx.open(date === ctx.today ? 'today' : 'day', date === ctx.today ? undefined : date);
    }).catch(report);
  }, { signal });
  const unsubscribe = ctx.data.subscribe(path => {
    if (!path || path.startsWith('MI/이슈/')) draw();
    else {
      const date = dates.find(value => journalPath(value) === path);
      if (date) void loadCount(date).catch(report);
      else if (path.startsWith('MI/일지/')) { counts.clear(); versions.clear(); }
    }
  });
  bindCalendarDrop(view, ctx, signal, draw);
  draw();
  return () => { controller.abort(); editing?.cleanup?.(); unsubscribe(); };
};
