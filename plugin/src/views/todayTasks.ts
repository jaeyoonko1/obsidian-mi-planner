import { isMine } from '../core/today';
import { guardFieldHistory, keyboard, restoreFocus } from '../contract';
import { Menu } from 'obsidian';
import { quickAdd } from '../actions';
import { listHistory } from '../ui/undoToast';
import { fieldDraft } from '../data/plans';
import { journalPath } from '../core/journal/link';
import type { Context, Issue } from '../contract';
import { addDays } from '../core/dates';
import { taskPreview } from '../core/journal/promote';
import { ISSUE_MARK_LABELS, ISSUE_STATUS_LABELS } from '../core/model';
import { openLinkedNote } from './noteIssue';
import { todayBucket, todayCounts, todayGroups, todaySummary, type TodayBucket } from '../core/today';
import { ring } from '../ui/ring';
import { issueTone } from '../ui/tones';
import { M, motionOff, play } from '../ui/spring';
import { addQueue, addRow, bindInline, editCell, dateLabel, dueLabel, issueDate, taskTitle, type InlineField } from './issueInline';
import { offerUndo } from './structure/dialogs';
import { escapeHTML as esc, eventTarget, icon, icons, inspect, shortDate } from './today';
import { command, showMenu } from '../ui/menu';
import { bindIssueMenu, issueMenu } from './issueMenu';

const titles = { late:'지남', today:'오늘', week:'이번 주', next:'다음 주', later:'나중에' };
const buckets = Object.keys(titles) as TodayBucket[];
const guide = '<b>~금</b> 납기  <b>@이름</b> 요청  <b>!</b> 긴급  <b>#라벨</b>  <b>제품:이름</b>';

function when({due,planned}: Issue, today: string): string {
  if (due) return '납기 ' + issueDate(due,today);
  return planned > today ? issueDate(planned,today,'planned') : '';
}

function pop(row: HTMLElement) {
  const circle = row.querySelector('.mi-ring')!;
  play(circle, [{transform:'scale(.55)'}, {transform:'scale(1)'}], M.pop);
}

function paint(row: HTMLElement, issue: Issue, bucket: TodayBucket, ctx: Context, step: string, done: boolean, tone: number) {
  const status = ISSUE_STATUS_LABELS[done ? 'done' : issue.status];
  const meta = [!done && issue.status !== 'todo' && status, !isMine(issue.assignee,ctx.me) && issue.assignee,
    issue.requester && issue.requester + ' 요청', step].filter(Boolean).join(' · ');
  const mark = issue.mark && ISSUE_MARK_LABELS[issue.mark];
  const date = done ? '' : when(issue,ctx.today);
  const carry = !done && issue.planned && issue.planned < ctx.today ? shortDate(issue.planned) : '';
  row.title = [issue.id, issue.title, issue.planned && '할 날 ' + shortDate(issue.planned),
    issue.due && '납기 ' + issueDate(issue.due,ctx.today,done ? 'done' : 'list')].filter(Boolean).join(' · ');
  row.ariaLabel = [issue.title, status, mark, issue.assignee, issue.requester && issue.requester+' 요청', step,
    carry && '이월 '+carry, date || (!carry && titles[bucket])].filter(Boolean).join(', ');
  row.classList.toggle('done',done);
  row.dataset.iss = issue.id;
  row.dataset.bucket = bucket;
  row.dataset.planned = issue.planned;
  row.draggable = true;
  row.innerHTML = `<span role="gridcell"><button type="button" class="today-check" data-tooltip-position="left" data-a="toggle" tabindex="-1" aria-label="${esc(issue.id)} ${done?'완료 해제':'완료'}">${ring(done ? 'done' : issue.status, tone)}</button></span>
    <span class="today-text" role="gridcell"><span class="today-name"><span class="today-title" title="${esc(issue.title)}">${taskTitle(issue.title)}</span>
      ${mark ? `<span class="today-mark ${issue.mark}" role="img" aria-label="${mark}" title="${mark}">${issue.mark === 'star' ? '★' : '!'}</span>` : ''}</span>
      ${meta ? `<small>${esc(meta)}</small>` : ''}</span>
    <span class="today-end" role="gridcell"><span class="today-actions">
      <button type="button" data-a="tomorrow" tabindex="-1" title="하루 미루기  T" aria-label="하루 미루기">${icon('move')}</button>
      <button type="button" data-a="menu" tabindex="-1" title="더 보기" aria-label="할 일 메뉴" aria-haspopup="menu">${icon('more')}</button></span>
      ${carry ? '<time data-carry class="today-when" datetime="'+esc(issue.planned)+'">'+esc(carry)+'</time>' : ''}
      <span class="today-when${bucket === 'late' && !done ? ' today-late' : ''}${date && issue.due ? ' due-named' : ''}">${date ? issue.due ? '<span class="today-due">납기 </span>' + dueLabel(issue,ctx.today) : dateLabel(issue.planned,ctx.today,'planned') : ''}</span></span>`;
  icons(row);
}

