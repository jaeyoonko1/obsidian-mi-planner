import { frameResize } from '../util/frameResize';
import { issueTone, loadTones } from '../ui/tones';
import { ring } from '../ui/ring';
import { emptyAction } from '../ui/empty';
import { listHistory } from '../ui/undoToast';
import { keyboard, restoreFocus, type Context, type Issue, type Render } from '../contract';
import { changeIssues, listContext } from '../actions';
import { cardDragStarted, moveRanks, parseKanban, rankedIds, serializeKanban, targetStatus, type BoardFile, type Column, type Lane } from '../core/kanban';
import { ISSUE_PRIORITY_LABELS, ISSUE_STATUS_LABELS } from '../core/model';
import { parseQuery, runQuery, type Expr, type Query, type Row, type Snapshot, type Status } from '../core/query';
import { loadRows } from '../data/index';
import { splitDocument } from '../data/markdown';
import { missingUser, mountFilters, queryRef, filterState } from './issueFilters';
import { addRow, bindInline, editCell, newIssueFill } from './issueInline';
import { showDialog } from './structure/dialogs';
import { bindIssueMenu, tomorrowKey } from './issueMenu';
import { escapeHTML as esc, eventTarget, icon, icons, markHTML, viewRoot } from './today';

import { gridEntry } from './gridEntry';
import { bindIcons, levelIcon } from './structure/render';

const virtualThreshold = 40;
const lastCard = new WeakMap<Context['data'], string>();
const path = 'MI/.mi/kanban.json';
const modes = { none: '없음', assignee: '담당자', product: '제품', priority: '우선순위' };
const quick = [
  ['내 담당', 'assignee = currentUser()'],
  ['미완료', 'status != done'],
  ['납기 지남', 'status != done AND due < now()'],
  ['중요·긴급', 'mark IN (star, urgent)'],
];
const statuses = Object.keys(ISSUE_STATUS_LABELS) as Status[];
type Base = Snapshot<BoardFile>;
type Group = { key: string; name: string; rows: Row[][] };
type StepChoice = { id: string; label: string; product: string };

function withQuick(query: Query, active: Set<number>): Query {
  let where: Expr | null = query.where;
  for (const index of active) {
    const parsed = parseQuery(quick[index][1]);
    if (!parsed.ok) throw new Error(parsed.error.message);
    const right = parsed.value.where!;
    where = where ? { kind: 'and', left: where, right } : right;
  }
  return { where, order: query.order };
}

function writeBoard(base: Base, value: BoardFile) {
  const result = serializeKanban(value);
  if (!result.ok) throw new Error(result.error.message);
  return { path, expected: base.raw, text: result.value };
}

function configure(root: HTMLElement, base: Base, save: (next: BoardFile) => Promise<void>) {
  const dialog = showDialog(root, '열 설정',
    '<p>열마다 상태를 지정하세요. 다른 열에서 옮기거나 추가할 때 첫 상태를 사용해요.</p>' +
    '<div class="kb-configs"></div><button type="button" class="btn" data-new>열 추가</button>', async () => {
      const columns = [...list.querySelectorAll<HTMLElement>('[data-kb-config]')].map(el => {
        const first = el.querySelector('select')!.value;
        const assigned = checked(el);
        const limit = el.querySelector<HTMLInputElement>('[data-wip]')!;
        return {
          id: el.dataset.kbConfig!, name: el.querySelector<HTMLInputElement>('[data-name]')!.value.trim(),
          statuses: assigned.sort((a, b) => Number(b === first) - Number(a === first)),
          wip: limit.value === '' ? null : Number(limit.value),
        };
      });
      await save({ ...base.value, columns });
    });
  const list = dialog.querySelector<HTMLElement>('.kb-configs')!;
  let composing = false;
  dialog.addEventListener('compositionstart', () => { composing = true; });
  dialog.addEventListener('compositionend', () => { queueMicrotask(() => { composing = false; }); });
  dialog.addEventListener('submit', event => {
    if (composing) { event.preventDefault(); event.stopPropagation(); }
  }, true);
  const checked = (el: HTMLElement) => [...el.querySelectorAll<HTMLInputElement>('input:checked')].map(input => input.value as Status);
  function options(el: HTMLElement, first = el.querySelector('select')!.value) {
    el.querySelector('select')!.innerHTML = checked(el).map(s =>
      `<option value="${s}"${s === first ? ' selected' : ''}>${ISSUE_STATUS_LABELS[s]}</option>`).join('');
  }
  function append(col: Column) {
    const el = root.ownerDocument.createElement('div');
    el.dataset.kbConfig = col.id;
    el.innerHTML = `<div><input type="text" data-name aria-label="열 이름" placeholder="열 이름" value="${esc(col.name)}">
      <label>WIP 제한 <input data-wip type="number" min="1" step="1" placeholder="없음" value="${col.wip ?? ''}"></label>
      <button class="ib" type="button" aria-label="왼쪽으로" data-left>←</button>
      <button class="ib" type="button" aria-label="오른쪽으로" data-right>→</button>
      <button class="ib" type="button" aria-label="열 삭제" data-remove>×</button></div>
      <div>${statuses.map(s => `<label><input type="checkbox" value="${s}"${col.statuses.includes(s) ? ' checked' : ''}>${ISSUE_STATUS_LABELS[s]}</label>`).join('')}
      <label>첫 상태 <select></select></label></div>`;
    options(el, col.statuses[0]);
    list.append(el);
  }
  base.value.columns.forEach(append);
  dialog.addEventListener('change', e => {
    const el = eventTarget(e, 'input[type=checkbox]')?.closest<HTMLElement>('[data-kb-config]');
    if (el) options(el);
  });
  dialog.addEventListener('click', e => {
    const btn = eventTarget(e, 'button');
    if (!btn) return;
    if (btn.hasAttribute('data-new')) {
      append({ id: crypto.randomUUID(), name: '', statuses: [], wip: null });
      list.lastElementChild!.querySelector('input')!.focus();
    }
    const el = btn.closest<HTMLElement>('[data-kb-config]');
    if (!el) return;
    if (btn.hasAttribute('data-remove')) el.remove();
    if (btn.hasAttribute('data-left')) el.previousElementSibling?.before(el);
    if (btn.hasAttribute('data-right')) el.nextElementSibling?.after(el);
    if (btn.isConnected) btn.focus();
  });
}

function hasMeta(issue: Issue): boolean {
  return !!(issue.assignee?.trim() || issue.due || issue.priority === 'high' || issue.priority === 'low');
}

