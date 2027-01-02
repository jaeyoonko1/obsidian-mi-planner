import { putLateText } from '../../actions';
import type { Context } from '../../contract';
import { fieldDraft } from '../../data/plans';
import { mayTakeFocus, protectFirstInput, unopenedInput, watchComposing } from '../newNoteFocus';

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
  const id = Date.now() + '.' + number + '-' + crypto.getRandomValues(new Uint32Array(1))[0];
  const draft = fieldDraft(doc,ctx,path,id,'lateText','');
  field.addEventListener('input',()=>{ draft.update(field.value); if (late) show(); });
  let writing = false;
  function end() {
    unopenedInput.delete(put);
    draft.drop();
    field.remove();
  }
  /** Quitting: the editor never took the text, so it goes into the file. */
  async function put() {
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
  let discarded = false;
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
  const asking = protectFirstInput(field,()=>{ discarded = true; clearTimeout(timer); end(); },()=>{});
  return async (deliver?: (text:string)=>boolean) => {
    if (composing.active() && doc.activeElement === field) await new Promise<void>(resolve => {
      settled = resolve;
      field.addEventListener('blur',()=>resolve(),{once:true});
    });
    clearTimeout(timer);
    if (writing || discarded) return;
    if ((!asking() && doc.activeElement === field && deliver?.(field.value)) || !field.value) {
      end();
      return;
    }
    const takes = mayTakeFocus(field);
    field.className = 'mi-first-recovery mi-root';
    field.readOnly = true;
    doc.body.append(field);
    if (takes) field.focus();
    notify('입력할 위치가 바뀌었어요. 글을 복사한 뒤 Esc로 닫으세요.');
  };
}
