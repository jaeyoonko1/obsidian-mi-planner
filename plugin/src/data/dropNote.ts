import type { Context, Data, DropResult } from '../contract';
import { createIssuePage } from '../actions';
import { extension, inNoteTree, notesRoot } from '../core/noteTree';
import { saveOpenNotes } from './folderNotes';

const stale = '노트가 바뀌었어요. 다시 확인하고 놓으세요.';

export async function prepareNoteDrop(data:Data,path?:string) {
  if (!path) return;
  if (!inNoteTree(path) || !/\.md$/i.test(path)) throw Error(stale);
  const id = data.noteIdAt?.(path);
  await saveOpenNotes(data,path);
  const before = await data.read(path);
  if (before===null || id!==data.noteIdAt?.(path)) throw Error(stale);
  return {path,id,before};
}

export async function putNoteDrop(ctx:Context,target:Awaited<ReturnType<typeof prepareNoteDrop>>,
  name:string,content:string):Promise<DropResult> {
  const {data} = ctx;
  let path:string;
  if (target) {
    path = target.path;
    await saveOpenNotes(data,path);
    const {before,id} = target;
    if (id!==data.noteIdAt?.(path)) throw Error(stale);
    const eol = before.match(/\r\n?|\n/)?.[0] ?? '\n';
    const gap = !before || /[\r\n]$/.test(before) ? '' : eol;
    const text = before+gap+content.replace(/\r\n?|\n/g,eol)+eol;
    await data.commit('노트에 파일 넣기',[{path,expected:before,text}],{note:path});
  } else {
    const stem = name.slice(0,name.length-extension(name).length).trim().replace(/[. ]+$/,'') || name;
    let title = stem;
    for (let i=2; ;i++) {
      const base = notesRoot+'/'+title;
      if (!data.tree?.kind(base) && !data.tree?.kind(base+'.md') && await data.read(base+'.md')===null) break;
      title = stem+' ('+i+')';
    }
    path = (await createIssuePage(ctx,title,notesRoot,'',undefined,content+'\n')).path;
  }
  // Only a cancelled creation is abandoned. A confirmed drop uses normal tree redo.
  const cancellation = target ? undefined : data.captureUndo?.(path);
  const history = target || cancellation ? data.captureUndo?.() : undefined;
  return {path,async undo(cancel=false){
    await saveOpenNotes(data,path);
    if (!history) throw Error('되돌릴 기록이 없어요. 노트를 확인하세요.');
    await (cancel && cancellation ? cancellation : history).run();
  }};
}

// Remove only successfully undone entries so a retry cannot repeat an earlier restore.
export async function undoDrops(results:DropResult[],cancel=false) {
  while (results.length) {
    await results.at(-1)!.undo(cancel);
    results.pop();
  }
}
