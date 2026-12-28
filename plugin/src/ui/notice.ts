import { Notice } from 'obsidian';
import type { HistoryNotice } from '../contract';

export const historyNotice: HistoryNotice = (message, action) => {
  if (!action) { miNotice(message); return; }
  const fragment = document.createDocumentFragment();
  const body = fragment.createDiv({cls:'mi-undo-toast'});
  body.createSpan({text:message});
  const button = body.createEl('button',{text:action.label,attr:{type:'button'}});
  const notice = miNotice(fragment,6500);
  button.addEventListener('click',event=>{
    event.stopPropagation();
    notice.hide();
    void action.run().catch(error=>{
      console.error('MI Planner history replay failed.',error);
      miNotice(error instanceof Error ? error.message : '편집 기록을 적용하지 못했어요. 최근 변경을 확인하세요.');
    });
  },{once:true});
};

/** Keep native dismissal and timeouts, but stack only our own notices below the workspace. */
export function miNotice(message: string | DocumentFragment, duration?: number): Notice {
  const notice = new Notice(message, duration);
  const item = notice.messageEl?.closest<HTMLElement>('.notice') ?? notice.containerEl;
  if (!item) return notice;
  const doc = item.ownerDocument;
  let stack = doc.body.querySelector<HTMLElement>(':scope > .mi-notices');
  if (!stack) {
    stack = doc.createElement('div');
    stack.className = 'mi-root mi-notices';
    stack.setAttribute('role', 'status');
    doc.body.append(stack);
  }
  // Pressing a key again repeats the message, not the stack.
  for (const old of [...stack.children]) if (old.textContent === item.textContent) old.remove();
  stack.append(item);
  return notice;
}
