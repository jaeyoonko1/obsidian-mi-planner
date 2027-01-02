import type { Context, Data, DropResult, DropSource } from '../contract';
import { afterActions } from '../actions';
import { escapeHtml } from '../core/markdown/sanitize';
import { fileLink } from '../core/markdown/fileLink';
import { basename, nodePath, notesRoot, type Zone } from '../core/noteTree';
import { prepareNoteDrop, putNoteDrop, undoDrops } from '../data/dropNote';
import { dismissUndo, undoToast } from '../ui/undoToast';
import { showDialog } from './structure/dialogs';

const mb = 1024*1024;
const sizeText = (size:number) => size<1024 ? size+' B' : size<mb ? (size/1024).toFixed(1)+' KB' : (size/mb).toFixed(1)+' MB';
const excel = (file:DropSource)=>/\.xls[xm]?$/i.test(file.name);
const reason = (error:unknown) => error instanceof Error && /[가-힣]/.test(error.message) && !('code' in error)
  ? error.message : '파일 위치와 읽기·쓰기 권한을 확인하세요.';
const history = new WeakMap<Data,Array<()=>Promise<void>>>();
const preparing = new WeakSet<HTMLElement>();

/** A file that was renamed or edited since cannot go back yet. That later change is undone first. */
export function undoFileDrop(ctx:Context, later:()=>void) {
  const undo = history.get(ctx.data)?.at(-1);
  if (!undo) return false;
  dismissUndo(ctx);
  void undo().catch(later);
  return true;
}

