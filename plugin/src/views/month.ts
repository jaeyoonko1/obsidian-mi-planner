import { Scope, type App } from 'obsidian';
import type { Issue } from '../contract';
import { addDays, isoWeek } from '../core/dates';
import { journalPath } from '../core/journal/link';
import { allocate, journalPreview, monthWeeks, step, type MonthAxis } from '../core/journal/month';
import { segment, physicalLines } from '../core/markdown/blocks';
import { isExcelBlock } from '../core/markdown/excelBlock';
import { plainText } from '../core/markdown/inline';
import { parseLine } from '../core/markdown/lines';
import { separateFrontmatter } from '../core/markdown/serialize';
import { ISSUE_STATUS_LABELS } from '../core/model';
import { byIssueId, dayName, escapeHTML, eventTarget, icon, icons, inspect, shortDate, typing } from './today';
import { ring } from '../ui/ring';
import { issueTone } from '../ui/tones';
import { M, motionOff, play } from '../ui/spring';
import { bindCalendarDrop } from './week';
import type { JournalMonth, JournalMonthOptions } from './journalContract';
import { monthPanel } from './monthPanel';
import { bindIssueMenu } from './issueMenu';

function cellPreview(source: string) {
  const lines: { text: string; link: string }[] = [];
  const linked = new Set<string>();
  for (const block of segment(separateFrontmatter(source).body).blocks) {
    if (lines.length === 3 && block.kind !== 'list') continue;
    if (block.kind === 'table' || isExcelBlock(block)) {
      const text = journalPreview(block.src).first;
      if (text) lines.push({ text, link: '' });
      continue;
    }
    for (const { src } of physicalLines(block.src)) {
      const line = parseLine(src);
      const link = block.kind === 'list' ? line.link : '';
      if (link) linked.add(link);
      if (lines.length === 3) continue;
      const text = plainText(line.text).trim() || link;
      if (text) lines.push({ text, link });
    }
  }
  return { first: lines[0]?.text ?? '', lines, linked };
}

function gridMarkup(weeks: string[], days: number, month: string, today: string): string {
  const current = isoWeek(today).monday;
  let html = '';
  for (let d = 0; d < days; d++) {
    const name = '월화수목금토일'[d];
    const now = name === dayName(today);
    html += `<div class="wd${now ? ' now' : ''}" data-weekday="${d}" style="--d:${d}">${name}</div>`;
  }
  weeks.forEach((monday, w) => {
    const week = isoWeek(monday).week;
    const range = shortDate(monday) + ' – ' + shortDate(addDays(monday, 6));
    html += `<div class="hd${monday === current ? ' now' : ''}" data-week="${monday}" style="--w:${w}" title="${week}주 · ${range}">
      ${range}</div>`;
    for (let d = 0; d < days; d++) {
      const date = addDays(monday, d);
      const label = shortDate(date);
      const classes = (date.startsWith(month) ? '' : ' out') + (date === today ? ' tod' : '') + (date < today ? ' past' : '');
      html += `<div class="c${classes}" data-day="${date}" role="group" tabindex="-1" aria-label="${label} ${dayName(date)}요일" style="--w:${w};--d:${d}">
        <button type="button" tabindex="-1" data-day-open aria-label="${label} 일지 열기" aria-keyshortcuts="F2 N" title="${d === 0 ? week + '주 · ' : ''}일지 열기 · Enter">
          <span class="dn">${+date.slice(8) === 1 && date !== today ? +date.slice(5, 7) + '월 1일' : +date.slice(8)}</span></button>
        <button type="button" tabindex="-1" data-mini-edit aria-label="${label} 일지 편집" title="일지 편집 · F2">${icon('pen')}</button>
        <button type="button" tabindex="-1" data-issues-day="${date}" aria-label="${label} 이슈 추가" title="이슈 추가 · N">${icon('plus')}</button>
        <div class="ls"></div></div>`;
    }
  });
  return html;
}

