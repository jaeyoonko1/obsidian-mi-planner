import { isMine } from '../core/today';
import { isStage, STAGE_LABELS } from '../core/model';
import { stepRisk } from '../core/plan/risk';
import { mountStalled } from './eval/evalToday';
import type { JournalList, JournalListOptions } from './journalContract';
import { dateLabel } from './issueInline';
import { ring } from '../ui/ring';
import { cachedStepNames, escapeHTML, eventTarget, icon, icons, listSteps, stepNames } from './today';
import { mountTodayTasks } from './todayTasks';

const idOrder = new Intl.Collator('en', { numeric: true });

export function mountJournalList(options: JournalListOptions): JournalList {
  // Let the journal editors paint before the secondary task pane. An immediate
  // command or pointer interaction must still get a live list synchronously.
  const { head, view, signal } = options;
  head.innerHTML = `<h2>할 일</h2>
    <button type="button" data-a="scope" aria-haspopup="menu"><span></span>${icon('chevd')}</button>
    <button type="button" class="today-icon" data-a="add" title="이슈 추가  N" aria-label="이슈 추가 (N)">${icon('plus')}</button>`;
  icons(head);
  const win = view.ownerDocument.defaultView!;
  let list: JournalList | undefined;
  const mount = () => list ??= drawList(options);
  const show = () => { if (!signal.aborted) mount(); };
  head.addEventListener('focusin', show, { once: true, signal });
  head.addEventListener('click', show, { capture: true, once: true, signal });
  let frame = win.requestAnimationFrame(() => { frame = win.requestAnimationFrame(show); });
  signal.addEventListener('abort', () => win.cancelAnimationFrame(frame), {once:true});
  return { refresh: () => list?.refresh(), add: () => mount().add() };
}

