import type { Notice } from 'obsidian';
import type { Context } from '../contract';
import { miNotice } from '../ui/notice';
import { keepBoth } from './save';

export class JournalSaveFailure extends Error {
  constructor(readonly paths:string[]) {
    super('일지를 저장하지 못했어요. 저장 상태를 확인하고 다시 시도하세요.');
  }
}

const failures = new WeakMap<Context['data']['issues'],Map<string,Notice>>();

export function editorFailure(ctx:Context,path:string,message?:string) {
  const scope = ctx.data.issues;
  const notices = failures.get(scope) ?? new Map<string,Notice>();
  failures.set(scope,notices);
  notices.get(path)?.hide();
  const notice = miNotice((message ?? '저장하지 못했어요. 파일을 다시 열어 복구하세요.')+' · '+path.split('/').pop());
  notices.set(path,notice);
  setTimeout(()=>{ if (notices.get(path)===notice) notices.delete(path); },10000);
}

// Announce only after the owner has reconciled the file and released its draft.
export function conflictFeedback(ctx:Context,path:string,choice:'both'|'mine'|'outside') {
  let name = path.split('/').pop()!;
  let id = '';
  return {
    copy: (mine:string,outside:string|null)=>keepBoth(ctx,path,mine,outside,note=>{
      id = note.id;
      name = note.title+'.md';
    }),
    done() {
      const notices = failures.get(ctx.data.issues);
      notices?.get(path)?.hide();
      notices?.delete(path);
      if (choice !== 'both') {
        ctx.notify((choice==='mine' ? '내 글을 저장했어요' : '바깥 글을 사용해요')+' · '+name);
        return;
      }
      const fragment = document.createDocumentFragment();
      const body = fragment.createDiv({cls:'mi-undo-toast'});
      body.createSpan({text:'두 글을 모두 남겼어요 · '+name});
      const button = body.createEl('button',{text:'열기',attr:{type:'button'}});
      const notice = miNotice(fragment,6500);
      button.onclick = event=>{
        event.stopPropagation();
        notice.hide();
        if (id) void ctx.open('note',id);
        else void ctx.open('day',name.slice(0,-3));
      };
    },
  };
}
