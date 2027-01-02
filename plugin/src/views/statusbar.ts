import { miNotice } from '../ui/notice';
import type { Context } from '../contract';
import { todayCounts, todaySummary } from '../core/today';
import { DENSITIES, type Density } from '../settings';
import { esc } from '../util/dom';

type Totals = ReturnType<typeof todayCounts>;
const summaries = new WeakMap<Context['data'], {day:string; me:string; all:boolean; marked:boolean; totals:Totals}>();
const watching = new WeakSet<Context['data']>();

export function counts(ctx: Context) {
  const {data,today,me} = ctx;
  const {all,marked} = data.state('todayScope',{all:false,marked:false}) ?? {all:true,marked:false};
  const prior = summaries.get(data);
  if (prior && prior.day === today && prior.me === me && prior.all === all && prior.marked === marked) return prior.totals;
  const totals = todayCounts(data.issues.values(), today, me, {all,marked});
  if (typeof data.subscribe === 'function' && !watching.has(data)) {
    watching.add(data);
    data.subscribe(() => { summaries.delete(data); });
  }
  if (watching.has(data)) summaries.set(data,{day:today,me,all,marked,totals});
  return totals;
}

const rendered = new WeakMap<HTMLElement, { ctx: Context; markup: string; problemCount: number }>();

export function renderStatusbar(host: HTMLElement, ctx: Context, density: Density, saving: string): void {
  const totals = counts(ctx);
  const markup = `<span class="dot" data-saved="${saving.startsWith('곧 저장') ? 'soon' : saving==='저장됨'}" aria-hidden="true"></span><span>${esc(saving)}</span><span>·</span><span>${todaySummary(totals)}</span>${totals.overdue ? `<span class="red">지남 ${totals.overdue}</span>` : ''}<button type="button" class="btn ghost" aria-label="밀도 바꾸기">${DENSITIES[density]}</button><span data-words hidden></span>`;
  const previous = rendered.get(host);
  const problemCount = ctx.data.problems?.size ?? 0;
  if (previous?.ctx === ctx && previous.markup === markup && previous.problemCount === problemCount && host.childElementCount) return;
  rendered.set(host, { ctx, markup, problemCount });
  host.innerHTML = markup;
  host.querySelector('button')?.addEventListener('click', () => ctx.action('density'));
  const problems = ctx.data.problems;
  if (problems?.size) {
    const button = host.createEl('button',{cls:'btn ghost',text:'못 읽은 파일 ' + problems.size + '개',attr:{type:'button'}});
    button.onclick = () => {
      const dialog = host.ownerDocument.createElement('dialog');
      dialog.className = 'mod mi-structure-dialog';
      dialog.setAttribute('aria-label','못 읽은 파일');
      const form = dialog.createEl('form',{cls:'mi-structure-form',attr:{method:'dialog'}});
      const header = form.createDiv({cls:'mh'});
      header.createEl('h2',{text:'못 읽은 파일'});
      header.createEl('button',{cls:'mi-dialog-close',text:'×',attr:{type:'button','aria-label':'닫기'}}).onclick = () => dialog.close();
      const list = form.createDiv({cls:'mb'});
      for (const [path,reason] of ctx.data.problems ?? []) {
        const row = list.createEl('p');
        row.createSpan({text:path + ' · ' + reason + ' '});
        row.createEl('button',{cls:'btn',text:'원문 열기',attr:{type:'button'}}).onclick = () => {
          dialog.close();
          ctx.source(path);
        };
      }
      const footer = form.createDiv({cls:'mf'});
      footer.createSpan({cls:'sp'});
      footer.createEl('button',{cls:'btn pri',text:'닫기',attr:{type:'submit'}});
      dialog.onclose = () => {
        dialog.remove();
        // Ctrl+K and the other keys belong to the page, not to this button.
        const doc = host.ownerDocument;
        if (doc.activeElement === button || doc.activeElement === doc.body)
          doc.querySelector<HTMLElement>('.workspace-leaf.mod-active .mi-root')?.focus({preventScroll:true});
      };
      host.append(dialog);
      dialog.showModal();
    };
  }
}

