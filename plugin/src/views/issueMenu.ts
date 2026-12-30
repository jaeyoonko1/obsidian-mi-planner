import { Menu } from 'obsidian';
import { IssueEdit } from '../actions';
import { chooseIssueValue } from './issueConflict';
import type { Context, Issue } from '../contract';
import { addDays, dateChoices } from '../core/dates';
import { ISSUE_PRIORITY_LABELS, ISSUE_STATUS_LABELS } from '../core/model';
import { command, showMenu, submenu } from '../ui/menu';
import type { InlineField } from './issueInline';
import { offerUndo, showDialog } from './structure/dialogs';
import { eventTarget, inspect, notifyError, shortDate, toggleIssue } from './today';

const missing = '이슈가 없어졌어요. 목록을 확인하세요.';
const dates = { planned: '할 날', due: '납기' };
type Actions = {
  toggle(current: Issue): void; tomorrow(current: Issue): void; inspect?(current: Issue): void; remove(): void;
  edit(field: InlineField): void; patch(fields: Partial<Issue>, message: string): void;
};

export function issueMenu(ctx: Context, issue: Issue, row: HTMLElement, actions: Actions, event?: MouseEvent): void {
  const menu = new Menu();
  function item(target: Menu, title: string, run: (current: Issue) => void, state?: { checked?: boolean; disabled?: boolean }) {
    command(target, title, () => {
      const current = ctx.data.issues.get(issue.id);
      if (!current) return ctx.notify(missing);
      run(current);
    }, state);
  }
  const done = issue.status === 'done';
  item(menu, done ? '완료 취소' : '완료', actions.toggle);
  for (const mark of ['star', 'urgent'] as const) {
    item(menu, mark === 'star' ? '별표' : '긴급', current => {
      actions.patch({ mark: current.mark === mark ? '' : mark }, '표시를 바꿨어요');
    }, { checked: issue.mark === mark });
  }
  item(menu, '내일로 미루기', current => {
    if (current.status !== 'done') actions.tomorrow(current);
  }, { disabled: done });
  menu.addSeparator();
  function choices(title: string, field: 'status' | 'assignee' | 'priority', values: Record<string, string>, message: string) {
    submenu(menu, title, row, sub => {
      for (const [key, label] of Object.entries(values)) {
        item(sub, label, current => {
          if (key === (current[field] ?? '')) return;
          if (field === 'status' && key === 'done') actions.toggle(current);
          else actions.patch({ [field]: key }, message);
        }, { checked: key === (issue[field] ?? '') });
      }
      if (field === 'assignee') item(sub, '직접 입력', () => actions.edit('assignee'));
    });
  }
  const people = new Set([ctx.me, ...Array.from(ctx.data.issues.values(), i => i.assignee)].filter(Boolean));
  choices('상태', 'status', ISSUE_STATUS_LABELS, '상태를 바꿨어요');
  choices('담당자', 'assignee', { '': '미지정', ...Object.fromEntries([...people].map(name => [name, name])) }, '담당자를 바꿨어요');
  choices('우선순위', 'priority', ISSUE_PRIORITY_LABELS, '우선순위를 바꿨어요');
  for (const field of ['planned', 'due'] as const) {
    submenu(menu, dates[field], row, sub => {
      const save = (value: string) => actions.patch({ [field]: value }, field === 'due' ? '납기를 바꿨어요' : '할 날을 바꿨어요');
      for (const [date, label] of dateChoices(field, ctx.today)) {
        item(sub, date ? label + ' · ' + shortDate(date) : label, current => {
          if (current[field] !== date) save(date);
        }, { checked: issue[field] === date });
      }
      sub.addSeparator();
      item(sub, '하루 앞당기기', current => save(addDays(current[field] || ctx.today, -1)));
      item(sub, '하루 미루기', current => save(addDays(current[field] || ctx.today, 1)));
      sub.addSeparator();
      item(sub, '직접 입력', () => actions.edit(field));
    });
  }
  menu.addSeparator();
  item(menu, '이전 글 보기', current => ctx.action('history',current.path));
  item(menu, '이름 바꾸기', () => actions.edit('title'));
  if (actions.inspect) item(menu, '상세', actions.inspect);
  menu.addSeparator();
  item(menu, '휴지통으로 옮기기', actions.remove);
  showMenu(menu, row, event);
}

type Options = {
  selector?: string;
  id?(el: HTMLElement): string;
  current?(): HTMLElement | null;
  choose?(id: string): void;
  close?(): void;
  menu?(issue: Issue, row: HTMLElement, event: MouseEvent): boolean;
  inspect?(issue: Issue, row: HTMLElement): void;
  beforeWrite?(): Promise<void>;
};

