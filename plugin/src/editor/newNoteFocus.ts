import type { fieldDraft } from '../data/plans';
import { isElement } from '../util/node';
import { Scope, type App } from 'obsidian';
import { pushScope } from '../util/keyScope';
import { isFindKey } from './keys';
import { fieldBounds, selectField } from './selection';
import { inputPreview, type MountPreview } from './lineEditor/inputPreview';
// Only the leaf opening this newly committed note should clear its title control.
export const titleFirst = new WeakMap<Document,string>();
type Start = {path: string; focus: (text: string, bounds?: ReturnType<typeof fieldBounds>) => boolean; preview?:MountPreview};
const starts = new WeakMap<HTMLElement,Start>();
const pendingStarts = new WeakSet<HTMLElement>();

export function focusStart(host: HTMLElement, text = ''): boolean {
  const root = host.matches('.le') ? host : host.querySelector<HTMLElement>('.le');
  const start = root && starts.get(root);
  if (start) return start.focus(text);
  if (!text) pendingStarts.add(host);
  return false;
}

export function previewStart(host:HTMLElement,node:HTMLElement) {
  const root = host.querySelector<HTMLElement>('.le');
  return root ? starts.get(root)?.preview?.(node) : undefined;
}

export function registerStart(host: HTMLElement, root: HTMLElement, path: string, focus: Start['focus'], signal: AbortSignal, preview?:MountPreview) {
  starts.set(root,{path,focus,preview});
  signal.addEventListener('abort',()=>starts.delete(root),{once:true});
  if (pendingStarts.delete(host)) focusStart(host);
  const request = waiting.get(host.ownerDocument);
  if (request?.path === path && request.host?.contains(root)) request.deliver(request.host);
}

// Typing starts as soon as a row is clicked, before the note view exists to receive it.
const early = new WeakMap<Document,{ref:string; events:KeyboardEvent[]; stop:()=>void}>();
export const keyBlocker = 'dialog:modal,.menu,.modal-container,.mi-palette,.mi-peek,:popover-open:not(.toast,.eval-toast)';

export function collectEarlyKeys(doc: Document, ref: string): () => KeyboardEvent[] {
  // A second click on the same row keeps what was typed after the first.
  const events = takeEarlyKeys(doc,ref);
  early.get(doc)?.stop();
  const view = doc.defaultView!;
  const key = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement;
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.altKey || event.metaKey ||
        target !== doc.body && !target.matches('.mi-root:not(textarea),.mi-root [data-node]') || doc.querySelector(keyBlocker)) return;
    // The first-input field is itself a .mi-root. A key held back there would land behind the next one.
    const writes = !event.ctrlKey && event.key.length === 1;
    // The first Space, Enter or arrow still belongs to the tree.
    if (!(isFindKey(event) || writes && (events.length || event.key !== ' ') || events.length && !event.ctrlKey &&
        (['Enter','Home','End'].includes(event.key) || event.key.startsWith('Arrow')))) return;
    events.push(event);
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const stop = () => {
    view.removeEventListener('keydown',key,true);
    if (early.get(doc)?.events === events) early.delete(doc);
  };
  early.set(doc,{ref,events,stop});
  view.addEventListener('keydown',key,true);
  return () => { stop(); return events.splice(0); };
}

/** Another page was asked for. What is typed from now on is not for the note before it. */
export const stopEarlyKeys = (doc: Document) => early.get(doc)?.stop();

export function takeEarlyKeys(doc: Document, ref: string): KeyboardEvent[] {
  const request = early.get(doc);
  if (request?.ref !== ref) return [];
  request.stop();
  return request.events.splice(0);
}

// A real control accepts IME, paste and corrections while the vault write and
// leaf activation are pending. Only the matching new file can consume its text.
interface Request {
  path?: string;
  host?: HTMLElement;
  readyPath?: string;
  deliver(host: HTMLElement): void;
  failed(): void;
  /** Another new note takes the keyboard. */
  replaced(): void;
  /** The person asked for this same note again. */
  back(path: string, made?: number): boolean;
}
const waiting = new WeakMap<Document,Request>();
/** True when this new note is still opening. Its field then takes the keyboard back.
    The tree can show the file before the note is known. Its name and the time it was made then tell. */
