import type { Context } from '../contract';
import { journalItems, remainingItems, insertItem, itemSection, type JournalItem } from '../core/reportJournal';
import { reportCopy, reportDate, reportFolder, reportInfo } from '../core/weekReport';
import { readWeek } from '../views/reportFiles';
import { drawIcons, esc, icon } from '../util/dom';
import { historyNotice } from '../ui/notice';
import { saveReplacement, type FindEditor } from './findDocuments';

export function mountWeekNote(ctx:Context, editor:FindEditor, signal:AbortSignal,
  undoForEdit:()=>()=>Promise<void>) {
  const {root} = editor;
  const shell = root.closest<HTMLElement>('.mi-note');
  const links = shell?.querySelector('.mi-note-issue');
  const rail = root.querySelector<HTMLElement>('.mi-toc-rail');
  if (!shell || !links || !rail) return;
  const doc = root.ownerDocument;
  const noteId = shell.dataset.noteId!;
  const stack = root.querySelector<HTMLElement>('.col-stack')!;
  const copy = doc.createElement('button');
  copy.type = 'button';
  copy.className = 'btn pri';
  copy.dataset.reportCopy = '';
  const status = doc.createElement('span');
  status.className = 'meta mi-report-meta';
  links.before(copy);
  links.after(status);
  shell.classList.add('mi-week-note');
  const side = doc.createElement('div');
  side.className = 'mi-report-side';
  rail.before(side);
  const list = doc.createElement('section');
  list.className = 'mi-report-items';
  list.setAttribute('aria-label','일지에만 적은 일');
  side.append(rail,list);
  let items:JournalItem[] = [], visible:JournalItem[] = [];
  let busy = false, version = 0, lastMessage = '', loadMessage = '';
  let journalTimer:ReturnType<typeof setTimeout> | undefined;
  let copyTimer:ReturnType<typeof setTimeout> | undefined;
  let refreshTimer:ReturnType<typeof setTimeout> | undefined;
  let dismiss:(()=>void) | undefined;
  const date = reportDate(ctx.data.notes.get(noteId)?.title ?? '');
  const current = () => !signal.aborted && root.isConnected && editor.path.startsWith(reportFolder+'/');
  const ready = () => current() && !stack.hidden && !!stack.getClientRects().length &&
    !root.closest('[inert],.mi-ghost') && ctx.data.notes.get(noteId)?.path===editor.path;

  function copyLabel(done = false) {
    copy.innerHTML = done ? icon('ok','xs')+'복사됨' : icon('copy','xs')+'보고 복사';
    drawIcons(copy);
  }
  copyLabel();
  copy.addEventListener('click',async ()=>{
    if (!current()) return;
    const {plain,html} = reportCopy(editor.text());
    if (!plain) return ctx.notify('복사할 글이 없어요. 보고에 내용을 적으세요.');
    try {
      await doc.defaultView!.navigator.clipboard.write([new ClipboardItem({
        'text/html':new Blob([html],{type:'text/html'}),
        'text/plain':new Blob([plain],{type:'text/plain'}),
      })]);
    } catch {
      clearTimeout(copyTimer);
      copyLabel();
      ctx.notify('클립보드에 쓰지 못했어요. 권한을 확인하고 다시 시도하세요.');
      return;
    }
    if (signal.aborted) return;
    copyLabel(true);
    ctx.notify('이슈 번호와 링크는 빼고 복사했어요');
    clearTimeout(copyTimer);
    copyTimer = setTimeout(()=>copyLabel(),1800);
  },{signal});

  function paint(message = loadMessage) {
    if (!current()) return;
    const report = editor.text();
    const info = reportInfo(report);
    status.textContent = info ? info.scope+' · '+Number(info.time.slice(5,7))+'월 '+Number(info.time.slice(8,10))+
      '일 '+info.time.slice(11,16)+'에 모음'+(info.excluded ? ' · '+(info.scope==='나와 미지정' ? '다른 담당자 ' : '내 담당 외 ')+info.excluded+'건 뺌' : '') : '';
    if (!date) return;
    const next = remainingItems(items,report);
    if (message===lastMessage && list.childElementCount && next.length===visible.length && next.every((item,i)=>item===visible[i])) return;
    const focused = list.contains(doc.activeElement) ? Number((doc.activeElement as HTMLElement).dataset.addItem) : -1;
    lastMessage = message;
    visible = next;
    list.innerHTML = '<div class="mi-toc-cap">일지에만 적은 일 <span>'+visible.length+'</span></div>'+
      (message || !visible.length ? '<div class="meta">'+esc(message || '모두 보고에 넣었어요')+'</div>' :
        visible.map(({day,text,source},i)=>{
          const short = Number(day.slice(5,7))+'/'+Number(day.slice(8));
          // The lines below an item go along, so they are shown before the press.
          const under = source.split(/\r?\n/).slice(1).filter(line=>line.trim());
          const along = under.length ? '아래 '+under.length+'줄도 함께' : '';
          return '<button type="button" data-add-item="'+i+'" title="'+esc(['보고에 넣기',...under].join('\n'))+'" aria-label="'+
            esc([short,text,along,'보고에 넣기'].filter(Boolean).join(' '))+'"><time>'+short+'</time><span>'+esc(text)+
            (along ? '<small>'+along+'</small>' : '')+'</span>'+icon('plus','xs')+'</button>';
        }).join(''));
    drawIcons(list);
    if (focused>=0) (list.querySelectorAll('button')[Math.min(focused,visible.length-1)] ?? copy).focus({preventScroll:true});
  }

  async function load() {
    if (!date) return;
    const request = ++version;
    try {
      const week = await readWeek(ctx.data,date);
      if (request!==version || !current()) return;
      loadMessage = '';
      items = journalItems(date,week);
      paint();
    } catch {
      if (request!==version || !current()) return;
      items = [];
      loadMessage = '일지를 읽지 못했어요. 일지를 확인하고 다시 여세요.';
      paint();
    }
  }

  list.addEventListener('click',async event=>{
    const button = (event.target as Element).closest<HTMLButtonElement>('[data-add-item]');
    if (!button || busy || !date || !ready()) return;
    const item = visible[Number(button.dataset.addItem)];
    busy = true;
    try {
      // A journal draft can change in a split between rendering the button and activating it.
      const fresh = journalItems(date,await readWeek(ctx.data,date));
      if (!ready()) return;
      const before = editor.text();
      if (!remainingItems(fresh,before).some(row=>row.day===item.day && row.source===item.source)) {
        items = fresh;
        paint();
        return ctx.notify('글이 바뀌었어요. 넣을 줄을 다시 확인하세요.');
      }
      const after = insertItem(before,item.source);
      // The previous notice would undo an edit that is no longer the last one.
      dismiss?.();
      await saveReplacement(ctx.data,{id:noteId,path:editor.path,before,after},editor);
      if (!ready()) return;
      const undo = undoForEdit();
      version++;
      loadMessage = '';
      items = fresh;
      paint();
      if (!list.querySelector('button') && doc.activeElement===copy) stack.querySelector<HTMLElement>('.le')?.focus({preventScroll:true});
      dismiss = historyNotice('‘그 밖의 일’의 ‘'+itemSection(item.source)+'’에 넣었어요',{label:'되돌리기',async run(){
        if (!ready() || editor.text()!==after) return ctx.notify('보고가 바뀌었어요. 최근 편집을 확인하세요.');
        await undo();
        if (ready()) stack.querySelector<HTMLElement>('.le')?.focus({preventScroll:true});
      }});
    } catch (error) {
      ctx.notify(error instanceof Error ? error.message : '넣지 못했어요. 일지와 보고를 확인하세요.');
    } finally { busy = false; }
  },{signal});

  // Observe only the editable stack. Repainting the suggestions must never redraw the editor.
  const observer = new MutationObserver(()=>{
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(()=>paint(),100);
  });
  observer.observe(stack,{subtree:true,childList:true,characterData:true});
  function scheduleJournal() {
    clearTimeout(journalTimer);
    journalTimer = setTimeout(()=>void load(),250);
  }
  // The other pane may still be inside its save debounce.
  doc.addEventListener('beforeinput',event=>{
    if (date && (event.target as Element).closest?.('.mi-jr .le')) scheduleJournal();
  },{capture:true,signal});
  const stop = ctx.data.subscribe(path=>{
    if (path.startsWith('MI/일지/') && date) scheduleJournal();
    if (path===editor.path) queueMicrotask(()=>paint());
  });
  signal.addEventListener('abort',()=>{
    stop();
    observer.disconnect();
    clearTimeout(refreshTimer);
    clearTimeout(copyTimer);
    clearTimeout(journalTimer);
    dismiss?.();
    copy.remove();
    status.remove();
    shell.classList.remove('mi-week-note');
  },{once:true});
  list.hidden = !date;
  loadMessage = date ? '일지를 읽고 있어요' : '';
  paint();
  void load();
}
