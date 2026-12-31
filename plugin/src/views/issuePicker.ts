import type { Context, Issue } from '../contract';
import { quickFields, type NoteDay } from '../actions';
import { addDays } from '../core/dates';
import { nextIssueId } from '../data/stateFiles';
import { issueChoices, issueIdsIn, type IssueChoice } from '../core/noteIssue';
import { createNoteIssue, linkNoteIssue } from '../data/noteIssue';
import { bindTopLayerMotion } from '../ui/motion';
import { ring } from '../ui/ring';
import { issueTone } from '../ui/tones';
import { undoToast } from '../ui/undoToast';
import { drawIcons, esc, icon } from '../util/dom';
import { rememberFocus } from './palette';
import { dateLabel, dueLabel, issueDate } from './issueInline';

export function issueWhen(issue: Partial<Issue>, today: string): string {
  const date = issue.due || issue.planned;
  if (!date) return '';
  const mode = !issue.due || !issue.id ? 'planned' : issue.status === 'done' ? 'done' : 'list';
  return (issue.due ? '납기 ' : '할 날 ') + issueDate(date,today,mode);
}

export function pickerRows(choices: IssueChoice[], active: number, idPrefix: string, today: string, tone:(issue:Issue)=>number): string {
  return choices.map(({group,title,issue,disabled,fields}, i) => {
    const heading = group && group !== choices[i-1]?.group ? '<div class="mi-issue-group" role="presentation">' + esc(group) + '</div>' : '';
    const meta = fields && [issueWhen(fields,today),fields.requester,fields.labels?.map(label=>'#'+label).join(' '),
      fields.mark === 'urgent' && '!',fields.fields?.f_product,fields.parent].filter(Boolean).join(' · ');
    const content = issue ? ring(issue.status,tone(issue)) + '<span class="mi-issue-meta">' + esc(issue.id) + '</span>' +
      '<span class="mi-issue-title">' + esc(title) + '</span><span class="mi-issue-meta">' + (issue.due ? '납기 ' + dueLabel(issue,today) : issue.planned ? '할 날 ' + dateLabel(issue.planned,today,'planned') : '') + '</span>' :
      icon('plus','xs') + '<span class="mi-issue-title"><span class="mi-issue-new">새 이슈</span>  ' + esc(title) + '</span>' +
      (meta ? '<span class="mi-issue-meta">' + esc(meta) + '</span>' : '');
    return heading + '<button type="button" class="mi-issue-option" role="option" tabindex="-1" id="' + esc(idPrefix+i) +
      '" data-option="' + i + '" aria-selected="' + (i === active) + '"' + (disabled ? ' disabled' : '') + '>' + content + '</button>';
  }).join('');
}

export function pickerFoot(choice: IssueChoice | undefined, day: NoteDay, mode: 'link' | 'insert', nextId: string): string {
  const fresh = choice?.kind === 'new';
  const link = mode === 'link';
  const disabled = !choice || choice.disabled || !choice.title.trim();
  const outcome = disabled ? choice?.error || '제목을 치면 만들거나 찾아요' : fresh ? nextId + ' · 할 날' :
    (link ? '이 노트에 ' : '이 줄에 ') + choice.issue!.id + (link ? ' 연결' : ' 넣기');
  const verb = fresh ? (link ? '만들고 연결' : '만들고 넣기') : (link ? '연결' : '글에 넣기');
  const days = fresh && !disabled ? '<div class="seg" role="group" aria-label="할 날">' +
    Object.entries({today:'오늘',tomorrow:'내일',none:'없음'}).map(([key,label]) =>
      '<button type="button" data-day="' + key + '" aria-pressed="' + (day === key) + '"' +
      (day === key ? ' class="on"' : '') + '>' + label + '</button>').join('') + '</div>' : '';
  return '<span>' + esc(outcome) + '</span>' + days + '<button type="button" class="btn pri" data-commit' +
    (disabled ? ' disabled' : '') + '>' + verb + ' <span aria-hidden="true">↵</span></button>';
}

export function issueSaved(ctx: Context, label: string, message: string): void {
  const entry = ctx.data.captureUndo?.();
  if (entry?.label === label) undoToast(ctx,message,entry.run);
  else ctx.notify(message);
}

