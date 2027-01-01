import { keyboard, restoreFocus as focusVisible, guardFieldHistory } from '../contract';
import { bindFilterEscape } from './filterEscape';
import type { Context } from '../contract';
import { bindDateInputs } from './panelPopover';
import { isDateKey } from '../core/dates';
import { escapeHtml as esc } from '../core/markdown/sanitize';
import { ISSUE_MARK_LABELS, ISSUE_PRIORITY_LABELS, ISSUE_STATUS_LABELS } from '../core/model';
import {
  formatQuery, fromBasic, parseQuery, serializeFilters, toBasic,
  type DateField, type Expr, type Facet, type FilterFile,
  type Problem, type Query, type Result, type Row, type Snapshot,
} from '../core/query';
import { loadFilters, saveFilters } from '../data/index';
import { bindTopLayerMotion } from '../ui/motion';

type ScreenState = { ref:string; quick:number[]; top:number; left:number; columns:Record<string,number> };
const recent = new WeakMap<Context['data'],Map<string,ScreenState>>();

// A new tab can mount before the previous tab's queued state write finishes.
export function filterState(ctx:Context, screen:'issues'|'kanban', ref:string, signal:AbortSignal) {
  const key = screen + 'View';
  const cache = recent.get(ctx.data) ?? new Map<string,ScreenState>();
  recent.set(ctx.data,cache);
  const saved = cache.get(key) ?? ctx.data.state<ScreenState|null>(key,null);
  const initial = ref ? null : saved;
  const parsed = readQueryRef(ref || (typeof initial?.ref === 'string' ? initial.ref : ''));
  let timer:ReturnType<typeof setTimeout> | undefined;
  let pending:ScreenState | undefined;
  function flush() {
    clearTimeout(timer);
    const value = pending;
    pending = undefined;
    if (!value || cache.get(key) !== value) return;
    void ctx.data.remember(key,value).catch(()=>ctx.notify('보기 설정을 저장하지 못했어요. 볼트 폴더를 확인하세요.'));
  }
  signal.addEventListener('abort',flush,{once:true});
  return {
    parsed, initial,
    save(query:Query, viewport:HTMLElement, quick?:Set<number>, columns:Record<string,number> = {}) {
      pending = {ref:queryRef(query), quick:[...quick ?? []], top:viewport.scrollTop, left:viewport.scrollLeft, columns};
      cache.set(key,pending);
      clearTimeout(timer);
      timer = setTimeout(flush,200);
    },
  };
}

export type FilterHost = { results: HTMLElement; initial: Query; invalidRef?: boolean; rows: () => readonly Row[]; apply: (q: Query, reset: boolean) => void };

const facets: Record<Facet, string> = {
  project: '프로젝트', product: '제품', status: '상태', assignee: '담당자',
  requester: '요청자', priority: '우선순위', labels: '라벨', mark: '표시',
};
const dates: Record<DateField, string> = { due: '납기', created: '생성', updated: '수정' };
const facetKeys = Object.keys(facets) as Facet[];
const dateKeys = Object.keys(dates) as DateField[];
const dateBounds = ['from', 'to'] as const;
const emptyQuery: Query = { where: null, order: [] };
const example = 'status IN (todo, doing) AND due >= startOfWeek() ORDER BY due ASC';
type Options = Map<string, string>;
type SavedMode = 'list' | 'new' | 'copy' | 'rename' | 'update' | 'delete';
type Editor = {
  mode: SavedMode; id: string; base: Snapshot<FilterFile> | null; query: string;
};

export function queryRef(q: Query): string {
  return 'q:' + encodeURIComponent(formatQuery(q));
}

export function readQueryRef(ref: string): Result<Query> {
  if (!ref) return { ok: true, value: emptyQuery };
  if (ref.startsWith('q:')) {
    let source: string;
    try { source = decodeURIComponent(ref.slice(2)); }
    catch { return invalidRef(ref); }
    return parseQuery(source);
  }
  return invalidRef(ref);
}

function invalidRef(ref: string): Result<Query> {
  return { ok: false, error: { offset: 0, length: ref.length, message: '검색 조건 링크를 읽을 수 없어요. 조건을 다시 입력하세요.' } };
}

