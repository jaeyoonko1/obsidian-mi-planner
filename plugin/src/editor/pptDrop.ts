import type { Context } from '../contract';
import { folderBody, notesRoot } from '../core/noteTree';
import { ensureFolderNote, pendingChild } from '../data/folderNotes';
import { showPptDrop } from '../views/pptDrop';
import type { EditorSelection } from './keys';
import { attachNoteFiles, inspectPpt } from './paste';

interface Target {
  path:string;
  current():string | undefined;
  insert(selection:EditorSelection|null, markdown:string):void;
}

const targets = new WeakMap<HTMLElement,Target>();

export function registerPptTarget(root:HTMLElement,target:Target,signal:AbortSignal) {
  targets.set(root,target);
  signal.addEventListener('abort',()=>targets.delete(root),{once:true});
}

// A folder conversion remounts all columns. Follow only the original pane and column.
function columns(host:HTMLElement,path:string) {
  return [...host.querySelectorAll<HTMLElement>('.le')].map(el=>targets.get(el)).filter(
    (target):target is Target => target?.path === path);
}

function afterMove(host:HTMLElement,path:string,column:number):Promise<Target> {
  return new Promise((resolve,reject)=>{
    const observer = new MutationObserver(check);
    const timer = setTimeout(()=>{
      observer.disconnect();
      reject(Error('이동한 노트를 찾지 못했어요. 노트를 다시 여세요.'));
    },5000);
    function check() {
      const target = columns(host,path)[column];
      if (target) {
        clearTimeout(timer);
        observer.disconnect();
        resolve(target);
      }
    }
    observer.observe(host,{childList:true,subtree:true});
    check();
  });
}

export async function offerPpt(root:HTMLElement,ctx:Context,selection:EditorSelection|null,files:File[]) {
  const host = root.closest<HTMLElement>('.mi-root')!;
  const origin = targets.get(root)!;
  const before = origin.current();
  const column = columns(host,origin.path).indexOf(origin);
  const decks = await inspectPpt(files,ctx.filePath);
  if (!root.isConnected || before === undefined) throw Error('노트가 바뀌었어요. 위치를 확인하고 다시 넣으세요.');
  let target = origin;
  const check = () => {
    if (!host.isConnected || target.current() !== before) throw Error('본문이 바뀌었어요. 위치를 확인하고 다시 넣으세요.');
  };
  showPptDrop(host,decks,origin.path.startsWith(notesRoot+'/'),async mode=>{
    check();
    let folder:string|undefined;
    if (mode !== 'link') {
      folder = 'MI/첨부';
      if (target.path.startsWith(notesRoot+'/')) {
        if (ctx.data.tree?.kind(target.path) !== 'file') throw Error('노트 위치를 확인하고 다시 넣으세요.');
        folder = await ensureFolderNote(ctx,target.path);
        const path = folderBody(folder);
        if (path !== target.path) target = await afterMove(host,path,column);
        check();
      }
    }
    let child = '';
    const md = await attachNoteFiles(ctx.data,files,{decks,folder,
      onChild: mode === 'child' ? path => { child = path; } : undefined});
    if (child) {
      pendingChild.set(ctx.data,child);
      ctx.refresh();
    }
    if (!md) return () => {};
    check();
    // The modal must release focus before the editor can restore the caret.
    return () => {
      try { check(); target.insert(selection,md); }
      catch (error) { ctx.notify(error instanceof Error ? error.message : '링크를 넣지 못했어요. 본문을 확인하세요.'); }
    };
  });
}