export const resumeFirstInput = (doc: Document, path: string, made?: number) => !!waiting.get(doc)?.back(path,made);
/** Writes what these fields hold into the files. Quitting runs them, so a normal quit never relies on a draft. */
export const unopenedInput = new Set<() => Promise<void>>();
// How long a field may wait for its note after the keyboard went somewhere else.
const handoff = 1200;
/** Text shown for copying takes the keyboard only when nobody is typing in another place. */
export function mayTakeFocus(field: HTMLElement) {
  const active = field.ownerDocument.activeElement;
  return !active || active === field || !active.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"])');
}
/** A press anywhere else means the person went on. The note that opens later must not take the keyboard back. */
function watchLeave(field: HTMLElement) {
  const view = field.ownerDocument.defaultView!;
  let left = false;
  const press = (event: Event) => {
    if (isElement(event.target) && !field.contains(event.target) && !event.target.closest('dialog,.modal-container,.notice')) left = true;
  };
  view.addEventListener('pointerdown',press,true);
  return {left:() => left, back:() => { left = false; }, stop:() => view.removeEventListener('pointerdown',press,true)};
}

const inPalette = (doc: Document) => !!doc.activeElement?.closest('.mi-palette');
/** Ctrl+K in a field that waits. Obsidian's own Ctrl+K comes before any listener on the field, and a syllable hides the key. */
function paletteKey(event: KeyboardEvent, field: HTMLElement) {
  if (event.target !== field || event.repeat || event.altKey || event.shiftKey || event.ctrlKey === event.metaKey ||
      event.code !== 'KeyK' && !(event.ctrlKey && event.code === 'Space')) return;
  const app = (field.ownerDocument.defaultView as Window & {app?:App & {commands:{executeCommandById(id:string):boolean}}}).app;
  event.preventDefault();
  event.stopImmediatePropagation();
  app?.commands.executeCommandById('mi-planner:palette');
  return false;
}
function listenPalette(field: HTMLElement) {
  const doc = field.ownerDocument, app = (doc.defaultView as Window & {app?:App}).app;
  if (!app) return;
  const scope = new Scope(app.scope);
  scope.register(null,null,event => paletteKey(event,field));
  field.addEventListener('focus',()=>pushScope(app,scope,doc));
  field.addEventListener('blur',()=>app.keymap.popScope(scope));
}

export function readyForFirstInput(host: HTMLElement, path: string, quiet = false) {
  if (!quiet && pendingStarts.delete(host)) focusStart(host);
  const request = waiting.get(host.ownerDocument);
  if (!request || request.path && request.path !== path) return;
  request.readyPath = path;
  request.host = host;
  if (request.path) request.deliver(host);
}

// One Korean key ends a syllable and starts the next. Only a moment later is it known that no other one follows,
// and moving the focus between the two would cut off the letter just typed.
export function watchComposing(field: HTMLElement, settled = () => {}) {
  let composing = false, timer: ReturnType<typeof setTimeout> | undefined;
  const pause = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(()=>{ timer = undefined; if (!composing) settled(); },ms);
  };
  field.addEventListener('compositionstart',()=>{ composing = true; });
  field.addEventListener('compositionend',()=>{ composing = false; if (timer === undefined) pause(40); });
  // A space ends a word, and the next one usually follows at once.
  field.addEventListener('keydown',event=>{ if (event.isComposing || event.keyCode === 229) pause(160); });
  // A field made by the first key never sees that key. The syllable starts a moment later.
  const made = field.ownerDocument?.defaultView?.event as KeyboardEvent | undefined;
  if (made?.type === 'keydown' && made.keyCode === 229) pause(160);
  return {active:() => composing || timer !== undefined, drop() { clearTimeout(timer); timer = undefined; composing = false; }};
}

export function protectFirstInput(field: HTMLTextAreaElement, discard:()=>void, resume:()=>void) {
  const doc = field.ownerDocument;
  let asking = false;
  field.addEventListener('keydown',event=>{
    if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    event.stopPropagation();
    if (asking) return;
    if (!field.value) return discard();
    asking = true;
    const bounds = fieldBounds(field);
    const dialog = doc.createElement('dialog');
    dialog.className = 'mi-root mi-sample-confirm';
    dialog.setAttribute('aria-label','입력한 글을 버릴까요?');
    dialog.innerHTML = '<h3>입력한 글을 버릴까요?</h3><div class="mf"><button type="button" class="btn">취소</button>' +
      '<button type="button" class="btn pri">글 버리기</button></div>';
    const [cancel,drop] = dialog.querySelectorAll('button');
    function close(confirmed:boolean) {
      dialog.close();
      dialog.remove();
      asking = false;
      if (confirmed) discard();
      else {
        field.focus();
        // The field may have moved behind the dialog. Chromium then forgets its caret.
        selectField(field,...bounds);
        resume();
      }
    }
    cancel.onclick = () => close(false);
    drop.onclick = () => close(true);
    dialog.oncancel = event => { event.preventDefault(); close(false); };
    doc.body.append(dialog);
    dialog.showModal();
  });
  return () => asking;
}

