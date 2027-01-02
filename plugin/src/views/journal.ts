import { editorBookmark } from '../editor/LineEditor';
import { focusedRow } from '../editor/selection';
import { workspaceBlocked } from '../editor/keys';
import { keyBlocker } from '../editor/newNoteFocus';
import { listContext } from '../actions';
import { Menu, setIcon } from 'obsidian';
import type { Render } from '../contract';
import { idleBar } from '../editor/ribbonMarkup';
import { loadTones } from '../ui/tones';
import { bindDayTasks } from './journalDayTasks';
import { journalMotion, slideThumb, transition } from './journalMotion';
import { addDays, isDateKey, isoWeek } from '../core/dates';
import { journalPath, newJournal } from '../core/journal/link';
import { formatJournalRef, type JournalPlace } from '../core/journal/view';
import { command, showMenu } from '../ui/menu';
import type { JournalList, JournalMonth, JournalMonthOptions } from './journalContract';
import { journalPlace, journalTitle, mountJournalDays, shiftJournal } from './journalDays';
import { mountJournalList } from './journalList';
import { mountMonth } from './month';
import { eventTarget, icon, icons, typing, viewRoot } from './today';
import { bindCalendarDrop, collectWeek, journalReporter } from './week';

export const renderJournal: Render = (host, ctx, ref) => {
  const view = viewRoot(host);
  const root = view.closest<HTMLElement>('.mi-root') ?? view;
  const doc = view.ownerDocument;
  const win = doc.defaultView!;
  const controller = new AbortController();
  const { signal } = controller;
  const report = journalReporter(ctx,signal);
  let today = ctx.today;
  let place = journalPlace(ref, today);
  view.classList.add('mi-jr');
  view.innerHTML = `<header class="jr-top">
    <div class="jr-left">
      <button type="button" data-jr-left aria-label="왼쪽 메뉴" title="왼쪽 메뉴">${icon('pl')}</button>
      <button type="button" data-jr-todo aria-label="할 일 목록" title="할 일 목록 · F6" aria-keyshortcuts="F6"></button>
    </div>
    <div class="jr-seg" role="group"><i class="jr-thumb"></i>
      <button type="button" data-jr-view="day" title="일 · Alt+1">일</button>
      <button type="button" data-jr-view="week" title="주 · Alt+2">주</button>
      <button type="button" data-jr-view="month" title="월 · Alt+3">월</button>
    </div>
    <div class="jr-right"><div class="jr-tools">${idleBar()}
      <div class="jr-slot" data-owner="days"></div><div class="jr-slot" data-owner="month"></div>
    </div><button type="button" data-jr-more aria-haspopup="menu" aria-label="더 보기" title="더 보기">${icon('more')}</button></div>
  </header>
  <div class="jr-body">
    <aside class="jr-pane"><div class="jr-list-head"></div><div class="jr-list"></div></aside>
    <main class="jr-main">
      <header class="jr-head"><h1></h1><div class="jr-ctl">
        <div class="jr-strip"><i></i></div><div class="jr-month-tools"></div>
        <button type="button" data-jr-scope aria-label="주간 보고 범위" aria-haspopup="menu"></button>
        <button type="button" data-jr-report>주간 보고로 모으기</button>
        <button type="button" data-jr-weekend></button>
        <div class="jr-nav">
          <button type="button" data-jr-nav="prev" aria-label="이전" title="이전 · PageUp">${icon('back')}</button>
          <button type="button" data-jr-nav="today" title="오늘 · Alt+Home">오늘</button>
          <button type="button" data-jr-nav="next" aria-label="다음" title="다음 · PageDown">${icon('chev')}</button>
        </div>
      </div></header>
      <div class="jr-days jr-sheet"></div><div class="jr-month jr-sheet" hidden></div><pre class="jr-raw" hidden></pre>
    </main>
  </div>`;
  icons(view);
  const el = (selector: string) => view.querySelector<HTMLElement>(selector)!;
  const main = el('.jr-main');
  const title = el('.jr-head h1');
  const strip = el('.jr-strip');
  const dayHost = el('.jr-days');
  const monthHost = el('.jr-month');
  const raw = el('.jr-raw');
  const todo = el('[data-jr-todo]');
  const more = el('[data-jr-more]');
  const weekend = el('[data-jr-weekend]');
  const reportScope = el('[data-jr-scope]');
  let mine = !!ctx.me;
  // Work without an assignee is shown until the user narrows it.
  let unassigned = mine;
  function setReportScope(personal: boolean, includeUnassigned = false) {
    const changed = personal !== mine || includeUnassigned !== unassigned;
    mine = personal;
    unassigned = includeUnassigned;
    const label = mine ? unassigned ? '나와 미지정' : '내 일' : '모두';
    reportScope.title = '주간 카드와 보고 범위예요. 일지 본문은 모두 표시해요.';
    reportScope.innerHTML = label + icon('chevd');
    icons(reportScope);
    reportScope.ariaLabel = '주간 카드와 보고 범위 · ' + label;
    if (changed && place.view === 'week') days.refresh();
  }
  const motion = journalMotion(main);
  setIcon(todo, 'lucide-list-checks');
  let narrow = false;
  let listOpen = true;
  let overlay = false;
  let month: JournalMonth | undefined;
  let moving = false;
  /** A day chosen in the month view that the month has not let go of yet. */
  let arriving: { date: string; done: Promise<void> } | undefined;
  let returnDate: string | undefined;
  let monthSelection: string | undefined;
  let desired = place;
  let version = 0;
  let composing: Promise<void> | undefined;
  let release: (() => void) | undefined;

  function updateList() {
    const open = narrow ? overlay : listOpen;
    view.dataset.todo = open ? 'open' : 'closed';
    todo.ariaExpanded = String(open);
  }
  function toggleList(open: boolean) {
    if (narrow) overlay = open;
    else listOpen = open;
    updateList();
  }
  let stacked = false;
  function resize() {
    if (!view.clientWidth) return;
    const unit = parseFloat(win.getComputedStyle(view).fontSize) / 14;
    const next = view.clientWidth < 1040 * unit;
    if (narrow !== next) overlay = next && el('.jr-pane').contains(doc.activeElement);
    narrow = next;
    view.classList.toggle('jr-overlay', narrow);
    updateList();
    const column = place.view === 'week' && win.getComputedStyle(dayHost).flexDirection === 'column';
    if (column && !stacked) {
      const selected = dayHost.querySelector<HTMLElement>('.jr-day.selected');
      if (selected) (focusedRow(selected) ?? selected).scrollIntoView({ block: 'nearest' });
    }
    stacked = column;
  }
  const observer = new ResizeObserver(resize);
  observer.observe(view);
  observer.observe(main);
  observer.observe(el('.jr-top'));
  doc.addEventListener('pointerdown', event => {
    if (overlay && !eventTarget(event, '.jr-pane, [data-jr-todo], .menu, :popover-open')) toggleList(false);
  }, { capture: true, signal });

  function publish() {
    view.dataset.ref = formatJournalRef(place);
    view.dispatchEvent(new CustomEvent('mi-journal-place', { bubbles: true, detail: view.dataset.ref }));
  }
  function select(date: string) {
    if (moving || !isDateKey(date) || place.date === date) return;
    desired = place = { ...place, date };
    publish();
  }
  const days = mountJournalDays({ host: dayHost, tools: el('[data-owner=days]'), strip, ctx, signal, select, report,
    scope: () => [mine ? ctx.me : '',unassigned] });
  async function flush() {
    while (composing) await composing;
    if (signal.aborted) return;
    await Promise.all([days.flush(), month?.flush()]);
  }
  const tasks = listContext(ctx);
  const list: JournalList = mountJournalList({
    head: el('.jr-list-head'), list: el('.jr-list'), view, ctx: tasks, signal, flush, report,
  });
  function quick() {
    toggleList(true);
    list.add();
  }
  bindDayTasks(dayHost, tasks, signal, flush, report);
  bindCalendarDrop(view, ctx, signal, () => { list.refresh(); days.refresh(); }, flush);

  function tooltip() {
    title.title = place.view === 'month' ? month?.summary() ?? '' : isoWeek(place.date).week + '주';
  }
  title.addEventListener('pointerenter', tooltip, { signal });
  function paint() {
    const { view: mode } = place;
    view.dataset.view = mode;
    view.dataset.ref = formatJournalRef(place);
    dayHost.hidden = mode === 'month';
    monthHost.hidden = mode !== 'month';
    strip.hidden = mode !== 'day';
    reportScope.hidden = mode !== 'week' || !ctx.me;
    el('[data-jr-report]').hidden = mode !== 'week';
    weekend.hidden = mode === 'day';
    const weekends = ctx.data.state('calendarWeekends', true);
    weekend.textContent = weekends ? '주말 숨기기' : '주말 보기';
    weekend.ariaPressed = String(weekends);
    const label = journalTitle(displayedPlace());
    const split = label.lastIndexOf(' ');
    title.textContent = mode === 'week' ? label : label.slice(0, split);
    if (mode !== 'week') title.appendChild(doc.createElement('span')).textContent = label.slice(split);
    tooltip();
    for (const button of view.querySelectorAll<HTMLElement>('[data-jr-view]')) {
      button.ariaPressed = String(button.dataset.jrView === mode);
    }
    slideThumb(el('.jr-thumb'), `translateX(${{ day: 0, week: 100, month: 200 }[mode]}%)`);
    updateList();
  }

  function showMonth(date: string) {
    if (!month) {
      const options: JournalMonthOptions = {
        host: monthHost, tools: el('.jr-month-tools'), ribbons: el('[data-owner=month]'), view, ctx, signal, date, report, navigate,
        select(key) {
          if (moving) monthSelection = key;
          else if (place.view === 'month') select(key);
        },
        openDay(key, closed) {
          // The chosen cell is about to be hidden, and keys would then go to the page behind the journal.
          root.focus({ preventScroll: true });
          const going = arriving = { date: key, done: closed.then(ok => { if (ok && !signal.aborted) go({ view: 'day', date: key }, 'edit'); })
            .catch(report).finally(() => { if (arriving === going) arriving = undefined; }) };
        },
      };
      month = mountMonth(options);
    }
    return month.show(date);
  }

  function displayedPlace(): JournalPlace {
    return place.view === 'month' && month ? { ...place, date: month.displayedMonth + '-01' } : place;
  }

  function visiblePlace(next: JournalPlace) {
    if (next.view !== 'week' || ctx.data.state('calendarWeekends', true)) return next;
    const friday = addDays(isoWeek(next.date).monday, 4);
    return next.date > friday ? { ...next, date: friday } : next;
  }
  type MoveAction = 'edit' | 'weekEdit' | 'add' | 'blank' | 'open' | 'end' | 'browse';
  async function move(request: number, next: JournalPlace, action?: MoveAction) {
    if (signal.aborted || request !== version) return;
    await flush();
    if (signal.aborted || request !== version) return;
    if (next.view !== 'month' && place.view === 'month' && month && !await month.close()) return;
    if (composing) await flush();
    if (signal.aborted || request !== version) return;
    next = visiblePlace(next);
    const change = raw.hidden ? transition(displayedPlace(), next) : undefined;
    const after = change ? motion.before(...change, next) : undefined;
    moving = true;
    const opened = next.view !== place.view;
    try {
      if (next.view === 'month') {
        monthSelection = undefined;
        view.dataset.view = 'month';
        monthHost.hidden = false;
        dayHost.hidden = true;
        await showMonth(next.date);
        if (signal.aborted || request !== version) return;
        if (monthSelection) next = { ...next, date: monthSelection };
      }
      place = next;
      if (!el('.jr-pane').contains(doc.activeElement)) overlay = false;
      raw.hidden = true;
      delete view.dataset.raw;
      paint();
      const resumed = days.show(place, !action || action === 'weekEdit' || action === 'blank' || action === 'open');
      after?.();
      if (place.view === 'month') month?.focus();
      publish();
      returnDate = action === 'edit' ? place.date : undefined;
      if ((opened && place.view === 'week' && !resumed && (doc.activeElement === doc.body || root.contains(doc.activeElement))) || action === 'edit' || (action === 'weekEdit' && doc.activeElement === doc.body))
        void days.focusFirst(place.date, action === 'weekEdit').catch(report);
      if (((action === 'blank' || action === 'open') && !resumed) || action === 'end') void days.focusBlank(place.date, action !== 'blank').catch(report);
      if (action === 'add') quick();
    } finally {
      moving = false;
      view.dataset.view = place.view;
      dayHost.hidden = place.view === 'month';
      monthHost.hidden = !dayHost.hidden;
      if (signal.aborted || request !== version || place !== next) motion.clear();
    }
  }

  let queue = Promise.resolve();
  // Escape and the single paging keys leave the text on purpose, so nothing but a letter brings the caret back.
  let browsing = false;
  // T and N are commands only as the first key after Escape. Anywhere else they start a word.
  let commands = false;
  const outside = '.jr-pane, .jr-tools, .jr-day-tasks, [data-day-panel]';
  function go(next: JournalPlace, action?: MoveAction) {
    desired = next;
    // Letters typed from here on belong to the day that is opening, not to the one being left.
    if (next.view !== 'month' && action && action !== 'browse' && action !== 'add' && !composing &&
        dayHost.contains(doc.activeElement) && doc.activeElement?.matches('.le')) root.focus({ preventScroll: true });
    const request = ++version;
    queue = queue.then(() => move(request, next, action)).catch(report).finally(() => {
      if (request === version) desired = place;
    });
  }
  /** A button or an Alt key leaves the writer ready to type. The single keys T, N, ←, → keep browsing. */
  function navigate(to: 'prev' | 'today' | 'next', write = false) {
    const grid = desired === place && place.view === 'month' ? month?.displayedMonth : undefined;
    const date = to === 'today' ? ctx.today : shiftJournal(desired, to === 'prev' ? -1 : 1, grid);
    const editing = dayHost.contains(doc.activeElement) && doc.activeElement?.closest('.jr-editor');
    go({ ...desired, date }, editing ? 'blank' : (to === 'today' && desired.view === 'day') || (write && desired.view !== 'month') ? 'end' : 'browse');
  }
  async function toggleWeekends() {
    await flush();
    if (signal.aborted) return;
    await ctx.data.remember('calendarWeekends', !ctx.data.state('calendarWeekends', true));
    if (signal.aborted) return;
    await month?.weekends();
    if (signal.aborted) return;
    desired = place = visiblePlace(place);
    days.show(place);
    paint();
    publish();
  }
  view.addEventListener('compositionstart', () => {
    release?.();
    composing = new Promise(resolve => { release = resolve; });
  }, { capture: true, signal });
  view.addEventListener('compositionend', () => {
    const done = release;
    // Native IME events can run microtasks between listeners. Release navigation
    // in the bubble phase, after LineEditor has queued its final edit.
    queueMicrotask(() => {
      if (release !== done) return;
      release = undefined;
      composing = undefined;
      done?.();
    });
  }, { signal });
  view.addEventListener('mi-journal-add', quick, { signal });
  view.addEventListener('mi-journal-go', event => {
    const target = (event as CustomEvent<string>).detail;
    const next = journalPlace(target, ctx.today);
    // Without a caret the day's single-key commands take the first letters, and T moves the rest to today.
    go(next, target === 'quick-add' ? 'add' : next.view !== 'day' ? undefined : next.date === ctx.today ? 'end' : 'open');
  }, { signal });
  view.addEventListener('mi-journal-flush', event => {
    (event as CustomEvent<Promise<void>[]>).detail.push(flush());
  }, { signal });
  function refresh() {
    if (signal.aborted) return;
    const previous = today;
    today = ctx.today;
    if (today !== previous && desired === place && place.view === 'day' && place.date === previous) {
      go({ view: 'day', date: today });
    }
    days.refresh();
    list.refresh();
    if (place.view === 'month') void month?.show(place.date, month.displayedMonth).then(tooltip).catch(report);
  }
  function tones() {
    void loadTones(ctx.data,refresh).catch(report);
  }
  view.addEventListener('mi-journal-refresh', refresh, { signal });

  let rawVersion = 0;
  async function readRaw() {
    const current = ++rawVersion;
    const { date } = place;
    const text = await ctx.data.read(ctx.data.journals.get(date) ?? journalPath(date));
    if (!signal.aborted && current === rawVersion && place.date === date) raw.textContent = text ?? newJournal(date);
  }
  const off = ctx.data.subscribe(path => {
    if (!path || path.startsWith('MI/제품/') || path.endsWith('.steps.tsv')) tones();
    if (!raw.hidden && path === journalPath(place.date)) void readRaw().catch(report);
  });
  async function toggleRaw() {
    if (!raw.hidden) return go(place);
    const current = version;
    await flush();
    if (month && !await month.close()) return;
    await readRaw();
    if (signal.aborted || current !== version) return;
    motion.clear();
    raw.hidden = false;
    view.dataset.raw = 'true';
  }
  function gather() {
    const date = place.date;
    queue = queue.then(flush).then(() => {
      if (!signal.aborted) return collectWeek(root,ctx,date,mine ? ctx.me : '',unassigned);
    }).catch(report);
  }
  view.addEventListener('mi-week-report', gather, { signal });
  function scopeOptions(menu:Menu) {
    command(menu,'내 일',()=>setReportScope(true),{checked:mine && !unassigned});
    command(menu,'나와 미지정',()=>setReportScope(true,true),{checked:unassigned});
    command(menu,'모두',()=>setReportScope(false),{checked:!mine});
  }
  function menu() {
    const menu = new Menu();
    const date = place.date;
    if (place.view === 'week') {
      command(menu, '주간 보고로 모으기', gather);
      if (ctx.me) scopeOptions(menu);
    }
    command(menu, '이전 글 보기', () => ctx.action('history',journalPath(date)));
    command(menu, raw.hidden ? '원문 보기' : '편집으로 돌아가기', () => void toggleRaw().catch(report));
    if (ctx.data.journals.has(date)) {
      command(menu, '노트 탭으로 열기', () => void flush().then(() => {
        if (!signal.aborted) ctx.action('journal-file', date);
      }).catch(report));
    }
    if (place.view !== 'day') {
      command(menu, '주말 표시', () => { queue = queue.then(toggleWeekends).catch(report); },
        { checked: ctx.data.state('calendarWeekends', true) });
    }
    menu.addSeparator();
    command(menu, '단축키', () => ctx.action('help'));
    showMenu(menu, more);
  }
  view.addEventListener('click', event => {
    const button = eventTarget(event, 'button');
    if (!button) return;
    const { jrView, jrNav, jrOpen } = button.dataset;
    // Enter on a button repeats it, so only a pointer hands the keyboard to the text.
    const pointer = event.detail > 0;
    if (pointer && (jrView === 'day' || jrNav || jrOpen && place.view === 'day')) root.focus({ preventScroll: true });
    if (jrView === 'day' || jrView === 'week' || jrView === 'month') go({ ...desired, view: jrView }, pointer && jrView === 'day' ? 'open' : undefined);
    else if (jrNav === 'prev' || jrNav === 'today' || jrNav === 'next') navigate(jrNav, pointer);
    else if (jrOpen) {
      // Keep the existing editor live while a pending save delays the day transition.
      if (place.view === 'week') void days.focusFirst(jrOpen, true).catch(report);
      go({ view: 'day', date: jrOpen }, place.view === 'week' ? 'weekEdit' : pointer ? 'open' : undefined);
    }
    else if (button.hasAttribute('data-jr-left')) ctx.action('left');
    else if (button.hasAttribute('data-jr-undo')) ctx.action('undo');
    else if (button === reportScope) {
      const menu = new Menu();
      scopeOptions(menu);
      showMenu(menu,reportScope);
    }
    else if (button.hasAttribute('data-jr-report')) gather();
    else if (button === weekend) queue = queue.then(toggleWeekends).catch(report);
    else if (button === todo) {
      toggleList(view.dataset.todo !== 'open');
      if (pointer && !overlay && place.view !== 'month') days.enter(place.date);
    }
    else if (button === more) menu();
  }, { signal });

  // Alt+2, Alt+3 and back to Alt+1 is one trip. It ends at the line being written.
  let resume = false;
  let returnToText: (() => void) | undefined;
  view.addEventListener('pointerdown', event => { resume = false; delete view.dataset.givenCaret; if (!eventTarget(event,'.jr-pane')) returnToText = undefined; }, { capture: true, signal });
  view.addEventListener('beforeinput', () => { delete view.dataset.givenCaret; }, { capture: true, signal });
  root.addEventListener('focusout', event => { if (event.target === root) commands = false; }, { signal });
  /** Puts the caret in the day on screen, or keeps the keys until that day is open. */
  function write() {
    const going = arriving;
    if (going || desired !== place || moving || !days.enter(place.date))
      void days.hold(async () => { await going?.done; await queue; }, going?.date ?? desired.date).catch(report);
  }
  // The closing day panel of the month is a dialog too, but it is the one being written from.
  const writable = () => raw.hidden && (arriving ? !doc.querySelector(keyBlocker) : desired.view !== 'month' && !workspaceBlocked(doc));
  win.addEventListener('keydown', event => {
    const armed = commands;
    commands = false;
    if (!['Control','Shift','Meta'].includes(event.key) && !((event.ctrlKey || event.metaKey) && event.shiftKey)) delete view.dataset.givenCaret;
    if (event.altKey) resume ||= typing(event);
    else resume = false;
    // An input method hides which key it is. It is somebody writing either way.
    if (event.keyCode === 229 && !event.isComposing && !event.defaultPrevented && !release && event.target === root && writable()) {
      write();
      return;
    }
    // Paste goes wherever the caret is, and without one it used to go nowhere.
    if (!event.defaultPrevented && !event.isComposing && !release && !event.altKey && event.target === root && writable() &&
        ((event.ctrlKey || event.metaKey) && !event.shiftKey && (event.code === 'KeyV' || event.key.toLowerCase() === 'v') ||
         event.shiftKey && !event.ctrlKey && !event.metaKey && event.key === 'Insert')) {
      write();
      return;
    }
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || release ||
        event.ctrlKey || event.metaKey || (event.shiftKey && event.key.length !== 1) || eventTarget(event, 'dialog') || !root.contains(event.target as Node)) return;
    const { key, code, altKey } = event;
    const leaving = key === 'Escape' && eventTarget(event, '.jr-editor');
    if (leaving) {
      browsing = commands = true;
      // Escape may only have closed a list inside the text.
      win.setTimeout(() => { if (dayHost.contains(doc.activeElement)) browsing = commands = false; }, 0);
    }
    const digit = code.match(/^Digit([123])$/)?.[1] ?? key;
    const letter = !altKey && !typing(event) && key.length === 1 && !'/?'.includes(key) &&
      (key !== ' ' || event.target === root && !browsing) && (!!arriving || !eventTarget(event,outside)) && writable();
    const single = !event.shiftKey && (code === 'KeyT' || code === 'KeyN' || /^[tn]$/i.test(key));
    const command = armed && single && !arriving;
    if (letter && !command) {
      // The key itself lands in the text, because the caret is there before the browser inserts it.
      write();
      event.stopImmediatePropagation();
      return;
    }
    if (event.shiftKey) return;
    const editor = eventTarget(event,'.jr-editor .le');
    if (!altKey && key === 'F6' && editor && !eventTarget(event,'input,textarea,select')) {
      const restore = editorBookmark(editor);
      const wasOpen = view.dataset.todo === 'open';
      returnToText = () => {
        if (!wasOpen) toggleList(false);
        if (!editor.isConnected) return;
        editor.focus({preventScroll:true});
        restore?.();
      };
      toggleList(true);
      const row = view.querySelector<HTMLElement>('.jr-pane [data-iss][tabindex="0"], .jr-pane [data-iss][aria-selected=true]');
      (row ?? view.querySelector<HTMLElement>('.jr-pane [data-iss]') ?? el('[data-a=scope]')).focus();
    } else if (altKey && (digit === '1' || digit === '2' || digit === '3')) {
      const mode = digit === '1' ? 'day' : digit === '2' ? 'week' : 'month';
      if (desired.view !== mode || !raw.hidden) go({ ...desired, view: mode }, mode === 'day' ? resume ? 'open' : 'end' : resume ? undefined : 'browse');
    } else if (altKey && key === 'Home') navigate('today', true);
    else if ((key === 'PageUp' || key === 'PageDown') && (altKey || !typing(event))) navigate(key === 'PageUp' ? 'prev' : 'next', altKey);
    else if (!altKey && !typing(event) && !eventTarget(event, outside)) {
      if (code === 'KeyT' || key.toLowerCase() === 't') navigate('today');
      else if (place.view === 'month' && eventTarget(event, '[data-day]')) return;
      else if (key === 'ArrowLeft' || key === 'ArrowRight') navigate(key === 'ArrowLeft' ? 'prev' : 'next');
      else if ((code === 'KeyN' || key.toLowerCase() === 'n') && place.view !== 'month') quick();
      else return;
    } else return;
    if (!altKey) browsing = true;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, { capture: true, signal });
  root.addEventListener('keydown', event => {
    if (eventTarget(event, 'dialog') || event.key !== 'Escape' || event.isComposing || event.keyCode === 229 || release) return;
    event.stopPropagation();
    if (event.defaultPrevented) return;
    event.preventDefault();
    if (returnToText && eventTarget(event,'.jr-pane')) {
      returnToText();
      returnToText = undefined;
    } else if (view.querySelector('[data-day-panel]')) void month?.close().catch(report);
    else if (overlay) { toggleList(false); todo.focus(); }
    else if (!raw.hidden) go(place);
    else if (returnDate && place.view === 'day') go({ view: 'month', date: returnDate });
    else {
      browsing = commands = true;
      root.focus({ preventScroll: true });
    }
  }, { signal });
  // Coming back by the tab, a closed menu or a dialog lands on the page. The writer expects the caret.
  let pressed = false, left: Element | null = null;
  root.addEventListener('pointerdown', () => { pressed = true; win.setTimeout(() => { pressed = false; }, 0); }, { capture: true, signal });
  root.addEventListener('focusin', event => {
    if (event.target !== root) {
      left = event.target as Element;
      if (left.closest('.jr-editor')) browsing = commands = false;
      return;
    }
    if (pressed || browsing || moving || desired !== place || place.view === 'month' || !raw.hidden || left?.closest(outside)) return;
    if (days.enter(place.date)) view.dataset.givenCaret = '';
  }, { signal });

  desired = place = visiblePlace(place);
  paint();
  if (place.view === 'month') void showMonth(place.date).then(tooltip).catch(report);
  else days.show(place);
  setReportScope(mine,unassigned);
  if (place.view === 'week' || (place.view === 'day' && ref !== 'quick-add')) {
    // Obsidian can activate the leaf after its asynchronous renderer has mounted.
    const initial = place;
    const start = () => {
      if (initial === place && !version && (doc.activeElement === root || doc.activeElement === doc.body))
        void (place.view === 'week' ? days.focusFirst(place.date,true) : days.focusBlank(place.date, true)).catch(report);
    };
    root.addEventListener('focusin', start, { once: true, signal });
    if (!doc.hasFocus()) win.addEventListener('focus', start, { once: true, signal });
    start();
  }
  tones();
  if (ref === 'quick-add') quick();
  return () => {
    controller.abort();
    composing = undefined;
    release?.();
    observer.disconnect();
    motion.clear();
    off();
  };
};
