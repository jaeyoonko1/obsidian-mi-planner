import { keyboard, guardFieldHistory } from '../contract';
import { replay } from '../ui/undoToast';
import { fieldDraft } from '../data/plans';
import { bodyShortcut } from '../editor/keys';
import { unopenedInput } from '../editor/newNoteFocus';
import { emptyProduct } from '../import/importModal';
import { placeUndo } from '../ui/noticeLayout';
import { Menu } from 'obsidian';
import { closeWithMotion, openWithMotion } from '../ui/motion';
import type { Context, Render } from '../contract';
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
    if (keyboard(e,root)!=='nothing' && (e.key==='ContextMenu'||e.key==='F10'&&e.shiftKey)) open(e);
  });
}

/** A broken file keeps its bytes. The page says so and opens by itself once the file is readable again. */
function unreadable(host:HTMLElement,ctx:Context,ref:string,main:HTMLElement) {
  main.innerHTML='<div class="empty mi-empty-action" role="alert"><span>평가 파일을 읽지 못했어요. 파일은 그대로 두었어요.<br>'+EVAL_PATH+
    '</span><div data-choices><button type="button" class="btn pri">이전 글 보기</button></div></div>';
  main.querySelector('button')!.onclick=()=>ctx.action('history',EVAL_PATH);
  let gone=false, cleanup:Awaited<ReturnType<Render>>;
  const unsubscribe=ctx.data.subscribe(path=>{
    if (path!==EVAL_PATH) return;
    unsubscribe();
    void Promise.resolve(renderEvaluation(host,ctx,ref)).then(next=>{ if (gone) next?.(); else cleanup=next; });
  });
  return ()=>{ gone=true; unsubscribe(); cleanup?.(); };
}

