import { selectField } from './selection';
import { pushScope } from '../util/keyScope';
import { closeWithMotion, openWithMotion } from '../ui/motion';
import { clearFlash, flash } from '../ui/flash';
import { miNotice } from '../ui/notice';
import { M, play } from '../ui/spring';
import { Scope, type Plugin } from 'obsidian';
import type { Context } from '../contract';
import { sha256 } from '../core/hash';
import { replaceBody, type BodyHit } from '../core/markdown/bodyFind';
import { esc, icon, drawIcons, noteGlyph } from '../util/dom';
import { drawNoteIcons, watchNoteIcons } from '../ui/icons';
import { groupPage } from '../views/palette';
import { isFindKey, searchKey } from './keys';
import { BodySearch, editorsFor, openingSource, saveReplacement, stale, undoReplacements,
  type FindEditor, type HitGroup, type Replacement } from './findDocuments';

type Result = {group: HitGroup; hit: BodyHit};
type Change = Replacement & {hits: BodyHit[]; excluded: number};
// A notice may outlive its bar. Keep only the session's replacements, never a closed editor.
class ReplacementHistory {
  private stack:Change[][] = [];
  private notice?:ReturnType<typeof miNotice>;
  readonly listeners = new Set<(result?:string)=>void>();
  busy = false;
  saving = false;
  constructor(private ctx:Context) {}
  get latest() { return this.stack.at(-1); }
  dismiss() { this.notice?.hide(); this.notice=undefined; }
  add(changes:Change[],count:number) {
    this.dismiss();
    this.stack.push(changes);
    const fragment = document.createDocumentFragment();
    const body = fragment.createDiv({cls:'mi-undo-toast'});
    body.createSpan({text:'노트 '+changes.length+'개에서 '+count+'곳을 바꿨어요.'});
    const button = body.createEl('button',{text:'모두 되돌리기',attr:{type:'button'}});
    this.notice = miNotice(fragment,0);
    button.addEventListener('click',event=>{
      event.stopPropagation();
      if (this.latest===changes) void this.reverse();
    });
    this.listeners.forEach(update=>update());
  }
  restored(batch:Change[],id:string) {
    const index=batch.findIndex(c=>c.id===id);
    if (index<0) return;
    if (batch===this.latest) this.dismiss();
    batch.splice(index,1);
    if (!batch.length) this.stack.splice(this.stack.indexOf(batch),1);
    this.listeners.forEach(update=>update());
  }
  async reverse() {
    const batch=this.latest;
    if (!batch || this.busy) return;
    if (this.saving) {
      this.ctx.notify('본문을 저장하고 있어요. 저장이 끝나면 다시 누르세요.');
      return;
    }
    this.dismiss();
    this.busy=true;
    this.listeners.forEach(update=>update());
    try {
      const {restored,skipped}=await undoReplacements(batch,c=>saveReplacement(this.ctx.data,c));
      this.stack.splice(this.stack.indexOf(batch),1);
      const result='노트 '+restored+'개를 되돌렸어요.'+(skipped.length ?
        ' 내용이 바뀌었거나 저장할 수 없어 그대로 둔 노트 · '+skipped.join(', ') : '');
      this.ctx.notify(result);
      this.listeners.forEach(update=>update(result));
    } finally {
      this.busy=false;
      this.listeners.forEach(update=>update());
    }
  }
}
type FindWindow = Window & typeof globalThis;
const problem = (error: unknown) => error instanceof Error ? error.message : '찾지 못했어요. 다시 시도하세요.';

const handlers = new WeakMap<Document,(event:KeyboardEvent)=>void>();
export function findShortcut(doc:Document,event:KeyboardEvent) {
  if (!isFindKey(event)) return false;
  handlers.get(doc)?.(event);
  return event.defaultPrevented;
}

export class FindController {
  private bars = new Map<Document,ReturnType<typeof findBar>>();
  private history:ReplacementHistory;
  private recent?: FindEditor;
  constructor(private ctx:Context, private ready:()=>boolean, private openNote:(id:string)=>Promise<void>) {
    this.history=new ReplacementHistory(ctx);
  }

