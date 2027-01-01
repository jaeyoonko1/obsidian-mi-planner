import { openingSource, registerFindEditor } from '../editor/findDocuments';
import type { Context } from '../contract';
import { sha256 } from '../core/hash';
import { separateFrontmatter } from '../core/markdown/serialize';
import { decodeHtml, encodeBody } from '../data/html';
import { htmlFrame, ownFrame } from './htmlFrame';
export { documentFrame, htmlFrame } from './htmlFrame';

type Action = 'edit'|'reload';
type Draft = {value:string; expected:string};
const historyLimit = 2_000_000;
const commands = new WeakMap<Element,(action:Action)=>void>();
const pending = new WeakMap<Element,{path:string;action:Action}>();

export function htmlCommand(content:Element,path:string,action:Action) {
  const run = commands.get(content);
  if (run) run(action);
  else pending.set(content,{path,action});
}

export async function mountHtml(host:HTMLElement,ctx:Context,path:string,id?:string,file?:{path:string}) {
  const doc = host.ownerDocument, win = doc.defaultView!;
  const content = host.closest('.view-content') ?? host;
  const data = ctx.data;
  const current = () => file?.path ?? path;
  const identity = () => id ?? current();
  const draftKey = () => 'html.draft.' + identity();
  const read = async () => {
    const decoded = decodeHtml(await data.readHtml(current()));
    // The store compares and keeps a BOM itself.
    const text = decoded.text.replace(/^\ufeff/,'');
    return {...decoded,text,...(id ? separateFrontmatter(text) : {header:'',body:text})};
  };
  let {text,header,body,readOnly} = await read();
  let values = await data.html.get(identity());
  if ((host.closest('.view-content') ?? host)!==content) return ()=>{};
  const previous = data.state<Draft|string|null>(draftKey(),null);
  const abort = new AbortController(), opts = {signal:abort.signal};
  const source = doc.createElement('textarea');
  source.setAttribute('aria-label','HTML 원문');
  source.spellcheck = false;
  const normalized = () => body.replace(/\r\n?/g,'\n');
  source.value = readOnly ? body : typeof previous==='string' ? previous : previous?.value ?? body;
  let expected = previous && typeof previous==='object' ? previous.expected : sha256(text);
  let editing=false, warned=false, frame:HTMLIFrameElement|undefined, saving:Promise<boolean>|undefined;
  let generation=0;
  const fail = (e:unknown)=>ctx.notify(e instanceof Error ? e.message : 'HTML을 열지 못했어요. 다시 시도하세요.');
  const bar = doc.createElement('div');
  bar.className = 'tb';
  bar.innerHTML = '<span class="meta" data-html="status" role="status"></span>'+
    '<button class="chip" type="button" data-html="저장">저장</button><button class="chip" type="button" data-html="완료">완료</button>';
  const status = bar.querySelector('span')!;
  const [store,done] = bar.querySelectorAll('button');
  const undo:string[]=[], redo:string[]=[];
  let last=source.value, historyChars=0;
  function remember(stack:string[], value:string) {
    stack.push(value);
    historyChars+=value.length;
    const other=stack===undo ? redo : undo;
    // Keep the inverse of the latest edit, even for a file larger than the budget.
    while(historyChars>historyLimit && undo.length+redo.length>1) {
      const oldest=other.length ? other : stack;
      historyChars-=oldest.shift()!.length;
    }
  }
  source.oninput=()=>{
    if(last===source.value)return;
    for(const value of redo)historyChars-=value.length;
    redo.length=0;
    remember(undo,last);
    last=source.value;
    status.textContent='';
    keepSoon();
  };
  const dirty = () => !readOnly && source.value!==normalized();
  const sourceBody = () => dirty() ? encodeBody(source.value,body,header) : body;

  // The text is only saved on request, so a crash must find it in the draft.
  let keeping:number|undefined;
  function keepSoon() {
    win.clearTimeout(keeping);
    keeping=win.setTimeout(()=>void (async()=>{ await saving; if (!abort.signal.aborted) await keepDraft(); })().catch(fail),2000);
  }
  let kept = previous;
  async function keepDraft() {
    if (dirty()) await data.remember(draftKey(),kept={value:source.value,expected});
    // Another pane's draft is not ours to clear.
    else if (kept!==null) {
      const saved = data.state<Draft|string|null>(draftKey(),null);
      if (saved === kept || (saved && typeof saved === 'object' && typeof kept === 'object' &&
          Object.keys(saved).length === 2 && saved.value === kept.value && saved.expected === kept.expected)) {
        await data.remember(draftKey(),null);
        kept = null;
      }
    }
  }

  function save():Promise<boolean> {
    if (saving) return saving;
    if (readOnly) return Promise.resolve(true);
    const next = sourceBody(), target = current();
    saving = (async()=>{
      if (next!==body) {
        const updated = header+next;
        await data.commit('HTML 원문 편집',[{path:target,text:updated,expected}]);
        text=updated; body=next; expected=sha256(text);
      }
      // Typing goes on during a save. That text stays a draft until the next one.
      await keepDraft();
      status.textContent=dirty()?'':'저장됨';
      return !dirty();
    })().catch(e=>{fail(e);status.textContent='충돌 · 원본 유지';return false;})
      .finally(()=>{saving=undefined;});
    return saving;
  }
  store.onclick=()=>void save();
  done.onclick=()=>void save().then(ok=>{if(ok)void refresh(true).catch(fail);});

  function edit() {
    if (abort.signal.aborted) return;
    if (!editing) {
      generation++;
      editing=true;
      frame=undefined;
      host.replaceChildren(bar,source);
      source.readOnly=store.disabled=readOnly;
      status.textContent=readOnly?'UTF-8이 아니라서 수정할 수 없어요.':expected!==sha256(text)?'충돌 · 원본 유지':'';
    }
    source.focus();
  }

  function show() {
    if (abort.signal.aborted) return;
    editing=false;
    if (!warned) {
      const count=new Set(body.match(/(?:https?:|wss?:)?\/\/[^\s"'<>\x60)]+/gi)).size;
      if(count){ctx.notify('외부 요청 '+count+'건을 막았어요.');warned=true;}
    }
    frame=htmlFrame(doc,current(),body,values);
    host.replaceChildren(frame);
  }

  async function refresh(force=false) {
    if (abort.signal.aborted || (editing && (!force || dirty()))) {
      if (force && dirty()) ctx.notify('수정한 내용이 있어요. 저장한 뒤 다시 시도하세요.');
      return;
    }
    const request=++generation;
    const latest=await read();
    if (request!==generation || abort.signal.aborted || (!force&&latest.text===text)) return;
    const seed=await data.html.get(identity());
    if (request!==generation || abort.signal.aborted || dirty()) return;
    values=seed;
    if(latest.text!==text) {
      ({text,header,body,readOnly}=latest);
      expected=sha256(text);
      source.value=body;last=source.value;
      undo.length=redo.length=historyChars=0;
    }
    show();
  }

  let full=false;
  const toggle=async(exit=false)=>{
    if(doc.fullscreenElement===host) await doc.exitFullscreen();
    else if(!exit && !doc.fullscreenElement)await host.requestFullscreen();
  };
  doc.addEventListener('fullscreenchange',()=>{
    frame?.contentWindow?.postMessage({miPlanner:'screen',full:doc.fullscreenElement===host},'*');
    if(doc.fullscreenElement===host)full=true;
    else if(full){
      full=false;
      if(editing)source.focus();
      else {frame?.focus();frame?.contentWindow?.postMessage({miPlanner:'focus'},'*');}
    }
  },opts);
  win.addEventListener('keydown',e=>{
    // Obsidian marks Ctrl+S as handled before this listener runs.
    if(e.isComposing||e.keyCode===229||(e.defaultPrevented&&e.target!==source))return;
    if(!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey &&
        (e.key==='F11' && ctx.activeHtml(host) || e.key==='Escape' && doc.fullscreenElement===host)) {
      e.preventDefault(); e.stopImmediatePropagation();
      if(!e.repeat)void toggle(e.key==='Escape').catch(fail);
      return;
    }
    if(e.target!==source||!(e.ctrlKey||e.metaKey)||e.altKey||readOnly)return;
    const k=e.key.toLowerCase();
    if(!['s','z','y'].includes(k))return;
    e.preventDefault();e.stopImmediatePropagation();
    if(k==='s'){void save();return;}
    const forward=k==='y'||e.shiftKey;
    const value=(forward ? redo : undo).pop();
    if(value!==undefined){
      historyChars-=value.length;
      remember(forward ? undo : redo,source.value);
      source.value=last=value;
      status.textContent='';
      keepSoon();
    }
  },{...opts,capture:true});

  let since=0, count=0, writing=false, lastWrite=-Infinity;
  win.addEventListener('message',async e=>{
    if(!ownFrame(frame,e))return;
    const sender=frame!.contentWindow!, msg=e.data;
    if(!msg||typeof msg.miPlanner!=='string')return;
    if(msg.miPlanner==='storage'){data.html.set(identity(),msg.values);return;}
    const now=win.performance.now();
    if(now-since>=300){since=now;count=0;}
    if(++count>12)return;
    if(msg.miPlanner==='zoom'){
      if((msg.step===1||msg.step===-1)&&ctx.activeHtml(host))ctx.action('zoom',String(msg.step));
      return;
    }
    if(['fullscreen','exit','palette','palette-space','html-back','html-forward','next','previous','zoom-reset'].includes(msg.miPlanner)){
      if(!ctx.activeHtml(host)||doc.activeElement!==frame)return;
      if(msg.miPlanner!=='exit'&&!win.navigator.userActivation.isActive)return;
      if(msg.miPlanner==='palette'||msg.miPlanner==='palette-space')ctx.action('palette',msg.miPlanner==='palette'?'html-key':undefined);
      else if(['zoom-reset','html-back','html-forward'].includes(msg.miPlanner))ctx.action(msg.miPlanner);
      else if(msg.miPlanner==='next'||msg.miPlanner==='previous')ctx.htmlTab(msg.miPlanner==='previous');
      else void toggle(msg.miPlanner==='exit').catch(fail);
      return;
    }
    if(!['state-get','state-set'].includes(msg.miPlanner)||writing)return;
    if(msg.id!=null&&typeof msg.id!=='number'&&(typeof msg.id!=='string'||msg.id.length>1024))return;
    const key='html.state.'+identity();
    const reply=(result:object)=>{if(sender===frame?.contentWindow)sender.postMessage({miPlanner:'reply',id:msg.id,...result},'*');};
    try{
      if(msg.miPlanner==='state-set'){
        if(!msg.state||typeof msg.state!=='object'||Array.isArray(msg.state))throw Error('JSON 객체가 필요해요.');
        // Reject cyclic or shared graphs before stringify can expand them exponentially.
        const seen=new WeakSet<object>();
        const json=JSON.stringify(msg.state,(_key,value)=>{
          if(value && typeof value==='object'){
            if(seen.has(value))throw Error('JSON 객체가 필요해요.');
            seen.add(value);
          }
          return value;
        });
        if(!json?.startsWith('{')||new TextEncoder().encode(json).length>1000000)throw Error('상태는 최대 1MB예요.');
        if(now-lastWrite<300)return;
        lastWrite=now;
        writing=true;
        await data.remember(key,JSON.parse(json));
      }
      reply({state:data.state(key,{})});
    }catch(e){reply({error:e instanceof Error?e.message:'상태 오류'});}
    finally{writing=false;}
  },opts);

  if(id)registerFindEditor(data,{
    root:host,path,flush:async()=>!dirty(),text:()=>header+sourceBody(),
    async replace(){ throw Error('HTML 원문에서 직접 수정하세요.'); },
    range:()=>null,
    reveal(hit) {
      edit();
      const prefix = sourceBody().slice(0,hit.from-header.length).replace(/\r\n?/g,'\n');
      const start = prefix.length;
      source.setSelectionRange(start,start+hit.end-hit.start);
      source.scrollTop = Math.max(0,(prefix.split('\n').length-2)*parseFloat(win.getComputedStyle(source).lineHeight));
    },
    bookmark() {
      const bounds = [source.selectionStart,source.selectionEnd,source.selectionDirection] as const;
      return () => { source.focus({preventScroll:true}); source.setSelectionRange(...bounds); };
    },
  },abort.signal);
  host.classList.add('mi-html');
  const command=pending.get(content);
  pending.delete(content);
  const run=(action:Action)=>action==='edit'?edit():void refresh(true).catch(fail);
  commands.set(content,run);
  if(previous!==null || openingSource.has(path) || (command?.path===path&&command.action==='edit'))edit();
  else show();
  const unsubscribe=data.subscribe(p=>{
    // A page moved to the trash closes its own tab. Undo and redo do that too.
    if(p===current()&&!editing)void refresh().catch(e=>{if((e as Error)?.name!=='NotFoundError')fail(e);});
  });
  const flush=()=>void data.html.flush(identity());
  win.addEventListener('pagehide',flush,opts);
  win.addEventListener('beforeunload',flush,opts);
  return ()=>{
    if(commands.get(content)===run)commands.delete(content);
    abort.abort();unsubscribe();frame?.remove();frame=undefined;
    flush();
    const keep=()=>{
      void keepDraft().catch(fail);
    };
    if(saving)void saving.then(keep);else keep();
  };
}
