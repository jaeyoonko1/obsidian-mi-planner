import { Menu } from 'obsidian';
import { quickAdd } from '../actions';
import type { Context, Issue } from '../contract';
import { addDays } from '../core/dates';
import { parseTaskTokens } from '../core/journal/promote';
import { ISSUE_MARK_LABELS, ISSUE_STATUS_LABELS } from '../core/model';
import { todayBucket, todayGroups, type TodayBucket } from '../core/today';
import { addRow, bindInline, editCell, type InlineField } from './issueInline';
import { offerUndo } from './structure/dialogs';
import { dateLabel, escapeHTML as esc, eventTarget, icon, icons, inspect, typing, dayName } from './today';
import { command, issueMenu, showMenu } from './todayMenu';
import { todayPlan } from './statusbar';

const titles = { late:'지남', today:'오늘', soon:'3일 안에', later:'이후' };
const buckets = Object.keys(titles) as TodayBucket[];
const guide = '<b>~내일</b> 날짜  <b>@이름</b> 요청한 사람  <b>제품:이름</b>  <b>!</b> 긴급';
const dateError = '날짜를 읽지 못했어요. ~내일이나 ~12/30처럼 적어 주세요';

function when(issue: Issue, bucket: TodayBucket, today: string): string {
  const {due, planned} = issue;
  const date = dateLabel(due,today);
  const late = `<span class="today-late">${date}</span>`;
  if (bucket === 'late') return late;
  if (bucket === 'today') return due && due !== today ? date + '까지' : '';
  if (planned <= today) return date;
  const deadline = due && due <= planned ? ', ' + (due < today ? late : due === planned ? '마감' : date + ' 마감') : '';
  return dateLabel(planned,today) + deadline;
}

function paint(row: HTMLElement, issue: Issue, bucket: TodayBucket, ctx: Context, step: string, done: boolean) {
  const status = ISSUE_STATUS_LABELS[done ? 'done' : issue.status];
  const meta = [!done && issue.status !== 'todo' && status, issue.assignee !== ctx.me && issue.assignee,
    issue.requester && issue.requester + ' 요청', step].filter(Boolean).join(' · ');
  const mark = issue.mark && ISSUE_MARK_LABELS[issue.mark];
  const date = when(issue,bucket,ctx.today);
  row.title = issue.id + ' · ' + issue.title;
  row.ariaLabel = [issue.title, status, mark, issue.assignee, issue.requester && issue.requester+' 요청', step,
    date.replace(/<[^>]*>/g,'') || '오늘'].filter(Boolean).join(', ');
  row.classList.toggle('done',done);
  row.dataset.iss = issue.id;
  row.dataset.bucket = bucket;
  row.dataset.planned = issue.planned;
  row.innerHTML = `<span role="gridcell"><button type="button" class="today-check" data-a="toggle" tabindex="-1" aria-label="${done?'완료 해제':'완료'}">${icon('ok')}</button></span>
    <span class="today-text" role="gridcell"><span class="today-title">${esc(issue.title)}</span>
      ${mark ? `<span class="today-mark ${issue.mark}" role="img" aria-label="${mark}" title="${mark}">${issue.mark === 'star' ? icon('star') : '!'}</span>` : ''}
      ${meta ? `<small>${esc(meta)}</small>` : ''}</span>
    <span class="today-end" role="gridcell"><span class="today-actions">
      <button type="button" data-a="tomorrow" tabindex="-1" title="내일로  T" aria-label="내일로 미루기">${icon('move')}</button>
      <button type="button" data-a="menu" tabindex="-1" title="더 보기" aria-label="할 일 메뉴" aria-haspopup="menu">${icon('more')}</button></span>
      <span class="today-when">${date}</span></span>`;
  icons(row);
}