// The name of a new note can be typed before its title field exists.
const titles = new WeakMap<Document,{adopt(input:HTMLInputElement):void}>();

export function bufferTitle(doc: Document, notify: (message:string)=>void, draft: ReturnType<typeof fieldDraft>,
  put: (title:string, body:string)=>Promise<void>) {
  const field = doc.createElement('textarea');
  field.className = 'mi-first-input mi-root';
  // Shown only when the note takes long enough to notice.
  const timer = setTimeout(()=>field.classList.add('mi-note-start','mi-note-opening'),400);
  field.setAttribute('aria-label','새 노트 제목');
  field.placeholder = '노트 제목을 입력하세요.';
  let input: HTMLInputElement | undefined;
  const composing = watchComposing(field,deliver);
  field.addEventListener('input',()=>draft.update(field.value));
  field.addEventListener('focusout',settle);
  function deliver() {
    if (!input?.isConnected || !field.isConnected) return;
    if (composing.active()) return cover(field,input);
    // Enter ends the name. The rest is already the body.
    const [title,...body] = field.value.split('\n');
    const [start,end] = fieldBounds(field);
    const active = doc.activeElement;
    // Opening the note may have moved the focus into it before the last syllable was finished.
    const mine = active === field || !leave.left() && (active === input || active === doc.body || !!input.closest('.mi-root')?.contains(active));
    if (!mine && body.some(line=>line.trim())) { void hand().catch(()=>undefined); return; }
    remove();
    if (title || mine) {
      input.value = title;
      input.dispatchEvent(new Event('input',{bubbles:true}));
    }
    if (!mine) {
      if (title) input.dispatchEvent(new Event('change'));
      draft.drop();
      return;
    }
    input.focus({preventScroll:true});
    if (!body.length) { draft.drop(); return selectField(input,start,end); }
    input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
    const next = doc.activeElement as HTMLTextAreaElement;
    if (!next.matches('textarea.mi-first-input')) {
      // The name cannot be used as it is. The body does not wait for a better one.
      if (body.some(line=>line.trim())) void store('',body.join('\n')).catch(()=>undefined);
      else draft.drop();
      return;
    }
    next.value = body.join('\n');
    selectField(next,next.value.length);
    next.dispatchEvent(new Event('input',{bubbles:true}));
    draft.drop();
  }
  async function store(title:string, body:string) {
    try { await put(title,body); draft.drop(); }
    catch (error) {
      draft.retire();
      notify('새 노트에 쓴 글을 넣지 못했어요. 앱을 다시 켜면 노트에 넣어요.');
      throw error;
    }
  }
  /** The note opens without the keyboard, so the text goes into its file. */
  async function hand() {
    if (!field.isConnected) return;
    const [title,...body] = field.value.split('\n');
    remove();
    if (title.trim() || body.some(line=>line.trim())) await store(title,body.join('\n'));
    else draft.drop();
  }
  function settle() {
    setTimeout(()=>{
      if (field.isConnected && !input && !composing.active() && !field.readOnly && doc.activeElement !== field) void hand().catch(()=>undefined);
    },handoff);
  }
  function failed() {
    if (!field.isConnected) return;
    if (!field.value.trim()) { remove(); draft.drop(); return; }
    const takes = mayTakeFocus(field);
    leave.stop();
    clearTimeout(timer);
    unopenedInput.delete(hand);
    if (titles.get(doc) === request) titles.delete(doc);
    field.className = 'mi-first-recovery mi-root';
    field.readOnly = true;
    field.addEventListener('keydown',event=>{ if (event.key === 'Escape') { field.remove(); draft.drop(); } });
    if (takes) {
      field.focus({preventScroll:true});
      selectField(field);
    }
    notify('노트를 만들지 못했어요. 입력한 글을 복사하고 Esc로 닫으세요.');
  }
  const request = {adopt(target:HTMLInputElement) { input = target; deliver(); }};
  const leave = watchLeave(field);
  function remove() {
    leave.stop();
    clearTimeout(timer);
    unopenedInput.delete(hand);
    if (titles.get(doc) === request) titles.delete(doc);
    field.remove();
  }
  unopenedInput.add(hand);
  titles.set(doc,request);
  doc.body.append(field);
  listenPalette(field);
  field.focus({preventScroll:true});
  return {failed, opened:settle,
    /** False when the person already went on. The text then goes into the file and the note stays closed. */
    made(path:string, id:string) {
      draft.move(path,field.value,id);
      if (!leave.left() || doc.activeElement === field) return true;
      void hand().catch(()=>undefined);
      return false;
    }};
}

