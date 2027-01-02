import { mayTakeFocus, protectFirstInput } from '../newNoteFocus';

/** Whether keys typed before a day opened are still waiting for it. After a second the field shows itself, and it still waits. */
export const inputWaiting = (doc: Document) => !!doc.activeElement?.matches('.mi-first-input,.mi-first-recovery:not([readonly])');

// A native field keeps the first keystrokes, paste and IME together until
// the journal can accept them. Never replay into a different day or panel.
export function journalInput(host: HTMLElement, notify: (message:string)=>void) {
  const doc = host.ownerDocument;
  const field = doc.createElement('textarea');
  field.className = 'mi-first-input';
  field.setAttribute('aria-label','일지 입력');
  host.append(field);
  field.focus({preventScroll:true});
  let composing = false;
  let discarded = false;
  const timer = setTimeout(()=>{
    field.className = 'mi-first-recovery';
    if (!field.isConnected) doc.body.append(field);
    notify('일지를 여는 중이에요. 입력한 글은 여기에 남아 있어요.');
  },1000);
  const asking = protectFirstInput(field,()=>{ discarded = true; clearTimeout(timer); field.remove(); },()=>{});
  field.addEventListener('compositionstart',()=>{ composing = true; });
  field.addEventListener('compositionend',()=>{ composing = false; });
  return async (deliver?: (text:string)=>boolean) => {
    if (composing && doc.activeElement === field) await new Promise<void>(resolve => {
      field.addEventListener('compositionend',()=>resolve(),{once:true});
      field.addEventListener('blur',()=>resolve(),{once:true});
    });
    clearTimeout(timer);
    if (discarded || (!asking() && doc.activeElement === field && deliver?.(field.value)) || !field.value) {
      field.remove();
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