export function draftNotice(doc: Document,ctx: Context,paths: string[]) {
  if (!paths.length) return;
  const fragment = doc.createDocumentFragment();
  const body = fragment.createDiv();
  body.createEl('strong',{text:'저장하지 못한 초안이 있어요.'});
  const rows = new Map<string,HTMLElement>();
  for (const path of paths) {
    const row = body.createDiv();
    rows.set(path,row);
    row.createSpan({text:path + ' '});
    row.createEl('button',{cls:'btn',text:'열기',attr:{type:'button'}}).onclick = event => {
      event.stopPropagation();
      const day = /^MI\/일지\/\d{4}\/(\d{4}-\d\d-\d\d)\.md$/.exec(path);
      if (day) void ctx.open('day',day[1]);
      else {
        const id = ctx.data.documentIdAt?.(path);
        if (id) void ctx.open('note',id);
        else {
          const record = [...ctx.data.drafts!.states].find(item=>item.path===path);
          const text = row.createEl('textarea',{attr:{readonly:'', 'aria-label':'복구할 초안'}});
          text.value = record?.draft?.text ?? '';
          text.select();
          ctx.notify('원문을 찾을 수 없어요. 초안을 복사해 새 노트에 붙여 넣으세요.');
        }
      }
    };
  }
  const notice = miNotice(fragment,0);
  return () => {
    if (!body.isConnected || !rows.size) return;
    const pending = new Set([...ctx.data.drafts!.states].filter(entry=>entry.draft).map(entry=>entry.path));
    for (const [path,row] of rows) if (!pending.has(path)) {
      row.remove();
      rows.delete(path);
    }
    if (!rows.size) notice.hide();
  };
}

/** Native word count only observes MarkdownView. Count the active MI body after typing settles. */
export function watchWordCount(status:HTMLElement) {
  let pane:HTMLElement | undefined;
  let timer:ReturnType<typeof setTimeout> | undefined;
  let label = '';
  function paint() {
    const target = status.querySelector<HTMLElement>('[data-words]');
    if (!target) return;
    target.hidden = !label;
    if (target.textContent!==label) target.textContent = label;
  }
  function count() {
    const body = pane?.querySelector('.mi-jr:not(.mi-ghost) .jr-sheet:not(.mi-ghost,[hidden]) .jr-day.selected .jr-editor, .mi-note [data-editor-host], .mi-day [data-editor-host]');
    if (!body?.querySelector('.le')) label = '';
    else {
      const lines = [...body.querySelectorAll('.le .le-t, .le .note-excel-grid td')];
      const text = lines.map(el=>el.textContent).join('\n').replace(/[\u200b\ufeff]/g,'');
      const words = text.match(/\S+/gu)?.length ?? 0;
      label = words.toLocaleString('ko-KR')+'개 단어 · '+[...text].length.toLocaleString('ko-KR')+'개 문자';
    }
    paint();
  }
  function bodyChanged(record:MutationRecord) {
    const el = record.target.nodeType===1 ? record.target as Element : record.target.parentElement;
    if (record.type==='attributes') return el?.matches('.jr-day,.jr-sheet,.mi-jr');
    if (el?.closest('.le,.jr-editor,[data-editor-host]')) return true;
    return [...record.addedNodes,...record.removedNodes].some(node=>node.nodeType===1 &&
      ((node as Element).matches('.le,.mi-note,.mi-jr,.jr-day') || (node as Element).querySelector('.le')));
  }
  const observer = new MutationObserver(records=>{
    if (!records.some(bodyChanged)) return;
    clearTimeout(timer);
    timer = setTimeout(count,150);
  });
  return {
    update(next?:HTMLElement) {
      if (pane===next) { paint(); return; }
      observer.disconnect();
      clearTimeout(timer);
      pane = next;
      if (pane) observer.observe(pane,{childList:true,characterData:true,subtree:true,attributeFilter:['class','hidden','data-ref']});
      count();
    },
    dispose() { observer.disconnect(); clearTimeout(timer); },
  };
}