function optionsFor(field: Facet, rows: readonly Row[]): Options {
  switch (field) {
    case 'status': return new Map(Object.entries(ISSUE_STATUS_LABELS));
    case 'priority': return new Map(Object.entries(ISSUE_PRIORITY_LABELS));
    case 'mark': return new Map(Object.entries(ISSUE_MARK_LABELS));
  }
  const options = new Map<string, string>([['', field === 'project' || field === 'product' ? '미연결' : '미지정']]);
  for (const { issue, projectId, projectName, ref } of rows) {
    switch (field) {
      case 'project': if (projectId) options.set(projectId, projectName || projectId); break;
      case 'product': if (ref?.productId) options.set(ref.productId, ref.productName || ref.productId); break;
      case 'assignee': if (issue.assignee) options.set(issue.assignee, issue.assignee); break;
      case 'requester': if (issue.requester) options.set(issue.requester, issue.requester); break;
      case 'labels': for (const label of issue.labels ?? []) options.set(label, label); break;
    }
  }
  return options;
}

function usesCurrentUser(expr: Expr | null): boolean {
  if (!expr) return false;
  if (expr.kind === 'test') return expr.values.some(value => 'fn' in value && value.fn === 'currentUser');
  if (expr.kind === 'not') return usesCurrentUser(expr.child);
  return usesCurrentUser(expr.left) || usesCurrentUser(expr.right);
}

export function missingUser(query: Query, me: string): string {
  return !me.trim() && usesCurrentUser(query.where) ? '내 이름이 비어 있어요. 설정에서 이름을 입력하세요.' : '';
}

function dateLabel(field: DateField, bound: typeof dateBounds[number]): string {
  return `${dates[field]} ${bound === 'from' ? '시작' : '끝'}`;
}

