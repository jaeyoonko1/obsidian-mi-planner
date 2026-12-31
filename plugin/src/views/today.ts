import { isTag } from '../util/node';
import { issueDueDays } from '../core/today';
import { ISSUE_STATUS_LABELS } from '../core/model';
import type { Context, Issue, Plan, Step } from '../contract';
import { dDay } from '../core/dates';
import { setMiIcon, type MiIcon } from '../ui/icons';
import { offerUndo } from './structure';
import { editCell, issueDate } from './issueInline';
import { ring } from '../ui/ring';
import { issueTone } from '../ui/tones';
import { bindIssueMenu } from './issueMenu';
import { editorFailure, JournalSaveFailure } from '../editor/conflictNotice';
import { flushEditor } from '../editor/LineEditor';

export const escapeHTML = (text: string): string => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const shortDate = (date: string): string => `${+date.slice(5, 7)}/${+date.slice(8)}`;
export const dayName = (date: string): string => '일월화수목금토'[new Date(`${date}T00:00:00Z`).getUTCDay()];
export const empty = (text = '비어 있어요'): string => `<div class="empty">${text}</div>`;
export const icon = (name: MiIcon): string => `<span class="mi-cal-icon" data-cal-icon="${name}" aria-hidden="true"></span>`;

export function icons(host: HTMLElement): void {
  host.querySelectorAll<HTMLElement>('[data-cal-icon]').forEach(node => setMiIcon(node, node.dataset.calIcon as MiIcon, 's'));
}

export function viewRoot(host: HTMLElement): HTMLElement {
  if (host.classList.contains('view')) return host;
  const view = host.ownerDocument.createElement('div');
  view.className = 'view';
  host.replaceChildren(view);
  return view;
}

export function eventTarget(event: Event, selector: string): HTMLElement | null {
  return (event.target as Element | null)?.closest<HTMLElement>(selector) ?? null;
}

export function typing(event: KeyboardEvent): boolean {
  return event.isComposing || event.keyCode === 229 || !!eventTarget(event, 'input, textarea, select, [contenteditable]:not([contenteditable="false"])');
}

export function notifyError(ctx: Context, error: unknown): void {
  if (error instanceof JournalSaveFailure) {
    for (const path of error.paths) editorFailure(ctx,path,error.message);
    return;
  }
  ctx.notify(error instanceof Error ? error.message : '저장하지 못했어요. 파일을 확인하고 다시 시도하세요.');
}

const idOrder = new Intl.Collator('en', { numeric: true });
export function byIssueId(a: Issue, b: Issue): number {
  return idOrder.compare(a.id, b.id);
}

export function dueOrder(a: Issue, b: Issue): number {
  return Number(!a.due) - Number(!b.due) || a.due.localeCompare(b.due) || byIssueId(a, b);
}

export function markHTML(mark: Issue['mark']): string {
  return mark ? `<span class="mk ${mark}" title="${mark === 'star' ? '중요' : '긴급'}">${mark === 'star' ? '★' : '!'}</span>` : '';
}

function dueHTML(issue: Issue, today: string): string {
  const date = issue.due;
  const days = issueDueDays(issue, today);
  const tone = days === null ? '' : days < 0 ? ' over' : days <= 1 ? ' today' : days === 2 ? ' soon' : '';
  const label = issueDate(date, today, issue.status === 'done' ? 'done' : 'list');
  return `<span class="due${tone}">${escapeHTML(label)}</span>`;
}

export function issueMeta(issue: Issue, planned?: boolean, stepName?: string, today?: string): string {
  return [issue.id, issue.requester && '@' + issue.requester, stepName || issue.step,
    planned && issue.planned && '할 날 ' + issueDate(issue.planned, today ?? issue.planned, 'done')].filter(Boolean).join(' · ');
}

export function issueRow(ctx: Context, issue: Issue, options: { planned?: boolean; draggable?: boolean; stepName?: string } = {}): string {
  const done = issue.status === 'done';
  const meta = issueMeta(issue, options.planned, options.stepName, ctx.today);
  return `<div class="ir${done ? ' done' : ''}${ctx.selection.issue === issue.id ? ' sel' : ''}" data-iss="${escapeHTML(issue.id)}"${options.draggable ? ' draggable="true"' : ''}>
    <button type="button" class="ck${done ? ' done' : ''}" data-a="toggle" aria-label="${escapeHTML(issue.id)} ${done ? '완료 해제' : '완료'}">${ring(issue.status, issueTone(ctx.data, issue))}</button>
    <div class="ti">${markHTML(issue.mark)}${editCell(issue, 'title').replace('<button ', '<button data-inline-dblclick ')}
      <span class="mi-inline-meta"><span class="meta">${escapeHTML(meta)}</span>
        <span class="mi-inline-fields">${editCell(issue, 'status', ISSUE_STATUS_LABELS[issue.status])}${editCell(issue, 'assignee')}${editCell(issue, 'priority')}</span></span></div>
    ${editCell(issue, 'due').replace(/>[^<]*<\/button>$/, () => '>' + dueHTML(issue, ctx.today) + '</button>')}</div>`;
}

