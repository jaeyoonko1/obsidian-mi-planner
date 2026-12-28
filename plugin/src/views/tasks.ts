import { listContext } from '../actions';
import { closeWithMotion, openWithMotion } from '../ui/motion';
import type { Context, Issue, Render } from '../contract';
import { dDay } from '../core/dates';
import { splitDocument } from '../core/journal/link';
import { bindIssueList, dueOrder, empty, escapeHTML, eventTarget, icon, icons, inspect, issueRow, loadSteps, notifyError, stepNames, toggleIssue, typing, viewRoot } from './today';
import { addRow, bindInline } from './issueInline';
import { offerUndo } from './structure/dialogs';

const FILTERS = { open: '열림', today: '오늘', week: '7일 내 납기', over: '지남', mark: '★ !', done: '완료' } as const;
type Filter = keyof typeof FILTERS;

function groups(ctx: Context, all: Issue[]): Record<Filter, Issue[]> {
  const open = all.filter(issue => issue.status !== 'done');
  return {
    open, today: all.filter(issue => issue.planned === ctx.today),
    week: open.filter(issue => (dDay(issue.due, ctx.today) ?? Infinity) <= 7),
    over: open.filter(issue => (dDay(issue.due, ctx.today) ?? 0) < 0),
    mark: open.filter(issue => issue.mark), done: all.filter(issue => issue.status === 'done'),
  };
}

