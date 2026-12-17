import { todayPlan } from './statusbar';
import { mountStalled } from './eval/evalToday';
import { quickAdd } from '../actions';
import type { Context, Issue, Plan, Render, Step } from '../contract';
import { dDay } from '../core/dates';
import { journalPath, newJournal } from '../core/journal/link';
import { isStage, STAGE_LABELS } from '../core/model';
import { stepRisk } from '../core/plan/risk';
import { flushEditor, mountEditor } from '../editor/LineEditor';
import { setMiIcon, type MiIcon } from '../ui/icons';
import { offerUndo } from './structure';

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
    <div class="ti">${markHTML(issue.mark)}<button type="button" class="tt" data-a="title" title="한 번 클릭해 고치기 · 더블클릭 상세">${escapeHTML(issue.title)}</button><span class="meta">${escapeHTML(meta)}</span></div>${dueHTML(issue.due, ctx.today)}</div>`;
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
  let timer: ReturnType<typeof setTimeout> | undefined;
  let editing: HTMLInputElement | null = null;
  let cancelEdit: (() => void) | null = null;
  const reported = (error: unknown) => notifyError(ctx, error);
  signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  const choose = (id: string) => {
    selectRow?.(id);
    box.querySelectorAll<HTMLElement>('[data-iss]').forEach(row => row.classList.toggle('sel', row.dataset.iss === id));
    ctx.select({ issue: id });
  };
  box.addEventListener('click', event => {
    const row = eventTarget(event, '[data-iss]');
    const issue = ctx.data.issues.get(row?.dataset.iss ?? '');
    if (!issue || editing === event.target) return;
    const button = eventTarget(event, 'button[data-a]');
    if (button?.dataset.a === 'toggle' && event.detail <= 1) {
      if (button instanceof HTMLButtonElement) button.disabled = true;
      void toggleIssue(ctx, issue, box.closest<HTMLElement>('.view') ?? box).then(draw, reported).finally(() => { if (button instanceof HTMLButtonElement) button.disabled = false; });
    } else if (button?.dataset.a === 'title' && event.detail <= 1) {
      clearTimeout(timer);
      const edit = () => {
        if (!button.isConnected || signal.aborted) return;
        const input = box.ownerDocument.createElement('input');
        input.className = 'edit-in';
        input.value = ctx.data.issues.get(issue.id)?.title ?? issue.title;
        const initial = input.value;
        input.setAttribute('aria-label', '할일 제목');
        editing = input;
        button.replaceWith(input);
        input.focus();
        input.select();
        const finish = (save: boolean) => {
          if (editing !== input) return;
          editing = null;
          cancelEdit = null;
          input.replaceWith(button);
          if (save && !signal.aborted && input.value.trim() && input.value.trim() !== initial) {
            void ctx.patchIssue(issue.id, { title: input.value }).then(draw, reported);
          }
        };
        cancelEdit = () => finish(false);
        input.addEventListener('blur', () => finish(true));
        input.addEventListener('keydown', event => {
          if (event.isComposing || event.keyCode === 229) return;
          if (event.key === 'Enter' || event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            finish(event.key === 'Enter');
            button.focus();
          }
        });
      };
      if (event.detail === 0) edit();
      else timer = setTimeout(edit, 230);
    } else if (!button) choose(issue.id);
  }, { signal });
  box.addEventListener('dblclick', event => {
    const issue = ctx.data.issues.get(eventTarget(event, '[data-iss]')?.dataset.iss ?? '');
    if (!issue || eventTarget(event, '.ck')) return;
    clearTimeout(timer);
    cancelEdit?.();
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

export const renderToday: Render = (host, ctx, ref) => {
  const view = viewRoot(host);
  view.classList.add('mi-today');
  const controller = new AbortController();
  const { signal } = controller;
  const path = journalPath(ctx.today);
  const dateTitle = `${+ctx.today.slice(5, 7)}월 ${+ctx.today.slice(8)}일 ${dayName(ctx.today)}요일`;
  let tab = ctx.data.state<'due' | 'mark' | 'plan'>('todayFilter', 'due');
  let steps: NamedStep[] = [];
  let names = new Map<string, string>();
  let editorCleanup: (() => void) | undefined;
  let editorHost: HTMLElement | undefined;
  let version = 0;
  let raw = false;
  let adding = false;
  view.innerHTML = `<div class="vh"><h1>오늘</h1><span class="sub tnum">${dateTitle}</span><span class="sp"></span><span class="meta tnum mi-today-count"></span><button type="button" class="btn pri" data-a="add">${icon('plus')}할일<kbd>N</kbd></button></div>
    <div class="tdy"><section class="pane mi-today-card"><div class="ph">${icon('pen')}<b>오늘 일지</b><span class="meta mono" title="${path}">${path.split('/').pop()}</span><span class="sp"></span><div class="seg" role="group" aria-label="오늘 일지 보기"><button type="button" class="on" aria-pressed="true" data-a="edit">편집</button><button type="button" aria-pressed="false" data-a="raw">원본</button></div></div><div class="pscroll" id="jrHost"></div></section>
    <section class="pane mi-today-stack"><div class="mi-today-card mi-today-tasks"><div class="ph"><div class="seg" id="tseg" role="group" aria-label="할일 필터"></div></div><div class="pscroll" id="tlist"></div>
    <div class="qa">${icon('plus')}<input id="qa" placeholder="할일 추가 · @요청자 ~내일 ! 제품:이름" aria-label="빠른 할일 추가"><kbd>Enter</kbd></div></div>
    <div class="mi-today-card mi-today-steps"><div class="ph mi-step-heading">${icon('box')}<b>내 담당 Step</b><span class="meta mi-step-count"></span><span class="sp"></span><button type="button" class="btn ghost" data-a="plans">제품 열기</button></div><div class="mys"></div></div><div data-stalled></div></section></div>`;
  icons(view);
  mountStalled(view.querySelector<HTMLElement>('[data-stalled]')!,ctx,signal);
  const editor = view.querySelector<HTMLElement>('#jrHost')!;
  const input = view.querySelector<HTMLInputElement>('#qa')!;
  const list = view.querySelector<HTMLElement>('#tlist')!;
  const seg = view.querySelector<HTMLElement>('#tseg')!;
  const stepList = view.querySelector<HTMLElement>('.mys')!;

  const drawIssues = () => {
    if (signal.aborted || list.querySelector('.edit-in')) return;
    const all = [...ctx.data.issues.values()];
    const open = all.filter(issue => issue.level === 'issue' && issue.status !== 'done');
    const overdue = open.filter(issue => (dDay(issue.due, ctx.today) ?? 0) < 0).length;
    const groups = {
      due: open.filter(issue => (dDay(issue.due, ctx.today) ?? Infinity) <= 3).sort(dueOrder),
      mark: open.filter(issue => issue.mark).sort(byIssueId),
      plan: todayPlan(ctx).sort(byIssueId),
    };
    view.querySelector('.mi-today-count')!.innerHTML = `${overdue ? `<b class="red">지남 ${overdue}</b>` : ''}<span>납기 3일 내 <b>${groups.due.length}</b></span><span>계획 <b>${groups.plan.length}</b></span>`;
    seg.innerHTML = (['due', 'mark', 'plan'] as const).map((key, i) => `<button type="button" data-s="${key}" class="${tab === key ? 'on' : ''}" aria-pressed="${tab === key}">${['납기 임박', '★ ! 중요', '오늘 계획'][i]} <span class="n${key === 'due' && overdue ? ' warn' : ''}">${groups[key].length}</span></button>`).join('');
    list.innerHTML = groups[tab].map(issue => issueRow(ctx, issue, { stepName: names.get(issue.step) })).join('') || empty();
    icons(list);
  };
  const drawSteps = () => {
    const mine = steps.filter(({ step }) => !!ctx.me && step.owner === ctx.me && step.kind === 'mi' && Number(step.stage) < 6)
      .sort((a, b) => Number(!a.step.next_lot) - Number(!b.step.next_lot)
        || a.step.next_lot.localeCompare(b.step.next_lot)
        || idOrder.compare(a.plan.plan, b.plan.plan)
        || a.step.code.localeCompare(b.step.code));
    view.querySelector('.mi-step-count')!.textContent = `셋업 진행 중 ${mine.length}`;
    stepList.innerHTML = mine.map(({ step, plan }) => {
      const stage = Number(step.stage);
      const risk = stepRisk({ kind: 'mi', stage: isStage(stage) ? stage : null, next_lot: step.next_lot }, ctx.today);
      const days = dDay(step.next_lot, ctx.today);
      const lot = days === null ? '—' : `${shortDate(step.next_lot)} ${days < 0 ? '지남' : days === 0 ? '오늘' : 'D-' + days}`;
      return `<button type="button" class="msr" data-step="${escapeHTML(step.id)}" data-plan="${escapeHTML(plan.id)}" title="${escapeHTML(plan.productName)}">
        <span class="mono">${escapeHTML(step.code)}</span>
        <span class="mi-step-label"><span class="nm">${escapeHTML(step.name)}</span> <span class="meta">· ${escapeHTML(plan.plan)}</span></span>
        <span class="dots ${risk}" aria-label="${isStage(stage) ? STAGE_LABELS[stage] : '셋업 미지정'}">${[1, 2, 3, 4, 5, 6].map(i => `<i class="${i <= stage ? 'f' : ''}"></i>`).join('')}</span>
        <span class="due${risk === 'bad' ? ' over' : risk === 'warn' ? ' today' : ''}">${lot}</span></button>`;
    }).join('') || '<button type="button" class="lnk empty" data-a="settings">설정에서 내 이름을 확인하세요</button>';
  };
  const refreshSteps = async () => {
    const current = ++version;
    const loaded = await loadSteps(ctx);
    if (signal.aborted || current !== version || !view.contains(stepList)) return;
    steps = loaded;
    names = stepNames(loaded);
    drawSteps();
    drawIssues();
  };
  let editorVersion = 0;
  const drawEditor = async () => {
    const current = ++editorVersion;
    editorCleanup?.();
    editorCleanup = undefined;
    const content = view.ownerDocument.createElement('div');
    editor.replaceChildren(content);
    editorHost = raw ? undefined : content;
    if (raw) {
      const bytes = await ctx.data.read(path);
      const pre = view.ownerDocument.createElement('pre');
      pre.className = 'raw';
      pre.textContent = bytes ?? newJournal(ctx.today);
      content.append(pre);
    } else {
      const cleanup = await mountEditor(content, ctx, path);
      if (signal.aborted || current !== editorVersion) cleanup();
      else editorCleanup = cleanup;
    }
  };
  const report = (error: unknown) => { if (!signal.aborted) notifyError(ctx, error); };
  const selectTab = (next: typeof tab) => {
    tab = next;
    void ctx.data.remember('todayFilter', next).catch(report);
    drawIssues();
  };
  bindIssueList(list, ctx, drawIssues, signal);
  bindN(view, () => input.focus(), signal);
  view.addEventListener('click', event => {
    const next = eventTarget(event, '[data-s]')?.dataset.s;
    if (next === 'due' || next === 'mark' || next === 'plan') selectTab(next);
    const action = eventTarget(event, 'button[data-a]')?.dataset.a;
    if (action === 'add') input.focus();
    if ((action === 'raw' || action === 'edit') && raw !== (action === 'raw')) {
      raw = action === 'raw';
      view.querySelector('[data-a="raw"]')!.classList.toggle('on', raw);
      view.querySelector('[data-a="edit"]')!.classList.toggle('on', !raw);
      view.querySelector('[data-a="raw"]')!.setAttribute('aria-pressed', String(raw));
      view.querySelector('[data-a="edit"]')!.setAttribute('aria-pressed', String(!raw));
      void drawEditor().catch(report);
    }
    if (action === 'settings') ctx.action('settings');
    if (action === 'plans') {
      const plan = steps.find(({ step }) => step.owner === ctx.me)?.plan ?? ctx.data.plans.values().next().value;
      if (plan) ctx.open('plan', plan.id);
    }
    const step = eventTarget(event, '[data-step][data-plan]');
    if (step) {
      ctx.open('plan', step.dataset.plan);
      ctx.select({ step: step.dataset.step, plan: step.dataset.plan });
      ctx.open('inspector', step.dataset.step);
    }
  }, { signal });
  input.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229 || event.key !== 'Enter' || adding || !input.value.trim()) return;
    event.preventDefault();
    const text = input.value;
    input.readOnly = adding = true;
    const add = async () => {
      if (editorHost && !await flushEditor(editorHost)) throw new Error('일지 편집을 저장한 뒤 할일을 추가하세요.');
      return quickAdd(ctx, text);
    };
    void add().then(issue => {
      if (signal.aborted) return;
      input.value = '';
      selectTab('plan');
      offerUndo(view, ctx, `${issue.id} 추가 · 오늘 일지에 기록했어요`);
    }, report).finally(() => { input.readOnly = adding = false; });
  }, { signal });
  const unsubscribe = ctx.data.subscribe(changed => {
    if (!changed || changed.startsWith('MI/이슈/')) drawIssues();
    if (changed === path && raw) void drawEditor().catch(report);
    if (!changed || [...ctx.data.plans.values()].some(plan => plan.path === changed) || changed.startsWith('MI/제품/')) void refreshSteps();
  });
  drawIssues();
  void drawEditor().catch(report);
  void refreshSteps();
  if (ref === 'quick-add') {
    // A reused leaf can still be hidden until the workspace reveals and focuses its root.
    view.closest('.mi-root')?.addEventListener('focus', () => input.focus(), { signal });
    input.focus();
  }
  return () => { controller.abort(); unsubscribe(); editorCleanup?.(); };
};
