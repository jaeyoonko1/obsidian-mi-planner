import { placeNotice } from './noticeLayout';
import { Notice } from 'obsidian';
import { inOwnerWindow } from '../util/keyScope';
import type { HistoryNotice } from '../contract';

export const historyNotice = ((message, action) => {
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
  return () => notice.hide();
}) satisfies HistoryNotice;

/** Keep native dismissal and timeouts, but stack only our own notices below the workspace. */
export function miNotice(message: string | DocumentFragment, duration?: number): Notice {
  // Settings can remain activeWindow after the user returns to a workspace.
  const active = (window as Window & {activeWindow?:Window}).activeWindow;
  const owner = active?.document?.querySelector('.workspace') ?? document;
  const notice = inOwnerWindow(owner, () => new Notice(message, duration));
  const item = notice.messageEl?.closest<HTMLElement>('.notice') ?? notice.containerEl;
  if (!item) return notice;
  placeNotice(item);
  return notice;
}
