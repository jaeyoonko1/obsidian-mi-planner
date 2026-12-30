import { miNotice } from '../ui/notice';
import type { Context } from '../contract';
import { todayCounts, todaySummary } from '../core/today';
import { DENSITIES, type Density } from '../settings';
import { esc } from '../util/dom';

export function counts(ctx: Context) {
  return todayCounts(ctx.data.issues.values(), ctx.today);
}

const rendered = new WeakMap<HTMLElement, { ctx: Context; markup: string }>();

export function renderStatusbar(host: HTMLElement, ctx: Context, density: Density, saving: string): void {
  const totals = counts(ctx);
  const markup = `<span class="dot" aria-hidden="true"></span><span>${esc(saving)}</span><span>·</span><span>${todaySummary(totals)}</span>${totals.overdue ? `<span class="red">지남 ${totals.overdue}</span>` : ''}<span>·</span><button type="button" class="btn ghost" aria-label="밀도 바꾸기">${DENSITIES[density]}</button>`;
  const previous = rendered.get(host);
  if (ctx.data.problems?.size) rendered.delete(host);
  else if (previous?.ctx === ctx && previous.markup === markup && host.childElementCount) return;
  else rendered.set(host, { ctx, markup });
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
      form.createEl('h2',{cls:'mh',text:'못 읽은 파일'});
      const list = form.createDiv({cls:'mb'});
      for (const [path,reason] of problems) {
        const row = list.createEl('p');
        row.createSpan({text:path + ' · ' + reason + ' '});
        row.createEl('button',{cls:'btn',text:'원문 열기',attr:{type:'button'}}).onclick = () => {
          dialog.close();
          ctx.source(path);
        };
      }
      form.createEl('button',{cls:'btn',text:'닫기',attr:{type:'submit'}});
      dialog.onclose = () => dialog.remove();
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