/** The name keeps its place on screen while a word is still being composed in the waiting field. */
function cover(field: HTMLElement, input: HTMLElement) {
  const {left,top,width,height} = input.getBoundingClientRect();
  const {fontFamily,fontSize,fontWeight,letterSpacing,paddingLeft,borderLeftWidth} = getComputedStyle(input);
  field.classList.add('mi-note-start','mi-note-opening','mi-note-title');
  Object.assign(field.style,{inset:top + 'px auto auto ' + left + 'px',width:width + 'px',height:height + 'px',
    fontFamily,fontSize,fontWeight,letterSpacing,lineHeight:height + 'px',padding:'0 ' + paddingLeft,borderWidth:'0 ' + borderLeftWidth});
}

export const titleWaiting = (doc: Document) => titles.has(doc);
export function adoptTitle(input: HTMLInputElement) { titles.get(input.ownerDocument)?.adopt(input); }

export function bufferFirstInput(input: HTMLInputElement, notify: (message:string)=>void,
  draft?: ReturnType<typeof fieldDraft>, write?: (path:string, text:string)=>Promise<void>) {
  const doc = input.ownerDocument;
  const name = input.value.trim(), started = Date.now();
  waiting.get(doc)?.replaced();
  const field = doc.createElement('textarea');
  field.className = 'mi-first-input mi-note-start mi-root';
  field.rows = 6;
  field.placeholder = '본문을 입력하세요.';
  if (draft?.prior) {
    field.value = draft.prior.text;
    notify('저장하지 못한 본문을 불러왔어요. 내용을 확인하세요.');
  }
  field.addEventListener('input',event=>{
    event.stopPropagation();
    draft?.update(field.value);
    if (composing.active()) resume();
  });
  field.setAttribute('aria-label','새 노트 본문');
  const editor = input.closest('.mi-note')?.querySelector('[data-editor-host]');
  const dialog = input.closest('dialog[open],.modal-container');
  if (editor) editor.before(field);
  // An open dialog keeps the keyboard inside. Callers close it first, so the field never moves while a syllable is being typed.
  else if (dialog?.isConnected) (input.closest('label') ?? input).after(field);
  else {
    field.classList.add('mi-note-opening');
    doc.body.append(field);
  }
  listenPalette(field);
  field.focus({preventScroll:true});
  let done = false;
  let destination: HTMLElement | undefined;
  field.addEventListener('focusout',event=>{
    const next = event.relatedTarget;
    if (isElement(next) && next.closest('.workspace-leaf') && !next.matches('.mi-root') && !request.host?.contains(next))
      destination = next;
    settle();
  });
  // Tab would leave for another control, and everything typed after it would be lost. An empty field over the note hands it on.
  field.addEventListener('keydown',event=>{
    if (event.key !== 'Tab' || event.isComposing || event.keyCode === 229 || event.ctrlKey || event.altKey || event.metaKey || holding && !field.value) return;
    event.preventDefault();
    event.stopPropagation();
  });
  const leave = watchLeave(field);
  let writing = false;
  let opened = () => {};
  const path = new Promise<void>(resolve=>{ opened = resolve; });
  /** The editor never took the text, so it goes into the file. */
  async function put() {
    preview.clear();
    if (done || writing || !write || !field.value.trim()) return;
    await Promise.race([path,new Promise(resolve=>setTimeout(resolve,6000))]);
    // Without a file yet, the draft is what the next start uses.
    if (done || writing || !request.path) return;
    writing = true;
    try { await write(request.path,field.value); }
    finally { writing = false; }
    finish();
  }
  if (write) unopenedInput.add(put);
  function settle() {
    if (write) setTimeout(()=>{
      if (inPalette(doc)) return settle();
      if (done || !request.path || composing.active() || asking() || doc.activeElement === field ||
          request.host?.isConnected && request.readyPath === request.path && !leave.left()) return;
      if (doc.activeElement === doc.body) field.focus({preventScroll:true});
      else if (!field.value.trim()) finish();
      else void put().catch(()=>failed());
    },handoff);
  }
  // Chromium may forget a field's caret when the field moves in the page.
  let movesLater = false;
  function toBody() {
    if (!field.isConnected) composing.drop();
    // Moving the field would cut the syllable that is being composed.
    movesLater = composing.active();
    if (movesLater || field.parentNode === doc.body) return;
    const bounds = fieldBounds(field);
    doc.body.append(field);
    selectField(field,...bounds);
  }
  function matching(host:HTMLElement) {
    if (!host.isConnected || host !== request.host || host.inert || waiting.get(doc) !== request ||
        request.readyPath !== request.path) return;
    return [...host.querySelectorAll<HTMLElement>('.le')].find(el=>starts.get(el)?.path === request.path);
  }
  const request: Request = {failed, replaced, back(path,made) {
    // The first request after open() is the one that brings the note itself.
    if (bringing) return bringing = false;
    if (request.path ? request.path !== path : !made || made < started || !path.endsWith('/' + name + '.md')) return false;
    if (done || writing || field.readOnly || asking()) return false;
    leave.back();
    destination = undefined;
    field.focus({preventScroll:true});
    return doc.activeElement === field;
  }, deliver(host) {
    if (done || writing || asking() || inPalette(doc) || waiting.get(doc) !== request || request.readyPath !== request.path) return;
    const active = doc.activeElement as HTMLElement | null;
    const root = matching(host);
    if (composing.active()) {
      if (root && active === field) preview.show(node=>{
        const current = matching(host);
        return current ? starts.get(current)?.preview?.(node) : undefined;
      },root);
      return;
    }
    preview.clear();
    if (active && active !== field && active !== doc.body && !host.contains(active) && active !== host.closest('.mi-root'))
      destination = active;
    const moved = destination?.isConnected;
    if (moved && !field.value) return finish();
    if (!root) {
      if (!moved && host.isConnected) field.focus({preventScroll:true});
      return;
    }
    if (!field.value && active === field && !giving) return hold(root);
    if (starts.get(root)?.focus(field.value,fieldBounds(field))) finish(true);
    else if (field.value) failed();
  }};
  // Windows and Linux input methods reset a syllable that begins just as the focus moves. So an empty field keeps
  // the keyboard over the first syllable, and gives it up when another key needs the editor or nobody types.
  let giving = false, holding = false, idle: ReturnType<typeof setTimeout> | undefined, hint: HTMLElement | undefined;
  let release = () => {};
  function give() {
    if (done || field.value || composing.active() || asking()) return;
    giving = true;
    try { if (request.host) request.deliver(request.host); }
    finally { giving = false; }
  }
  function hold(root: HTMLElement) {
    clearTimeout(timer);
    // It lies where the first line will be, measured on a line that is never painted.
    const line = doc.createElement('div');
    line.className = 'le-l k-p m-none';
    line.innerHTML = '<span class="le-m"></span><div class="le-t"><br></div>';
    root.prepend(line);
    cover(field,line.querySelector<HTMLElement>('.le-t')!);
    line.remove();
    field.placeholder = '';
    hint = root.querySelector<HTMLElement>('.le-ph') ?? undefined;
    if (hint) hint.style.visibility = 'hidden';
    clearTimeout(idle);
    idle = setTimeout(give,1200);
    if (holding) return;
    holding = true;
    field.addEventListener('compositionstart',()=>clearTimeout(idle));
    field.addEventListener('input',()=>{ if (!composing.active()) resume(); });
    field.addEventListener('focusout',()=>setTimeout(()=>{ if (!done && !field.value && doc.hasFocus() && doc.activeElement !== field) finish(); }));
    const key = (event: KeyboardEvent) => {
      if (field.value && paletteKey(event,field) === false) return false;
      if (event.target !== field || event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.key === 'Escape' ||
          /^(Control|Shift|Alt|Meta|CapsLock|Process|Lang\d|HangulMode|HanjaMode)$/.test(event.key)) return;
      give();
      const editor = doc.activeElement;
      // A letter or a paste goes on into the editor by itself. Other keys were meant for the editor's own listeners.
      const writes = event.ctrlKey || event.metaKey ? event.code === 'KeyV' : !event.altKey && event.key.length === 1;
      if (!done || writes || !editor) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      // The editor settles its caret right after it takes the focus.
      const again = new KeyboardEvent('keydown',event);
      queueMicrotask(()=>editor.dispatchEvent(again));
      return false;
    };
    field.addEventListener('keydown',key);
    const app = (doc.defaultView as Window & {app?:App}).app;
    if (!app) return;
    // Obsidian's own Ctrl+B and F2 come before any listener on the field.
    const scope = new Scope(app.scope);
    scope.register(null,null,key);
    pushScope(app,scope,doc);
    field.addEventListener('blur',()=>app.keymap.popScope(scope));
    field.addEventListener('focus',()=>pushScope(app,scope,doc));
    release = () => app.keymap.popScope(scope);
  }
  waiting.set(doc,request);
  const resume = () => { if (request.host && request.path) request.deliver(request.host); };
  const asking = protectFirstInput(field,()=>finish(),resume);
  /** The editor that just took the text has the keyboard only because of that. */
  function finish(handed = false) {
    preview.clear();
    done = true;
    leave.stop();
    unopenedInput.delete(put);
    if (waiting.get(doc) === request) waiting.delete(doc);
    clearTimeout(timer);
    clearTimeout(idle);
    if (hint) hint.style.visibility = '';
    release();
    draft?.drop();
    const active = doc.activeElement;
    field.remove();
    // Someone typing in another editor by now keeps the keyboard.
    if (destination?.isConnected && (handed || active === field || active === doc.body))
      destination.focus({preventScroll:true});
  }
  // The dialog of the next note pulls the focus back into its own fields, so this field must not take it.
  let passed = false, failing = false, bringing = false;
  function replaced() {
    preview.clear();
    if (!field.value.trim()) return finish();
    passed = true;
    if (waiting.get(doc) === request) waiting.delete(doc);
    clearTimeout(timer);
    if (!write) failed();
    else if (request.path) void put().catch(()=>failed());
  }
  function failed() {
    if (done) return;
    preview.clear();
    if (waiting.get(doc) === request) waiting.delete(doc);
    clearTimeout(timer);
    clearTimeout(idle);
    if (hint) hint.style.visibility = '';
    if (composing.active() && doc.activeElement === field) {
      failing = true;
      field.className = 'mi-first-recovery mi-root';
      return;
    }
    const takes = !passed && mayTakeFocus(field);
    done = true;
    leave.stop();
    unopenedInput.delete(put);
    if (!field.value) {
      finish();
      // The name still has to be corrected.
      if (takes && !destination && !input.disabled) input.focus({preventScroll:true});
      return;
    }
    field.className = 'mi-first-recovery mi-root';
    field.readOnly = true;
    const dialog = input.closest('dialog[open]');
    if (dialog) {
      if (!dialog.contains(field)) (input.closest('label') ?? input).after(field);
      dialog.addEventListener('close',()=>{
        if (field.parentNode) doc.body.append(field);
      },{once:true});
    } else doc.body.append(field);
    if (takes) {
      field.focus();
      selectField(field);
    }
    notify('본문을 열지 못했어요. 입력한 글을 복사하고 Esc로 닫은 뒤 다시 여세요.');
  }
  // A slow creation is still live. Keep accepting text and deliver it once.
  function show() {
    if (!field.value && doc.activeElement !== field) return;
    if (field.classList.contains('mi-note-start')) field.classList.add('mi-first-recovery');
    else field.className = 'mi-first-recovery mi-root';
    if (!field.isConnected) toBody();
    notify('노트를 여는 중이에요. 입력한 글은 여기에 남아 있어요.');
  }
  const timer = setTimeout(show,1000);
  const preview = inputPreview(field,()=>{ clearTimeout(timer); clearTimeout(idle); },show);
  const composing = watchComposing(field,()=>{
    if (done) return;
    if (failing) return failed();
    preview.clear();
    if (movesLater) toBody();
    resume();
  });
  // The palette gives the keyboard back.
  field.addEventListener('focus',()=>{ if (!composing.active()) resume(); });
  return {
    failed,
    /** Opening has ended. A note closed in the meantime has no editor to wait for. */
    settled() {
      if (done || writing || !write || request.host?.isConnected) return;
      field.readOnly = true;
      if (field.value.trim()) void put().catch(()=>failed());
      else finish();
    },
    /** False when the text goes straight into the file and the note need not come to the front. */
    open(path:string) {
      if (done) return true;
      request.path = path;
      opened();
      draft?.move(path,field.value);
      field.classList.add('mi-note-opening');
      if ((passed || leave.left()) && write && doc.activeElement !== field) {
        if (field.value.trim()) void put().catch(()=>failed());
        else finish();
        return false;
      }
      bringing = true;
      toBody();
      destination = undefined;
      if (!composing.active() && !inPalette(doc)) field.focus({preventScroll:true});
      resume();
      settle();
      return true;
    },
  };
}