export function tomorrowKey(event:KeyboardEvent, ctx:Context, host:HTMLElement, id?:string, flush?:()=>Promise<void>):boolean {
  if ((event.code !== 'KeyT' && event.key.toLowerCase() !== 't') || !id || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
      event.isComposing || event.keyCode === 229 ||
      eventTarget(event,'input:not([type=checkbox]), textarea, select, [contenteditable], [data-inline-editor], dialog')) return false;
  const issue = ctx.data.issues.get(id);
  if (!issue || issue.status === 'done') return false;
  event.preventDefault();
  event.stopPropagation();
  if (event.repeat) return true;
  const planned = addDays(ctx.today,1);
  if (issue.planned === planned) { ctx.notify('이미 내일로 잡혀 있어요'); return true; }
  const edit = new IssueEdit(ctx,issue);
  void Promise.resolve(flush?.()).then(async () => {
    if (host.isConnected && await edit.save({planned},(mine,outside)=>chooseIssueValue(host,mine,outside)))
      offerUndo(host,ctx,'내일로 미뤘어요. 납기는 그대로예요');
  }).catch(error=>notifyError(ctx,error));
  return true;
}

export function bindIssueMenu(root: HTMLElement, ctx: Context, signal: AbortSignal, options: Options = {}): void {
  const selector = options.selector ?? '[data-iss]';
  const view = root.closest<HTMLElement>('.view, .mi-root') ?? root;
  const surface = root.closest<HTMLElement>('[data-day-panel], .mi-root') ?? root;
  const undoHost = view.closest('.mi-peek')?.closest('.workspace-leaf-content')?.querySelector<HTMLElement>('.mi-root:not(.mi-peek)') ?? view;
  const report = (error: unknown) => notifyError(ctx, error);
  let composing = false;
  surface.addEventListener('compositionstart', () => { composing = true; }, { signal, capture: true });
  surface.addEventListener('compositionend', () => { composing = false; }, { signal, capture: true });
  surface.addEventListener('contextmenu', event => {
    if (!root.contains(event.target as Node) && event.target !== surface && event.target !== view) return;
    if (composing || event.defaultPrevented ||
        eventTarget(event, 'input, textarea, select, [contenteditable], [data-inline-editor], [data-inspector-memo], dialog')) return;
    const row = eventTarget(event, selector) ?? (event.button !== 2 ? options.current?.() : null);
    if (!row || !root.contains(row) || !row.getClientRects().length) return;
    const id = options.id ? options.id(row) : row.dataset.iss ?? '';
    if (!id) return;
    event.preventDefault();
    event.stopPropagation();
    const issue = ctx.data.issues.get(id);
    if (!issue) return ctx.notify(missing);
    if (options.menu?.(issue, row, event)) return;
    options.choose?.(id);

    const baseline = new IssueEdit(ctx,issue);
    async function write(operation: () => Promise<void>) {
      if (options.beforeWrite) await options.beforeWrite();
      if (!ctx.data.issues.has(id)) throw new Error(missing);
      if (signal.aborted) throw new Error('화면이 바뀌었어요. 목록에서 다시 시도하세요.');
      await operation();
    }
    function patch(fields: Partial<Issue>, message: string) {
      return write(async () => {
        if (!await baseline.save(fields,(mine,outside)=>chooseIssueValue(view,mine,outside))) return;
        offerUndo(undoHost, ctx, message);
      });
    }
    const edit = (field: InlineField) => {
      const current = ctx.data.issues.get(id)!;
      const cell = row.querySelector<HTMLButtonElement>(`[data-inline-id="${CSS.escape(id)}"][data-inline-field="${field}"]`);
      if (cell?.getClientRects().length) {
        cell.click();
        return;
      }
      const date = field === 'planned' || field === 'due';
      const title = date ? dates[field] : field === 'title' ? '이름 바꾸기' : '담당자';
      const dialog = showDialog(view, title, `<label class="mi-dialog-label">${title}<input name="value" type="${date ? 'date' : 'text'}"></label>`, async form => {
        const value = form.querySelector('input')!.value.trim();
        if (field === 'title' && !value) throw new Error('이슈 제목을 입력하세요.');
        if (value !== (current[field] ?? '')) await patch({ [field]: value }, id + ' · ' + (field === 'title' ? '제목' : title) + (value ? ' 변경 · ' + value : ' 비우기'));
      });
      const input = dialog.querySelector('input')!;
      input.value = current[field] ?? '';
      input.addEventListener('keydown', event => {
        if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
        event.preventDefault();
        input.form!.requestSubmit();
      });
      input.focus();
      if (!date) input.select();
    };
    issueMenu(ctx, issue, row, {
      toggle: current => void write(() => toggleIssue(ctx, current, undoHost)).catch(report),
      tomorrow(current) {
        const planned = addDays(ctx.today, 1);
        if (current.planned === planned) return ctx.notify('이미 내일로 잡혀 있어요');
        void patch({ planned }, '내일로 미뤘어요').catch(report);
      },
      inspect: options.close ? undefined : current => options.inspect ? options.inspect(current, row) : inspect(ctx, current),
      remove: () => void write(async () => {
        await ctx.trashIssue(id);
        offerUndo(undoHost, ctx, '휴지통으로 옮겼어요');
        if (!signal.aborted) options.close?.();
      }).catch(report),
      patch: (fields, message) => void patch(fields, message).catch(report),
      edit,
    }, event);
  }, { signal });
}