export function mountMonth(options: JournalMonthOptions): JournalMonth {
  const { host, tools, view, ctx, signal, report, navigate } = options;
  const doc = host.ownerDocument;
  const win = doc.defaultView!;
  let month = options.date.slice(0, 7);
  let today = ctx.today;
  let weekends = ctx.data.state('calendarWeekends', true);
  let axis: MonthAxis = ctx.data.state<string>('calendarMonthAxis', 'across') === 'down' ? 'down' : 'across';
  let selected = options.date;
  let capacity = 2;
  let ready = false;
  let generation = 0;
  const cells = new Map<string, HTMLElement>();
  const journals = new Map<string, ReturnType<typeof cellPreview>>();
  const pending = new Map<string, Promise<void>>();
  const issues = new Map<string, Issue[]>();

  host.classList.add('mi-month');
  host.innerHTML = '<div class="mo"><div class="mog"></div></div>';
  tools.innerHTML = `<button type="button" data-axis aria-keyshortcuts="V" aria-label="요일 가로·세로 바꾸기" title="요일 가로·세로 바꾸기 · V">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M8 3 4 7l4 4M4 7h16m-4 14 4-4-4-4M20 17H4"/></svg></button>`;
  const grid = host.querySelector<HTMLElement>('.mog')!;
  const axisButton = tools.querySelector<HTMLButtonElement>('[data-axis]')!;
  let issueSummary = '';
  const painted = new WeakMap<HTMLElement, string>();
  const panel = monthPanel(options, cells, journals, issues, focusDate, select);
  bindIssueMenu(grid, ctx, signal, {
    beforeWrite: panel.flush,
    current: () => cells.get(selected)?.querySelector(`button.it[data-iss="${CSS.escape(ctx.selection.issue ?? '')}"]`) ?? null,
    inspect: (_, row) => row.click(),
  });

  function tabs(cell: HTMLElement, active: boolean) {
    for (const button of cell.querySelectorAll('button')) button.tabIndex = active ? 0 : -1;
  }

  function select(date: string, notify = true) {
    if (selected === date) return;
    const old = cells.get(selected);
    if (old) tabs(old, false);
    selected = date;
    tabs(cells.get(date)!, true);
    if (notify) options.select(date);
  }

  function focusDate(date: string) {
    cells.get(date)?.querySelector<HTMLButtonElement>('[data-day-open]')?.focus({ preventScroll: true });
  }

  grid.addEventListener('focusin', event => {
    const date = eventTarget(event, '[data-day]')?.dataset.day;
    if (date && !panel.date) select(date);
  }, { signal });

  function showAxis() {
    grid.className = 'mog ' + axis;
    axisButton.dataset.axis = axis;
    axisButton.setAttribute('aria-pressed', String(axis === 'down'));
  }

  function changeAxis() {
    const items = cells.size <= 42 && !motionOff(grid) ? [...cells.values()] : [];
    const before = items.map(cell => cell.getBoundingClientRect());
    const moves = items.flatMap(cell => cell.getAnimations()).filter(a => a.id === 'mi-month-axis');
    for (const animation of moves) animation.cancel();
    axis = axis === 'across' ? 'down' : 'across';
    showAxis();
    measure();
    const after = items.map(cell => cell.getBoundingClientRect());
    items.forEach((cell, i) => {
      const x = before[i].left - after[i].left;
      const y = before[i].top - after[i].top;
      play(cell, [{ transform: `translate(${x}px,${y}px)`, opacity: .35 }, { transform: 'none', opacity: 1 }], M.move, 'mi-month-axis');
    });
    void ctx.data.remember('calendarMonthAxis', axis).catch(report);
  }

  function measure() {
    const first = grid.querySelector<HTMLElement>('.c');
    if (!first || !first.clientHeight) return;
    const list = first.querySelector<HTMLElement>('.ls')!;
    const fit = Math.floor(list.clientHeight / parseFloat(win.getComputedStyle(list).lineHeight));
    const next = Math.max(2, Math.min(axis === 'down' ? 3 : 10, fit));
    if (capacity !== next) {
      capacity = next;
      if (ready) cells.forEach(fill);
    }
    panel.position();
  }

  const observer = new ResizeObserver(measure);
  grid.parentElement!.addEventListener('scroll', panel.position, { signal });

  function load(date: string, refresh = false) {
    if (!refresh && (journals.has(date) || pending.has(date))) return pending.get(date);
    const path = journalPath(date);
    if (!refresh && ctx.data.tree && ctx.data.tree.kind(path) !== 'file') {
      journals.set(date, cellPreview(''));
      return;
    }
    const read = ctx.data.read(path).then(text => {
      if (signal.aborted || pending.get(date) !== read) return;
      journals.set(date, cellPreview(text ?? ''));
      if (!ready) return;
      const cell = cells.get(date);
      if (cell) fill(cell, date);
      updateTitle();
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
    today = ctx.today;
    observer.disconnect();
    showAxis();
    grid.style.setProperty('--mi-month-weeks', String(weeks.length));
    grid.style.setProperty('--mi-month-days', String(days));
    grid.innerHTML = gridMarkup(weeks, days, month, ctx.today);
    cells.clear();
    for (const cell of grid.querySelectorAll<HTMLElement>('[data-day]')) cells.set(cell.dataset.day!, cell);
    const previous = selected;
    selected = visibleDate(selected);
    tabs(cells.get(selected)!, true);
    if (previous !== selected && view.dataset.view === 'month') options.select(selected);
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
      updateTitle();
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
    for (const rows of issues.values()) rows.sort((a, b) =>
      Number(a.status === 'done') - Number(b.status === 'done') || byIssueId(a, b));
    issueSummary = `이슈 ${total} · 완료 ${done} · 지남 ${late}`;
    if (ready) {
      updateTitle();
      cells.forEach(fill);
      panel.draw();
    }
  }

  function summary() {
    let count = 0;
    for (const [date, entry] of journals) if (date.startsWith(month) && (entry.first || entry.linked.size)) count++;
    return `일지 ${count}일 · ${issueSummary}`;
  }

  function updateTitle() {
    const title = view.querySelector<HTMLElement>('.jr-head h1');
    if (title && view.dataset.view === 'month') title.title = summary();
  }

  function issueLine(issue: Issue, date: string) {
    const due = issue.due === date && issue.planned !== date;
    const done = issue.status === 'done';
    const late = !done && issue.due && issue.due < today;
    const title = escapeHTML(issue.title);
    const mark = issue.mark === 'urgent' ? ' · 긴급' : issue.mark === 'star' ? ' · 중요' : '';
    const tip = `${due ? '마감 · 납기' : '계획'} · ${escapeHTML(issue.id)} · ${ISSUE_STATUS_LABELS[issue.status]}${mark}${late ? ' · 지남' : ''}\n${title}`;
    const flag = !done && (due || late) ? icon('flag') : '';
    return `<button type="button" class="it${done ? ' done' : ''}${due ? ' due' : ''}${late ? ' late' : ''}"
      draggable="true" data-iss="${escapeHTML(issue.id)}" title="${tip}" aria-label="${tip}">
      ${ring(issue.status, issueTone(ctx.data, issue))}<span class="mi-month-title">${title}</span>${flag}</button>`;
  }

  function fill(cell: HTMLElement, date: string) {
    const list = cell.querySelector<HTMLElement>('.ls')!;
    const lines = journals.get(date)?.lines ?? [];
    const rows = [...(issues.get(date) ?? [])];
    if (!lines.length && !rows.length && !list.hasChildNodes()) return;
    // A link already on this day takes its interactive row into the preview.
    const preview: string[] = [];
    for (const line of lines) {
      const index = line.link ? rows.findIndex(issue => issue.id === line.link) : -1;
      if (preview.length && preview.length + rows.length >= capacity && index < 0) break;
      if (index >= 0) preview.push(issueLine(rows.splice(index, 1)[0], date));
      else preview.push(`<div class="jl"><span>${escapeHTML(line.text)}</span></div>`);
      if (preview.length >= capacity - 1 && preview.length + rows.length > capacity) break;
    }
    const shown = allocate(Number(!!preview.length), rows.length, capacity - Math.max(0, preview.length - 1));
    const markup = preview.join('') +
      rows.slice(0, shown.issues).map(issue => issueLine(issue, date)).join('') +
      (shown.rest ? `<button type="button" data-issues-expand="${date}" aria-label="${shown.rest}개 더 보기">${shown.rest}개 더</button>` : '');
    if (painted.get(list) === markup) return;
    painted.set(list, markup);
    const focused = list.contains(doc.activeElement) ? doc.activeElement as HTMLElement : null;
    list.innerHTML = markup;
    if (list.querySelector('[data-cal-icon]')) icons(list);
    tabs(list, selected === date);
    if (focused) {
      const selector = focused.dataset.iss ? `[data-iss="${CSS.escape(focused.dataset.iss)}"]` : '[data-issues-expand]';
      (list.querySelector<HTMLElement>(selector) ?? cell.querySelector<HTMLElement>('[data-day-open]')!).focus({ preventScroll: true });
    }
  }

  function visibleDate(date: string) {
    if (weekends || !'토일'.includes(dayName(date))) return date;
    const friday = addDays(isoWeek(date).monday, 4);
    const monday = addDays(friday, 3);
    return !friday.startsWith(month) && monday.startsWith(month) ? monday : friday;
  }

  async function show(date: string, next = date.slice(0, 7)) {
    if (panel.date && (next !== month || panel.date !== date) && !await panel.close(false)) {
      throw new Error('날짜 창에서 이슈 편집을 마친 뒤 다시 이동하세요.');
    }
    if (signal.aborted) return;
    if (!cells.size || next !== month || today !== ctx.today) {
      weekends = ctx.data.state('calendarWeekends', true);
      month = next;
      selected = date;
      draw();
    } else {
      const visible = visibleDate(date);
      select(visible, false);
      if (ready) { cells.forEach(fill); panel.draw(); }
      if (visible !== date) options.select(visible);
    }
  }

  async function refreshWeekends() {
    const next = ctx.data.state('calendarWeekends', true);
    if (next === weekends) return;
    if (!next && panel.date && '토일'.includes(dayName(panel.date)) && !await panel.close(false)) {
      throw new Error('날짜 창에서 이슈 편집을 마친 뒤 다시 시도하세요.');
    }
    if (signal.aborted) return;
    const focused = grid.contains(doc.activeElement);
    weekends = next;
    draw();
    if (focused) focusDate(selected);
  }

  axisButton.addEventListener('mousedown', event => {
    if (grid.contains(doc.activeElement)) event.preventDefault();
  }, { signal });
  axisButton.addEventListener('click', changeAxis, { signal });
  grid.addEventListener('click', event => {
    const date = eventTarget(event, '[data-day]')?.dataset.day;
    if (!date) return;
    const id = eventTarget(event, 'button.it')?.dataset.iss;
    if (id) {
      const issue = ctx.data.issues.get(id);
      if (issue) void panel.close(false).then(ok => { if (ok && !signal.aborted) inspect(ctx, issue); }).catch(report);
    } else if (eventTarget(event, '[data-issues-day]')) panel.open(date, 'add');
    else if (eventTarget(event, '[data-mini-edit]')) panel.open(date, 'edit');
    else if (event.detail === 2) panel.expand(date);
    else panel.open(date, 'edit');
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
    if (view.dataset.view !== 'month' || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey ||
        !(event.target instanceof Node && (view.contains(event.target) || event.target === root)) ||
        eventTarget(event, '.jr-list, .jr-list-head') ||
        !(view.contains(doc.activeElement) || doc.activeElement === root)) return;
    const cell = eventTarget(event, '.mog [data-day]');
    if (typing(event) || eventTarget(event, '.jr-editor, .jr-tools, [data-inline-editor]')) {
      if (cell && event.key === 'F2') event.stopPropagation();
      return;
    }
    const date = cell?.dataset.day ?? panel.date ?? selected;
    if (event.key === 'Enter' && cell && eventTarget(event, '[data-day-open]')) panel.expand(date);
    else if (event.code === 'KeyV') changeAxis();
    else if (event.code === 'KeyT') navigate('today');
    else if (event.key === 'PageUp' || event.key === 'PageDown') {
      navigate(event.key === 'PageUp' ? 'prev' : 'next');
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
    if (!cells.size) return;
    if (!path || path.startsWith('MI/이슈/')) indexIssues();
    else if (path.startsWith('MI/일지/')) {
      const date = path.slice(-13, -3);
      if ((journals.has(date) || pending.has(date) || cells.has(date)) && journalPath(date) === path) void load(date, true);
    }
  });
  bindCalendarDrop(host, ctx, signal, indexIssues, panel.flush);
  signal.addEventListener('abort', () => {
    observer.disconnect();
    unsubscribe();
  }, { once: true });
  if (view.dataset.view === 'month') draw();
  return {
    get displayedMonth() { return month; },
    show,
    focus: () => focusDate(selected),
    weekends: refreshWeekends,
    summary,
    flush: panel.flush,
    close: () => panel.close().catch(error => { report(error); return false; }),
  };
}
