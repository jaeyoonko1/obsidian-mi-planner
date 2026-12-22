import type { Context, Issue } from '../contract';
import { journalPath } from '../core/journal/link';
import { flushEditor, mountEditor } from '../editor/LineEditor';
import { closeWithMotion, openWithMotion } from '../ui/motion';
import { addRow, bindInline } from './issueInline';
import { offerUndo } from './structure/dialogs';
import { bindIssueList, dayName, empty, eventTarget, icon, icons, inspect, issueRow, notifyError, shortDate } from './today';

interface DayPanel {
  date: string;
  panel: HTMLElement;
  body: HTMLElement;
  preview: HTMLButtonElement;
  list: HTMLElement;
  controller: AbortController;
  inline: ReturnType<typeof bindInline>;
  ready?: Promise<void>;
  cleanup?: () => void;
}

export function monthPanel(view: HTMLElement, ctx: Context, cells: Map<string, HTMLElement>,
  journals: Map<string, string[]>, issues: Map<string, Issue[]>, focusDate: (date: string) => void, signal: AbortSignal) {
  const doc = view.ownerDocument;
  let active: DayPanel | undefined;
  const report = (error: unknown) => { if (!signal.aborted) notifyError(ctx, error); };

  function position() {
    if (!active) return;
    const { panel, date } = active;
    const cell = cells.get(date);
    if (!cell) return;
    // Layout offsets stay at the destination throughout the axis animation.
    const grid = cell.parentElement!;
    const x = grid.offsetLeft + cell.offsetLeft;
    const y = grid.offsetTop + cell.offsetTop - grid.parentElement!.scrollTop;
    const gap = parseFloat(doc.defaultView!.getComputedStyle(panel).getPropertyValue('--mi-px-8'));
    const width = panel.offsetWidth;
    const right = x + cell.offsetWidth + gap;
    const left = right + width <= view.clientWidth ? right : x - width - gap;
    panel.style.left = Math.max(0, Math.min(view.clientWidth - width, left)) + 'px';
    panel.style.top = Math.max(0, Math.min(view.clientHeight - panel.offsetHeight, y)) + 'px';
  }

  function draw() {
    if (!active) return;
    const { date, list, preview } = active;
    preview.textContent = journals.get(date)?.join('\n') || '이날의 기록을 적어 보세요';
    preview.toggleAttribute('data-empty', !journals.get(date)?.join('\n'));
    if (!list.querySelector('[data-inline-editor]')) {
      list.innerHTML = (issues.get(date) ?? []).map(issue => issueRow(ctx, issue, { planned: true, draggable: true })).join('') || empty();
      icons(list);
    }
    position();
  }

  async function flush() {
    const current = active;
    if (!current?.ready) return;
    await current.ready;
    if (current !== active || !await flushEditor(current.body)) {
      throw new Error('일지를 저장하지 못했어요. 날짜 창에서 변경 내용을 확인하세요.');
    }
  }

  function dispose(current: DayPanel) {
    active = undefined;
    current.controller.abort();
    current.cleanup?.();
    cells.get(current.date)?.classList.remove('open');
    closeWithMotion(current.panel);
  }

  async function close(restoreFocus = true) {
    const current = active;
    if (!current) return true;
    await flush();
    if (signal.aborted || current !== active) return false;
    if (current.inline.busy()) {
      ctx.notify('이슈 편집을 마친 뒤 다시 닫으세요.');
      return false;
    }
    dispose(current);
    if (restoreFocus) focusDate(current.date);
    return true;
  }

  function edit(current: DayPanel) {
    if (current.ready) {
      current.body.querySelector<HTMLElement>('.le')?.focus();
      return;
    }
    current.panel.classList.add('editing');
    current.preview.hidden = true;
    current.body.hidden = false;
    position();
    current.ready = mountEditor(current.body, ctx, journalPath(current.date)).then(cleanup => {
      if (active !== current) { cleanup(); return; }
      current.cleanup = cleanup;
      position();
      current.body.querySelector<HTMLElement>('.le')?.focus();
    }).catch(error => {
      current.ready = undefined;
      current.body.hidden = true;
      current.preview.hidden = false;
      current.panel.classList.remove('editing');
      if (active === current) { position(); current.preview.focus(); }
      throw error;
    });
    void current.ready.catch(report);
  }

  function create(date: string): DayPanel {
    view.querySelector('.mi-month-edit.mi-closing')?.remove();
    const panel = doc.createElement('section');
    panel.className = 'mi-month-edit';
    panel.tabIndex = -1;
    panel.dataset.dayPanel = date;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', shortDate(date) + ' 일지와 이슈');
    panel.innerHTML = `<header><b>${+date.slice(5, 7)}월 ${+date.slice(8)}일</b>
      <span>${dayName(date)}요일${date === ctx.today ? ' · 오늘' : ''}</span><span class="sp"></span>
      <button type="button" class="btn" data-pop-open-day aria-label="날짜 탭으로 열기" title="날짜 탭으로 열기">${icon('open')}</button>
      <button type="button" class="btn" data-pop-close aria-label="닫기" title="닫기 · Esc">${icon('x')}</button></header>
      <div class="mi-month-body"><h2>일지</h2><button type="button" data-journal-view title="일지 편집"></button>
      <div data-ribbon-mini hidden></div><h2>이슈</h2><div class="mi-month-list"></div></div>${addRow('이슈 추가')}`;
    icons(panel);
    view.append(panel);
    openWithMotion(panel);
    const controller = new AbortController();
    const listen = { signal: controller.signal };
    const list = panel.querySelector<HTMLElement>('.mi-month-list')!;
    const preview = panel.querySelector<HTMLButtonElement>('[data-journal-view]')!;
    const body = panel.querySelector<HTMLElement>('[data-ribbon-mini]')!;
    bindIssueList(list, ctx, draw, controller.signal);
    const inline = bindInline(panel, ctx, {
      defaults: () => ({ level: 'issue', status: 'todo', planned: date }),
      create: async values => { await flush(); return ctx.createIssue(values); },
      saved: id => offerUndo(view, ctx, id + ' 저장'),
    }, controller.signal);
    const current: DayPanel = { date, panel, body, list, preview, controller, inline };
    const finish = () => void close().catch(report);
    // The add row expands on focus. Keep bottom-week panels inside the view.
    panel.querySelector('[data-inline-add]')!.addEventListener('focusin', position, listen);
    panel.addEventListener('mi-inline-idle', draw, listen);
    panel.addEventListener('mi-close-month-editor', finish, listen);
    panel.querySelector('[data-pop-close]')!.addEventListener('click', finish, listen);
    panel.querySelector('[data-pop-open-day]')!.addEventListener('click', () => {
      void close(false).then(ok => {
        if (ok) return ctx.open(date === ctx.today ? 'today' : 'day', date === ctx.today ? undefined : date);
      }).catch(report);
    }, listen);
    preview.addEventListener('click', () => edit(current), listen);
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

  function open(date: string, mode: 'view' | 'edit' | 'add') {
    if (!cells.has(date)) return;
    if (active && active.date !== date) { void close().catch(report); return; }
    if (!active) {
      active = create(date);
      cells.get(date)!.classList.add('open');
      draw();
    }
    if (mode === 'edit') edit(active);
    else if (mode === 'add') active.inline.focusAdd();
    else active.panel.focus({ preventScroll: true });
  }

  doc.addEventListener('click', event => {
    if (!active || event.composedPath().includes(active.panel) || !active.panel.getClientRects().length) return;
    const target = event.target as Element;
    if (target.closest('.toast, .pop, .ov, .ftb, .mi-find, .mi-peek, .mi-overlay-root, .menu, .modal-container, dialog, [popover]')) return;
    if (!view.contains(target)) {
      // Let the destination handle the click and keep its focus while the journal saves.
      void close(false).catch(report);
      return;
    }
    if (target.closest('.vh button, .mog button.it')) return;
    event.preventDefault();
    event.stopPropagation();
    void close().catch(report);
  }, { signal, capture: true });
  signal.addEventListener('abort', () => { if (active) dispose(active); }, { once: true });
  return { open, draw, close, flush, position, get date() { return active?.date; } };
}
