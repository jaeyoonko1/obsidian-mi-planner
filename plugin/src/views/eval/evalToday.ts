import type { Context } from '../../contract';
import { EVAL_PATH, parseEvaluations, stalled } from '../../core/eval/evalData';
import { formatThreshold, formatWait } from '../../core/eval/eval-wait-model.js';

// MI_Planner f04aa8c web/js/today.js L28-84. Keep the journal mounted on filter changes.
export function mountStalled(host:HTMLElement,ctx:Context,signal:AbortSignal) {
  const doc=host.ownerDocument;
  let severe=false,expanded=false,version=0;
  host.className='mi-eval-today';
  host.hidden = true;
  host.innerHTML = `<section class="stall" aria-label="밀린 평가 단계">
    <div class="today-section"><span>밀린 평가<small></small></span>
      <span class="stall-counts"><span class="wn2"></span><span class="wn1"></span></span>
      <button type="button" class="today-filter" data-severe="false">전체</button>
      <button type="button" class="today-filter" data-severe="true">심각만</button>
      <button type="button" data-board>평가 현황판</button>
    </div>
    <ul class="stall-list"></ul>
    <p class="stall-empty" hidden>심각하게 밀린 단계는 없어요. 전체에서 경고 단계를 확인하세요.</p>
    <button type="button" class="today-filter stall-more" hidden></button>
    <div class="panel-foot" hidden></div>
  </section><p class="stall-error" role="alert" hidden>밀린 단계를 읽지 못했어요. 평가 파일을 확인하세요.</p>`;
  const section = host.querySelector('section')!;
  const error = host.querySelector<HTMLElement>('.stall-error')!;
  const list = host.querySelector('ul')!;
  const more = host.querySelector<HTMLButtonElement>('.stall-more')!;
  const footer = host.querySelector<HTMLElement>('.panel-foot')!;
  let info: ReturnType<typeof stalled>;
  function draw() {
    host.hidden = !info.total;
    section.hidden = false;
    error.hidden = true;
    section.classList.toggle('open',expanded);
    section.querySelector('small')!.textContent = String(info.total);
    const warning = info.total - info.severe;
    section.querySelector('.wn2')!.textContent = info.severe ? '심각 '+info.severe+'칸' : '';
    section.querySelector('.wn1')!.textContent = warning ? '경고 '+warning+'칸' : '';
    for (const button of section.querySelectorAll<HTMLButtonElement>('[data-severe]')) {
      button.ariaPressed = String(button.dataset.severe === String(severe));
    }
    const items = info.items.filter(i=>!severe || i.warn===2);
    section.querySelector<HTMLElement>('.stall-empty')!.hidden = !!items.length;
    const old = new Map([...list.children].map(li=>[(li as HTMLElement).dataset.cell,li]));
    let cursor = list.firstElementChild;
    for (const item of items) {
      const id = `${item.evaluation}?cell=${item.id}`;
      let li = old.get(id) as HTMLLIElement | undefined;
      if (!li) {
        li = doc.createElement('li');
        li.dataset.cell = id;
        li.innerHTML = '<button type="button"><span class="stall-badge"></span><span class="today-text"><span></span><small></small></span><span class="today-when"></span></button>';
      }
      const row = li.querySelector('button')!;
      const label = item.warn===2?'심각':'경고';
      const wait = formatWait(item.hours);
      const title = [label,item.where,item.title,item.stage.label,wait,'기준 '+formatThreshold(item.stage.warn_hours!)].join(' · ');
      if (row.title !== title) {
        row.title = title;
        row.className = 'today-row stall-row w'+item.warn;
        row.querySelector('.stall-badge')!.textContent = label;
        row.querySelector('.today-text span')!.textContent = item.where;
        row.querySelector('small')!.textContent = item.title+' · '+item.stage.label;
        row.querySelector('.today-when')!.textContent = wait;
        row.ariaLabel = title+', 현황판에서 열기';
      }
      if (cursor !== li) list.insertBefore(li,cursor);
      cursor = li.nextElementSibling;
      old.delete(id);
    }
    for (const li of old.values()) li.remove();
    more.hidden = items.length <= 5;
    more.textContent = more.hidden ? '' : expanded ? '접기' : `나머지 ${items.length-5}칸 보기`;
    more.ariaExpanded = String(expanded);
    footer.hidden = info.total <= info.items.length;
    footer.textContent = `오래 기다린 순 상위 ${info.items.length}칸 · 전체 ${info.total}칸은 평가 현황판에서 확인해요.`;
  }
  host.addEventListener('click',event=>{
    const button = (event.target as Element).closest('button');
    if (!button) return;
    const cell = button.closest<HTMLElement>('[data-cell]')?.dataset.cell;
    if (cell || button.hasAttribute('data-board')) { ctx.open('evaluation',cell); return; }
    if (button === more) expanded = !expanded;
    else severe = button.dataset.severe === 'true';
    draw();
  },{signal});
  async function refresh() {
    const mine = ++version;
    try {
      const raw = await ctx.data.read(EVAL_PATH);
      if (signal.aborted || mine !== version) return;
      info = stalled(parseEvaluations(raw));
      draw();
    } catch (reason) {
      if (signal.aborted || mine !== version) return;
      console.warn('MI Planner could not load stalled evaluations.', {path:EVAL_PATH, reason:reason instanceof Error ? reason.name : 'unknown'});
      host.hidden = error.hidden = false;
      section.hidden = true;
    }
  }
  const unsubscribe=ctx.data.subscribe(path=>{if (path===EVAL_PATH) void refresh();});
  signal.addEventListener('abort',unsubscribe,{once:true});
  void refresh();
}