export function mountTodayTasks(view: HTMLElement, ctx: Context, signal: AbortSignal, flush: () => Promise<void>, report: (error: unknown) => void) {
  const doc = view.ownerDocument;
  const list = view.querySelector<HTMLElement>('[data-tasks]')!;
  const scopeButton = view.querySelector<HTMLButtonElement>('[data-a=scope]')!;
  const saved = ctx.data.state('todayScope', {all:false, marked:false});
  const scope = {all:!ctx.me || !!saved?.all, marked:!!saved?.marked};
  let later = false;
  let more = false;
  let selected = '';
  let names = new Map<string,string>();
  const leaving = new Map<string, Issue>();
  const pending = new Set<string>();
  const nodes = new Map<string, HTMLElement>();
  const stamps = new Map<string, string>();
  const quick = `<div class="today-quick today-row">
    ${icon('plus')}<input id="qa" placeholder="새 할 일" aria-label="새 할 일" autocomplete="off" aria-describedby="today-hint">
    <button type="button" data-a="details" aria-haspopup="menu" aria-label="추가 옵션" title="추가 옵션">${icon('more')}</button>
    <div id="today-hint" class="today-hint" role="status">${guide}</div></div>
    <div class="today-compose" hidden>${addRow('이슈 추가')}<button type="button" data-a="close-add">접기</button></div>
    <div class="today-empty" hidden></div>`;
  list.innerHTML = buckets.map(key => `<section data-group="${key}">
    <div class="today-section"><span>${titles[key]}<small></small></span>
    ${key === 'later' ? '<button type="button" data-a="collapse">접기</button>' : ''}</div>
    <div role="grid" aria-label="${titles[key]}"></div>
    ${key === 'today' ? quick : ''}${key === 'late' || key === 'later' ? '<button type="button" class="today-more" data-a="more" hidden></button>' : ''}
    </section>`).join('');
  icons(list);
  const input = list.querySelector<HTMLInputElement>('#qa')!;
  const hint = list.querySelector<HTMLElement>('.today-hint')!;
  const empty = list.querySelector<HTMLElement>('.today-empty')!;
  const compose = list.querySelector<HTMLElement>('.today-compose')!;
  const sections = buckets.map(key => {
    const section = list.querySelector<HTMLElement>(`[data-group="${key}"]`)!;
    return {key,section,head:section.querySelector<HTMLElement>('.today-section')!, grid:section.querySelector<HTMLElement>('[role=grid]')!,
      expand:section.querySelector<HTMLButtonElement>('.today-more')};
  });
  const rows = () => [...list.querySelectorAll<HTMLElement>('[data-iss]')];
  function select(row: HTMLElement, inspect = true) {
    const previous = nodes.get(selected) ?? list.querySelector<HTMLElement>('[data-iss][tabindex="0"]');
    if (previous && previous !== row) {
      previous.tabIndex = -1;
      previous.ariaSelected = 'false';
    }
    selected = row.dataset.iss!;
    row.ariaSelected = 'true';
    row.tabIndex = 0;
    row.focus({preventScroll:true});
    row.scrollIntoView({block:'nearest'});
    if (inspect && ctx.selection.issue !== selected) ctx.select({issue:selected});
  }
  function draw() {
    if (signal.aborted) return;
    const active = doc.activeElement?.closest<HTMLElement>('[data-iss]');
    const focused = active && list.contains(active) ? active : null;
    const before = focused ? rows() : [];
    const editing = list.querySelector('[data-inline-editor]')?.closest<HTMLElement>('[data-iss]');
    const all = [...ctx.data.issues.values()];
    for (const id of leaving.keys()) {
      if (!pending.has(id) && ctx.data.issues.get(id)?.status !== 'done') leaving.delete(id);
    }
    const groups = todayGroups(leaving.size ? all.map(i => leaving.get(i.id) ?? i) : all, ctx.today, ctx.me, scope);
    const planned = todayPlan(ctx);
    scopeButton.title = `오늘 계획 ${planned.length} · 남음 ${planned.filter(i => i.status !== 'done').length}`;
    const keep = new Set<string>();
    const label = (scope.all ? '모두' : '내 담당') + (scope.marked ? ' · 중요' : '');
    const caption = scopeButton.querySelector('span')!;
    if (caption.textContent !== label) caption.textContent = label;
    view.querySelector('.today-scroll')!.classList.toggle('today-marked',scope.marked);
    for (const {key,section,head,grid,expand} of sections) {
      const group = groups[key];
      const held = editing?.parentElement === grid;
      const count = group.filter(i => !leaving.has(i.id)).length;
      const collapsed = key === 'later' && !later && !held;
      section.hidden = key !== 'today' && !group.length && !held;
      head.hidden = collapsed;
      const size = head.querySelector('small')!;
      if (size.textContent !== String(count || '')) size.textContent = String(count || '');
      const cut = key === 'late' && !more && group.length > 5;
      if (expand) {
        expand.hidden = !(cut || collapsed);
        const text = cut ? `${group.length-5}개 더 보기` : `이후 ${count}개 보기`;
        if (expand.textContent !== text) expand.textContent = text;
      }
      const visible = collapsed ? [] : cut ? group.slice(0,5) : group;
      const wanted = new Set(visible.map(i=>i.id));
      for (const child of [...grid.children] as HTMLElement[]) {
        if (child !== editing && !wanted.has(child.dataset.iss!)) child.remove();
      }
      let cursor = grid.firstElementChild;
      for (const issue of visible) {
        const id = issue.id;
        keep.add(id);
        let row = nodes.get(id);
        if (row && row === editing) {
          if (held) cursor = row.nextElementSibling;
          continue;
        }
        if (!row) {
          row = doc.createElement('div');
          row.className = 'today-row today-task';
          row.setAttribute('role','row');
          row.tabIndex = -1;
          nodes.set(id,row);
        }
        const step = names.get(issue.step) ?? '';
        const done = leaving.has(id);
        const stamp = JSON.stringify([key,issue.title,issue.status,issue.mark,issue.assignee,issue.requester,step,issue.due,issue.planned,done]);
        if (stamps.get(id) !== stamp) {
          paint(row, issue, key, ctx, step, done);
          stamps.set(id,stamp);
        }
        if (cursor !== row) grid.insertBefore(row,cursor);
        cursor = row.nextElementSibling;
      }
    }
    for (const [id,row] of nodes) {
      if (keep.has(id) || row === editing) continue;
      row.remove();
      nodes.delete(id);
      stamps.delete(id);
    }
    empty.hidden = !!(groups.late.length || groups.today.length);
    if (!empty.hidden) {
      const finished = all.some(i=>i.level==='issue' && i.status==='done' && (scope.all || !i.assignee || i.assignee===ctx.me));
      empty.innerHTML = scope.marked ? '<p>중요하거나 긴급한 일이 없어요</p>' : finished ?
        icon('sun') + '<p>오늘 할 일을 모두 마쳤어요</p>' : '<p>아직 할 일이 없어요</p><small>N을 누르면 바로 적을 수 있어요</small>';
      icons(empty);
    }
    if (!nodes.has(selected)) selected = '';
    const first = list.querySelector<HTMLElement>('[data-iss]');
    if (first && !selected && first.tabIndex !== 0) {
      const prior = list.querySelector<HTMLElement>('[data-iss][tabindex="0"]');
      if (prior) prior.tabIndex = -1;
      first.tabIndex = 0;
    }
    if (focused && !focused.contains(doc.activeElement)) {
      const index = before.indexOf(focused);
      const next = focused.isConnected ? focused : before.slice(index+1).find(r=>r.isConnected) ??
        before.slice(0,index).reverse().find(r=>r.isConnected) ?? first;
      // Focus moves on by itself here. An open detail pane must stay on its issue.
      if (next) select(next, next === focused);
      else scopeButton.focus({preventScroll:true});
    }
  }
  function remember() {
    draw();
    void ctx.data.remember('todayScope',{...scope}).catch(report);
  }
  scopeButton.addEventListener('click', () => {
    const menu = new Menu();
    command(menu, '내 담당', () => { scope.all = !ctx.me; remember(); }, !scope.all);
    command(menu, '모두', () => { scope.all = true; remember(); }, scope.all);
    menu.addSeparator();
    command(menu, '중요·긴급만 보기', () => { scope.marked = !scope.marked; remember(); }, scope.marked);
    showMenu(menu,scopeButton);
  },{signal});
  function reveal(issue: Issue) {
    const bucket = todayBucket(issue,ctx.today);
    if (bucket === 'later') later = true;
    if (bucket === 'late') more = true;
    if (!scope.all && issue.assignee && issue.assignee !== ctx.me) {
      scope.all = true;
      remember();
    } else draw();
    nodes.get(issue.id)?.scrollIntoView({block:'nearest'});
  }
  const inline = bindInline(list, ctx, {
    defaults: () => ({level:'issue',status:'todo',planned:ctx.today,...(scope.marked ? {mark:'star' as const} : {})}),
    create: async values => {
      await flush();
      const issue = await ctx.createIssue(values);
      if (!signal.aborted) reveal(issue);
      return issue;
    },
    saved: id => offerUndo(view,ctx,`${id} 저장`),
  },signal);
  list.addEventListener('mi-inline-idle', () => {
    if (list.querySelector('[data-inline-editor]')) return;
    const original = list.querySelector<HTMLElement>('[data-inline-field]')?.closest<HTMLElement>('[data-iss]');
    if (original) {
      if (original.contains(doc.activeElement)) original.focus({preventScroll:true});
      stamps.delete(original.dataset.iss!);
    }
    draw();
  }, {signal});
  function actions(row: HTMLElement, issue: Issue) {
    const {id} = issue;
    async function save(write: () => Promise<void>, message: string, complete = false) {
      if (pending.has(id)) return;
      pending.add(id);
      if (complete) { leaving.set(id,issue); draw(); }
      try {
        await write();
        if (signal.aborted) return;
        if (complete) {
          setTimeout(() => {
            if (leaving.get(id) === issue) { leaving.delete(id); draw(); }
          },900);
        }
        offerUndo(view,ctx,message);
      } catch (error) {
        leaving.delete(id);
        report(error);
      } finally {
        pending.delete(id);
        draw();
      }
    }
    function patch(fields: Partial<Issue>, message: string) {
      void save(() => ctx.patchIssue(id,fields),message,fields.status === 'done');
    }
    return {
      patch,
      toggle() {
        if (pending.has(id)) return;
        const prior = leaving.get(id);
        leaving.delete(id);
        if (issue.status === 'done') patch({status:prior?.status ?? 'todo'},'다시 열었어요');
        else patch({status:'done'},'완료했어요');
      },
      tomorrow() {
        if (issue.status === 'done') return;
        const next = addDays(ctx.today,1);
        if (issue.planned === next) return ctx.notify('이미 내일로 잡혀 있어요');
        const message = (issue.planned || issue.due) > next || !issue.planned && !issue.due ? '내일 하기로 했어요' :
          issue.due && issue.due < next ? '내일로 미뤘어요. 마감일은 그대로예요' : '내일로 미뤘어요';
        const order = rows();
        const index = order.indexOf(row);
        const neighbor = order[index+1] ?? order[index-1];
        if (neighbor && todayBucket(issue,ctx.today) !== 'soon') select(neighbor);
        patch({planned:next},message);
      },
      inspect: () => inspect(ctx,issue),
      remove: () => void save(() => ctx.trashIssue(id),'휴지통으로 옮겼어요'),
      edit(field: InlineField) {
        if (inline.busy() || pending.has(id) || !row.isConnected) return;
        const text = row.querySelector<HTMLElement>('.today-text')!;
        text.innerHTML = editCell(issue,field);
        text.querySelector('button')!.click();
      },
    };
  }

  function openMenu(row: HTMLElement, issue: Issue, event?: MouseEvent) {
    select(row);
    issueMenu(ctx,issue,row,actions(row,issue),event);
  }
  list.addEventListener('contextmenu', event => {
    const row = eventTarget(event,'[data-iss]');
    const issue = ctx.data.issues.get(row?.dataset.iss ?? '');
    if (!row || !issue || eventTarget(event,'[data-inline-editor]')) return;
    event.preventDefault();
    event.stopPropagation();
    openMenu(row,issue,event);
  },{signal});
  list.addEventListener('dblclick',event=>{
    const issue = ctx.data.issues.get(eventTarget(event,'[data-iss]')?.dataset.iss ?? '');
    if (issue && !eventTarget(event,'button, [data-inline-editor]')) inspect(ctx,issue);
  },{signal});
  list.addEventListener('click',event=>{
    const button = eventTarget(event,'button');
    const action = button?.dataset.a;
    if (button && action === 'details') {
      const menu = new Menu();
      command(menu,'자세히 추가',()=>{compose.hidden = false; inline.focusAdd();});
      showMenu(menu,button);
    }
    if (action === 'close-add') { compose.hidden = true; input.focus(); }
    if (action === 'more' || action === 'collapse') {
      const late = button!.closest('[data-group=late]');
      if (late) more = true;
      else later = action === 'more';
      draw();
      const next = late ? list.querySelectorAll<HTMLElement>('[data-bucket=late]')[5] : list.querySelector<HTMLElement>('[data-bucket=later]');
      if (next) select(next);
      else list.querySelector<HTMLElement>('[data-group=later] .today-more')?.focus();
      return;
    }
    const row = eventTarget(event,'[data-iss]');
    const issue = ctx.data.issues.get(row?.dataset.iss ?? '');
    if (!row || !issue || eventTarget(event,'[data-inline-editor], [data-inline-field]')) return;
    select(row);
    if (event.detail > 1) return;
    const run = actions(row,issue);
    if (action === 'toggle') run.toggle();
    if (action === 'tomorrow') run.tomorrow();
    if (action === 'menu') openMenu(row,issue);
  },{signal});
  const root = view.closest<HTMLElement>('.mi-root') ?? view;
  root.addEventListener('keydown',event=>{
    if (typing(event) || event.ctrlKey || event.metaKey || event.altKey || !view.querySelector('.today-list')?.getClientRects().length) return;
    const row = eventTarget(event,'[data-iss]');
    if (event.target !== root && (!row || event.target !== row || !list.contains(row))) return;
    const key = event.key.toLowerCase();
    const order = rows();
    if (!order.length) return;
    const current = row ?? nodes.get(selected);
    const index = current ? order.indexOf(current) : -1;
    const issue = ctx.data.issues.get(current?.dataset.iss ?? '');
    if (['arrowdown','arrowup','home','end','j','k'].includes(key)) {
      const to = key === 'home' ? 0 : key === 'end' ? order.length-1 : index + (key === 'j' || key === 'arrowdown' ? 1 : -1);
      select(order[Math.max(0,Math.min(to,order.length-1))]);
    } else if (current && issue) {
      const run = actions(current,issue);
      if (key === 'f10' && event.shiftKey) openMenu(current,issue);
      else if (key === 'f2') run.edit('title');
      else if (key === 'enter' && event.shiftKey) ctx.open('note',[...ctx.data.notes.values()].find(n=>n.issue===issue.id)?.id ?? issue.id);
      else if (key === 'enter') run.inspect();
      else if (key === ' ' || key === 'x') { if (!event.repeat) run.toggle(); }
      else if (key === 't' || event.code === 'KeyT') run.tomorrow();
      else if (key === 'delete') { if (!event.repeat) run.remove(); }
      else return;
    } else return;
    event.preventDefault();
    event.stopPropagation();
  },{signal});

  function updateHint() {
    const parts = input.value.split(/\s+/);
    const bad = parts.find(s=>s.startsWith('~') && s.length>1 && !/^~(오늘|내일|모레|\d{1,2}\/\d{1,2})$/.test(s));
    try {
      const t = parseTaskTokens(input.value,ctx.today);
      const date = t.due;
      const text = [date && `${+date.slice(5,7)}월 ${+date.slice(8)}일 ${dayName(date)}요일`, t.requester && t.requester + ' 요청',
        t.product && '제품 ' + t.product, t.epic && '에픽 ' + t.epic, t.urgent && '긴급'].filter(Boolean).join(', ');
      hint.innerHTML = bad ? `<span class="today-late">${esc(bad)}</span> ${dateError}` : text ? '<b>'+esc(text)+'</b>' : guide;
    } catch (error) {
      if (!(error instanceof Error) || !error.message.includes('날짜')) throw error;
      hint.innerHTML = `<span class="today-late">${esc(parts.find(s=>s.startsWith('~')) ?? '')}</span> ${dateError}`;
    }
    hint.title = hint.textContent ?? '';
  }
  let composing = false;
  input.addEventListener('compositionstart',()=>{ composing = true; },{signal});
  input.addEventListener('compositionend',()=>{ composing = false; },{signal});
  input.addEventListener('input',updateHint,{signal});
  input.addEventListener('keydown',event=>{
    if (composing || event.isComposing || event.keyCode === 229 || input.readOnly) return;
    if (event.key === 'Escape') {
      input.value = '';
      updateHint();
      (nodes.get(selected) ?? list.querySelector<HTMLElement>('[data-iss]') ?? scopeButton).focus();
      event.stopPropagation();
      return;
    }
    if (!input.value && ['ArrowUp','ArrowDown'].includes(event.key)) {
      const up = event.key === 'ArrowUp';
      const choices = rows().filter(row=>input.compareDocumentPosition(row) & (up ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING));
      const next = up ? choices.at(-1) : choices[0];
      if (next) { event.preventDefault(); select(next); }
      return;
    }
    if (event.key !== 'Enter' || !input.value.trim()) return;
    event.preventDefault();
    const text = input.value;
    input.readOnly = true;
    const defaultMark = scope.marked ? 'star' : '';
    void flush().then(()=>quickAdd(ctx,text,defaultMark)).then(issue=>{
      if (signal.aborted) return;
      input.value = '';
      updateHint();
      reveal(issue);
      offerUndo(view,ctx,`${issue.id} 추가 · 오늘 일지에 기록했어요`);
    },report).finally(()=>{input.readOnly = false;});
  },{signal});
  draw();
  return {draw, focus:()=>input.focus(), names(value: Map<string,string>) { names = value; draw(); }};
}