  install(plugin: Plugin) {
    plugin.register(()=>this.history.dismiss());
    const workspace = plugin.app.workspace;
    const bind = (win: Window) => {
      const doc = win.document;
      const abort = new AbortController();
      const capture = {capture:true, signal:abort.signal};
      let composing = false, release = false;
      const cleanup = () => { this.bars.get(doc)?.close(false); abort.abort(); };
      if (doc === workspace.containerEl.ownerDocument) plugin.register(cleanup);
      else {
        // A pop-out can outlive any one leaf. Release its component on window unload.
        const owner = plugin.addChild(new (require('obsidian') as typeof import('obsidian')).Component());
        const detach = () => plugin.removeChild(owner);
        owner.register(() => {
          abort.signal.removeEventListener('abort',detach);
          if (this.recent?.root.ownerDocument === doc) this.recent = undefined;
          if (!abort.signal.aborted) cleanup();
        });
        abort.signal.addEventListener('abort',detach,{once:true});
        win.addEventListener('pagehide',cleanup,{once:true,signal:abort.signal});
      }
      win.addEventListener('unload',cleanup,{once:true});
      win.addEventListener('focusin',()=>{
        const editor = this.focused(doc);
        if (editor) this.recent = editor;
      },capture);
      win.addEventListener('compositionstart',()=>{
        composing = true;
        this.bars.get(doc)?.cancelApproval();
      },capture);
      win.addEventListener('compositionend',()=>{
        composing = false;
        release = true;
        win.setTimeout(()=>{release=false; this.bars.get(doc)?.input();},0);
      },capture);
      win.addEventListener('input',event=>{
        const bar = this.bars.get(doc);
        if (!bar || release) return;
        const target = event.target as Element | null;
        if (!composing || (target?.tagName==='INPUT' && bar.root.contains(target))) bar.input();
      },capture);
      const keydown = (event:KeyboardEvent)=>{
        if (!this.ready()) return;
        const target = event.target as Element | null;
        const bar = this.bars.get(doc), editor = this.focused(doc,target);
        const inBar = bar?.root.contains(target);
        const key = event.key;
        if (composing || release || event.isComposing || event.keyCode===229) return;
        if (inBar && searchKey(event)) {
          event.preventDefault(); event.stopImmediatePropagation();
          if (!event.repeat) this.ctx.action('palette');
        } else if (isFindKey(event)) {
          const replace = event.code==='KeyH' || key.toLowerCase()==='h';
          if (replace && !editor?.root.closest('.mi-note') && !inBar) return;
          if (doc.querySelector('dialog:modal,.menu,.modal-container,.mi-icon-picker:popover-open')) return;
          if (!editor && !inBar) {
            if (doc.activeElement?.closest('input,textarea,select,[contenteditable=true],.mi-root,.modal-container') ||
                doc.querySelector('.modal-container:not([style*="display: none"])')) return;
            let empty = true;
            workspace.iterateRootLeaves(leaf=>{ if (leaf.getViewState().type!=='empty') empty=false; });
            if (!empty) return;
          }
          event.preventDefault(); event.stopImmediatePropagation();
          this.show(doc,editor,!editor && !inBar,replace);
        } else if (bar && (inBar || editor===bar.editor() && editor) &&
            (key==='Escape' || key==='F3' || (key==='Enter' && inBar && doc.activeElement?.tagName==='INPUT'))) {
          event.preventDefault(); event.stopImmediatePropagation();
          if (key==='Escape') bar.escape();
          else bar.move(event.shiftKey ? -1 : 1);
        }
      };
      win.addEventListener('click',event=>{
        if ((composing || release) && this.bars.get(doc)?.root.contains(event.target as Node)) {
          event.preventDefault(); event.stopImmediatePropagation();
        }
      },capture);
      handlers.set(doc,keydown);
      abort.signal.addEventListener('abort',()=>handlers.delete(doc),{once:true});
      win.addEventListener('keydown',keydown,capture);
      // HTML source already uses the view scope for both find and palette keys.
      const scope = new Scope(plugin.app.scope);
      scope.register(null,null,event=>{
        if (!this.bars.get(doc)?.root.contains(doc.activeElement)) return;
        keydown(event);
        if (event.defaultPrevented) return false;
      });
      let pushed = false;
      const leave = () => { if (pushed) plugin.app.keymap.popScope(scope); pushed=false; };
      win.addEventListener('focusin',()=>{
        if (this.bars.get(doc)?.root.contains(doc.activeElement) && !pushed) {
          pushScope(plugin.app, scope, doc); pushed=true;
        }
      },capture);
      win.addEventListener('focusout',leave,capture);
      abort.signal.addEventListener('abort',leave,{once:true});
    };
    bind(workspace.containerEl.ownerDocument.defaultView!);
    plugin.registerEvent(workspace.on('window-open',(_,win)=>bind(win)));
    plugin.registerEvent(workspace.on('active-leaf-change',()=>{
      for (const bar of this.bars.values()) bar.checkTab();
    }));
  }

