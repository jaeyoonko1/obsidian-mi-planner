import { frameResize } from '../util/frameResize';
import { isMine } from '../core/today';
import { scaled, storedWidths, tableWidths } from './tableWidths';
import { replay as replayHistory } from '../ui/undoToast';
import { fieldDraft } from '../data/plans';
import { guardFieldHistory, keyboard, restoreFocus } from '../contract';
import { gridEntry } from './gridEntry';
import { quickFields } from '../actions';
import { taskPreview } from '../core/journal/promote';
import { emptyAction } from '../ui/empty';
import { placeUndo } from '../ui/noticeLayout';

import { bindFilterEscape } from './filterEscape';
import { bodyShortcut, routePaletteKey } from '../editor/keys';
import { unopenedInput } from '../editor/newNoteFocus';
import { pushScope } from '../util/keyScope';
import * as obsidian from 'obsidian';
import type { Issue, RecordFields, Render, Step } from '../contract';
import { isDateKey } from '../core/dates';
import { issueTone, loadTones } from '../ui/tones';
import { ring } from '../ui/ring';
import { ISSUE_STATUS_LABELS } from '../core/model';
import { dateLabel, dueLabel } from './issueInline';
import { isStage } from '../core/model';
import { planTerms } from '../core/plan/terms';
import { stepRisk, type StepRisk } from '../core/plan/risk';
import { splitDocument } from '../data/markdown';
import { dialog, escapeHtml as h, hydrateIcons, icon, message } from '../import/dialog';
import { emptyProduct, openImport } from '../import/importModal';
import { nextRandomId } from '../core/ids';
import { offerUndo } from './structure/dialogs';
import { blankStep, stages } from '../import/mapping';
import { openPack } from '../pack/packModal';

const columns = [
  ['code', 'Step'], ['name', '이름'], ['meth', '방식'], ['tool', '설비군 · 설비'], ['ppid', 'PPID'],
  ['stage', '셋업'], ['owner', '담당'], ['lot', '다음 Lot'], ['iss', '이슈'],
] as const;
const filters = { all: '전체', warn: '주의', mine: '내 담당', iss: '이슈 있음' } as const;
const planOrder = new Intl.Collator('ko', { numeric: true });
const stageColors = ['plan', 'sample', 'recipe', 'validate', 'link', 'stable'];
const planSizeLimit = 4 * 1024 * 1024;
const oversize = 'Plan이 4MB를 넘어요. Plan을 나눈 뒤 저장하세요.';
type Filter = keyof typeof filters;
type StepChanges = Partial<Step>;
type Cursor = { id: string; col: number };
type Editor = Cursor & { value: string; draft: ReturnType<typeof fieldDraft>; conflict?: boolean; error?: boolean };
type ViewRow = { step: Step; group?: { total: number; ready: number } };
type ViewState = { filter: Filter; query: string; folded: Set<string>; cursor?: Cursor; scroll: number; left: number };
const viewStates = new WeakMap<object, Map<string, ViewState>>();
// The last measured columns of each Plan, so that opening it again draws the table once.
const shownSizes = new WeakMap<object, Map<string, {sizes:number[]; total:number}>>();
let gridSequence = 0;

function planWindow(count: number, scroll: number, height: number, rowHeight: number, buffer = 7) {
  const top = Math.max(0, Math.min(scroll, count * rowHeight));
  return {
    start: Math.max(0, Math.floor(top / rowHeight) - buffer),
    end: Math.min(count, Math.ceil((top + height) / rowHeight) + buffer),
  };
}

function status(row: Step, today: string): StepRisk {
  const stage = Number(row.stage);
  return stepRisk({ kind: row.kind === 'proc' ? 'proc' : 'mi', stage: isStage(stage) ? stage : null, next_lot: row.next_lot }, today);
}

function stateFor(data: object, id: string, saved: () => { filter?: Filter; query?: string; folded?: string[] }): ViewState {
  let state = viewStates.get(data);
  if (!state) { state = new Map(); viewStates.set(data, state); }
  let current = state.get(id);
  if (!current) {
    const previous = saved();
    const filter = previous.filter && Object.prototype.hasOwnProperty.call(filters, previous.filter) ? previous.filter : 'all';
    current = { filter, query: typeof previous.query === 'string' ? previous.query : '', folded: new Set(Array.isArray(previous.folded) ? previous.folded : []), scroll: 0, left: 0 };
    state.set(id, current);
  }
  return current;
}

