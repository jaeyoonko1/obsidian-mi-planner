import { caretRange, caretRect, collapseAt, focusedRow } from '../editor/selection';
import type { Context, Issue } from '../contract';
import { addDays, isDateKey, isoWeek } from '../core/dates';
import { journalPath } from '../core/journal/link';
import { formatJournalRef, parseJournalRef, type JournalPlace } from '../core/journal/view';
import { JournalSaveFailure } from '../editor/conflictNotice';
import { editorBookmark, flushEditor, focusStart, mountEditor } from '../editor/LineEditor';
import { previewStart } from '../editor/newNoteFocus';
import { inputWaiting, journalInput } from '../editor/lineEditor/journalInput';
import { workspaceBlocked } from '../editor/keys';
import { drawDayTasks, journalRecord, stopDayTasks } from './journalDayTasks';
import { selectWeekColumn } from './journalMotion';
import type { JournalBar } from './journalContract';
import { dayName, eventTarget } from './today';

export function journalPlace(ref: string, today: string, kind: 'today' | 'week' | 'month' = 'today'): JournalPlace {
  const place = parseJournalRef(ref);
  if (place && formatJournalRef(place) === ref) return place;
  const date = kind === 'month' && /^\d{4}-\d{2}$/.test(ref) ? ref + '-01' : ref;
  return { view: kind === 'today' ? 'day' : kind, date: isDateKey(date) ? date : today };
}

export function restoredJournal(type: string, ref: string, today: string): string | undefined {
  if (type !== 'mi-week' && type !== 'mi-month') return;
  return formatJournalRef(journalPlace(ref, today, type === 'mi-week' ? 'week' : 'month'));
}

export function shiftJournal({ view, date }: JournalPlace, direction: -1 | 1, displayedMonth = date.slice(0, 7)): string {
  if (view !== 'month') return addDays(date, direction * (view === 'week' ? 7 : 1));
  const first = displayedMonth + '-01';
  const month = addDays(first, direction === 1 ? 31 : -1).slice(0, 7);
  const target = month + date.slice(7);
  if (isDateKey(target)) return target;
  return addDays(addDays(month + '-01', 31).slice(0, 7) + '-01', -1);
}

export function journalTitle({ view, date }: JournalPlace): string {
  const md = (key: string) => `${+key.slice(5, 7)}월 ${+key.slice(8)}일`;
  if (view === 'day') return `${md(date)} ${dayName(date)}요일`;
  if (view === 'month') return `${+date.slice(5, 7)}월 ${date.slice(0, 4)}년`;
  const { monday, sunday } = isoWeek(date);
  return md(monday) + ' – ' + (monday.slice(5, 7) === sunday.slice(5, 7) ? +sunday.slice(8) + '일' : md(sunday));
}

export async function pastDates(dates: Iterable<string>, date: string, hasText: (key: string) => Promise<boolean>) {
  const past: string[] = [];
  for (const key of [...dates].filter(key => key < date).sort().reverse()) {
    if (await hasText(key)) past.push(key);
    if (past.length === 3) break;
  }
  return past;
}

interface Day {
  section: HTMLElement;
  editor: HTMLElement;
  ribbon: HTMLElement;
  tasks: HTMLElement;
  ready: Promise<void>;
  cleanup?: () => void;
  bookmark?: () => void;
}

