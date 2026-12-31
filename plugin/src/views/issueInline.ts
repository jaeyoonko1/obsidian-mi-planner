import { guardFieldHistory, keyboard, restoreFocus as focusVisible } from '../contract';
import { fieldDraft } from '../data/plans';
import { quickFields } from '../actions';
import { taskPreview } from '../core/journal/promote';
import type { Context, Issue } from '../contract';
import { isDateKey } from '../core/dates';
import { ISSUE_PRIORITY_LABELS, ISSUE_STATUS_LABELS } from '../core/model';
import { splitDocument } from '../data/markdown';
import { miNotice } from '../ui/notice';
import { esc } from '../util/dom';

export type InlineField = 'title' | 'status' | 'assignee' | 'planned' | 'due' | 'priority';
export type InlineOptions = {
  draftId?: () => string
  titleFocus?: HTMLElement
  defaults: () => Partial<Issue>
  create: (values: Partial<Issue>) => Promise<Issue>
  saved: (id: string, created: boolean) => void
};

const labels: Record<InlineField, string> = {
  title: '이슈 제목', status: '상태', assignee: '담당자', due: '납기', planned: '할 날', priority: '우선순위',
};
const choices = { status: ISSUE_STATUS_LABELS, priority: ISSUE_PRIORITY_LABELS };
const fields = Object.keys(labels) as InlineField[];
const optionalFields = ['assignee', 'due', 'priority'] as const;
const roots = new WeakSet<HTMLElement>();

type Control = HTMLInputElement | HTMLSelectElement;
type Snapshot = { path: string; text: string; value: string };
type Edit = {
  button: HTMLButtonElement; box: HTMLElement; input: Control; id: string; field: InlineField;
  path: string; data: Context['data']; initial: string; snapshot: Promise<Snapshot | null>;
  draft:ReturnType<typeof fieldDraft>; saving: boolean; failed: boolean; review: boolean;
};

function valueOf(issue: Issue, field: InlineField): string {
  return issue[field] ?? '';
}

function labelOf(field: InlineField, value: string): string {
  if (field === 'status' || field === 'priority') {
    return (choices[field] as Record<string, string>)[value] || '미지정';
  }
  return value || (field === 'assignee' ? '미지정' : '—');
}

function control(field: InlineField, value?: string, label = labels[field]): string {
  const attrs = ` data-inline-input="${field}" aria-label="${esc(label)}"`;
  if (field === 'status' || field === 'priority') {
    const options = Object.entries(choices[field]).map(([key, label]) =>
      `<option value="${key}"${key === value ? ' selected' : ''}>${label}</option>`).join('');
    return `<select${attrs}>${value === undefined ? `<option value="">${labels[field]} 기본값</option>` : ''}${options}</select>`;
  }
  return `<input type="${field === 'due' || field === 'planned' ? 'date' : 'text'}"${attrs} value="${esc(value ?? '')}"` +
    (value === undefined && field !== 'due' ? ` placeholder="${esc(label)}"` : '') +
    (value !== undefined ? ` class="edit-in"${field === 'title' ? ' data-title-input' : ''}` : '') + '>';
}

export function addRow(label: string, compact?: { extra?: string; hint?: string }, titleLabel = labels.title): string {
  if (compact) return `<div class="mi-inline-add mi-inline-compact" data-inline-add role="group" aria-label="${esc(label)}">
    <button type="button" class="btn ghost" data-inline-open${compact.hint ? ` title="${esc(compact.hint)}"` : ''}>+ 이슈 만들기</button>
    <div class="mi-inline-compose" hidden>
      ${control('title')}
      <div class="mi-inline-chips">
        ${optionalFields.map(field => `<button type="button" class="chip" data-inline-option="${field}" aria-label="${labels[field]}" aria-expanded="false">${labels[field]}</button>`).join('')}
      </div>
      ${optionalFields.map(field => `<div data-inline-option-editor="${field}" hidden>${control(field)}</div>`).join('')}
      ${compact.extra ?? ''}
      <span class="mi-inline-feedback" role="status" data-inline-message hidden></span>
    </div>
  </div>`;
  return `<div class="mi-inline-add" data-inline-add role="group" aria-label="${esc(label)}">
    ${control('title', undefined, titleLabel)}${control('status')}${control('assignee')}${control('due')}${control('priority')}
    <button type="button" class="btn" data-inline-create>${esc(label)}</button>
    <span class="mi-inline-feedback" role="status" data-inline-message hidden></span>
  </div>`;
}

