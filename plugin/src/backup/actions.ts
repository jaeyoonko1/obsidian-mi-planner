import { join } from 'node:path';
import type { MarkdownView } from 'obsidian';
import { editorsFor } from '../editor/findDocuments';
import { disk,parents } from './io';
import { historyNotice,miNotice } from '../ui/notice';
import { problem,type BackupService } from './service';
import type { RestoreRequest } from './restore';

async function clean(service:BackupService,path:string) {
  const data=service.host.context.data;
  const unsaved=()=>Error('저장하지 않은 글이 있어요. 저장한 뒤 다시 시도하세요. '+path);
  if([...data.drafts?.states??[]].some(s=>s.path===path && s.state!=='saved')) throw unsaved();
  const {workspace}=service.plugin.app;
  for(const leaf of workspace.getLeavesOfType('markdown')){
    const view=leaf.view as MarkdownView;
    if(view.file?.path===path && view.getViewData()!==view.data) throw unsaved();
  }
  for(const leaf of workspace.getLeavesOfType('mi-office-pptx')){
    const status=(leaf.view as {saveStatus?:{path:string;state:string}}).saveStatus;
    if(status?.path===path && status.state!=='saved') throw unsaved();
  }
  // The HTML source editor's flush only checks for its unsaved manual draft.
  if(/\.html?$/i.test(path)) for(const editor of editorsFor(data,path)) if(!await editor.flush()) throw unsaved();
}

export async function restoreFiles(service:BackupService,requests:RestoreRequest[],owner:HTMLElement) {
  const ctx=service.host.context;
  const apply=async(r:RestoreRequest)=>{
    if(!ctx.data.restoreBackup) throw Error('볼트가 준비된 뒤 다시 시도하세요.');
    return ctx.data.restoreBackup(r,()=>clean(service,r.path));
  };
  const inverse:RestoreRequest[]=[];
  const run=async()=>{
    try {
      await service.exclusive(async()=>{
        for(const item of requests) await clean(service,item.path);
        for(const item of requests) inverse.unshift(await apply(item));
      });
    } finally {
      if(inverse.length) offer();
    }
  };
  function offer() {
    const win=owner.ownerDocument.defaultView!;
    const count=inverse.length;
    let working=false;
    let undo=true;
    let dismiss:(()=>void)|void;
    const dispose=()=>{win.removeEventListener('keydown',key,true);dismiss?.()};
    const replay=async()=>{
      if(working) return;
      working=true;
      const next:RestoreRequest[]=[];
      try {
        await service.exclusive(async()=>{
          while(inverse.length) {
            const item=inverse[0];
            if(item.source) await parents(disk,service.vault,item.source);
            next.unshift(await apply({...item,source:item.source?join(service.vault,item.source):null}));
            inverse.shift();
          }
        });
        inverse.push(...next);
        undo=!undo;
        announce();
      } catch(error) {
        dispose();miNotice(problem(error));
      } finally {working=false}
    };
    const key=(e:KeyboardEvent)=>{
      if(e.isComposing || e.keyCode===229 || !(e.ctrlKey||e.metaKey) || e.altKey || e.key.toLowerCase()!=='z' ||
        e.shiftKey===undo || !owner.isConnected || !owner.contains(e.target as Node) ||
        (e.target as Element).closest?.('input,textarea,[contenteditable=true]')) return;
      e.preventDefault();e.stopImmediatePropagation();void replay();
    };
    let timer:number;
    function announce(){
      dismiss?.();
      const message=count+'개를 '+(undo?'복원했어요.':'되돌렸어요.');
      dismiss=historyNotice(message,{label:undo?'되돌리기':'다시 실행',run:replay});
      win.clearTimeout(timer);
      timer=win.setTimeout(dispose,6500);
      owner.dispatchEvent(new CustomEvent('mi-backup-applied',{detail:message}));
    }
    win.addEventListener('keydown',key,true);
    announce();
  }
  await run();
}
