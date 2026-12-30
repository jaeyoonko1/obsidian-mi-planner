import { isStage, STAGE_LABELS } from '../core/model';
import { stepRisk } from '../core/plan/risk';
import { mountStalled } from './eval/evalToday';
import type { JournalList, JournalListOptions } from './journalContract';
import { dateLabel, escapeHTML, eventTarget, icon, icons, loadSteps, stepNames } from './today';
import { mountTodayTasks } from './todayTasks';

const idOrder = new Intl.Collator('en', { numeric: true });

export function mountJournalList(options: JournalListOptions): JournalList {
  // Let the journal editors paint before the secondary task pane. An immediate
  // command or pointer interaction must still get a live list synchronously.
  const { head, view, signal } = options;
  head.innerHTML = `<h2>할 일</h2>
    <button type="button" data-a="scope" aria-haspopup="menu"><span></span>${icon('chevd')}</button>
    <button type="button" class="today-icon" data-a="add" title="할 일 추가  N" aria-label="할 일 추가 (N)">${icon('plus')}</button>`;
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
  const tasks = mountTodayTasks(view, ctx, signal, flush, report);
  head.querySelector('[data-a=add]')!.addEventListener('click', tasks.focus, {signal});
  mountStalled(list.querySelector<HTMLElement>('[data-stalled]')!, ctx, signal);
  const stepSection = list.querySelector<HTMLElement>('.today-steps')!;
  const stepList = stepSection.querySelector<HTMLElement>('.today-step-list')!;
  let steps: Awaited<ReturnType<typeof loadSteps>> = [];
  const more = stepSection.querySelector<HTMLButtonElement>('[data-a=more-steps]')!;
  const pageSize = 20;
  let limit = pageSize;
  let mine: typeof steps = [];
  let version = 0;
  const refreshSteps = async () => {
    const current = ++version;
    const loaded = await loadSteps(ctx);
    if (signal.aborted || current !== version) return;
    steps = loaded;
    tasks.names(stepNames(steps));
    mine = steps.filter(({ step }) => !!ctx.me && step.owner === ctx.me && step.kind === 'mi' && Number(step.stage) < 6)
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
      const product = steps.find(({step}) => step.owner === ctx.me)?.plan ?? ctx.data.plans.values().next().value;
      ctx.open('plan', product?.id);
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
  signal.addEventListener('abort',unsubscribe,{once:true});
  return { refresh: tasks.draw, add: tasks.focus };
}
