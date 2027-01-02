import type { App } from 'obsidian';
import { putLateText } from '../../actions';
import type { Context } from '../../contract';
import { fieldDraft } from '../../data/plans';
import { mayTakeFocus, protectFirstInput, unopenedInput, watchComposing } from '../newNoteFocus';
import { inputPreview, type MountPreview } from './inputPreview';

const writes = new Map<string,Promise<unknown>>();
/** Text typed for a page that was left before it showed is on its way into the file. An editor that read the file now would clash with it. */
export const lateWrite = (path: string) => writes.get(path);
export function holdLate(path: string, work: Promise<unknown>) {
  const written = Promise.allSettled([writes.get(path),work]).then(() => { if (writes.get(path) === written) writes.delete(path); });
  writes.set(path,written);
}

/** Whether keys typed before a day opened are still waiting for it. After a second the field shows itself, and it still waits. */
export const inputWaiting = (doc: Document) => !!doc.activeElement?.matches('.mi-first-input,.mi-first-recovery:not([readonly])');

/** Paste goes wherever the caret is, so the field must have it before the paste arrives. */
export const pasteKey = (event: KeyboardEvent) => !event.altKey && (
  (event.ctrlKey || event.metaKey) && !event.shiftKey && (event.code === 'KeyV' || event.key.toLowerCase() === 'v') ||
  event.shiftKey && !event.ctrlKey && !event.metaKey && event.key === 'Insert');

// A native field keeps the first keystrokes, paste and IME together until
// the journal or note can accept them. Never replay into a different day or panel.
export function journalInput(host: HTMLElement, ctx: Context, path: string) {
  const doc = host.ownerDocument;
  const notify = (message:string) => ctx.notify(message);
  const field = doc.createElement('textarea');
  field.className = 'mi-first-input';
  const name = path.startsWith('MI/일지/') ? '일지' : '노트';
  field.setAttribute('aria-label',name + ' 입력');
  // Each field has a draft of its own, so a text left from before is never written over.
  // The number of the note finds it again after another program has renamed it.
  const number = [...ctx.data.notes.values()].find(note => note.path === path)?.id.slice(2) ?? '';
  // Killed right after the write, the draft may not know of it yet. The file's size from before shows what was added since.
  const vault = (doc.defaultView as Window & {app?:App}).app?.vault, size = vault ? vault.getFileByPath(path)?.stat.size ?? 0 : '';
  const id = Date.now() + '.' + number + '.' + size + '-' + crypto.getRandomValues(new Uint32Array(1))[0];
  const draft = fieldDraft(doc,ctx,path,id,'lateText','');
  let mount:MountPreview | undefined;
  field.addEventListener('input',()=>{
    draft.update(field.value);
    if (mount) preview.show(mount);
    if (late) show();
  });
  let writing = false, ended = false;
  function end() {
    ended = true;
    clearTimeout(timer);
    preview.clear();
    unopenedInput.delete(put);
    draft.drop();
    field.remove();
  }
  /** Quitting: the editor never took the text, so it goes into the file. */
  async function put() {
    preview.clear();
    if (writing || !field.value.trim()) return;
    writing = field.readOnly = true;
    try {
      const text = field.value;
      // The window may close before the draft is dropped. The next start then counts again, so it never writes the text twice.
      await putLateText(ctx,path,text,held => draft.move(path,text,id + '-' + held));
      end();
    }
    finally { writing = false; }
  }
  unopenedInput.add(put);
  host.append(field);
  field.focus({preventScroll:true});
  let settled = () => {};
  const composing = watchComposing(field,()=>settled());
  let late = false;
  function show() {
    late = false;
    // The box gets its size and place from the variables of .mi-root.
    field.className = 'mi-first-recovery mi-root';
    if (!field.isConnected) doc.body.append(field);
    notify(name + '를 여는 중이에요. 입력한 글은 여기에 남아 있어요.');
  }
  const timer = setTimeout(()=>{
    late = true;
    if (field.value) show();
  },1000);
  const preview = inputPreview(field,()=>{ clearTimeout(timer); late = false; },show);
  const asking = protectFirstInput(field,()=>{ end(); settled(); },()=>{});
  let insert:((text:string)=>boolean) | undefined, refused = false;
  /** The person goes elsewhere while the text is shown in the page. It goes in where it is shown, before the focus moves. */
  function now() {
    const deliver = insert;
    insert = undefined;
    if (!deliver || !field.value || writing || ended || asking()) return;
    mount = undefined;
    preview.clear();
    if (deliver(field.value)) end();
    else refused = true;
    settled();
  }
  // In an editor Tab works on the line, so here it does too, and the focus never leaves the text.
  field.addEventListener('keydown',event=>{
    if (event.key !== 'Tab' || event.isComposing || event.keyCode === 229 || event.ctrlKey || event.altKey || event.metaKey ||
        event.defaultPrevented || !field.value || field.readOnly) return;
    event.preventDefault();
    event.stopPropagation();
    now();
    if (ended) doc.activeElement?.dispatchEvent(new KeyboardEvent('keydown',event));
  });
  async function give(deliver?: (text:string)=>boolean, place?:MountPreview, signal?:AbortSignal) {
    if (composing.active() && doc.activeElement === field) await new Promise<void>(resolve => {
      settled = resolve;
      mount = place;
      insert = deliver;
      if (mount) preview.show(mount);
      signal?.addEventListener('abort',cancel,{once:true});
      field.addEventListener('blur',event=>{
        const to = event.relatedTarget as HTMLElement | null;
        // Another page takes the focus without a click. Another window or a dialog gives it back.
        if (mount && insert && doc.activeElement !== field && !doc.activeElement?.closest('.mi-palette,.modal-container,dialog') &&
            !to?.closest('.mi-palette,.modal-container,dialog')) {
          now();
          if (to) to.focus({preventScroll:true});
          else (doc.activeElement as HTMLElement | null)?.blur();
        }
        resolve();
      },{once:true});
    });
    function cancel() {
      mount = undefined;
      preview.clear();
      if (field.isConnected && field.value && !field.readOnly) show();
    }
    signal?.removeEventListener('abort',cancel);
    mount = insert = undefined;
    preview.clear();
    clearTimeout(timer);
    // The palette restores its original field on dismissal.
    while (place && !signal?.aborted && doc.activeElement?.closest('.mi-palette'))
      await new Promise(resolve=>setTimeout(resolve,16));
    if (writing || ended) return;
    const here = !asking() && doc.activeElement === field && !!deliver;
    if (here && deliver(field.value) || !field.value) {
      end();
      return;
    }
    // The person went elsewhere, so the text goes to the end of its own file. A page that refused it may hold a part already.
    if (!here && !refused && !asking() && field.value.trim()) try {
      const work = put();
      holdLate(path,work);
      await work;
      notify('쓰던 글을 ' + (path.split('/').pop()!.replace(/\.md$/,'')) + ' ' + name + ' 끝에 넣었어요.');
      return;
    } catch { field.readOnly = false; }
    const takes = mayTakeFocus(field);
    field.className = 'mi-first-recovery mi-root';
    field.readOnly = true;
    if (field.parentNode !== doc.body) doc.body.append(field);
    if (takes && doc.activeElement !== field) field.focus();
    notify('입력할 위치가 바뀌었어요. 글을 복사한 뒤 Esc로 닫으세요.');
  }
  return Object.assign(give,{composing:composing.active,now});
}
