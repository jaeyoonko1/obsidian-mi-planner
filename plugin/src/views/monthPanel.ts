import { frameResize } from '../util/frameResize';
import { listContext } from '../actions';
import { tomorrowKey } from './issueMenu';
import { issueDueDays } from '../core/today';
import type { Issue } from '../contract';
import { JournalSaveFailure } from '../editor/conflictNotice';
import { journalPath } from '../core/journal/link';
import type { JournalPreview } from '../core/journal/month';
import { flushEditor, focusStart, mountEditor } from '../editor/LineEditor';
import { previewStart } from '../editor/newNoteFocus';
import { inputWaiting, journalInput, pasteKey } from '../editor/lineEditor/journalInput';
import { ring } from '../ui/ring';
import { M, leave, motionOff, picture, play } from '../ui/spring';
import { issueTone } from '../ui/tones';
import type { JournalMonthOptions } from './journalContract';
import { addRow, bindInline, editCell } from './issueInline';
import { offerUndo } from './structure/dialogs';
import { bindIssueList, dayName, escapeHTML, eventTarget, icon, icons, inspect, markHTML, shortDate } from './today';

interface DayPanel {
  date: string;
  panel: HTMLElement;
  body: HTMLElement;
  list: HTMLElement;
  controller: AbortController;
  inline: ReturnType<typeof bindInline>;
  ready?: Promise<void>;
  opened?: boolean;
  cleanup?: () => void;
}