// Keep the distinguishing round visible even when a long explanation follows it.
export function taskTitle(title: string): string {
  const match = /^(.*?)(\s*(?<!\d)\d+차)(?=\s|$)(.*)$/u.exec(title);
  if (!match) return `<span class="mi-title-start">${esc(title)}</span>`;
  return `<span class="mi-title-start">${esc(match[1])}</span><span class="mi-title-end">${esc(match[2])}</span>` +
    (match[3] ? `<span class="mi-title-extra">${esc(match[3])}</span>` : '');
}

export function editCell(issue: Issue, field: InlineField, display?: string, keepEnd = false): string {
  const value = valueOf(issue, field);
  return `<button type="button" class="mi-inline-cell${field === 'title' ? ' tt' : ''}" data-inline-id="${esc(issue.id)}"` +
    ` data-inline-field="${field}" data-inline-value="${esc(value)}" aria-keyshortcuts="F2"` +
    ` title="${esc(labels[field] + ' · ' + labelOf(field, value))}"${field === 'title' ? '' :
      ` aria-label="${esc(labels[field] + ' · ' + labelOf(field, value))}"`}>${keepEnd ? taskTitle(value) : esc(display ?? labelOf(field, value))}</button>`;
}

async function readSnapshot(data: Context['data'], id: string, path: string, field: InlineField): Promise<Snapshot> {
  const text = await data.read(path);
  const raw = text === null ? null : splitDocument(text).fields;
  if (text === null || raw?.mi_id !== id || raw.mi_type !== 'issue' || data.issues.get(id)?.path !== path) {
    throw new Error('이슈 원본이 바뀌었어요. 목록에서 위치를 다시 확인하세요.');
  }
  const value = raw[field];
  if (value != null && typeof value !== 'string') {
    throw new Error('기존 속성 형식이 달라요. 원문에서 값을 확인하세요.');
  }
  return { path, text, value: typeof value === 'string' ? value : field === 'priority' ? 'normal' : '' };
}

function singleLine(value: string, label = labels.title): string {
  if (!value.trim() || /[\r\n]/.test(value)) throw new Error(label + '을 한 줄로 입력하세요.');
  return value.trim();
}

function message(box: HTMLElement, text: string): void {
  const output = box.querySelector<HTMLElement>('[data-inline-message]')!;
  output.textContent = text;
  output.hidden = !text;
}

export function newIssueFill(root: HTMLElement, signal: AbortSignal) {
  let id = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clear = () => {
    clearTimeout(timer);
    id = '';
    root.querySelector('[data-new-issue]')?.removeAttribute('data-new-issue');
  };
  signal.addEventListener('abort', clear, { once: true });
  return {
    show(row: HTMLElement, issue: string, scroll = true) {
      clear();
      id = issue;
      row.dataset.newIssue = '';
      if (scroll) row.scrollIntoView({ block: 'center', inline: 'nearest' });
      timer = setTimeout(clear, 1200);
    },
    outside(ctx: Context, issue: string) {
      const body = root.ownerDocument.createDocumentFragment();
      const button = root.ownerDocument.createElement('button');
      button.type = 'button';
      button.textContent = '보기';
      body.append(issue + ' 저장됨 · 현재 조건 밖이에요. ', button);
      const notice = miNotice(body);
      button.onclick = () => {
        notice.hide();
        ctx.select({ issue });
        ctx.open('inspector', issue);
      };
    },
    mark(issue: string) { return id === issue ? ' data-new-issue' : ''; },
  };
}

