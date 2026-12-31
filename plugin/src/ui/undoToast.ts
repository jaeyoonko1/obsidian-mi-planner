import type { Notice } from 'obsidian';
import { miNotice } from './notice';
import { keyboard, type Context } from '../contract';
import { afterActions } from '../actions';
import { bodyShortcut } from '../editor/keys';

export function replay(ctx:Context, root:HTMLElement, scope:string | {list:true}, redo:boolean, label?:string) {
  return afterActions(ctx.data, async () => {
    if (!root.getClientRects().length || root.closest('[inert],.mi-ghost')) {
      ctx.notify('작업한 화면을 열고 다시 시도하세요.');
      return;
    }
    let changed = false;
    const stop = label && ctx.data.subscribe(path => { if (path === scope) changed = true; });
    try { await ctx.data[redo ? 'redo' : 'undo'](scope); } finally { if (stop) stop(); }
    if (changed) {
      ctx.notify((redo ? '다시 실행 · ' : '되돌림 · ') + label);
      if (!redo) root.querySelector('.mi-kanban')?.dispatchEvent(new Event('mi-undo'));
    }
  });
}

export function listHistory(root:HTMLElement, ctx:Context, signal:AbortSignal) {
  let file: string | undefined, label: string | undefined;
  const pane = root.closest<HTMLElement>('.mi-root') ?? root;
  root.ownerDocument.defaultView!.addEventListener('keydown',event=>{
    const action = bodyShortcut(event);
    if ((action!=='undo' && action!=='redo') || keyboard(event,root)!=='list') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const offer = action==='undo' && pane.querySelector<HTMLButtonElement>('.toast.show button');
    if (offer) offer.click();
    else void replay(ctx,root,file ?? {list:true},action==='redo',label).then(()=>ctx.refresh(),error=>ctx.notify(error.message));
  },{capture:true,signal});
  return (path?:string, action?:string) => { file=path; label=action; };
}

const notices = new WeakMap<Context, Notice>();

export function dismissUndo(ctx: Context): void {
  notices.get(ctx)?.hide();
  notices.delete(ctx);
}

export function undoToast(ctx: Context, message: string, undo: () => void | Promise<void>): void {
  dismissUndo(ctx);
  const source = document.activeElement?.closest<HTMLElement>('.mi-note,.mi-jr,.mi-peek');
  const fragment = document.createDocumentFragment();
  const content = fragment.createDiv({ cls: 'mi-undo-toast' });
  content.createSpan({ text: message });
  const button = content.createEl('button', { text: '되돌리기', attr: { type: 'button' } });
  const notice = miNotice(fragment, 6500);
  notices.set(ctx, notice);
  button.addEventListener('click', async event => {
    event.stopPropagation();
    if (notices.get(ctx) !== notice) return;
    dismissUndo(ctx);
    try {
      if (source && !source.getClientRects().length) {
        ctx.notify(source.matches('.mi-jr') ? '작업한 일지를 열고 다시 시도하세요.' :
          message === '서식을 지웠어요.' ? '서식을 지운 노트로 돌아가 실행 취소를 사용하세요.' : '작업한 화면을 열고 다시 시도하세요.');
        return;
      }
      await undo();
      ctx.refresh();
    } catch (error) {
      console.error('MI Planner undo failed.', error);
      ctx.notify(error instanceof Error ? error.message : '되돌리지 못했어요. 마지막 변경을 확인하세요.');
    }
  }, { once: true });
}
