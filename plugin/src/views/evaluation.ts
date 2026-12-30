import { emptyProduct } from '../import/importModal';
import { placeUndo } from '../ui/noticeLayout';
import { Menu } from 'obsidian';
import { closeWithMotion, openWithMotion } from '../ui/motion';
import type { Render } from '../contract';
import { EVAL_PATH, evaluationApi, parseEvaluations } from '../core/eval/evalData';
import { exportXlsx } from '../core/eval/evalExport';
import { bindEvaluation, type BoardControls, type Groups } from './eval/eval-bind.js';

function registerContext(root:HTMLElement,build:(arg:{target:Element})=>Groups|null) {
  function open(event:MouseEvent|KeyboardEvent) {
    const target=event.target as Element;
    const groups=build({target});
    if (!groups) return;
    event.preventDefault();
    event.stopPropagation();
    const rect=target.getBoundingClientRect();
    const at='clientX' in event?{x:event.clientX,y:event.clientY}:{x:rect.left,y:rect.bottom};
    function show(parts:Groups) {
      const menu=new Menu();
      const doc = root.ownerDocument;
      const label = doc.createTextNode('');
      const first = doc.createDocumentFragment();
      first.append(label);
      for (const group of parts) {
        if (!group) continue;
        const rows=group.filter(row=>!!row);
        if (!rows.length) continue;
        menu.addSeparator();
        for (const row of rows) menu.addItem(item=>{
          const title=row.header??row.label??'';
          const caption = title+(row.items?' ›':row.keys?'  '+row.keys:'')+(row.disabled?' · '+row.disabled:'');
          const initial = !label.data;
          if (initial) label.data = caption;
          item.setTitle(initial ? first : caption)
            .setDisabled(!!row.header||!!row.disabled);
          if (row.checked!==undefined) item.setChecked(row.checked);
          item.onClick(()=>{ if (row.items) show([row.items]); else row.run?.(); });
        });
      }
      // Locate only our DOM menu via its public title fragment. OS menus stay native.
      doc.querySelector('.menu.mi-motion.mi-closing')?.remove();
      menu.showAtPosition(at,doc);
      const surface = label.parentElement?.closest<HTMLElement>('.menu');
      if (!surface) return;
      openWithMotion(surface);
      menu.onHide(() => {
        queueMicrotask(() => {
          if (surface.isConnected || !root.isConnected || doc.querySelector('.menu:not(.mi-closing)')) return;
          doc.body.append(surface);
          closeWithMotion(surface);
        });
      });
    }
    show(groups);
  }
  root.addEventListener('contextmenu',open);
  root.addEventListener('keydown',e=>{
    if (!e.isComposing && e.keyCode!==229 && (e.key==='ContextMenu'||e.key==='F10'&&e.shiftKey)) open(e);
  });
}

