import { issueTone, loadTones } from '../ui/tones';
import { Menu } from 'obsidian';
import { command, showMenu } from '../ui/menu';
import { tomorrowKey } from './issueMenu';
import { emptyAction } from '../ui/empty';
import { bindFilterEscape } from './filterEscape';
import { listContext } from '../actions';
import { closeWithMotion, openWithMotion } from '../ui/motion';
import { listHistory } from '../ui/undoToast';
import { keyboard, restoreFocus, type Issue, type Render } from '../contract';
import { dDay } from '../core/dates';
import { inScope, todaySummary, todayCounts } from '../core/today';
import { splitDocument } from '../core/journal/link';
import { bindIssueList, dueOrder, escapeHTML, eventTarget, icon, icons, inspect, issueMeta, issueRow, listSteps, notifyError, stepNames, toggleIssue, viewRoot } from './today';
import { addRow, bindInline, newIssueFill } from './issueInline';
import { offerUndo } from './structure/dialogs';
import { openLinkedNote } from './noteIssue';

const FILTERS = { open: '열림', today: '오늘', week: '7일 내 납기', over: '지남', mark: '★ !', done: '완료' } as const;
type Filter = keyof typeof FILTERS;

// Native history replaces the view, but the leaf still owns its list position.
const positions = new WeakMap<Element, { selected?: string; top: number; filter: Filter; query: string }>();

function groups(today: string, all: Issue[]): Record<Filter, Issue[]> {
  const open = all.filter(issue => issue.status !== 'done');
  return {
    open, today: open.filter(issue => issue.planned === today),
    week: open.filter(issue => (dDay(issue.due, today) ?? Infinity) <= 7),
    over: open.filter(issue => (dDay(issue.due, today) ?? 0) < 0),
    mark: open.filter(issue => issue.mark), done: all.filter(issue => issue.status === 'done'),
  };
}