export function openIssuePicker(ctx: Context, noteId: string, anchor: HTMLElement): void {
  const {data,today} = ctx;
  const note = data.notes.get(noteId);
  const root = anchor.closest<HTMLElement>('.mi-root');
  if (!note || !root || !anchor.isConnected) return;
  const doc = anchor.ownerDocument;
  const win = doc.defaultView!;
  const restore = rememberFocus(doc.activeElement as HTMLElement | null);
  let seen = note.issue;
  const pop = doc.createElement('div');
  pop.className = 'mi-issue-picker';
  pop.popover = 'auto';
  pop.setAttribute('role','dialog');
  pop.setAttribute('aria-label','이슈 연결');
  pop.innerHTML = '<label class="mi-issue-search">' + icon('search') +
    '<input role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="mi-issue-options" ' +
    'aria-label="이슈 찾기 또는 새 제목" placeholder="이슈 찾기 또는 새 제목" autocomplete="off"></label>' +
    '<div class="mi-issue-list" id="mi-issue-options" role="listbox" aria-label="이슈"></div>' +
    '<div class="mi-issue-foot"></div>';
  doc.querySelector('.mi-issue-picker.mi-closing')?.remove();
  root.append(pop);
  drawIcons(pop);
  const input = pop.querySelector('input')!;
  const list = pop.querySelector<HTMLElement>('.mi-issue-list')!;
  const foot = pop.querySelector<HTMLElement>('.mi-issue-foot')!;
  const recent = data.recentFiles(8,'issue').map(file => file.id);
  let mentioned: string[] = [];
  let nextId = '';
  let choices: IssueChoice[] = [];
  let active = 0;
  let day: NoteDay = 'today';
  let saving = false;
  let composing = false;
  input.addEventListener('compositionstart',()=>{ composing = true; });
  input.addEventListener('compositionend',()=>{ composing = false; });

  function position() {
    const rect = anchor.getBoundingClientRect();
    const gap = 6;
    const top = rect.bottom + gap + pop.offsetHeight <= win.innerHeight ? rect.bottom + gap : rect.top - gap - pop.offsetHeight;
    pop.style.left = Math.max(gap, Math.min(rect.left,win.innerWidth - pop.offsetWidth - gap)) + 'px';
    pop.style.top = Math.max(gap,top) + 'px';
  }
  function updateFoot() {
    foot.innerHTML = pickerFoot(choices[active],day,'link',nextId);
  }
  function select(index: number) {
    list.querySelector('[aria-selected=true]')?.setAttribute('aria-selected','false');
    active = index;
    const row = list.querySelector<HTMLElement>('[data-option="' + active + '"]')!;
    row.setAttribute('aria-selected','true');
    input.setAttribute('aria-activedescendant',row.id);
    updateFoot();
    row.scrollIntoView({block:'nearest'});
  }
  function search() {
    ({choices,active} = issueChoices({issues:data.issues,recent,mentioned,query:input.value,title:note!.title,exclude:seen},
      value=>quickFields(ctx,value)));
    list.innerHTML = pickerRows(choices,active,'mi-issue-option-',today,issue => issueTone(data,issue));
    drawIcons(list);
    list.scrollTop = 0;
    input.setAttribute('aria-activedescendant','mi-issue-option-' + active);
    updateFoot();
    position();
  }
  function failure(error: unknown) {
    console.warn('MI Planner note issue link failed.',noteId,error instanceof Error ? error.name : 'unknown');
    const message = error instanceof Error && /[가-힣]/.test(error.message) ? error.message : '연결하지 못했어요. 노트와 이슈를 확인하고 다시 시도하세요.';
    if (!pop.matches(':popover-open')) return ctx.notify(message);
    updateFoot();
    const alert = doc.createElement('span');
    alert.setAttribute('role','alert');
    alert.textContent = message;
    foot.prepend(alert);
    position();
  }
  async function commit(index: number) {
    const choice = choices[index];
    if (saving || composing || !choice || choice.disabled) return;
    saving = true;
    const submitted = input.value;
    try {
      if (choice.issue) {
        const id = choice.issue.id;
        await linkNoteIssue(ctx,noteId,id,seen);
        seen = id;
        issueSaved(ctx,id+' 연결',id+'에 연결했어요.');
      } else {
        const planned = day === 'today' ? today : day === 'tomorrow' ? addDays(today,1) : '';
        const {id} = await createNoteIssue(ctx,noteId,{...choice.fields,planned},seen);
        seen = id;
        issueSaved(ctx,id+' 만들고 연결',id+' 만들고 연결했어요.');
      }
      if (input.value !== submitted || composing) {
        if (!composing) search();
      } else if (pop.matches(':popover-open')) pop.hidePopover();
    } catch (error) {
      failure(error);
    } finally {
      saving = false;
    }
  }

  bindTopLayerMotion(pop);
  pop.addEventListener('beforetoggle', event => {
    if (event.newState !== 'closed') return;
    win.removeEventListener('resize',position);
    anchor.removeAttribute('aria-expanded');
    queueMicrotask(restore);
  });
  pop.addEventListener('keydown',event => {
    event.stopPropagation();
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') { event.preventDefault(); pop.hidePopover(); return; }
    if (event.target !== input || saving) return;
    if (event.key === 'Enter') { event.preventDefault(); void commit(active); }
    else if (choices.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      select((active + (event.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length);
    }
  });
  input.addEventListener('input',search);
  list.addEventListener('pointermove', event => {
    const row = (event.target as Element).closest<HTMLButtonElement>('[data-option]');
    if (row && !saving && !row.disabled && Number(row.dataset.option) !== active) select(Number(row.dataset.option));
  });
  pop.addEventListener('mousedown', event => { if ((event.target as Element).closest('button')) event.preventDefault(); });
  pop.addEventListener('click', event => {
    const button = (event.target as Element).closest('button');
    if (!button || saving) return;
    if (button.dataset.day) {
      day = button.dataset.day as NoteDay;
      updateFoot();
      input.focus({preventScroll:true});
    } else void commit(Number(button.dataset.option ?? active));
  });
  anchor.setAttribute('aria-expanded','true');
  pop.showPopover();
  win.addEventListener('resize',position);
  search();
  input.focus({preventScroll:true});
  void Promise.all([data.read(note.path),data.read('MI/.mi/ids.json')]).then(async ([text,ids]) => {
    const next = (await nextIssueId(data,JSON.parse(ids ?? '{}').T ?? 0)).id;
    if (!pop.matches(':popover-open') || saving) return;
    mentioned = issueIdsIn(text ?? '');
    nextId = next;
    if (!input.value && active === 0) search();
    else updateFoot();
  }).catch(failure);
}
