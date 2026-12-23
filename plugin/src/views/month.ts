import { Scope, type App } from 'obsidian';
import type { Issue, Render } from '../contract';
import { addDays, isDateKey, isoWeek } from '../core/dates';
import { journalPath } from '../core/journal/link';
import { allocate, journalLines, monthWeeks, step, type MonthAxis } from '../core/journal/month';
import { ISSUE_STATUS_LABELS } from '../core/model';
import { byIssueId, dayName, escapeHTML, eventTarget, icon, icons, inspect, markHTML, notifyError, shortDate, typing, viewRoot } from './today';
import { statusRing } from './structure/render';
import { bindCalendarDrop } from './week';
import { monthPanel } from './monthPanel';
import { bindIssueMenu } from './issueMenu';

function gridMarkup(weeks: string[], days: number, month: string, today: string): string {
  const current = isoWeek(today).monday;
  let html = '<div class="corner"></div>';
  for (let d = 0; d < days; d++) {
    const name = '월화수목금토일'[d];
    const now = today.startsWith(month) && name === dayName(today);
    html += `<div class="wd${now ? ' now' : ''}" data-weekday="${d}" style="--d:${d}">${name}</div>`;
  }
  weeks.forEach((monday, w) => {
    const week = isoWeek(monday).week;
    const range = shortDate(monday) + ' – ' + shortDate(addDays(monday, days - 1));
    html += `<div class="hd${monday === current ? ' now' : ''}" data-week="${monday}" style="--w:${w}" title="${week}주 · ${range}">
      ${week}<span>주</span><span class="rng">${range}</span></div>`;
    for (let d = 0; d < days; d++) {
      const date = addDays(monday, d);
      const label = shortDate(date);
      const classes = (date.startsWith(month) ? '' : ' out') + (date === today ? ' tod' : '') + (d > 4 ? ' we' : '');
      html += `<div class="c${classes}" data-day="${date}" role="group" tabindex="-1" aria-label="${label} ${dayName(date)}요일" style="--w:${w};--d:${d}">
        <button type="button" tabindex="-1" data-day-open aria-label="${label} 일지 열기" aria-keyshortcuts="F2 N" title="일지 열기 · Enter">
          <span class="dn">${+date.slice(8) === 1 && date !== today ? label : +date.slice(8)}</span></button>
        <button type="button" tabindex="-1" data-mini-edit aria-label="${label} 일지 편집" title="일지 편집 · F2">${icon('pen')}</button>
        <button type="button" tabindex="-1" data-issues-day="${date}" aria-label="${label} 이슈 추가" title="이슈 추가 · N">${icon('plus')}</button>
        <span data-count hidden></span><div class="ls"></div></div>`;
    }
  });
  return html;
}