function card(issue: Issue, today: string, mark: string, levels: ReturnType<Context['levels']>, tone:number): string {
  const id = esc(issue.id);
  const assignee = issue.assignee?.trim() ? '<div data-kb-field="assignee">' + editCell(issue, 'assignee') + '</div>' : '';
  const due = issue.due ? `<div data-kb-field="due">${editCell(issue, 'due', undefined, false, {today})}</div>` : '';
  const priority = issue.priority === 'high' || issue.priority === 'low' ?
    `<div data-kb-field="priority">${editCell(issue, 'priority')}</div>` : '';
  return `<article class="kb-card"${mark} data-kb-card="${id}">
    <div><span title="${ISSUE_STATUS_LABELS[issue.status]}">${ring(issue.status,tone)}</span>${issue.level === 'issue' ? '' : levelIcon(levels.find(level => level.key === issue.level))}<button type="button" data-kb-field="key" title="상세 열기">${id}</button>
      <span data-kb-field="mark">${markHTML(issue.mark)}</span><span class="sp"></span>
      <button class="ib" type="button" aria-label="${id} 이동" title="끌어서 이동 · Space로 위치 선택" data-kb-grip>${icon('grip')}</button></div>
    <div data-kb-field="title">${editCell(issue, 'title')}</div>
    ${hasMeta(issue) ? `<div class="kb-meta">${assignee}${due}${priority}</div>` : ''}
  </article>`;
}

function groupsFor(board: BoardFile, rows: Row[], columnIndex: Map<Status, number>): Group[] {
  const groups = new Map<string, Group>();
  function group(key: string, name: string) {
    if (!groups.has(key)) groups.set(key, { key, name, rows: board.columns.map(() => []) });
    return groups.get(key)!;
  }
  if (board.lane === 'priority') {
    for (const [id, label] of Object.entries(ISSUE_PRIORITY_LABELS)) group(id, label);
  }
  for (const { issue, ref } of rows) {
    if (board.lane === 'product' && ref?.productId) group(ref.productId, ref.productName);
    if (board.lane === 'assignee' && issue.assignee) group(issue.assignee, issue.assignee);
  }
  if (board.lane !== 'priority') group('', board.lane === 'none' ? '' : board.lane === 'product' ? '미연결' : '미지정');
  for (const row of rows) {
    const key = board.lane === 'product' ? row.ref?.productId : board.lane === 'priority' ? row.issue.priority :
      board.lane === 'assignee' ? row.issue.assignee : '';
    groups.get(key || '')!.rows[columnIndex.get(row.issue.status)!].push(row);
  }
  return [...groups.values()];
}

async function stepChoices(ctx: Context): Promise<StepChoice[]> {
  const plans = [...ctx.data.plans.values()];
  const lists = await Promise.all(plans.map(plan => ctx.data.steps(plan.id)));
  const unique = new Map<string, StepChoice | null>();
  lists.forEach((steps, i) => {
    const plan = plans[i];
    for (const step of steps) if (step.kind === 'mi' && step.id) {
      unique.set(step.id, unique.has(step.id) ? null :
        { id: step.id, label: `${plan.plan} · ${step.code} ${step.name}`, product: plan.productId });
    }
  });
  return [...unique.values()].filter((step): step is StepChoice => step !== null);
}

type Cell = {
  root: HTMLElement; list: HTMLElement; inline: ReturnType<typeof bindInline>; abort: AbortController;
  column: Column; key: string; rows: Row[]; start: number; end: number; day: string;
  metaCounts: number[];
};
type Move = {
  base: Base; source: Cell; issue: Issue; items: Issue[]; original: Promise<(string | Error)[]>; dest: Cell;
  anchor: Issue | null; side: 'before' | 'after'; keyboard: boolean; rank: string[];
};

