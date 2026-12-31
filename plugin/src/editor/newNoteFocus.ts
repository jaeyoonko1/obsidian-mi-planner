import type { fieldDraft } from '../data/plans';
import { isElement } from '../util/node';
import { isFindKey } from './keys';
import { fieldBounds, selectField } from './selection';
// Only the leaf opening this newly committed note should clear its title control.
export const titleFirst = new WeakMap<Document,string>();
type Start = {path: string; focus: (text: string, bounds?: ReturnType<typeof fieldBounds>) => boolean};
const starts = new WeakMap<HTMLElement,Start>();
const pendingStarts = new WeakSet<HTMLElement>();

export function focusStart(host: HTMLElement, text = ''): boolean {
  const root = host.matches('.le') ? host : host.querySelector<HTMLElement>('.le');
  const start = root && starts.get(root);
  if (start) return start.focus(text);
  if (!text) pendingStarts.add(host);
  return false;
}

export function registerStart(host: HTMLElement, root: HTMLElement, path: string, focus: Start['focus'], signal: AbortSignal) {
  starts.set(root,{path,focus});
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
}
const waiting = new WeakMap<Document,Request>();

export function readyForFirstInput(host: HTMLElement, path: string) {
  if (pendingStarts.delete(host)) focusStart(host);
  const request = waiting.get(host.ownerDocument);
  if (!request || request.path && request.path !== path) return;
  request.readyPath = path;
  request.host = host;
  if (request.path) request.deliver(host);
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

export function bufferTitle(doc: Document) {
  const field = doc.createElement('textarea');
  field.className = 'mi-first-input mi-root';
  // Shown only when the note takes long enough to notice.
  const timer = setTimeout(()=>field.classList.add('mi-note-start','mi-note-opening'),400);
  field.setAttribute('aria-label','새 노트 제목');
  field.placeholder = '노트 제목을 입력하세요.';
  let composing = false, input: HTMLInputElement | undefined;
  field.addEventListener('compositionstart',()=>{ composing = true; });
  field.addEventListener('compositionend',()=>{ composing = false; queueMicrotask(deliver); });
  function deliver() {
    if (!input?.isConnected || composing || !field.isConnected) return;
    // Enter ends the name. The rest is already the body.
    const [title,...body] = field.value.split('\n');
    const [start,end] = fieldBounds(field);
    const active = doc.activeElement;
    const mine = active === field || active === input || active === doc.body;
    stop();
    if (title || mine) {
      input.value = title;
      input.dispatchEvent(new Event('input',{bubbles:true}));
    }
    if (!mine) {
      if (title) input.dispatchEvent(new Event('change'));
      return;
    }
    input.focus({preventScroll:true});
    if (!body.length) return selectField(input,start,end);
    input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
    const next = doc.activeElement as HTMLTextAreaElement;
    if (!next.matches('textarea.mi-first-input')) return;
    next.value = body.join('\n');
    selectField(next,next.value.length);
    next.dispatchEvent(new Event('input',{bubbles:true}));
  }
  const request = {adopt(target:HTMLInputElement) { input = target; deliver(); }};
  function stop() {
    clearTimeout(timer);
    if (titles.get(doc) === request) titles.delete(doc);
    field.remove();
  }
  titles.set(doc,request);
  doc.body.append(field);
  field.focus({preventScroll:true});
  return stop;
}

export const titleWaiting = (doc: Document) => titles.has(doc);
export function adoptTitle(input: HTMLInputElement) { titles.get(input.ownerDocument)?.adopt(input); }

export function bufferFirstInput(input: HTMLInputElement, notify: (message:string)=>void,
  draft?: ReturnType<typeof fieldDraft>) {
  const doc = input.ownerDocument;
  waiting.get(doc)?.failed();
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
  });
  field.setAttribute('aria-label','새 노트 본문');
  const editor = input.closest('.mi-note')?.querySelector('[data-editor-host]');
  if (editor) editor.before(field);
  else (input.closest('label') ?? input).after(field);
  field.focus({preventScroll:true});
  let done = false;
  let composing = false;
  let destination: HTMLElement | undefined;
  field.addEventListener('focusout',event=>{
    const next = event.relatedTarget;
    if (isElement(next) && next.closest('.workspace-leaf') && !next.matches('.mi-root') && !request.host?.contains(next))
      destination = next;
  });
  // Chromium may forget a field's caret when the field moves in the page.
  function toBody() {
    if (field.parentNode === doc.body) return;
    const bounds = fieldBounds(field);
    doc.body.append(field);
    selectField(field,...bounds);
  }
  const request: Request = {failed, deliver(host) {
    if (done || composing || asking() || waiting.get(doc) !== request || request.readyPath !== request.path) return;
    const active = doc.activeElement as HTMLElement | null;
    if (active && active !== field && active !== doc.body && !host.contains(active) && active !== host.closest('.mi-root'))
      destination = active;
    const moved = destination?.isConnected;
    if (moved && !field.value) return finish();
    const root = [...host.querySelectorAll<HTMLElement>('.le')].find(el=>starts.get(el)?.path === request.path);
    if (!root) {
      if (!moved) field.focus({preventScroll:true});
      return;
    }
    if (starts.get(root)?.focus(field.value,fieldBounds(field))) finish();
  }};
  waiting.set(doc,request);
  const resume = () => { if (request.host && request.path) request.deliver(request.host); };
  const asking = protectFirstInput(field,finish,resume);
  function finish() {
    done = true;
    if (waiting.get(doc) === request) waiting.delete(doc);
    clearTimeout(timer);
    draft?.drop();
    field.remove();
    if (destination?.isConnected) destination.focus({preventScroll:true});
  }
  function failed() {
    if (done) return;
    done = true;
    if (!field.value) return finish();
    if (waiting.get(doc) === request) waiting.delete(doc);
    clearTimeout(timer);
    field.className = 'mi-first-recovery mi-root';
    field.readOnly = true;
    const dialog = field.closest('dialog[open]');
    if (dialog) dialog.addEventListener('close',()=>{
      if (field.parentNode) doc.body.append(field);
    },{once:true});
    else doc.body.append(field);
    field.focus();
    selectField(field);
    notify('본문을 열지 못했어요. 입력한 글을 복사하고 Esc로 닫은 뒤 다시 여세요.');
  }
  // A slow creation is still live. Keep accepting text and deliver it once.
  const timer = setTimeout(()=>{
    field.classList.add('mi-first-recovery');
    if (!field.isConnected) toBody();
    notify('노트를 여는 중이에요. 입력한 글은 여기에 남아 있어요.');
  },1000);
  field.addEventListener('compositionstart',()=>{ composing = true; });
  field.addEventListener('compositionend',()=>{
    composing = false;
    queueMicrotask(resume);
  });
  return {
    failed,
    open(path:string) {
      if (done) return;
      request.path = path;
      field.classList.add('mi-note-opening');
      toBody();
      destination = undefined;
      field.focus({preventScroll:true});
      resume();
    },
  };
}
