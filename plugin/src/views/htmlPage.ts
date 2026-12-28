import { openingSource, registerFindEditor } from '../editor/findDocuments';
import type { Context } from '../contract';
import { sha256 } from '../core/hash';
import { separateFrontmatter } from '../core/markdown/serialize';
import { escapeHtml } from '../core/markdown/sanitize';

// MI_Planner f04aa8c web/js/htmlpage.js:5-111, app/html_page.py:10-39.
const policy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'";
const csp = (extra = '') => '<meta http-equiv="Content-Security-Policy" content="' + policy + extra + '">';
// Neutralise static resource hints before the browser's speculative loader sees them.
// CSP remains mandatory for dynamic assignments and navigation at runtime.
function offlineSource(source:string) {
  return source.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>|<[^>]+>/gi, tag=>{
    const start=tag.indexOf('>')+1;
    const head=tag.slice(0,start).replace(/\s(?:src|href|poster|action|data|srcset|ping)\s*=\s*(?:"(?:https?:)?\/\/[^"]*"|'(?:https?:)?\/\/[^']*'|(?:https?:)?\/\/[^\s>]+)/gi,'');
    if(/^<meta\s/i.test(head)&&/http-equiv\s*=\s*["']?refresh/i.test(head))return '';
    return head+tag.slice(start);
  });
}
// Opaque origins throw on storage access. Each document gets its own transient stores.
const memoryStorage = `<script>
for (const name of ['localStorage','sessionStorage']) {
  const data = Object.create(null);
  const storage = Object.create({
    get length(){return Object.keys(data).length},
    key(i){return Object.keys(data)[i] ?? null},
    getItem(k){return data[k] ?? null},
    setItem(k,v){data[k]=String(v)},
    removeItem(k){delete data[k]},
    clear(){for(const k of Object.keys(data))delete data[k]}
  });
  Object.defineProperty(window,name,{value:storage});
}
</script>`;

export function documentFrame(source: string, temporary = false) {
  // The outer frame keeps its own frame-src policy even when the inner document navigates itself.
  return csp('; frame-src about:') + '<style>body{margin:0}iframe{border:0;width:100%;height:100vh;display:block}</style>'
    + '<iframe title="HTML 본문" sandbox="allow-scripts" srcdoc="' + escapeHtml(csp() + (temporary ? memoryStorage : '') + offlineSource(source)) + '"></iframe>'
    + '<script>const child=document.querySelector("iframe").contentWindow;'
    + 'addEventListener("message",e=>{if(e.source===child)parent.postMessage(e.data,"*");'
    + 'else if(e.source===parent)child.postMessage(e.data,"*")})</script>';
}

export function htmlFrame(doc: Document, path: string, source: string, temporary = false) {
  const frame = doc.createElement('iframe');
  frame.title = path.split('/').pop() + ' (HTML 문서)';
  if (temporary) frame.dataset.htmlFile = '';
  frame.setAttribute('sandbox','allow-scripts');
  frame.srcdoc = documentFrame(source,temporary);
  return frame;
}

export async function mountHtml(host: HTMLElement, ctx:Context, path:string, id:string) {
  const doc = host.ownerDocument, win = doc.defaultView!;
  const original = await ctx.data.read(path);
  if (original === null) throw Error('HTML 노트를 찾을 수 없어요.');
  let bytes = original, {header,body} = separateFrontmatter(bytes);
  const shell = host.closest('.mi-note')!;
  const toolbar = shell.querySelector('.tb')!;
  const modes = shell.querySelector('.seg')!;
  const abort = new AbortController(), opts = {signal:abort.signal};
  const draft = 'html.draft.' + id, key = 'html.state.' + id;
  const previous = ctx.data.state<string|null>(draft,null);
  host.classList.add('mi-html');
  modes.replaceChildren();
  toolbar.querySelector('.meta')?.remove();
  toolbar.querySelectorAll('[data-html]').forEach(el=>el.remove());
  const control = (where:Element, label:string, fn:()=>void) => {
    const el = doc.createElement('button');
    el.className='chip'; el.type='button'; el.dataset.html=label; el.textContent=label;
    el.addEventListener('click',fn,opts); where.append(el); return el;
  };
  const status = doc.createElement('span');
  status.className='meta'; status.dataset.html='status'; toolbar.prepend(status);
  const source = doc.createElement('textarea');
  source.setAttribute('aria-label','HTML 원본'); source.spellcheck=false; source.value=previous ?? body;
  let editing=false, frame:HTMLIFrameElement|undefined, saving:Promise<boolean>|undefined;
  let height = ctx.data.state<string>('mi.htmlFrameSize','fit');
  const fail = (e:unknown)=>ctx.notify(e instanceof Error ? e.message : 'HTML을 저장하지 못했어요.');
  const undo:string[]=[], redo:string[]=[];
  let last=source.value;
  source.oninput=()=>{if(last!==source.value){undo.push(last);redo.length=0;last=source.value;}};
  // Obsidian consumes the save shortcut before textarea bubble listeners.
  win.addEventListener('keydown', e=>{
    if(e.target!==source||e.isComposing||!(e.ctrlKey||e.metaKey)||e.key.toLowerCase()!=='s')return;
    e.preventDefault();e.stopPropagation();void save();
  },{...opts,capture:true});
  source.onkeydown=e=>{
    if(e.isComposing || !(e.ctrlKey||e.metaKey))return;
    const k=e.key.toLowerCase();
    if(k!=='z')return;
    e.preventDefault();e.stopPropagation();
    const value=(e.shiftKey ? redo : undo).pop();
    if(value!==undefined){(e.shiftKey ? undo : redo).push(source.value);source.value=last=value;}
  };
  function save():Promise<boolean>{
    if(saving)return saving;
    const text=header+source.value;
    source.readOnly=true;
    saving=(async()=>{
      if(text!==bytes){
        await ctx.data.commit('HTML 원본 편집',[{path,text,expected:sha256(bytes)}]);
        bytes=text;body=source.value;
      }
      if(ctx.data.state(draft,null)!==null)await ctx.data.remember(draft,null);
      status.textContent='저장됨';return true;
    })().catch(e=>{fail(e);status.textContent='충돌 · 원본 유지';return false;})
      .finally(()=>{source.readOnly=false;saving=undefined;});
    return saving;
  }
  const view=control(modes,'보기',()=>{if(editing)void save().then(ok=>{if(ok)paint(false);});});
  const edit=control(modes,'원본',()=>paint(true));
  const fit=control(toolbar,'화면에 맞춤',()=>resize('fit'));
  const tall=control(toolbar,'길게',()=>resize('tall'));
  const reload=control(toolbar,'새로고침',()=>void refresh().catch(fail));
  const store=control(toolbar,'저장',()=>void save());
  function resize(value:string){
    height=value; applyHeight();
    void ctx.data.remember('mi.htmlFrameSize',value).catch(fail);
  }
  function applyHeight(){
    fit.setAttribute('aria-pressed',String(height!=='tall'));
    tall.setAttribute('aria-pressed',String(height==='tall'));
    if(frame)frame.dataset.size=height;
  }
  async function refresh(){
    const latest=await ctx.data.read(path);
    if(latest===null)throw Error('HTML 노트를 찾을 수 없어요.');
    if(editing||abort.signal.aborted)return;
    if(bytes!==latest){
      bytes=latest;({header,body}=separateFrontmatter(bytes));source.value=last=body;
      undo.length=redo.length=0;
    }
    paint(false);
  }
  function paint(raw:boolean){
    if(abort.signal.aborted)return;
    editing=raw;frame=undefined;host.replaceChildren();
    edit.classList.toggle('on',raw);view.classList.toggle('on',!raw);
    edit.setAttribute('aria-pressed',String(raw));
    view.setAttribute('aria-pressed',String(!raw));
    fit.hidden=tall.hidden=reload.hidden=raw; store.hidden=!raw;
    status.textContent=raw?'Ctrl+S 저장':'격리 실행';
    if(raw){host.append(source);source.focus();return;}
    if(!body.trim()){
      host.append('아직 내용이 없는 HTML 페이지예요. 원본을 열어 내용을 입력하세요. ');
      control(host,'다시 확인',()=>void refresh().catch(fail));return;
    }
    const urls=[...new Set(body.match(/(?:https?:|wss?:)?\/\/[^\s"'<>\x60)]+/gi))];
    if(urls.length){
      const warn=doc.createElement('details'),label=doc.createElement('summary');
      label.textContent='외부 요청 '+urls.length+'건 감지 · 모두 차단됩니다';warn.append(label);
      for(const url of urls){const row=doc.createElement('div');row.textContent=url;warn.append(row);}
      host.append(warn);
    }
    frame=htmlFrame(doc,path,body);applyHeight();host.append(frame);
  }
  win.addEventListener('message', async e=>{
    const sender=frame?.contentWindow, msg=e.data;
    if(!sender||e.source!==sender||!msg||!['state-get','state-set'].includes(msg.miPlanner)) return;
    const reply=(data:object)=>{if(sender===frame?.contentWindow)sender.postMessage({miPlanner:'reply',id:msg.id,...data},'*');};
    try{
      if(msg.miPlanner==='state-set'){
        if(!msg.state||typeof msg.state!=='object'||Array.isArray(msg.state))throw Error('JSON 객체가 필요합니다.');
        const json=JSON.stringify(msg.state);
        if(new TextEncoder().encode(json).length>1000000)throw Error('상태는 최대 1MB입니다.');
        await ctx.data.remember(key,JSON.parse(json));
      }
      reply({state:ctx.data.state(key,{})});
    }catch(e){reply({error:e instanceof Error?e.message:'상태 오류'});}
  },opts);
  const sourceBody = () => !editing || source.value === body.replace(/\r\n?/g,'\n') ? body : source.value;
  registerFindEditor(ctx.data,{
    root:host,path,flush:save,text:()=>header+sourceBody(),
    async replace(){ throw Error('HTML 원본에서 직접 수정하세요.'); },
    range:()=>null,
    reveal(hit) {
      if (!editing) paint(true);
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
  paint(previous!==null || openingSource.has(path));
  const unsubscribe=ctx.data.subscribe(p=>{if(p===path&&!editing)void refresh().catch(fail);});
  return {save,dispose(){
    abort.abort();unsubscribe();frame?.remove();frame=undefined;
    if(source.value!==body)void ctx.data.remember(draft,source.value).catch(fail);
  }};
}