export const renderTasks: Render = (host, owner) => {
  const ctx = listContext(owner);
  const view = viewRoot(host);
  const root = view.closest<HTMLElement>('.mi-root') ?? view;
  const controller = new AbortController();
  const { signal } = controller;
  let filter = ctx.data.state<Filter>('tasksFilter', 'open');
  let selected = ctx.selection.issue;
  let names = new Map<string, string>();
  let list: Issue[] = [];
  let rendered = '';
  let pending = false;
  let hoverTimer: ReturnType<typeof setTimeout> | undefined;
  let hoverRow: HTMLElement | null = null;
  let preview: HTMLElement | null = null;
  view.innerHTML = `<div class="vh"><h1>할 일</h1><span class="sub"></span><span class="sp"></span><button type="button" class="btn pri" data-a="add">${icon('plus')}할 일<kbd>N</kbd></button></div>
    <div class="tb"><div class="seg" id="fseg"></div><span class="sp"></span><label class="srch">${icon('search')}<input id="tq" type="search" placeholder="제목·번호·요청자·Step" aria-label="할 일 찾기"></label></div>
    <div class="pscroll" id="tl2" tabindex="0" aria-label="할 일 목록"></div><div class="hint"><span><kbd>J</kbd><kbd>K</kbd>이동</span><span><kbd>X</kbd>완료</span><span><kbd>Enter</kbd>상세</span><span><kbd>N</kbd>빠른 추가</span><span><kbd>/</kbd>찾기</span></div>${addRow('이슈 추가')}`;
  icons(view);
  const box = view.querySelector<HTMLElement>('#tl2')!;
  const seg = view.querySelector<HTMLElement>('#fseg')!;
  const query = view.querySelector<HTMLInputElement>('#tq')!;
  const rowHeight = () => parseFloat(getComputedStyle(box).getPropertyValue('--mi-row')) || 30;
  const report = (error: unknown) => { if (!signal.aborted) notifyError(ctx, error); };
  const quick = () => ctx.open('today', 'quick-add');

  const dismissPreview = () => {
    clearTimeout(hoverTimer);
    hoverRow = null;
    if (preview) closeWithMotion(preview);
    preview = null;
  };
  const renderRows = () => {
    if (signal.aborted || box.querySelector('.edit-in')) return;
    const height = rowHeight();
    const first = list.length > 200 ? Math.max(0, Math.floor(box.scrollTop / height) - 6) : 0;
    const end = list.length > 200 ? Math.min(list.length, first + Math.ceil(box.clientHeight / height) + 12) : list.length;
    const key = `${first}:${end}:${selected}`;
    if (rendered === key) return;
    rendered = key;
    dismissPreview();
    const spacer = (rows: number) => rows > 0 ? `<div class="mi-virtual-space" style="--mi-virtual-rows:${rows}" aria-hidden="true"></div>` : '';
    const markup = list.slice(first, end).map(issue => issueRow(ctx, issue, { planned: true, stepName: names.get(issue.step) })).join('');
    box.innerHTML = list.length ? spacer(first) + markup + spacer(list.length - end) : empty('조건에 맞는 할 일이 없어요');
    box.querySelectorAll<HTMLElement>('[data-iss]').forEach(row => row.classList.toggle('sel', row.dataset.iss === selected));
    icons(box);
  };
  const draw = () => {
    if (signal.aborted) return;
    const all = [...ctx.data.issues.values()].filter(issue => issue.level === 'issue');
    const buckets = groups(ctx, all);
    const term = query.value.trim().toLocaleLowerCase('ko');
    const focused = (view.ownerDocument.activeElement as HTMLElement | null)?.dataset.f;
    view.querySelector('.vh .sub')!.textContent = `이슈 수준 ${all.length}개`;
    seg.innerHTML = (Object.keys(FILTERS) as Filter[]).map(key => `<button type="button" data-f="${key}" class="${filter === key ? 'on' : ''}" aria-pressed="${filter === key}">${FILTERS[key]} <span class="n${key === 'over' && buckets[key].length ? ' warn' : ''}">${buckets[key].length}</span></button>`).join('');
    if (focused && Object.prototype.hasOwnProperty.call(FILTERS, focused)) seg.querySelector<HTMLElement>(`[data-f="${focused}"]`)?.focus();
    list = (buckets[filter] ?? buckets.open).filter(issue => !term || [issue.title, issue.id, issue.requester, issue.step, names.get(issue.step) ?? ''].join(' ').toLocaleLowerCase('ko').includes(term)).sort(dueOrder);
    rendered = '';
    renderRows();
  };
  bindIssueList(box, ctx, draw, signal, id => { selected = id; });
  bindInline(view, ctx, {
    defaults: () => ({ level: 'issue', status: filter === 'done' ? 'done' : 'todo', planned: filter === 'today' ? ctx.today : '' }),
    create: values => ctx.createIssue(values),
    saved: id => offerUndo(view, ctx, `${id} 저장`),
  }, signal);
  view.addEventListener('mi-inline-idle', () => {
    if (box.querySelector('[data-inline-editor]')) return;
    const current = view.ownerDocument.activeElement?.closest<HTMLElement>('[data-inline-id]');
    if (current && box.contains(current)) {
      const index = list.findIndex(issue => issue.id === current.dataset.inlineId);
      const height = rowHeight();
      if (index >= 0) {
        const top = index * height;
        if (top < box.scrollTop) box.scrollTop = top;
        else if (top + height > box.scrollTop + box.clientHeight) box.scrollTop = top + height - box.clientHeight;
      }
    }
    draw();
  }, { signal });
  view.addEventListener('click', event => {
    const key = eventTarget(event, 'button[data-f]')?.dataset.f as Filter | undefined;
    if (key && Object.prototype.hasOwnProperty.call(FILTERS, key)) {
      filter = key;
      box.scrollTop = 0;
      void ctx.data.remember('tasksFilter', filter).catch(report);
      draw();
    }
    if (eventTarget(event, '[data-a="add"]')) quick();
  }, { signal });
  query.addEventListener('input', () => { box.scrollTop = 0; draw(); }, { signal });
  query.addEventListener('keydown', event => {
    if (!event.isComposing && event.keyCode !== 229 && (event.key === 'Escape' || event.key === 'ArrowDown')) {
      event.preventDefault();
      event.stopPropagation();
      box.focus();
    }
  }, { signal });
  root.addEventListener('keydown', event => {
    if (typing(event) || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.code === 'KeyN' || event.key.toLowerCase() === 'n') {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) quick();
      return;
    }
    if (event.key === '/') {
      event.preventDefault();
      event.stopPropagation();
      query.focus();
      query.select();
      return;
    }
    if (eventTarget(event, '[data-inline-add], [data-inline-field], [data-inline-editor]') ||
        eventTarget(event, 'button') && event.key === 'Enter') return;
    const index = list.findIndex(issue => issue.id === selected);
    const key = event.key.toLowerCase();
    const current = list[index];
    if (['j', 'k', 'arrowdown', 'arrowup'].includes(key) && list.length) {
      const next = Math.max(0, Math.min(list.length - 1, index + (key === 'j' || key === 'arrowdown' ? 1 : -1)));
      selected = list[next].id;
      const top = next * rowHeight();
      if (top < box.scrollTop) box.scrollTop = top;
      else if (top + rowHeight() > box.scrollTop + box.clientHeight) box.scrollTop = top + rowHeight() - box.clientHeight;
      box.focus({ preventScroll: true });
      renderRows();
      ctx.select({ issue: selected });
    } else if (key === 'f2' && current) {
      box.querySelector<HTMLButtonElement>(`[data-inline-id="${CSS.escape(current.id)}"][data-inline-field=title]`)?.click();
    } else if (key === 'x' && current && !pending) {
      pending = true;
      void toggleIssue(ctx, current, view).then(draw, report).finally(() => { pending = false; });
    } else if (key === 'enter' && current) {
      if (event.shiftKey) {
        const note = [...ctx.data.notes.values()].find(note => note.issue === current.id);
        ctx.open('note', note?.id ?? current.path);
      } else inspect(ctx, current);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }, { signal });
  box.addEventListener('scroll', () => { dismissPreview(); renderRows(); }, { signal, passive: true });
  box.addEventListener('pointerover', event => {
    const row = eventTarget(event, '[data-iss]');
    if (!row || hoverRow === row || box.querySelector('.edit-in')) return;
    dismissPreview();
    hoverRow = row;
    hoverTimer = setTimeout(async () => {
      const issue = ctx.data.issues.get(row.dataset.iss ?? '');
      if (!issue) return;
      try {
        const text = await ctx.data.read(issue.path);
        if (signal.aborted || hoverRow !== row || !row.isConnected || !text) return;
        const memo = splitDocument(text).lines.map(line => line.text).join('\n').trim().slice(0, 480);
        if (!memo) return;
        preview = view.ownerDocument.createElement('div');
        preview.className = 'pop mi-task-preview';
        preview.setAttribute('role', 'tooltip');
        preview.innerHTML = `<div class="pt">${escapeHTML(issue.title)}</div><div>${escapeHTML(memo)}</div>`;
        const rect = row.getBoundingClientRect();
        preview.style.left = `${rect.left}px`;
        preview.style.top = `${rect.bottom}px`;
        view.append(preview);
        const screenHeight = view.ownerDocument.documentElement.clientHeight;
        if (preview.getBoundingClientRect().bottom > screenHeight) {
          preview.classList.add('mi-above');
          preview.style.top = `${Math.max(0, rect.top - preview.offsetHeight)}px`;
        }
        openWithMotion(preview);
      } catch (error) { report(error); }
    }, 600);
  }, { signal });
  box.addEventListener('pointerout', event => {
    if (!hoverRow?.contains(event.relatedTarget as Node | null)) dismissPreview();
  }, { signal });
  const observer = new ResizeObserver(() => renderRows());
  observer.observe(box);
  const density = new MutationObserver(() => { rendered = ''; renderRows(); });
  density.observe(root, { attributes: true });
  const unsubscribe = ctx.data.subscribe(path => { if (!path || path.startsWith('MI/이슈/')) draw(); });
  void loadSteps(ctx).then(steps => { names = stepNames(steps); draw(); }, report);
  draw();
  return () => { controller.abort(); observer.disconnect(); density.disconnect(); unsubscribe(); dismissPreview(); };
};