export const renderKanban: Render = (host, owner, ref) => {
  const ctx = listContext(owner);
  const root = viewRoot(host);
  const doc = root.ownerDocument;
  const win = doc.defaultView!;
  const controller = new AbortController();
  const { signal } = controller;
  const history = listHistory(root.closest<HTMLElement>('.mi-root') ?? root,ctx,signal);
  const memory = filterState(ctx,'kanban',ref,signal);
  const parsed = memory.parsed;
  let restoreScroll = memory.initial;
  let query: Query = parsed.ok ? parsed.value : { where: null, order: [] };
  let invalidRef = !parsed.ok;
  let rows: Row[] = [];
  let base: Base | undefined;
  let rank: string[] = [];
  let choices: Promise<StepChoice[]> | undefined;
  let steps: StepChoice[] = [];
  let cells = new Map<string, Cell>();
  const elements = new WeakMap<Element, Cell>();
  let move: Move | undefined;
  const selected = new Set<string>();
  let sourceCell: Cell | undefined;
  let lift: HTMLElement | undefined;
  let offsetX = 0, offsetY = 0;
  function paintSelection(list: HTMLElement) {
    for (const card of list.querySelectorAll<HTMLElement>('[data-kb-card]')) {
      const id = card.dataset.kbCard!;
      card.classList.toggle('kb-selected',selected.has(id));
      card.classList.toggle('kb-source',!!lift && (id === move?.issue.id || selected.has(id)));
    }
  }
  let composing = false;
  let saving = false;
  let generation = 0;
  let pending = false;
  const fill = newIssueFill(root, signal);
  let createdId = '';
  let savedId = '';
  let focusId = '';
  let announcement = '';
  const active = new Set<number>(Array.isArray(memory.initial?.quick) ?
    memory.initial.quick.filter(i=>Number.isInteger(i) && i>=0 && i<quick.length) : []);

  root.innerHTML = `<div class="mi-kanban">
    <div class="vh"><h1>칸반</h1><span class="sub"></span><span class="sp"></span>
      <button class="btn" type="button" data-kb="search">${icon('search')}검색에서 보기</button>
      <button class="btn" type="button" data-kb="settings">${icon('cols')}열 설정</button></div>
    <div class="kb-filters"></div>
    <div class="tb"><div class="seg">${quick.map(([name], i) => `<button type="button" aria-pressed="false" data-quick="${i}">${name}</button>`).join('')}</div>
      <span class="sp"></span><button type="button" class="btn" data-kb="manual">수동 순서</button>
      <label class="kb-lane">스윔레인 <select data-kb-lane>${Object.entries(modes).map(([id, label]) => `<option value="${id}">${label}</option>`).join('')}</select>${icon('chevd')}</label></div>
    <div class="kb-error" role="alert" hidden><span></span> <button class="btn" type="button" data-kb="reload">다시 불러오기</button></div>
    <div data-kb-empty hidden></div>
    <div class="kb-grid" tabindex="-1"><div class="kb-measure" aria-hidden="true"><div></div></div><div class="kb-heads"></div><div class="kb-body"></div></div>
    <div class="kb-live" role="status" aria-live="polite"></div>
    <div class="hint"><span><kbd>↑↓←→</kbd>탐색</span><span><kbd>Enter</kbd>상세 열기</span><span><kbd>F2</kbd>제목</span><span><kbd>Space</kbd>이동</span><span><kbd>Esc</kbd>취소</span></div>
  </div>`;
  icons(root);
  const grid = root.querySelector<HTMLElement>('.kb-grid')!;
  bindIssueMenu(grid, ctx, signal, {
    selector: '[data-kb-card]',
    id: card => card.dataset.kbCard!,
    current: () => grid.querySelector(`[data-kb-card="${CSS.escape(ctx.selection.issue ?? '')}"]`),
  });
  const measure = grid.querySelector<HTMLElement>('.kb-measure')!;
  const body = grid.querySelector<HTMLElement>('.kb-body')!;
  const heads = grid.querySelector<HTMLElement>('.kb-heads')!;
  const lane = root.querySelector<HTMLSelectElement>('[data-kb-lane]')!;
  const bar = root.querySelector<HTMLElement>('.kb-filters')!;
  const error = root.querySelector<HTMLElement>('.kb-error')!;
  const live = root.querySelector<HTMLElement>('.kb-live')!;
  const settings = root.querySelector<HTMLButtonElement>('[data-kb=settings]')!;
  const manual = root.querySelector<HTMLButtonElement>('[data-kb=manual]')!;
  const search = root.querySelector<HTMLButtonElement>('[data-kb=search]')!;
  function syncSearch(valid = !bar.hasAttribute('data-query-invalid')) {
    search.disabled = !valid || invalidRef || !!missingUser(withQuick(query, active), ctx.me);
  }
  bar.addEventListener('mi-query-validity', event => syncSearch((event as CustomEvent).detail.valid), { signal });
  function savePosition() {
    if (invalidRef || restoreScroll || !grid.clientHeight) return;
    const columns:Record<string,number> = {};
    for (const [key,cell] of cells) if (cell.list.scrollTop) columns[key] = cell.list.scrollTop;
    memory.save(query,grid,active,columns);
  }
  grid.addEventListener('scroll',savePosition,{capture:true,passive:true,signal});
  function changedFilters() {
    restoreScroll = null;
    draw();
    savePosition();
  }
  const filters = mountFilters(bar, ctx, { results: grid, initial: query, invalidRef, rows: () => rows, apply: (q, reset) => {
    if (reset) active.clear();
    invalidRef = false;
    savedId = announcement = '';
    query = q;
    changedFilters();
  } }, signal);
  function say(text: string) { live.textContent = text; }
  function problem(message: string) {
    error.hidden = !message;
    error.querySelector('span')!.textContent = message;
    settings.disabled = lane.disabled = !!message || !base || saving;
  }
  function detail(id: string) { ctx.select({ issue: id }); ctx.open('inspector', id); }
  function afterSave(id: string, created: boolean) {
    history();
    if (created) createdId = id;
    announcement = '';
    savedId = id;
    schedule();
  }
  function makeCell(column: Column, key: string, mode: Lane): Cell {
    const el = doc.createElement('section');
    el.dataset.kbColumn = column.id;
    if (column.statuses.includes('doing')) el.dataset.kbDoing = '';
    const product = mode === 'product' && key;
    el.innerHTML = `<div class="kb-list"></div><div class="kb-add">${addRow(`${column.name} 이슈 추가`, {
      openLabel: '이슈 추가',
      hint: `상태 · ${ISSUE_STATUS_LABELS[targetStatus(column)]}`,
      extra: product ? '<select aria-label="제품 Step"></select>' : '',
    })}</div>`;
    const list = el.querySelector<HTMLElement>('.kb-list')!;
    const select = el.querySelector<HTMLSelectElement>('[aria-label="제품 Step"]');
    const abort = new AbortController();
    const defaults = (): Partial<Issue> => ({
      level: 'issue', status: targetStatus(column),
      ...(mode === 'assignee' && { assignee: key }),
      ...(mode === 'priority' && { priority: key as Issue['priority'] }),
      ...(select && { step: select.value }),
    });
    const inline = bindInline(el, ctx, {
      draftId: () => JSON.stringify([column.id,mode,key]),
      defaults,
      create: async values => {
        // The Step chosen at Enter counts, not the one shown when a queued row is saved.
        const step = values.step ?? select?.value;
        if (select && !steps.some(item => item.id === step && item.product === key))
          throw new Error('제품에 연결할 Step을 선택하세요.');
        return ctx.createIssue({ ...defaults(), ...values, ...(select && { step }) });
      },
      saved: afterSave,
    }, abort.signal);
    const cell: Cell = { root: el, list, inline, abort, column, key, rows: [], metaCounts: [0], start: -1, end: -1, day: '' };
    elements.set(list, cell);
    elements.set(el, cell);
    list.addEventListener('scroll', () => paint(cell), { signal: abort.signal });
    return cell;
  }

  // Prefix counts keep mixed card heights exact when density or zoom changes.
  function geometry(cell: Cell) {
    const base = measure.getBoundingClientRect().height;
    const meta = measure.firstElementChild!.getBoundingClientRect().height;
    const offset = (i: number) => i * base + cell.metaCounts[i] * meta;
    function indexAt(y: number) {
      let low = 0, high = cell.rows.length;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (offset(mid + 1) <= y) low = mid + 1;
        else high = mid;
      }
      return low;
    }
    return { offset, indexAt };
  }
  function editing(cell: Cell) {
    const control = cell.list.querySelector('input,select,textarea,[contenteditable=true]');
    return !!control && (cell.inline.busy() || cell.list.contains(doc.activeElement));
  }
  function visibleRange(cell: Cell) {
    const { list, rows } = cell;
    if (rows.length <= virtualThreshold) return { start: 0, end: rows.length };
    const viewport = list.clientHeight;
    if (!viewport) return;
    const { offset, indexAt } = geometry(cell);
    const top = Math.min(list.scrollTop, Math.max(0, offset(rows.length) - viewport));
    return { start: Math.max(0, indexAt(top) - 4), end: Math.min(rows.length, indexAt(top + viewport) + 5) };
  }
  function paint(cell: Cell, range = visibleRange(cell)) {
    if (!range) return;
    const { start, end } = range;
    const { list, rows } = cell;
    if (cell.abort.signal.aborted || composing || editing(cell)) return;
    const today = ctx.today;
    if (cell.start === start && cell.end === end && cell.day === today) return;
    cell.start = start;
    cell.end = end;
    cell.day = today;
    const spacer = (from: number, to: number) => from < to ?
      `<div aria-hidden="true" style="height:calc(var(--mi-kb-height) * ${to-from} + var(--mi-h-tag) * ${cell.metaCounts[to]-cell.metaCounts[from]})"></div>` : '';
    const levels = ctx.levels();
    const focused = list.contains(doc.activeElement) ? doc.activeElement?.closest<HTMLElement>('[data-kb-card]')?.dataset.kbCard : '';
    list.innerHTML = spacer(0, start) + rows.slice(start, end).map(row => card(row.issue, today, fill.mark(row.issue.id), levels,issueTone(ctx.data,row.issue))).join('') + spacer(end, rows.length);
    if (selected.size || lift) paintSelection(list);
    icons(list);
    bindIcons(list);
    if (focused) {
      const handle = findCard(cell, focused)?.querySelector<HTMLElement>('[data-kb-grip]');
      restoreFocus(handle ?? grid);
    }
  }
  let shown = false, stale = false;
  const resize = frameResize(root, entries => {
    const pane = entries.find(entry => entry.target === root);
    if (pane) shown = pane.contentRect.width > 0;
    if (!shown) return;
    if (stale) { schedule(); return; }
    const visible = entries.filter(entry => entry.contentRect.height > 0)
      .map(entry => elements.get(entry.target)).filter((cell): cell is Cell => !!cell);
    paintLists(visible);
  });
  resize.observe(root);
  function paintLists(lists: Cell[]) {
    const windows = lists.map(cell => ({ cell, range: visibleRange(cell) }));
    for (const { cell, range } of windows) if (range) paint(cell, range);
  }
  function findCard(cell: Cell, id: string) {
    return cell.list.querySelector<HTMLElement>(`[data-kb-card="${CSS.escape(id)}"]`);
  }
  function reveal(cell: Cell, index: number) {
    const issue = cell.rows[index]?.issue;
    if (!issue) return;
    if (!findCard(cell, issue.id)) {
      cell.list.scrollTop = geometry(cell).offset(index);
      paint(cell);
    }
    const el = findCard(cell, issue.id);
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return el;
  }
  function focus(cell: Cell, index: number) {
    restoreFocus(reveal(cell, index)?.querySelector<HTMLElement>('[data-kb-grip]'));
  }
  grid.addEventListener('focusin', event => {
    const id = eventTarget(event, '[data-kb-card]')?.dataset.kbCard;
    if (id) lastCard.set(ctx.data, id);
  }, { signal });
  const enterBoard = gridEntry(root, signal, () => {
    const id = lastCard.get(ctx.data);
    const lists = [...cells.values()];
    // Enter the restored viewport without revealing a previously focused, now offscreen card.
    if (grid.scrollTop || grid.scrollLeft || lists.some(cell=>cell.list.scrollTop)) {
      const viewport = grid.getBoundingClientRect();
      let first: HTMLElement | undefined;
      for (const {list} of lists) {
        const bounds = list.getBoundingClientRect();
        for (const grip of list.querySelectorAll<HTMLElement>('[data-kb-grip]')) {
          const rect = grip.getBoundingClientRect();
          if (rect.top < Math.max(viewport.top,bounds.top) || rect.bottom > Math.min(viewport.bottom,bounds.bottom) ||
              rect.left < viewport.left || rect.right > viewport.right) continue;
          if (grip.closest<HTMLElement>('[data-kb-card]')?.dataset.kbCard === id) return restoreFocus(grip);
          first ??= grip;
        }
      }
      if (first) return restoreFocus(first);
    }
    const cell = (id && lists.find(c => c.rows.some(row => row.issue.id === id))) || lists.find(c => c.rows.length);
    if (cell) focus(cell, Math.max(0, cell.rows.findIndex(row => row.issue.id === id)));
  });
  const cellKey = (id: string, column: Column) => JSON.stringify([id, column.id, column.name, column.statuses]);
  function renderGroups(groups: Group[], board: BoardFile) {
    const next = new Map<string, Cell>();
    body.dataset.kbMode = board.lane;
    const lanes = new Map([...body.querySelectorAll<HTMLElement>('[data-kb-group]')].map(el => [el.dataset.kbGroup!, el]));
    groups.forEach((group, i) => {
      const id = JSON.stringify([board.lane, group.key]);
      const line = lanes.get(id) ?? doc.createElement('div');
      lanes.delete(id);
      line.dataset.kbGroup = id;
      if (body.children[i] !== line) body.insertBefore(line, body.children[i] ?? null);
      if (board.lane !== 'none') {
        if (!line.firstChild) line.append(doc.createElement('h2'));
        line.firstElementChild!.textContent = group.name;
      }
      board.columns.forEach((column, j) => {
        const key = cellKey(id, column);
        const cell = cells.get(key) ?? makeCell(column, group.key, board.lane);
        next.set(key, cell);
        const at = j + Number(board.lane !== 'none');
        if (line.children[at] !== cell.root) line.insertBefore(cell.root, line.children[at] ?? null);
        cell.root.setAttribute('aria-label', [group.name, column.name].filter(Boolean).join(' · '));
        const select = cell.root.querySelector<HTMLSelectElement>('[aria-label="제품 Step"]');
        if (select) {
          const selected = select.value;
          const options = steps.filter(step => step.product === group.key);
          select.innerHTML = '<option value="">Step 선택</option>' + options.map(step =>
            `<option value="${esc(step.id)}">${esc(step.label)}</option>`).join('');
          if (options.some(step => step.id === selected)) select.value = selected;
        }
        cell.column = column;
        const rows = group.rows[j];
        if (cell.rows.length !== rows.length || rows.some((row, index) => row.issue !== cell.rows[index].issue)) {
          cell.start = -1;
          cell.metaCounts = [0];
          for (const { issue } of rows) cell.metaCounts.push(cell.metaCounts.at(-1)! + Number(hasMeta(issue)));
        }
        cell.rows = rows;
        resize.observe(cell.list);
      });
    });
    for (const [key, cell] of cells) if (!next.has(key)) {
      resize.unobserve(cell.list);
      cell.abort.abort();
      cell.root.remove();
    }
    for (const el of lanes.values()) el.remove();
    cells = next;
    // Read all scroll windows before writing card HTML to avoid a layout per column.
    paintLists([...cells.values()]);
  }
  function draw() {
    if (signal.aborted || !base) return;
    if (composing || move || saving || [...cells.values()].some(editing)) {
      pending = true;
      return;
    }
    pending = false;
    const board = base.value;
    lane.value = board.lane;
    syncSearch();
    manual.disabled = !query.order.length;
    manual.title = query.order.length ? '정렬 조건만 해제해요' : '수동 순서를 사용 중이에요';
    root.querySelectorAll<HTMLElement>('[data-quick]').forEach((btn, index) => {
      btn.classList.toggle('on', active.has(index));
      btn.setAttribute('aria-pressed', String(active.has(index)));
    });
    const env = { me: ctx.me, nowMs: Date.now() };
    const userError = missingUser(withQuick(query, active), ctx.me);
    const matched = invalidRef || missingUser(query, ctx.me) ? [] :
      query.where || query.order.length ? runQuery(rows, query, env) : rows;
    const filtered = userError ? [] : active.size ? runQuery(matched, withQuick({ where: null, order: query.order }, active), env) : matched;
    const visible = new Map(filtered.map(row => [row.issue.id, row]));
    const ordered = query.order.length ? filtered : rank.flatMap(id => visible.get(id) ?? []);
    const index = new Map<Status, number>();
    board.columns.forEach((column, i) => column.statuses.forEach(status => index.set(status, i)));
    const groups = groupsFor(board, ordered, index);
    // A filter or external edit can remove the last issue in a lane with an unsaved add row.
    for (const [key, cell] of cells) {
      if (!cell.root.hasAttribute('data-inline-held')) continue;
      const id = JSON.stringify([board.lane, cell.key]);
      if (!groups.some(group => group.key === cell.key) || !board.columns.some(column => cellKey(id, column) === key)) {
        pending = true;
        say('입력 중인 이슈를 저장하거나 Esc로 취소하면 보드가 갱신돼요.');
        return;
      }
    }
    root.querySelector('.vh .sub')!.textContent = `${ordered.length}건`;
    const totals = board.columns.map(() => 0);
    rows.forEach(row => totals[index.get(row.issue.status)!]++);
    const warnings: string[] = [];
    grid.style.setProperty('--mi-kb-count', String(board.columns.length));
    heads.innerHTML = board.columns.map((column, i) => {
      const { id, name, wip } = column;
      const count = groups.reduce((n, group) => n + group.rows[i].length, 0);
      const over = wip !== null && totals[i] > wip;
      if (over) warnings.push(`${name} WIP ${totals[i] - wip}건 초과`);
      const tooltip = `표시 ${count}건 · 전체 ${totals[i]}건${wip === null ? '' : ` · WIP 제한 ${wip}건`}${over ? ` · ${totals[i] - wip}건 초과` : ''}`;
      return `<div data-kb-head="${esc(id)}" data-first="${targetStatus(column)}" title="${tooltip}">
        ${ring(targetStatus(column), 0)}<strong>${esc(name)}</strong><span class="meta kb-count">${wip === null ? count :
          `${count}개 표시 · <span class="${over ? 'warn' : ''}">전체 ${totals[i]} / ${wip}</span>`}</span></div>`;
    }).join('');
    const focused = grid.contains(doc.activeElement) ? doc.activeElement?.closest<HTMLElement>('[data-kb-card]')?.dataset.kbCard : '';
    renderGroups(groups, board);
    if (restoreScroll && grid.clientHeight) {
      const saved = restoreScroll;
      restoreScroll = null;
      grid.scrollTo(Number(saved.left) || 0,Number(saved.top) || 0);
      for (const [key,cell] of cells) {
        const top = saved.columns?.[key];
        if (top > 0) { cell.list.scrollTop = top; paint(cell); }
      }
    }
    if (selected.size) {
      const available = new Set(sourceCell?.root.isConnected ? sourceCell.rows.map(row=>row.issue.id) : []);
      for (const id of selected) if (!available.has(id)) selected.delete(id);
      paintSelection(grid);
    }
    const empty = root.querySelector<HTMLElement>('[data-kb-empty]')!;
    empty.hidden = !!ordered.length || !!invalidRef || !!userError;
    if (!empty.hidden) empty.innerHTML = rows.length
      ? emptyAction('조건에 맞는 이슈가 없어요.','조건 해제','data-kb="clear"')
      : emptyAction('첫 열에 이슈를 추가하세요.','이슈 추가','data-kb="first"');
    if (invalidRef) {
      say(`${parsed.ok ? '' : parsed.error.message} 조건을 다시 입력하세요.`);
      return;
    }
    const summary = [announcement, ...warnings].filter(Boolean);
    if (userError) {
      say(missingUser(query, ctx.me) ? '' : userError);
      return;
    }
    if (savedId && !visible.has(savedId)) summary.push(`${savedId} 저장됨 · 현재 조건 밖이에요.`);
    say(summary.join(' · '));
    if (savedId && !visible.has(savedId)) {
      live.insertAdjacentHTML('beforeend', `<button class="btn" type="button" data-detail="${esc(savedId)}" aria-label="상세 열기 · 보기">보기</button>`);
    }
    if (createdId && rows.some(row => row.issue.id === createdId)) {
      const cell = [...cells.values()].find(c => c.rows.some(row => row.issue.id === createdId));
      if (cell) {
        const el = reveal(cell, cell.rows.findIndex(row => row.issue.id === createdId));
        if (el) fill.show(el, createdId);
      }
      createdId = '';
    } else if (focusId || focused) {
      const id = focusId || focused;
      const cell = [...cells.values()].find(c => c.rows.some(r => r.issue.id === id));
      if (cell) focus(cell, cell.rows.findIndex(r => r.issue.id === id));
      else if (focusId) restoreFocus(live.querySelector('button') ?? settings);
      focusId = '';
    }
    enterBoard();
  }
  async function reload() {
    const ticket = ++generation;
    try {
      const [raw, next] = await Promise.all([ctx.data.read(path), loadRows(ctx.data),loadTones(ctx.data)]);
      const result = parseKanban(raw);
      if (!result.ok) throw new Error(result.error.message);
      const options = result.value.lane === 'product' ? await (choices ??= stepChoices(ctx)) : [];
      if (signal.aborted || ticket !== generation) return;
      if (!root.checkVisibility()) { stale = true; return; }
      steps = options;
      rows = next;
      base = { raw, value: result.value };
      // Keep tombstones in the persisted permutation. Only the projection removes them.
      rank = rankedIds(base.value.rank, [...base.value.rank, ...rows.map(row => row.issue.id)]);
      problem('');
      filters.refresh();
      draw();
    } catch (cause) {
      if (signal.aborted || ticket !== generation) return;
      choices = undefined;
      problem(cause instanceof Error ? cause.message : '칸반을 읽지 못했어요. 다시 불러오세요.');
    }
  }
  let frame = 0;
  function schedule() {
    if (signal.aborted || frame) return;
    stale = true;
    if (!shown) return;
    frame = win.requestAnimationFrame(() => {
      frame = 0;
      if (!shown || signal.aborted || !root.checkVisibility()) return;
      stale = false;
      void reload();
    });
  }
  async function saveSettings(snapshot: Base, next: BoardFile) {
    const write = writeBoard(snapshot, next);
    saving = true;
    settings.disabled = lane.disabled = true;
    try {
      await ctx.data.commit('칸반 설정', [write]);
      history(path,'칸반 설정');
      announcement = '';
    } finally {
      saving = false;
      await reload();
    }
  }

  function begin(card: HTMLElement, keyboard: boolean) {
    const column = card.closest('[data-kb-column]');
    const source = column && elements.get(column);
    const id = card.dataset.kbCard;
    const issue = source?.rows.find(row => row.issue.id === id)?.issue;
    if (!base || !source || !issue || !error.hidden || saving || composing || move || source.inline.busy()) return;
    if (keyboard || !selected.has(issue.id) || sourceCell !== source) selected.clear();
    const items = selected.size ? source.rows.filter(row => selected.has(row.issue.id)).map(row => row.issue) : [issue];
    if (selected.size && selected.size !== items.length) {
      say('선택한 카드가 바뀌었어요. 다시 선택하세요.');
      return;
    }
    const original = Promise.all(items.map(item => ctx.data.read(item.path).then(text => text ?? new Error('이슈가 없어요.'),
      () => new Error('이슈 원문을 읽지 못했어요.'))));
    move = { base, source, dest: source, issue, items, original, rank, keyboard, anchor: issue, side: 'before' };
    preview(move);
    return move;
  }
  function clearMarker() {
    grid.querySelectorAll('[data-drop]').forEach(node => node.removeAttribute('data-drop'));
  }
  function destination(m: Move) {
    const status = targetStatus(m.dest.column, m.issue.status);
    const where = !m.anchor || m.anchor.id === m.issue.id || query.order.length ? '' :
      ` · ${m.anchor.id} ${m.side === 'before' ? '앞' : '뒤'}`;
    return `${m.items.length > 1 ? m.items.length + '개' : m.issue.id} → ${m.dest.column.name} (${ISSUE_STATUS_LABELS[status]})${where}`;
  }
  function preview(m: Move) {
    clearMarker();
    const anchor = m.anchor && !query.order.length ? findCard(m.dest, m.anchor.id) : null;
    (anchor ?? m.dest.root).dataset.drop = anchor ? m.side : 'in';
    say(`${destination(m)}${query.order.length ? ' · 위치를 바꾸려면 수동 순서를 선택하세요.' : ''}${m.keyboard ? ' · 방향키 이동 · Enter 확정 · Esc 취소' : ''}`);
  }
  function cancel(message = '이동을 취소했어요.') {
    if (!move) return;
    focusId = move.issue.id;
    move = undefined;
    clearMarker();
    announcement = message;
    draw();
  }
  function keyboardPosition(m: Move, key: string) {
    const across = key === 'ArrowLeft' || key === 'ArrowRight';
    const delta = key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 1;
    if (across) {
      const line = [...cells.values()].filter(c => c.key === m.source.key);
      const next = line[line.indexOf(m.dest) + delta];
      if (!next) return;
      m.dest = next;
      m.anchor = next.rows.at(-1)?.issue ?? null;
      m.side = 'after';
    } else {
      if (query.order.length) { preview(m); return; }
      const rows = m.dest.rows.filter(r => r.issue.id !== m.issue.id);
      const current = m.anchor?.id === m.issue.id ? m.source.rows.findIndex(r => r.issue.id === m.issue.id) :
        m.anchor ? rows.findIndex(r => r.issue.id === m.anchor!.id) + Number(m.side === 'after') : rows.length;
      const slot = Math.min(rows.length, Math.max(0, current + delta));
      if (slot === current) return;
      m.anchor = (rows[slot] ?? rows[slot - 1])?.issue ?? null;
      m.side = rows[slot] ? 'before' : 'after';
    }
    if (m.anchor && !query.order.length) reveal(m.dest, m.dest.rows.findIndex(r => r.issue.id === m.anchor!.id));
    else m.dest.root.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    preview(m);
  }
  function checkIssue(issue: Issue, text: string | null, mode: Lane) {
    const fields = text === null ? {} : splitDocument(text).fields;
    const indexed = ctx.data.issues.get(issue.id);
    if (fields.mi_type !== 'issue' || fields.mi_id !== issue.id || fields.status !== issue.status ||
      indexed?.path !== issue.path || indexed.status !== issue.status ||
      (mode === 'assignee' && (fields.assignee ?? '') !== (issue.assignee ?? '')) ||
      (mode === 'priority' && (fields.priority ?? 'normal') !== issue.priority) ||
      (mode === 'product' && (fields.step ?? '') !== issue.step)) throw new Error('카드가 바뀌었어요.');
  }
  async function commitMove(m: Move) {
    if (saving || move !== m) return;
    const status = targetStatus(m.dest.column, m.issue.status);
    const sorted = query.order.length > 0;
    if (sorted && status === m.issue.status) return cancel('위치를 바꾸려면 수동 순서를 선택하세요.');
    const ids = m.items.map(item => item.id);
    if (m.anchor && ids.includes(m.anchor.id)) return cancel('같은 위치예요.');
    const nextRank = sorted ? m.base.value.rank : moveRanks(m.rank, ids, m.anchor?.id ?? null, m.side);
    if (status === m.issue.status && nextRank.every((id, i) => id === m.rank[i])) return cancel('같은 위치예요.');
    const label = destination(m);
    const index = m.source.rows.findIndex(row => row.issue.id === m.issue.id);
    const neighbor = m.source.rows[index + 1] ?? m.source.rows[index - 1];
    saving = true;
    move = undefined;
    clearMarker();
    try {
      const [original, now, anchor, raw, latest] = await Promise.all([m.original, Promise.all(m.items.map(item => ctx.data.read(item.path))),
        m.anchor ? ctx.data.read(m.anchor.path) : null, ctx.data.read(path), loadRows(ctx.data)]);
      if (signal.aborted) return;
      const targets = m.items.map((item,i) => {
        const text = original[i];
        if (text instanceof Error) throw text;
        if (raw !== m.base.raw || now[i] !== text) throw new Error('다른 곳에서 칸반이나 이슈를 바꿨어요.');
        checkIssue(item, text, m.base.value.lane);
        return {id:item.id,path:item.path,text};
      });
      if (m.anchor) checkIssue(m.anchor, anchor, m.base.value.lane);
      const moved = new Set(ids);
      const involved = latest.filter(row => moved.has(row.issue.id) || row.issue.id === m.anchor?.id);
      const eligible = runQuery(involved, withQuick(query, active), { me: ctx.me, nowMs: Date.now() });
      if (eligible.length !== ids.length + Number(!!m.anchor) ||
        (m.base.value.lane === 'product' && eligible.some(row => (row.ref?.productId ?? '') !== m.source.key))) {
        throw new Error('이동할 카드나 기준 카드의 검색 결과가 바뀌었어요.');
      }
      const extra = sorted ? [] : [writeBoard(m.base, { ...m.base.value, rank: nextRank })];
      if (status === m.issue.status) await ctx.data.commit('칸반 순서', extra);
      else {
        await changeIssues(ctx, targets, {status}, extra);
        ctx.guideStep?.(4);
      }
      history(sorted ? m.issue.path : path, (ids.length > 1 ? ids.length + '개' : m.issue.id) + ' 카드 이동');
      announcement = `${label} 이동했어요.`;
      savedId = m.issue.id;
      const visible = runQuery([{ ...m.source.rows[index], issue: { ...m.issue, status } }], withQuick(query, active),
        { me: ctx.me, nowMs: Date.now() });
      focusId = visible.length ? m.issue.id : neighbor?.issue.id ?? m.issue.id;
    } catch (cause) {
      announcement = `${cause instanceof Error ? cause.message : '이동을 저장하지 못했어요.'} 이동 초안 · ${label} · 최신 내용을 확인하고 다시 옮기세요.`;
      say(announcement);
      focusId = m.issue.id;
    } finally {
      saving = false;
      await reload();
    }
  }
  function point(event: PointerEvent, m: Move) {
    const target = doc.elementFromPoint(event.clientX, event.clientY);
    const column = target?.closest('[data-kb-column]');
    const dest = column && elements.get(column);
    if (!dest || dest.key !== m.source.key) {
      clearMarker();
      if (dest) say('다른 레인으로 옮길 수 없어요. 담당자·우선순위 셀이나 상세의 Step을 변경하세요.');
      return false;
    }
    const el = target?.closest<HTMLElement>('[data-kb-card]');
    if (!el && dest === m.dest && m.anchor) {
      const marker = findCard(dest,m.anchor.id);
      if (marker?.hasAttribute('data-drop')) {
        const rect = marker.getBoundingClientRect();
        const style = win.getComputedStyle(marker);
        if (event.clientY >= rect.top - parseFloat(style.marginTop) &&
            event.clientY <= rect.bottom + parseFloat(style.marginBottom)) return true;
      }
    }
    const rect = el?.getBoundingClientRect();
    let anchor = el ? dest.rows.find(row => row.issue.id === el.dataset.kbCard)?.issue : dest.rows.at(-1)?.issue;
    let side: Move['side'] = rect && event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    if (!el && dest.rows.length > virtualThreshold && target?.closest('.kb-list')) {
      const y = event.clientY - dest.list.getBoundingClientRect().top + dest.list.scrollTop;
      const { offset, indexAt } = geometry(dest);
      const index = indexAt(y);
      const row = dest.rows[index];
      if (row) {
        anchor = row.issue;
        side = y < (offset(index) + offset(index + 1)) / 2 ? 'before' : 'after';
      }
    }
    if (dest !== m.dest || anchor !== m.anchor || side !== m.side || !grid.querySelector('[data-drop]')) {
      m.dest = dest;
      m.anchor = anchor ?? null;
      m.side = side;
      preview(m);
    }
    return true;
  }
  // Capture on the stable grid only after the threshold. Until then native controls own the click.
  let press: { id: number; card: HTMLElement; x: number; y: number } | undefined;
  let dragged = false;
  let scrollFrame = 0;
  function scrollWhileDragging(event: PointerEvent) {
    win.cancelAnimationFrame(scrollFrame);
    if (!press || !move || move.keyboard || signal.aborted) return;
    const bounds = grid.getBoundingClientRect();
    const { clientX: x, clientY: y } = event;
    if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return;
    const edge = (position: number, low: number, high: number) =>
      position < low + 24 ? -10 : position > high - 24 ? 10 : 0;
    const list = doc.elementFromPoint(x, y)?.closest<HTMLElement>('.kb-list') ?? grid;
    const rect = list.getBoundingClientRect();
    const dx = edge(x, bounds.left, bounds.right);
    const dy = edge(y, rect.top, rect.bottom);
    if (!dx && !dy) return;
    const left = grid.scrollLeft, top = list.scrollTop;
    grid.scrollLeft += dx;
    list.scrollTop += dy;
    if (left === grid.scrollLeft && top === list.scrollTop) return;
    point(event, move);
    scrollFrame = win.requestAnimationFrame(() => scrollWhileDragging(event));
  }
  function liftCard(card: HTMLElement, x:number, y:number, count:number) {
    const rect = card.getBoundingClientRect();
    offsetX = x - rect.left;
    offsetY = y - rect.top;
    lift = card.cloneNode(true) as HTMLElement;
    lift.removeAttribute('data-kb-card');
    lift.removeAttribute('data-drop');
    lift.removeAttribute('data-new-issue');
    lift.className = 'kb-card kb-lift';
    lift.inert = true;
    lift.setAttribute('aria-hidden','true');
    lift.style.width = rect.width + 'px';
    if (count > 1) {
      const badge = doc.createElement('span');
      badge.className = 'chip kb-drag-count';
      badge.textContent = count + '개';
      lift.firstElementChild!.append(badge);
    }
    lift.popover = 'manual';
    root.append(lift);
    lift.showPopover();
    paintSelection(grid);
  }
  function removeLift() {
    win.cancelAnimationFrame(scrollFrame);
    lift?.remove();
    lift = undefined;
    paintSelection(grid);
  }
  signal.addEventListener('abort',removeLift);
  grid.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || move) return;
    dragged = false;
    const card = eventTarget(event, '[data-kb-card]');
    if (!card || eventTarget(event, '[data-inline-editor], input, textarea, select, [contenteditable=true]')) return;
    press = { id: event.pointerId, card, x: event.clientX, y: event.clientY };
  }, { signal });
  grid.addEventListener('dragstart', event => {
    if (press) event.preventDefault();
  }, { signal });
  win.addEventListener('pointermove', event => {
    if (press?.id !== event.pointerId) return;
    if (!move) {
      if (!cardDragStarted(event.clientX - press.x, event.clientY - press.y)) return;
      const started = begin(press.card, false);
      if (!started) { press = undefined; return; }
      liftCard(press.card,press.x,press.y,started.items.length);
      dragged = true;
      grid.setPointerCapture(event.pointerId);
    }
    event.preventDefault();
    if (lift) lift.style.transform = 'translate3d(' + (event.clientX-offsetX) + 'px,' + (event.clientY-offsetY) + 'px,0)';
    if (move) { point(event, move); scrollWhileDragging(event); }
  }, { signal });
  function stopPointer() {
    if (!press) return;
    const { id } = press;
    press = undefined;
    if (grid.hasPointerCapture(id)) grid.releasePointerCapture(id);
    if (dragged) { removeLift(); cancel(); }
  }
  win.addEventListener('pointerup', event => {
    if (press?.id !== event.pointerId) return;
    press = undefined;
    if (!dragged || !move) return;
    removeLift();
    if (point(event, move)) void commitMove(move);
    else cancel('같은 레인 안에서 옮기세요. 다른 레인은 담당자·우선순위나 Step을 변경하세요.');
  }, { signal });
  grid.addEventListener('click', event => {
    const card = eventTarget(event,'[data-kb-card]');
    if (!dragged && card && (event.ctrlKey || event.metaKey) && !saving && !move) {
      const column = card.closest('[data-kb-column]');
      const cell = column && elements.get(column);
      if (!cell || cell.inline.busy()) return;
      event.preventDefault();
      event.stopPropagation();
      if (cell !== sourceCell) selected.clear();
      sourceCell = cell;
      const id = card.dataset.kbCard!;
      if (!selected.delete(id)) selected.add(id);
      paintSelection(grid);
      say(selected.size + '개 선택');
      return;
    }
    if (dragged && event.detail) {
      dragged = false;
      event.preventDefault();
      event.stopPropagation();
    }
  }, { signal, capture: true });
  win.addEventListener('keydown', event => {
    if (!press || event.key !== 'Escape' || composing || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    event.stopPropagation();
    stopPointer();
  }, { signal, capture: true });
  win.addEventListener('pointercancel', event => { if (press?.id === event.pointerId) stopPointer(); }, { signal });
  grid.addEventListener('lostpointercapture', event => { if (press?.id === event.pointerId) stopPointer(); }, { signal });
  win.addEventListener('blur', stopPointer, { signal });
  host.addEventListener('mi-query-context', () => { filters.refresh(); draw(); }, { signal });
  grid.addEventListener('mi-inline-idle', () => { if (pending) queueMicrotask(draw); }, { signal });
  root.addEventListener('compositionstart', () => { composing = true; }, { signal, capture: true });
  root.addEventListener('compositionend', () => {
    queueMicrotask(() => { composing = false; if (pending) draw(); });
  }, { signal, capture: true });
  root.addEventListener('focusout', () => {
    if (pending) queueMicrotask(draw);
  }, { signal });
  root.addEventListener('keydown', event => {
    if (composing || keyboard(event,root)!=='list' || event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key;
    if (!move && tomorrowKey(event,ctx,root,eventTarget(event,'[data-kb-card]')?.dataset.kbCard)) return;
    const arrow = ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(key);
    const edge = key === 'Home' || key === 'End';
    if (!arrow && !edge && !['Enter', ' ', 'Escape', 'F2'].includes(key)) return;
    if (move?.keyboard) {
      if (edge) return;
      event.preventDefault();
      event.stopPropagation();
      if (key === 'Escape') cancel();
      else if (key === 'Enter') void commitMove(move);
      else if (arrow) keyboardPosition(move, key);
      return;
    }
    const column = eventTarget(event, '[data-kb-column]');
    const cell = column && elements.get(column);
    const el = eventTarget(event, '[data-kb-card]');
    if (!cell || !el || !eventTarget(event, '[data-kb-grip],[data-kb-field=key]') || key === 'Escape') return;
    const id = el.dataset.kbCard!;
    event.preventDefault();
    event.stopPropagation();
    if (edge) focus(cell, key === 'Home' ? 0 : cell.rows.length - 1);
    else if (key === ' ') begin(el, true);
    else if (key === 'Enter') detail(id);
    else if (key === 'F2') el.querySelector<HTMLButtonElement>('[data-kb-field=title] button')?.click();
    else {
      const i = cell.rows.findIndex(row => row.issue.id === id);
      const delta = key === 'ArrowUp' || key === 'ArrowLeft' ? -1 : 1;
      if (key === 'ArrowUp' || key === 'ArrowDown') {
        if (cell.rows[i + delta]) focus(cell, i + delta);
        else {
          const column = [...cells.values()].filter(c => c.column.id === cell.column.id && c.rows.length);
          const next = column[column.indexOf(cell) + delta];
          if (next) focus(next, delta > 0 ? 0 : next.rows.length - 1);
        }
      } else {
        const line = [...cells.values()].filter(c => c.key === cell.key && c.rows.length);
        const next = line[line.indexOf(cell) + delta];
        if (next) focus(next, Math.min(i, next.rows.length - 1));
      }
    }
  }, { signal });

  lane.addEventListener('change', () => {
    if (!base || saving || composing) return;
    if (move) { lane.value = base.value.lane; return; }
    void saveSettings(base, { ...base.value, lane: lane.value as Lane }).catch(cause => say(cause.message));
  }, { signal });
  root.addEventListener('click', event => {
    if (composing || saving) return;
    const btn = eventTarget(event, 'button');
    if (!btn) {
      const card = eventTarget(event, '[data-kb-card]');
      if (card && !eventTarget(event, 'a,input,select,textarea,[data-inline-editor]')) detail(card.dataset.kbCard!);
      return;
    }
    if (btn.dataset.detail) return detail(btn.dataset.detail);
    if (btn.dataset.kbField === 'key') return detail(btn.closest<HTMLElement>('[data-kb-card]')!.dataset.kbCard!);
    if (btn.dataset.kb === 'reload') { void reload(); return; }
    if (!base || move) return;
    if (btn.dataset.kb === 'first') {
      const open = grid.querySelector<HTMLButtonElement>('[data-inline-open]');
      if (open && !open.hidden) open.click();
      else grid.querySelector<HTMLInputElement>('[data-inline-input=title]')?.focus();
      return;
    }
    if (btn.dataset.kb === 'settings') {
      const snapshot = base;
      configure(root, snapshot, next => saveSettings(snapshot, next));
      return;
    }
    if (btn.dataset.kb === 'search') {
      if (search.disabled || bar.hasAttribute('data-query-invalid')) return say('검색 조건을 고친 뒤 다시 시도하세요.');
      ctx.open('issues', queryRef(withQuick(query, active)));
      return;
    }
    if (btn.dataset.quick !== undefined) {
      const index = Number(btn.dataset.quick);
      if (!active.delete(index)) active.add(index);
    } else if (btn.dataset.kb === 'manual' || btn.dataset.kb === 'clear') {
      if (btn.dataset.kb === 'clear') active.clear();
      query = { where: btn.dataset.kb === 'clear' ? null : query.where, order: [] };
      filters.set(query);
    } else return;
    savedId = announcement = '';
    changedFilters();
  }, { signal });
  root.querySelector('.mi-kanban')!.addEventListener('mi-undo', () => {
    announcement = '되돌렸어요.';
    savedId = '';
    schedule();
  }, {signal});
  const unsubscribe = ctx.data.subscribe(changed => {
    if (!changed || changed.startsWith('MI/제품/') || changed.endsWith('.steps.tsv')) choices = undefined;
    schedule();
  });
  win.addEventListener('focus', schedule, { signal });
  doc.addEventListener('visibilitychange', () => { if (!doc.hidden) schedule(); }, { signal });
  problem('');
  if (ref && parsed.ok) memory.save(query,grid,active);
  void reload();
  return () => {
    if (base) savePosition();
    controller.abort();
    unsubscribe();
    resize.disconnect();
    win.cancelAnimationFrame(frame);
    win.cancelAnimationFrame(scrollFrame);
    for (const cell of cells.values()) cell.abort.abort();
  };
};
