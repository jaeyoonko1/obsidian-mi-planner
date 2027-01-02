import { issueTone, loadTones } from '../ui/tones';
import { scaled, storedWidths, tableWidths } from './tableWidths';
import { Menu } from 'obsidian';
import { keyboard, restoreFocus, guardFieldHistory } from '../contract';
import { listHistory } from '../ui/undoToast';
import { listContext, changeIssues, type Change, type Target } from '../actions';
import type { Render } from '../contract';
import { offerUndo } from './structure/dialogs';
import { branchIds, buildTree } from '../core/structure/tree';
import { trashBranch } from './structure/records';
import { addDays, isDateKey, isTypedDate, todayInSeoul } from '../core/dates';
import { escapeHtml as esc } from '../core/markdown/sanitize';
import { ISSUE_MARK_LABELS, ISSUE_PRIORITY_LABELS, ISSUE_STATUS_LABELS } from '../core/model';
import { formatQuery, runQuery, type Query, type Row, type Sort } from '../core/query';
import { loadRows } from '../data/index';
import { bindTopLayerMotion } from '../ui/motion';
import { command, showMenu } from '../ui/menu';
import { bindIssueMenu, tomorrowKey } from './issueMenu';
import { missingUser, mountFilters, queryRef, filterState } from './issueFilters';
import { addRow, bindInline, editCell, newIssueFill } from './issueInline';
import { eventTarget, icons, inspect, viewRoot } from './today';