export function mountTodayTasks(view: HTMLElement, ctx: Context, signal: AbortSignal, flush: () => Promise<void>,
  report: (error: unknown) => void, names = new Map<string,string>()) {
  const doc = view.ownerDocument;
  const list = view.querySelector<HTMLElement>('[data-tasks]')!;
  listHistory(list,ctx,signal);
  const scopeButton = view.querySelector<HTMLButtonElement>('[data-a=scope]')!;
  const readScope = () => {
    const saved = ctx.data.state('todayScope', {all:false, marked:false});
    return {all:!ctx.me || !!saved?.all, marked:!!saved?.marked};
  };
  let scope = readScope();
  // A journal can stay mounted while another tab changes the shared scope.
  view.addEventListener('mi-journal-refresh', () => { scope = readScope(); }, {capture:true, signal});
  let later = false;
  let more = false;
  let selected = '';
  const leaving = new Map<string, Issue>();
  const completed = new Set<string>();
  let open = new Set<string>();
  let day = ctx.today;
  let mounted = false;
  const pending = new Set<string>();
  const nodes = new Map<string, HTMLElement>();
  const stamps = new Map<string, string>();
  const quick = `<div class="today-quick today-row">
    <button type="button" data-a="expand-add" aria-label="자세히 추가" aria-expanded="false">${icon('plus')}</button>
    <input id="qa" placeholder="새 할 일" aria-label="새 할 일" autocomplete="off" aria-describedby="today-hint">
    <button type="button" data-a="details" aria-haspopup="menu" aria-label="추가 옵션" title="추가 옵션">${icon('more')}</button>
    <div id="today-hint" class="today-hint" role="status">${guide}</div></div>
    <div class="today-compose" hidden>${addRow('이슈 추가', undefined, '할 일 제목')}<button type="button" data-a="close-add">접기</button></div>
    <div class="today-empty" hidden></div>`;
  list.innerHTML = buckets.map(key => `<section data-group="${key}">
    <div class="today-section"><span>${titles[key]}</span>
    ${key === 'later' ? '<button type="button" data-a="collapse">접기</button>' : ''}</div>
    <div role="grid" aria-label="${titles[key]}"></div>
    ${key === 'late' || key === 'later' ? '<button type="button" class="today-more" data-a="more" hidden></button>' : ''}
    ${key === 'today' ? quick : ''}</section>`).join('');
  icons(list);
  const input = list.querySelector<HTMLInputElement>('#qa')!;
  const hint = list.querySelector<HTMLElement>('.today-hint')!;
  const empty = list.querySelector<HTMLElement>('.today-empty')!;
  const compose = list.querySelector<HTMLElement>('.today-compose')!;
  const expandAdd = list.querySelector<HTMLButtonElement>('[data-a=expand-add]')!;
  const sections = buckets.map(key => {
    const section = list.querySelector<HTMLElement>(`[data-group="${key}"]`)!;
    return {key,section,head:section.querySelector<HTMLElement>('.today-section')!, grid:section.querySelector<HTMLElement>('[role=grid]')!,
      collapse:section.querySelector<HTMLButtonElement>('[data-a=collapse]'),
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
    if (!restoreFocus(row)) return;
    row.scrollIntoView({block:'nearest'});
    if (inspect && ctx.selection.issue !== selected) ctx.select({issue:selected});
  }
  let finishRows: (()=>void) | undefined;
  list.closest('.jr-list')?.addEventListener('mi-restore-task',event=>{
    if (!nodes.has((event as CustomEvent<string>).detail)) finishRows?.();
    const row = nodes.get((event as CustomEvent<string>).detail);
    if (row && row.getClientRects().length) select(row,false);
  },{signal});
  function draw(animateMoves = true) {
    if (signal.aborted) return;
    const active = doc.activeElement?.closest<HTMLElement>('[data-iss]');
    const focused = active && list.contains(active) ? active : null;
    const before = rows();
    const animate = animateMoves && mounted && before.length <= 30 && !motionOff(list);
    const origin = animate ? list.getBoundingClientRect().top : 0;
    const positions = new Map((animate ? before : []).map(row => [row, { top:row.offsetTop, y:row.getBoundingClientRect().top - origin }]));
    const hits: HTMLElement[] = [];
    const editing = list.querySelector('[data-inline-editor]')?.closest<HTMLElement>('[data-iss]');
    const all = [...ctx.data.issues.values()];
    // Files have a plan date but no completion date. Keep observed completions until midnight.
    if (day !== ctx.today) { day = ctx.today; completed.clear(); leaving.clear(); open.clear(); }
    for (const id of completed) if (ctx.data.issues.get(id)?.status !== 'done') completed.delete(id);
    const previous = open;
    open = new Set();
    for (const issue of all) {
      if (issue.status !== 'done') open.add(issue.id);
      else if (previous.has(issue.id)) completed.add(issue.id);
    }
    for (const id of leaving.keys()) {
      if (!pending.has(id) && ctx.data.issues.get(id)?.status !== 'done') leaving.delete(id);
    }
    const issues = leaving.size ? all.map(i => leaving.get(i.id) ?? i) : all;
    const groups = todayGroups(issues,ctx.today,ctx.me,scope,completed);
    const summary = todaySummary(todayCounts(all, ctx.today, ctx.me, scope));
    scopeButton.title = summary;
    finishRows = undefined;
    const laterRows: (()=>void)[] = [];
    const keep = new Set<string>();
    const label = (scope.all ? '모두' : '나와 미지정') + (scope.marked ? ' · 중요' : '');
    const caption = scopeButton.querySelector('span')!;
    if (caption.textContent !== label) caption.textContent = label;
    view.querySelector('.today-scroll')!.classList.toggle('today-marked',scope.marked);
    let remaining = 24;
    for (const {key,section,head,grid,expand,collapse} of sections) {
      const group = groups[key];
      const held = editing?.parentElement === grid;
      const collapsed = key === 'later' && !later && !held;
      section.hidden = key !== 'today' && !group.length && !held;
      if (key === 'today') head.querySelector('span')!.textContent = summary;
      head.title = key === 'today' ? summary : `${titles[key]} ${group.length}개`;
      if (collapse) collapse.hidden = collapsed;
      const cut = key === 'late' && !more && group.length > 5;
      if (expand) {
        expand.hidden = !(cut || collapsed);
        expand.textContent = `${group.length - (cut ? 5 : 0)}개 더 보기`;
      }
      const visible = collapsed ? [] : cut ? group.slice(0,5) : group;
      const wanted = new Set(visible.map(i=>i.id));
      for (const child of [...grid.children] as HTMLElement[]) {
        if (child !== editing && !wanted.has(child.dataset.iss!)) child.remove();
      }
      let cursor = grid.firstElementChild;
      // Only defer the new suffix. Existing controls, inline drafts and focus stay mounted.
      let eager = visible.length;
      while (eager > Math.max(1,remaining) && !nodes.has(visible[eager-1].id)) eager--;
      remaining -= eager;
      const insert = (issue: Issue) => {
        const id = issue.id;
        let row = nodes.get(id);
        if (row && row === editing) {
          if (held) cursor = row.nextElementSibling;
          return;
        }
        if (!row) {
          row = doc.createElement('div');
          row.className = 'today-row today-task';
          row.setAttribute('role','row');
          row.tabIndex = -1;
          nodes.set(id,row);
        }
        const step = names.get(issue.step) ?? '';
        const done = leaving.has(id) || issue.status === 'done';
        const tone = issueTone(ctx.data,issue);
        const stamp = JSON.stringify([key,tone,ctx.today,issue.title,issue.status,issue.mark,issue.assignee,issue.requester,step,issue.due,issue.planned,done]);
        if (stamps.get(id) !== stamp) {
          if (animate && (!stamps.has(id) || row.classList.contains('done') !== done || row.dataset.planned !== issue.planned)) hits.push(row);
          paint(row, issue, key, ctx, step, done, tone);
          stamps.set(id,stamp);
        }
        if (cursor !== row) grid.insertBefore(row,cursor);
        cursor = row.nextElementSibling;
      };
      visible.forEach((issue,i)=>{
        keep.add(issue.id);
        if (i < eager) insert(issue);
        else laterRows.push(()=>insert(issue));
      });
    }
    if (laterRows.length) {
      let start = 0;
      const append = (all = false) => {
        if (signal.aborted || finishRows !== finish) return;
        const end = all ? laterRows.length : Math.min(start+8,laterRows.length);
        while (start < end) laterRows[start++]();
        if (start < laterRows.length) doc.defaultView!.requestAnimationFrame(()=>append());
        else finishRows = undefined;
      };
      const finish = () => append(true);
      finishRows = finish;
      doc.defaultView!.requestAnimationFrame(()=>append());
    }
    for (const [id,row] of nodes) {
      if (keep.has(id) || row === editing) continue;
      row.remove();
      nodes.delete(id);
      stamps.delete(id);
    }
    empty.hidden = buckets.some(key => groups[key].length);
    if (!empty.hidden) {
      const finished = all.some(i=>i.level==='issue' && i.status==='done' && (scope.all || isMine(i.assignee,ctx.me,true)));
      empty.innerHTML = scope.marked ? '<p>중요하거나 긴급한 일이 없어요</p>' : finished ?
        icon('sun') + '<p>오늘 할 일을 모두 마쳤어요</p>' : '<p>아직 할 일이 없어요</p><p>할 일은 이슈예요. 일지와 할 일 목록에 함께 보여요.</p><small>Alt+N으로 이슈와 노트를 만들어요</small>';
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
      else restoreFocus(scopeButton);
    }
    const after = animate ? rows() : [];
    if (after.length && after.length <= 30 && list.getClientRects().length) {
      const targets = after.map(row => ({row, top:row.offsetTop, old:positions.get(row)}))
        .filter(({top,old}) => old?.top !== top);
      const moves = targets.flatMap(({row}) => row.getAnimations()).filter(a => a.id === 'task-move');
      for (const animation of moves) animation.cancel();
      for (const {row,top,old} of targets) {
        const from = old ? {transform:`translateY(${old.y - top}px)`} :
          {transform:'translateY(calc(var(--jr-u) * -10))',opacity:0};
        play(row, [from, {transform:'none',opacity:1}], M.move, 'task-move');
      }
      hits.forEach(pop);
    }
    mounted = true;
  }
  function remember() {
    draw();
    void ctx.data.remember('todayScope',{...scope}).then(() => ctx.refresh()).catch(report);
  }
  scopeButton.addEventListener('click', () => {
    const menu = new Menu();
    command(menu, '나와 미지정', () => { scope.all = !ctx.me; remember(); }, { checked: !scope.all });
    command(menu, '모두', () => { scope.all = true; remember(); }, { checked: scope.all });
    menu.addSeparator();
    command(menu, '중요·긴급만 보기', () => { scope.marked = !scope.marked; remember(); }, { checked: scope.marked });
    showMenu(menu,scopeButton);
  },{signal});
  function reveal(issue: Issue) {
    const bucket = todayBucket(issue,ctx.today);
    if (bucket === 'later') later = true;
    if (bucket === 'late') more = true;
    if (!scope.all && !isMine(issue.assignee,ctx.me,true)) {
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
      toggle(current = issue) {
        if (pending.has(id)) return;
        const prior = leaving.get(id);
        leaving.delete(id);
        if (current.status === 'done') patch({status:prior?.status ?? 'todo'},'다시 열었어요');
        else patch({status:'done'},'완료했어요');
      },
      tomorrow(current = issue, byDay = false) {
        if (current.status === 'done') return;
        const base = byDay && current.planned > ctx.today ? current.planned : ctx.today;
        const next = addDays(base,1);
        if (current.planned === next) return ctx.notify('이미 내일로 잡혀 있어요');
        const message = base !== ctx.today ? `${shortDate(next)}로 미뤘어요. 납기는 그대로예요` :
          (current.planned || current.due) > next || !current.planned && !current.due ? '내일 하기로 했어요' :
          current.due && current.due < next ? '내일로 미뤘어요. 납기는 그대로예요' : '내일로 미뤘어요';
        const order = rows();
        const index = order.indexOf(row);
        const neighbor = order[index+1] ?? order[index-1];
        if (neighbor && todayBucket(current,ctx.today) !== todayBucket({...current,planned:next},ctx.today)) select(neighbor);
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
    issueMenu(ctx,issue,row,actions(row,issue),event);
  }
  bindIssueMenu(list, ctx, signal, {
    current: () => nodes.get(selected) ?? list.querySelector('[data-iss][tabindex="0"]'),
    menu(issue, row, event) { openMenu(row, issue, event); return true; },
  });
  list.addEventListener('dblclick',event=>{
    const issue = ctx.data.issues.get(eventTarget(event,'[data-iss]')?.dataset.iss ?? '');
    if (issue && !eventTarget(event,'button, [data-inline-editor]')) inspect(ctx,issue);
  },{signal});
  function expandDetails() {
    compose.hidden = false;
    expandAdd.ariaExpanded = 'true';
    inline.focusAdd();
  }
  list.addEventListener('click',event=>{
    const button = eventTarget(event,'button');
    const action = button?.dataset.a;
    if (button && action === 'details') {
      const menu = new Menu();
      command(menu,'자세히 추가',expandDetails);
      showMenu(menu,button);
    }
    if (action === 'expand-add') expandDetails();
    if (action === 'close-add') { compose.hidden = true; expandAdd.ariaExpanded = 'false'; input.focus(); }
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
    if (action === 'menu') return openMenu(row,issue);
    select(row);
    if (event.detail > 1) return;
    const run = actions(row,issue);
    if (action === 'toggle') run.toggle();
    if (action === 'tomorrow') run.tomorrow(issue,true);
  },{signal});
  const root = view.closest<HTMLElement>('.mi-root') ?? view;
  root.addEventListener('keydown',event=>{
    if (keyboard(event,root)!=='list' || event.ctrlKey || event.metaKey || event.altKey || view.dataset.todo === 'closed' || !list.getClientRects().length) return;
    if (event.target === root && view.dataset.view === 'month') return;
    const row = eventTarget(event,'[data-iss]');
    if (event.target !== root && (!row || event.target !== row || !list.contains(row))) return;
    // Without a row in focus these keys are somebody typing, not a command for a row they are not looking at.
    if (event.target === root && (event.key.length === 1 || event.key === 'Delete')) return;
    const key = event.key.toLowerCase();
    if (key === 'end' || (key === 'arrowdown' || key === 'j') && row && !row.nextElementSibling) finishRows?.();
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
      else if (key === 'enter' && event.shiftKey) {
        if (!openLinkedNote(ctx,issue,view.ownerDocument)) ctx.open('note',issue.id);
      } else if (key === 'enter') run.inspect();
      else if (key === ' ' || key === 'x') { if (!event.repeat) run.toggle(); }
      else if (key === 't' || event.code === 'KeyT') { if (!event.repeat) run.tomorrow(issue); }
      else if (key === 'delete') { if (!event.repeat) run.remove(); }
      else return;
    } else return;
    event.preventDefault();
    event.stopPropagation();
  },{signal});

  function updateHint() {
    const text = taskPreview(input.value,ctx.today);
    hint.innerHTML = (input.value ? '저장 안 됨 · ' : '') + (text ? '<b>'+esc(text)+'</b>' : guide);
    hint.title = hint.textContent ?? '';
  }
  let composing = false;
  input.addEventListener('compositionstart',()=>{ composing = true; },{signal});
  input.addEventListener('compositionend',()=>{ composing = false; },{signal});
  const draft = fieldDraft(doc,ctx,journalPath(ctx.today),ctx.today,'quick-add','');
  const quickQueue = addQueue(input,draft,signal,async ({text,values})=>{
    await flush();
    return quickAdd(ctx,text,values.mark === 'star' ? 'star' : '',values.planned);
  },issue=>{
    reveal(issue);
    offerUndo(view,ctx,issue.id+' 추가 · 오늘 일지에 기록했어요');
  },text=>{ hint.textContent = hint.title = text; },saving=>{
    if (!saving && !quickQueue.pending()) updateHint();
  });
  if (draft.prior && !quickQueue.pending()) updateHint();
  input.addEventListener('input',()=>{ quickQueue.checkpoint(); updateHint(); },{signal});
  guardFieldHistory(input,signal);
  input.addEventListener('keydown',event=>{
    if (composing || keyboard(event,input)==='nothing') return;
    if (event.key === 'Escape') {
      if (quickQueue.pending()) return;
      const overlay = view.classList.contains('jr-overlay');
      if (overlay && !input.value) return;
      event.preventDefault();
      event.stopPropagation();
      input.value = '';
      draft.update();
      updateHint();
      if (overlay) return;
      (nodes.get(selected) ?? list.querySelector<HTMLElement>('[data-iss]') ?? scopeButton).focus();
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
    quickQueue.submit({mark:scope.marked ? 'star' : '',planned:ctx.today});
  },{signal});
  draw();
  return {draw, focus:()=>input.focus(),
    names(value: Map<string,string>) {
      if (value === names) return;
      // Step labels cannot change the order. Avoid measuring the whole list
      // for a move animation when the labels finish loading after first paint.
      const changed = [...nodes.keys()].some(id => {
        const step = ctx.data.issues.get(id)?.step;
        return step && names.get(step) !== value.get(step);
      });
      names = value;
      if (changed) draw(false);
    }};
}