export const renderPlan: Render = (host, ctx, requested) => {
  // A restored file view can receive its path before the native metadata cache is ready.
  const initial = ctx.data.plans.get(requested) ?? (requested.endsWith('.md')
    ? [...ctx.data.plans.values()].find(item => item.path === requested) : undefined);
  const ref = initial?.id ?? requested;
  if (!initial && !ref) {
    emptyProduct(host, ctx);
    function updateEmpty() {
      if (!ctx.data.plans.size || !host.querySelector('[data-empty-product]')) return;
      host.innerHTML = '<div class="empty"><button type="button" class="btn">제품 열기</button></div>';
      host.querySelector('button')!.onclick = () => ctx.open('plan');
    }
    updateEmpty();
    return ctx.data.subscribe(updateEmpty);
  }
  if (!initial) {
    host.innerHTML = '<div class="empty">Plan을 찾을 수 없어요. 제품 목록에서 다시 여세요.</div>';
    return;
  }
  let plan = initial;
  let rows: Step[] = [];
  let shown: ViewRow[] = [];
  let locations = new Map<string, number>();
  let positions = new Map<string, number>();
  let issues = new Map<string, { all: Issue[]; open: number }>();
  let risks = new Map<string, StepRisk>();
  let parent = new Map<string, string>();
  let editor: Editor | undefined;
  let revealed = '';
  let replay = Promise.resolve();
  let submittedRows: Step[] = [];
  let toastTimer = 0;
  let savedRows: Step[] = [];
  let saving: Promise<void> | undefined;
  let failed = '';
  let lastRange = '';
  let frame = 0;
  let loadRevision = 0;
  let loaded = false;
  let lastWritable: boolean | undefined;
  let deferredMetadata = false;
  let sidecarPath = '';
  let packDate = '';
  let size: number | undefined;
  const encoder = new TextEncoder();
  const lineBytes = (cells: string[]) =>
    encoder.encode(cells.map(value => value.replace(/\\|\t|\r\n?|\n/g, '  ')).join('\t')).length + 1;
  // Reading a Plan never needs its serialized size. Check it before any mutation.
  const byteSize = () => size ??= lineBytes(Object.keys(rows[0] ?? {})) +
    rows.reduce((total, row) => total + lineBytes(Object.values(row)), 0);
  const doc = host.ownerDocument;
  const win = doc.defaultView!;
  const controller = new AbortController();
  const { signal } = controller;
  const stateKey = 'plan:' + ref;
  const gridId = ++gridSequence;
  const cellId = (row: number, col: number) => 'mi-plan-cell-' + gridId + '-' + row + '-' + col;
  const remembered = stateFor(ctx.data, ref, () => ctx.data.state(stateKey, {}));
  const state = { ...remembered, folded: new Set(remembered.folded) };
  const canWrite = () => !!ctx.me.trim() && ctx.data.plans.get(ref)?.owner === ctx.me;
  const own = (name: string) => isMine(name,ctx.me);
  const readOnly = () => ctx.notify('다른 담당자의 팩이에요. 값 변경은 담당자에게 요청하세요.');

  host.classList.add('mi-plan');
  host.innerHTML = '<div class="crumb"></div><div class="vh mi-plan-heading"></div>'
    + '<div class="mi-plan-banner"></div><div class="sum"></div><div class="tb"><div class="mi-plan-filters" role="group" aria-label="Step 필터"></div><span class="sp"></span>'
    + '<label class="srch">' + icon('search') + '<input id="pq" type="search" aria-label="Step 찾기" placeholder="Step·이름·설비·PPID·담당" value="' + h(state.query) + '"></label></div>'
    + '<div class="gr" id="gr" tabindex="0" role="grid" aria-label="Step 표" aria-colcount="' + columns.length + '">'
    + '<div class="grh" role="row" aria-rowindex="1">' + columns.map(([key, title]) => '<div class="c-' + key + '" role="columnheader"' + (key === 'ppid' ? ' title="' + h(planTerms.ppid) + '"' : '') + '>' + title + '</div>').join('')
    + '</div><div id="grb" class="mi-plan-window" role="rowgroup"></div><div class="empty mi-plan-empty" role="status">Plan을 읽고 있어요.</div></div>'
    + '<div class="hint"><span><kbd>↑↓←→</kbd>셀 이동</span><span data-edit-hint></span>'
    + '<span><kbd>Tab</kbd>다음 칸</span></div>';
  const find = <T extends HTMLElement>(selector: string) => host.querySelector<T>(selector)!;
  const crumb = find('.crumb');
  const heading = find('.mi-plan-heading');
  const banner = find('.mi-plan-banner');
  const summary = find('.sum');
  const filterBar = find('.mi-plan-filters');
  const grid = find('.gr');
  const toolHeader = find('.grh .c-tool');
  const toolColumn = columns.findIndex(([name]) => name === 'tool');
  const body = find('.mi-plan-window');
  const widthKey = 'planWidths:' + ref;
  const widths = storedWidths(ctx.data.state(widthKey,{}));
  const head = find('.grh');
  const known = shownSizes.get(ctx.data) ?? new Map<string, {sizes:number[]; total:number}>();
  shownSizes.set(ctx.data,known);
  const applySizes = (sizes:number[], total:number) => {
    grid.style.setProperty('--mi-table-grid',sizes.map(scaled).join(' '));
    grid.style.setProperty('--mi-table-min',scaled(total));
  };
  const last = known.get(ref);
  if (last) applySizes(last.sizes,last.total);
  const sizing = tableWidths(grid,head,() => body.querySelectorAll('.grr[data-step]'),
    () => {
      const minima = toolHeader.offsetWidth ? [80,110,84,100,80,152,60,108,72] : [80,100,30,100,80,128,60,100,72];
      return columns.map((_,key) => ({
        key, header:head.children[key] as HTMLElement, width:widths[key],
        min:minima[key], weight:[1,3,1,2,2,1,1,1,1][key],
        padding:[20,32,40,30,22,96,20,20,24][key], cell:row => row.children[key],
      }));
    }, () => 6, (sizes,total) => {
      known.set(ref,{sizes,total});
      applySizes(sizes,total);
    }, (key,width) => {
      widths[key] = width;
      void ctx.data.remember(widthKey,{...widths}).catch(error => ctx.notify(message(error)));
    },signal,() => !loaded && !!last);
  const empty = find('.mi-plan-empty');
  const search = find<HTMLInputElement>('#pq');
  hydrateIcons(host);

  function remember(): void {
    void ctx.data.remember(stateKey, { filter: state.filter, query: state.query, folded: [...state.folded] })
      .catch(error => ctx.notify(message(error)));
  }

  function drawHeading(): void {
    const locked = !canWrite();
    lastWritable = !locked;
    crumb.innerHTML = icon('box', 'xs') + '제품 › ' + h(plan.productName);
    heading.innerHTML = '<h1>' + h(plan.productName) + '</h1><div class="seg">'
      + [...ctx.data.plans.values()].filter(item => item.productId === plan.productId)
        .sort((a, b) => planOrder.compare(a.plan, b.plan)).map(item =>
        '<button type="button" title="' + h(planTerms.plan) + '" data-plan="' + h(item.id) + '" class="' + (item.id === ref ? 'on' : '')
        + '" aria-pressed="' + (item.id === ref) + '">' + h(item.plan) + '</button>').join('') + '</div>'
      + '<span class="meta packmeta" title="' + h(planTerms.pack) + '">' + (locked ? icon('lock', 'xs') : '') + ' 팩 v' + plan.packVer
      + (packDate ? ' · ' + h(packDate) : '') + ' · 담당 ' + h(plan.owner || '미지정') + '</span><span class="sp"></span>'
      + '<button type="button" class="btn ghost" data-a="raw">' + icon('code') + '원문</button>'
      + (locked ? '<button type="button" class="btn pri" data-a="packin">' + icon('pack') + '팩 새로 가져오기</button>'
        : '<button type="button" class="btn ghost" data-a="add-step">' + icon('plus') + 'Step 추가</button>'
          + '<button type="button" class="btn" data-a="packout">' + icon('exp') + '팩 내보내기</button>'
          + '<button type="button" class="btn pri" data-a="import">' + icon('imp') + '엑셀 가져오기</button>');
    hydrateIcons(crumb);
    hydrateIcons(heading);
    drawBanner();
  }

  function drawBanner(): void {
    const locked = !canWrite();
    banner.innerHTML = (locked ? '<div class="banner">' + icon('lock') + '<span><b>' + h(plan.owner || '담당 미지정')
      + '</b> 님의 제품 팩 v' + plan.packVer + ' · 읽기 전용이에요. 내 이슈와 노트는 Step에 연결할 수 있고, 값 수정은 담당자에게 요청하세요.</span></div>' : '')
      + (failed ? '<div class="banner" role="alert"><span>' + h(failed) + '</span><span class="sp"></span>'
        + '<button type="button" class="btn" data-a="compare">비교</button><button type="button" class="btn" data-a="reload">바깥 것으로</button></div>' : '');
    hydrateIcons(banner);
  }

  function readIssues(): void {
    issues = new Map();
    for (const issue of ctx.data.issues.values()) {
      if (!issue.step) continue;
      const count = issues.get(issue.step) ?? { all: [], open: 0 };
      count.all.push(issue);
      if (issue.status !== 'done') count.open++;
      issues.set(issue.step, count);
    }
  }

  void loadTones(ctx.data).catch(error => ctx.notify(message(error)));
  function stepIssues(step: Step, actions = false) {
    const linked = issues.get(step.id)?.all ?? [];
    const inspect = (id: string) => {
      if (signal.aborted) return;
      ctx.select({ issue: id });
      ctx.open('inspector', id);
    };
    if (!actions && linked.length === 1) return inspect(linked[0].id);
    const ui = dialog('연결 이슈', 'box', step.code + ' · ' + step.name);
    guardFieldHistory(ui.overlay);
    const openAfterClose = (id: string) => {
      // Let the dialog restore grid focus before the inspector takes it.
      ui.overlay.addEventListener('close', () => inspect(id), { once: true });
      ui.close();
    };
    ui.content.innerHTML = linked.map(issue =>
      '<button type="button" class="irow" data-linked="' + h(issue.id) + '">' + ring(issue.status,issueTone(ctx.data,issue)) +
      h(issue.id + ' · ' + issue.title + ' · ' + ISSUE_STATUS_LABELS[issue.status]) + dueLabel(issue,ctx.today) + '</button>'
    ).join('') || '<p class="meta">연결된 이슈가 없어요.</p>';
    ui.footer.innerHTML = '<button type="button" class="btn" data-link>이슈 연결</button>' +
      '<button type="button" class="btn pri" data-new>새 이슈</button>';
    ui.content.addEventListener('click', event => {
      const id = (event.target as HTMLElement).closest<HTMLElement>('[data-linked]')?.dataset.linked;
      if (id) openAfterClose(id);
    });
    ui.footer.addEventListener('click', event => {
      const button = (event.target as HTMLElement).closest('button');
      if (!button) return;
      const link = button.hasAttribute('data-link');
      const choices = [...ctx.data.issues.values()].filter(issue => !issue.step);
      const field = link ? '<input type="search" aria-label="이슈 번호 또는 제목" placeholder="이슈 번호 또는 제목 검색" autocomplete="off">' +
        '<div class="meta mi-link-current">현재 연결 · ' + (linked.map(issue => h(issue.id + ' ' + issue.title)).join(' · ') || '없음') + '</div>' +
        '<div class="mi-link-results" role="group" aria-label="미연결 이슈"></div><p class="meta" role="status"></p>'
        : '<label class="mrow">이슈 제목<input required></label><div class="meta" data-quick-preview role="status"></div>';
      ui.footer.replaceChildren();
      ui.content.innerHTML = '<form' + (link ? ' class="mi-link-form"' : '') + '>' + field + '<p class="red" role="alert"></p>' +
        '<button class="btn pri" type="submit">' + (link ? '연결하기' : '만들기') + '</button></form>';
      const input = ui.content.querySelector<HTMLInputElement>('input')!;
      const error = ui.content.querySelector('[role=alert]')!;
      let selected = '';
      if (!link) input.addEventListener('input',()=>{
        ui.content.querySelector('[data-quick-preview]')!.textContent = taskPreview(input.value,ctx.today);
      });
      if (link) {
        ui.footer.hidden = true;
        const results = ui.content.querySelector<HTMLElement>('.mi-link-results')!;
        const status = ui.content.querySelector<HTMLElement>('[role=status]')!;
        const submit = ui.content.querySelector<HTMLButtonElement>('[type=submit]')!;
        const actions = ui.overlay.ownerDocument.createElement('div');
        actions.className = 'mi-link-actions';
        input.form!.append(actions);
        actions.append(status,submit);
        let matches = choices;
        let cursor = 0;
        const choose = (index: number) => {
          results.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', 'false');
          cursor = Math.max(0, Math.min(matches.length - 1, index));
          selected = matches[cursor]?.id ?? '';
          const row = results.children[cursor];
          row?.setAttribute('aria-pressed', 'true');
          row?.scrollIntoView({ block: 'nearest' });
          submit.disabled = !selected;
          status.textContent = selected ? matches.length + '건 · ' + selected + ' 선택' :
            choices.length ? '일치하는 이슈가 없어요. 검색어를 바꿔 보세요.' : '미연결 이슈가 없어요. 창을 닫고 새 이슈를 만드세요.';
        };
        const filter = () => {
          const term = input.value.trim().normalize('NFC').toLowerCase();
          matches = choices.filter(issue => (issue.id + ' ' + issue.title).normalize('NFC').toLowerCase().includes(term));
          results.innerHTML = matches.map(issue =>
            '<button type="button" tabindex="-1" data-link-issue="' + h(issue.id) + '" aria-pressed="false">' +
            ring(issue.status,issueTone(ctx.data,issue)) + '<span class="mono">' + h(issue.id) + '</span><span>' +
            h(issue.title) + '</span>' + ISSUE_STATUS_LABELS[issue.status] + dueLabel(issue,ctx.today) + '</button>').join('');
          choose(0);
        };
        input.addEventListener('input', filter);
        input.addEventListener('keydown', event => {
          if (keyboard(event,input)==='nothing' || !['ArrowDown','ArrowUp'].includes(event.key)) return;
          event.preventDefault();
          event.stopPropagation();
          choose(cursor + (event.key === 'ArrowDown' ? 1 : -1));
        });
        results.addEventListener('click', event => {
          const row = (event.target as HTMLElement).closest<HTMLElement>('[data-link-issue]');
          if (!row) return;
          choose(matches.findIndex(issue => issue.id === row.dataset.linkIssue));
          restoreFocus(input);
        });
        filter();
      }
      input.focus();
      ui.content.querySelector('form')!.addEventListener('submit', async event => {
        event.preventDefault();
        if (ui.content.inert) return;
        ui.busy(true);
        ui.content.inert = true;
        try {
          if (!ctx.data.plans.has(ref) || !(await ctx.data.steps(ref)).some(row => row.id === step.id && row.kind === 'mi')) {
            throw new Error('Step이 바뀌었어요. 표를 다시 여세요.');
          }
          const value = link ? selected : input.value.trim();
          let id: string;
          if (link) {
            const issue = ctx.data.issues.get(value);
            const text = issue && await ctx.data.read(issue.path);
            const fields = text && splitDocument(text).fields;
            if (!issue || !text || !fields || fields.mi_id !== value || fields.mi_type !== 'issue' || fields.step) {
              throw new Error('이슈가 바뀌었어요. 목록을 다시 여세요.');
            }
            await ctx.patchIssue(value, { step: step.id }, { path: issue.path, text });
            id = value;
          } else {
            if (!value) throw new Error('이슈 제목을 입력하세요.');
            id = (await ctx.createIssue({ ...quickFields(ctx,value), step: step.id })).id;
          }
          ui.busy(false);
          openAfterClose(id);
        } catch (cause) {
          ui.busy(false);
          ui.content.inert = false;
          error.textContent = message(cause);
          input.focus();
        }
      });
    }, { once: true });
    ui.content.querySelector('button')?.focus();
  }

  // A text search changes membership only. Recompute totals and chip filters
  // when the underlying rows, linked issues or filter change.
  let candidates: ViewRow[] = [];
  let totalSteps = 0;
  let searchFrame = 0;
  let origin: { top:number; cursor?:Cursor; moved?:boolean } | undefined;
  function build(top?: number): void {
    const segments = [0, 0, 0, 0, 0, 0];
    const counts = { all: 0, warn: 0, mine: 0, iss: 0 };
    let warn = 0, bad = 0;
    let current: ViewRow | undefined;
    candidates = [];
    for (const row of rows) {
      if (row.kind === 'proc') {
        current = { step: row, group: { total: 0, ready: 0 } };
        candidates.push(current);
        continue;
      }
      const ready = Number(row.stage) >= 5;
      if (current?.group) { current.group.total++; if (ready) current.group.ready++; }
      const risk = risks.get(row.id);
      const mine = own(row.owner), linked = (issues.get(row.id)?.all.length ?? 0) > 0;
      const attention = risk === 'warn' || risk === 'bad';
      if (risk === 'warn') warn++;
      if (risk === 'bad') bad++;
      if (mine) counts.mine++;
      if (linked) counts.iss++;
      if (attention) counts.warn++;
      counts.all++;
      if (/^[1-6]$/.test(row.stage)) segments[Number(row.stage) - 1]++;
      if (row.id !== revealed && ((state.filter === 'warn' && !attention) || (state.filter === 'mine' && !mine) || (state.filter === 'iss' && !linked))) continue;
      candidates.push({ step: row });
    }
    totalSteps = counts.all;
    const ready = segments[4] + segments[5];
    const ratio = counts.all ? Math.round(ready / counts.all * 100) : 0;
    summary.innerHTML = '<div><div class="big">' + ratio + '%</div><div class="meta">셋업률 · 연동+안정 ' + ready + '/' + counts.all
      + '</div></div><div><div class="bar" aria-label="셋업 단계 분포">' + segments.map((count, index) => count
        ? '<i class="mi-stage-' + stageColors[index] + '" style="flex:' + count + '" title="' + stages[index] + ' ' + count + '"></i>' : '').join('')
      + '</div><div class="legend">' + segments.map((count, index) => '<span><i class="mi-stage-' + stageColors[index] + '"></i>'
        + stages[index] + ' ' + count + '</span>').join('') + '</div></div><span class="sp"></span>'
      + '<div class="meta"><b class="' + (bad ? 'red' : '') + '">Lot 지남 ' + bad + '</b> · <b class="' + (warn ? 'orange' : '')
      + '">D-3 이내 ' + warn + '</b></div>';
    filterBar.innerHTML = (Object.keys(filters) as Filter[]).map(key => '<button type="button" class="chip'
      + (key === state.filter ? ' on' : '') + '" data-f="' + key + '" aria-pressed="' + (key === state.filter) + '">'
      + filters[key] + ' <span class="n">' + counts[key] + '</span></button>').join('');
    if (revealed && positions.has(revealed)) filterBar.insertAdjacentHTML('beforeend',
      '<button type="button" class="chip" data-a="hide-replay">' + h(rows[positions.get(revealed)!].code) + ' 임시 표시 해제</button>');
    filterRows(top);
  }

  function filterRows(top?: number): void {
    const query = state.query.trim().toLowerCase();
    shown = [];
    locations = new Map();
    let group: ViewRow | undefined;
    const append = (entry: ViewRow) => {
      locations.set(entry.step.id, shown.length);
      shown.push(entry);
    };
    for (const entry of candidates) {
      const row = entry.step;
      if (entry.group) {
        group = entry;
        if (!query && state.filter === 'all') append(entry);
        continue;
      }
      if (row.id !== revealed && query && ![row.code, row.name, row.tool_group, row.tool, row.ppid, row.owner, row.method, group?.step.name]
        .some(value => value?.toLowerCase().includes(query))) continue;
      if (group && !locations.has(group.step.id)) append(group);
      if (!group || !state.folded.has(group.step.id)) append(entry);
    }
    if (editor && !locations.has(editor.id)) { editor.draft.retire(); editor = undefined; }
    if ((!state.cursor || !locations.has(state.cursor.id)) && shown.length) {
      state.cursor = { id: shown[0].step.id, col: state.cursor?.col ?? 0 };
    }
    grid.setAttribute('aria-rowcount', String(shown.length + 1));
    empty.hidden = shown.length > 0;
    if (loaded && !shown.length) empty.innerHTML = totalSteps
      ? emptyAction('조건에 맞는 Step이 없어요.','조건 해제','data-a="clear-filter"')
      : !canWrite() ? emptyAction('Step이 없어요. 최신 제품 팩을 가져오세요.','팩 가져오기','data-a="packin"')
      : emptyAction('Step이 없어요. 엑셀에서 목록을 가져오세요.','Step 가져오기','data-a="import"') + '<p class="meta">' + Object.values(planTerms).map(h).join('<br>') + '</p>';
    lastRange = '';
    drawVisible(top);
  }

  function rowHeight(): number {
    return Number.parseFloat(win.getComputedStyle(grid).getPropertyValue('--mi-srh')) || 26;
  }

  function rowHtml(entry: ViewRow, index: number): string {
    const row = entry.step;
    const rowIndex = index + 2;
    const active = state.cursor?.id === row.id;
    const selected = ctx.selection.step === row.id && (!ctx.selection.plan || ctx.selection.plan === ref);
    if (entry.group) {
      const folded = state.folded.has(row.id);
      return '<div class="grr grp' + (active ? ' mi-group-active' : '') + '" role="row" aria-rowindex="' + rowIndex + '" data-g="' + h(row.id) + '" data-row="' + index
        + '"><div class="cell' + (active ? ' act' : '') + '" role="gridcell" id="' + cellId(index, 0) + '">'
        + '<button type="button" class="mi-group-fold" tabindex="-1" data-a="fold" aria-label="' + h(row.name + (folded ? ' 펼치기' : ' 접기'))
        + '" aria-expanded="' + !folded + '">' + icon(folded ? 'chev' : 'chevd', 'xs') + '</button><span class="mono mi-plan-code">' + h(row.code)
        + '</span></div><div role="gridcell">' + h(row.name) + '</div><div class="gsum" role="gridcell" aria-colspan="7">MI '
        + entry.group.total + ' · 연동·안정 ' + entry.group.ready + '/' + entry.group.total + '</div></div>';
    }
    const risk = risks.get(row.id) ?? 'none';
    const count = issues.get(row.id)?.open ?? 0;
    const measurement = /계측|measure|metrology/i.test(row.method);
    const cell = (col: number, markup: string) => {
      const [key, title] = columns[col];
      const editing = editor?.id === row.id && editor.col === col;
      const current = active && state.cursor?.col === col;
      return '<div class="cell c-' + key + (current ? ' act' : '') + '" role="gridcell"' + (current ? ' id="' + cellId(index, col) + '"' : '')
        + ' data-col="' + col + '"' + (key === 'code' || key === 'iss' || !canWrite() ? ' aria-readonly="true"' : '') + '>'
        + (editing ? '<input data-edit type="text" spellcheck="false" aria-label="' + title + ' 편집"'
          + (editor?.error ? ' aria-invalid="true"' : '') + ' value="' + h(editor!.value) + '">' : markup) + '</div>';
    };
    const dots = '<span class="dots ' + risk + '">' + stages.map((label, index) =>
      '<button type="button" class="' + (index < Number(row.stage) ? 'f' : '') + '" tabindex="-1" data-stage="' + (index + 1)
      + '" title="' + label + '" aria-label="셋업 ' + label + '" aria-pressed="' + (index + 1 === Number(row.stage)) + '"></button>').join('') + '</span>';
    const code = '<span class="mono mi-plan-code">' + h(row.code) + '</span>';
    return '<div class="grr' + (selected ? ' sel' : '') + '" role="row" aria-rowindex="' + rowIndex + '" aria-selected="' + selected
      + '" data-step="' + h(row.id) + '" data-row="' + index + '">' + cell(0, code)
      + cell(1, '<span title="' + h(row.name) + '">' + h(row.name) + '</span>'
        + (row.stale === 'true' ? '<span class="meta mi-plan-stale" title="파일에 없음">파일에 없음</span>' : ''))
      + cell(2, '<span class="mth' + (measurement ? ' ms' : '') + '" title="' + h(row.method) + '">' + icon(measurement ? 'wave' : 'scan', 'xs') + '<span class="mtx">' + h(row.method) + '</span></span>')
      + cell(3, '<span class="meta">' + h(row.tool_group) + '</span><span title="' + h(row.tool) + '">' + h(row.tool) + '</span>')
      + cell(4, '<span class="mono" title="' + h(row.ppid) + '">' + h(row.ppid) + '</span>')
      + cell(5, dots + '<span class="stg ' + risk + '">' + (stages[Number(row.stage) - 1] ?? '미지정') + '</span>')
      + cell(6, own(row.owner) ? '<b>' + h(row.owner) + '</b>' : h(row.owner))
      + cell(7, dateLabel(row.next_lot, ctx.today))
      + cell(8, '<button type="button" class="cnt" tabindex="-1" aria-label="열린 이슈 ' + count + '개">' + count + '</button>'
        + '<button type="button" class="ib" tabindex="-1" data-step-actions aria-label="이슈 연결 또는 새 이슈" title="이슈 연결 · 새 이슈">+</button>') + '</div>';
  }

  // Reuse matching cell layouts on large jumps while retaining actual row IDs and editable markup.
  let windowStart = 0;
  function recycle(start: number, end: number): void {
    const template = doc.createElement('template');
    const set = (el: Element, text: string, title = false) => {
      if (el.firstChild?.nodeType === 3 && !el.firstChild.nextSibling) el.firstChild.nodeValue = text;
      else if (el.textContent !== text) el.textContent = text;
      if (title && el.getAttribute('title') !== text) el.setAttribute('title', text);
    };
    for (let i = start; i < end; i++) {
      const entry = shown[i], row = entry.step;
      const offset = i - start;
      const node = body.children[offset] as HTMLElement | undefined;
      const prev = shown[windowStart + offset]?.step;
      // Reuse the cell tree in place only while the layout and decorations match.
      if (!node || !prev || node.dataset.step !== prev.id || !node.classList.contains('grr')
          || entry.group || row.id === state.cursor?.id || row.id === ctx.selection.step
          || node.classList.contains('sel') || node.querySelector('.act, [data-edit]')
          || row.method !== prev.method || row.stale !== prev.stale || row.next_lot !== prev.next_lot
          || issues.get(row.id)?.open !== issues.get(prev.id)?.open
          || own(row.owner) !== own(prev.owner)) {
        template.innerHTML = rowHtml(entry, i);
        hydrateIcons(template.content);
        if (node) node.replaceWith(template.content);
        else body.append(template.content);
        continue;
      }
      node.dataset.step = row.id;
      node.dataset.row = String(i);
      node.setAttribute('aria-rowindex', String(i + 2));
      const c = node.children;
      // Inactive cells keep no id. Only the active descendant needs an accessibility target.
      if (prev.code !== row.code) set(c[0].children[0], row.code);
      if (prev.name !== row.name) set(c[1].children[0], row.name, true);
      if (prev.tool_group !== row.tool_group) set(c[3].children[0], row.tool_group);
      if (prev.tool !== row.tool) set(c[3].children[1], row.tool, true);
      if (prev.ppid !== row.ppid) set(c[4].children[0], row.ppid, true);
      if (risks.get(row.id) !== risks.get(prev.id)) {
        const risk = risks.get(row.id) ?? 'none';
        c[5].children[0].className = 'dots ' + risk;
        c[5].children[1].className = 'stg ' + risk;
      }
      if (prev.stage !== row.stage) {
        const dots = c[5].children[0].children;
        for (let j = 0; j < dots.length; j++) {
          if ((j < Number(row.stage)) !== (j < Number(prev.stage))) dots[j].classList.toggle('f', j < Number(row.stage));
          if (j + 1 === Number(row.stage) || j + 1 === Number(prev.stage)) dots[j].setAttribute('aria-pressed', String(j + 1 === Number(row.stage)));
        }
        set(c[5].children[1], stages[Number(row.stage) - 1] ?? '미지정');
      }
      if (prev.owner !== row.owner) set(c[6].firstElementChild ?? c[6], row.owner);
    }
    while (body.children.length > end - start) body.lastElementChild!.remove();
  }

  const hint = find('[data-edit-hint]');
  hint.setAttribute('role','alert');
  function drawVisible(top?: number, settling = false): void {
    if (signal.aborted) return;
    const cursor = state.cursor;
    const entry = cursor && shown[locations.get(cursor.id) ?? -1];
    const text = editor ? '저장 안 됨 · Enter 저장 · Esc 취소' : saving ? '저장 중' : entry?.group ? 'Space 펼치기·접기'
      : entry && cursor?.col === 8 ? 'Enter 연결 이슈 · Shift+Enter 이슈 연결·만들기'
      : !entry || !cursor || !canWrite() || failed || cursor.col === 0 ? ''
      : cursor.col === 5 ? '1~6 셋업 단계 · Enter/F2 고치기' : 'Enter/F2 고치기 · 바로 입력하면 덮어써요';
    if (hint.textContent !== text) hint.textContent = text;
    const height = rowHeight();
    const usable = Math.max(0, grid.clientHeight - find('.grh').offsetHeight);
    const previousTop = grid.scrollTop;
    const scroll = top === undefined ? previousTop : Math.min(top, Math.max(0, shown.length * height - usable));
    const { start, end } = planWindow(shown.length, scroll, usable, height, shown.length > 1000 ? 2 : 7);
    const key = start + ':' + end + ':' + height;
    if (lastRange === key) return;
    // A viewport that settles by a row or two while opening keeps the rows it has. The buffer already covers them.
    if (settling && lastRange) {
      const [from, to, stride] = lastRange.split(':').map(Number);
      const visible = planWindow(shown.length, scroll, usable, height, 2);
      if (stride === height && from <= visible.start && to >= visible.end) return;
    }
    const reuse=!!lastRange && !editor && shown.length>200;
    lastRange = key;
    const focused = doc.activeElement as HTMLInputElement | null;
    const restore = focused?.hasAttribute('data-edit') && body.contains(focused)
      ? { start: focused.selectionStart, end: focused.selectionEnd } : undefined;
    body.style.paddingTop = start * height + 'px';
    body.style.paddingBottom = (shown.length - end) * height + 'px';
    if (reuse) recycle(start,end);
    else {
      body.innerHTML = shown.slice(start, end).map((entry, index) => rowHtml(entry, start + index)).join('');
      hydrateIcons(body);
    }
    if (scroll !== previousTop) grid.scrollTop = scroll;
    sizing.ready();
    windowStart=start;
    const selected = state.cursor ? locations.get(state.cursor.id) : undefined;
    if (selected !== undefined && selected >= start && selected < end) {
      grid.setAttribute('aria-activedescendant', cellId(selected, shown[selected].group ? 0 : state.cursor!.col));
    } else grid.removeAttribute('aria-activedescendant');
    if (restore) {
      const input = body.querySelector<HTMLInputElement>('[data-edit]');
      if (input && restoreFocus(input)) input.setSelectionRange(restore.start, restore.end);
      else restoreFocus(grid);
    }
  }

  function choose(index: number, col: number, focus = true): void {
    const entry = shown[index];
    if (!entry) return;
    state.cursor = { id: entry.step.id, col };
    if (origin) { origin.cursor = state.cursor; origin.moved = true; }
    const height = rowHeight();
    const visibleHeight = grid.clientHeight - find('.grh').offsetHeight;
    if (focus) {
      if (index * height < grid.scrollTop) grid.scrollTop = index * height;
      else if ((index + 1) * height > grid.scrollTop + visibleHeight) grid.scrollTop = (index + 1) * height - visibleHeight;
    }
    if (!entry.group && (ctx.selection.step !== entry.step.id || ctx.selection.plan !== ref)) {
      ctx.select({ step: entry.step.id, plan: ref });
    }
    drawVisible();
    const active = body.children[index - windowStart]?.children[entry.group ? 0 : col] as HTMLElement | undefined;
    if (active) active.id = cellId(index, entry.group ? 0 : col);
    for (const cell of Array.from(body.querySelectorAll('.cell.act'))) {
      cell.classList.remove('act');
      if (cell !== active) cell.removeAttribute('id');
    }
    active?.classList.add('act');
    if (active) grid.setAttribute('aria-activedescendant', active.id);
    for (const row of Array.from(body.querySelectorAll<HTMLElement>('[data-step]'))) {
      const selected = row.dataset.step === ctx.selection.step && ctx.selection.plan === ref;
      row.classList.toggle('sel', selected);
      row.setAttribute('aria-selected', String(selected));
    }
    if (focus) {
      restoreFocus(grid);
      if (active) {
        const visible = grid.getBoundingClientRect();
        const rect = active.getBoundingClientRect();
        if (rect.right > visible.right) grid.scrollLeft += rect.right - visible.right;
        else if (rect.left < visible.left) grid.scrollLeft -= visible.left - rect.left;
      }
    }
  }

  function toggle(id: string): void {
    if (state.folded.delete(id) === false) state.folded.add(id);
    state.cursor = { id, col: state.cursor?.col ?? 0 };
    remember();
    build();
    restoreFocus(grid);
  }

  function scrollToRow(index:number) {
    const height = rowHeight();
    const viewport = grid.clientHeight - find('.grh').offsetHeight;
    if (index * height < grid.scrollTop || (index + 1) * height > grid.scrollTop + viewport) grid.scrollTop = index * height;
  }

  function revealSelection(): void {
    if (lastWritable !== canWrite()) drawHeading();
    const selection = ctx.selection;
    const id = selection.step;
    if (!id || (selection.plan && selection.plan !== ref) || !positions.has(id) || state.cursor?.id === id) return;
    const group = parent.get(id);
    if (group && state.folded.delete(group)) build();
    if (!locations.has(id)) {
      state.filter = 'all';
      state.query = '';
      search.value = '';
      build();
    }
    const index = locations.get(id);
    if (index === undefined) return;
    state.cursor = { id, col: state.cursor?.col ?? 0 };
    scrollToRow(index);
    lastRange = '';
    drawVisible();
  }

  function install(next: Step[]): void {
    rows = next;
    size = undefined;
    savedRows = next.slice();
    submittedRows = savedRows;
    positions = new Map(rows.map((row, index) => [row.id, index]));
    const today = ctx.today;
    risks = new Map(rows.map(row => [row.id, status(row, today)]));
    parent = new Map();
    let group = '';
    for (const row of rows) {
      if (row.kind === 'proc') group = row.id;
      else if (group) parent.set(row.id, group);
    }
    readIssues();
    const selected = ctx.selection.step;
    if (selected && positions.has(selected) && (!ctx.selection.plan || ctx.selection.plan === ref)) {
      const owner = parent.get(selected);
      if (owner) state.folded.delete(owner);
      state.cursor = { id: selected, col: state.cursor?.col ?? 0 };
      if (!loaded && (state.filter !== 'all' || state.query)) {
        build();
        if (!locations.has(selected)) revealed = selected;
      }
    }
    loaded = true;
    build();
    if (selected && locations.has(selected) && state.cursor?.id === selected) {
      scrollToRow(locations.get(selected)!);
      drawVisible();
    }
  }

  let leaving = false;
  async function reload(force = false): Promise<void> {
    const ticket = ++loadRevision;
    const latest = ctx.data.plans.get(ref);
    const incoming = latest ?? plan;
    try {
      if (!latest) {
        // Undo can remove both the Plan and its sidecar. Never discard an active draft.
        if (!editor && !saving && !failed && await ctx.data.read(plan.path) === null) {
          if (signal.aborted || ticket !== loadRevision || leaving || editor || saving || failed) return;
          leaving = true;
          const sibling = [...ctx.data.plans.values()].find(item => item.productId === plan.productId);
          if (host.getClientRects().length && (sibling || !ctx.data.plans.size)) {
            await ctx.open('plan', sibling?.id);
          } else {
            controller.abort();
            host.classList.remove('mi-plan');
            emptyProduct(host, ctx);
          }
          return;
        }
        throw new Error('Plan 파일을 찾을 수 없어요. 제품 목록을 확인하세요.');
      }
      const [next, raw] = await Promise.all([ctx.data.steps(ref), ctx.data.read(incoming.path)]);
      if (ticket !== loadRevision || signal.aborted || saving || (failed && !force)) return;
      if (raw === null) throw new Error('Plan 파일을 찾을 수 없어요. 제품 목록을 확인하세요.');
      const fields = splitDocument(raw).fields;
      const meta = fields.mi_pack as RecordFields | undefined;
      const productFile = typeof meta?.exported === 'string' ? '' : incoming.path.slice(0, incoming.path.lastIndexOf('/') + 1) + '_제품.md';
      let exported: unknown = meta?.exported;
      if (productFile) {
        const product = await ctx.data.read(productFile);
        if (product) exported = (splitDocument(product).fields.mi_pack as RecordFields | undefined)?.exported;
      }
      if (ticket !== loadRevision || signal.aborted || saving || (failed && !force)) return;
      plan = incoming;
      packDate = typeof exported === 'string' ? exported.slice(0, 10) : '';
      sidecarPath = typeof fields.steps_file === 'string' ? incoming.path.slice(0, incoming.path.lastIndexOf('/') + 1) + fields.steps_file : '';
      host.dataset.stepFile = sidecarPath;
      const same = rows.length === next.length && rows.every((row, index) =>
        Object.keys(row).length === Object.keys(next[index]).length && Object.keys(row).every(key => row[key] === next[index][key]));
      if (force || !loaded || !same) {
        clearToast();
        if (editor && loaded) {
          failed = '편집 중에 Plan이 바뀌었어요. 편집을 끝내거나 바깥 값을 다시 불러오세요.';
          drawBanner();
          return;
        }
        failed = '';
        install(next);
      }
      drawHeading();
    } catch (error) {
      if (ticket !== loadRevision || signal.aborted) return;
      if (!loaded) empty.textContent = message(error);
      else { failed = message(error); drawBanner(); }
    }
  }

  function submit(): void {
    if (byteSize() > planSizeLimit) {
      failed = oversize;
      drawBanner();
      ctx.notify(failed);
      return;
    }
    const sent = rows.slice();
    const pending = ctx.data.writeSteps(ref, sent, submittedRows);
    submittedRows = sent;
    saving = pending;
    if (!signal.aborted) hint.textContent = '저장 중';
    pending.then(() => {
      if (saving !== pending) return;
      saving = undefined;
      savedRows = sent;
      drawVisible();
      if (!signal.aborted && ctx.selection.plan === ref && ctx.selection.step) ctx.refresh();
      if (deferredMetadata && !signal.aborted) { deferredMetadata = false; void reload(); }
    }, error => {
      if (saving !== pending) return;
      saving = undefined;
      failed = 'Plan 변경을 저장하지 못했어요. ' + message(error);
      clearToast();
      if (!signal.aborted) { hint.textContent = '저장 안 됨'; drawBanner(); }
      ctx.notify(failed);
    });
  }

  function clearToast(): void {
    win.clearTimeout(toastTimer);
    host.querySelector('.toast')?.remove();
  }

  function undoCell(redo = false, importUndo?: () => Promise<void>): void {
    if (!canWrite()) { readOnly(); return; }
    if (failed) { ctx.notify('저장 상태를 먼저 확인하세요.'); return; }
    clearToast();
    replay = replay.then(async () => {
      if (saving) await saving;
      if (signal.aborted || !grid.getClientRects().length) return;
      if (failed || editor || !canWrite()) { ctx.notify('편집을 마치고 저장 상태를 확인하세요.'); return; }
      const before = rows.slice();
      if (importUndo) await importUndo();
      else await replayHistory(ctx,grid,sidecarPath || plan.path,redo);
      if (signal.aborted) {
        if (importUndo) ctx.notify(plan.plan + ' 엑셀 가져오기를 되돌렸어요.');
        return;
      }
      await reload();
      if (signal.aborted || failed || editor || saving) return;
      const action = redo ? '다시 실행' : '되돌림';
      let missingChanged = false;
      for (const previous of before) {
        const index = positions.get(previous.id);
        if (index === undefined) { ctx.notify(action + ' · ' + previous.code + ' Step 제거'); return; }
        const next = rows[index];
        if (previous.stale !== next.stale) missingChanged = true;
        const key = Object.keys(previous).find(k => (previous[k] || '') !== (next[k] || '') && k !== 'stale');
        if (!key) continue;
        const col = columnFor(key);
        revealed = '';
        state.folded.delete(parent.get(next.id) ?? '');
        build();
        if (!locations.has(next.id)) { revealed = next.id; build(); }
        const at = locations.get(next.id);
        if (at !== undefined) choose(at, Math.max(0,col));
        ctx.notify(action + ' · ' + changeText(previous,next,key));
        return;
      }
      if (rows.length > before.length) ctx.notify(action + ' · Step ' + (rows.length - before.length) + '개 추가');
      else if (missingChanged || importUndo) ctx.notify(action + ' · ' + plan.plan + ' 엑셀 가져오기');
    }).catch(error => ctx.notify(message(error)));
  }

  function columnFor(key: string): number {
    return columns.findIndex(([name]) => name === (key === 'method' ? 'meth' : key === 'next_lot' ? 'lot'
      : key === 'tool_group' ? 'tool' : key));
  }

  function changeText(previous: Step, next: Step, key: string): string {
    const label = columns[columnFor(key)]?.[1] ?? key;
    const value = (row: Step) => (key === 'stage' ? stages[Number(row.stage) - 1] : row[key]) || '—';
    return previous.code + ' ' + label + ' ' + value(previous) + ' → ' + value(next);
  }

  function showChange(previous: Step, next: Step, key: string): void {
    clearToast();
    const toast = doc.createElement('div');
    toast.className = 'toast show';
    toast.setAttribute('role', 'status');
    toast.innerHTML = '<span>' + h(changeText(previous,next,key))
      + '</span><button type="button" class="btn" data-a="undo-cell">되돌리기</button>';
    host.append(toast);
    placeUndo(toast);
    toastTimer = win.setTimeout(clearToast, 4000);
  }

  function change(id: string, patch: StepChanges, save = true): boolean {
    if (!canWrite()) { readOnly(); return false; }
    if (failed && save) { ctx.notify('저장 상태를 먼저 확인하세요.'); return false; }
    const index = positions.get(id);
    if (index === undefined) return false;
    const previous = rows[index];
    const key = Object.keys(patch).find(key => patch[key] !== previous[key]);
    if (!key) return true;
    const next = { ...previous, ...patch } as Step;
    const nextSize = byteSize() + lineBytes(Object.values(next)) - lineBytes(Object.values(previous));
    if (nextSize > planSizeLimit) { ctx.notify(oversize); return false; }
    if (save && !signal.aborted) showChange(previous, next, key);
    size = nextSize;
    rows[index] = next;
    risks.set(id, status(rows[index], ctx.today));
    build();
    if (save) submit();
    return true;
  }

  function startEdit(initialValue?: string): void {
    const cursor = state.cursor;
    const index = cursor ? positions.get(cursor.id) : undefined;
    if (!cursor || index === undefined || rows[index].kind === 'proc') return;
    if (!canWrite()) { readOnly(); return; }
    if (failed) { ctx.notify('저장 상태를 먼저 확인하세요.'); return; }
    if (editor) return;
    const key = columns[cursor.col][0];
    if (key === 'code' || key === 'iss') return;
    clearToast();
    const row = rows[index];
    const value = key === 'meth' ? row.method : key === 'lot' ? row.next_lot : key === 'tool'
      ? row.tool_group ? row.tool_group + ' · ' + row.tool : row.tool : row[key];
    const draft = fieldDraft(doc,ctx,sidecarPath || plan.path,row.id,key,value);
    const prior = draft.prior?.text !== value ? draft.prior : undefined;
    editor = { ...cursor, draft, value: prior?.text ?? initialValue ?? value };
    if (prior) {
      editor.conflict = prior.before !== value;
      ctx.notify('저장하지 못한 초안이에요. 바깥 값은 ‘' + value + '’입니다. 값을 확인하거나 Esc로 취소하세요.');
    } else if (initialValue !== undefined) draft.update(initialValue);
    lastRange = '';
    drawVisible();
    const input = body.querySelector<HTMLInputElement>('[data-edit]');
    restoreFocus(input);
    if (initialValue === undefined || prior) input?.select();
    else input?.setSelectionRange(initialValue.length, initialValue.length);
  }

  function commitEditor(): boolean {
    if (!editor) return true;
    if (editor.conflict) { ctx.notify('바깥 값이 바뀌었어요. 값을 다시 입력하거나 Esc로 취소하세요.'); return false; }
    const edit = editor;
    const key = columns[edit.col][0];
    const value = key === 'lot' || key === 'stage' ? edit.value.trim() : edit.value;
    let patch: StepChanges = {};
    if (!canWrite()) { readOnly(); return false; }
    if (key === 'stage' && value && !/^[1-6]$/.test(value)) {
      ctx.notify('셋업 단계는 1부터 6까지 입력하세요.');
      edit.error = true;
      body.querySelector('[data-edit]')?.setAttribute('aria-invalid', 'true');
      return false;
    }
    if (key === 'lot' && value && !isDateKey(value) && value !== rows[positions.get(edit.id)!].next_lot) {
      ctx.notify('다음 Lot 날짜는 YYYY-MM-DD 형식으로 입력하세요.');
      edit.error = true;
      body.querySelector('[data-edit]')?.setAttribute('aria-invalid', 'true');
      return false;
    }
    if (key === 'tool') {
      const split = value.indexOf('·');
      patch = split < 0 ? { tool: value } : { tool_group: value.slice(0, split).trim(), tool: value.slice(split + 1).trim() };
    } else patch = { [key === 'meth' ? 'method' : key === 'lot' ? 'next_lot' : key]: value };
    editor = undefined;
    if (!change(edit.id, patch, !failed)) { editor = edit; return false; }
    if (failed) edit.draft.retire();
    else if (saving) void saving.then(edit.draft.drop,edit.draft.retire);
    else edit.draft.drop();
    lastRange = '';
    drawVisible();
    return true;
  }

  function move(vertical: number, horizontal: number, wrap = false): void {
    if (!shown.length) return;
    let index = state.cursor ? locations.get(state.cursor.id) ?? 0 : 0;
    let col = state.cursor?.col ?? 0;
    if (shown[index].group && horizontal && wrap) {
      index += horizontal;
      col = horizontal > 0 ? 0 : columns.length - 1;
    } else {
      col += horizontal;
      if (col === toolColumn && !toolHeader.offsetWidth) col += horizontal < 0 ? -1 : 1;
      index += vertical;
      if (wrap && col < 0) { index--; col = columns.length - 1; }
      else if (wrap && col >= columns.length) { index++; col = 0; }
    }
    choose(Math.max(0, Math.min(index, shown.length - 1)), Math.max(0, Math.min(col, columns.length - 1)));
  }

  async function compare(): Promise<void> {
    if (!commitEditor()) return;
    const ui = dialog('Plan 변경 비교', 'cols', plan.plan);
    const draft = new Map(rows.map(row => [row.id, row]));
    const previous = new Map(savedRows.map(row => [row.id, row]));
    try {
      const external = await ctx.data.steps(ref);
      if (!ui.overlay.open) return;
      const changes = external.flatMap(row => {
        const local = draft.get(row.id), base = previous.get(row.id);
        if (!local || !base) return [];
        return Object.keys(local).filter(key => local[key] !== base[key]).map(key => ({ id: row.id, key, code: row.code, local: local[key], external: row[key] }));
      });
      ui.content.innerHTML = changes.length ? '<table class="dt"><thead><tr><th>Step</th><th>열</th><th>바깥 값</th><th>내 값</th></tr></thead><tbody>'
        + changes.map(change => '<tr><td>' + h(change.code) + '</td><td>' + h(change.key) + '</td><td>' + h(change.external ?? '')
          + '</td><td>' + h(change.local) + '</td></tr>').join('') + '</tbody></table>'
        : '<div class="meta">비교할 셀 변경이 없어요. 바깥 값을 다시 불러오세요.</div>';
      ui.footer.innerHTML = '<button type="button" class="btn" data-close>닫기</button>'
        + (changes.length ? '<button type="button" class="btn pri" data-mine>내 것으로</button>' : '');
      ui.footer.querySelector('button[data-mine]')?.addEventListener('click', async () => {
        if (!canWrite()) { readOnly(); return; }
        ui.busy(true);
        try {
          const current = await ctx.data.steps(ref);
          const latest = new Map(current.map(row => [row.id, row]));
          if (changes.some(item => latest.get(item.id)?.[item.key] !== item.external)) {
            throw new Error('비교하는 동안 값이 다시 바뀌었어요. 비교를 다시 여세요.');
          }
          failed = '';
          editor?.draft.retire();
          editor = undefined;
          install(current);
          for (const item of changes) {
            const index = positions.get(item.id);
            if (index === undefined) continue;
            const previous = rows[index];
            rows[index] = { ...previous, [item.key]: item.local };
            size = undefined;
            risks.set(item.id, status(rows[index], ctx.today));
          }
          drawBanner();
          build();
          submit();
          ui.busy(false);
          ui.close();
        } catch (error) {
          ui.content.textContent = message(error);
          ui.busy(false);
        }
      }, { once: true });
    } catch (error) {
      if (ui.overlay.open) ui.content.textContent = message(error);
    }
  }

  function addStep() {
    if (!canWrite()) { readOnly(); return; }
    if (!loaded || failed) { ctx.notify('Plan을 불러온 뒤 저장 상태를 확인하세요.'); return; }
    const base = submittedRows;
    const ui = dialog('Step 추가', 'plus', plan.plan);
    guardFieldHistory(ui.overlay);
    ui.content.innerHTML = '<form><label class="mrow">Step 코드<input required name="code" autocomplete="off"></label>'
      + '<label class="mrow">이름<input required name="name" autocomplete="off"></label>'
      + '<label class="mrow">공정 묶음<select name="group"><option value="">미분류</option>'
      + base.filter(row => row.kind === 'proc').map(row =>
        '<option value="' + h(row.id) + '">' + h(row.code + ' ' + row.name) + '</option>').join('')
      + '</select></label><div role="alert" class="red"></div></form>';
    const form = ui.content.querySelector('form')!;
    form.id = 'mi-add-step-' + gridId;
    ui.footer.innerHTML = '<span class="sp"></span><button type="button" class="btn" data-close>취소</button>'
      + '<button type="submit" class="btn pri" form="' + form.id + '">추가</button>';
    const error = form.querySelector<HTMLElement>('[role=alert]')!;
    const button = ui.footer.querySelector<HTMLButtonElement>('[type=submit]')!;
    form.querySelector('input')!.focus();
    form.addEventListener('keydown', event => {
      if (keyboard(event,form)==='nothing' && event.key === 'Enter') event.preventDefault();
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (button.disabled || signal.aborted) return;
      const fields = new FormData(form);
      const code = String(fields.get('code')).trim();
      const name = String(fields.get('name')).trim();
      const group = String(fields.get('group'));
      if (!code || !name) { error.textContent = 'Step 코드와 이름을 입력하세요.'; return; }
      if (base.some(row => row.code === code)) { error.textContent = '이미 있는 코드예요. 다른 코드를 입력하세요.'; return; }
      if (!canWrite() || failed || base !== submittedRows) {
        error.textContent = 'Plan이 바뀌었어요. 닫고 최신 목록을 확인하세요.';
        return;
      }
      const id = nextRandomId('S', value => positions.has(value));
      const next = base.slice();
      const after = group ? positions.get(group)! : -1;
      const end = base.findIndex((row,index) => index > after && row.kind === 'proc');
      const row = { ...blankStep(id,code,'mi'), name };
      if (byteSize() + lineBytes(Object.values(row)) > planSizeLimit) { error.textContent = oversize; return; }
      next.splice(end < 0 ? base.length : end, 0, row);
      button.disabled = form.inert = true;
      ui.busy(true);
      try {
        await ctx.data.writeSteps(ref, next, base);
        ui.busy(false);
        ui.close();
        if (signal.aborted) return;
        revealed = '';
        clearToast();
        state.filter = 'all';
        state.query = search.value = '';
        state.folded.delete(group);
        remember();
        install(next);
        choose(locations.get(id)!, 1);
        offerUndo(host, ctx, code + ' Step을 추가했어요.');
      } catch (cause) {
        button.disabled = form.inert = false;
        ui.busy(false);
        error.textContent = message(cause);
      }
    });
    signal.addEventListener('abort', ui.close, { once: true });
    ui.overlay.addEventListener('close', () => signal.removeEventListener('abort', ui.close), { once: true });
  }

  host.addEventListener('click', event => {
    const target = event.target as HTMLElement;
    const button = target.closest<HTMLButtonElement>('button');
    const action = button?.dataset.a;
    if (action === 'hide-replay') {
      if (!commitEditor()) return;
      revealed = ''; build(); restoreFocus(grid); return;
    }
    if (action === 'clear-filter') {
      revealed = '';
      state.filter = 'all';
      search.value = state.query = '';
      const top = origin?.top ?? 0;
      if (origin) state.cursor = origin.cursor;
      origin = undefined;
      remember(); build(top); restoreFocus(search);
      return;
    }
    if (action === 'undo-cell') {
      if (!editor) { undoCell(); restoreFocus(grid); }
      return;
    }
    if (action === 'raw') { if (commitEditor()) ctx.source(plan.path); return; }
    if (action === 'reload') { editor?.draft.drop(); editor = undefined; void reload(true); return; }
    if (action === 'compare') { void compare(); return; }
    if (button?.dataset.plan || action === 'packin' || action === 'packout' || action === 'import' || action === 'add-step') {
      if (!commitEditor()) return;
      const activate = () => {
        if (signal.aborted) return;
        if (button?.dataset.plan) ctx.open('plan', button.dataset.plan);
        else if (action === 'import') openImport(ctx, ref, run => undoCell(false,run));
        else if (action === 'add-step') addStep();
        else openPack(ctx, action === 'packin' ? 'in' : 'out', ref);
      };
      if (saving && !button?.dataset.plan) void saving.then(activate, error => ctx.notify(message(error)));
      else activate();
      return;
    }
    if (button?.dataset.f) {
      if (!commitEditor()) return;
      revealed = '';
      state.filter = button.dataset.f as Filter;
      grid.scrollTop = 0;
      remember();
      build();
      restoreFocus(filterBar.querySelector<HTMLButtonElement>('[data-f="' + state.filter + '"]'));
      return;
    }
    const gridRow = target.closest<HTMLElement>('[data-row]');
    if (!gridRow || target.closest('[data-edit]')) return;
    const id = gridRow.dataset.step ?? gridRow.dataset.g;
    if (!id || !commitEditor()) return;
    // A commit can change which rows match. Never apply the click by the old index.
    const index = locations.get(id);
    if (index === undefined) return;
    const row = shown[index];
    if (!row) return;
    if (row.group) { toggle(row.step.id); return; }
    const cell = target.closest<HTMLElement>('[data-col]');
    choose(index, Number(cell?.dataset.col ?? 0));
    if (button && cell?.dataset.col === '8') stepIssues(row.step, button.hasAttribute('data-step-actions'));
    if (button?.dataset.stage) change(row.step.id, { stage: button.dataset.stage });
  }, { signal });

  host.addEventListener('dblclick', event => {
    if (!(event.target as HTMLElement).closest('[data-col]') || (event.target as HTMLElement).closest('button,[data-edit]')) return;
    startEdit();
  }, { signal });

  function applySearch() {
    win.cancelAnimationFrame(searchFrame);
    searchFrame = 0;
    if (signal.aborted || state.query === search.value) return;
    if (!state.query) origin = { top:grid.scrollTop, cursor:state.cursor };
    state.query = search.value;
    const top = state.query ? 0 : origin?.top ?? 0;
    const moved = !state.query && origin?.moved;
    if (!state.query && origin) {
      state.cursor = origin.cursor;
      origin = undefined;
    }
    // Keep an unfinished cell and its draft visible without submitting it.
    const pinned = state.query && editor ? editor.id : '';
    if (revealed !== pinned) {
      revealed = pinned;
      build(top);
    } else filterRows(top);
    if (moved && state.cursor) {
      const index = locations.get(state.cursor.id);
      if (index !== undefined) { scrollToRow(index); drawVisible(); }
    }
  }
  function queueSearch() {
    if (!searchFrame) searchFrame = win.requestAnimationFrame(applySearch);
  }
  bindFilterEscape(search, grid, () => {
    search.dispatchEvent(new Event('input', { bubbles: true }));
    applySearch();
    remember();
  });
  search.addEventListener('input', event => {
    if ((event as InputEvent).isComposing) return;
    queueSearch();
    // A whole pasted code can paint before the next frame. Respect a later
    // input or composition that supersedes it in the same turn.
    const value = search.value;
    if (((event as InputEvent).data?.length ?? 0) > 1) queueMicrotask(() => {
      if (searchFrame && search.value === value) applySearch();
    });
  }, { signal });
  search.addEventListener('compositionstart', () => {
    win.cancelAnimationFrame(searchFrame);
    searchFrame = 0;
  }, { signal });
  search.addEventListener('compositionend', queueSearch, { signal });
  search.addEventListener('change', () => { if (searchFrame) applySearch(); remember(); }, { signal });
  search.addEventListener('blur', () => { if (searchFrame) applySearch(); }, { signal });
  guardFieldHistory(host,signal);
  grid.addEventListener('input', event => {
    const input = event.target as HTMLInputElement;
    if (!editor || !input.hasAttribute('data-edit')) return;
    editor.value = input.value;
    editor.draft.update(input.value);
    editor.conflict = editor.error = false;
    input.removeAttribute('aria-invalid');
  }, { signal });
  grid.addEventListener('focusout', event => {
    if (editor && (event.target as HTMLElement).hasAttribute('data-edit')
        && event.relatedTarget && !host.contains(event.relatedTarget as Node)) commitEditor();
  }, { signal });

  // Obsidian handles F2 (rename file) before the grid receives the key.
  const app = (win as Window & { app?: obsidian.App }).app;
  if (app) {
    const { Scope } = obsidian;
    const scope = new Scope(app.scope);
    let pushed = false;
    scope.register(null, null, event => {
      if (event.target === grid && keyboard(event,grid)==='list' && routePaletteKey(event, ctx)) return false;
    });
    scope.register([], 'F2', event => {
      if (event.target !== grid || keyboard(event,grid)!=='list') return;
      startEdit();
      return false;
    });
    const leave = () => {
      if (pushed) app.keymap.popScope(scope);
      pushed = false;
    };
    grid.addEventListener('focus', () => queueMicrotask(() => {
      if (!signal.aborted && !pushed && doc.activeElement === grid) {
        pushScope(app, scope, grid);
        pushed = true;
      }
    }), { signal });
    grid.addEventListener('blur', leave, { signal });
    signal.addEventListener('abort', leave, { once: true });
  }

  grid.addEventListener('keydown', event => {
    if (keyboard(event,grid)==='nothing') return;
    const { key } = event;
    const input = (event.target as HTMLElement).closest('[data-edit]');
    if (input && editor) {
      if (!['Enter', 'Tab', 'Escape'].includes(key)) return;
      event.preventDefault();
      event.stopPropagation();
      if (key === 'Escape') { editor.draft.drop(); editor = undefined; lastRange = ''; drawVisible(); restoreFocus(grid); }
      else {
        const cursor = state.cursor;
        if (!commitEditor()) return;
        if (cursor && locations.has(cursor.id)) state.cursor = cursor;
        move(key === 'Enter' ? 1 : 0, key === 'Tab' ? event.shiftKey ? -1 : 1 : 0, key === 'Tab');
      }
      return;
    }
    if ((event.target as HTMLElement).closest('button') && (key === ' ' || key === 'Enter')) return;
    const cursor = state.cursor;
    const active = cursor ? locations.get(cursor.id) : undefined;
    const entry = active === undefined ? undefined : shown[active];
    const shortcut = bodyShortcut(event);
    if (shortcut === 'undo' || shortcut === 'redo') undoCell(shortcut === 'redo');
    else if (event.altKey || event.metaKey) return;
    else if ((key === 'Home' || key === 'End') && event.target === grid && !editor) {
      const end = key === 'End';
      const index = event.ctrlKey ? (end ? shown.length - 1 : 0) : active ?? 0;
      choose(index, end ? columns.length - 1 : 0);
    }
    else if (event.ctrlKey) return;
    else if (key === 'ArrowDown') move(1, 0);
    else if (key === 'ArrowUp') move(-1, 0);
    else if (key === 'ArrowLeft') move(0, -1);
    else if (key === 'ArrowRight') move(0, 1);
    else if (key === 'Tab') {
      if (!cursor || (active === 0 && (cursor.col === 0 || entry?.group) && event.shiftKey)
          || (active === shown.length - 1 && (cursor.col === columns.length - 1 || entry?.group) && !event.shiftKey)) return;
      move(0, event.shiftKey ? -1 : 1, true);
    } else if (key === ' ' && entry?.group) toggle(entry.step.id);
    else if (key === 'Enter' && entry && !entry.group && cursor?.col === 8) stepIssues(entry.step, event.shiftKey);
    else if (key === 'Enter' || key === 'F2') startEdit();
    else if (/^[1-6]$/.test(key) && entry && !entry.group && cursor?.col === 5) change(entry.step.id, { stage: key });
    // In a cell that takes text '?' is a letter.
    else if (key === '?' && (!entry || entry.group || ['code','iss'].includes(columns[cursor!.col][0]))) ctx.action('help');
    else if (key.length === 1 && key !== ' ') startEdit(key);
    else return;
    event.preventDefault();
    event.stopPropagation();
  }, { signal });

  grid.addEventListener('scroll', () => {
    if (loaded) { state.scroll = grid.scrollTop; state.left = grid.scrollLeft; }
    if (!frame) frame = win.requestAnimationFrame(() => { frame = 0; drawVisible(); });
  }, { signal, passive: true });
  const observer = frameResize(grid, () => {
    if (!editor && state.cursor?.col === toolColumn && !toolHeader.offsetWidth) {
      state.cursor.col++;
      lastRange = '';
    }
    drawVisible(undefined, true);
  });
  observer.observe(grid);
  // The grid viewport can stay the same size while the virtual row stride changes.
  const root = host.closest('.mi-root');
  const spacing = new MutationObserver(() => drawVisible());
  if (root) spacing.observe(root, { attributes: true, attributeFilter: ['data-density', 'data-line-spacing'] });
  root?.addEventListener('focusin', event => {
    if (event.target === event.currentTarget) revealSelection();
  }, { signal });
  const unsubscribe = ctx.data.subscribe(path => {
    if (signal.aborted) return;
    if (!path || path.startsWith('MI/이슈/')) {
      readIssues();
      if (loaded) build();
    }
    // A Step file that could not be read has not told its name yet.
    const unread = !loaded && path.endsWith('.steps.tsv');
    if (!path || path === plan.path || path === sidecarPath || unread || path === plan.path.slice(0, plan.path.lastIndexOf('/') + 1) + '_제품.md') {
      if (saving) deferredMetadata = true;
      else if (!failed) void reload();
    }
  });
  drawHeading();
  const enterGrid = gridEntry(host, signal, () => {
    if (loaded && shown.length && !editor) restoreFocus(grid);
  });
  const scroll = state.scroll, left = state.left;
  void reload().then(() => {
    if (signal.aborted) return;
    if (!ctx.selection.step || !positions.has(ctx.selection.step)) grid.scrollTop = scroll;
    grid.scrollLeft = left;
    drawVisible(undefined, true);
    enterGrid();
  });
  // Quitting must not drop a cell that is still being typed in.
  const leave = async () => { if (!failed) commitEditor(); await saving; };
  unopenedInput.add(leave);
  return () => {
    unopenedInput.delete(leave);
    if (searchFrame) {
      win.cancelAnimationFrame(searchFrame);
      state.query = search.value;
    }
    Object.assign(remembered, state);
    controller.abort();
    // Closing an Obsidian tab with Ctrl+W can remove the input without a focusout.
    if (editor && (failed || !commitEditor())) {
      editor.draft.retire();
      ctx.notify('닫은 Plan의 셀을 저장하지 못했어요. Plan을 다시 열어 값을 확인하세요.');
    }
    clearToast();
    observer.disconnect();
    spacing.disconnect();
    unsubscribe();
    if (frame) win.cancelAnimationFrame(frame);
    delete host.dataset.stepFile;
    host.classList.remove('mi-plan');
  };
};