export const renderEvaluation:Render = async (host,ctx,ref) => {
  const {data}=ctx;
  const doc=host.ownerDocument;
  const page=doc.createElement('div');
  page.className='mi-eval mi-eval-page';
  const main=doc.createElement('div');
  const status=doc.createElement('div');
  status.setAttribute('role','status');
  status.className='eval-save';
  page.append(status,main);
  host.replaceChildren(page);
  let raw=await data.read(EVAL_PATH);
  let db=parseEvaluations(raw);
  let revision=0, saved=0, generation=0, refreshId=0;
  let timer:ReturnType<typeof setTimeout>|undefined;
  let writing:Promise<void>|undefined;
  let controls:BoardControls|undefined;
  const newPages=new Map<string,string>();
  let closed=false;
  const error=(e:unknown)=>ctx.notify(e instanceof Error?e.message:'평가 내용을 확인하고 다시 시도하세요.');
  function run(job:Promise<unknown>) { void job.catch(error); }
  async function flush():Promise<void> {
    clearTimeout(timer);
    while (writing) await writing;
    if (revision===saved) return;
    const next=JSON.stringify(db),seq=revision;
    const pages=[...newPages].map(([path,text])=>({path,text,expected:null}));
    writing=data.commit('평가 현황판 편집',[...pages,{path:EVAL_PATH,expected:raw,text:next}]).then(()=>{
      for (const page of pages) newPages.delete(page.path);
      raw=next;
      saved=seq;
      if (saved===revision) status.replaceChildren();
    }).catch(async e=>{
      status.textContent='다른 변경 또는 저장 오류가 있어요. 원본과 편집본을 비교하세요. ';
      const recover=doc.createElement('button');
      recover.textContent='편집본 따로 저장';
      async function keepCopy() {
        const seq=revision;
        await data.commit('평가 편집본 복구',[{path:`MI/평가/복구-${crypto.randomUUID()}.json`,expected:null,text:JSON.stringify(db)}]);
        ctx.notify('MI/평가에 복구용 편집본을 저장했어요.');
        saved=seq;
        if (!closed && saved===revision) {
          newPages.clear();
          status.replaceChildren();
          await refresh();
        }
      }
      recover.onclick=()=>run(keepCopy());
      if (closed) await keepCopy();
      status.append(recover);
      throw e;
    }).finally(()=>{writing=undefined;});
    await writing;
  }
  function changed() {
    revision++;
    status.textContent='평가 변경 저장 대기 중';
    clearTimeout(timer);
    timer=setTimeout(()=>run(flush()),500);
  }
  async function refresh(force=true) {
    const mine=++refreshId;
    if (force) {
      await controls?.flush();
      await flush();
    }
    const latest=await data.read(EVAL_PATH);
    if (mine!==refreshId || revision!==saved || closed || (!force && latest===raw)) return;
    db=parseEvaluations(latest);
    raw=latest;
    await draw();
  }
  const reloadFile=()=>run(refresh());
  function download(id:number) {
    try {
      const board=evaluationApi(db,changed).evaluationBoard(id);
      const bytes=exportXlsx(board);
      const link=doc.createElement('a');
      link.download=board.evaluation.name.replace(/[<>:"/\\|?*]/g,'_')+'.xlsx';
      link.href=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
      page.append(link);
      link.click();
      link.remove();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    } catch (e) { error(e); }
  }
  async function draw() {
    const version=++generation;
    controls?.close();
    controls=undefined;
    page.querySelector('.eval-toast')?.remove();
    if (!data.plans.size && !db.evaluations.length) {
      emptyProduct(main,ctx,true);
      return;
    }
    const model=evaluationApi(db,changed);
    const api={...model,
      createEvaluation(input:Parameters<typeof model.createEvaluation>[0]) {
        const result=model.createEvaluation(input);
        const e=result.evaluation;
        if (result.created && e.page_path) {
          newPages.set(e.page_path,'---\nmi_eval_id: '+e.id+'\ntitle: '+JSON.stringify(e.name)+'\n---\n');
        }
        return result;
      },
      settings:()=>({mos_mapping:data.state('mos_mapping','')}),
      putSetting:(key:string,value:string)=>data.remember(key,value)};
    const view=bindEvaluation({host:page,api,registerContext,exportBoard:download,reloadFile,
      store:{get:(key,fallback)=>data.state(key,fallback),set:(key,value)=>run(data.remember(key,structuredClone(value)))},
      toast(message,options) {
        if (!options?.action) {ctx.notify(message);return;}
        page.querySelector('.eval-toast')?.remove();
        const toast=doc.createElement('div');
        toast.className='eval-toast';
        toast.setAttribute('role','status');
        const button=doc.createElement('button');
        const action=options.action;
        button.textContent=action.label;
        button.onclick=()=>{toast.remove();run(Promise.resolve().then(()=>action.run()));};
        toast.append(message,button);
        page.append(toast);
        placeUndo(toast);
        setTimeout(()=>toast.remove(),options.ms??8000);
      }});
    const article=doc.createElement('div');
    const id=Number(ref.split('?')[0]);
    const evaluation=db.evaluations.find(e=>e.id===id);
    if (!evaluation) {
      const openBoard=(key:number)=>run(flush().then(()=>ctx.open('evaluation',String(key))));
      main.replaceChildren(article);
      await view.renderEvaluations(article,{openBoard,onAdd:()=>run(view.openEvaluationWizard({onCreated:openBoard}))});
      return;
    }
    const head=doc.createElement('header');
    head.className='eval-title';
    const back=doc.createElement('button');
    back.textContent='‹ 평가 현황판';
    back.onclick=()=>run((async()=>{
      await controls?.flush();
      await flush();
      ctx.open('evaluation');
    })());
    const title=doc.createElement('h2');
    title.textContent=evaluation.name;
    head.append(back,title);
    main.replaceChildren(head,article);
    const linked=evaluation.page_path;
    let notePath:string|undefined;
    if (linked==='MI/평가/평가-'+id+'.md' || [...data.notes.values()].some(n=>n.path===linked)) {
      notePath=linked??undefined;
    } else if (linked && linked.split('/').every(part=>part!=='.' && part!=='..' && !/[\\:\x00-\x1f]/.test(part) && !!part)) {
      notePath='MI/보관/mi_planner/페이지/'+linked+'/index.md';
    }
    const content=notePath?(await data.read(notePath)??'').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/,''):'';
    const result=await view.renderEvaluationPage(article,{meta:{eval_id:id},ref,content},reloadFile);
    if (version===generation && !closed) controls=result;
    else result?.close();
  }
  page.addEventListener('keydown',event=>{
    if (event.isComposing||event.keyCode===229||event.defaultPrevented||!(event.ctrlKey||event.metaKey)||
        event.key.toLowerCase()!=='z'||(event.target as Element).closest('input,textarea,[contenteditable]')) return;
    event.preventDefault();
    event.stopPropagation();
    run((async()=>{
      await controls?.flush();
      await flush();
      for (const dialog of page.querySelectorAll('dialog[open]')) (dialog as HTMLDialogElement).close();
      if (event.shiftKey) await data.redo();
      else await data.undo();
    })());
  },true);
  const unsubscribe=data.subscribe(path=>{
    if (data.plans.size && main.querySelector('[data-empty-product]')) run(draw());
    if (path===EVAL_PATH&&!writing&&revision===saved) run(refresh(false));
  });
  await draw();
  return ()=>{
    closed=true;
    unsubscribe();
    controls?.close();
    run((async()=>{await controls?.flush();await flush();})());
  };
};