export const renderTasks: Render = (host, owner) => {
  const ctx = listContext(owner);
  const view = viewRoot(host);
  view.classList.add('mi-tasks');
  const root = view.closest<HTMLElement>('.mi-root') ?? view;
  const controller = new AbortController();
  const { signal } = controller;
  listHistory(root,ctx,signal);
  const leaf = root.closest('.workspace-leaf') ?? root;
  const position = positions.get(leaf);
  let filter = position?.filter ?? ctx.data.state<Filter>('tasksFilter', 'open');
  let selected = position?.selected && ctx.data.issues.has(position.selected) ? position.selected : ctx.selection.issue;
  let names = new Map<string, string>();
  let list: Issue[] = [];
  let rendered = '';
  let windowMarkup = '';
  let finishRows: (() => void) | undefined;
  let pending = false;
  let hoverTimer: ReturnType<typeof setTimeout> | undefined;
  let hoverRow: HTMLElement | null = null;
  let preview: HTMLElement | null = null;
  view.innerHTML = `<div class="vh"><h1>할 일</h1><span class="sub"></span><button type="button" class="btn" data-task-scope aria-haspopup="menu">범위${icon('chevd')}</button><span class="sp"></span><button type="button" class="btn pri" data-a="add">${icon('plus')}이슈 추가<kbd>N</kbd></button></div>
    <div class="tb"><div class="seg" id="fseg"></div><span class="sp"></span><label class="srch">${icon('search')}<input id="tq" type="search" placeholder="제목·번호·요청자·Step" aria-label="할 일 찾기"></label></div>
    ${addRow('이슈 추가', undefined, '할 일 제목')}
    <div class="pscroll" id="tl2" tabindex="0" aria-label="할 일 목록"></div><div class="hint"><span><kbd>J</kbd><kbd>K</kbd>이동</span><span><kbd>X</kbd>완료</span><span><kbd>Enter</kbd>상세 열기</span><span><kbd>N</kbd>이슈 추가</span><span><kbd>/</kbd>찾기</span></div>`;
  icons(view);
  const box = view.querySelector<HTMLElement>('#tl2')!;
  const fill = newIssueFill(box, signal);
  const seg = view.querySelector<HTMLElement>('#fseg')!;
  const query = view.querySelector<HTMLInputElement>('#tq')!;
  query.value = position?.query ?? '';
  let scrollTop = position?.top ?? 0;
  const rowHeight = () => parseFloat(getComputedStyle(box).getPropertyValue('--mi-row')) || 30;
  const report = (error: unknown) => { if (!signal.aborted) notifyError(ctx, error); };
  const entry = view.querySelector<HTMLElement>('[data-inline-add]')!;
  entry.hidden = true;
  let returnTo: HTMLElement | null = box;
  const quick = () => {
    if (entry.hidden) returnTo = view.querySelector<HTMLElement>(':focus');
    dismissPreview();
    entry.hidden = false;
    inline.focusAdd();
  };

  const dismissPreview = () => {
    clearTimeout(hoverTimer);
    hoverRow = null;
    if (preview) closeWithMotion(preview);
    preview = null;
  };
  const renderRows = () => {
    if (signal.aborted || box.querySelector('.edit-in,[data-inline-editor]')) return;
    let first = 0, end = list.length;
    if (list.length > 200) {
      if (!shown && !position?.top && !box.childElementCount) return;
      const viewport = box.clientHeight;
      if (!viewport) return;
      const height = rowHeight();
      const top = Math.floor(box.scrollTop / height);
      // Paint less on entry, but retain the full buffer in both scroll directions.
      first = Math.max(0, top - 6);
      end = Math.min(list.length, first + Math.ceil(viewport / height) + (top ? 12 : 4));
    }
    const key = `${first}:${end}`;
    if (rendered === key) return;
    rendered = key;
    dismissPreview();
    const spacer = (rows: number) => rows > 0 ? `<div class="mi-virtual-space" style="--mi-virtual-rows:${rows}" aria-hidden="true"></div>` : '';
    const markup = (start: number, stop: number) => list.slice(start, stop).map(issue =>
      issueRow(ctx, issue, { planned: true, stepName: names.get(issue.step) })).join('');
    const decorate = (part: HTMLElement) => {
      part.querySelectorAll<HTMLElement>('[data-iss]').forEach(row => row.classList.toggle('sel', row.dataset.iss === selected));
      icons(part);
    };
    // Keep all titles searchable and printable. Seed the viewport plus
    // overscan, then attach distant rows in small skippable subtrees.
    const win = view.ownerDocument.defaultView!;
    const medium = list.length > 60 && list.length <= 200;
    const split = medium && !scrollTop && !query.value ? 28 : end;
    finishRows = undefined;
    box.classList.toggle('mi-long-list', medium);
    const previous = box.querySelector<HTMLElement>(':focus');
    const html = list.length ? spacer(first) + markup(first, split) + spacer(list.length - split) :
      query.value.trim() || filter!=='open'
        ? emptyAction('조건에 맞는 할 일이 없어요.','조건 해제','data-clear-tasks')
        : emptyAction('할 일이 없어요. 첫 할 일을 적어 보세요.','이슈 추가','data-start-task');
    if (list.length > 200 && html === windowMarkup) return;
    windowMarkup = list.length > 200 ? html : '';
    const id = previous?.closest<HTMLElement>('[data-iss]')?.dataset.iss;
    box.innerHTML = html;
    decorate(box);
    if (previous) {
      const cell = previous.dataset.inlineField;
      const row = id && box.querySelector<HTMLElement>('[data-iss="'+CSS.escape(id)+'"]');
      const selector = cell ? '[data-inline-field="'+CSS.escape(cell)+'"]' : '[data-a=toggle]';
      restoreFocus(row && row.querySelector<HTMLElement>(selector) || box);
    }
    if (split < end) {
      const tail = box.lastElementChild as HTMLElement;
      let start = split;
      const append = (all = false) => {
        if (signal.aborted || finishRows !== finish) return;
        const stop = all ? end : Math.min(start+8,end);
        const part = box.ownerDocument.createElement('div');
        part.className = 'mi-task-tail';
        part.style.setProperty('--mi-virtual-rows',String(stop-start));
        part.innerHTML = markup(start,stop);
        decorate(part);
        tail.before(part);
        start = stop;
        if (start === end) {
          finishRows = undefined;
          tail.remove();
        } else {
          tail.style.setProperty('--mi-virtual-rows',String(end-stop));
          win.requestAnimationFrame(()=>append());
        }
      };
      const finish = () => append(true);
      finishRows = finish;
      win.requestAnimationFrame(()=>append());
    }
  };
  const scopeButton = view.querySelector<HTMLButtonElement>('[data-task-scope]')!;
  const currentScope = () => ctx.data.state('todayScope', {all:false, marked:false});
  scopeButton.addEventListener('click', () => {
    const menu = new Menu();
    const scope = currentScope();
    const choose = (next: typeof scope) => {
      void ctx.data.remember('todayScope', next).then(() => {
        box.scrollTop = 0;
        draw();
        ctx.refresh();
      }).catch(report);
    };
    for (const all of [false,true]) {
      const next = {...scope, all};
      const totals = todayCounts(ctx.data.issues.values(), ctx.today, ctx.me, next);
      command(menu, (all ? '모두' : '나와 미지정') + ' · 지남 ' + totals.overdue, () => choose(next),
        { checked: all === (!ctx.me || scope.all), disabled: !all && !ctx.me });
    }
    menu.addSeparator();
    command(menu, '중요·긴급만 보기', () => choose({...scope, marked:!scope.marked}), { checked: scope.marked });
    showMenu(menu, scopeButton);
  }, {signal});
  const draw = () => {
    if (signal.aborted) return;
    const scope = currentScope();
    const all = [...ctx.data.issues.values()].filter(issue => inScope(issue,ctx.me,scope));
    const buckets = groups(ctx.today, all);
    const term = query.value.trim().toLocaleLowerCase('ko');
    const focused = seg.querySelector<HTMLElement>(':focus')?.dataset.f;
    const label = (!ctx.me || scope.all ? '모두' : '나와 미지정') + (scope.marked ? ' · 중요' : '');
    const totals = todayCounts(all,ctx.today);
    view.querySelector('.vh .sub')!.textContent = '열림 '+buckets.open.length+'개 · 전체 '+all.length+'개 · '+label+' · '+todaySummary(totals)+' · 지남 '+totals.overdue;
    seg.innerHTML = (Object.keys(FILTERS) as Filter[]).map(key => `<button type="button" data-f="${key}" class="${filter === key ? 'on' : ''}" aria-pressed="${filter === key}">${FILTERS[key]} <span class="n${key === 'over' && buckets[key].length ? ' warn' : ''}">${buckets[key].length}</span></button>`).join('');
    if (focused) restoreFocus(seg.querySelector<HTMLElement>(`[data-f="${CSS.escape(focused)}"]`));
    list = (buckets[filter] ?? buckets.open).filter(issue => !term || [issue.title, issue.id, issue.requester, issue.step, names.get(issue.step) ?? ''].join(' ').toLocaleLowerCase('ko').includes(term)).sort(dueOrder);
    rendered = '';
    renderRows();
  };
  bindIssueList(box, ctx, draw, signal, id => { selected = id; });
  const inline = bindInline(view, ctx, {
    titleFocus: box,
    cancelAdd(hasDraft) {
      entry.hidden = true;
      if (!restoreFocus(returnTo)) restoreFocus(box);
      if (hasDraft) ctx.notify('입력한 내용이 남아 있어요. 이슈 추가를 다시 여세요.');
    },
    defaults: () => ({ level: 'issue', status: filter === 'done' ? 'done' : 'todo', planned: filter === 'today' ? ctx.today : '',
      ...(currentScope().marked || filter === 'mark' ? { mark: 'star' as const } : {}) }),
    create: values => ctx.createIssue(values),
    saved(id, created) {
      offerUndo(view, ctx, id + ' 저장');
      if (!created) return;
      queueMicrotask(() => {
        if (signal.aborted) return;
        const index = list.findIndex(issue => issue.id === id);
        if (index < 0) return fill.outside(ctx, id);
        renderRows();
        const row = box.querySelector<HTMLElement>('[data-iss="' + CSS.escape(id) + '"]');
        if (row) fill.show(row, id, false);
      });
    },
  }, signal);
  view.addEventListener('mi-inline-idle', event => {
    if (box.querySelector('[data-inline-editor]')) return;
    const active = view.ownerDocument.activeElement;
    const current = active?.closest<HTMLElement>('[data-inline-id]');
    if (active === box) selected = (event as CustomEvent<string | undefined>).detail || selected;
    const id = active === box ? selected : current && box.contains(current) ? current.dataset.inlineId : '';
    if (id) {
      const index = list.findIndex(issue => issue.id === id);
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
    if (eventTarget(event,'[data-clear-tasks]')) {
      query.value = '';
      seg.querySelector<HTMLButtonElement>('[data-f=open]')!.click();
      query.focus();
    }
    if (eventTarget(event,'[data-start-task]')) {
      const open = view.querySelector<HTMLButtonElement>('[data-inline-open]');
      if (open && !open.hidden) open.click();
      else view.querySelector<HTMLInputElement>('[data-inline-input=title]')?.focus();
    }
    const key = eventTarget(event, 'button[data-f]')?.dataset.f as Filter | undefined;
    if (key && Object.prototype.hasOwnProperty.call(FILTERS, key)) {
      filter = key;
      box.scrollTop = 0;
      void ctx.data.remember('tasksFilter', filter).catch(report);
      draw();
    }
    if (eventTarget(event, '[data-a="add"]')) quick();
  }, { signal });
  bindFilterEscape(query, box);
  view.addEventListener('mi-query-context', draw, { signal });
  query.addEventListener('input', () => { box.scrollTop = 0; draw(); }, { signal });
  query.addEventListener('keydown', event => {
    if (keyboard(event,query)==='editor' && event.key === 'ArrowDown') {
      event.preventDefault();
      event.stopPropagation();
      box.focus();
    }
  }, { signal });
  root.addEventListener('keydown', event => {
    if (keyboard(event,root)!=='list' || event.metaKey || event.ctrlKey || event.altKey) return;
    finishRows?.();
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
    const edge = event.key === 'Home' || event.key === 'End';
    if (edge ? !box.contains(event.target as Node) :
        eventTarget(event, '[data-inline-add], [data-inline-field], [data-inline-editor]') ||
        eventTarget(event, 'button') && event.key === 'Enter') return;
    const index = list.findIndex(issue => issue.id === selected);
    const key = event.key.toLowerCase();
    const current = list[index];
    if (tomorrowKey(event,ctx,view,current?.id)) return;
    if (list.length && (edge || ['j', 'k', 'arrowdown', 'arrowup'].includes(key))) {
      const next = edge ? (key === 'home' ? 0 : list.length - 1) : Math.max(0, Math.min(list.length - 1, index + (key === 'j' || key === 'arrowdown' ? 1 : -1)));
      const height = rowHeight();
      const top = next * height;
      if (top < box.scrollTop) box.scrollTop = top;
      else if (top + height > box.scrollTop + box.clientHeight) box.scrollTop = top + height - box.clientHeight;
      restoreFocus(box);
      scrollTop = box.scrollTop;
      selected = list[next].id;
      const row = box.querySelector(`[data-iss="${CSS.escape(selected)}"]`);
      if (!row) renderRows();
      else if (!row.classList.contains('sel')) {
        box.querySelector('.ir.sel')?.classList.remove('sel');
        row.classList.add('sel');
      }
      ctx.select({ issue: selected });
    } else if (key === 'f2' && current) {
      box.querySelector<HTMLButtonElement>(`[data-inline-id="${CSS.escape(current.id)}"][data-inline-field=title]`)?.click();
    } else if (key === 'x' && current && !pending) {
      pending = true;
      void toggleIssue(ctx, current, view).then(draw, report).finally(() => { pending = false; });
    } else if (key === 'enter' && current) {
      if (event.shiftKey) {
        if (!openLinkedNote(ctx,current,host.ownerDocument)) ctx.open('note',current.path);
      } else inspect(ctx, current);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }, { signal });
  box.addEventListener('scroll', () => { scrollTop = box.scrollTop; finishRows?.(); dismissPreview(); renderRows(); }, { signal, passive: true });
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
  let shown = false, stale = false;
  const observer = new ResizeObserver(([entry]) => {
    shown = entry.contentRect.height > 0;
    if (!shown) return;
    if (stale) { stale = false; draw(); }
    else renderRows();
  });
  observer.observe(box);
  const density = new MutationObserver(renderRows);
  density.observe(root, { attributeFilter: ['data-density', 'data-line-spacing'] });
  const unsubscribe = ctx.data.subscribe(path => {
    if (path && !path.startsWith('MI/이슈/')) return;
    if (shown && box.checkVisibility()) return draw();
    stale = true;
    if (shown) {
      shown = false;
      observer.unobserve(box);
      observer.observe(box);
    }
  });
  if (ctx.data.plans.size) void Promise.all([listSteps(ctx),loadTones(ctx.data)]).then(([steps]) => {
    if (signal.aborted) return;
    names = stepNames(steps);
    if (query.value.trim()) return draw();
    if (list.length > 200 && !box.querySelector('[data-inline-editor]')) {
      rendered = '';
      return renderRows();
    }
    for (const row of box.querySelectorAll<HTMLElement>('[data-iss]')) {
      const issue = ctx.data.issues.get(row.dataset.iss!);
      const meta = row.querySelector('.mi-inline-meta .meta');
      const ring = row.querySelector<HTMLElement>('.ck .mi-ring');
      if (issue && ring) ring.dataset.tone = String(issueTone(ctx.data,issue));
      if (issue && meta && names.has(issue.step)) meta.textContent = issueMeta(issue, true, names.get(issue.step), ctx.today);
    }
  }, report);
  draw();
  if (position) {
    if (position.top) {
      box.scrollTop = position.top;
      renderRows();
    }
    if (selected && selected !== ctx.selection.issue && list.some(issue => issue.id === selected)) ctx.select({issue:selected});
  }
  return () => {
    positions.set(leaf, { selected, top: box.clientHeight ? box.scrollTop : scrollTop, filter, query: query.value });
    controller.abort(); observer.disconnect(); density.disconnect(); unsubscribe(); dismissPreview();
  };
};
