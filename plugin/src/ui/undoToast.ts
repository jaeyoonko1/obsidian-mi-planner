import type { Notice } from 'obsidian';
import { miNotice } from './notice';
import type { Context } from '../contract';

const notices = new WeakMap<Context, Notice>();

export function dismissUndo(ctx: Context): void {
  notices.get(ctx)?.hide();
  notices.delete(ctx);
}

export function undoToast(ctx: Context, message: string, undo?: () => void | Promise<void>): void {
  dismissUndo(ctx);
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
      if (undo) await undo();
      else await ctx.data.undo();
      ctx.refresh();
    } catch (error) {
      console.error('MI Planner undo failed.', error);
      ctx.notify(error instanceof Error ? error.message : '되돌리지 못했어요. 마지막 변경을 확인하세요.');
    }
  }, { once: true });
}