export function mountFilters(
  el: HTMLElement, ctx: Context, host: FilterHost, signal: AbortSignal,
): { set(q: Query): void; refresh(readSaved?: boolean): void } {
  let query = host.initial;
  let invalidRef = host.invalidRef ?? false;
  let basic = toBasic(query);
  let advanced = basic === null;
  let problem: Problem | null = null;
  let composing: HTMLElement | null = null;
  let openedFacet: Facet | null = null;
  let candidateCache = new Map<Facet, Options>();
  let chipMarkup = '';
  let lastUser = ctx.me;
  const doc = el.ownerDocument;
  const prefix = `mi-filter-${crypto.randomUUID()}`;
  el.classList.add('mi-issue-filters');
  el.innerHTML = `
    <div class="mi-filter-toolbar">
      <div class="seg" role="group" aria-label="필터 방식">
        <button type="button" data-if-mode="basic">기본</button><button type="button" data-if-mode="advanced">고급</button>
      </div>
      <span class="sp"></span>
      <button type="button" class="btn ghost" data-if="new">필터 저장</button>
      <button type="button" class="btn ghost" data-if="library">필터 불러오기</button>
      <button type="button" class="btn ghost" data-if="reset">필터 초기화</button>
    </div>
    <div class="mi-filter-basic">
      <input type="search" aria-label="이슈 텍스트" placeholder="번호·제목·연결 항목 찾기">
      <div class="mi-filter-facets">
        ${facetKeys.map(key => `<button type="button" class="btn" data-filter-facet="${key}" aria-expanded="false" aria-controls="${prefix}-facet" popovertarget="${prefix}-facet">${facets[key]}</button>`).join('')}
        <button type="button" class="btn" data-if="dates" aria-expanded="false" aria-controls="${prefix}-dates" popovertarget="${prefix}-dates">기간</button>
      </div>
      <div class="mi-filter-chips" aria-label="적용 조건"></div>
    </div>
    <div class="mi-filter-advanced">
      <div class="mi-filter-expression">
        <textarea rows="2" aria-label="고급 조건식" aria-describedby="${prefix}-example ${prefix}-message" spellcheck="false"></textarea>
        <button type="button" class="btn pri" data-if="apply">적용</button>
      </div>
      <div class="mi-filter-example" id="${prefix}-example">예시 <code>${example}</code> · Shift+Enter 줄바꿈</div>
    </div>
    <p class="mi-filter-message" id="${prefix}-message" role="status" hidden></p>
    <div class="mi-filter-pop pop" id="${prefix}-facet" popover="auto" role="group">
      <div class="mi-filter-pop-head"><strong></strong><button type="button" class="btn" data-if="close-facet">닫기</button></div>
      <input type="search" aria-label="필터 값 찾기" placeholder="값 찾기">
      <div class="mi-filter-values"></div>
    </div>
    <div class="mi-filter-pop pop" id="${prefix}-dates" popover="auto" role="group" aria-label="기간 조건">
      <div class="mi-filter-pop-head"><strong>기간 조건</strong><button type="button" class="btn" data-if="close-dates" aria-label="기간 닫기">닫기</button></div>
      ${dateKeys.map(field => `<fieldset><legend>${dates[field]}</legend>${dateBounds.map(bound => `<label>
        ${bound === 'from' ? '시작' : '끝'}<input type="date" data-date-field="${field}" data-date-bound="${bound}" aria-label="${dateLabel(field, bound)}">
      </label>`).join('')}</fieldset>`).join('')}
    </div>`;

  const basicPanel = el.querySelector<HTMLElement>('.mi-filter-basic')!;
  const advancedPanel = el.querySelector<HTMLElement>('.mi-filter-advanced')!;
  const textInput = basicPanel.querySelector<HTMLInputElement>('input')!;
  const expression = advancedPanel.querySelector('textarea')!;
  const chips = basicPanel.querySelector<HTMLElement>('.mi-filter-chips')!;
  const message = el.querySelector<HTMLElement>('.mi-filter-message')!;
  const saveButton = el.querySelector<HTMLButtonElement>('[data-if=new]')!;
  const dateButton = el.querySelector<HTMLButtonElement>('[data-if=dates]')!;
  const facetPopover = el.querySelector<HTMLElement>(`#${prefix}-facet`)!;
  const datePopover = el.querySelector<HTMLElement>(`#${prefix}-dates`)!;
  const values = facetPopover.querySelector<HTMLElement>('.mi-filter-values')!;
  const valueSearch = facetPopover.querySelector<HTMLInputElement>('input')!;
  const dateInputs = [...datePopover.querySelectorAll<HTMLInputElement>('input')];
  const getOptions = (field: Facet) => {
    let options = candidateCache.get(field);
    if (!options) {
      options = optionsFor(field, host.rows());
      candidateCache.set(field, options);
    }
    return options;
  };
  const displayValue = (field: Facet, value: string) => getOptions(field).get(value) ?? value;

  function showMessage(text = '', error = false) {
    message.textContent = text;
    message.hidden = !text;
    message.classList.toggle('mi-filter-error', error);
  }

  const invalidQuery = () => invalidRef || !!problem || (composing !== null && !dialog.contains(composing)) || !!missingUser(query, ctx.me);
  function syncValidity() {
    const invalid = invalidQuery();
    const changed = el.hasAttribute('data-query-invalid') !== invalid;
    el.toggleAttribute('data-query-invalid', invalid);
    saveButton.disabled = invalid;
    expression.setAttribute('aria-invalid', String(advanced && !!problem));
    if (changed) el.dispatchEvent(new CustomEvent('mi-query-validity', { bubbles: true, detail: { valid: !invalid } }));
  }

  function validation(error: Problem | null) {
    problem = error;
    syncValidity();
    if (error) {
      const token = expression.value.slice(error.offset,error.offset + error.length);
      const reason = error.message.startsWith('날짜가 올바르지') && token
        ? '‘' + token + '’은 날짜가 아니에요. ' + ctx.today + '처럼 적으세요.' : error.message;
      showMessage(advanced ? (error.offset + 1) + '번째 위치 · ' + reason + ' 아래는 이전 조건의 결과예요.' : error.message, true);
    } else {
      showMessage(missingUser(query, ctx.me), true);
    }
  }

  function paintModes() {
    basicPanel.hidden = advanced;
    advancedPanel.hidden = !advanced;
    for (const toggle of el.querySelectorAll<HTMLButtonElement>('[data-if-mode]')) {
      const active = (toggle.dataset.ifMode === 'advanced') === advanced;
      toggle.classList.toggle('on', active);
      toggle.setAttribute('aria-pressed', String(active));
    }
  }

  function paintChips() {
    if (!basic) {
      if (chipMarkup) chips.replaceChildren();
      chipMarkup = '';
      return;
    }
    const chip = (label: string, attrs: string) =>
      `<button type="button" class="btn mi-filter-chip" data-if="remove" ${attrs} aria-label="${esc(label)} 조건 제거">${esc(label)} <span aria-hidden="true">×</span></button>`;
    const html = facetKeys.flatMap(field => (basic?.[field] ?? []).map(value =>
      chip(`${facets[field]} · ${displayValue(field, value)}`, `data-facet="${field}" data-value="${esc(value)}"`)));
    for (const field of dateKeys) {
      const range = basic[field];
      if (range?.from || range?.to) html.push(chip(`${dates[field]} · ${range.from ?? ''} ~ ${range.to ?? ''}`, `data-range="${field}"`));
    }
    if (basic.text) html.push(chip(`텍스트 · ${basic.text}`, 'data-text'));
    const markup = html.join('');
    if (chipMarkup !== markup) {
      chipMarkup = markup;
      chips.innerHTML = markup;
    }
    for (const button of el.querySelectorAll<HTMLButtonElement>('[data-filter-facet]')) {
      const field = button.dataset.filterFacet as Facet;
      const count = basic[field]?.length ?? 0;
      button.classList.toggle('on', count > 0);
      button.textContent = count ? `${facets[field]} ${count}` : facets[field];
    }
    dateButton.classList.toggle('on', dateKeys.some(field => !!basic?.[field]));
  }

  function syncInputs() {
    textInput.value = basic?.text ?? '';
    for (const input of dateInputs) {
      input.defaultValue = input.value = basic?.[input.dataset.dateField as DateField]?.[input.dataset.dateBound as typeof dateBounds[number]] ?? '';
      input.removeAttribute('aria-invalid');
    }
    expression.value = formatQuery(query);
    paintModes();
    paintChips();
  }

  function apply(next: Query, source: 'basic' | 'advanced' | 'saved' | 'reset') {
    const changed = invalidRef || formatQuery(next) !== formatQuery(query);
    invalidRef = false;
    query = next;
    if (source !== 'basic') basic = toBasic(next);
    if (source === 'saved') advanced = basic === null;
    if (source === 'reset') {
      advanced = false;
      currentSaved = '';
    }
    if (source === 'saved' || source === 'reset') syncInputs();
    else if (source === 'basic') {
      expression.value = formatQuery(next);
      paintChips();
    }
    validation(null);
    // An explicit apply also recovers a view opened from an invalid reference.
    if (changed || source !== 'basic') host.apply(query, source === 'reset');
  }

  function applyBasic() {
    if (!basic || composing) return;
    for (const input of dateInputs) input.removeAttribute('aria-invalid');
    const input = dateInputs.find(item => item.validity.badInput || (item.value && !isDateKey(item.value)));
    const inverted = dateKeys.find(key => {
      const range = basic?.[key];
      return !!(range?.from && range.to && range.from > range.to);
    });
    if (input || inverted) {
      const field = (input?.dataset.dateField as DateField | undefined) ?? inverted!;
      for (const control of dateInputs.filter(item => item.dataset.dateField === field)) control.setAttribute('aria-invalid', 'true');
      validation({ offset: 0, length: 0, message: `${dates[field]} 기간을 적용할 수 없어요. 시작일과 끝일을 확인하세요.` });
      return;
    }
    const next = fromBasic(basic, query.order);
    if (!next.ok) validation(next.error);
    else apply(next.value, 'basic');
  }

  function applyExpression() {
    if (composing) return;
    const result = parseQuery(expression.value);
    if (result.ok) { apply(result.value, 'advanced'); return; }
    validation(result.error);
    const { offset, length } = result.error;
    expression.focus();
    expression.setSelectionRange(offset, offset + Math.max(length, 1));
  }

  function paintValues(restoreFocus = false) {
    if (!openedFacet) return;
    const options = new Map(getOptions(openedFacet));
    const selected = basic?.[openedFacet] ?? [];
    for (const value of selected) if (!options.has(value)) options.set(value, value);
    const term = valueSearch.value.trim().normalize('NFC').toLocaleLowerCase('ko');
    const visible = [...options].filter(pair =>
      pair.some(value => value.normalize('NFC').toLocaleLowerCase('ko').includes(term)));
    const focused = restoreFocus && values.contains(doc.activeElement) ? (doc.activeElement as HTMLInputElement).value : undefined;
    const field = openedFacet;
    const counts = new Map<string, number>();
    for (const label of options.values()) counts.set(label, (counts.get(label) ?? 0) + 1);
    if (field !== 'status') visible.sort(([a, aLabel], [b, bLabel]) =>
      Number(!b) - Number(!a) || aLabel.localeCompare(bLabel, 'ko') || a.localeCompare(b, 'ko'));
    values.innerHTML = visible.length ? visible.map(([value, label]) => {
      const key = field === 'project' || field === 'product';
      const hint = key && value && value !== label ? ` <small>${esc(value)}</small>` : '';
      const accessible = hint && (counts.get(label) ?? 0) > 1 ? `${label} · ${value}` : label;
      return `<label><input type="checkbox" data-if-value value="${esc(value)}" aria-label="${esc(accessible)}"${selected.includes(value) ? ' checked' : ''}><span>${esc(label)}${hint}</span></label>`;
    }).join('') : '<p>일치하는 값이 없어요.</p>';
    if (focused !== undefined) {
      focusVisible([...values.querySelectorAll<HTMLInputElement>('input')].find(input => input.value === focused) ?? valueSearch);
    }
  }

  function openPopover(popover: HTMLElement, anchor: HTMLElement) {
    const rect = anchor.getBoundingClientRect();
    popover.style.setProperty('--mi-filter-left', `${rect.left}px`);
    popover.style.setProperty('--mi-filter-top', `${rect.bottom}px`);
    popover.style.setProperty('--mi-filter-bottom', `${rect.top}px`);
    popover.classList.remove('mi-above');
    if (!popover.matches(':popover-open')) popover.showPopover();
    popover.classList.toggle('mi-above', popover.getBoundingClientRect().bottom > doc.documentElement.clientHeight
      && rect.top > doc.documentElement.clientHeight - rect.bottom);
  }

  bindTopLayerMotion(facetPopover, () => {});
  bindTopLayerMotion(datePopover, () => {});
  facetPopover.addEventListener('toggle', () => {
    const open = facetPopover.matches(':popover-open');
    for (const button of el.querySelectorAll<HTMLButtonElement>('[data-filter-facet]')) {
      button.setAttribute('aria-expanded', String(open && button.dataset.filterFacet === openedFacet));
    }
    if (!open) openedFacet = null;
  }, { signal });
  datePopover.addEventListener('toggle', () => dateButton.setAttribute('aria-expanded', String(datePopover.matches(':popover-open'))), { signal });

  let currentSaved = '';
  let snapshot: Snapshot<FilterFile> | null = null;
  let filterError = '';
  let loadVersion = 0;
  let loading = false;
  let saving = false;
  let editor: Editor | null = null;
  let dialogTrigger: HTMLElement | null = null;

  const dialog = doc.createElement('dialog');
  dialog.className = 'mi-filter-dialog';
  dialog.setAttribute('aria-label', '필터 저장');
  dialog.innerHTML = `<form>
    <div class="mi-filter-pop-head"><h2>필터 저장</h2><button type="button" class="mi-dialog-close" data-saved="close" aria-label="닫기">×</button></div>
    <div data-saved-list>
      <div class="mi-filter-actions" data-filter-shortcuts></div>
      <label class="mi-filter-dialog-label">저장한 필터<select aria-label="저장한 필터"></select></label>
      <div class="mi-filter-actions">
        <button type="button" class="btn pri" data-saved="load">불러오기</button>
        <button type="button" class="btn" data-saved="update" title="선택한 저장 필터를 현재 검색 조건으로 갱신">현재 조건으로 갱신</button>
        <button type="button" class="btn" data-saved="copy">다른 이름으로 저장</button>
        <button type="button" class="btn" data-saved="rename">이름 바꾸기</button>
        <button type="button" class="btn" data-saved="delete">삭제</button>
      </div>
    </div>
    <div data-saved-edit hidden>
      <p data-saved-description></p>
      <label class="mi-filter-dialog-label">필터 이름<input type="text" aria-label="필터 이름"></label>
      <div class="mi-filter-actions">
        <button type="button" class="btn" data-saved="cancel">취소</button>
        <button type="submit" class="btn pri"></button>
      </div>
    </div>
    <p data-saved-error role="alert" hidden></p>
    <button type="button" class="btn" data-saved="reload" hidden>다시 불러오기</button>
  </form>`;
  el.append(dialog);
  bindTopLayerMotion(dialog, () => {});
  const listPanel = dialog.querySelector<HTMLElement>('[data-saved-list]')!;
  const editPanel = dialog.querySelector<HTMLElement>('[data-saved-edit]')!;
  const list = listPanel.querySelector('select')!;
  const name = editPanel.querySelector('input')!;
  const description = editPanel.querySelector<HTMLElement>('[data-saved-description]')!;
  const submit = editPanel.querySelector<HTMLButtonElement>('button[type=submit]')!;
  const savedError = dialog.querySelector<HTMLElement>('[data-saved-error]')!;
  const reloadButton = dialog.querySelector<HTMLButtonElement>('[data-saved=reload]')!;
  const cancelEdit = dialog.querySelector<HTMLButtonElement>('[data-saved=cancel]')!;
  const closeSaved = dialog.querySelector<HTMLButtonElement>('[data-saved=close]')!;
  let writeError = '';
  let reloadRequired = false;
  let listMarkup = '';

  function paintSaved() {
    const selected = list.value || currentSaved;
    const filters = snapshot?.value.filters ?? [];
    const options = filters.map(filter => `<option value="${esc(filter.id)}">${esc(filter.name)}</option>`).join('');
    if (listMarkup !== options) {
      listMarkup = options;
      list.innerHTML = options;
      listPanel.querySelector('[data-filter-shortcuts]')!.innerHTML = filters.map(filter =>
        `<button type="button" class="btn" data-saved="load" data-filter-id="${esc(filter.id)}" title="${esc(filter.name)}">${esc(filter.name)}</button>`).join('');
    }
    if (filters.some(filter => filter.id === selected)) list.value = selected;
    list.disabled = !filters.length;
    const actions = [...listPanel.querySelectorAll<HTMLButtonElement>('button')];
    for (const button of actions) {
      const action = button.dataset.saved;
      button.disabled = !snapshot
        || (action !== 'copy' && !list.value)
        || ((action === 'update' || action === 'copy') && invalidQuery());
    }
    const mode = editor?.mode ?? 'list';
    const heading = mode === 'list' ? '필터 불러오기' : mode === 'rename' ? '이름 바꾸기' :
      mode === 'delete' ? '필터 삭제' : mode === 'update' ? '필터 갱신' : '필터 저장';
    dialog.querySelector('h2')!.textContent = heading;
    dialog.setAttribute('aria-label',heading);
    listPanel.hidden = mode !== 'list';
    editPanel.hidden = mode === 'list';
    name.parentElement!.hidden = mode === 'delete' || mode === 'update';
    submit.disabled = saving || !snapshot || !editor?.base || reloadRequired || (mode !== 'rename' && mode !== 'delete' && invalidQuery());
    closeSaved.disabled = cancelEdit.disabled = saving;
    dialog.setAttribute('aria-busy', String(loading || saving));
    savedError.textContent = writeError || filterError;
    savedError.hidden = !savedError.textContent;
    reloadButton.hidden = !(reloadRequired || filterError);
    reloadButton.disabled = loading || saving;
  }

  async function reloadFilters(rebase = false) {
    const version = ++loadVersion;
    loading = true;
    paintSaved();
    try {
      const latest = await loadFilters(ctx.data);
      if (signal.aborted || version !== loadVersion) return;
      snapshot = latest;
      filterError = '';
      if (editor && (rebase || editor.base === null) && !saving) {
        if (editor.id && !latest.value.filters.some(filter => filter.id === editor!.id)) {
          writeError = '선택한 필터가 삭제됐어요. 목록으로 돌아가 다른 이름으로 저장하세요.';
          editor.base = null;
        } else {
          editor.base = latest;
          writeError = '';
        }
        reloadRequired = false;
      }
    } catch {
      if (signal.aborted || version !== loadVersion) return;
      snapshot = null;
      filterError = '저장 필터를 읽지 못했어요. 파일을 확인한 뒤 다시 불러오세요.';
    } finally {
      if (!signal.aborted && version === loadVersion) {
        loading = false;
        paintSaved();
      }
    }
  }

  function editSaved(mode: SavedMode) {
    if (mode !== 'list' && mode !== 'rename' && mode !== 'delete' && invalidQuery()) return;
    const target = snapshot?.value.filters.find(filter => filter.id === list.value);
    const id = mode === 'rename' || mode === 'delete' || mode === 'update' ? target?.id : '';
    if (id === undefined) return;
    editor = { mode, id, base: snapshot, query: formatQuery(query) };
    writeError = '';
    reloadRequired = false;
    name.value = mode === 'rename' ? target?.name ?? '' : '';
    description.textContent = mode === 'delete' ? `‘${target?.name}’ 필터를 삭제할까요?`
      : mode === 'update' ? `‘${target?.name}’ 필터를 현재 조건으로 갱신할까요?` : '';
    description.hidden = !description.textContent;
    submit.textContent = mode === 'delete' ? '삭제 확인' : mode === 'update' ? '갱신 확인' : '저장';
    cancelEdit.textContent = mode === 'delete' ? '삭제 취소' : '취소';
    paintSaved();
    if (!dialog.open) return;
    if (mode === 'new' || mode === 'copy' || mode === 'rename') name.focus();
    else if (mode === 'list') (list.disabled ? closeSaved : list).focus();
    else cancelEdit.focus();
  }

  function openSaved(mode: 'list' | 'new', trigger: HTMLElement) {
    if (mode === 'new' && invalidQuery()) return;
    dialogTrigger = trigger;
    if (currentSaved && [...list.options].some(option => option.value === currentSaved)) list.value = currentSaved;
    editSaved(mode);
    dialog.showModal();
    if (mode === 'new') name.focus();
    else (list.disabled ? closeSaved : list).focus();
    void reloadFilters();
  }

  function closeLibrary(onCloseFocus = dialogTrigger) {
    if (!saving) {
      dialog.close();
      focusVisible(onCloseFocus);
    }
  }

  async function submitSaved() {
    if (!editor?.base || saving || reloadRequired || !snapshot || composing) return;
    const { base, mode, id, query: savedQuery } = editor;
    if (mode === 'list' || (mode !== 'delete' && mode !== 'rename' && invalidQuery())) return;
    const submitted = name.value;
    const named = submitted.trim().normalize('NFC');
    if ((mode === 'new' || mode === 'copy' || mode === 'rename') && !named) {
      writeError = '이름이 비어 있어요. 필터 이름을 입력하세요.';
      paintSaved();
      name.focus();
      return;
    }
    const newId = id || crypto.randomUUID();
    const previous = base.value.filters;
    const next = mode === 'new' || mode === 'copy' ? [...previous, { id: newId, name: named, query: savedQuery }]
      : mode === 'delete' ? previous.filter(filter => filter.id !== id)
      : previous.map(filter => filter.id === id
        ? (mode === 'rename' ? { ...filter, name: named } : { ...filter, query: savedQuery }) : filter);
    const file: FilterFile = { ...base.value, v: 1, filters: next };
    const checked = serializeFilters(file);
    if (!checked.ok) {
      writeError = checked.error.message;
      paintSaved();
      if (!name.parentElement!.hidden) name.focus();
      return;
    }
    saving = true;
    writeError = '';
    paintSaved();
    try {
      const saved = await saveFilters(ctx.data, base, file);
      if (signal.aborted) return;
      snapshot = saved;
      ++loadVersion;
      loading = false;
      filterError = '';
      if (mode === 'delete' && id === currentSaved) currentSaved = '';
      if (mode === 'new' || mode === 'copy' || mode === 'update') currentSaved = newId;
      saving = false;
      if ((mode === 'new' || mode === 'copy' || mode === 'rename') && (name.value !== submitted || composing === name)) {
        editor = { mode:'rename', id:newId, base:saved, query:savedQuery };
        writeError = '이름이 바뀌었어요. 다시 저장하세요.';
      } else closeLibrary();
    } catch (error) {
      if (signal.aborted) return;
      reloadRequired = true;
      const reason = error instanceof Error ? error.message.trim() : '';
      writeError = `${reason ? reason + ' ' : '저장하지 못했어요. '}필터를 다시 불러와 확인하세요.`;
    } finally {
      if (!signal.aborted) {
        saving = false;
        paintSaved();
      }
    }
  }

  function changeMode(next: boolean) {
    if (next === advanced || composing) return;
    if (next) {
      if (problem) return;
      expression.value = formatQuery(query);
    } else {
      const result = parseQuery(expression.value);
      if (!result.ok) { validation(result.error); return; }
      const converted = toBasic(result.value);
      if (converted === null) {
        showMessage('기본으로 바꾸면 일부 조건이 사라져요. 고급에서 계속 편집하세요.');
        return;
      }
      apply(result.value, 'advanced');
      basic = converted;
    }
    facetPopover.hidePopover();
    datePopover.hidePopover();
    advanced = next;
    syncInputs();
  }

  function setBasicText() {
    if (!basic) return;
    basic.text = textInput.value;
    applyBasic();
  }

  values.tabIndex = -1;
  bindFilterEscape(textInput, host.results, setBasicText);
  bindFilterEscape(expression, host.results, applyExpression);
  bindFilterEscape(valueSearch, values, paintValues);
  el.addEventListener('compositionstart', event => {
    composing = event.target as HTMLElement;
    syncValidity();
  }, { signal });
  el.addEventListener('compositionend', event => {
    if (event.target !== composing) return;
    composing = null;
    if (event.target === expression) {
      const result = parseQuery(expression.value);
      validation(result.ok ? null : result.error);
    } else if (event.target === textInput) setBasicText();
    else if (event.target === valueSearch) paintValues();
    syncValidity();
  }, { signal });
  el.addEventListener('input', event => {
    if ((event as InputEvent).isComposing || composing) return;
    if (event.target === expression) {
      const result = parseQuery(expression.value);
      validation(result.ok ? null : result.error);
    } else if (event.target === textInput) setBasicText();
    else if (event.target === valueSearch) paintValues();
  }, { signal });
  bindDateInputs(datePopover, 'input[data-date-field]', signal, date => {
    if (!basic) return;
    date.defaultValue = date.value;
    const field = date.dataset.dateField as DateField;
    const bound = date.dataset.dateBound as typeof dateBounds[number];
    const range = { ...basic[field], [bound]: date.value || undefined };
    basic[field] = range.from || range.to ? range : undefined;
    applyBasic();
  });
  el.addEventListener('change', event => {
    const field = openedFacet;
    const checkbox = event.target as HTMLInputElement;
    if (!basic || !field || !checkbox.matches('input[data-if-value]')) return;
    const selected = basic[field] ?? [];
    basic[field] = checkbox.checked ? [...selected, checkbox.value] : selected.filter(value => value !== checkbox.value);
    applyBasic();
  }, { signal });
  guardFieldHistory(el,signal);
  el.addEventListener('keydown', event => {
    if (keyboard(event,el)==='nothing' || composing) {
      if (event.key === 'Enter' && event.target === name) event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.target === expression && event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      applyExpression();
    }
  }, { signal });
  el.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button');
    if (!button || !el.contains(button)) return;
    if (composing) { event.preventDefault(); return; }
    const mode = button.dataset.ifMode;
    if (mode) { changeMode(mode === 'advanced'); return; }
    const facet = button.dataset.filterFacet as Facet | undefined;
    if (facet) {
      event.preventDefault();
      if (facet === openedFacet && facetPopover.matches(':popover-open')) facetPopover.hidePopover();
      else {
        openedFacet = facet;
        facetPopover.setAttribute('aria-label', facets[facet]);
        facetPopover.querySelector('strong')!.textContent = facets[facet];
        valueSearch.value = '';
        paintValues();
        openPopover(facetPopover, button);
        valueSearch.focus({ preventScroll: true });
      }
      return;
    }
    switch (button.dataset.if) {
      case 'dates':
        event.preventDefault();
        if (datePopover.matches(':popover-open')) datePopover.hidePopover(); else openPopover(datePopover, button);
        break;
      case 'close-dates': datePopover.hidePopover(); dateButton.focus(); break;
      case 'close-facet': {
        const field = openedFacet;
        facetPopover.hidePopover();
        el.querySelector<HTMLElement>(`[data-filter-facet="${field}"]`)?.focus();
        break;
      }
      case 'apply': applyExpression(); break;
      case 'new': openSaved('new', button); break;
      case 'library': openSaved('list', button); break;
      case 'reset': apply(emptyQuery, 'reset'); break;
      case 'remove': {
        if (!basic) return;
        const field = button.dataset.facet as Facet | undefined;
        const range = button.dataset.range as DateField | undefined;
        if (field) basic[field] = basic[field]?.filter(value => value !== button.dataset.value);
        else if (range) {
          basic[range] = undefined;
          for (const input of dateInputs) if (input.dataset.dateField === range) input.defaultValue = input.value = '';
        } else basic.text = textInput.value = '';
        applyBasic();
        (field ? el.querySelector<HTMLElement>(`[data-filter-facet="${field}"]`) : range ? dateButton : textInput)?.focus();
        break;
      }
    }
    switch (button.dataset.saved) {
      case 'close': closeLibrary(); break;
      case 'cancel': if (editor?.mode === 'new') closeLibrary(); else editSaved('list'); break;
      case 'reload': void reloadFilters(true); break;
      case 'load': {
        const filter = snapshot?.value.filters.find(item => item.id === (button.dataset.filterId ?? list.value));
        if (!filter) return;
        const result = parseQuery(filter.query);
        if (result.ok) {
          currentSaved = filter.id;
          apply(result.value, 'saved');
          closeLibrary();
        } else {
          writeError = result.error.message;
          paintSaved();
        }
        break;
      }
      case 'copy': case 'rename': case 'update': case 'delete': editSaved(button.dataset.saved); break;
    }
  }, { signal });
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    if (!composing) closeLibrary();
  }, { signal });
  dialog.addEventListener('submit', event => {
    event.preventDefault();
    void submitSaved();
  }, { signal });
  signal.addEventListener('abort', () => {
    if (dialog.open) dialog.close();
    if (facetPopover.matches(':popover-open')) facetPopover.hidePopover();
    if (datePopover.matches(':popover-open')) datePopover.hidePopover();
  }, { once: true });
  syncInputs();
  validation(null);
  void reloadFilters();
  return {
    set(next) {
      const previous = formatQuery(query);
      query = next;
      if (!advanced) {
        if (!problem && composing !== textInput) {
          basic = toBasic(next);
          if (basic === null) advanced = true;
          syncInputs();
        }
      } else if (composing !== expression) {
        const draft = parseQuery(expression.value);
        if (draft.ok) {
          const text = formatQuery(draft.value) === previous
            ? formatQuery(next) : formatQuery({ where: draft.value.where, order: next.order });
          if (expression.value !== text) {
            const { selectionStart, selectionEnd, selectionDirection } = expression;
            expression.value = text;
            if (doc.activeElement === expression) expression.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
          }
        }
      }
      if (!problem) validation(null);
    },
    refresh(readSaved = true) {
      if (lastUser !== ctx.me) {
        lastUser = ctx.me;
        if (!problem && !composing) validation(null);
      }
      candidateCache = new Map();
      paintChips();
      if (openedFacet && composing !== valueSearch) paintValues(true);
      if (readSaved) void reloadFilters();
    },
  };
}