  private focused(doc:Document,target=doc.activeElement) {
    if (!this.ready() || !target?.closest) return;
    if (target.closest('.le,.mi-html textarea')) return editorsFor(this.ctx.data).find(e=>e.root.contains(target));
    if (target.closest('[role=dialog],dialog,.mi-find,.mi-palette')) return;
    const note = target.closest('.mi-note') ?? (target.matches('.mi-root') && target.querySelector('.mi-note'));
    if (note) return editorsFor(this.ctx.data).find(e=>note.contains(e.root) && e.root.getClientRects().length);
  }
  available() {
    const last = this.recent;
    return !!last?.root.isConnected && !!last.root.getClientRects().length;
  }
  command(all:boolean, doc:Document) {
    const editor = this.available() && this.recent?.root.ownerDocument===doc ? this.recent : undefined;
    if (this.ready() && (editor || all)) this.show(doc,editor,all);
  }
  private show(doc:Document, editor:FindEditor|undefined, all:boolean,replace=false) {
    let bar = this.bars.get(doc);
    if (bar && editor && editor!==bar.editor()) { bar.close(false); bar=undefined; }
    if (!bar) {
      bar = findBar(doc,this.ctx,editor,this.openNote,()=>this.bars.delete(doc),this.history);
      this.bars.set(doc,bar);
    }
    bar.focus(all,replace);
  }
}

