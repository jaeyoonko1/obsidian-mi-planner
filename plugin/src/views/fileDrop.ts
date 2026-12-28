import type { Context, DropResult } from '../contract';
import { escapeHtml } from '../core/markdown/sanitize';
import { basename, type Zone } from '../core/noteTree';
import { undoToast } from '../ui/undoToast';
import { showDialog } from './structure/dialogs';

export function showFileDrop(host:HTMLElement, ctx:Context, transfer:DataTransfer, target:string,
  zone:Zone, location:string, focus:(path:string)=>void) {
  if (host.querySelector('.mi-file-drop[open]')) return;
  const files:{name:string;path:string}[] = [], skipped:string[] = [];
  const items = Array.from(transfer.items).filter(item=>item.kind==='file');
  let folder = false;
  Array.from(transfer.files).forEach((file,i)=>{
    const directory = items[i]?.webkitGetAsEntry?.()?.isDirectory;
    if (directory) folder = true;
    const path = ctx.filePath?.(file);
    if (directory || !path || !/\.(?:html?|pptx?|potx|pdf|md)$/i.test(file.name)) skipped.push(file.name);
    else files.push({name:file.name,path});
  });
  if (skipped.length || !files.length) ctx.notify((folder ? '폴더는 넣을 수 없어요. ' : '') +
    (skipped.length ? '넣지 못한 파일은 다음과 같아요. '+skipped.join(', ') : '파일 탐색기에서 파일을 끌어 놓으세요.'));
  if (!files.length) return;

  const label = files.length===1 ? files[0].name : '파일 '+files.length+'개';
  const body = '<strong>'+escapeHtml(label)+'</strong><p>'+escapeHtml(location)+'</p>'+
    '<p>옮기면 원본은 휴지통으로 가요.</p><p role="status" hidden></p>';
  const results:DropResult[] = [];
  let copying = false;
  const dialog = showDialog(host,'파일 넣기',body,async (form,submitter)=>{
    copying = submitter===copy;
    for (const button of form.querySelectorAll('button')) button.disabled = true;
    status.hidden = false;
    let anchor = target, position = zone;
    for (const [index,file] of files.entries()) {
      status.textContent = '넣는 중이에요. '+(index+1)+' / '+files.length;
      try {
        const result = await ctx.data.tree!.drop(ctx,file,anchor,position,copying);
        results.push(result);
        // The first insert may have converted the target note to a folder.
        anchor = result.path;
        position = 'a';
      } catch (error) {
        const reason = error instanceof Error && /[가-힣]/.test(error.message) && !('code' in error)
          ? error.message : '파일 위치와 읽기·쓰기 권한을 확인하세요.';
        ctx.notify(file.name+'을 넣지 못했어요. '+reason);
      }
    }
  },'옮기기');
  dialog.classList.add('mi-ppt-drop','mi-file-drop');
  const status = dialog.querySelector<HTMLElement>('[role=status]')!;
  const move = dialog.querySelector<HTMLButtonElement>('[type=submit]')!;
  const copy = host.ownerDocument.createElement('button');
  copy.type = 'submit';
  copy.className = 'btn';
  copy.textContent = '복사하기';
  move.before(copy);
  move.focus();
  dialog.addEventListener('keydown',event=>{
    if (event.isComposing || event.keyCode===229) {
      event.stopPropagation();
      if (event.key==='Enter') event.preventDefault();
    }
  },true);
  dialog.addEventListener('close',()=>{
    const last = results.at(-1);
    if (!last) return;
    focus(last.path);
    const title = results.length===1 ? '‹'+basename(last.path)+'›을 ' : '파일 '+results.length+'개를 ';
    const copied = copying || results.every(result=>result.warning);
    undoToast(ctx,title+(copied ? '복사했어요' : results.some(result=>result.warning) ? '넣었어요' : '옮겼어요'),async()=>{
      for (const result of results.reverse()) await result.undo();
      focus(target);
    });
  },{once:true});
}
