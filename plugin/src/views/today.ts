import { mountTodayTasks } from './todayTasks';
import { mountTodayJournal } from './todayJournal';
import { mountStalled } from './eval/evalToday';
import type { Context, Issue, Plan, Render, Step } from '../contract';
import { dDay } from '../core/dates';
import { isStage, STAGE_LABELS } from '../core/model';
import { stepRisk } from '../core/plan/risk';
import { setMiIcon, type MiIcon } from '../ui/icons';
import { offerUndo } from './structure';
import { editCell } from './issueInline';
import { bindIssueMenu } from './issueMenu';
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

function dueHTML(date: string, today: string): string {
  const days = dDay(date, today);
  if (days === null) return '<span class="due">—</span>';
  if (days < 0) return `<span class="due over">${-days}일 지남</span>`;
  if (days <= 1) return `<span class="due today">${days === 0 ? '오늘' : '내일'}</span>`;
  return `<span class="due${days === 2 ? ' soon' : ''}">${shortDate(date)} · D-${days}</span>`;
}

export function issueRow(ctx: Context, issue: Issue, options: { planned?: boolean; draggable?: boolean; stepName?: string } = {}): string {
  const done = issue.status === 'done';
  const meta = [issue.id, issue.requester && `@${issue.requester}`, options.stepName || issue.step, options.planned && issue.planned && `계획 ${shortDate(issue.planned)}`].filter(Boolean).join(' · ');
  return `<div class="ir${done ? ' done' : ''}${ctx.selection.issue === issue.id ? ' sel' : ''}" data-iss="${escapeHTML(issue.id)}"${options.draggable ? ' draggable="true"' : ''}>
    <button type="button" class="ck${done ? ' done' : ''}" data-a="toggle" aria-label="${done ? '완료 해제' : '완료'}"><span class="box">${done ? icon('ok') : ''}</span></button>
    <div class="ti">${markHTML(issue.mark)}${editCell(issue, 'title').replace('<button ', '<button data-inline-dblclick ')}
      <span class="mi-inline-meta"><span class="meta">${escapeHTML(meta)}</span>
        <span class="mi-inline-fields">${editCell(issue, 'status')}${editCell(issue, 'assignee')}${editCell(issue, 'priority')}</span></span></div>
    ${editCell(issue, 'due').replace(/>[^<]*<\/button>$/, () => '>' + dueHTML(issue.due, ctx.today) + '</button>')}</div>`;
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
      const journals = box.closest('.wk')?.querySelectorAll<HTMLElement>('#days .dbody');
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
      if (button instanceof HTMLButtonElement) button.disabled = true;
      void toggleIssue(ctx, issue, box.closest<HTMLElement>('.view') ?? box).then(draw, reported).finally(() => { if (button instanceof HTMLButtonElement) button.disabled = false; });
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

export function bindN(view: HTMLElement, action: () => void, signal: AbortSignal): void {
  view.addEventListener('keydown', event => {
    if (typing(event) || event.ctrlKey || event.metaKey || event.altKey || event.key.toLowerCase() !== 'n') return;
    event.preventDefault();
    event.stopPropagation();
    action();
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

const switcher = `<div class="today-switch" role="group" aria-label="오늘 화면">
  <button type="button" data-pane="list" aria-pressed="true">할 일</button>
  <button type="button" data-pane="log" aria-pressed="false">일지</button></div>`;

export function dateLabel(date: string, today: string): string {
  const days = dDay(date, today);
  if (days === null) return '날짜 없음';
  if (days < -1) return `${-days}일 지남`;
  if (days <= 1) return ['어제', '오늘', '내일'][days + 1];
  return days < 7 ? dayName(date) + '요일' : `${+date.slice(5,7)}월 ${+date.slice(8)}일`;
}

export const renderToday: Render = (host, ctx, ref) => {
  const view = viewRoot(host);
  view.classList.add('mi-today');
  const controller = new AbortController();
  const { signal } = controller;
  const report = (error: unknown) => { if (!signal.aborted) notifyError(ctx, error); };
  const dateTitle = `${+ctx.today.slice(5, 7)}월 ${+ctx.today.slice(8)}일 ${dayName(ctx.today)}요일`;
  view.innerHTML = `<div class="today-layout" data-current="list">
    <section class="today-column today-list" aria-label="할 일">
      <header class="today-heading"><h1>오늘</h1>${switcher}
        <button type="button" data-a="scope" aria-haspopup="menu"><span></span>${icon('chevd')}</button>
        <button type="button" class="today-icon" data-a="add" title="할 일 추가  N" aria-label="할 일 추가 (N)">${icon('plus')}</button>
      </header>
      <div class="today-scroll"><div data-tasks></div>
        <div data-stalled></div>
        <section class="today-steps" aria-label="내 셋업" hidden>
          <div class="today-section"><span>내 셋업<small></small></span><button type="button" data-a="plans">제품 열기</button></div>
          <div class="today-step-list"></div>
          <button type="button" data-a="settings">설정에서 내 이름을 확인하세요</button>
        </section>
      </div>
    </section>
    <section class="today-column today-log" aria-label="오늘 일지">
      <header class="today-heading"><h2>${dateTitle}</h2>${switcher}
        <button type="button" class="today-icon" data-a="format" title="서식" aria-label="서식" aria-haspopup="true">가</button>
        <button type="button" class="today-icon" data-a="journal-menu" title="더 보기" aria-label="더 보기" aria-haspopup="menu">${icon('more')}</button>
      </header>
      <div id="jrHost"><div></div><pre class="raw" hidden></pre></div>
    </section></div>`;
  icons(view);
  const layout = view.querySelector<HTMLElement>('.today-layout')!;
  const switchTo = (pane: string) => {
    layout.dataset.current = pane;
    for (const button of layout.querySelectorAll<HTMLButtonElement>('[data-pane]')) {
      button.ariaPressed = String(button.dataset.pane === pane);
    }
  };
  const flush = mountTodayJournal(view.querySelector('.today-log')!, ctx, signal, report);
  const tasks = mountTodayTasks(view, ctx, signal, flush, report);
  mountStalled(view.querySelector<HTMLElement>('[data-stalled]')!, ctx, signal);
  const stepSection = view.querySelector<HTMLElement>('.today-steps')!;
  const stepList = stepSection.querySelector<HTMLElement>('.today-step-list')!;
  let steps: NamedStep[] = [];
  let version = 0;
  const refreshSteps = async () => {
    const current = ++version;
    const loaded = await loadSteps(ctx);
    if (signal.aborted || current !== version) return;
    steps = loaded;
    tasks.names(stepNames(steps));
    const mine = steps.filter(({ step }) => !!ctx.me && step.owner === ctx.me && step.kind === 'mi' && Number(step.stage) < 6)
      .sort((a, b) => Number(!a.step.next_lot) - Number(!b.step.next_lot)
        || a.step.next_lot.localeCompare(b.step.next_lot)
        || idOrder.compare(a.plan.plan, b.plan.plan)
        || a.step.code.localeCompare(b.step.code));
    stepSection.hidden = !!ctx.me && !mine.length && !!ctx.data.plans.size;
    stepSection.querySelector('small')!.textContent = mine.length ? String(mine.length) : '';
    stepSection.querySelector<HTMLElement>('[data-a=settings]')!.hidden = !!ctx.me;
    const old = new Map([...stepList.children].map(el => [(el as HTMLElement).dataset.step, el]));
    let cursor = stepList.firstElementChild;
    for (const {step,plan} of mine) {
      const stage = Number(step.stage);
      const risk = stepRisk({kind:'mi',stage:isStage(stage) ? stage : null,next_lot:step.next_lot}, ctx.today);
      const label = isStage(stage) ? STAGE_LABELS[stage] : '셋업 미지정';
      const button = old.get(step.id) as HTMLButtonElement | undefined ?? view.ownerDocument.createElement('button');
      const stamp = JSON.stringify([step.name,step.code,plan.id,plan.plan,plan.productName,stage,step.next_lot,risk]);
      if (button.dataset.stamp !== stamp) {
        button.dataset.stamp = stamp;
        button.type = 'button';
        button.className = 'today-step today-row';
        button.dataset.step = step.id;
        button.dataset.plan = plan.id;
        button.dataset.code = step.code;
        button.title = `${plan.productName} · ${step.code} ${step.name} · ${step.next_lot || '다음 Lot 미정'}`;
        button.innerHTML = `<svg class="today-ring" viewBox="0 0 18 18" role="img" aria-label="${label}">
          <circle cx="9" cy="9" r="7"/><circle cx="9" cy="9" r="7" pathLength="6" stroke-dasharray="${isStage(stage) ? stage : 0} 6"/></svg>
          <span class="today-text"><span>${escapeHTML(step.name)}</span><small>${escapeHTML(plan.plan)} · ${label}</small></span>
          <span class="today-when ${risk}" aria-label="다음 Lot ${escapeHTML(step.next_lot)}">${dateLabel(step.next_lot,ctx.today)}</span>`;
      }
      if (cursor !== button) stepList.insertBefore(button,cursor);
      cursor = button.nextElementSibling;
      old.delete(step.id);
    }
    for (const el of old.values()) el.remove();
  };
  const quick = () => {
    switchTo('list');
    tasks.focus();
  };
  const root = view.closest<HTMLElement>('.mi-root') ?? view;
  // Handle N before the workspace hotkey reopens this leaf with a different ref.
  view.ownerDocument.defaultView!.addEventListener('keydown', event => {
    if (!root.contains(event.target as Node) || typing(event) || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code !== 'KeyN' && event.key.toLowerCase() !== 'n') return;
    event.preventDefault();
    event.stopPropagation();
    quick();
  }, {capture:true,signal});
  view.addEventListener('click', event => {
    const button = eventTarget(event,'button');
    if (!button) return;
    const {pane,a,step,plan} = button.dataset;
    if (pane === 'list' || pane === 'log') {
      switchTo(pane);
      layout.querySelector<HTMLElement>(`.today-${pane} [data-pane="${pane}"]`)?.focus();
    }
    if (a === 'add') quick();
    if (a === 'settings') ctx.action('settings');
    if (a === 'plans') {
      const product = steps.find(({step}) => step.owner === ctx.me)?.plan ?? ctx.data.plans.values().next().value;
      if (product) ctx.open('plan', product.id);
      else ctx.notify('열 수 있는 제품이 없어요. 제품을 먼저 가져오세요.');
    }
    if (step && plan && button.classList.contains('today-step')) {
      ctx.select({ step, plan });
      void Promise.resolve(ctx.open('plan', plan)).then(() => {
        if (ctx.selection.step === step) return ctx.open('inspector', step);
      }).catch(report);
    }
  }, {signal});
  const unsubscribe = ctx.data.subscribe(changed => {
    if (!changed || changed.startsWith('MI/이슈/')) tasks.draw();
    if (!changed || changed.startsWith('MI/제품/') || [...ctx.data.plans.values()].some(plan => plan.path === changed)) void refreshSteps().catch(report);
  });
  void refreshSteps().catch(report);
  if (ref === 'quick-add') {
    root.addEventListener('focus', quick, {signal});
    quick();
  }
  return () => { controller.abort(); unsubscribe(); };
};