function findBar(doc:Document, ctx:Context, editor:FindEditor|undefined, openNote:(id:string)=>Promise<void>,
  dispose:()=>void, history:ReplacementHistory) {
  const win = doc.defaultView as FindWindow;
  const data = ctx.data, search = new BodySearch(data);
  const root = doc.createElement('section');
  root.className = 'mi-root mi-find';
  root.setAttribute('aria-label','본문 찾기와 바꾸기');
  const button = (op:string,label:string,content=label) =>
    '<button type="button" data-find="'+op+'" aria-label="'+label+'" title="'+label+'">'+content+'</button>';
  root.innerHTML = '<div class="find-head" role="search">'+icon('search')+
    '<input type="text" aria-label="찾기" placeholder="이 화면에서 찾기" spellcheck="false"><output></output>'+
    button('prev','이전 결과',icon('chevd'))+button('next','다음 결과',icon('chevd'))+
    button('options','바꾸기와 찾기 옵션',icon('more'))+button('close','닫기',icon('x'))+'</div>'+
    '<div class="find-options" hidden><div class="find-row"><div class="find-scope">'+
    button('local','현재 노트')+button('global','전체 노트')+'</div>'+button('case','대소문자 구분','Aa')+'</div>'+
    '<div class="find-row"><input type="text" aria-label="바꿀 내용" placeholder="바꿀 내용" spellcheck="false">'+
    button('one','하나 바꾸기')+button('all','모두 바꾸기')+'</div>'+
    '<div class="find-status" role="status"></div><div class="find-results"></div></div>';
  drawIcons(root);
  doc.body.append(root);
  const anchor = () => editor?.root.closest<HTMLElement>('.jr-main, .view, .mi-host-content');
  function place() {
    const box = anchor()?.getBoundingClientRect();
    root.style.setProperty('--mi-find-top',Math.max(0,box?.top ?? 0)+'px');
    root.style.setProperty('--mi-find-right',Math.max(0,win.innerWidth-(box?.right ?? win.innerWidth))+'px');
    root.style.setProperty('--mi-find-width',(box?.width ?? win.innerWidth)+'px');
  }
  const resize = new win.ResizeObserver(place);
  const isOpen = () => root.isConnected && !root.inert;
  const [query,replacement] = root.querySelectorAll('input');
  const counter = root.querySelector('output')!;
  const status = root.querySelector<HTMLElement>('.find-status')!;
  const list = root.querySelector<HTMLElement>('.find-results')!;
  const stopIcons = watchNoteIcons(list, data);
  const control = (op:string)=>root.querySelector<HTMLButtonElement>('[data-find="'+op+'"]')!;
  const options = root.querySelector<HTMLElement>('.find-options')!;
  // As in other editors, Tab goes between the two fields. Shift+Tab still reaches the buttons from the second one.
  query.addEventListener('keydown',event=>{
    if (event.key!=='Tab' || event.shiftKey || event.ctrlKey || event.altKey || event.isComposing || options.hidden) return;
    event.preventDefault();
    replacement.focus();
    replacement.select();
  });
  function expand(open:boolean) {
    control('options').setAttribute('aria-expanded',String(open));
    if (open===!options.hidden) return;
    options.hidden = !open;
    if (open) play(options,[{transform:'translateY(calc(var(--jr-u) * -8))',opacity:0},{transform:'none',opacity:1}],M.fade);
  }
  let all = !editor, sensitive = false, last = '', current = 0, failed = 0;
  let busy = false, loading = false, jumping = false, generation = 0, navigation = 0;
  let groups:HitGroup[] = [], results:Result[] = [], pending:Change[] | undefined;
  let notice = '', approval = '';
  let undoResult = '';
  history.listeners.add(historyChanged);
  function historyChanged(result?:string) {
    if (result) {
      replaced=undefined;
      notice=undoResult=result;
      search.invalidate('');
      refresh();
    } else render();
  }
  let replaced: {count:number; one:boolean} | undefined;
  const signature = () => JSON.stringify([query.value,replacement.value,sensitive,all]);
  let timer = 0, frame = 0;
  let restore = editor?.bookmark();
  const scroll: Array<[Element,number,number]> = [];
  for (let el:Element|null=editor?.root ?? null;el;el=el.parentElement) scroll.push([el,el.scrollLeft,el.scrollTop]);
  const limits = new Map<string,number>();
  let groupLimit = 20;
  const clear = () => {
    win.CSS.highlights.delete('mi-match');
    win.CSS.highlights.delete('mi-current');
    doc.querySelectorAll('[data-find-cell]').forEach(el=>el.removeAttribute('data-find-cell'));
  };
  function paint(reveal=false) {
    clear();
    if (reveal) clearFlash(doc);
    if (!editor || !isOpen()) return;
    const active = results[current];
    if (reveal && active?.group.path===editor.path) editor.reveal(active.hit);
    const normal = new win.Highlight(), selected = new win.Highlight();
    for (const result of results) {
      if (result.group.path!==editor.path) continue;
      const range = editor.range(result.hit,result===active);
      if (!range) continue;
      normal.add(range);
      if (result===active) {
        selected.add(range);
        if (reveal) flash(range);
      }
    }
    selected.priority=1;
    win.CSS.highlights.set('mi-match',normal);
    win.CSS.highlights.set('mi-current',selected);
  }
  const observer = new win.MutationObserver(()=>{
    win.cancelAnimationFrame(frame);
    frame = win.requestAnimationFrame(()=>{
      if (!editor || !isOpen() || busy || jumping) return;
      const group = groups.find(g=>g.path===editor!.path);
      if (!loading && query.value && group && editor.text()!==group.before) refresh();
      else paint();
    });
  });
  function watch() {
    resize.disconnect();
    const container = anchor();
    if (container) resize.observe(container);
    place();
    observer.disconnect();
    if (editor) observer.observe(editor.root,{subtree:true,childList:true,characterData:true});
  }
  watch();
  openWithMotion(root);
  function close(back=true) {
    history.listeners.delete(historyChanged);
    generation++; navigation++;
    search.cancel(); unsubscribe(); stopIcons(); observer.disconnect();
    win.clearTimeout(timer); win.cancelAnimationFrame(frame);
    resize.disconnect();
    clearFlash(doc);
    clear(); dispose(); closeWithMotion(root);
    if (!back) return;
    const match = results[current];
    if (editor && match && match.group.path === editor.path && editor.text() === match.group.before &&
        !match.hit.cell && !match.hit.chip && editor.root.getClientRects().length) {
      const range = editor.range(match.hit);
      const target = range?.startContainer.parentElement?.closest<HTMLElement>('.le');
      if (range && target && editor.root.contains(target) && !target.closest('[inert],[hidden],.mi-ghost')) {
        const position: Array<[Element,number,number]> = [];
        for (let el:Element|null=target;el;el=el.parentElement) position.push([el,el.scrollLeft,el.scrollTop]);
        target.focus({preventScroll:true});
        if (doc.activeElement === target && target.contains(range.startContainer)) {
          doc.getSelection()?.collapse(range.startContainer,range.startOffset);
          for (const [el,x,y] of position) el.scrollTo(x,y);
          return;
        }
      }
    }
    if (restore) {
      restore();
      for (const [el,x,y] of scroll) el.scrollTo(x,y);
    } else if (editor) {
      const target = editor.root.querySelector<HTMLElement>('.col-cell[data-current] .le,textarea[aria-label="HTML 원문"]');
      target?.focus({preventScroll:true});
    }
  }
  const unsubscribe = data.subscribe(path=>{
    if (path && path!==editor?.path && !path.startsWith('MI/노트/') && !path.startsWith('MI/일지/')) return;
    search.forget(path);
    if (busy || (!all && path && path!==editor?.path)) return;
    if (path && groups.some(g=>g.path===path && editorsFor(data,path).some(e=>e.text()===g.before))) {
      // A blur flush can publish the exact bytes already searched. Check disk before cancelling a confirmation.
      void data.read(path).then(bytes=>{
        if (isOpen() && !busy && groups.some(g=>g.path===path && g.before!==bytes)) invalidate(path);
      }).catch(()=>invalidate(path));
    } else invalidate(path);
  });
  function invalidate(path:string) {
    if (!isOpen()) return;
    search.invalidate(path);
    if (pending) notice = stale;
    refresh();
  }
  function render() {
    const hit = results[current]?.hit;
    const eligible = results.reduce((n,r)=>n+Number(!r.hit.reason),0);
    const locked = busy || history.busy || loading || !!pending;
    control('local').disabled = !editor || busy;
    control('global').disabled = control('case').disabled = busy;
    for (const op of ['local','global','case']) control(op).setAttribute('aria-pressed',String(op==='case'?sensitive:op==='global'?all:!all));
    control('prev').disabled = control('next').disabled = locked || !hit;
    control('one').disabled = locked || !hit || !!hit.reason || hit.text.slice(hit.start,hit.end)===replacement.value;
    control('all').disabled = locked || !!failed || !eligible || !results.some(r=>!r.hit.reason && r.hit.text.slice(r.hit.start,r.hit.end)!==replacement.value);
    control('close').disabled = busy;
    control('options').disabled = busy || !!pending;
    if (notice || failed || pending) expand(true);
    query.readOnly = replacement.readOnly = busy;
    counter.textContent = query.value && (!replaced || hit) ? (hit ? current+1 : 0)+'/'+results.length : '';
    const remaining = results.length ? ' · '+results.length+'곳 남음' : '';
    const following = replaced?.one && hit ? ' · 다음 '+(current+1)+'번째 ('+hit.line+'줄)' : '';
    const info = replaced ? replaced.count+'곳을 바꿨어요.'+remaining+following : !query.value ? '검색어를 입력하세요.' : !hit ? '일치하는 결과가 없어요.' :
      (all ? '문서 '+groups.length+'개 · ' : '')+'바꾸기 가능 '+eligible+'건'+(hit.reason ? ' · '+hit.reason+' · 찾기만 가능해요.' : '');
    status.textContent = history.busy ? '바꾼 내용을 되돌리고 있어요.' : busy ? '변경 내용을 저장하고 있어요.' : loading ? '본문을 찾고 있어요.' :
      notice || (failed ? failed+'개를 읽지 못했어요. 다시 찾으세요.' : info);
    if ((failed || notice && notice!==undoResult) && !busy && !history.busy && !loading)
      status.insertAdjacentHTML('beforeend',button('retry','다시 찾기'));
    const top = list.scrollTop;
    if (pending) {
      const count = pending.reduce((n,c)=>n+c.hits.length,0);
      list.innerHTML = '<div data-confirm role="group"><strong>노트 '+pending.length+'개에서 '+count+'건을 바꿀까요?</strong>'+
        '<div class="find-paths">'+pending.map(c=>'<div>'+esc(c.path)+'<b>'+c.hits.length+'건 · 보호 제외 '+c.excluded+'건</b></div>').join('')+
        '</div><div class="find-actions">'+button('cancel','취소')+button('apply','바꾸기 실행')+'</div></div>';
      return;
    }
    const batch = history.latest;
    list.innerHTML = batch && !busy && !history.busy ? '<div class="find-saved"><strong>전체 노트 바꾸기 · '+batch.length+
      '개</strong>'+button('undo-all','모두 되돌리기')+'</div>' + (all && !query.value || replaced || notice ?
      batch.map(c=>'<div class="find-saved"><span>'+esc(c.path)+' · '+c.hits.length+'건</span>'+
        '<button type="button" data-restore="'+esc(c.id)+'">되돌리기</button></div>').join('') : '') : '';
    if (all && !busy && !loading) {
      let index=0;
      const page = groupPage(groups,groupLimit);
      for (const g of page.items) {
        const first = index;
        index += g.hits.length;
        const {items,more} = groupPage(g.hits,limits.get(g.id) ?? 5);
        list.insertAdjacentHTML('beforeend','<section data-find-group="'+esc(g.id)+'"><header>'+noteGlyph(g.id)+
          '<strong>'+esc(g.title)+'</strong><b>'+g.hits.length+'건</b></header><small>'+esc(g.path)+'</small>'+
          items.map((h,j)=>'<button type="button" data-hit="'+(first+j)+'" aria-current="'+(first+j===current)+'"><span>'+
            (h.column+1)+'단 · '+h.line+'줄</span><span>'+esc(h.text.slice(Math.max(0,h.start-24),h.start))+
            '<mark>'+esc(h.text.slice(h.start,h.end))+'</mark>'+esc(h.text.slice(h.end,h.end+50))+'</span>'+
            (h.reason?'<small>'+esc(h.reason)+'</small>':'')+'</button>').join('')+
          (more?'<button type="button" data-more="'+esc(g.id)+'">더 보기 · '+items.length+'/'+g.hits.length+'</button>':'')+'</section>');
      }
      if (page.more) list.insertAdjacentHTML('beforeend',button('groups','노트 더 보기'));
      drawNoteIcons(list, data);
    }
    list.scrollTop = top;
  }
  function refresh(next?:{path:string;from:number}, delay=0) {
    pending = undefined; navigation++; search.cancel();
    const token = ++generation;
    win.clearTimeout(timer);
    last = query.value;
    groups=[]; results=[]; current=failed=0; loading=!!last;
    clearFlash(doc); clear(); render();
    if (!last) return;
    timer = win.setTimeout(()=>{
      void search.run(last,sensitive,all ? undefined : editor).then(scan=>{
        if (!scan || generation!==token) return;
        groups=scan.groups; failed=scan.failed;
        results=groups.flatMap(group=>group.hits.map(hit=>({group,hit})));
        if (next) {
          const at = results.findIndex(r=>r.group.path===next.path && r.hit.from>=next.from);
          if (at>=0) current=at;
        }
        loading=false; render();
        if (next && results[current] && results[current].group.path!==editor?.path) void choose(current).catch(report);
        else paint(true);
      }).catch(error=>{
        if (generation!==token) return;
        loading=false; failed=1; notice=problem(error); render();
      });
    },delay);
  }
  async function choose(index:number) {
    if (busy || pending || !results[index]) return;
    const {group,hit}=results[index], token=++navigation;
    const valid = () => token===navigation && (group.date ? data.journals.get(group.date)===group.path : !group.id || data.notes.get(group.id)?.path===group.path);
    if (editor?.path!==group.path) {
      jumping=true;
      try {
        const live = editorsFor(data,group.path)[0]?.text() ?? await data.read(group.path);
        if (!valid() || live===null || sha256(live)!==group.hash) throw Error(stale);
        openingSource.add(group.path);
        if (group.date) await ctx.open('day',group.date);
        else await openNote(group.id);
        let target:FindEditor|undefined;
        for (let i=0;i<120 && valid();i++) {
          target = editorsFor(data,group.path).find(e=>e.root.ownerDocument===doc && e.root.getClientRects().length);
          if (target) break;
          await new Promise(resolve=>win.requestAnimationFrame(resolve));
        }
        if (!valid() || !target || sha256(target.text())!==group.hash) throw Error(stale);
        editor=target; restore=undefined; watch();
      } finally {
        openingSource.delete(group.path);
        if (token===navigation) jumping=false;
      }
    }
    if (!valid() || !editor || editor.text()!==group.before) throw Error(stale);
    current=index;
    const pos=group.hits.indexOf(hit);
    if (pos >= (limits.get(group.id) ?? 5)) limits.set(group.id,pos+1);
    groupLimit=Math.max(groupLimit,groups.indexOf(group)+1);
    render(); paint(true);
    list.querySelector('[aria-current=true]')?.scrollIntoView({block:'nearest'});
    query.focus({preventScroll:true});
  }
  function report(error:unknown) {
    jumping=false; notice=problem(error);
    search.invalidate(''); refresh();
  }
  function move(delta:number) {
    if (!pending && !busy && results.length) void choose((current+delta+results.length)%results.length).catch(report);
  }
  function prepare(one:boolean) {
    const changes:Change[]=[];
    for (const g of groups) {
      const hits = g.hits.filter(h=>!h.reason && (!one || h===results[current]?.hit) && h.text.slice(h.start,h.end)!==replacement.value);
      if (!hits.length) continue;
      changes.push({id:g.id,path:g.path,before:g.before,after:replaceBody(g.before,hits,replacement.value),
        hits,excluded:g.hits.filter(h=>h.reason).length});
    }
    if (!changes.length) return;
    if (!one && all) {
      approval=signature(); pending=changes; render(); list.scrollTop=0; control('cancel').focus();
    } else void apply(changes,false,one);
  }
  async function apply(changes:Change[],undo=false,one=false) {
    if (busy || history.busy) return;
    if (history.saving) return report(Error('다른 창에서 저장하고 있어요. 저장이 끝나면 다시 누르세요.'));
    history.saving=true;
    const batch=!!pending;
    replaced=undefined;
    pending=undefined; busy=true; notice='';
    const done:Change[]=[];
    const previous=history.latest;
    render();
    let completed=0, count=0;
    const value = replacement.value;
    const selected = changes[0];
    const following = one && results.length>1 ? results[(current+1)%results.length] : undefined;
    const shifted = following?.group.path===selected.path && following.hit.from>selected.hits[0].from;
    const next = following ? {path:following.group.path,
      from:following.hit.from+(shifted ? selected.after.length-selected.before.length : 0)} : undefined;
    try {
      for (const change of changes) {
        const owner = editor?.path===change.path ? editor : undefined;
        await saveReplacement(data,change,owner);
        search.invalidate(change.path);
        completed++; count+=change.hits.length;
        if (owner && !undo) restore?.(change.hits,value);
        if (batch) done.push(change);
        if (undo && previous) history.restored(previous,change.id);
      }
      if (undo) notice='선택한 노트를 되돌렸어요.';
      else replaced={count,one};
    } catch (error) {
      const failed=changes[completed], rest=changes.slice(completed+1);
      notice='완료 '+completed+'개 '+count+'건 · 실패 '+failed.path+' '+failed.hits.length+'건 · 미처리 '+
        rest.length+'개 '+rest.reduce((n,c)=>n+c.hits.length,0)+'건. '+problem(error);
      search.invalidate('');
    } finally {
      history.saving=false;
      busy=false;
      if (done.length) history.add(done,count);
      if (isOpen()) {
        if (editor && !editor.root.getClientRects().length) { close(false); return; }
        refresh(next);
        if (doc.activeElement===doc.body || root.contains(doc.activeElement)) query.focus({preventScroll:true});
      }
    }
  }
  function focus(global:boolean,replace=false) {
    if (busy) return;
    replaced=undefined;
    all=global || !editor;
    expand(replace || all || !options.hidden || !!history.latest);
    query.placeholder = all ? '전체 노트와 일지에서 찾기' : '이 화면에서 찾기';
    limits.clear(); groupLimit=20; notice='';
    refresh(); query.focus(); selectField(query);
  }
  function escape() {
    if (busy) return;
    if (pending) { pending=undefined; render(); query.focus(); }
    else close();
  }
  function input() {
    if (busy || !isOpen()) return;
    replaced=undefined;
    if (doc.activeElement===replacement) { pending=undefined; notice=''; render(); return; }
    if (doc.activeElement===query && last===query.value) return;
    if (!root.contains(doc.activeElement) && !editor?.root.contains(doc.activeElement)) return;
    notice=''; limits.clear(); groupLimit=20;
    refresh(undefined,all?100:0);
  }
  root.addEventListener('click',event=>{
    const el=(event.target as Element).closest('button');
    if (!el || busy || el.disabled) return;
    const {find,hit,more,restore:id}=el.dataset;
    try {
      if (hit!==undefined) { void choose(Number(hit)).catch(report); return; }
      if (more) { limits.set(more,(limits.get(more) ?? 5)+5); render(); return; }
      if (id) {
        const c=history.latest?.find(change=>change.id===id);
        if (c) void apply([{...c,before:c.after,after:c.before}],true);
        return;
      }
      switch (find) {
        case 'undo-all': void history.reverse(); break;
        case 'close': close(); break;
        case 'options': expand(options.hidden); query.focus({preventScroll:true}); break;
        case 'prev': move(-1); break;
        case 'next': move(1); break;
        case 'local': focus(false); break;
        case 'global': focus(true); break;
        case 'case': sensitive=!sensitive; focus(all); break;
        case 'one': prepare(true); break;
        case 'all': prepare(false); break;
        case 'apply':
          if (pending && approval===signature()) void apply(pending);
          else report(Error(stale));
          break;
        case 'cancel': escape(); break;
        case 'groups': groupLimit+=20; render(); break;
        case 'retry': notice=''; refresh(); break;
      }
    } catch (error) { report(error); }
  });
  return {root,input,focus,escape,close,move,editor:()=>editor,
    cancelApproval() {
      if (pending) { pending=undefined; render(); }
    },
    checkTab() {
      win.requestAnimationFrame(()=>{
        if (isOpen() && !jumping && !busy && editor && !editor.root.getClientRects().length) close(false);
      });
    },
  };
}
