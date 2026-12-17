import type { Context } from '../../contract';
import { EVAL_PATH, parseEvaluations, stalled } from '../../core/eval/evalData';
import { formatThreshold, formatWait } from '../../core/eval/eval-wait-model.js';

// MI_Planner f04aa8c web/js/today.js L28-84. Keep the journal mounted on filter changes.
export function mountStalled(host:HTMLElement,ctx:Context,signal:AbortSignal) {
  const doc=host.ownerDocument;
  let severe=false,expanded=false,version=0;
  host.className='mi-eval mi-eval-today';
  const button=(label:string,run:()=>void)=>{
    const b=doc.createElement('button');
    b.type='button';
    b.className='chip';
    b.textContent=label;
    b.onclick=run;
    return b;
  };
  async function refresh() {
    const mine=++version;
    try {
      const raw=await ctx.data.read(EVAL_PATH);
      if (signal.aborted||mine!==version) return;
      const info=stalled(parseEvaluations(raw));
      function draw() {
        const section=doc.createElement('section');
        section.className='stall'+(expanded?' open':'');
        section.setAttribute('aria-label','밀린 평가 단계');
        section.innerHTML='<div class="panel-head"><b>밀린 단계</b><span class="stall-counts"></span></div>';
        const head=section.querySelector('.panel-head')!;
        const counts=head.querySelector('.stall-counts')!;
        for (const [n,label,css] of [[info.severe,'심각','wn2'],[info.total-info.severe,'경고','wn1']] as const) {
          if (!n) continue;
          const count=doc.createElement('b');
          count.className=css;
          count.textContent=`${label} ${n}칸`;
          counts.append(count);
        }
        if (info.total) for (const filter of [false,true]) {
          const chip=button(filter?'심각만':'전체',()=>{severe=filter;draw();});
          chip.setAttribute('aria-pressed',String(filter===severe));
          head.append(chip);
        }
        head.append(button('평가 현황판',()=>ctx.open('evaluation')));
        const items=info.items.filter(i=>!severe||i.warn===2);
        if (!items.length) {
          const empty=doc.createElement('p');
          empty.className='stall-empty';
          empty.textContent=info.total?'심각하게 밀린 단계는 없어요. 전체에서 경고 단계를 확인하세요.':
            '밀린 단계가 없어요. 진행 중인 평가에서 기준 시간을 넘긴 칸이 여기에 모여요.';
          section.append(empty);
        } else {
          const list=doc.createElement('ul');
          list.className='stall-list';
          for (const item of items) {
            const li=doc.createElement('li');
            const row=button('',()=>ctx.open('evaluation',`${item.evaluation}?cell=${item.id}`));
            row.className='stall-row w'+item.warn;
            row.innerHTML='<span class="stall-badge"></span><span class="stall-what"><b></b><small></small></span><span class="stall-wait"><b></b><small></small></span>';
            const label=item.warn===2?'심각':'경고';
            row.querySelector('.stall-badge')!.textContent=label;
            row.querySelector('.stall-what b')!.textContent=item.where;
            row.querySelector('.stall-what small')!.textContent=item.title+' · '+item.stage.label;
            row.querySelector('.stall-wait b')!.textContent=formatWait(item.hours);
            row.querySelector('.stall-wait small')!.textContent='기준 '+formatThreshold(item.stage.warn_hours!);
            row.setAttribute('aria-label',`${label}, ${item.where} ${item.stage.label} 단계 ${formatWait(item.hours)} 대기, 현황판에서 열기`);
            li.append(row);
            list.append(li);
          }
          section.append(list);
          if (items.length>5) {
            const more=button(expanded?'접기':`나머지 ${items.length-5}칸 보기`,()=>{expanded=!expanded;draw();});
            more.classList.add('stall-more');
            more.setAttribute('aria-pressed',String(expanded));
            section.append(more);
          }
          if (info.total>info.items.length) {
            const footer=doc.createElement('div');
            footer.className='panel-foot';
            footer.textContent=`오래 기다린 순 상위 ${info.items.length}칸 · 전체 ${info.total}칸은 평가 현황판에서 확인해요.`;
            section.append(footer);
          }
        }
        host.replaceChildren(section);
      }
      draw();
    } catch (e) {
      console.warn('MI Planner could not load stalled evaluations.',{path:EVAL_PATH});
      host.textContent='밀린 단계를 읽지 못했어요. 평가 파일을 확인하세요.';
    }
  }
  const unsubscribe=ctx.data.subscribe(path=>{if (path===EVAL_PATH) void refresh();});
  signal.addEventListener('abort',unsubscribe,{once:true});
  void refresh();
}