export async function toggleIssue(ctx: Context, issue: Issue, view?: HTMLElement): Promise<void> {
  const done = issue.status !== 'done';
  await ctx.patchIssue(issue.id, { status: done ? 'done' : 'todo' });
  if (view?.isConnected) offerUndo(view, ctx, `${issue.id} ${done ? '완료' : '다시 열었어요'}`);
}

export function inspect(ctx: Context, issue: Issue): void {
  ctx.select({ issue: issue.id });
  ctx.open('inspector', issue.id);
}

export function bindIssueList(box: HTMLElement, ctx: Context, draw: () => void, signal: AbortSignal, selectRow?: (id: string) => void): void {
  const reported = (error: unknown) => notifyError(ctx, error);
  const chooseRow = (id: string) => {
    selectRow?.(id);
    box.querySelectorAll<HTMLElement>('[data-iss]').forEach(row => row.classList.toggle('sel', row.dataset.iss === id));
  };
  bindIssueMenu(box, ctx, signal, {
    current: () => box.querySelector('[data-iss].sel'),
    choose: chooseRow,
    inspect(issue, row) {
      // The day panel's capture listener saves the journal and closes before opening detail.
      if (box.closest('[data-day-panel]')) return row.click();
      const journals = box.closest('.jr-list')?.closest('.mi-jr')?.querySelectorAll<HTMLElement>('.jr-editor');
      if (!journals) return inspect(ctx, issue);
      void Promise.all([...journals].map(flushEditor)).then(saved => {
        if (signal.aborted) return;
        if (!saved.every(Boolean)) return ctx.notify('일지를 저장한 뒤 상세를 다시 여세요.');
        if (!ctx.data.issues.has(issue.id)) return ctx.notify('이슈가 없어졌어요. 목록을 확인하세요.');
        inspect(ctx, issue);
      }).catch(reported);
    },
  });
  box.addEventListener('click', event => {
    if (eventTarget(event, '[data-inline-field], [data-inline-editor]')) return;
    const row = eventTarget(event, '[data-iss]');
    const issue = ctx.data.issues.get(row?.dataset.iss ?? '');
    if (!issue) return;
    const button = eventTarget(event, 'button[data-a]');
    if (button?.dataset.a === 'toggle' && event.detail <= 1) {
      if (isTag(button, 'button')) button.disabled = true;
      void toggleIssue(ctx, issue, box.closest<HTMLElement>('.view') ?? box).then(draw, reported).finally(() => { if (isTag(button, 'button')) button.disabled = false; });
    } else if (!button) {
      chooseRow(issue.id);
      ctx.select({ issue: issue.id });
    }
  }, { signal });
  box.addEventListener('dblclick', event => {
    const issue = ctx.data.issues.get(eventTarget(event, '[data-iss]')?.dataset.iss ?? '');
    if (!issue || eventTarget(event, '.ck, [data-inline-editor], [data-inline-field]:not([data-inline-dblclick])')) return;
    selectRow?.(issue.id);
    inspect(ctx, issue);
  }, { signal });
}

interface NamedStep { step: Step; plan: Plan }

export async function loadSteps(ctx: Context): Promise<NamedStep[]> {
  const result = await Promise.allSettled([...ctx.data.plans.values()].map(async plan => (await ctx.data.steps(plan.id)).map(step => ({ step, plan }))));
  const steps: NamedStep[] = [];
  for (const plan of result) {
    if (plan.status === 'fulfilled') steps.push(...plan.value);
    else notifyError(ctx, plan.reason);
  }
  return steps;
}

export function stepNames(steps: readonly NamedStep[]): Map<string, string> {
  return new Map(steps.map(({ step }) => [step.id, `${step.code} ${step.name}`.trim()]));
}

export function dateLabel(date: string, today: string): string {
  const days = dDay(date, today);
  if (days === null) return '날짜 없음';
  if (days < -1) return `${-days}일 지남`;
  if (days <= 1) return ['어제', '오늘', '내일'][days + 1];
  return days < 7 ? dayName(date) + '요일' : `${+date.slice(5,7)}월 ${+date.slice(8)}일`;
}
