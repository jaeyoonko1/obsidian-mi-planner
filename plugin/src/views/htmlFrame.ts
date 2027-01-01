import { escapeHtml } from '../core/markdown/sanitize';
import { htmlQuota, type Values } from '../data/html';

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

const keys = `
let full=false;
addEventListener("message",e=>{
  if(e.source===parent&&e.data?.miPlanner==="screen"){
    full=e.data.full;
    if(window.parent!==window.top)e.stopImmediatePropagation();
  }
});
addEventListener("keydown",e=>{
  if(!e.isTrusted||e.isComposing||e.keyCode===229)return;
  let action;
  if(e.altKey){
    if(e.ctrlKey||e.metaKey||e.shiftKey)return;
    if(e.key==="ArrowLeft")action="html-back";
    if(e.key==="ArrowRight")action="html-forward";
  }else if(!e.ctrlKey&&!e.metaKey&&!e.shiftKey){
    if(e.key==="F11")action="fullscreen";
    if(e.key==="Escape"){
      if(!full){parent.postMessage({miPlanner:"exit"},"*");return}
      action="exit";
    }
  }else if(e.ctrlKey!==e.metaKey){
    if(!e.shiftKey&&(e.code==="KeyK"||e.key.toLowerCase()==="k"))action="palette";
    if(!e.shiftKey&&e.ctrlKey&&e.code==="Space")action="palette-space";
    if(e.ctrlKey&&!e.shiftKey&&(e.code==="Digit0"||e.code==="Numpad0"))action="zoom-reset";
    if(e.ctrlKey&&e.key==="Tab")action=e.shiftKey?"previous":"next";
  }
  if(!action)return;
  e.preventDefault();e.stopImmediatePropagation();
  if(!e.repeat)parent.postMessage({miPlanner:action},"*");
},true);
let turned=0,turnedAt=0;
addEventListener("wheel",e=>{
  if(!e.isTrusted||!e.ctrlKey||e.altKey||e.shiftKey||e.defaultPrevented)return;
  e.preventDefault();
  const d=e.deltaY*(e.deltaMode===1?33:e.deltaMode===2?100:1);
  if(e.timeStamp-turnedAt>300||d*turned<0)turned=0;
  turnedAt=e.timeStamp;turned+=d;
  if(Math.abs(turned)<60)return;
  parent.postMessage({miPlanner:"zoom",step:turned<0?1:-1},"*");turned=0;
},{passive:false});`;

function bootstrap(values:Values) {
  // Parse quoted JSON so "__proto__" remains an ordinary storage key.
  const seed = JSON.stringify(JSON.stringify(values)).replace(/</g,'\\u003c')
    .replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
  return '<script>(()=>{' + keys + `
  for(const name of ["localStorage","sessionStorage"]){
    const local=name==="localStorage";
    const data=Object.assign(Object.create(null),local?JSON.parse(${seed}):{});
    let size=Object.keys(data).reduce((n,k)=>n+k.length+data[k].length,0);
    const changed=()=>{if(local)parent.postMessage({miPlanner:"storage",values:data},"*")};
    const api={
      get length(){return Object.keys(data).length},
      key(i){return Object.keys(data)[i>>>0]??null},
      getItem(k){return data[String(k)]??null},
      setItem(k,v){
        k=String(k);v=String(v);
        if(data[k]===v)return;
        const next=size+v.length+(k in data?-data[k].length:k.length);
        if(next>${htmlQuota})throw new DOMException("Storage is full","QuotaExceededError");
        data[k]=v;size=next;changed();
      },
      removeItem(k){
        k=String(k);if(!(k in data))return;
        size-=k.length+data[k].length;delete data[k];changed();
      },
      clear(){if(!Object.keys(data).length)return;for(const k in data)delete data[k];size=0;changed()}
    };
    const storage=new Proxy(data,{
      get:(target,k)=>Object.hasOwn(api,k)?api[k]:target[k],
      has:(target,k)=>Object.hasOwn(api,k)||k in target,
      set(target,k,v){api.setItem(k,v);return true},
      deleteProperty(target,k){api.removeItem(k);return true},
      defineProperty(target,k,d){if(!d.configurable||!("value" in d))return false;api.setItem(k,d.value);return true}
    });
    Object.defineProperty(window,name,{value:storage});
  }
  })();</script>`;
}

export function documentFrame(source:string, values:Values|boolean = {}) {
  // The outer CSP still governs navigation after an inner document replaces itself.
  const inner = csp() + bootstrap(typeof values==='boolean'?{}:values) + offlineSource(source);
  return csp('; frame-src about:') + '<style>html,body,iframe{margin:0;border:0;width:100%;height:100%;display:block;overflow:hidden}</style>'
    + '<iframe title="HTML 본문" sandbox="allow-scripts" srcdoc="' + escapeHtml(inner) + '"></iframe>'
    + '<script>' + keys + `
      const child=document.querySelector("iframe").contentWindow;
      const allowed=new Set(["storage","state-get","state-set","fullscreen","exit","palette","palette-space","html-back","html-forward","next","previous","zoom","zoom-reset"]);
      let start=0,count=0,latest,timer;
      function sendLatest(){
        if(latest)parent.postMessage(latest,"*");
        latest=timer=undefined;
      }
      addEventListener("pagehide",sendLatest);
      addEventListener("message",e=>{
        if(e.source===parent){
          if(e.data?.miPlanner==="focus")child.focus();
          else child.postMessage(e.data,"*");
          return;
        }
        if(e.source!==child||!allowed.has(e.data?.miPlanner))return;
        const now=performance.now();
        if(now-start>=300){start=now;count=0;clearTimeout(timer);sendLatest()}
        if(++count<=24)parent.postMessage(e.data,"*");
        else if(e.data.miPlanner==="storage"){
          latest=e.data;
          timer??=setTimeout(sendLatest,300-(now-start));
        }
      });</script>`;
}

export function htmlFrame(doc:Document,path:string,source:string,values:Values|boolean={}) {
  const frame = doc.createElement('iframe');
  frame.title = path.split('/').pop() + ' (HTML 문서)';
  if (/\.html?$/i.test(path)) frame.dataset.htmlFile = '';
  frame.setAttribute('sandbox','allow-scripts');
  frame.srcdoc = documentFrame(source,values);
  return frame;
}

export function ownFrame(frame:HTMLIFrameElement|undefined,event:MessageEvent) {
  return !!frame?.contentWindow && event.source === frame.contentWindow;
}