export function bindInline(root: HTMLElement, ctx: Context, options: InlineOptions, signal: AbortSignal):
  { focusAdd(): void; busy(): boolean } {
  const doc = root.ownerDocument;
  const listen = { signal };
  guardFieldHistory(root,signal);
  const composing = new Set<EventTarget>();
  const dirty = new Set<Control>();
  const additions = new Map<Control,ReturnType<typeof fieldDraft>>();
  function resumeAddition(target:Element) {
    const row = target.closest<HTMLElement>('[data-inline-add]');
    if (!row || !owner(row)) return;
    const id = JSON.stringify([root.closest<HTMLElement>('.workspace-leaf-content')?.dataset.type,
      options.draftId?.(),options.defaults()]);
    for (const input of row.querySelectorAll<Control>('[data-inline-input]')) {
      if (additions.has(input)) continue;
      const draft = fieldDraft(doc,ctx,'MI/이슈',id,input.dataset.inlineInput!,'');
      additions.set(input,draft);
      if (draft.prior) {
        input.value = draft.prior.text;
        dirty.add(input);
        message(row,'저장 안 됨 · 초안을 확인한 뒤 Enter로 추가하거나 Esc로 취소하세요.');
      }
    }
    setHeld();
  }
  root.addEventListener('focusin',event=>resumeAddition(event.target as Element),listen);
  const createRows = new Set<HTMLElement>();
  let edit: Edit | undefined;
  let delayed: ReturnType<typeof setTimeout> | undefined;
  let delayedButton: HTMLButtonElement | undefined;
  roots.add(root);
  root.dataset.inlineRoot = '';

  function owner(target: HTMLElement): boolean {
    const view = target.closest<HTMLElement>('[data-inline-root]');
    return view === root && roots.has(view);
  }

  function setHeld(): void {
    root.toggleAttribute('data-inline-held', !!edit || !!createRows.size || !!dirty.size || !!composing.size);
  }

  function idle(returnTo?: string): void {
    setHeld();
    root.dispatchEvent(new CustomEvent('mi-inline-idle', { bubbles: true, detail: returnTo }));
  }

  function focusAdd(): void {
    const control = [...root.querySelectorAll<Control | HTMLButtonElement>('[data-inline-add] :is([data-inline-input=title], [data-inline-open])')]
      .find(input => owner(input) && !input.matches(':disabled') && input.getClientRects().length);
    if (control?.matches('[data-inline-open]')) control.click();
    else control?.focus();
  }

  function finish(current: Edit, restoreFocus: boolean, id?: string): void {
    if (edit !== current) return;
    const hadFocus = current.box.contains(doc.activeElement);
    edit = undefined;
    current.draft.drop();
    current.box.replaceWith(current.button);
    const active = doc.activeElement;
    const target = current.field === 'title' && options.titleFocus || current.button;
    if (restoreFocus && (hadFocus || active === doc.body)) focusVisible(target);
    if (id) options.saved(id, false);
    idle(restoreFocus ? current.id : undefined);
    if (restoreFocus && !current.button.isConnected &&
        (doc.activeElement === doc.body || doc.activeElement === root.closest('.mi-root'))) {
      const selector = `[data-inline-id="${CSS.escape(current.id)}"][data-inline-field="${current.field}"]`;
      const next = root.querySelector<HTMLElement>(selector);
      if (next) focusVisible(next);
      else focusAdd();
    }
  }

  function begin(button: HTMLButtonElement): void {
    if (signal.aborted || !button.isConnected || edit) return;
    const id = button.dataset.inlineId!;
    const field = button.dataset.inlineField as InlineField;
    const data = ctx.data;
    const issue = data.issues.get(id);
    if (!issue || !fields.includes(field)) return;
    const displayed = button.dataset.inlineValue ?? valueOf(issue, field);
    const draft = fieldDraft(doc,ctx,issue.path,id,field,displayed);
    const restore = draft.prior?.text !== displayed ? draft.prior : undefined;
    const initial = restore?.before ?? displayed;
    const box = doc.createElement('span');
    box.className = 'mi-inline-editor';
    box.dataset.inlineEditor = '';
    box.innerHTML = control(field, restore?.text ?? initial) +
      '<span class="mi-inline-feedback" role="alert" data-field-state hidden>저장 안 됨 · Enter 저장 · Esc 취소</span>' +
      '<span class="mi-inline-problem" hidden><span class="mi-inline-feedback" role="status" data-inline-message hidden></span>' +
      '<button type="button" class="btn" data-inline-review>최신 값 확인</button>' +
      '<button type="button" class="btn" data-inline-retry>다시 저장</button></span>';
    const input = box.querySelector<Control>('[data-inline-input]')!;
    const snapshot = readSnapshot(data, id, issue.path, field).catch(() => null);
    edit = { button, box, input, id, field, path: issue.path, data, initial, snapshot, draft, saving: false, failed: false, review: false };
    setHeld();
    button.replaceWith(box);
    if (restore) problem(edit,'저장하지 못한 초안이에요. 최신 값을 확인하거나 Esc로 취소하세요.',true);
    input.focus({ preventScroll: true });
    if (input instanceof HTMLInputElement && input.type === 'text') input.select();
  }

  function problem(current: Edit, text: string, review: boolean): void {
    const preview = current.box.querySelector<HTMLElement>('[data-quick-preview]');
    if (preview) preview.hidden = true;
    current.failed = true;
    current.review = review;
    current.box.querySelector<HTMLElement>('.mi-inline-problem')!.hidden = false;
    current.box.querySelector<HTMLElement>('[data-inline-review]')!.hidden = !review;
    current.box.querySelector<HTMLButtonElement>('[data-inline-retry]')!.disabled = review;
    message(current.box, text);
  }

  async function save(current: Edit, restoreFocus: boolean, explicit = false): Promise<void> {
    if (edit !== current || current.saving || current.review || (current.failed && !explicit) ||
        composing.has(current.input)) return;
    const raw = current.input.value;
    let value: string;
    let quick: Partial<Issue> | undefined;
    try {
      if (current.input.hasAttribute('data-quick-title')) quick = quickFields(ctx,raw);
      value = current.field === 'title' ? singleLine(quick?.title ?? raw) : raw.trim();
      if ((current.field === 'due' || current.field === 'planned') && (current.input.validity.badInput || value && !isDateKey(value))) {
        throw new Error(current.field === 'planned' ? '할 날을 확인하세요.' : '납기 날짜를 확인하세요.');
      }
    } catch (error) {
      problem(current, (error as Error).message, false);
      return;
    }
    if (value === current.initial && (!quick || Object.keys(quick).length === 1)) { finish(current, restoreFocus); return; }
    current.saving = true;
    current.box.setAttribute('aria-busy', 'true');
    const hadFocus = doc.activeElement === current.input;
    if (current.input instanceof HTMLInputElement) current.input.readOnly = true;
    else if (restoreFocus) current.input.disabled = true;
    try {
      const base = await current.snapshot;
      if (signal.aborted || edit !== current) return;
      const latest = await readSnapshot(current.data,current.id,current.path,current.field);
      if (!base || base.value !== current.initial || ctx.data !== current.data || latest.value !== current.initial) {
        problem(current, '내 값 ‘' + labelOf(current.field,value) + '’ · 바깥 값 ‘' +
          labelOf(current.field,latest.value) + '’ · Esc로 바깥 값을 쓰거나 최신 값을 확인하세요.', true);
        return;
      }
      if (signal.aborted || edit !== current) return;
      if (quick && base.text !== latest.text) throw new Error('이슈가 바뀌었어요. 최신 값을 확인한 뒤 다시 입력하세요.');
      await ctx.patchIssue(current.id, quick ?? { [current.field]: value }, latest);
      const saved = await readSnapshot(current.data,current.id,current.path,current.field);
      if (saved.value !== value) throw Error('저장한 값이 달라요. 최신 값을 확인하세요.');
      if (!signal.aborted) finish(current, restoreFocus, current.id);
    } catch (error) {
      if (!signal.aborted) problem(current, error instanceof Error ? error.message :
        '이슈를 저장하지 못했어요. 파일을 확인하고 다시 시도하세요.', error instanceof Error && error.name === 'Conflict');
    } finally {
      current.saving = false;
      current.box.removeAttribute('aria-busy');
      if (current.input instanceof HTMLInputElement) current.input.readOnly = false;
      else current.input.disabled = false;
      if (!signal.aborted && edit === current && restoreFocus && hadFocus && doc.activeElement === doc.body) {
        focusVisible(current.input);
      }
    }
  }

  async function review(current: Edit): Promise<void> {
    if (current.saving || !current.review || composing.has(current.input)) return;
    current.saving = true;
    try {
      const latest = await readSnapshot(current.data, current.id, current.path, current.field);
      if (edit !== current || signal.aborted) return;
      current.draft.drop();
      current.draft = fieldDraft(doc,ctx,current.path,current.id,current.field,latest.value);
      current.draft.update(current.input.value);
      current.initial = latest.value;
      current.snapshot = Promise.resolve(latest);
      problem(current, `최신 값은 ‘${labelOf(current.field, latest.value)}’입니다. 초안을 다시 저장하려면 Enter를 누르세요.`, false);
      focusVisible(current.input);
    } catch (error) {
      if (!signal.aborted) message(current.box, (error as Error).message);
    } finally { current.saving = false; }
  }

  function clear(row: HTMLElement): void {
    for (const input of row.querySelectorAll<Control>('[data-inline-input]')) {
      input.value = '';
      dirty.delete(input);
      additions.get(input)?.drop();
      additions.delete(input);
    }
    showOption(row);
    for (const chip of row.querySelectorAll<HTMLButtonElement>('[data-inline-option]')) {
      chip.textContent = chip.getAttribute('aria-label');
    }
    message(row, '');
  }

  function showOption(row: HTMLElement, field?: string): void {
    for (const editor of row.querySelectorAll<HTMLElement>('[data-inline-option-editor]')) {
      editor.hidden = editor.dataset.inlineOptionEditor !== field;
    }
    for (const chip of row.querySelectorAll<HTMLButtonElement>('[data-inline-option]')) {
      chip.setAttribute('aria-expanded', String(chip.dataset.inlineOption === field));
    }
  }

  function collapse(row: HTMLElement, restoreFocus = false): void {
    const open = row.querySelector<HTMLButtonElement>('[data-inline-open]');
    if (!open || !open.hidden) return;
    row.querySelector<HTMLElement>('.mi-inline-compose')!.hidden = true;
    open.hidden = false;
    if (restoreFocus) open.focus();
    clear(row);
    idle();
  }

  function collapseOnBlur(row: HTMLElement): void {
    if (signal.aborted || row.contains(doc.activeElement) || createRows.has(row) ||
        [...composing].some(node => node instanceof Node && row.contains(node))) return;
    // Optional fields may be filled before the title. Only discard an empty draft on blur.
    if (![...row.querySelectorAll<Control>('[data-inline-input]')].some(input =>
      input.value.trim() || input.validity.badInput)) collapse(row);
  }

  async function create(row: HTMLElement): Promise<void> {
    if (createRows.has(row) || [...composing].some(node => node instanceof Node && row.contains(node))) return;
    const title = row.querySelector<HTMLInputElement>('[data-inline-input=title]')!;
    const active = doc.activeElement;
    const controls = [...row.querySelectorAll<Control>('[data-inline-input]')];
    const trigger = row.querySelector<HTMLButtonElement>('[data-inline-create]');
    let values: Partial<Issue>;
    try {
      const label = title.ariaLabel ?? labels.title;
      const quick = quickFields(ctx,singleLine(title.value, label));
      values = { ...options.defaults(), ...quick, title: singleLine(quick.title ?? '', label) };
      for (const input of controls) {
        const field = input.dataset.inlineInput as InlineField;
        if (field === 'title' || !fields.includes(field)) continue;
        const value = input.value.trim();
        if (field === 'due' && (input.validity.badInput || value && !isDateKey(value))) throw new Error('납기 날짜를 확인하세요.');
        if ((field === 'status' || field === 'priority') && !value) continue;
        if (value || dirty.has(input)) Object.assign(values, { [field]: value });
      }
    } catch (error) {
      message(row, (error as Error).message);
      title.focus();
      return;
    }
    createRows.add(row);
    setHeld();
    row.setAttribute('aria-busy', 'true');
    if (trigger) trigger.disabled = true;
    for (const input of controls) {
      if (input instanceof HTMLInputElement) input.readOnly = true;
      else input.disabled = true;
    }
    try {
      const added = await options.create(values);
      const saved = await readSnapshot(ctx.data,added.id,added.path,'title');
      if (saved.value !== added.title) throw Error('새 이슈가 달라요. 목록에서 제목을 확인하세요.');
      if (signal.aborted) return;
      const keepFocus = row.contains(doc.activeElement) || active && row.contains(active) && doc.activeElement === doc.body;
      if (keepFocus) title.focus();
      clear(row);
      createRows.delete(row);
      options.saved(added.id, true);
      if (!keepFocus) collapse(row);
    } catch (error) {
      if (!signal.aborted) message(row, (error instanceof Error ? error.message :
        '이슈를 추가하지 못했어요. 입력을 확인하고 다시 시도하세요.'));
    } finally {
      createRows.delete(row);
      row.removeAttribute('aria-busy');
      if (trigger) trigger.disabled = false;
      for (const input of controls) {
        if (input instanceof HTMLInputElement) input.readOnly = false;
        else input.disabled = false;
      }
      if (!signal.aborted) idle();
    }
  }

  root.addEventListener('click', event => {
    const target = event.target as HTMLElement;
    if (!owner(target)) return;
    const button = target.closest<HTMLButtonElement>('button');
    if (!button) return;
    const row = button.closest<HTMLElement>('[data-inline-add]');
    if (button.matches('[data-inline-open]') && row) {
      event.stopPropagation();
      button.hidden = true;
      row.querySelector<HTMLElement>('.mi-inline-compose')!.hidden = false;
      row.querySelector<HTMLInputElement>('[data-inline-input=title]')!.focus();
    } else if (button.dataset.inlineOption && row) {
      event.stopPropagation();
      if (createRows.has(row)) return;
      const field = button.dataset.inlineOption;
      const open = button.getAttribute('aria-expanded') !== 'true';
      showOption(row, open ? field : undefined);
      if (open) row.querySelector<Control>(`[data-inline-input="${field}"]`)!.focus();
    } else if (button.matches('[data-inline-create]') && row) {
      event.stopPropagation();
      void create(row);
    } else if (edit && edit.box.contains(button)) {
      event.stopPropagation();
      if (button.hasAttribute('data-inline-review')) void review(edit);
      if (button.hasAttribute('data-inline-retry')) void save(edit, true, true);
    } else if (button.matches('[data-inline-field]')) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.stopPropagation();
      clearTimeout(delayed);
      delayedButton = undefined;
      if (edit) return;
      if (button.matches('[data-inline-dblclick]') && event.detail > 0) {
        if (event.detail > 1) return;
        delayedButton = button;
        delayed = setTimeout(() => { delayedButton = undefined; begin(button); }, 240);
      } else begin(button);
    }
  }, listen);

  root.addEventListener('dblclick', event => {
    const target = event.target as HTMLElement;
    if (!owner(target)) return;
    if (target.closest('[data-inline-dblclick]')) {
      clearTimeout(delayed);
      delayedButton = undefined;
    } else if (target.closest('[data-inline-field], [data-inline-editor], [data-inline-add]')) event.stopPropagation();
  }, listen);

  root.addEventListener('focusout', event => {
    if (delayedButton === event.target) { clearTimeout(delayed); delayedButton = undefined; }
    const target = event.target as HTMLElement;
    const row = target.closest<HTMLElement>('.mi-inline-compact');
    if (row && owner(target) && !row.contains(event.relatedTarget as Node | null)) {
      queueMicrotask(() => collapseOnBlur(row));
    }
    const current = edit;
    if (!current || !current.box.contains(event.target as Node) || current.box.contains(event.relatedTarget as Node | null)) return;
    queueMicrotask(() => {
      if (!signal.aborted && !current.box.contains(doc.activeElement)) void save(current, false);
    });
  }, listen);

  const changed = (event: Event) => {
    const input = event.target as Control;
    if (edit?.input === input) {
      if (input.hasAttribute('data-quick-title')) {
        const preview = edit.box.querySelector<HTMLElement>('[data-quick-preview]')!;
        preview.textContent = taskPreview(input.value,ctx.today);
        preview.hidden = !preview.textContent;
      }
      edit.draft.update(input.value);
      edit.box.querySelector<HTMLElement>('[data-field-state]')!.hidden = input.value === edit.initial;
      return;
    }
    if (!owner(input) || !input.matches('[data-inline-add] [data-inline-input]')) return;
    if (!additions.has(input)) resumeAddition(input);
    dirty.add(input);
    additions.get(input)?.update(input.value);
    message(input.closest('[data-inline-add]')!,'저장 안 됨 · ' +
      (input.dataset.inlineInput === 'title' && taskPreview(input.value,ctx.today) || 'Enter 추가 · Esc 취소'));
    const field = input.dataset.inlineInput as InlineField;
    const chip = input.closest('[data-inline-add]')!.querySelector<HTMLButtonElement>(`[data-inline-option="${field}"]`);
    if (chip) chip.textContent = input.value.trim() ? labelOf(field, input.value.trim()) : labels[field];
    setHeld();
  };
  root.addEventListener('input', changed, listen);
  root.addEventListener('change', changed, listen);
  root.addEventListener('paste', event => {
    if (!(event.target as HTMLElement).matches('[data-inline-input=title]') ||
        !/[\r\n]/.test(event.clipboardData?.getData('text/plain') ?? '')) return;
    event.preventDefault();
  }, listen);
  root.addEventListener('compositionstart', event => {
    const target = event.target as HTMLElement;
    if (!owner(target) || !target.hasAttribute('data-inline-input')) return;
    composing.add(target);
    target.setAttribute('data-inline-composing', '');
    setHeld();
  }, listen);
  root.addEventListener('compositionend', event => {
    const target = event.target as HTMLElement;
    if (!composing.has(target)) return;
    queueMicrotask(() => {
      composing.delete(target);
      target.removeAttribute('data-inline-composing');
      idle();
      if (edit?.input === target && !edit.box.contains(doc.activeElement)) void save(edit, false);
      const row = target.closest<HTMLElement>('.mi-inline-compact');
      if (row) collapseOnBlur(row);
    });
  }, listen);

  root.addEventListener('keydown', event => {
    const target = event.target as HTMLElement;
    if (!owner(target)) return;
    const row = target.closest<HTMLElement>('[data-inline-add]');
    const current = edit && edit.box.contains(target) ? edit : undefined;
    if (keyboard(event,root)==='nothing' || composing.has(target)) {
      if (!row && !current) return;
      if (event.key === 'Tab') event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.key === 'F2' && target instanceof HTMLButtonElement && target.matches('[data-inline-field]')) {
      event.preventDefault();
      event.stopPropagation();
      clearTimeout(delayed);
      begin(target);
    } else if (current && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (!current.saving) finish(current, true);
    } else if (current && (event.key === 'Enter' || event.key === 'Tab') && target === current.input) {
      event.stopPropagation();
      if (event.key === 'Enter') event.preventDefault();
      void save(current, event.key === 'Enter', true);
    } else if (row && event.key === 'Enter' && target.matches('input, select')) {
      event.preventDefault();
      event.stopPropagation();
      void create(row);
    } else if (row && event.key === 'Escape' && !target.matches('[data-inline-open]')) {
      event.preventDefault();
      event.stopPropagation();
      if (!createRows.has(row)) {
        if (row.matches('.mi-inline-compact')) collapse(row, true);
        else { clear(row); idle(); }
      }
    }
  }, listen);
  root.addEventListener('dragstart', event => {
    const target = event.target as HTMLElement;
    if (owner(target) && target.closest('[data-inline-editor], [data-inline-add], [data-inline-field]')) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, listen);
  signal.addEventListener('abort', () => {
    clearTimeout(delayed);
    edit?.draft.retire();
    for (const draft of additions.values()) draft.retire();
    roots.delete(root);
    delete root.dataset.inlineRoot;
    delete root.dataset.inlineHeld;
  }, { once: true });
  return { focusAdd, busy: () => !!edit || !!createRows.size || !!composing.size };
}
