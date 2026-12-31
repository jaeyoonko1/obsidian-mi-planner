import { isElement } from '../util/node';
import { isFindKey } from './keys';
import { selectField } from './selection';
// Only the leaf opening this newly committed note should clear its title control.
export const titleFirst = new WeakMap<Document,string>();
type Start = {path: string; focus: (text: string) => boolean};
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
        target !== doc.body && !target.matches('.mi-root,.mi-root [data-node]') || doc.querySelector(keyBlocker)) return;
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
const waiting = new WeakMap<Document,{path: string; deliver: (host: HTMLElement) => void}>();

export function readyForFirstInput(host: HTMLElement, path: string) {
  if (pendingStarts.delete(host)) focusStart(host);
  const request = waiting.get(host.ownerDocument);
  if (request?.path === path) request.deliver(host);
}

export function bufferFirstInput(input: HTMLInputElement, notify: (message:string)=>void) {
  const doc = input.ownerDocument;
  const field = doc.createElement('textarea');
  field.className = 'mi-first-input';
  field.setAttribute('aria-label','새 노트 본문');
  input.after(field);
  field.focus({preventScroll:true});
  let done = false;
  let composing = false;
  let target: HTMLElement | undefined;
  // Closing the dialog and activating the leaf can both reset focus to the view root.
  let destination: HTMLElement | undefined;
  field.addEventListener('focusout',event=>{
    const next = event.relatedTarget;
    if (isElement(next) && next.closest('.workspace-leaf') && !next.matches('.mi-root') && !target?.contains(next))
      destination = next;
  });
  const request = {path:'',deliver(host:HTMLElement) {
    target = host;
    if (composing || waiting.get(doc) !== request) return;
    // The user may have moved to the navigator while the new leaf was mounting.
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
    if (focusStart(root,field.value)) finish();
  }};
  function finish() {
    done = true;
    if (waiting.get(doc) === request) waiting.delete(doc);
    clearTimeout(timer);
    field.remove();
    if (destination?.isConnected) destination.focus({preventScroll:true});
  }
  function failed() {
    if (done) return;
    done = true;
    if (!field.value) return finish();
    if (waiting.get(doc) === request) waiting.delete(doc);
    clearTimeout(timer);
    field.classList.remove('mi-first-input');
    field.classList.add('mi-first-recovery');
    field.readOnly = true;
    field.focus();
    selectField(field);
    notify('본문을 열지 못했어요. 입력한 글을 복사하고 Esc로 닫은 뒤 다시 여세요.');
    field.addEventListener('keydown',event=>{
      if (!event.isComposing && event.keyCode !== 229 && event.key === 'Escape') finish();
    });
  }
  const timer = setTimeout(failed,30000);
  field.addEventListener('compositionstart',()=>{ composing = true; });
  field.addEventListener('compositionend',()=>{
    composing = false;
    queueMicrotask(()=>{ if (target) request.deliver(target); });
  });
  return {
    failed,
    open(path:string) {
      if (done) return;
      request.path = path;
      waiting.set(doc,request);
      doc.body.append(field);
      // Closing the dialog hands focus back to the button that opened it. Only later moves are the user's.
      destination = undefined;
      field.focus({preventScroll:true});
    },
  };
}