export function monthPanel(options: JournalMonthOptions, cells: Map<string, HTMLElement>,
  journals: Map<string, JournalPreview>, issues: Map<string, Issue[]>, focusDate: (date: string) => void,
  select: (date: string) => void) {
  const { host, view, ctx, signal, openDay, report, ribbons } = options;
  const tasks = listContext(ctx);
  const doc = host.ownerDocument;
  const win = doc.defaultView!;
  let active: DayPanel | undefined;
  let request = 0;
  const observer = frameResize(host, position);

  function position() {
    if (!active) return;
    const { panel, date } = active;
    const cell = cells.get(date);
    if (!cell) return;
    // Layout offsets stay at the destination throughout the axis animation.
    const grid = cell.parentElement!;
    const x = grid.offsetLeft + cell.offsetLeft;
    const y = grid.offsetTop + cell.offsetTop - grid.parentElement!.scrollTop;
    const unit = parseFloat(win.getComputedStyle(panel).fontSize) / 15;
    const space = Math.max(x, host.clientWidth - x - cell.offsetWidth);
    const flip = x > host.clientWidth - x - cell.offsetWidth;
    const column = cell.offsetWidth;
    if (!column) return;
    const minimum = 280 * unit;
    const desired = Math.max(Math.ceil(minimum / column), Math.round(400 * unit / column));
    const count = Math.min(3, desired, Math.floor(space / column));
    const width = Math.min(host.clientWidth, Math.max(minimum, count * column));
    panel.style.setProperty('--mi-panel-width', width + 'px');
    const gap = Math.min(8 * unit, Math.max(0, space - width));
    const right = x + column + gap;
    const above = y + cell.offsetHeight / 2 > host.clientHeight / 2;
    const left = flip ? x - width - gap : right;
    const top = above ? Math.min(host.clientHeight - 16 * unit, y + cell.offsetHeight) - panel.offsetHeight : y;
    panel.style.left = Math.max(0, Math.min(host.clientWidth - width, left)) + 'px';
    panel.style.top = Math.max(0, Math.min(host.clientHeight - panel.offsetHeight, top)) + 'px';
    panel.style.transformOrigin = (flip ? '100%' : '0') + (above ? ' calc(100% - var(--jr-u) * 60)' : ' calc(var(--jr-u) * 40)');
  }

  function task(issue: Issue, date: string) {
    const done = issue.status === 'done';
    const due = issue.planned !== date;
    const late = (issueDueDays(issue, ctx.today) ?? 0) < 0;
    const deadline = editCell(issue, 'due', issue.due ? undefined : '납기', false, ctx);
    return `<div class="ir${done ? ' done' : ''}${due ? ' due-only' : ''}${late ? ' late' : ''}${ctx.selection.issue === issue.id ? ' sel' : ''}" draggable="true" data-iss="${escapeHTML(issue.id)}">
      <button type="button" class="ck" data-a="toggle" aria-label="${done ? '완료 취소' : '완료'} ${escapeHTML(issue.title)}">${ring(issue.status, issueTone(ctx.data, issue))}</button>
      <div class="ti">${editCell(issue, 'title').replace('<button ', '<button data-inline-dblclick ')}${markHTML(issue.mark)}</div>
      ${due ? deadline.replace('</button>', icon('flag') + '</button>') : deadline}</div>`;
  }

  function draw() {
    if (!active) return;
    const { date, list } = active;
    if (!list.querySelector('[data-inline-editor]')) {
      // Keep keyboard undo in the panel when rescheduling removes the focused row.
      const focused = doc.activeElement;
      const row = focused && list.contains(focused) && focused.closest<HTMLElement>('[data-iss]');
      const linked = journals.get(date)?.linked;
      list.innerHTML = (issues.get(date) ?? []).filter(issue => !linked?.has(issue.id))
        .map(issue => task(issue, date)).join('');
      icons(list);
      if (row) {
        const key = focused.matches('.ck') ? '.ck' : focused.matches('.tt') ? '.tt' : '[data-inline-field=due]';
        const next = list.querySelector<HTMLElement>(`[data-iss="${CSS.escape(row.dataset.iss!)}"] ${key}`);
        (next ?? active.panel).focus({preventScroll:true});
      }
    }
    position();
  }

  async function flush() {
    const current = active;
    if (!current) return;
    await current.ready;
    if (current !== active || !await flushEditor(current.body)) {
      throw new JournalSaveFailure([journalPath(current.date)]);
    }
  }

  function dispose(current: DayPanel, animate = false) {
    active = undefined;
    observer.disconnect();
    const { panel } = current;
    if (animate && !motionOff(panel)) {
      const { transform, opacity } = win.getComputedStyle(panel);
      const scroll = panel.querySelector('.mi-month-body')!.scrollTop;
      const ghost = picture(panel, host);
      ghost.removeAttribute('data-day-panel');
      ghost.removeAttribute('role');
      if (scroll) ghost.querySelector('.mi-month-body')!.scrollTop = scroll;
      leave(ghost, [{ transform, opacity }, { transform: 'scale(.9)', opacity: 0 }], M.out);
    }
    current.controller.abort();
    current.cleanup?.();
    cells.get(current.date)?.classList.remove('open');
    panel.remove();
  }

  async function close(restoreFocus = true) {
    const ticket = ++request;
    const current = active;
    if (!current) return true;
    // Enter clears the title at once, so a click here can come before the new issue is saved.
    const adding = current.inline.busy();
    await current.inline.settled();
    await flush();
    if (signal.aborted || current !== active || ticket !== request) return false;
    if (current.inline.busy() || adding && current.panel.querySelector<HTMLInputElement>('[data-inline-add] [data-inline-input=title]')?.value) {
      ctx.notify('이슈 편집을 마친 뒤 다시 닫으세요.');
      return false;
    }
    dispose(current, true);
    if (restoreFocus) focusDate(current.date);
    return true;
  }

  function expand(date: string) {
    openDay(date, close(false));
  }

  function create(date: string): DayPanel {
    host.querySelector('.mi-month-edit.mi-ghost')?.remove();
    const panel = doc.createElement('section');
    panel.className = 'mi-month-edit editing';
    panel.tabIndex = -1;
    panel.dataset.dayPanel = date;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', shortDate(date) + ' 일지와 이슈');
    panel.innerHTML = `<header><h2>${+date.slice(5, 7)}월 ${+date.slice(8)}일<span>${dayName(date)}요일</span></h2>
      <button type="button" data-pop-close aria-label="닫기" title="닫기 · Esc">${icon('x')}</button>
      <button type="button" data-pop-open-day aria-label="일 보기로 열기" title="일 보기로 열기">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg></button></header>
      <div class="mi-month-body"><div class="jr-editor"></div><div class="mi-month-list"></div></div>${addRow('이슈 추가')}`;
    icons(panel);
    host.append(panel);
    observer.observe(panel);
    const controller = new AbortController();
    const listen = { signal: controller.signal };
    const list = panel.querySelector<HTMLElement>('.mi-month-list')!;
    const body = panel.querySelector<HTMLElement>('.jr-editor')!;
    bindIssueList(list, tasks, draw, controller.signal);
    list.addEventListener('keydown',event=>{
      tomorrowKey(event,tasks,view,eventTarget(event,'[data-iss]')?.dataset.iss,flush);
    },listen);
    const inline = bindInline(panel, ctx, {
      defaults: () => ({ level: 'issue', status: 'todo', planned: date }),
      create: async values => { await flush(); return tasks.createIssue(values); },
      saved: id => offerUndo(view, ctx, id + ' 저장'),
    }, controller.signal);
    const current: DayPanel = { date, panel, body, list, controller, inline };
    const finish = () => void close().catch(report);
    panel.querySelector('[data-inline-add]')!.addEventListener('focusin', position, listen);
    panel.addEventListener('mi-inline-idle', draw, listen);
    panel.addEventListener('mi-close-month-editor', finish, listen);
    panel.querySelector('[data-pop-close]')!.addEventListener('click', finish, listen);
    panel.querySelector('[data-pop-open-day]')!.addEventListener('click', () => expand(date), listen);
    list.addEventListener('click', event => {
      if (eventTarget(event, '.ck, [data-inline-editor], [data-inline-field]:not([data-inline-dblclick])')) return;
      const issue = ctx.data.issues.get(eventTarget(event, '[data-iss]')?.dataset.iss ?? '');
      if (!issue) return;
      event.stopImmediatePropagation();
      void close(false).then(ok => { if (ok) inspect(ctx, issue); }).catch(report);
    }, { ...listen, capture: true });
    panel.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      if (event.isComposing || event.keyCode === 229) { event.stopPropagation(); return; }
      if (eventTarget(event, '[data-inline-add]')) {
        event.preventDefault();
        event.stopPropagation();
        finish();
      }
    }, { ...listen, capture: true });
    panel.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      event.stopPropagation();
      finish();
    }, listen);
    return current;
  }

  async function switchTo(date: string, mode: 'edit' | 'add') {
    const ticket = ++request;
    if (!cells.has(date)) return;
    const previous = active;
    let from: DOMRect | undefined;
    if (previous && previous.date !== date) {
      await previous.inline.settled();
      await flush();
      if (signal.aborted || ticket !== request || previous !== active || !cells.has(date)) return;
      if (previous.inline.busy() || previous.panel.querySelector<HTMLInputElement>('[data-inline-add] [data-inline-input=title]')?.value.trim()) {
        ctx.notify('이슈 입력을 마친 뒤 날짜를 바꾸세요.');
        return;
      }
      if (!motionOff(previous.panel)) from = previous.panel.getBoundingClientRect();
      dispose(previous);
    }
    if (!active) {
      select(date);
      const current = active = create(date);
      const { panel, body } = current;
      cells.get(date)!.classList.add('open');
      draw();
      // The title takes its letters at once. It need not wait for the text of the day.
      if (mode === 'add') current.inline.focusAdd();
      else panel.focus({ preventScroll: true });
      if (from) {
        const to = panel.getBoundingClientRect();
        play(panel, [{ transform: `translate(${from.left - to.left}px,${from.top - to.top}px)` }, { transform: 'none' }], M.move);
      } else {
        play(panel, [{ transform: 'scale(.82)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], M.open);
      }
      current.ready = mountEditor(body, ctx, journalPath(date), ctx, undefined, {
        host: ribbons, activate: ribbon => { ribbon.hidden = false; },
      }).then(cleanup => {
        if (active !== current) { cleanup(); return; }
        current.cleanup = cleanup;
        current.opened = true;
        position();
      }).catch(error => {
        if (active === current) { dispose(current); focusDate(date); }
        throw error;
      });
    }
    const current = active;
    await current.ready;
    if (ticket !== request || current !== active) return;
    if (mode === 'add') {
      if (!current.panel.querySelector('[data-inline-add]')!.contains(doc.activeElement)) current.inline.focusAdd();
    } else if (!inputWaiting(doc)) current.body.querySelector<HTMLElement>('.le')?.focus({ preventScroll: true });
  }

  /** Letters typed right after a day is chosen wait for its text. They are not commands for the month. */
  function hold(event: KeyboardEvent) {
    const current = active;
    if (!current || current.opened || event.target !== current.panel || !pasteKey(event) && (
        event.ctrlKey || event.metaKey || event.altKey || event.key.length !== 1 && event.keyCode !== 229)) return false;
    const give = journalInput(current.panel, ctx, journalPath(current.date));
    void (current.ready ?? Promise.resolve()).catch(() => {}).then(() => give(text => {
      const editor = active === current && current.body.querySelector<HTMLElement>('.le');
      if (!editor) return false;
      editor.focus({ preventScroll: true });
      return !text || focusStart(current.body, text);
    }, node => active === current ? previewStart(current.body, node) : undefined)).catch(report);
    return true;
  }

  function open(date: string, mode: 'edit' | 'add') {
    void switchTo(date, mode).catch(report);
  }

  doc.addEventListener('click', event => {
    if (!active || event.composedPath().includes(active.panel) || !active.panel.getClientRects().length) return;
    const target = event.target as Element;
    if (target.closest('.toast, .pop, .ov, .ftb, .mi-find, .mi-peek, .mi-overlay-root, .menu, .modal-container, dialog, [popover]')) return;
    if (target.closest('.jr-head, .jr-top, .jr-month-tools, .jr-tools, .mog [data-day]')) return;
    if (!host.contains(target)) {
      // Let the destination handle the click and keep its focus while the journal saves.
      void close(false).catch(report);
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    void close().catch(report);
  }, { signal, capture: true });
  signal.addEventListener('abort', () => { if (active) dispose(active); }, { once: true });
  return { open, hold, expand, draw, close, flush, position, get date() { return active?.date; } };
}