export const renderEvaluation:Render = async (host,ctx,ref) => {
  const {data}=ctx;
  const doc=host.ownerDocument;
  const page=doc.createElement('div');
  page.className='mi-eval mi-eval-page';
  page.tabIndex=-1;
  const main=doc.createElement('div');
  const status=doc.createElement('div');
  status.setAttribute('role','status');
  status.className='eval-save';
  page.append(status,main);
  host.replaceChildren(page);
  let raw=await data.read(EVAL_PATH);
  let db:ReturnType<typeof parseEvaluations>;
  try { db=parseEvaluations(raw); } catch { return unreadable(host,ctx,ref,main); }
  async function keepCopy(text:string) {
    parseEvaluations(text);
    const path=`MI/평가/복구-${crypto.randomUUID()}.json`;
    await data.commit('평가 편집본 복구',[{path,expected:null,text}]);
    if (await data.read(path)!==text) throw Error('복구용 편집본을 확인하지 못했어요. 다시 저장하세요.');
    ctx.notify('MI/평가에 복구용 편집본을 저장했어요.');
  }
  const checkpoint=()=>fieldDraft(doc,ctx,EVAL_PATH,'evaluation','board',raw??'');
  const draft=checkpoint();
  if (draft.prior && draft.prior.text!==raw) {
    const recovered=draft.prior.text;
    const button=doc.createElement('button');
    button.textContent='평가 초안 따로 저장';
    button.onclick=()=>run(keepCopy(recovered).then(()=>{ draft.drop(); button.remove(); }));
    page.prepend(button);
  } else draft.drop();
  let pending:ReturnType<typeof fieldDraft>|undefined;
  let revision=0, saved=0, generation=0, refreshId=0;
  let timer:ReturnType<typeof setTimeout>|undefined;
  let writing:Promise<void>|undefined;
  let controls:BoardControls|undefined;
  const newPages=new Map<string,string>();
  let closed=false;
  const error=(e:unknown)=>ctx.notify(e instanceof Error?e.message:'평가 내용을 확인하고 다시 시도하세요.');
  function run(job:Promise<unknown>) { void job.catch(error); }
  // Serializing a large board takes longer than a frame, so show the change first.
  // flush() runs this at once when the frame has not come, as in a hidden window.
  const win=doc.defaultView!;
  let draftFrame=0;
  let draftTimer:ReturnType<typeof setTimeout>|undefined;
  function saveDraft() {
    if (!draftFrame) return;
    win.cancelAnimationFrame(draftFrame);
    clearTimeout(draftTimer);
    draftFrame=0;
    pending ??= checkpoint();
    pending.update(JSON.stringify(db));
  }
  async function flush():Promise<void> {
    clearTimeout(timer);
    saveDraft();
    while (writing) await writing;
    if (revision===saved) return;
    const next=JSON.stringify(db),seq=revision;
    const pages=[...newPages].map(([path,text])=>({path,text,expected:null}));
    writing=data.commit('평가 현황판 편집',[...pages,{path:EVAL_PATH,expected:raw,text:next}]).then(async()=>{
      if (await data.read(EVAL_PATH)!==next) throw Error('평가 저장을 확인하지 못했어요. 편집본을 확인하세요.');
      for (const page of pages) newPages.delete(page.path);
      raw=next;
      saved=seq;
      if (saved===revision) { pending?.drop(); pending=undefined; status.replaceChildren(); }
    }).catch(async e=>{
      status.textContent='다른 변경 또는 저장 오류가 있어요. 원본과 편집본을 비교하세요. ';
      const recover=doc.createElement('button');
      recover.textContent='편집본 따로 저장';
      async function recoverCurrent() {
        const seq=revision;
        await keepCopy(JSON.stringify(db));
        saved=seq;
        if (saved===revision) { pending?.drop(); pending=undefined; }
        if (!closed && saved===revision) {
          newPages.clear();
          status.replaceChildren();
          await refresh();
        }
      }
      recover.onclick=()=>run(recoverCurrent());
      if (closed) await recoverCurrent();
      status.append(recover);
      throw e;
    }).finally(()=>{writing=undefined;});
    await writing;
  }
  function changed() {
    revision++;
    draftFrame ||= win.requestAnimationFrame(()=>{ draftTimer=setTimeout(saveDraft); });
    status.textContent='저장 안 됨 · 평가 변경 저장 대기 중';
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
  /** A redraw removes the focused cell. Without the focus, the next Ctrl+Z would reach nothing. */
  async function draw() {
    const active=page.contains(doc.activeElement)?doc.activeElement!:null;
    const id=active?.closest<HTMLElement>('[data-id]')?.dataset.id;
    await redraw();
    if (!active || closed || doc.activeElement && doc.activeElement!==doc.body) return;
    const cell=id && page.querySelector<HTMLElement>(':is(td,li)[data-id="'+CSS.escape(id)+'"]');
    (cell||page).focus({preventScroll:true});
  }
  async function redraw() {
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
        button.onclick=()=>{
          if (closed || !toast.getClientRects().length || version!==generation) return;
          toast.remove();
          run(Promise.resolve(action.run()));
        };
        toast.append(message,button);
        page.append(toast);
        placeUndo(toast);
        setTimeout(()=>toast.remove(),options.ms??8000);
      }});
    const article=doc.createElement('div');
    const id=Number(ref.split('?')[0]);
    const evaluation=db.evaluations.find(e=>e.id===id);
    if (!evaluation) {
      // Undoing a new evaluation frees its number. The next one can then belong to the page already open here.
      const openBoard=(key:number)=>run(flush().then(()=>key===id?draw():ctx.open('evaluation',String(key))));
      main.replaceChildren(article);
      const onAdd=()=>run(view.openEvaluationWizard({onCreated:openBoard}));
      await view.renderEvaluations(article,{openBoard,onAdd});
      const empty=article.querySelector('.eval-list .estate');
      if (empty && !db.evaluations.length) {
        const add=doc.createElement('button');
        add.type='button';
        add.className='btn pri';
        add.textContent='평가 만들기';
        add.addEventListener('click',onAdd);
        empty.append(add);
      }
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
  function history(redo:boolean) {
    run((async()=>{
      await controls?.flush();
      await flush();
      if (!closed) await replay(ctx,page,EVAL_PATH,redo,'평가 현황판 편집');
    })());
  }
  // Quitting must not drop a field that is still being typed in.
  const leave=async()=>{ await controls?.flush(); await flush(); };
  unopenedInput.add(leave);
  guardFieldHistory(page);
  page.addEventListener('keydown',event=>{
    const action=bodyShortcut(event);
    if (keyboard(event,page)!=='list' || (action!=='undo' && action!=='redo')) return;
    event.preventDefault();
    event.stopPropagation();
    history(action==='redo');
  },true);
  // Choosing a stage redraws its button, so the next Ctrl+Z comes through the host without a focus in this page.
  page.addEventListener('mi-history',event=>history((event as CustomEvent<boolean>).detail));
  const unsubscribe=data.subscribe(path=>{
    if (data.plans.size && main.querySelector('[data-empty-product]')) run(draw());
    if (path===EVAL_PATH&&!writing&&revision===saved) run(refresh(false));
  });
  await draw();
  return ()=>{
    closed=true;
    saveDraft();
    unsubscribe();
    controls?.close();
    draft.retire();
    run(leave().finally(()=>{ unopenedInput.delete(leave); pending?.retire(); }));
  };
};