export function mountJournalDays(options: {
  host: HTMLElement; tools: HTMLElement; strip: HTMLElement; ctx: Context; signal: AbortSignal;
  scope(): [string, boolean]; select(date: string): void; report(error: unknown): void;
}) {
  const { host, tools, strip, ctx, signal, select, report } = options;
  const doc = host.ownerDocument;
  const mounted = new Map<string, Day>();
  const records = new Map<string, Promise<ReturnType<typeof journalRecord>>>();
  let active = '';
  let current: JournalPlace;
  let generation = 0;
  let refreshVersion = 0;

  function record(date: string) {
    const path = ctx.data.journals.get(date);
    if (!path) return Promise.resolve(journalRecord(null));
    if (!records.has(date)) records.set(date, ctx.data.read(path).then(journalRecord));
    return records.get(date)!;
  }

  function activate(date: string) {
    active = date;
    for (const [key, day] of mounted) day.ribbon.hidden = key !== date;
  }
  function remember() {
    const day = mounted.get(active);
    const root = day?.editor.querySelector<HTMLElement>('.le');
    if (day && root) day.bookmark = editorBookmark(root) ?? day.bookmark;
  }
  function choose(date: string) {
    if (current.view !== 'week' || current.date === date) return;
    current = { ...current, date };
    selectWeekColumn(host, date);
    select(date);
  }
  host.addEventListener('focusout', remember, { signal });
  function edgeLine(editor: Element, first: boolean) {
    let row = first ? editor.firstElementChild : editor.lastElementChild;
    while (row) {
      const line = row.matches('.le-l') && row.querySelector<HTMLElement>(':scope > .le-t');
      if (line && line.getClientRects().length) return line;
      row = first ? row.nextElementSibling : row.previousElementSibling;
    }
  }
  // LineEditor handles movement within a day first. Cross only from an outer visual line.
  host.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.altKey || event.ctrlKey ||
        event.metaKey || event.shiftKey || current.view !== 'week' || !['ArrowUp','ArrowDown'].includes(event.key)) return;
    const root = eventTarget(event,'.le');
    if (!root || event.target !== root || root !== doc.activeElement || getComputedStyle(host).flexDirection !== 'column') return;
    const range = caretRange(root);
    const up = event.key === 'ArrowUp';
    const line = edgeLine(root,up);
    if (!range?.collapsed || !line?.contains(range.startContainer)) return;
    const box = caretRect(range), rect = line.getBoundingClientRect();
    if ((up ? box.top-rect.top : rect.bottom-box.bottom) >= parseFloat(getComputedStyle(line).lineHeight)*.8) return;
    const date = root.closest<HTMLElement>('.jr-day')?.dataset.day;
    if (!date || date !== current.date) return;
    const next = mounted.get(addDays(date,up ? -1 : 1));
    const editor = next?.editor.querySelector<HTMLElement>('.le');
    const target = editor && edgeLine(editor,!up);
    if (!editor || !target) return;
    event.preventDefault();
    event.stopPropagation();
    editor.focus({preventScroll:true});
    if (doc.activeElement !== editor) return;
    collapseAt(target,up);
    target.scrollIntoView({block:'nearest'});
  }, {signal});
  host.addEventListener('focusin', event => {
    const date = eventTarget(event, '.jr-day')?.dataset.day;
    if (!date || !eventTarget(event, '.jr-editor')) return;
    activate(date);
    // Let Chromium place the caret before changing the column width on a pointer click.
    if (!host.matches(':active')) choose(date);
  }, { signal });
  host.addEventListener('click', event => {
    const section = eventTarget(event, '.jr-day');
    if (!section || eventTarget(event, 'button, input, a, .jr-day-tasks')) return;
    choose(section.dataset.day!);
    if (eventTarget(event, '.le, .le-l, [contenteditable], .ftb, .le-link-popup')) return;
    focusEnd(section);
  }, { signal });

  function focusEnd(section: HTMLElement) {
    const root = section.querySelector<HTMLElement>('.le');
    if (!root) return;
    const first = root.querySelector<HTMLButtonElement>('[data-editor=first]');
    if (first) return first.click();
    // Route the padding below a short editor through LineEditor's own end-of-page handler.
    root.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true,
      clientY: root.getBoundingClientRect().bottom + 1 }));
  }

  function remove(date: string, day: Day) {
    stopDayTasks(day.tasks);
    mounted.delete(date);
    day.cleanup?.();
    day.section.remove();
    day.ribbon.remove();
  }
  signal.addEventListener('abort', () => mounted.forEach((day, date) => remove(date, day)), { once: true });

  function create(date: string): Day {
    const section = doc.createElement('section');
    section.className = 'jr-day';
    section.dataset.day = date;
    section.innerHTML = `<div class="jr-day-head"><button type="button" data-jr-open="${date}"></button></div>
      <div class="jr-day-body"><div class="jr-editor"></div><div class="jr-day-tasks" hidden></div></div>`;
    const next = [...host.children].find(node => (node as HTMLElement).dataset.day! > date);
    host.insertBefore(section, next ?? null);
    const editor = section.querySelector<HTMLElement>('.jr-editor')!;
    const tasks = section.querySelector<HTMLElement>('.jr-day-tasks')!;
    const ribbon = tools.appendChild(doc.createElement('div'));
    ribbon.hidden = true;
    const bar: JournalBar = {
      host: ribbon,
      activate(el) {
        if (mounted.get(date)?.section !== section || section.hidden) return;
        el.hidden = false;
        if (section.contains(doc.activeElement)) activate(date);
      },
    };
    const path = ctx.data.journals.get(date) ?? journalPath(date);
    const ready = mountEditor(editor, ctx, path, ctx, undefined, bar).then(cleanup => {
      const day = mounted.get(date);
      if (day?.section === section) day.cleanup = cleanup;
      else cleanup();
    });
    const day = { section, editor, ribbon, tasks, ready };
    mounted.set(date, day);
    void ready.catch(error => {
      if (mounted.get(date) !== day) return;
      remove(date, day);
      report(error);
    });
    return day;
  }

  function placeDay(date: string, row: number) {
    const day = mounted.get(date) ?? create(date);
    const { section } = day;
    section.hidden = false;
    section.classList.toggle('selected', date === current.date);
    section.classList.toggle('first-past', row === 1 && date !== current.date);
    section.classList.toggle('weekend', '토일'.includes(dayName(date)));
    section.style.setProperty('--jr-row', String(row));
    const button = section.querySelector<HTMLElement>('[data-jr-open]')!;
    const label = journalTitle({ view: 'day', date });
    button.ariaLabel = label + ' 일지 열기';
    if (current.view === 'day') {
      button.textContent = label;
      if (current.date === ctx.today && date === addDays(ctx.today, -1)) {
        button.appendChild(doc.createElement('span')).textContent = '어제';
      }
    } else {
      button.innerHTML = `<b>${+date.slice(8)}</b><span>${dayName(date)}</span>`;
    }
    return day;
  }

  function drawStrip() {
    const { date } = current;
    const { monday } = isoWeek(date);
    const thumb = strip.querySelector<HTMLElement>('i')!;
    const buttons = strip.querySelectorAll<HTMLButtonElement>('button');
    for (let i = 0; i < 7; i++) {
      const key = addDays(monday, i);
      const button = buttons[i] ?? strip.appendChild(doc.createElement('button'));
      if (button.dataset.jrOpen !== key) {
        button.type = 'button';
        button.dataset.jrOpen = key;
        button.dataset.day = key;
        button.ariaLabel = journalTitle({ view: 'day', date: key });
        button.innerHTML = `<small>${dayName(key)}</small><b>${+key.slice(8)}</b><i></i>`;
      }
      button.ariaPressed = String(key === date);
      button.classList.toggle('now', key === ctx.today);
      if (key === date) thumb.style.transform = `translateX(calc(var(--jr-u) * ${i * 40}))`;
      void record(key).then(info => {
        if (!signal.aborted && button.dataset.jrOpen === key) button.classList.toggle('written', info.hasText);
      }).catch(report);
    }
  }

  function refresh() {
    if (!current || current.view === 'month') return;
    const version = ++refreshVersion;
    if (current.view === 'day') drawStrip();
    const byDay = new Map<string, Issue[]>();
    if (current.view === 'week') {
      for (const issue of ctx.data.issues.values()) {
        if (!mounted.has(issue.planned)) continue;
        const group = byDay.get(issue.planned) ?? [];
        group.push(issue);
        byDay.set(issue.planned, group);
      }
    }
    for (const [date, day] of mounted) {
      if (day.section.hidden) continue;
      day.section.classList.toggle('now', date === ctx.today);
      day.section.classList.toggle('past', date < ctx.today);
      if (current.view !== 'week') continue;
      void record(date).then(info => {
        if (version !== refreshVersion || mounted.get(date) !== day || current.view !== 'week') return;
        drawDayTasks(day.tasks, ctx, date, info.linked, byDay.get(date) ?? [], ...options.scope());
        day.section.classList.toggle('empty-day', !info.hasText && day.tasks.hidden);
      }).catch(report);
    }
  }

  function show(place: JournalPlace, restore = true) {
    const request = ++generation;
    current = place;
    records.clear();
    const { view, date } = place;
    if (view !== 'week') for (const day of mounted.values()) stopDayTasks(day.tasks);
    if (view === 'month') return false;
    host.dataset.layout = view;
    const { monday, sunday } = isoWeek(date);
    const weekends = ctx.data.state('calendarWeekends', true);
    host.classList.toggle('jr-seven', view === 'week' && weekends);
    const dates = view === 'day' ? [date] : Array.from({ length: weekends ? 7 : 5 }, (_, i) => addDays(monday, i));
    for (const [key, day] of mounted) {
      day.section.hidden = !dates.includes(key);
      if (day.section.hidden) stopDayTasks(day.tasks);
      if (view === 'week' && (key < monday || key > sunday)) remove(key, day);
    }
    const selected = placeDay(date, 1);
    for (const key of dates) if (key !== date) placeDay(key, 1);
    if (view === 'day') {
      void pastDates(ctx.data.journals.keys(), date, async key =>
        request === generation && !signal.aborted && (await record(key)).hasText
      ).then(past => {
        if (request !== generation || signal.aborted) return;
        past.forEach((key, i) => placeDay(key, i + 1));
        for (const [key, day] of mounted) {
          if (day.section.hidden && (key < monday || key > sunday)) remove(key, day);
        }
      }).catch(report);
    }
    activate(date);
    refresh();
    host.scrollTop = 0;
    if (view === 'week' && getComputedStyle(host).flexDirection !== 'column') {
      if (date <= addDays(monday, 4)) host.scrollLeft = 0;
      else selected.section.scrollIntoView({ block:'nearest', inline:'nearest' });
    } else if (view === 'week') {
      const scroll = () => {
        if (request !== generation || signal.aborted || current.date !== date) return;
        host.scrollTop = selected.section.offsetTop - host.offsetTop;
      };
      scroll();
      void Promise.allSettled(dates.map(key => mounted.get(key)!.ready)).then(scroll);
    }
    if (held()) return true;
    if (restore && selected.bookmark && !workspaceBlocked(doc) &&
        (doc.activeElement === doc.body || host.closest('.mi-root')?.contains(doc.activeElement))) {
      selected.editor.querySelector<HTMLElement>('.le')?.focus({ preventScroll: true });
      selected.bookmark();
      return true;
    }
    return false;
  }

  const off = ctx.data.subscribe(path => {
    if (!path) records.clear();
    else if (path.startsWith('MI/일지/')) records.delete(path.slice(-13, -3));
    else if (!path.startsWith('MI/이슈/') || current?.view !== 'week') return;
    refresh();
  });
  signal.addEventListener('abort', off, { once: true });

  async function flush() {
    remember();
    const saved = await Promise.all([...mounted].map(async ([date,day]) => {
      await day.ready;
      return await flushEditor(day.editor) ? '' : journalPath(date);
    }));
    const failed = saved.filter(Boolean);
    if (failed.length) throw new JournalSaveFailure(failed);
  }

  /** Keys typed while a day is opening wait in a field of their own. It hands them over itself. */
  const held = () => inputWaiting(doc);
  const usable = (day?: Day): day is Day => !!day && !signal.aborted && !day.section.hidden && !!day.section.getClientRects().length &&
    !workspaceBlocked(doc) && (!ctx.activeHtml || ctx.activeHtml(host));

  /** Puts the caret back where it was on this day, or at the end. */
  function enter(date: string) {
    const day = mounted.get(date);
    const root = usable(day) && day.editor.querySelector<HTMLElement>('.le');
    if (!root) return false;
    if (day!.bookmark) {
      root.focus({ preventScroll: true });
      day!.bookmark();
    } else focusEnd(day!.section);
    return day!.editor.contains(doc.activeElement);
  }

  /** Takes the key being pressed now, and the ones after it, into the day that is still opening. */
  async function hold(opening: () => Promise<unknown>, date: string) {
    const give = journalInput(host.closest<HTMLElement>('.mi-root')!, ctx, journalPath(date));
    try {
      await opening();
      await mounted.get(date)?.ready;
    } catch (error) { await give(); throw error; }
    await give(text => {
      const day = mounted.get(date);
      if (!usable(day)) return false;
      focusEnd(day.section);
      return !text || focusStart(day.editor, text);
    }, node => {
      const day = mounted.get(date);
      return usable(day) ? previewStart(day.editor, node) : undefined;
    });
  }

  async function focusFirst(date: string, preferBlank = false) {
    const day = mounted.get(date);
    if (!day || held()) return;
    const request = generation;
    const focused = doc.activeElement;
    const pane = host.closest('.mi-root');
    await day.ready;
    // Hiding the screen that had the focus drops it to the page.
    if (signal.aborted || generation !== request || (focused !== doc.activeElement && doc.activeElement !== pane && doc.activeElement !== doc.body) ||
        day.section.hidden || !day.section.getClientRects().length || workspaceBlocked(doc) ||
        (ctx.activeHtml && !ctx.activeHtml(host))) return;
    const root = day.editor.querySelector<HTMLElement>('.le');
    if (!root) return;
    const lines = root.querySelectorAll<HTMLElement>('.le-l:not(.blk) > .le-t');
    const last = lines[lines.length - 1];
    const first = preferBlank && last && !last.textContent && !last.parentElement?.querySelector('.tchip') ? last : lines[0];
    if (!first) return root.querySelector<HTMLButtonElement>('[data-editor=first]')?.click();
    root.focus({ preventScroll: true });
    collapseAt(first);
  }

  async function focusBlank(date: string, last: boolean) {
    const day = mounted.get(date);
    const request = generation;
    const pane = host.closest('.mi-root');
    const before = doc.activeElement;
    if (!day || held() || (before !== doc.body && !pane?.contains(before)) ||
        before?.closest('.jr-pane, .jr-tools, [data-inline-editor]')) return;
    const waiting = last && before === pane && !day.editor.querySelector('.le') && !workspaceBlocked(doc)
      ? journalInput(day.section, ctx, journalPath(date)) : undefined;
    try { await day.ready; }
    catch (error) { await waiting?.(); throw error; }
    if (waiting) {
      await waiting(text=>{
        if (signal.aborted || generation !== request || day.section.hidden || !day.section.getClientRects().length ||
            workspaceBlocked(doc) || (ctx.activeHtml && !ctx.activeHtml(host))) return false;
        focusEnd(day.section);
        return !text || focusStart(day.editor,text);
      },node=>signal.aborted || generation !== request || day.section.hidden ? undefined : previewStart(day.editor,node));
      return;
    }
    if (signal.aborted || generation !== request || day.section.hidden || !day.section.getClientRects().length ||
        workspaceBlocked(doc) || (ctx.activeHtml && !ctx.activeHtml(host)) ||
        (doc.activeElement !== before && doc.activeElement !== pane && doc.activeElement !== doc.body)) return;
    const blank = !last && [...day.editor.querySelectorAll<HTMLElement>('.le-l.k-p.m-none:not(:has(.tchip)) > .le-t')]
      .find(line => !line.textContent);
    if (blank) {
      blank.closest<HTMLElement>('.le')!.focus({ preventScroll: true });
      collapseAt(blank);
    } else focusEnd(day.section);
    focusedRow(day.editor)?.scrollIntoView({block:'nearest'});
  }

  return { show, flush, refresh, focusFirst, focusBlank, enter, hold };
}