export async function showFileDrop(host:HTMLElement, ctx:Context, transfer:DataTransfer, target:string,
  zone:Zone, location:string, focus:(path:string)=>void, notePath?:string) {
  const data = ctx.data, tree = data.tree;
  if (!tree || preparing.has(host) || host.querySelector('.mi-file-drop[open]')) return;
  preparing.add(host);
  const files:DropSource[] = [];
  let snapshot:Awaited<ReturnType<typeof prepareNoteDrop>>;
  try {
    // Chromium clears DataTransfer as soon as the event handler yields.
    const items = Array.from(transfer.items).filter(item=>item.kind==='file');
    const sources = Array.from(transfer.files,(file,i)=>({
      name:file.name,path:ctx.filePath?.(file) ?? '',folder:items[i]?.webkitGetAsEntry?.()?.isDirectory,
    }));
    snapshot = await prepareNoteDrop(data,notePath);
    for (const source of sources) {
      try {
        if (source.folder) throw Error('폴더는 넣을 수 없어요. 파일만 놓으세요.');
        if (/\.lnk$/i.test(source.name) && ctx.shortcutTarget) {
          const path = ctx.shortcutTarget(source.path);
          await tree.inspectDrop({name:basename(path.replace(/\\/g,'/')),path});
        }
        files.push(await tree.inspectDrop(source));
      } catch (error) { ctx.notify(source.name+' · '+reason(error)); }
    }
    if (!sources.length) ctx.notify('파일 탐색기에서 파일을 끌어 놓으세요.');
  } catch (error) { ctx.notify(reason(error)); return; }
  finally { preparing.delete(host); }
  if (!files.length || !host.isConnected) return;

  const books = files.filter(excel), root = target===notesRoot;
  const large = files.reduce((sum,file)=>sum+file.size!,0)>20*mb;
  const label = files.map(file=>escapeHtml(file.name)+' ('+sizeText(file.size!)+')').join(', ');
  const body = '<strong>'+label+'</strong><p>'+escapeHtml(location)+'</p>'+
    (large ? '<p>볼트에 넣으면 백업과 동기화도 그만큼 커져요.</p>' : '')+
    '<p>옮기면 볼트 밖 원본은 휴지통으로 가요.</p>'+
    (!root && !notePath ? '<p>링크와 표는 새 노트에 넣어요.</p>' : '')+
    (books.length ? '<p data-book>시트를 확인하고 있어요.</p>' : '')+
    '<p role="status" hidden></p>';
  const results:DropResult[] = [], controller = new AbortController();
  const converted = new Map<string,string>();
  let action = '', running = false;
  const dialog = showDialog(host,'파일 넣기',body,async (form,submitter)=>{
    running = true;
    action = submitter===link ? '링크를 넣었어요' : submitter===table ? '표를 넣었어요' :
      submitter===move ? '옮겼어요' : '복사했어요';
    const writing = submitter===link || submitter===table;
    for (const button of form.querySelectorAll<HTMLButtonElement>('[type=submit]')) button.disabled = true;
    cancel.focus();
    status.hidden = false;
    const {signal} = controller;
    if (snapshot && !writing && await data.read(snapshot.path)!==snapshot.before) {
      ctx.notify('노트가 바뀌었어요. 다시 확인하고 놓으세요.');
      return;
    }
    const inputs = submitter===table ? books : files;
    let anchor = target, position = zone;
    const lines:string[] = [];
    for (const [index,file] of inputs.entries()) {
      if (signal.aborted) break;
      const prefix = file.name+' · '+(index+1)+' / '+inputs.length;
      status.textContent = prefix;
      try {
        if (writing) {
          await tree.inspectDrop(file);
          if (signal.aborted) break;
          const text = submitter===link ? fileLink(file.name,file.path,file.local) : converted.get(file.path)!;
          if (snapshot) lines.push(text);
          else results.push(await putNoteDrop(ctx,undefined,file.name,text));
        } else {
          const result = await tree.drop(ctx,file,anchor,position,submitter!==move,{signal,
            progress:bytes=>{ status.textContent = prefix+' · '+Math.floor(bytes*100/(file.size || 1))+'%'; }});
          results.push(result);
          anchor = result.path;
          position = 'a';
        }
      } catch (error) { ctx.notify(file.name+' · '+reason(error)); }
    }
    if (lines.length && !signal.aborted) {
      try { results.push(await putNoteDrop(ctx,snapshot,files[0].name,lines.join(submitter===link?'\n':'\n\n'))); }
      catch (error) { ctx.notify(reason(error)); }
    }
    if (signal.aborted) {
      try { await undoDrops(results,true); ctx.notify('파일 넣기를 취소했어요.'); }
      catch (error) { ctx.notify('일부 파일이 남았어요. '+reason(error)); }
    }
  },files.every(file=>/\.html?$/i.test(file.name)) ? 'HTML 페이지로 복사하기' : '복사하기');
  dialog.classList.add('mi-ppt-drop','mi-file-drop');
  const status = dialog.querySelector<HTMLElement>('[role=status]')!;
  const copy = dialog.querySelector<HTMLButtonElement>('[type=submit]')!;
  const cancel = dialog.querySelector<HTMLButtonElement>('.mf [data-close]')!;
  function choice(title:string) {
    const button = host.ownerDocument.createElement('button');
    button.type = 'submit';
    button.className = 'btn';
    button.textContent = title;
    copy.parentElement!.append(button);
    return button;
  }
  const move = choice('옮기기'), link = choice('노트에 링크만'), table = books.length ? choice('표로 넣기') : null;
  copy.parentElement!.append(cancel);
  function primary(button:HTMLButtonElement) {
    dialog.querySelector('.pri')?.classList.remove('pri');
    button.classList.add('pri');
    button.focus();
  }
  const checkingDefault = !!table && root && !large && books.length===files.length;
  if (checkingDefault) {
    status.hidden = false;
    status.tabIndex = -1;
    status.focus();
  } else primary(large ? link : copy);
  const stop = () => { if (running) controller.abort(); };
  dialog.addEventListener('cancel',stop);
  dialog.addEventListener('click',event=>{if ((event.target as Element).closest('[data-close]')) stop()});
  dialog.addEventListener('keydown',event=>{
    if (event.isComposing || event.keyCode===229) {
      event.stopPropagation();
      if (event.key==='Enter' || event.key==='Escape') event.preventDefault();
    }
  },true);
  dialog.addEventListener('close',()=>{
    controller.abort();
    const last = results.at(-1);
    if (!last) return;
    focus(nodePath(last.path));
    const title = results.length===1 ? '‹'+basename(last.path)+'› ' : '파일 '+results.length+'개를 ';
    const stack = history.get(data) ?? [];
    const undo = ()=>afterActions(data,async()=>{
      if (!results.length) throw Error('이미 되돌린 파일이에요. 목록을 확인하세요.');
      if (stack.at(-1)!==undo) throw Error('최근에 넣은 파일부터 되돌리세요.');
      await undoDrops(results);
      stack.pop();
      ctx.refresh();
      focus(target);
    });
    stack.push(undo);
    if (stack.length>50) stack.shift();
    history.set(data,stack);
    undoToast(ctx,title+(results.some(result=>result.warning) ? '넣었어요' : action),
      ()=>undo().catch(error=>ctx.notify(reason(error))));
  },{once:true});
  if (!table) return;
  table.disabled = true;
  const info = dialog.querySelector<HTMLElement>('[data-book]')!;
  for (const book of books) {
    const parsed = await tree.dropTable(book);
    if (!dialog.open || running) return;
    if (!parsed.text) {
      info.textContent = book.name+' · '+parsed.reason;
      if (checkingDefault && dialog.ownerDocument.activeElement===status) primary(copy);
      return;
    }
    converted.set(book.path,parsed.text);
  }
  info.textContent = (books.length!==files.length ? '표로 넣기는 엑셀 파일만 넣어요. ' : '')+
    '수식은 저장된 값으로 넣어요. 원본과 연결되지 않아요.';
  table.disabled = false;
  if (checkingDefault && dialog.ownerDocument.activeElement===status) primary(table);
}