export const renderMonth: Render = (host, ctx, ref) => {
  const view = viewRoot(host);
  const doc = view.ownerDocument;
  const win = doc.defaultView!;
  const controller = new AbortController();
  const { signal } = controller;
  const report = (error: unknown) => { if (!signal.aborted) notifyError(ctx, error); };
  const reference = /^\d{4}-\d{2}$/.test(ref) ? ref + '-01' : ref;
  let month = (isDateKey(reference) ? reference : ctx.today).slice(0, 7);
  let weekends = ctx.data.state('calendarWeekends', true);
  let axis: MonthAxis = ctx.data.state<string>('calendarMonthAxis', 'across') === 'down' ? 'down' : 'across';
  let selected = isDateKey(ref) ? ref : ctx.today;
  let capacity = 1;
  let ready = false;
  let generation = 0;
  const cells = new Map<string, HTMLElement>();
  const journals = new Map<string, string[]>();
  const pending = new Map<string, Promise<void>>();
  const issues = new Map<string, Issue[]>();

  view.classList.add('mi-month');
  view.innerHTML = `<div class="vh"><h1></h1>
    <div class="mi-month-nav">
      <button type="button" class="btn ghost" data-a="prev" aria-label="이전 달" title="이전 달 · PageUp">${icon('back')}</button>
      <button type="button" class="btn" data-a="current" title="오늘 · T">오늘</button>
      <button type="button" class="btn ghost" data-a="next" aria-label="다음 달" title="다음 달 · PageDown">${icon('chev')}</button>
    </div><div class="mi-month-sum"></div><span class="sp"></span>
    <button type="button" class="chip" data-a="wkend">주말</button>
    <div class="seg" role="group" aria-label="요일 방향">
      <button type="button" data-axis="across" title="요일 가로 · V">${icon('top')}요일 가로</button>
      <button type="button" data-axis="down" title="요일 세로 · V">${icon('pl')}요일 세로</button>
    </div></div><div class="mo"><div class="mog"></div></div>`;
  icons(view);
  const grid = view.querySelector<HTMLElement>('.mog')!;
  const weekendButton = view.querySelector<HTMLButtonElement>('[data-a=wkend]')!;
  const summary = view.querySelector<HTMLElement>('.mi-month-sum')!;
  const panel = monthPanel(view, ctx, cells, journals, issues, focusDate, signal);
  bindIssueMenu(grid, ctx, signal, {
    current: () => cells.get(selected)?.querySelector(`button.it[data-iss="${CSS.escape(ctx.selection.issue ?? '')}"]`) ?? null,
    inspect: (_, row) => row.click(),
  });

  function tabs(cell: HTMLElement, active: boolean) {
    for (const button of cell.querySelectorAll('button')) button.tabIndex = active ? 0 : -1;
  }

  function select(date: string) {
    if (selected === date) return;
    const old = cells.get(selected);
    if (old) tabs(old, false);
    selected = date;
    tabs(cells.get(date)!, true);
  }

  function focusDate(date: string) {
    cells.get(date)?.querySelector<HTMLButtonElement>('[data-day-open]')?.focus({ preventScroll: true });
  }

  grid.addEventListener('focusin', event => {
    const date = eventTarget(event, '[data-day]')?.dataset.day;
    if (date) select(date);
  }, { signal });

  function showAxis() {
    grid.className = 'mog ' + axis;
    for (const button of view.querySelectorAll<HTMLElement>('[data-axis]')) {
      const active = button.dataset.axis === axis;
      button.classList.toggle('on', active);
      button.setAttribute('aria-pressed', String(active));
    }
  }

  function changeAxis(next: MonthAxis) {
    if (next === axis) return;
    const animate = !win.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const items = [...cells.values()];
    const before = animate ? items.map(cell => cell.getBoundingClientRect()) : [];
    for (const cell of items) {
      for (const animation of cell.getAnimations()) if (animation.id === 'mi-month-axis') animation.cancel();
    }
    axis = next;
    showAxis();
    panel.position();
    if (animate) {
      const after = items.map(cell => cell.getBoundingClientRect());
      items.forEach((cell, i) => {
        const x = before[i].left - after[i].left;
        const y = before[i].top - after[i].top;
        cell.animate([{ transform: `translate(${x}px,${y}px)`, opacity: .35 }, { transform: 'none', opacity: 1 }],
          { id: 'mi-month-axis', duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' });
      });
    }
    void ctx.data.remember('calendarMonthAxis', axis).catch(report);
  }

  function measure() {
    const first = grid.querySelector<HTMLElement>('.c');
    if (!first) return;
    const list = first.querySelector<HTMLElement>('.ls')!;
    const next = Math.max(1, Math.floor(list.clientHeight / parseFloat(win.getComputedStyle(list).lineHeight)));
    grid.classList.toggle('single', next === 1);
    if (capacity !== next) {
      const smaller = Math.min(capacity, next);
      capacity = next;
      if (ready) cells.forEach((cell, date) => {
        const total = (journals.get(date)?.length ?? 0) + (issues.get(date)?.length ?? 0);
        if (total > smaller) fill(cell, date);
      });
    }
    panel.position();
  }

  const observer = new ResizeObserver(measure);
  grid.parentElement!.addEventListener('scroll', panel.position, { signal });

  function load(date: string, refresh = false) {
    if (!refresh && (journals.has(date) || pending.has(date))) return pending.get(date);
    const path = journalPath(date);
    if (!refresh && ctx.data.tree && ctx.data.tree.kind(path) !== 'file') {
      journals.set(date, []);
      return;
    }
    const read = ctx.data.read(path).then(text => {
      if (signal.aborted || pending.get(date) !== read) return;
      journals.set(date, journalLines(text ?? ''));
      if (!ready) return;
      const cell = cells.get(date);
      if (cell) fill(cell, date);
      updateJournalCount();
      if (panel.date === date) panel.draw();
    }).catch(report).finally(() => {
      if (pending.get(date) === read) pending.delete(date);
    });
    pending.set(date, read);
    return read;
  }

  function draw() {
    const revision = ++generation;
    ready = false;
    const weeks = monthWeeks(month);
    const days = weekends ? 7 : 5;
    view.querySelector('h1')!.textContent = `${+month.slice(0, 4)}년 ${+month.slice(5)}월`;
    weekendButton.classList.toggle('on', weekends);
    weekendButton.setAttribute('aria-pressed', String(weekends));
    observer.disconnect();
    showAxis();
    grid.style.setProperty('--mi-month-weeks', String(weeks.length));
    grid.style.setProperty('--mi-month-days', String(days));
    grid.innerHTML = gridMarkup(weeks, days, month, ctx.today);
    cells.clear();
    for (const cell of grid.querySelectorAll<HTMLElement>('[data-day]')) cells.set(cell.dataset.day!, cell);
    if (!cells.has(selected)) selected = [...cells.keys()].find(date => date.startsWith(month))!;
    tabs(cells.get(selected)!, true);
    if (panel.date) cells.get(panel.date)?.classList.add('open');
    icons(grid);
    // Reuse the last capacity until ResizeObserver measures the new grid before paint.
    observer.observe(grid.querySelector('.c')!);
    indexIssues();
    // Hidden weekends still count towards the month summary.
    const dates = new Set(cells.keys());
    for (const monday of weeks) for (let d = days; d < 7; d++) {
      const date = addDays(monday, d);
      if (date.startsWith(month)) dates.add(date);
    }
    for (const date of journals.keys()) if (!dates.has(date)) journals.delete(date);
    for (const date of pending.keys()) if (!dates.has(date)) pending.delete(date);
    for (const date of dates) load(date);
    let timer: number | undefined;
    const show = () => {
      if (timer !== undefined) win.clearTimeout(timer);
      if (signal.aborted || generation !== revision || ready) return;
      ready = true;
      cells.forEach(fill);
      updateJournalCount();
      panel.draw();
    };
    if (!pending.size) return show();
    timer = win.setTimeout(show, 100);
    void Promise.all(pending.values()).then(show).catch(report);
  }

  function indexIssues() {
    issues.clear();
    let total = 0, done = 0, late = 0;
    for (const issue of ctx.data.issues.values()) {
      if (issue.planned.startsWith(month) || issue.due.startsWith(month)) {
        total++;
        if (issue.status === 'done') done++;
        else if (issue.due && issue.due < ctx.today) late++;
      }
      for (const date of [issue.planned, issue.due]) {
        if (!cells.has(date)) continue;
        const rows = issues.get(date) ?? [];
        rows.push(issue);
        issues.set(date, rows);
        if (issue.planned === issue.due) break;
      }
    }
    for (const rows of issues.values()) rows.sort(byIssueId);
    summary.innerHTML = `<span data-sum="journal"></span><span data-sum="issues">이슈 <b>${total}</b></span>
      <span data-sum="done">완료 <b>${done}</b></span>${late ? `<span data-sum="late">지남 <b>${late}</b></span>` : ''}`;
    if (ready) {
      updateJournalCount();
      cells.forEach(fill);
      panel.draw();
    }
  }

  function updateJournalCount() {
    let count = 0;
    for (const [date, lines] of journals) if (date.startsWith(month) && lines.length) count++;
    summary.querySelector('[data-sum=journal]')!.innerHTML = `일지 <b>${count}일</b>`;
  }

  function issueLine(issue: Issue, date: string) {
    const due = issue.due === date && issue.planned !== date;
    const done = issue.status === 'done';
    const late = due && !done && date < ctx.today;
    const title = escapeHTML(issue.title);
    const tip = `${due ? '납기' : '계획'} · ${escapeHTML(issue.id)} · ${ISSUE_STATUS_LABELS[issue.status]}${late ? ' · 지남' : ''}\n${title}`;
    return `<button type="button" class="it${done ? ' done' : ''}${due ? ' due' : ''}${late ? ' late' : ''}"
      draggable="true" data-iss="${escapeHTML(issue.id)}" title="${tip}" aria-label="${tip}">
      ${due ? icon('flag') : statusRing(issue.status)}<span class="mi-month-title">${markHTML(issue.mark)}${title}</span></button>`;
  }

  function fill(cell: HTMLElement, date: string) {
    const list = cell.querySelector<HTMLElement>('.ls')!;
    const lines = journals.get(date) ?? [];
    const rows = issues.get(date) ?? [];
    if (!lines.length && !rows.length && !list.hasChildNodes()) return;
    const shown = allocate(lines.length, rows.length, capacity);
    const count = cell.querySelector<HTMLElement>('[data-count]')!;
    count.hidden = shown.journal === lines.length;
    count.textContent = count.hidden ? '' : '기록 ' + lines.length;
    const focused = list.contains(doc.activeElement) ? doc.activeElement as HTMLElement : null;
    list.innerHTML = lines.slice(0, shown.journal).map(line => `<div class="jl"><span>${escapeHTML(line)}</span></div>`).join('') +
      rows.slice(0, shown.issues).map(issue => issueLine(issue, date)).join('') +
      (shown.rest ? `<button type="button" data-issues-expand="${date}" aria-label="${shown.rest}개 더 보기">+${shown.rest}</button>` : '');
    icons(list);
    tabs(list, selected === date);
    if (focused) {
      const selector = focused.dataset.iss ? `[data-iss="${CSS.escape(focused.dataset.iss)}"]` : '[data-issues-expand]';
      (list.querySelector<HTMLElement>(selector) ?? cell.querySelector<HTMLElement>('[data-day-open]')!).focus({ preventScroll: true });
    }
  }

  async function changeCalendar(next: string, showWeekends: boolean, trigger?: HTMLElement, today = false) {
    const moving = next !== month;
    const hide = panel.date && (moving || (!showWeekends && cells.get(panel.date)?.classList.contains('we')));
    if ((hide && !await panel.close(false)) || signal.aborted) return;
    if (showWeekends !== weekends) {
      weekends = showWeekends;
      void ctx.data.remember('calendarWeekends', weekends).catch(report);
    }
    if (today) selected = ctx.today;
    else if (moving) {
      const last = addDays(next + '-01', 31).slice(0, 7) + '-01';
      selected = next + '-' + selected.slice(8);
      if (!isDateKey(selected)) selected = addDays(last, -1);
    }
    month = next;
    if (!weekends && '토일'.includes(dayName(selected))) {
      const friday = addDays(isoWeek(selected).monday, 4);
      selected = friday.startsWith(month) ? friday : addDays(friday, 3);
    }
    draw();
    if (trigger) trigger.focus({ preventScroll: true });
    else focusDate(selected);
  }

  function navigate(direction: string, trigger?: HTMLElement) {
    const next = direction === 'current' ? ctx.today.slice(0, 7)
      : addDays(month + '-01', direction === 'prev' ? -1 : 31).slice(0, 7);
    void changeCalendar(next, weekends, trigger, direction === 'current').catch(report);
  }

  const openDay = (date: string) => ctx.open(date === ctx.today ? 'today' : 'day', date === ctx.today ? undefined : date);
  view.addEventListener('mousedown', event => {
    if (eventTarget(event, '[data-axis]') && grid.contains(doc.activeElement)) event.preventDefault();
  }, { signal });
  view.addEventListener('click', event => {
    const axisButton = eventTarget(event, '[data-axis]');
    if (axisButton) { changeAxis(axisButton.dataset.axis as MonthAxis); return; }
    const nav = eventTarget(event, '.vh [data-a]');
    if (nav === weekendButton) { void changeCalendar(month, !weekends, nav).catch(report); return; }
    if (nav) { navigate(nav.dataset.a!, nav); return; }
    const date = eventTarget(event, '.mog [data-day]')?.dataset.day;
    if (!date) return;
    select(date);
    const id = eventTarget(event, 'button.it')?.dataset.iss;
    if (id) {
      const issue = ctx.data.issues.get(id);
      if (issue) void panel.close(false).then(ok => { if (ok && !signal.aborted) inspect(ctx, issue); }).catch(report);
    } else if (eventTarget(event, '[data-mini-edit]')) panel.open(date, 'edit');
    else if (eventTarget(event, '[data-issues-day]')) panel.open(date, 'add');
    else if (eventTarget(event, '[data-issues-expand]') || view.clientWidth <= 640) panel.open(date, 'view');
    else void openDay(date);
  }, { signal });

  // Obsidian's rename command can run before window listeners.
  const app = (win as Window & { app?: App }).app;
  if (app) {
    const scope = new Scope(app.scope);
    let pushed = false;
    scope.register([], 'F2', event => {
      const cell = eventTarget(event, '[data-day]');
      if (!cell || !grid.contains(cell)) return;
      if (!typing(event)) panel.open(cell.dataset.day!, 'edit');
      return false;
    });
    const pop = () => {
      if (pushed) app.keymap.popScope(scope);
      pushed = false;
    };
    grid.addEventListener('focusin', () => queueMicrotask(() => {
      if (!signal.aborted && !pushed && grid.contains(doc.activeElement)) {
        app.keymap.pushScope(scope);
        pushed = true;
      }
    }), { signal });
    grid.addEventListener('focusout', pop, { signal });
    signal.addEventListener('abort', pop, { once: true });
  }
  const root = view.closest('.mi-root');
  win.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey ||
        !(event.target instanceof Node && (view.contains(event.target) || event.target === root)) ||
        !(view.contains(doc.activeElement) || doc.activeElement === root)) return;
    const cell = eventTarget(event, '.mog [data-day]');
    if (typing(event) || eventTarget(event, '[data-ribbon-mini], [data-inline-editor]')) {
      if (cell && event.key === 'F2') event.stopPropagation();
      return;
    }
    const date = cell?.dataset.day ?? panel.date ?? selected;
    if (event.code === 'KeyV') changeAxis(axis === 'across' ? 'down' : 'across');
    else if (event.code === 'KeyT') navigate('current');
    else if (event.key === 'PageUp' || event.key === 'PageDown') {
      navigate(event.key === 'PageUp' ? 'prev' : 'next', eventTarget(event, '.vh button') ?? undefined);
    } else if (event.code === 'KeyN') panel.open(date, 'add');
    else if (event.key === 'F2' && (cell || event.target === view.querySelector('[data-day-panel]')) && !event.shiftKey) panel.open(date, 'edit');
    else if (event.key === 'Escape' && panel.date && !eventTarget(event, '[data-day-panel]')) void panel.close().catch(report);
    else if (cell && event.key.startsWith('Arrow')) {
      const target = step(date, event.key, axis);
      const next = cells.get(target);
      if (next && (cell.style.getPropertyValue('--w') === next.style.getPropertyValue('--w') ||
          cell.style.getPropertyValue('--d') === next.style.getPropertyValue('--d'))) {
        focusDate(target);
        next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }, { capture: true, signal });

  const unsubscribe = ctx.data.subscribe(path => {
    if (!path || path.startsWith('MI/이슈/')) indexIssues();
    else if (path.startsWith('MI/일지/')) {
      const date = path.slice(-13, -3);
      if ((journals.has(date) || pending.has(date) || cells.has(date)) && journalPath(date) === path) void load(date, true);
    }
  });
  bindCalendarDrop(view, ctx, signal, indexIssues, panel.flush);
  draw();
  return () => {
    controller.abort();
    observer.disconnect();
    unsubscribe();
    view.classList.remove('mi-month');
  };
};