const columns: readonly { field: Sort['field'] | 'labels'; name: string; width: number }[] = [
  { field: 'key', name: '번호', width: 64 }, { field: 'title', name: '제목', width: 330 },
  { field: 'status', name: '상태', width: 68 }, { field: 'due', name: '납기', width: 96 },
  { field: 'assignee', name: '담당자', width: 60 }, { field: 'requester', name: '요청자', width: 60 },
  { field: 'priority', name: '우선순위', width: 64 }, { field: 'mark', name: '표시', width: 44 },
  { field: 'labels', name: '라벨', width: 44 }, { field: 'project', name: '프로젝트', width: 120 },
  { field: 'product', name: '제품', width: 120 }, { field: 'created', name: '생성', width: 100 },
  { field: 'updated', name: '수정', width: 100 },
];
const overscan = 3;
const filterPath = 'MI/.mi/issue-filters.json';
const isoTime = new Intl.DateTimeFormat('ko', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

function cell(text: string, title = text): string {
  return `<span title="${esc(title)}">${esc(text || '—')}</span>`;
}

function instant(raw = ''): string {
  const at = Date.parse(raw);
  if (!Number.isFinite(at)) return cell(raw);
  const date = todayInSeoul(at), clock = isoTime.format(at);
  return `<time datetime="${esc(raw)}" title="${date} ${clock} · ${esc(raw)}"><span>${date}</span> ${clock}</time>`;
}

const options = (labels: Record<string, string>) =>
  Object.entries(labels).map(([value, label]) => `<option value="${esc(value)}">${esc(label)}</option>`).join('');

function pick(field: string, label: string, labels: Record<string, string>): string {
  return `<label>${label}<select name="${field}" aria-label="${label}"><option value="keep">유지</option>${options(labels)}</select></label>`;
}

function optionalField(field: string, label: string, input: string): string {
  return `<div class="mi-bulk-field">
    ${pick(field + 'Mode', label + ' 변경 방식', { set: '교체', clear: '비우기' })}
    <label>${label}${input}</label>
  </div>`;
}

const quickFields = {
  status: '상태', priority: '우선순위', mark: '표시', assignee: '담당자',
  planned: '할 날', due: '납기', labels: '라벨', trash: '휴지통으로 옮기기',
} as const;
type QuickField = keyof typeof quickFields;

const bulkForm = `<form>
  <div class="mi-bulk-head"><h2>일괄 변경</h2><span class="sub" data-bulk-targets></span>
    <button type="button" class="mi-dialog-close" data-bulk="close" aria-label="닫기">×</button></div>
  <div data-quick-bulk>
    <div class="mi-bulk-choices">${Object.entries(quickFields).map(([key,label]) =>
      `<button type="button" class="btn" data-quick-field="${key}">${label}</button>`).join('')}</div>
    <div class="mi-bulk-choices" data-quick-values></div>
  </div>
  <div data-bulk-fields class="mi-bulk-fields">
    ${pick('status', '상태', ISSUE_STATUS_LABELS)}
    ${pick('priority', '우선순위', ISSUE_PRIORITY_LABELS)}
    ${pick('mark', '표시', { ...ISSUE_MARK_LABELS, '': '비우기' })}
    ${optionalField('assignee', '담당자', '<input name="assignee" type="text" autocomplete="off">')}
    ${optionalField('due', '납기', '<input name="due" type="date">')}
    ${optionalField('labels', '라벨', '<textarea name="labels" rows="2" placeholder="한 줄에 하나씩 입력"></textarea>')}
  </div>
  <div data-bulk-summary hidden><p>선택한 이슈에 다음 변경을 적용합니다.</p><ul></ul></div>
  <p role="alert" class="mi-bulk-error" hidden></p>
  <div class="mi-bulk-actions">
    <button type="button" class="btn ghost" data-bulk="advanced">여러 항목 변경</button><span class="sp"></span>
    <button type="button" class="btn" data-bulk="cancel">취소</button>
    <button type="button" class="btn" data-bulk="back" hidden>수정</button>
    <button type="submit" class="btn pri" data-bulk="review">변경 확인</button>
    <button type="submit" class="btn pri" data-bulk="confirm" hidden></button>
  </div>
</form>`;

type BulkDraft = { change: Change; lines: string[] };
type BulkSession = {
  ids: readonly string[];
  targets: readonly Target[] | null;
  children?: Target[];
  draft: BulkDraft | null;
  saving: boolean;
};

function readBulk(form: HTMLFormElement): BulkDraft {
  const values = new FormData(form);
  const get = (field: string) => String(values.get(field) ?? '');
  const change: Change = {};
  const lines: string[] = [];
  const status = get('status') as keyof typeof ISSUE_STATUS_LABELS;
  const priority = get('priority') as keyof typeof ISSUE_PRIORITY_LABELS;
  const mark = get('mark') as keyof typeof ISSUE_MARK_LABELS;
  if (status in ISSUE_STATUS_LABELS) { change.status = status; lines.push(`상태 · ${ISSUE_STATUS_LABELS[status]}`); }
  if (priority in ISSUE_PRIORITY_LABELS) { change.priority = priority; lines.push(`우선순위 · ${ISSUE_PRIORITY_LABELS[priority]}`); }
  if (mark in ISSUE_MARK_LABELS) { change.mark = mark; lines.push(`표시 · ${mark ? ISSUE_MARK_LABELS[mark] : '비우기'}`); }
  for (const [field, label] of [['assignee', '담당자'], ['due', '납기'], ['labels', '라벨']] as const) {
    const mode = get(field + 'Mode');
    if (mode === 'keep') continue;
    const value = mode === 'clear' ? '' : get(field).trim();
    if (mode === 'set' && (!value || (field === 'due' && !isTypedDate(value)))) {
      throw new Error(`${label} 값을 확인하세요. 값을 지우려면 비우기를 선택하세요.`);
    }
    if (field === 'labels') change.labels = value ? value.split(/\r?\n/).map(item => item.trim()).filter(Boolean) : [];
    else change[field] = value;
    lines.push(`${label} · ${field === 'labels' ? change.labels?.join(', ') || '비우기' : value || '비우기'}`);
  }
  if (!lines.length) throw new Error('변경할 값이 없어요. 하나 이상의 항목을 선택하세요.');
  return { change, lines };
}

export const renderIssues: Render = (host, owner, ref) => {
  const ctx = listContext(owner);
  const view = viewRoot(host);
  const doc = view.ownerDocument;
  const win = doc.defaultView!;
  const controller = new AbortController();
  const { signal } = controller;
  const pane = view.closest<HTMLElement>('.mi-root') ?? view;
  const history = listHistory(pane,ctx,signal);
  const memory = filterState(ctx,'issues',ref,signal);
  const initial = memory.parsed;
  let restoreScroll = memory.initial;
  let query: Query = initial.ok ? initial.value : { where: null, order: [] };
  let refError = initial.ok ? '' : initial.error.message;
  let readError = '';
  let ready = false;
  let rows: readonly Row[] = [];
  let results: Row[] = [];
  let loadVersion = 0;
  let drawVersion = 0;
  let rendered = '';
  let renderedRows: string | undefined;
  let renderFrame = 0;
  let loadFrame = 0;
  let focusId = '';
  let anchor = '';
  let bulk: BulkSession | null = null;
  let bulkComposing = false;
  let outsideMarkup = '';
  const selected = new Set<string>();
  const pendingSaved = new Set<string>();
  const fill = newIssueFill(view, signal);
  let createdId = '';
  let outside: string[] = [];

  // Older preferences contain only the two opt-in dates. Other fields opt out.
  const saved = ctx.data.state<string[]>('issueColumns', []);
  const choices = new Set(Array.isArray(saved) ? saved : []);
  const visible = (field: string) => field === 'created' || field === 'updated'
    ? choices.has(field) : !choices.has('-' + field);
  view.classList.add('mi-issues');
  view.innerHTML = `
    <div class="vh"><h1>이슈 검색</h1><span class="sub" aria-live="polite" data-issue-count></span><span class="sp"></span>
      <div class="mi-issues-bulk" hidden><span aria-live="polite" data-issue-selected></span>
        <button type="button" class="btn" data-issues="bulk">일괄 변경</button>
        <button type="button" class="btn ghost" data-issues="deselect">선택 해제</button>
      </div>
      <button type="button" class="btn" data-issues="columns" aria-haspopup="menu">열 설정</button>
      <button type="button" class="btn" data-issues="kanban">칸반에서 보기</button>
    </div>
    <div data-issue-filters></div>
    <div class="mi-issues-error" hidden><span role="alert"></span><button type="button" class="btn" data-issues="retry">다시 읽기</button></div>
    <div data-issue-outside class="mi-issues-outside" aria-live="polite" hidden></div>
    <div data-issue-inline class="mi-issues-main">
      <div class="mi-issues-scroll" tabindex="0" aria-label="이슈 검색 결과">
        <div class="mi-issues-measure" aria-hidden="true"></div>
        <table aria-label="이슈 검색 결과">
          <colgroup><col data-field="select">${columns.map(({ field }) => `<col data-field="${field}">`).join('')}</colgroup>
          <thead><tr>
            <th scope="col"><input type="checkbox" aria-label="현재 결과 전체 선택" title="현재 결과 전체 선택" data-issue-all></th>
            ${columns.map(({ field, name }) => field === 'labels'
              ? `<th scope="col">${name}</th>`
              : `<th scope="col" data-issue-head="${field}"><button type="button" data-issue-sort="${field}">${name}<span aria-hidden="true"></span></button></th>`).join('')}
          </tr></thead>
          <tbody></tbody>
        </table>
        <div class="empty mi-empty-action mi-issues-empty" hidden><span></span><button type="button" class="btn" data-issues="reset">조건 해제</button>
          <button type="button" class="btn" data-issues="add">이슈 추가</button></div>
      </div>
      <div class="mi-issues-add">${addRow('이슈 추가', { openLabel: '이슈 추가' })}</div>
    </div>
    <dialog class="mi-bulk-dialog" aria-label="일괄 변경">${bulkForm}</dialog>`;

  const filterEl = view.querySelector<HTMLElement>('[data-issue-filters]')!;
  const switchButton = view.querySelector<HTMLButtonElement>('[data-issues=kanban]')!;
  const count = view.querySelector<HTMLElement>('[data-issue-count]')!;
  const bulkBar = view.querySelector<HTMLElement>('.mi-issues-bulk')!;
  const bulkButton = bulkBar.querySelector<HTMLButtonElement>('[data-issues=bulk]')!;
  const outsideMessage = view.querySelector<HTMLElement>('[data-issue-outside]')!;
  const inlineRoot = view.querySelector<HTMLElement>('[data-issue-inline]')!;
  const scroll = inlineRoot.querySelector<HTMLElement>('.mi-issues-scroll')!;
  const measure = scroll.querySelector<HTMLElement>('.mi-issues-measure')!;
  const table = scroll.querySelector('table')!;
  const head = table.tHead!;
  const body = table.tBodies[0];
  const cols = table.querySelectorAll('col');
  let columnCount = 1;
  const widths = storedWidths(ctx.data.state('issueWidths',{}));
  const emptyPeople = new Set<string>();
  const sizing = tableWidths(scroll,head,() => body.querySelectorAll('tr[data-issue]'),
    () => columns.flatMap(({field,width},key) => !visible(field) ? [] : [{
      key, header: head.rows[0].cells[key+1], width: widths[key],
      // The default columns fit a 1440 px window with a readable title. With added ones the list scrolls.
      min: field === 'title' ? widths[key] ? 120 : 320 : emptyPeople.has(field) ? 48 : width,
      // Every other column already fits its content, so spare room goes to the title.
      weight: field === 'title' ? 1 : 0, padding: field === 'status' ? 40 : 20,
      cell: (row:Element) => row.children[key+1],
    }]), () => 36, (sizes,total) => {
      let index = 0;
      columns.forEach(({field},key) => { if (visible(field)) cols[key+1].style.width = scaled(sizes[index++]); });
      table.style.width = scaled(total);
    }, (key,width) => {
      widths[key] = width;
      void ctx.data.remember('issueWidths',{...widths}).catch(error => ctx.notify(error instanceof Error ? error.message : String(error)));
    },signal);
  function showColumns() {
    emptyPeople.clear();
    for (const field of ['assignee','requester'] as const) {
      if (!results.some(({issue}) => issue[field])) emptyPeople.add(field);
    }
    columnCount = 1;
    columns.forEach(({ field }, i) => {
      const col = cols[i + 1];
      const hidden = !visible(field);
      if (!hidden) columnCount++;
      if (col.hidden === hidden) return;
      col.hidden = head.rows[0].cells[i + 1].hidden = hidden;
      for (const row of body.rows) if (row.dataset.issue) row.cells[i + 1].hidden = hidden;
    });
    sizing.schedule();
    for (const cell of body.querySelectorAll<HTMLTableCellElement>('.mi-issues-spacer td')) cell.colSpan = columnCount;
  }
  showColumns();
  const all = head.querySelector<HTMLInputElement>('[data-issue-all]')!;
  const errorBar = view.querySelector<HTMLElement>('.mi-issues-error')!;
  const retry = errorBar.querySelector<HTMLButtonElement>('button')!;
  const empty = view.querySelector<HTMLElement>('.mi-issues-empty')!;
  const dialog = view.querySelector<HTMLDialogElement>('.mi-bulk-dialog')!;
  const form = dialog.querySelector('form')!;
  const quickPanel = dialog.querySelector<HTMLElement>('[data-quick-bulk]')!;
  const quickValues = dialog.querySelector<HTMLElement>('[data-quick-values]')!;
  const advanced = dialog.querySelector<HTMLButtonElement>('[data-bulk=advanced]')!;
  let quick: QuickField | undefined;
  const bulkFields = dialog.querySelector<HTMLElement>('[data-bulk-fields]')!;
  const bulkSummary = dialog.querySelector<HTMLElement>('[data-bulk-summary]')!;
  const bulkError = dialog.querySelector<HTMLElement>('.mi-bulk-error')!;
  const review = dialog.querySelector<HTMLButtonElement>('[data-bulk=review]')!;
  const confirm = dialog.querySelector<HTMLButtonElement>('[data-bulk=confirm]')!;
  const back = dialog.querySelector<HTMLButtonElement>('[data-bulk=back]')!;
  const dismiss = dialog.querySelector<HTMLButtonElement>('[data-bulk=close]')!;
  const cancel = dialog.querySelector<HTMLButtonElement>('[data-bulk=cancel]')!;
  bindTopLayerMotion(dialog, () => {});

  const filterValid = () => !refError && !filterEl.hasAttribute('data-query-invalid');
  const canSelect = () => ready && filterValid() && !readError;
  const inline = bindInline(inlineRoot, ctx, {
    defaults: () => ({ level: 'issue', status: 'todo' }),
    create: values => ctx.createIssue(values),
    saved(id, created) {
      history();
      if (created) createdId = id;
      pendingSaved.add(id);
      queueLoad();
      queueRender();
    },
  }, signal);
  const filters = mountFilters(filterEl, ctx, {
    results: scroll, initial: query,
    invalidRef: !initial.ok,
    rows: () => rows,
    apply(next) {
      const different = refError || formatQuery({ where: query.where, order: [] }) !== formatQuery({ where: next.where, order: [] });
      refError = '';
      query = next;
      if (different) {
        selected.clear(); anchor = '';
        focusRow('');
        form.reset();
      }
      evaluate(true);
    },
  }, signal);

  function paintSelection() {
    const enabled = canSelect();
    all.checked = results.length > 0 && results.length === selected.size;
    all.indeterminate = selected.size > 0 && !all.checked;
    all.disabled = !enabled || !results.length || !!bulk;
    for (const checkbox of body.querySelectorAll<HTMLInputElement>('[data-issue-pick]')) {
      checkbox.checked = selected.has(checkbox.dataset.issuePick!);
      checkbox.disabled = !enabled || !!bulk;
      checkbox.closest('tr')!.classList.toggle('sel', checkbox.checked);
    }
    bulkBar.hidden = !selected.size;
    bulkBar.querySelector('[data-issue-selected]')!.textContent = `${selected.size}건 선택`;
    bulkButton.disabled = !enabled || !!bulk;
    switchButton.disabled = !filterValid();
    for (const button of head.querySelectorAll<HTMLButtonElement>('[data-issue-sort]')) button.disabled = !filterValid();
    if (bulk) paintBulk();
  }

  function paintHead() {
    for (const header of head.querySelectorAll<HTMLElement>('[data-issue-head]')) {
      const index = query.order.findIndex(order => order.field === header.dataset.issueHead);
      const order = query.order[index];
      const direction = order?.dir === 'asc' ? 'ascending' : 'descending';
      header.setAttribute('aria-sort', index === 0 ? direction : 'none');
      header.querySelector('span')!.textContent = order
        ? ` ${order.dir === 'asc' ? '↑' : '↓'}${query.order.length > 1 ? index + 1 : ''}` : '';
    }
  }

  function renderRow(row: Row, index: number): string {
    const { issue, projectName, projectId, ref: step } = row;
    return `<tr${fill.mark(issue.id)} data-issue="${esc(issue.id)}" aria-rowindex="${index + 2}">
      <td><input type="checkbox" data-issue-pick="${esc(issue.id)}" aria-label="${esc(issue.id)} 선택"></td>
      <td><button type="button" class="mi-issues-key" data-issue-detail="${esc(issue.id)}">${esc(issue.id)}</button></td>
      <td>${editCell(issue, 'title', undefined, true)}</td>
      <td>${editCell(issue, 'status', undefined, false, {today:ctx.today,tone:issueTone(ctx.data,issue)})}</td>
      <td>${editCell(issue, 'due', undefined, false, ctx)}</td>
      <td>${editCell(issue, 'assignee', issue.assignee || '—')}</td>
      <td>${cell(issue.requester)}</td>
      <td>${editCell(issue, 'priority')}</td>
      <td>${cell(issue.mark ? ISSUE_MARK_LABELS[issue.mark] : '')}</td>
      <td>${cell((issue.labels ?? []).join(', '))}</td>
      <td>${cell(projectName || projectId, [projectName, projectId].filter(Boolean).join(' · '))}</td>
      <td>${cell(step?.productName || step?.productId || '', step ? `${step.productName} · ${step.productId}` : '')}</td>
      <td data-field="created">${instant(issue.created)}</td><td data-field="updated">${instant(issue.updated)}</td>
    </tr>`;
  }

  function renderRows() {
    if (signal.aborted || inline.busy() || body.querySelector('input:not([type=checkbox]), select, textarea, [contenteditable=true]')) return;
    const reveal = createdId && !pendingSaved.has(createdId) ? results.findIndex(row => row.issue.id === createdId) : -1;
    let first = 0;
    let end = results.length;
    if (end > 200) {
      const height = measure.getBoundingClientRect().height;
      if (!height) return;
      const visible = Math.max(0, scroll.clientHeight - head.offsetHeight);
      const offset = restoreScroll ? Number(restoreScroll.top) || 0 : scroll.scrollTop;
      const top = Math.min(reveal >= 0 ? reveal : offset / height, Math.max(0, end - visible / height));
      first = Math.max(0, Math.floor(top) - overscan);
      end = Math.min(end, Math.ceil(top + visible / height) + overscan);
    }
    const key = `${first}:${end}:${drawVersion}`;
    if (rendered === key && reveal < 0) return;
    rendered = key;
    const oldCell = body.contains(doc.activeElement) && doc.activeElement?.closest<HTMLTableCellElement>('tbody td') || null;
    const focused = oldCell?.closest<HTMLTableRowElement>('tr[data-issue]')?.dataset.issue;
    const cellIndex = oldCell?.cellIndex ?? 1;
    const spacer = (length: number) => length <= 0 ? ''
      : `<tr class="mi-issues-spacer" aria-hidden="true"><td colspan="${columnCount}" style="--mi-virtual-rows:${length}"></td></tr>`;
    const markup = spacer(first) + results.slice(first, end).map((row, index) => renderRow(row, first + index)).join('') + spacer(results.length - end);
    // Index notifications can arrive between pointerdown and click on an unchanged row.
    if (markup === renderedRows && reveal < 0) return;
    renderedRows = markup;
    body.innerHTML = markup;
    if (focusId) body.querySelector(`tr[data-issue="${CSS.escape(focusId)}"]`)?.setAttribute('aria-current', 'true');
    for (const [i, { field }] of columns.entries()) {
      if (!visible(field)) for (const cell of body.querySelectorAll<HTMLTableCellElement>(`tr[data-issue] td:nth-child(${i + 2})`)) cell.hidden = true;
    }
    sizing.ready();
    if (ready && restoreScroll && scroll.clientHeight) {
      const saved = restoreScroll;
      restoreScroll = null;
      scroll.scrollTo(Number(saved.left) || 0,Number(saved.top) || 0);
    }
    table.setAttribute('aria-rowcount', String(results.length + 1));
    icons(body);
    // Only edits inside the window need a follow-up render, not our own replacement.
    editing.takeRecords();
    if (reveal >= 0) {
      const row = body.querySelector<HTMLElement>('[data-issue="' + CSS.escape(createdId) + '"]');
      if (row) { fill.show(row, createdId); focusId = createdId; createdId = ''; }
    }
    paintSelection();
    if (focused) {
      const same = [...body.rows].find(row => row.dataset.issue === focused);
      const control = same?.cells[cellIndex]?.querySelector<HTMLElement>('button, input:not(:disabled)');
      restoreFocus(control ?? scroll);
    }
  }

  function queueRender() {
    if (renderFrame || signal.aborted) return;
    renderFrame = win.requestAnimationFrame(() => {
      renderFrame = 0;
      renderRows();
    });
  }

  function evaluate(resetScroll = false) {
    const evaluable = ready && !refError && !missingUser(query, ctx.me);
    results = evaluable ? runQuery(rows, query, { me: ctx.me, nowMs: Date.now() }) : [];
    showColumns();
    const resultIds = new Set(results.map(row => row.issue.id));
    for (const id of selected) if (!resultIds.has(id)) selected.delete(id);
    if (evaluable && !readError && pendingSaved.size) {
      const loadedIds = new Set(rows.map(row => row.issue.id));
      for (const id of pendingSaved) {
        if (!loadedIds.has(id)) continue;
        pendingSaved.delete(id);
        if (createdId === id && !resultIds.has(id)) createdId = '';
        if (!resultIds.has(id) && !outside.includes(id)) outside.push(id);
      }
    }
    outside = outside.filter(id => ctx.data.issues.has(id) && !resultIds.has(id));
    const markup = outside.length ? `<span>저장했어요. 현재 조건에 포함되지 않아요.</span>
      ${outside.map(id => `<button class="btn" type="button" data-issue-detail="${esc(id)}" aria-label="${esc(id)} 상세 열기 · 보기">${esc(id)} <span>보기</span></button>`).join('')}
      <button class="btn" type="button" data-issues="dismiss-outside">닫기</button>` : '';
    if (outsideMarkup !== markup) {
      outsideMarkup = markup;
      outsideMessage.innerHTML = markup;
    }
    outsideMessage.hidden = !outside.length;
    count.textContent = evaluable ? `${results.length.toLocaleString('ko')}건` : '';
    errorBar.hidden = !(refError || readError);
    errorBar.querySelector('span')!.textContent = refError || readError;
    retry.hidden = !readError;
    empty.hidden = !evaluable || !!results.length;
    empty.querySelector('span')!.textContent = rows.length ? '조건에 맞는 이슈가 없어요.' : '첫 이슈를 추가하세요.';
    empty.querySelector<HTMLButtonElement>('[data-issues=reset]')!.hidden = !query.where;
    empty.querySelector<HTMLButtonElement>('[data-issues=add]')!.hidden = !!query.where;
    paintHead();
    paintSelection();
    if (resetScroll) {
      restoreScroll = null;
      scroll.scrollTop = 0;
      memory.save(query,scroll);
    }
    ++drawVersion;
    queueRender();
  }

  async function reload(version: number) {
    try {
      const [next] = await Promise.all([loadRows(ctx.data),loadTones(ctx.data)]);
      if (signal.aborted || version !== loadVersion) return;
      rows = next;
      ready = true;
      readError = '';
      scroll.setAttribute('aria-busy', 'false');
      filters.refresh(false);
      evaluate();
    } catch {
      if (signal.aborted || version !== loadVersion) return;
      readError = '이슈와 연결 정보를 읽지 못했어요. 파일을 확인한 뒤 다시 읽으세요.';
      scroll.setAttribute('aria-busy', 'false');
      errorBar.hidden = false;
      errorBar.querySelector('span')!.textContent = refError || readError;
      retry.hidden = false;
      paintSelection();
    }
  }

  function queueLoad() {
    if (signal.aborted) return;
    ++loadVersion;
    if (loadFrame) return;
    loadFrame = win.requestAnimationFrame(() => {
      loadFrame = 0;
      void reload(loadVersion);
    });
  }

  function bulkNotice(message = '') {
    bulkError.textContent = message;
    bulkError.hidden = !message;
  }

  function chooseField(field: QuickField) {
    quick = field;
    bulkNotice();
    for (const btn of quickPanel.querySelectorAll<HTMLButtonElement>('[data-quick-field]')) {
      btn.setAttribute('aria-pressed', String(btn.dataset.quickField === field));
    }
    const button = (value:string, label:string) =>
      `<button type="button" class="btn${field === 'trash' ? ' danger' : ''}" data-quick-value="${esc(value)}">${esc(label)}</button>`;
    const date = field === 'due' || field === 'planned';
    const labels = field === 'status' ? ISSUE_STATUS_LABELS : field === 'priority' ? ISSUE_PRIORITY_LABELS
      : field === 'mark' ? { ...ISSUE_MARK_LABELS, '':'비우기' } : null;
    if (labels) quickValues.innerHTML = Object.entries(labels).map(([key,label]) => button(key,label)).join('');
    else if (field === 'trash') {
      const session = bulk!;
      const chosen = new Set(session.ids);
      const extra = branchIds(buildTree(ctx.data.issues.values()), chosen).filter(id => !chosen.has(id));
      const detail = extra.length ? '하위 이슈 ' + extra.length + '건을 포함해요. ' + esc(extra.join(', ')) + '. ' : '';
      quickValues.innerHTML = '<span>' + detail + '일지의 글은 남아요.</span>' +
        button('trash', (chosen.size + extra.length) + '건 휴지통으로 옮기기');
      session.children = undefined;
      void readTargets(session, extra, 'children');
    } else {
      const values = date ? [button(ctx.today,'오늘'),button(addDays(ctx.today,1),'내일')] :
        field === 'assignee' ? [...new Set([ctx.me, ...rows.map(row => row.issue.assignee)])]
          .filter((name): name is string => !!name).slice(0,6).map(name => button(name,name)) : [];
      quickValues.innerHTML = values.join('') + button('','비우기') +
        `<input type="${date ? 'date' : 'text'}" aria-label="${quickFields[field]} 입력" data-quick-input
          placeholder="${field === 'labels' ? '쉼표로 구분' : '직접 입력'}"><button class="btn pri" type="submit">적용</button>`;
    }
    paintBulk();
  }

  function paintBulk() {
    if (!bulk) return;
    const reviewed = !!bulk.draft;
    quickPanel.hidden = !quick;
    advanced.hidden = reviewed;
    advanced.textContent = quick ? '여러 항목 변경' : '한 항목 변경';
    advanced.disabled = bulk.saving;
    quickPanel.inert = bulk.saving;
    for (const button of quickValues.querySelectorAll('button')) {
      button.disabled = !bulk.targets || (quick === 'trash' && !bulk.children);
    }
    bulkFields.hidden = !!quick || reviewed;
    bulkSummary.hidden = !reviewed;
    back.hidden = !reviewed;
    review.hidden = !!quick || reviewed;
    confirm.hidden = !reviewed;
    review.disabled = confirm.disabled = !bulk.targets || bulk.saving || !canSelect();
    back.disabled = cancel.disabled = dismiss.disabled = bulk.saving;
    confirm.textContent = `${bulk.ids.length}건 변경`;
    const loading = !bulk.targets || (quick === 'trash' && !bulk.children);
    dialog.setAttribute('aria-busy', String(bulk.saving || (loading && bulkError.hidden)));
    for (const field of ['assignee', 'due', 'labels']) {
      const mode = form.elements.namedItem(field + 'Mode') as HTMLSelectElement;
      const control = form.elements.namedItem(field) as HTMLInputElement | HTMLTextAreaElement;
      control.disabled = mode.value !== 'set';
    }
  }

  async function openBulk() {
    if (!canSelect() || !selected.size || bulk) return;
    const ids = [...selected];
    const session: BulkSession = { ids, targets: null, draft: null, saving: false };
    bulk = session;
    chooseField('status');
    bulkNotice();
    const shown = ids.slice(0, 8).join(', ');
    const targetsLabel = dialog.querySelector<HTMLElement>('[data-bulk-targets]')!;
    targetsLabel.textContent = `${ids.length}건 · ${shown}${ids.length > 8 ? ` 외 ${ids.length - 8}건` : ''}`;
    paintSelection();
    dialog.querySelector<HTMLButtonElement>('[data-quick-field]')!.autofocus = true;
    dialog.showModal();
    await readTargets(session, ids, 'targets');
  }

  async function readTargets(session: BulkSession, ids: string[], field: 'targets' | 'children') {
    const trashButton = field === 'children' ? quickValues.querySelector('[data-quick-value=trash]') : null;
    const stale = () => signal.aborted || bulk !== session || (trashButton && !trashButton.isConnected);
    const sources = ids.map(id => ({ id, path: ctx.data.issues.get(id)?.path }));
    try {
      const targets: Target[] = [];
      for (let i = 0; i < sources.length; i += 32) {
        const batch = await Promise.all(sources.slice(i, i + 32).map(async ({ id, path }) => {
          const text = path ? await ctx.data.read(path) : null;
          if (!path || text === null) throw new Error(`${id} 원본을 읽지 못했어요. 닫은 뒤 대상을 확인하세요.`);
          return { id, path, text };
        }));
        if (stale()) return;
        targets.push(...batch);
      }
      session[field] = targets;
      paintBulk();
    } catch (error) {
      if (stale()) return;
      bulkNotice(error instanceof Error ? error.message : '원본을 읽지 못했어요. 닫은 뒤 대상을 다시 선택하세요.');
      paintBulk();
    }
  }

  function closeBulk(saved = false) {
    bulk = null;
    bulkComposing = false;
    dialog.close();
    if (saved) {
      selected.clear(); anchor = '';
      form.reset();
    }
    paintSelection();
    (bulkButton.disabled || bulkBar.hidden ? scroll : bulkButton).focus({ preventScroll: true });
  }

  async function submitBulk(picked?: string) {
    const session = bulk;
    if (!session?.targets || session.saving || bulkComposing || !canSelect()) return;
    if (quick === 'trash' && (!session.children || picked !== 'trash')) return;
    if (quick) {
      const value = picked ?? quickValues.querySelector<HTMLInputElement>('[data-quick-input]')?.value.trim();
      if (value === undefined || (picked === undefined && !value)) {
        bulkNotice('값을 입력하거나 비우기를 선택하세요.');
        return;
      }
      const change: Change = quick === 'labels' ? {labels:value.split(',').map(x=>x.trim()).filter(Boolean)}
        : quick === 'trash' ? {} : { [quick]:value };
      session.draft = {change,lines:[]};
    }
    if (!session.draft) {
      try {
        session.draft = readBulk(form);
        bulkSummary.querySelector('ul')!.innerHTML = session.draft.lines.map(line => `<li>${esc(line)}</li>`).join('');
        bulkNotice();
        paintBulk();
        confirm.focus();
      } catch (error) {
        bulkNotice(error instanceof Error ? error.message : '변경할 값을 확인하세요.');
      }
      return;
    }

    session.saving = true;
    bulkNotice();
    paintBulk();
    try {
      const trash = quick === 'trash';
      const targets = trash ? [...session.targets, ...session.children!] : session.targets;
      const count = targets.length;
      const changed = trash
        ? await trashBranch(ctx.data, [...session.ids], targets.map(row => row.id), targets)
        : await changeIssues(ctx, session.targets, session.draft.change);
      if (signal.aborted) return;
      if (!trash && changed) for (const id of session.ids) pendingSaved.add(id);
      closeBulk(true);
      if (changed) history(targets[0].path,'이슈 '+count+'건 '+(trash?'삭제':'변경'));
      if (changed) offerUndo(pane, ctx, count + (trash ? '건을 휴지통으로 옮겼어요.' : '건에 적용했어요.'));
      else ctx.notify('이미 같은 값이에요. 변경한 이슈가 없어요.');
      queueLoad();
    } catch (error) {
      if (signal.aborted) return;
      session.saving = false;
      session.draft = null;
      session.targets = null;
      const reason = error instanceof Error ? error.message.trim() : '선택한 이슈를 변경하지 못했어요.';
      bulkNotice(`${reason} 취소한 뒤 다시 열어 최신 원본을 확인하세요.`);
      paintBulk();
      cancel.focus();
    }
  }

  view.addEventListener('mi-query-validity', paintSelection, { signal });
  host.addEventListener('mi-query-context', () => {
    if (bulk && !bulk.saving) closeBulk();
    filters.refresh();
    evaluate();
  }, { signal });
  view.addEventListener('click', event => {
    const action = eventTarget(event, 'button[data-issues]')?.dataset.issues;
    switch (action) {
      case 'columns': {
        const menu = new Menu();
        for (const { field, name } of columns) command(menu, name, () => {
          const editing = body.querySelector('[data-inline-editor]')?.closest('td');
          if (editing && columns[editing.cellIndex - 1]?.field === field) {
            ctx.notify('입력 중인 열이에요. 저장하거나 Esc로 취소한 뒤 숨기세요.');
            return;
          }
          const key = field === 'created' || field === 'updated' ? field : '-' + field;
          if (!choices.delete(key)) choices.add(key);
          showColumns();
          void ctx.data.remember('issueColumns', [...choices]).catch(error => ctx.notify(error instanceof Error ? error.message : String(error)));
        }, { checked: visible(field) });
        showMenu(menu, view.querySelector<HTMLElement>('[data-issues=columns]')!);
        return;
      }
      case 'kanban': if (filterValid()) ctx.open('kanban', queryRef(query)); return;
      case 'retry': queueLoad(); return;
      case 'reset': filterEl.querySelector<HTMLButtonElement>('[data-if=reset]')?.click(); return;
      case 'add': inline.focusAdd(); return;
      case 'dismiss-outside': outside = []; outsideMessage.hidden = true; scroll.focus(); return;
      case 'deselect': selected.clear(); anchor = ''; paintSelection(); all.focus(); return;
      case 'bulk': void openBulk(); return;
    }
    const field = eventTarget(event, 'button[data-issue-sort]')?.dataset.issueSort as Sort['field'] | undefined;
    if (field && filterValid()) {
      const first = query.order[0];
      query = { where: query.where, order: [{ field, dir: first?.field === field && first.dir === 'asc' ? 'desc' : 'asc' }] };
      filters.set(query);
      evaluate(true);
    }
    const id = eventTarget(event, 'button[data-issue-detail]')?.dataset.issueDetail;
    const issue = id && ctx.data.issues.get(id);
    if (issue) inspect(ctx, issue);
  }, { signal });
  body.addEventListener('click', event => {
    if (!canSelect() || bulk || eventTarget(event, '[data-inline-editor]')) return;
    const id = eventTarget(event, 'tr[data-issue]')?.dataset.issue;
    if (!id) return;
    const checkbox = eventTarget(event, '[data-issue-pick]');
    if (!checkbox && !(event.ctrlKey || event.metaKey || event.shiftKey)) return;
    const start = results.findIndex(row => row.issue.id === anchor);
    if (event.shiftKey && start >= 0) {
      const end = results.findIndex(row => row.issue.id === id);
      if (end < 0) return;
      for (const row of results.slice(Math.min(start,end), Math.max(start,end) + 1)) selected.add(row.issue.id);
    } else {
      anchor = id;
      if (checkbox) return; // Native change also handles keyboard toggles.
      if (selected.has(id)) selected.delete(id);
      else selected.add(id);
    }
    event.stopPropagation();
    paintSelection();
  }, { signal });
  view.addEventListener('change', event => {
    if (!canSelect() || bulk) return;
    if (event.target === all) {
      selected.clear(); anchor = '';
      if (all.checked) for (const { issue } of results) selected.add(issue.id);
    } else {
      const checkbox = eventTarget(event, 'input[data-issue-pick]') as HTMLInputElement | null;
      if (!checkbox) return;
      const id = checkbox.dataset.issuePick!;
      if (checkbox.checked && results.some(({ issue }) => issue.id === id)) selected.add(id);
      else selected.delete(id);
    }
    paintSelection();
  }, { signal });
  function savePosition() {
    if (ready && !restoreScroll && !refError && scroll.clientHeight) memory.save(query,scroll);
  }
  scroll.addEventListener('scroll', () => { savePosition(); queueRender(); }, { signal, passive: true });
  bindIssueMenu(scroll, ctx, signal, {
    selector: 'tr[data-issue]',
    id: row => row.dataset.issue!,
    current: () => body.querySelector(`tr[data-issue="${CSS.escape(focusId)}"]`) ??
      body.querySelector<HTMLInputElement>('[data-issue-pick]:checked')?.closest('tr') ??
      body.querySelector('tr[data-issue]'),
    choose: focusRow,
    menu(issue, row, event) {
      if (selected.size < 2 || !selected.has(issue.id)) return false;
      const ids = [...selected];
      const menu = new Menu();
      command(menu, ids.length + '건 일괄 변경…', () => {
        if (ids.some(id => !ctx.data.issues.has(id))) return ctx.notify('이슈가 없어졌어요. 목록을 확인하세요.');
        if (ids.length !== selected.size || ids.some(id => !selected.has(id))) {
          return ctx.notify('선택이 바뀌었어요. 목록을 확인하세요.');
        }
        if (!signal.aborted) void openBulk();
      }, { disabled: !canSelect() || !!bulk });
      command(menu, '선택 해제', () => bulkBar.querySelector<HTMLButtonElement>('[data-issues=deselect]')!.click());
      showMenu(menu, row, event);
      return true;
    },
  });
  function focusRow(id: string) {
    if (id === focusId) return;
    body.querySelector('tr[aria-current]')?.removeAttribute('aria-current');
    focusId = id;
    body.querySelector(`tr[data-issue="${CSS.escape(id)}"]`)?.setAttribute('aria-current', 'true');
  }
  scroll.addEventListener('mi-read-issue',event=>{
    Object.assign((event as CustomEvent).detail,{issue:focusId,checked:[...selected]});
  },{signal});
  scroll.addEventListener('mi-restore-issue',event=>{
    const {issue,checked} = (event as CustomEvent<{issue:string;checked:string[]}>).detail;
    const ids = new Set(results.map(row=>row.issue.id));
    if (ids.has(issue)) focusRow(issue);
    for (const id of checked) if (ids.has(id)) selected.add(id);
    paintSelection();
  },{signal});
  scroll.addEventListener('focusin', event => {
    const id = eventTarget(event, 'tr[data-issue]')?.dataset.issue;
    if (id) focusRow(id);
  }, { signal });
  scroll.addEventListener('focusout', queueRender, { signal });
  pane.addEventListener('keydown', event => {
    if (keyboard(event,pane)!=='list' || event.ctrlKey || event.altKey ||
        event.metaKey || event.shiftKey || !results.length || bulk || inline.busy()) return;
    if (event.target !== pane && event.target !== scroll &&
        (!eventTarget(event, 'tr[data-issue]') || eventTarget(event, '[data-inline-editor]'))) return;
    const key = event.key.toLowerCase();
    if (tomorrowKey(event,ctx,view,eventTarget(event,'tr[data-issue]')?.dataset.issue ?? focusId)) return;
    if (!['j', 'k', 'arrowdown', 'arrowup'].includes(key)) return;
    event.preventDefault();
    event.stopPropagation();
    const index = results.findIndex(row => row.issue.id === focusId);
    const next = Math.max(0, Math.min(results.length - 1, index + (key === 'j' || key === 'arrowdown' ? 1 : -1)));
    const id = results[next].issue.id;
    scroll.focus({ preventScroll: true });
    if (!body.querySelector(`tr[data-issue="${CSS.escape(id)}"]`)) {
      scroll.scrollTop = next * measure.offsetHeight;
      renderRows();
    }
    focusRow(id);
    body.querySelector('tr[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, { signal });
  scroll.addEventListener('keydown', event => {
    if (keyboard(event,scroll)!=='list' || event.target !== scroll || event.key !== 'Enter') return;
    const id = results.some(row => row.issue.id === focusId) ? focusId : results[0]?.issue.id;
    const issue = id && ctx.data.issues.get(id);
    if (issue) { event.preventDefault(); inspect(ctx, issue); }
  }, { signal });
  dialog.addEventListener('change', paintBulk, { signal });
  dialog.addEventListener('click', event => {
    const action = eventTarget(event, 'button[data-bulk]')?.dataset.bulk;
    if (!bulk || bulk.saving || bulkComposing) return;
    const button = eventTarget(event, 'button');
    if (button?.dataset.quickField) { chooseField(button.dataset.quickField as QuickField); return; }
    if (button?.dataset.quickValue !== undefined) { void submitBulk(button.dataset.quickValue); return; }
    if (action === 'advanced') {
      if (quick) { quick = undefined; quickValues.replaceChildren(); paintBulk(); }
      else chooseField('status');
      return;
    }
    if (action === 'cancel' || action === 'close') closeBulk();
    if (action === 'back') {
      bulk.draft = null;
      paintBulk();
      review.focus();
    }
  }, { signal });
  dialog.addEventListener('submit', event => {
    event.preventDefault();
    void submitBulk();
  }, { signal });
  dialog.addEventListener('compositionstart', () => { bulkComposing = true; }, { signal });
  dialog.addEventListener('compositionend', () => { bulkComposing = false; }, { signal });
  guardFieldHistory(dialog,signal);
  dialog.addEventListener('keydown', event => {
    if (!bulkComposing && keyboard(event,dialog)==='dialog') return;
    event.stopPropagation();
    if (event.key === 'Enter' && (event.target as HTMLElement).tagName !== 'TEXTAREA') event.preventDefault();
  }, { signal });
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    if (bulk && !bulk.saving && !bulkComposing) closeBulk();
  }, { signal });

  const reactivate = () => { filters.refresh(); queueLoad(); };
  let showing = true;
  const size = new ResizeObserver(entries => {
    const viewport = entries.find(entry => entry.target === scroll);
    if (viewport) {
      const visible = viewport.contentRect.width > 0;
      if (visible && !showing && ready) win.requestAnimationFrame(()=>{
        if (showing && !signal.aborted) reactivate();
      });
      showing = visible;
    }
    queueRender();
  });
  size.observe(scroll);
  size.observe(measure);
  const editing = new MutationObserver(queueRender);
  editing.observe(body, { childList: true, subtree: true });
  const unsubscribe = ctx.data.subscribe(path => {
    if (path === filterPath) filters.refresh();
    else if (!path || (path.startsWith('MI/') && !path.startsWith('MI/보관/') && /\.(?:md|tsv)$/i.test(path))) queueLoad();
  });
  win.addEventListener('focus', reactivate, { signal });
  doc.addEventListener('visibilitychange', () => { if (!doc.hidden) reactivate(); }, { signal });
  scroll.setAttribute('aria-busy', 'true');
  evaluate();
  if (ref && initial.ok) memory.save(query,scroll);
  queueLoad();
  return () => {
    savePosition();
    controller.abort();
    size.disconnect();
    editing.disconnect();
    unsubscribe();
    win.cancelAnimationFrame(renderFrame);
    win.cancelAnimationFrame(loadFrame);
    dialog.close();
  };
};