function drawList({ head, list, view, ctx, signal, flush, report }: JournalListOptions): JournalList {
  list.classList.add('today-scroll','today-list');
  list.innerHTML = `<div data-tasks></div>
    <div data-stalled></div>
    <section class="today-steps" aria-label="내 셋업" hidden>
      <div class="today-section"><span>내 셋업<small></small></span><button type="button" data-a="plans">제품 열기</button></div>
      <div class="today-step-list"></div>
      <button type="button" class="today-more" data-a="more-steps" hidden></button>
      <button type="button" data-a="settings">설정에서 내 이름을 확인하세요</button>
    </section>`;
  const tasks = mountTodayTasks(view, ctx, signal, flush, report, cachedStepNames(ctx.data));
  head.querySelector('[data-a=add]')!.addEventListener('click', tasks.focus, {signal});
  mountStalled(list.querySelector<HTMLElement>('[data-stalled]')!, ctx, signal);
  const stepSection = list.querySelector<HTMLElement>('.today-steps')!;
  const stepList = stepSection.querySelector<HTMLElement>('.today-step-list')!;
  let steps: Awaited<ReturnType<typeof listSteps>> = [];
  const more = stepSection.querySelector<HTMLButtonElement>('[data-a=more-steps]')!;
  const pageSize = 20;
  let limit = pageSize;
  let mine: typeof steps = [];
  let version = 0;
  const refreshSteps = async () => {
    const current = ++version;
    const loaded = await listSteps(ctx);
    if (signal.aborted || current !== version) return;
    steps = loaded;
    tasks.names(stepNames(steps));
    mine = steps.filter(({ step }) => !!ctx.me && isMine(step.owner,ctx.me) && step.kind === 'mi' && Number(step.stage) < 6)
      .sort((a, b) => Number(!a.step.next_lot) - Number(!b.step.next_lot)
        || a.step.next_lot.localeCompare(b.step.next_lot)
        || idOrder.compare(a.plan.plan, b.plan.plan)
        || a.step.code.localeCompare(b.step.code));
    stepSection.hidden = !!ctx.me && !mine.length && !!ctx.data.plans.size;
    stepSection.querySelector('small')!.textContent = mine.length ? String(mine.length) : '';
    stepSection.querySelector<HTMLElement>('[data-a=settings]')!.hidden = !!ctx.me;
    drawSteps();
  };
  function drawSteps() {
    more.hidden = limit >= mine.length;
    more.textContent = more.hidden ? '' : Math.min(pageSize, mine.length - limit) + '개 더 보기';
    const old = new Map([...stepList.children].map(el => [(el as HTMLElement).dataset.step, el]));
    let cursor = stepList.firstElementChild;
    for (const {step,plan} of mine.slice(0,limit)) {
      const stage = Number(step.stage);
      const risk = stepRisk({kind:'mi',stage:isStage(stage) ? stage : null,next_lot:step.next_lot}, ctx.today);
      const label = isStage(stage) ? STAGE_LABELS[stage] : '셋업 미지정';
      const button = old.get(step.id) as HTMLButtonElement | undefined ?? list.ownerDocument.createElement('button');
      const stamp = JSON.stringify([step.name,step.code,plan.id,plan.plan,plan.productName,stage,step.next_lot,risk,ctx.today]);
      if (button.dataset.stamp !== stamp) {
        button.dataset.stamp = stamp;
        button.type = 'button';
        button.className = 'today-step today-row';
        button.dataset.step = step.id;
        button.dataset.plan = plan.id;
        button.dataset.code = step.code;
        button.title = `${plan.productName} · ${step.code} ${step.name} · ${step.next_lot || '다음 Lot 미정'}`;
        button.innerHTML = `${ring(isStage(stage) ? stage : 0, 0)}
          <span class="today-text"><span>${escapeHTML(step.name)}</span><small>${escapeHTML(plan.plan)} · ${label}</small></span>
          <span class="today-when ${risk}" aria-label="다음 Lot ${escapeHTML(step.next_lot)}">${step.next_lot ? dateLabel(step.next_lot,ctx.today) : '날짜 없음'}</span>`;
      }
      if (cursor !== button) stepList.insertBefore(button,cursor);
      cursor = button.nextElementSibling;
      old.delete(step.id);
    }
    for (const el of old.values()) el.remove();
  }
  more.addEventListener('click', () => {
    const first = limit;
    limit += pageSize;
    drawSteps();
    (stepList.children[first] as HTMLElement | undefined)?.focus({ preventScroll: true });
  }, { signal });
  list.addEventListener('click', event => {
    const button = eventTarget(event,'button');
    if (!button) return;
    const {a,step,plan} = button.dataset;
    if (a === 'settings') ctx.action('settings');
    if (a === 'plans') {
      const product = steps.find(({step}) => isMine(step.owner,ctx.me))?.plan ?? ctx.data.plans.values().next().value;
      ctx.open('plan', product?.id);
    }
    if (step && plan && button.classList.contains('today-step')) {
      ctx.select({ step, plan });
      void Promise.resolve(ctx.open('plan', plan)).then(() => {
        if (ctx.selection.step === step) return ctx.open('inspector', step);
      }).catch(report);
    }
  }, {signal});
  let shown = false, tasksStale = false, stepsStale = false;
  function refresh() {
    if (!shown || signal.aborted || (!tasksStale && !stepsStale)) return;
    if (!list.checkVisibility()) {
      shown = false;
      resize.unobserve(list);
      resize.observe(list);
      return;
    }
    if (tasksStale) tasks.draw();
    if (stepsStale) queueMicrotask(()=>{ if (!signal.aborted) void refreshSteps().catch(report); });
    tasksStale = stepsStale = false;
  }
  const resize = new ResizeObserver(([entry]) => {
    shown = entry.contentRect.width > 0;
    refresh();
  });
  resize.observe(list);
  const unsubscribe = ctx.data.subscribe(changed => {
    tasksStale ||= !changed || changed.startsWith('MI/이슈/');
    stepsStale ||= !changed || changed.startsWith('MI/제품/') || changed.endsWith('.steps.tsv') || [...ctx.data.plans.values()].some(plan => plan.path === changed);
    refresh();
  });
  void refreshSteps().catch(report);
  signal.addEventListener('abort',() => { resize.disconnect(); unsubscribe(); },{once:true});
  return { refresh: () => { tasksStale = true; refresh(); }, add: tasks.focus };
}
