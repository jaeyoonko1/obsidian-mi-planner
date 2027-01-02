import { frameResize } from '../util/frameResize';
import { gridEntry } from './gridEntry';
import { tomorrowKey } from './issueMenu';
import { emptyAction } from '../ui/empty';
import { bindFilterEscape } from './filterEscape';
import { stringifyYaml } from "obsidian";
import { listContext } from '../actions';
import { bodyShortcut } from '../editor/keys';
import { replay } from '../ui/undoToast';
import { keyboard, restoreFocus, type Context, type Data, type Issue, type Plan, type Render, type Step, type Write } from "../contract";
import { nextIssueId } from "../data/stateFiles";
import { ISSUE_PRIORITY_LABELS, ISSUE_STATUS_LABELS, issueToFrontmatter } from "../core/model";
import {
  DEFINITIONS_PATH, bucket, childLevel, fieldList,
  groupOptions, groupPatch, levelList, type Definitions,
} from "../core/structure/definitions";
import { dropZone, planMove, type DropZone } from "../core/structure/move";
import { ancestors, branchIds, buildTree, visibleRows, type Board, type Row } from "../core/structure/tree";
import { boardPath, excludeFromBoard, issuesForBoard, newBoardId, parseBoard, validateBoardName, type BoardScope } from "../core/structure/boards";
import { icon } from "../util/dom";
import { issueTone, loadTones } from "../ui/tones";
import { isElement, isNode, isTag } from "../util/node";
import { editLevels, notifyError, offerUndo, showDialog } from "./structure/dialogs";
import { groupMenu, rowMenu, type AddPosition } from "./structure/menu";
import { copyIssues, jsonObject, readDefinitions, snapshotIssue, stepRefs, trashBranch } from "./structure/records";
import { bindIcons, boardBarHtml, esc, levelIcon, mark, patchRow, statusRing, structureMarkup, syncBoardHeaders, tool } from "./structure/render";
import { scaled, tableWidths } from "./tableWidths";
import { allIssueColumns, boardColumns, splitRoots, attachMembers, boardState, boardView, columns, moveBoard, type BoardView, type Mode } from "./structureBoards";
import { addRow, bindInline, editCell, newIssueFill } from "./issueInline";

// Undo and redo keys keep their order, also when the undo draws the view again.
const histories = new WeakMap<Data,Promise<void>>();
function inTurn(ctx: Context, step: () => Promise<void> | void): void {
  histories.set(ctx.data,(histories.get(ctx.data) ?? Promise.resolve()).then(step).catch(error => notifyError(ctx,error)));
}
export function replayStructure(ctx: Context, root: HTMLElement, redo: boolean): void {
  inTurn(ctx, async () => {
    await replay(ctx,root,{list:true},redo);
    ctx.refresh();
  });
}

export { icon };
export { notifyError, offerUndo, showDialog } from "./structure/dialogs";
export { jsonObject, readDefinitions, stepRefs, trashBranch } from "./structure/records";
export { bindIcons, dueLabel, esc, levelIcon, mark, statusRing, tool } from "./structure/render";

interface ViewState extends Omit<BoardView, "selected" | "branchFolds"> {
  revealed: string; showDone: boolean;
  boardId: string; branchFolds: Set<string>; selected: Set<string>; anchor: string; ref: string; refFocus: boolean;
}
type BoardEdit = { label: string; apply: (current: Board) => Board; writes: Write[] };
const drafts = new WeakMap<Data, Map<string, BoardEdit>>();
const states = new WeakMap<HTMLElement, ViewState>();
const otherKey = ":unclassified";

export const structureJumps = new WeakMap<HTMLElement, (id: string) => void>();
export const newChildEdit = new WeakMap<Data, Issue>();

const rowMarkup = new WeakMap<Issue,{key:string; html:string}>();

export const renderStructure: Render = (host, owner, ref) => {
  const ctx = listContext(owner);
  const data = ctx.data;
  const listeners = new AbortController();
  const stateRoot = host.closest<HTMLElement>(".mi-root") ?? host;
  const session = boardState(data, false, ctx.selection.issue);
  const previous = states.get(stateRoot);
  const route = /^board:([^:]+)(?::(.+))?$/.exec(ref);
  const createScope = /^board-new:(personal|department)$/.exec(ref)?.[1] as BoardScope | undefined;
  const boardId = route?.[1] || session.lastBoardId;
  const all = boardId === "default";
  const saved = boardView(session.byBoard[boardId], all);
  const view: ViewState = previous?.boardId === boardId ? previous : {
    ...saved, boardId, branchFolds: new Set(saved.branchFolds), selected: new Set(saved.selected),
    anchor: saved.cursor, ref: "", refFocus: false, revealed: "", showDone: false,
  };
  states.set(stateRoot, view);
  if (ref === "free") view.mode = "tree";
  const requested = ref.startsWith("reveal:") ? ref.slice(7) : "";
  const newRef = !!requested || !!route || !!createScope || view.ref !== ref;
  const direct = newRef ? requested || route?.[2] || (ref && data.issues.has(ref) ? ref : "") : "";
  view.ref = ref;
  const pending = drafts.get(data) ?? new Map<string, BoardEdit>();
  drafts.set(data, pending);
  let reviewed = false;
  let loading = 0;
  let boardMessage = "";
  let jump = direct;
  let pendingRow = "";
  let definitions = { value: data.state<Definitions>("structure", {}), text: null as string | null };
  let configReady = false;
  let board: Board = { name: "전체 이슈", placements: {}, ...(all ? {} : { issueIds: [] }) };
  let boardText: string | null = null;
  let boardReady = false;
  let loadError = "";
  let links = new Map<string, { plan: Plan; step: Step }>();
  let tree = buildTree([]);
  let levels = levelList(undefined, ctx.levels());
  let fields = fieldList(definitions.value.fields);
  let byLevel = new Map(levels.map(level => [level.key, level]));
  let grouping = "status";
  let contiguous: string[] = [];
  let folds = new Set<string>();
  // A search starts unfolded and folds on its own, so clearing it brings the saved folds back.
  let searchOtherFolded = false;
  let searchFolds = new Set<string>();
  const savedFolds = () => view.query.trim() ? searchFolds : view.focus ? view.branchFolds : view.folded[view.mode];
  let entries: Array<Row | { group: string; label: string; count: number; footer?: true }> = [];
  const stats = new Map<string, { done: number; total: number }>();
  let windowStart = 0;
  let windowSize = 0;
  let measured = false;
  let renderedRows = "", renderedBar = "", renderedToolbar = "";
  let stale = false;
  const slots: HTMLElement[] = [];
  let detail: ReturnType<typeof setTimeout> | undefined;
  let busy = false;
  let idle: (() => void) | undefined;
  let keyboardMove = Promise.resolve();
  let drag = "";
  let highlight: HTMLElement | null = null;
  const active = () => !listeners.signal.aborted && states.get(stateRoot) === view && host.parentElement !== null;
  const options = { signal: listeners.signal };
  host.classList.add("mi-structure");
  host.innerHTML = structureMarkup;
  const bar = host.querySelector<HTMLElement>(".mi-board-bar")!;
  const toolbar = host.querySelector<HTMLElement>("[data-structure-toolbar]")!;
  const scroller = host.querySelector<HTMLElement>(".st")!;
  const body = host.querySelector<HTMLElement>("[data-structure-rows]")!;
  const header = scroller.querySelector<HTMLElement>(".sth")!;
  const preview = host.querySelector<HTMLElement>(".mi-title-anchor .mi-task-preview")!;
  let previewFrame = 0;
  function previewTitle() {
    if (previewFrame || !scroller.contains(host.ownerDocument.activeElement)) return;
    previewFrame = requestAnimationFrame(() => {
      previewFrame = 0;
      if (!active()) return;
      const focused = host.ownerDocument.activeElement;
      const row = focused === scroller ? body.querySelector(".str.cur") : focused?.closest(".str");
      const title = row && body.contains(row) ? row.querySelector<HTMLElement>(".mi-structure-title") : null;
      const hidden = !title || !focused?.matches(":focus-visible") || title.scrollWidth <= title.clientWidth;
      // Writing an unchanged attribute or text still restyles every visible row through the :has() rules.
      if (preview.hidden !== hidden) preview.hidden = hidden;
      if (!hidden && preview.textContent !== title!.textContent) preview.textContent = title!.textContent;
    });
  }
  scroller.addEventListener("focusin", previewTitle, options);
  scroller.addEventListener("focusout", () => { if (!preview.hidden) preview.hidden = true; }, options);
  const table = tableWidths(scroller,header,() => body.querySelectorAll(".str[data-issue]"),
    () => {
      const compact = getComputedStyle(scroller).getPropertyValue("--mi-board-compact") === "1";
      return view.columns.map(key => ({
        key, header: header.querySelector<HTMLElement>(key === 8 ? ".mi-board-code" : ":scope > div:nth-child(" + (key+1) + ")")!,
        min: [170,50,116,72,84,60,88,64,68][key], weight: compact && key !== 0 ? 0 : [4,1,1,2,2,1,1,1,1][key],
        padding: [84,8,46,8,24,8,12,10,10][key], width: view.fixed.includes(key) ? view.widths[key] : undefined,
        cell: row => row.children[key === 8 && !view.columns.includes(7) ? 8 : key+1],
      }));
    }, count => {
      const style = getComputedStyle(header);
      return ((count-1) * parseFloat(style.columnGap) + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)) /
        (Number(style.getPropertyValue("--mi-wide")) || 1);
    },
    (sizes,total) => {
      scroller.style.setProperty("--mi-board-grid", sizes.map(scaled).join(" "));
      scroller.style.setProperty("--mi-board-min", scaled(total));
      previewTitle();
    }, (key,width) => {
      view.widths[key] = width;
      if (!view.fixed.includes(key)) view.fixed.push(key);
      persist(true);
    },listeners.signal);
  const inlineArea = host.querySelector<HTMLElement>("[data-structure-inline]")!;
  const childButton = inlineArea.querySelector<HTMLButtonElement>("[data-inline-child]")!;
  let inlineParent = "";
  let groupController: AbortController | undefined;
  body.addEventListener("click", event => {
    const title = (event.target as HTMLElement).closest<HTMLElement>(".mi-structure-title");
    if (!title || !event.detail || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const id = title.dataset.inlineId!;
    if (view.cursor === id && view.selected.size === 1 && view.selected.has(id)) return;
    event.stopPropagation();
    choose(id);
    restoreFocus(scroller);
  }, options);
  const fill = newIssueFill(body, listeners.signal);
  function showCreated(id: string) {
    if (!active()) return;
    if (!contiguous.includes(id) && view.mode === "tree" && folds.has(otherKey) && !view.query && !view.focus &&
        tree.nodes.has(id) && !tree.placement.get(id)?.parent) {
      view.revealed = id;
      redraw();
    }
    if (!contiguous.includes(id)) return fill.outside(ctx, id);
    reveal(id);
    const row = body.querySelector<HTMLElement>('[data-issue="' + CSS.escape(id) + '"]');
    if (row) fill.show(row, id);
  }
  function inlineSaved(id: string, created: boolean) {
    offerUndo(stateRoot, ctx, id + " 저장");
    if (created) queueMicrotask(() => showCreated(id));
  }
  const inline = bindInline(host, ctx, {
    draftId: () => JSON.stringify([boardId,inlineParent]),
    titleFocus: scroller,
    defaults: () => ({}),
    create: values => createInline(values, inlineParent),
    saved: inlineSaved,
  }, listeners.signal);
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let dirty = false;
  function persist(flush = false): void {
    if (!active() || !boardReady) return;
    clearTimeout(saveTimer);
    const { boardId: _, anchor, ref, refFocus, revealed, showDone, ...rest } = view;
    session.byBoard[boardId] = { ...rest, incomplete: view.incomplete || showDone, selected: [...view.selected], branchFolds: [...view.branchFolds] };
    dirty = true;
    const save = () => {
      dirty = false;
      void data.remember("structureBoards", structuredClone(session)).catch(error => notifyError(ctx, error));
    };
    if (flush) save();
    else saveTimer = setTimeout(save, 140);
  }
  function announce(): void {
    if (!active()) return;
    const scope = board.scope ?? session.scope;
    session.scope = scope;
    session.lastBoardId = boardId;
    if (!all) session.lastByScope[scope] = boardId;
    persist(true);
    host.ownerDocument.dispatchEvent(new CustomEvent("mi-boards-changed", { detail: { id: boardId, scope } }));
  }
  const modeLabel = { tree: "이슈 계층", class: "분류 기준" };
  const fieldNames = () => new Map([["status", "상태"], ["priority", "우선순위"], ["level", "수준"], ["requester", "요청자"],
    ["assignee", "담당자"], ["product", "제품"], ["due", "납기"],
    ...fields.map(field => [field.key, field.name] as [string, string])]);

  function rowHtml({ issue, depth }: Row): string {
    const level = byLevel.get(issue.level);
    const actualPath = ancestors(tree, issue.id, 2);
    const parent = actualPath[actualPath.length - 1];
    const parentLevel = parent && byLevel.get(parent.level);
    const kids = view.mode !== "class" && !!tree.children.get(issue.id)?.length;
    const summary = stats.get(issue.id);
    const linked = links.get(issue.step);
    const selected = view.selected.has(issue.id);
    const tone = issueTone(data,issue);
    const key = JSON.stringify([issue.id,issue.title,issue.status,issue.assignee,issue.priority,issue.requester,
      issue.due,issue.mark,issue.step,issue.level,ctx.today,tone,depth,level,level ? levels.indexOf(level) : 3,parentLevel?.rank,
      actualPath.map(item=>item.title),kids,folds.has(issue.id),summary,linked?.plan.plan,linked?.step.code,
      selected,view.cursor===issue.id,fill.mark(issue.id),view.columns.includes(7),view.columns.includes(8)]);
    const cached = rowMarkup.get(issue);
    if (cached?.key === key) return cached.html;
    const html = '<div class="str lv' + (level ? levels.indexOf(level) : 3) + (selected ? " sel" : "") +
      (view.cursor === issue.id ? " cur" : "") + (issue.status === "done" ? " done" : "") +
      '"' + fill.mark(issue.id) + ' data-issue="' + esc(issue.id) + '" draggable="true" style="--mi-lvl:' + depth + '">' +
      '<button type="button" class="grip" data-action="grip" draggable="true" aria-label="' + esc(issue.id) + ' 배치 이동">' + icon("grip") + '</button><div class="nm">' +
      (kids ? '<button type="button" class="tw' + (folds.has(issue.id) ? "" : " open") + '" data-action="fold" aria-label="' +
        (folds.has(issue.id) ? "펼치기" : "접기") + '" aria-expanded="' + !folds.has(issue.id) + '">' + icon("chev") + '</button>' : '<span class="tw"></span>') +
      levelIcon(level) +
      editCell(issue, "title").replace('class="mi-inline-cell tt"', 'class="mi-inline-cell t mi-structure-title"') +
      mark(issue) + (parentLevel && level && parentLevel.rank >= level.rank ?
        '<span class="inv" title="상위보다 수준이 높거나 같아요" aria-label="역순 수준">⤴</span>' : "") +
      '<span class="mi-inline-fields mi-structure-inline-fields">' + editCell(issue, "assignee") + editCell(issue, "priority") + '</span></div>' +
      '<div class="meta clv">' + esc(level?.name ?? issue.level) + '</div><div class="mi-structure-status"><button type="button" class="stc" style="width:auto;flex:none" data-action="status" aria-label="' +
      esc(issue.id) + (issue.status === "done" ? ' 완료 해제' : ' 완료') + '" aria-pressed="' + (issue.status === "done") + '">' + statusRing(issue.status, tone) +
      '</button>' + editCell(issue, "status", ISSUE_STATUS_LABELS[issue.status] + " ▾") +
      (summary ? '<span class="meta tnum">' + summary.done + '/' + summary.total + '</span>' : "") +
      '</div><div class="path cpath">' + esc(actualPath.map(item => item.title).join(" › ") || "최상위") + '</div>' +
      '<div>' + (issue.step ? '<button type="button" class="pslink" data-action="step" title="' + esc(issue.step) + '">' +
        icon("box") + esc(linked ? linked.plan.plan + " · " + linked.step.code : issue.step) + '</button>' : '<span class="meta">—</span>') +
      '</div><div>' + esc(issue.requester || "—") + '</div><div class="mi-structure-due">' +
      editCell(issue, "due", undefined, false, ctx) + '</div>' +
      (view.columns.includes(7) ? '<div class="mi-board-rank"><button type="button" data-action="priority" aria-label="' +
        esc(issue.id) + ' 중요도 ' + ISSUE_PRIORITY_LABELS[issue.priority] + '" data-priority="' + issue.priority + '">' +
        ISSUE_PRIORITY_LABELS[issue.priority] + '</button></div>' : "") +
      (view.columns.includes(8) ? '<div class="mi-board-code meta">' + esc(issue.id) + '</div>' : "") + '</div>';
    rowMarkup.set(issue,{key,html});
    return html;
  }

  function drawRows(force = false): void {
    if (body.querySelector("[data-inline-editor], [data-inline-held]")) return;
    const dense = entries.length > 200;
    const viewport = dense ? scroller.clientHeight : 0;
    if (dense && !viewport) {
      if (force) windowSize = -1;
      return;
    }
    const height = dense ? parseFloat(getComputedStyle(host).getPropertyValue("--mi-srh")) || 26 : 1;
    // Shift by one overscan block at a time, keeping at least half a block
    // beyond each visible edge even when scrolling back across a boundary.
    const overscan = 4;
    const size = dense ? Math.min(entries.length, Math.ceil(viewport / height) + 2 * overscan) : entries.length;
    const block = dense ? Math.floor(scroller.scrollTop / height / overscan - 0.5) : 0;
    const first = Math.min(entries.length - size, Math.max(0, block * overscan));
    const last = first + size;
    if (!force && windowStart === first && windowSize === size) return;
    const rowsHtml = (lo: number, hi: number) => entries.slice(lo, hi).map(item => "issue" in item ? rowHtml(item) : item.footer ?
        '<div class="mi-structure-group-add" data-inline-group="' + esc(item.group) + '">' + addRow(item.label + " 이슈 추가") + '</div>' :
        '<div class="gh mi-structure-group" data-group="' + esc(item.group) + '"><button type="button" class="pslink" data-action="group-fold" aria-expanded="' +
        !folds.has(item.group) + '">' + icon(folds.has(item.group) ? "chev" : "chevd") +
        (view.mode === "class" && grouping === "status" ? statusRing(item.group as Issue["status"]) : "") + esc(item.label) +
        '<span class="meta">' + item.count + '</span></button></div>').join("");
    const previous = windowStart;
    const reuse = dense && view.mode !== "class" && !force && size === windowSize && Math.abs(first - previous) < size;
    windowStart = first;
    windowSize = size;
    // A circular pool preserves overlapping rows. Flex order and reading-flow
    // keep visual, keyboard and accessibility order aligned across wraparound.
    if (reuse) {
      renderedRows = "";
      const lo = first > previous ? previous + size : first;
      const hi = first > previous ? last : previous;
      const batch = body.ownerDocument.createElement("div");
      batch.innerHTML = rowsHtml(lo, hi);
      bindIcons(batch);
      for (let i = lo; i < hi; i++) {
        const row = slots[i % size];
        if (row.contains(body.ownerDocument.activeElement)) restoreFocus(scroller);
        if (row === highlight) clearDrag();
        const next = batch.children[i - lo] as HTMLElement;
        next.style.order = String(i + 1);
        patchRow(row, next);
      }
      (body.firstElementChild as HTMLElement).style.setProperty("--mi-count", String(first));
      (body.lastElementChild as HTMLElement).style.setProperty("--mi-count", String(entries.length - last));
      return;
    }
    const spacer = (count: number) => dense ? '<div class="mi-structure-spacer" aria-hidden="true" style="--mi-count:' + count + '"></div>' : "";
    const markup = entries.length ? spacer(first) + rowsHtml(first, last) + spacer(entries.length - last)
      : loadError || (!all && !boardReady)
        ? '<div class="empty">' + esc(loadError || "구조를 불러오는 중이에요.") + '</div>'
        : view.query || view.incomplete ? emptyAction('검색 조건에 맞는 이슈가 없어요.', '조건 해제', 'data-action="clear-filter"')
        : view.focus ? emptyAction('하위 이슈가 없어요.', '필터 해제', 'data-action="focus"')
        : !all && data.issues.size ? emptyAction('이 구조에 연결할 이슈를 고르세요.', '이슈 불러오기', 'data-action="import"')
        : emptyAction('첫 이슈를 추가해 구조를 만드세요.', '이슈 추가', 'data-action="add"');
    const stamp = JSON.stringify([view.mode,grouping,boardId,view.focus]) + markup;
    if (stamp === renderedRows && body.childElementCount) return;
    renderedRows = stamp;
    const focused = body.ownerDocument.activeElement;
    const retained = focused && body.contains(focused) && focused.closest<HTMLElement>("[data-issue]");
    const action = retained && focused?.getAttribute("data-action");
    const field = retained && focused?.getAttribute("data-inline-field");
    if (retained) restoreFocus(scroller);
    body.classList.toggle("mi-structure-window", dense);
    groupController?.abort();
    body.innerHTML = markup;
    bindIcons(body);
    table.ready();
    if (retained) {
      const row = body.querySelector<HTMLElement>('[data-issue="'+CSS.escape(retained.dataset.issue!)+'"]');
      const selector = action ? '[data-action="'+CSS.escape(action)+'"]' : field ? '[data-inline-field="'+CSS.escape(field)+'"]' : '';
      if (row && selector) restoreFocus(row.querySelector<HTMLElement>(selector));
    }
    if (view.mode === "class") {
      groupController = new AbortController();
      const key = grouping;
      for (const group of body.querySelectorAll<HTMLElement>("[data-inline-group]")) {
        bindInline(group, ctx, {
          draftId: () => JSON.stringify([boardId,view.focus,key,group.dataset.inlineGroup]),
          defaults: () => ({}),
          create: values => createInline(values, view.focus, { key, value: group.dataset.inlineGroup! }),
          saved: inlineSaved,
        }, groupController.signal);
      }
    }
    slots.length = 0;
    if (dense) {
      for (let i = first; i < last; i++) {
        const row = body.children[1 + i - first] as HTMLElement;
        row.style.order = String(i + 1);
        slots[i % size] = row;
      }
      (body.lastElementChild as HTMLElement).style.order = String(entries.length + 1);
    }
  }

  function drawBar(): void {
    const scope = board.scope ?? createScope ?? session.scope;
    const search = bar.querySelector<HTMLInputElement>("[data-board-search]");
    const markup = boardBarHtml(all, scope, view);
    if (!search || host.ownerDocument.activeElement !== search && (markup !== renderedBar || search.value !== view.query)) {
      bar.innerHTML = renderedBar = markup;
      bindFilterEscape(bar.querySelector<HTMLInputElement>("[data-board-search]")!, scroller);
    }
    scroller.classList.add("mi-board-grid");
    const defaults = all ? allIssueColumns : boardColumns;
    scroller.classList.toggle("mi-board-auto", view.columns.length === defaults.length &&
      view.columns.every((key,i) => key === defaults[i]));
    for (let i = 0; i < columns.length; i++) {
      scroller.style.setProperty("--mi-board-order-" + i, String(view.columns.indexOf(i)));
      scroller.style.setProperty("--mi-board-show-" + i, view.columns.includes(i) ? (i === 0 || i === 2 ? "flex" : "block") : "none");
    }
    syncBoardHeaders(header, view.columns);
    table.schedule();
  }

  function requestColumns(): void {
    const order = [...view.columns, ...columns.map((_, i) => i).filter(i => !view.columns.includes(i))];
    const dialog = showDialog(host, "열 · 정렬",
      '<div class="mi-board-sort"><label>정렬 <select name="sort">' + [["", "직접 배치"], ["title", "제목"], ["due", "납기"], ["priority", "중요도"]]
        .map(([key, name]) => '<option value="' + key + '"' + (view.sort === key ? " selected" : "") + '>' + name + '</option>').join("") +
      '</select></label><label><input type="checkbox" name="descending"' + (view.descending ? " checked" : "") + '>역순</label></div>' +
      '<label><input type="checkbox" name="flatRoots"' + (view.flatRoots ? " checked" : "") + '>미분류를 최상위에 표시</label>' +
      '<div class="mi-board-choices"><div class="mi-width-heading"><span>너비(px)</span></div>' + order.map(i =>
        '<div data-column="' + i + '"><label><input type="checkbox"' + (i ? "" : " disabled") +
        (view.columns.includes(i) ? " checked" : "") + '>' + columns[i] + '</label>' +
        '<input type="number" aria-label="' + columns[i] + ' 너비" min="48" max="800" required value="' + view.widths[i] + '">' +
        (i ? '<button type="button" class="btn" data-up aria-label="' + columns[i] + ' 앞으로">↑</button>' +
          '<button type="button" class="btn" data-down aria-label="' + columns[i] + ' 뒤로">↓</button>' : "") + '</div>').join("") + '</div>',
      async form => {
        const fields = new FormData(form);
        view.sort = fields.get("sort") as BoardView["sort"];
        view.descending = fields.has("descending");
        view.flatRoots = fields.has("flatRoots");
        view.columns = [];
        for (const row of form.querySelectorAll<HTMLElement>("[data-column]")) {
          const key = Number(row.dataset.column);
          if (row.querySelector<HTMLInputElement>('[type="checkbox"]')!.checked) view.columns.push(key);
          const width = row.querySelector<HTMLInputElement>('[type="number"]')!.valueAsNumber;
          if (view.widths[key] !== width && !view.fixed.includes(key)) view.fixed.push(key);
          view.widths[key] = width;
        }
        persist();
        redraw();
      });
    dialog.addEventListener("click", event => {
      const button = (event.target as HTMLElement).closest("[data-up],[data-down]");
      const row = button?.closest("[data-column]");
      if (!row) return;
      if (button!.hasAttribute("data-up")) {
        if (row.previousElementSibling?.matches('[data-column]:not([data-column="0"])')) row.previousElementSibling.before(row);
      } else row.nextElementSibling?.after(row);
    });
  }

  function matchesQuery(issue: Issue, query: string): boolean {
    return !query || [issue.id, issue.title, issue.requester, issue.step].some(value => value?.toLocaleLowerCase().includes(query));
  }

  function prepareReveal(issue: Issue): void {
    const filters: string[] = [];
    const clearSearch = !matchesQuery(issue, view.query.trim().toLocaleLowerCase());
    if (clearSearch) {
      view.query = "";
      // Closing the finder can return focus here, and a focused field is not drawn again.
      const field = bar.querySelector<HTMLInputElement>("[data-board-search]");
      if (field) field.value = "";
      searchFolds.clear();
    }
    if (view.focus && !ancestors(tree, issue.id).some(parent => parent.id === view.focus)) {
      view.focus = "";
      filters.push("하위 이슈 필터");
    }
    if (view.incomplete && issue.status === "done") {
      view.incomplete = false;
      view.showDone = true;
      filters.push("미완료 필터");
    }
    if (clearSearch || filters.length) {
      const message = filters.length ? (clearSearch ? "검색을 지우고 " : "") + filters.join("와 ") + "를 해제했어요." : "검색을 지웠어요.";
      ctx.notify(issue.id + "을 보여 주려고 " + message);
    }
    view.revealed = pendingRow = view.cursor = view.anchor = issue.id;
    view.selected = new Set([issue.id]);
    boardMessage = "";
  }

  function redraw(): void {
    if (!active()) return;
    const keepRow = body.querySelector(".str.cur:focus");
    stale = false;
    tree = buildTree(all ? data.issues.values() : issuesForBoard(data.issues.values(), board), !all ? board : undefined);
    if (jump && boardReady) {
      const issue = tree.nodes.get(jump);
      if (issue) prepareReveal(issue);
      else boardMessage = "이 구조에서 이슈를 찾을 수 없어요. 전체 이슈를 확인하세요.";
      jump = "";
    }
    const query = view.query.trim().toLocaleLowerCase();
    const matches = (issue: Issue) => (!view.incomplete || issue.status !== "done") && matchesQuery(issue, query);
    const compare = (a: Issue, b: Issue) => {
      if (!view.sort) return (tree.placement.get(a.id)?.order ?? 0) - (tree.placement.get(b.id)?.order ?? 0) || a.id.localeCompare(b.id);
      const rank = { high: 0, normal: 1, low: 2 };
      const delta = view.sort === "priority" ? rank[a.priority] - rank[b.priority] : a[view.sort].localeCompare(b[view.sort]);
      return view.descending ? -delta : delta;
    };
    if (view.sort) for (const siblings of tree.children.values()) siblings.sort(compare);
    levels = levelList(definitions.value.levels, ctx.levels());
    fields = fieldList(definitions.value.fields);
    byLevel = new Map(levels.map(level => [level.key, level]));
    grouping = Array.isArray(definitions.value.groupBy) && fieldNames().has(definitions.value.groupBy[0]) ? definitions.value.groupBy[0] : "status";
    folds = new Set(savedFolds());
    // Product links and grouping definitions may arrive after the first visible frame.
    const target = tree.nodes.get(view.revealed);
    if (target) {
      if (view.mode === "class") folds.delete(bucket(target, grouping, links));
      else for (const parent of ancestors(tree, target.id)) folds.delete(parent.id);
    }
    // Count work items, excluding their intermediate grouping levels, even when folded.
    stats.clear();
    const itemLevel = byLevel.has("issue") ? "issue" : levels.at(-1)?.key;
    for (const { issue, depth } of visibleRows(tree, new Set()).reverse()) {
      const parent = tree.placement.get(issue.id)?.parent;
      if (!depth || !parent) continue;
      const summary = stats.get(issue.id);
      const item = issue.level === itemLevel;
      if (!item && !summary) continue;
      const total = stats.get(parent) ?? { done: 0, total: 0 };
      total.total += (summary?.total ?? 0) + Number(item);
      total.done += (summary?.done ?? 0) + Number(item && issue.status === "done");
      stats.set(parent, total);
    }
    const issues = [...tree.nodes.values()];
    if (view.mode === "class") {
      const groups = new Map<string, Issue[]>();
      const scoped = view.focus ? visibleRows(tree, new Set(), view.focus).map(row => row.issue) : issues;
      for (const issue of scoped) {
        if (!matches(issue)) continue;
        const key = bucket(issue, grouping, links);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push(issue);
      }
      entries = groupOptions(grouping, levels, fields, issues, links).flatMap(([group, label]): typeof entries => {
        const rows = (groups.get(group) ?? []).sort(compare);
        if (!rows.length && (query || view.incomplete)) return [];
        return [{ group, label, count: rows.length }, ...(folds.has(group) ? [] :
          [...rows.map(issue => ({ issue, depth: 0 })), { group, label, count: rows.length, footer: true as const }])];
      });
    } else {
      const rows = visibleRows(tree, folds, view.focus);
      const filter = (row: Row) => matches(row.issue);
      if (view.focus || view.flatRoots) entries = query || view.incomplete ? rows.filter(filter) : rows;
      else {
        const {regular,other,count} = splitRoots(rows,tree,itemLevel);
        entries = query || view.incomplete ? regular.filter(filter) : regular;
        const visible = query || view.incomplete ? other.filter(filter) : other;
        if (visible.length) {
          const matchingRoots = query || view.incomplete ? visible.reduce((n,row) => n + Number(!row.depth),0) : count;
          const closed = query ? searchOtherFolded : view.otherFolded ?? (regular.length > 0 && matchingRoots > 10);
          const reveal = target && visible.some(row => row.issue.id === target.id);
          if (closed && !reveal) {
            folds.add(otherKey);
            for (const row of visible) {
              view.selected.delete(row.issue.id);
              if (row.issue.id === view.cursor) view.cursor = view.anchor = "";
            }
          }
          entries.push({group:otherKey,label:"미분류",count:matchingRoots || visible.length});
          if (!folds.has(otherKey)) for (const row of visible) entries.push(row);
        }
      }
    }
    contiguous = entries.flatMap(item => "issue" in item ? [item.issue.id] : []);
    const count = [...tree.children.keys()].filter(Boolean).length;
    const chain = view.mode === "class" ? '<span class="lvchip">' + icon("filter") + esc(fieldNames().get(grouping)) +
      '</span><span class="arr">›</span><span class="lvchip">' + icon("diamond") + '이슈</span>' :
      levels.map(level => '<span class="lvchip">' + levelIcon(level) + esc(level.name) + '</span>').join('<span class="arr">›</span>');
    drawBar();
    const missing = board.issueIds?.filter(id => !data.issues.has(id)) ?? [];
    const draft = pending.get(boardId);
    const tools = '<div class="vh"><h1' + (boardReady ? ' data-board-current="' + esc(boardId) + '"' : "") + '>' + esc(all ? "구조" : boardReady ? board.name : "구조 불러오는 중") + '</h1><span class="sub tnum">이슈 ' + issues.length + ' · 하위가 있는 이슈 ' + count +
      '</span><span class="sp"></span><div class="seg" aria-label="구조 보기">' +
      (Object.keys(modeLabel) as Mode[]).map(mode => '<button type="button" data-mode="' + mode + '" aria-pressed="' +
        (mode === view.mode) + '" class="' + (mode === view.mode ? "on" : "") + '">' + modeLabel[mode] + '</button>').join("") +
      '</div>' + tool("add", "이슈 추가", "plus", "pri") + '</div><div class="tb"><span class="meta">' +
      (view.mode === "class" ? "묶기" : "계층") + '</span>' + chain +
      tool("definitions", view.mode === "class" ? "묶기 편집" : "계층 편집", "pen", "ghost") + '</div><div class="tb">' +
      tool("expand", "모두 펼치기", "expand") + tool("collapse", "모두 접기", "collapse") +
      (view.focus ? tool("focus", "필터 해제", "sub", "on") : "") +
      '<span class="vsep"></span>' + tool("copy", "복사", "copy") +
      (all ? "" : '<button type="button" class="btn" data-board-exclude data-action="exclude">이 구조에서 제외</button>') +
      tool("delete", all ? "휴지통으로 옮기기" : "원본 휴지통으로 옮기기", "trash", "danger") +
      tool("undo", "되돌리기", "undo") + '<button class="btn" type="button" data-action="redo">다시 실행</button><span class="sp"></span><span class="meta" data-selected-count></span></div>' +
      (missing.length ? '<div class="banner" role="alert">원본을 찾지 못했어요. 휴지통을 확인하세요. ' + esc(missing.slice(0, 5).join(", ")) + ' · ' + missing.length + '건</div>' : "") +
      (tree.cycles.length ? '<div class="banner" role="status">상위 이슈가 순환해요. 화면에서만 연결을 끊었어요. ' +
        esc(tree.cycles.map(ids => ids.join(", ")).join(" / ")) + '</div>' : "") +
      (boardMessage ? '<div class="banner" role="status">' + esc(boardMessage) + '</div>' : "") +
      (draft ? '<div class="banner" role="alert">다른 변경이 있습니다. 최신 배치를 읽고 다시 적용하세요. · ' + esc(draft.label) +
        (reviewed ? tool("reapply", "다시 적용", "ok") : tool("review", "최신 배치 읽기", "tree")) + tool("discard", "초안 버리기", "x") + '</div>' : "") +
      (loadError && entries.length ? '<div class="banner" role="alert">' + esc(loadError) + '</div>' : "");
    if (tools !== renderedToolbar) {
      toolbar.innerHTML = renderedToolbar = tools;
      bindIcons(toolbar);
    }
    toolbar.querySelector<HTMLButtonElement>('[data-action="definitions"]')!.disabled = !configReady;
    updateSelection();
    inlineArea.hidden = !boardReady || view.mode === "class" && entries.some(entry => "footer" in entry);
    // Wait for the first viewport measurement on large boards unless a jump needs spacers now.
    if (measured || entries.length <= 200 || direct || view.scroll || view.left || body.childElementCount) drawRows(true);
    if (keepRow && contiguous.includes(view.cursor)) {
      reveal(view.cursor);
      const current = body.querySelector<HTMLElement>(".str.cur");
      if (current) { current.tabIndex = -1; restoreFocus(current); }
    }
    // The detail may show an issue opened from search. A redraw, such as after saving its title, must not swap it.
    const other = ctx.selection.issue && ctx.selection.issue !== view.cursor && data.issues.has(ctx.selection.issue);
    if (boardReady && view.cursor && !other && !ctx.selection.note && !inline.busy() && !busy) syncSelection();
  }

  function syncSelection(): void {
    const visible = view.cursor && contiguous.includes(view.cursor) ? view.cursor : "";
    // Measuring a freshly drawn board forces layout. Only a selection change
    // needs to check that a background tab won't overwrite the active issue.
    if (visible === (ctx.selection.issue ?? "") || !host.getClientRects().length) return;
    ctx.select(visible ? { issue: visible } : {});
  }

  function updateSelection(): void {
    previewTitle();
    childButton.disabled = !view.cursor && !inlineParent;
    childButton.setAttribute("aria-pressed", String(!!inlineParent));
    const context = inlineArea.querySelector("[data-inline-context]")!;
    const contextText = inlineParent ? "하위 · " + (data.issues.get(inlineParent)?.title ?? inlineParent) : "최상위";
    if (context.textContent !== contextText) context.textContent = contextText;
    const count = toolbar.querySelector<HTMLElement>("[data-selected-count]");
    if (count) count.textContent = view.selected.size > 1 ? view.selected.size + "개 선택" : "";
    for (const row of Array.from(body.querySelectorAll<HTMLElement>("[data-issue]"))) {
      row.classList.toggle("sel", view.selected.has(row.dataset.issue!));
      row.classList.toggle("cur", view.cursor === row.dataset.issue);
    }
  }

  function choose(id: string, delay = false): void {
    view.cursor = id;
    view.anchor = id;
    view.selected = new Set([id]);
    clearTimeout(detail);
    persist();
    detail = undefined;
    if (delay) detail = setTimeout(() => {
      detail = undefined;
      if (active()) syncSelection();
    }, 120);
    else ctx.select({ issue: id });
    updateSelection();
  }

  function extendSelection(id: string): void {
    const bounds = [contiguous.indexOf(view.anchor), contiguous.indexOf(id)].sort((a, b) => a - b);
    view.selected = new Set(contiguous.slice(bounds[0], bounds[1] + 1));
    view.cursor = id;
    clearTimeout(detail);
    updateSelection();
  }

  function reveal(id: string): void {
    revealIndex(entries.findIndex(entry => "issue" in entry && entry.issue.id === id));
  }

  function revealIndex(index: number): void {
    if (index < 0) return;
    const height = parseFloat(host.ownerDocument.defaultView?.getComputedStyle(host).getPropertyValue("--mi-srh") ?? "") || 26;
    const top = index * height;
    if (top < scroller.scrollTop) scroller.scrollTop = top;
    else if (top + height > scroller.scrollTop + scroller.clientHeight - header.offsetHeight) {
      scroller.scrollTop = top + height - scroller.clientHeight + header.offsetHeight;
    }
    drawRows();
  }

  function edit(id: string, created?: Issue): void {
    const visible = contiguous.includes(id);
    if (!visible) return;
    reveal(id);
    body.querySelector<HTMLButtonElement>('[data-inline-id="' + CSS.escape(id) + '"][data-inline-field="title"]')?.click();
    if (!created) return;
    const input = body.querySelector<HTMLInputElement>('[data-title-input]');
    const undo = data.captureUndo?.(created.path);
    if (!input) return;
    input.dataset.quickTitle = '';
    input.insertAdjacentHTML('afterend','<span class="mi-inline-feedback" role="status" data-quick-preview hidden></span>');
    if (!undo) return;
    input.addEventListener("keydown", event => {
      if (event.key !== "Escape" || keyboard(event,input)!=="editor" || input.hasAttribute("data-inline-composing") ||
          input.value !== created.title || input.readOnly || !active()) return;
      if ([...data.issues.values()].some(item => item.parent === id) || tree.children.get(id)?.length) return;
      clearTimeout(detail);
      history(false, undo.run);
    });
  }

  function setFolded(keys: Set<string>, replace = false): void {
    // A click elsewhere must not save the automatic expansion along the reveal path.
    if (replace) view.revealed = "";
    else if (view.revealed) {
      const target = tree.nodes.get(view.revealed);
      const path = !target ? [] : view.mode === "class" ? [bucket(target, grouping, links)] : ancestors(tree, target.id).map(parent => parent.id);
      const closed = path.some(key => keys.has(key));
      for (const key of savedFolds()) {
        if (folds.has(key)) continue;
        keys.add(key);
      }
      if (closed) view.revealed = "";
    }
    if (view.mode === "tree" && !view.focus && !view.flatRoots) {
      const closed = keys.delete(otherKey);
      if (replace || closed !== folds.has(otherKey)) {
        if (view.query.trim()) searchOtherFolded = closed;
        else view.otherFolded = closed;
        if (closed) view.revealed = "";
      }
    }
    if (view.query.trim()) searchFolds = keys;
    else if (view.focus) view.branchFolds = keys;
    else view.folded[view.mode] = [...keys];
    persist(true);
    redraw();
  }

  function toggleFold(key: string): void {
    const next = new Set(folds);
    if (!next.delete(key)) next.add(key);
    setFolded(next);
    scroller.focus();
  }

  function focusBranch(): void {
    view.revealed = "";
    if (view.focus) view.focus = "";
    else if (view.cursor) {
      view.focus = view.cursor;
      view.branchFolds = new Set();
    }
    else return ctx.notify("먼저 행을 고르세요.");
    persist();
    redraw();
    restoreFocus(scroller);
  }

  async function run(operation: () => Promise<void>, redrawAfter = true): Promise<void> {
    if (busy) return;
    busy = true;
    scroller.setAttribute("aria-busy", "true");
    try {
      await operation();
      if (redrawAfter && active()) {
        redraw();
        if (!ctx.selection.note) syncSelection();
      }
    } catch (error) {
      notifyError(ctx, error);
    } finally {
      busy = false;
      scroller.removeAttribute("aria-busy");
      idle?.();
    }
  }

  async function move(ids: string[], target: string, zone: DropZone): Promise<void> {
    if (!ids.length) return;
    if (!all) {
      await changeBoard({ label: "구조 배치 변경", writes: [], apply: current => moveBoard(current, data.issues, ids, target, zone) });
      if (!active()) return;
      if (view.sort) { view.sort = ""; persist(); }
      if (zone === "inside" && folds.has(target)) setFolded(new Set([...folds].filter(id => id !== target)));
      return;
    }
    const selected = new Set(ids);
    const roots = ids.filter(id => !ancestors(tree, id).some(issue => selected.has(issue.id)));
    if (selected.has(target) || roots.some(id => ancestors(tree, target).some(issue => issue.id === id))) {
      throw new Error("선택한 이슈나 자기 하위로 옮길 수 없어요. 다른 위치를 고르세요.");
    }
    let working = tree;
    const merged = new Map<string, { parent: string; order: number }>();
    const placements: Board["placements"] = {};
    const order = zone === "after" ? [...roots].reverse() : roots;
    for (const id of order) {
      const changes = planMove(working, id, target, zone);
      for (const [key, placement] of changes) {
        merged.set(key, placement);
        placements[key] = placement;
      }
      working = buildTree(tree.nodes.values(), { name: "", placements });
    }
    if (!merged.size) return;
    {
      const writes: Write[] = await Promise.all([...merged].map(async ([id, placement]) => {
        const issue = tree.nodes.get(id)!;
        const before = await snapshotIssue(data, issue);
        const originalParent = String(before.fields.parent ?? "").replace(/^\[\[|\]\]$/g, "")
          .split(/[|#]/)[0].split("/").pop()?.replace(/\.md$/i, "") ?? "";
        if (originalParent !== issue.parent || (before.fields.mi_order ?? 0) !== issue.order) {
          throw new Error("다른 곳에서 이슈 배치를 바꿨어요. 구조를 확인한 뒤 다시 시도하세요.");
        }
        return { path: issue.path, fields: { parent: placement.parent ? "[[" + placement.parent + "]]" : "", mi_order: placement.order },
          expected: before.text };
      }));
      await data.commit("이슈 계층 이동", writes, {listAction:"이슈 계층 이동"});
    }
    if (zone === "inside") setFolded(new Set([...folds].filter(id => id !== target)));
    offerUndo(stateRoot, ctx, "이슈를 옮겼어요.");
  }

  async function reloadBoard(): Promise<void> {
    const ticket = ++loading;
    const text = all ? null : await data.read(boardPath(boardId));
    if (!active() || ticket !== loading) return;
    if (!all && text === null) {
      session.lastBoardId = "default";
      ctx.notify("마지막 구조 파일이 없어요. 전체 이슈로 돌아갑니다.");
      ctx.open("structure", jump ? "board:default:" + jump : "board:default");
      return;
    }
    board = parseBoard(text, boardId, "display");
    if (!all && jump && !board.issueIds?.includes(jump)) {
      ctx.open("structure", "board:default:" + jump);
      return;
    }
    boardText = text;
    boardReady = true;
    loadError = "";
  }

  async function changeBoard(edit: BoardEdit, retry = false, retainConflict = true): Promise<void> {
    if (!boardReady || !active()) throw new Error("구조를 다시 연 다음 시도하세요.");
    if (!retry && pending.has(boardId)) throw new Error("저장하지 못한 초안을 먼저 확인하세요.");
    const next = edit.apply(board);
    const text = JSON.stringify(next, null, 2);
    parseBoard(text, boardId);
    const path = boardPath(boardId);
    try {
      await data.commit(edit.label, [{ path, expected: boardText, text }, ...edit.writes], {listAction:board.name+" "+edit.label});
    } catch (error) {
      if (!(error instanceof Error) || error.name !== "Conflict") throw error;
      if (!retainConflict) {
        await reloadBoard();
        throw new Error("다른 변경이 있습니다. 최신 배치를 확인한 뒤 추가를 다시 누르세요.");
      }
      pending.set(boardId, edit);
      reviewed = false;
      redraw();
      throw new Error("다른 변경이 있습니다. 최신 배치를 읽고 다시 적용하세요.");
    }
    pending.delete(boardId);
    ++loading;
    board = next;
    boardText = text;
    if (!active()) return;
    announce();
    offerUndo(stateRoot, ctx, edit.label + " 완료");
    if (!busy) redraw();
  }

  async function catalog(): Promise<Array<{ id: string; value: Board }>> {
    const ids = await data.listBoardIds();
    return Promise.all(ids.filter(id => id !== "default").map(async id =>
      ({ id, value: parseBoard(await data.read(boardPath(id)), id, "display") })));
  }

  async function switchScope(scope: BoardScope): Promise<void> {
    const last = session.lastByScope[scope];
    const ids = await data.listBoardIds();
    const matches = last && ids.includes(last) && parseBoard(await data.read(boardPath(last)), last, "display").scope === scope
      ? [{ id: last }] : (await catalog()).filter(entry => entry.value.scope === scope);
    if (!active()) return;
    const id = matches.find(entry => entry.id === last)?.id ?? matches[0]?.id ?? "default";
    session.scope = scope;
    if (id === boardId) { announce(); redraw(); }
    else ctx.open("structure", "board:" + id);
  }

  function requestName(scope: BoardScope, rename = false): void {
    const title = rename ? "구조 이름 바꾸기" : (scope === "department" ? "부서" : "개인") + " 구조 만들기";
    let created = false;
    const dialog = showDialog(host, title, '<label class="mi-dialog-label">이름<input name="boardName" value="' +
      esc(rename ? board.name : "") + '" autocomplete="off"></label>' +
      (scope === "department" ? "<p>부서는 같은 로컬 공간의 분류예요. 서버 공유나 동기화는 없어요.</p>" : ""),
    async form => {
      const others = (await catalog()).filter(entry => !rename || boardId !== entry.id);
      const name = validateBoardName(String(new FormData(form).get("boardName") ?? ""), scope, others.map(entry => entry.value));
      if (!active()) return;
      if (rename) {
        await changeBoard({ label: "구조 이름 바꾸기", writes: [], apply: current => ({ ...current, name }) });
      } else {
        const id = newBoardId();
        const value: Board = { name, scope, issueIds: [], placements: {} };
        await data.commit("구조 만들기", [{ path: boardPath(id), expected: null, text: JSON.stringify(value, null, 2) }], {listAction:"구조 만들기"});
        created = true;
        if (active()) ctx.open("structure", "board:" + id);
      }
    }, rename ? "변경" : "만들기");
    dialog.querySelector("input")?.select();
    if (createScope) dialog.addEventListener("close", () => {
      if (!created && active()) ctx.open("structure", "board:" + boardId);
    }, { once: true });
  }

  function requestImport(): void {
    const members = new Set(board.issueIds);
    const choices = [...data.issues.values()].filter(issue => !members.has(issue.id));
    const selected = new Set<string>();
    const dialog = showDialog(host, "이슈 불러오기",
      '<input type="search" aria-label="원본 이슈 찾기" placeholder="번호 또는 제목"><div class="mi-board-choices"></div>',
      async () => {
        const ids = [...selected];
        if (!ids.length) throw new Error("불러올 이슈를 고르세요.");
        await changeBoard({ label: "이슈 불러오기", writes: [], apply: current => {
          if (ids.some(id => !data.issues.has(id))) throw new Error("원본이 바뀌었어요. 이슈를 다시 고르세요.");
          return attachMembers(current, ids);
        } });
      }, "불러오기");
    const input = dialog.querySelector("input")!;
    const choicesBox = dialog.querySelector<HTMLElement>(".mi-board-choices")!;
    choicesBox.tabIndex = -1;
    bindFilterEscape(input, choicesBox);
    const draw = () => {
      const query = input.value.toLowerCase().trim();
      choicesBox.innerHTML = choices.filter(issue => (issue.id + " " + issue.title).toLowerCase().includes(query))
        .map(issue => '<label><input type="checkbox" data-board-issue="' + esc(issue.id) + '"' +
          (selected.has(issue.id) ? " checked" : "") + '>' + esc(issue.id + " · " + issue.title) + '</label>').join("") ||
        "<p>불러올 이슈가 없어요.</p>";
    };
    choicesBox.addEventListener("change", e => {
      const box = e.target as HTMLInputElement;
      if (box.checked) selected.add(box.dataset.boardIssue!);
      else selected.delete(box.dataset.boardIssue!);
    });
    input.addEventListener("input", draw);
    draw();
    input.focus();
  }

  async function switchMode(mode: Mode): Promise<void> {
    view.revealed = "";
    view.mode = mode;
    view.focus = "";
    view.scroll = 0;
    scroller.scrollTop = 0;
    persist();
  }

  async function addMember(values: Partial<Issue>, source: Issue | undefined, where: AddPosition,
    retainConflict = true): Promise<Issue> {
    // Board placement and ID allocation must share one undo entry. New board rows have no journal date.
    const path = "MI/.mi/ids.json";
    const expected = await data.read(path);
    const ids = jsonObject<{ T?: number }>(expected, {});
    const { id, sequence } = await nextIssueId(data, ids.T ?? 0);
    const issue: Issue = { title: "새 이슈", level: "issue", status: "todo", mark: "", priority: "normal", planned: "",
      due: "", requester: "", step: "", fields: {}, ...values, parent: "",
      order: data.issues.size, id, path: "MI/이슈/" + id + ".md" };
    const now = new Date().toISOString();
    const fields = issueToFrontmatter({ ...issue.fields, mi_type: "issue", mi_id: id, title: issue.title, level: issue.level,
      aliases: [issue.title], status: issue.status, priority: issue.priority, parent: issue.parent ? "[[" + issue.parent + "]]" : "", mi_order: issue.order,
      requester: issue.requester, mark: issue.mark, planned: issue.planned, due: issue.due, step: issue.step,
      ...("assignee" in issue ? { assignee: issue.assignee } : {}),
      ...("labels" in issue ? { labels: issue.labels } : {}), created: now, updated: now });
    const writes: Write[] = [
      { path, expected, text: JSON.stringify({ ...ids, T: sequence }, null, 2) + "\n" },
      { path: issue.path, text: "---\n" + stringifyYaml(fields).trimEnd() + "\n---\n", expected: null },
    ];
    await changeBoard({ label: "이슈 추가", writes, apply: current => {
      const next = attachMembers(current, [id]);
      if (!source || where === "root") return next;
      return moveBoard(next, new Map(data.issues).set(id, issue), [id], source.id, where === "child" ? "inside" : where);
    } }, false, retainConflict);
    return issue;
  }

  // Product is derived from Step. Never pick a plan or replace a link implicitly.
  async function chooseProductStep(product: string): Promise<string> {
    const options = [...links.values()].filter(({ plan, step }) => plan.productId === product && step.kind === "mi")
      .map(({ plan, step }) => '<option value="' + esc(step.id) + '">' +
        esc(plan.plan + " · " + step.code + " " + step.name) + '</option>').join("");
    const chosen = await new Promise<string | null>(resolve => {
      const dialog = showDialog(host, "제품 연결", product
        ? '<label class="mi-dialog-label">Step<select required name="step"><option value="">선택</option>' + options + '</select></label>'
        : "현재 Step 연결을 해제할까요?", async form => resolve(String(new FormData(form).get("step") ?? "")));
      dialog.addEventListener("close", () => resolve(null), { once: true });
    });
    if (chosen === null || !active()) throw new Error("제품 연결을 취소했어요.");
    if (product && (await stepRefs(data)).get(chosen)?.plan.productId !== product)
      throw new Error("제품이 바뀌었어요. Step을 다시 선택하세요.");
    return chosen;
  }

  async function createInline(values: Partial<Issue>, parentId: string, group?: { key: string; value: string }): Promise<Issue> {
    if (!boardReady || busy) throw new Error("구조를 저장 중이에요. 완료 후 다시 추가하세요.");
    const parent = parentId ? tree.nodes.get(parentId) : undefined;
    if (parentId && !parent) throw new Error("상위 이슈를 찾을 수 없어요. 추가 위치를 다시 선택하세요.");
    if (group && (view.mode !== "class" || group.key !== grouping)) {
      throw new Error("분류 기준이 바뀌었어요. 기존 분류로 돌아가거나 Esc로 초안을 취소하세요.");
    }
    const grouped = !group ? {} : group.key === "product"
      ? { step: group.value ? await chooseProductStep(group.value) : "" }
      : groupPatch({ fields: values.fields ?? {} } as Issue, group.key, group.value, fields, levels);
    const draft: Partial<Issue> = {
      level: childLevel(levels, parent), ...grouped, ...values, parent: !all ? "" : parentId,
    };
    const added = !all ? await addMember(draft, parent, parent ? "child" : "root", false) : await ctx.createIssue(draft);
    if (active() && parent) setFolded(new Set([...folds].filter(id => id !== parent.id)));
    return added;
  }

  async function add(where: AddPosition): Promise<void> {
    const source = contiguous.includes(view.cursor) ? data.issues.get(view.cursor) : undefined;
    const native = buildTree(data.issues.values());
    const sibling = where === "after" || where === "before";
    const parent = where === "child" && source ? source.id : sibling ? source?.parent ?? "" : "";
    const siblings = native.children.get(parent) ?? [];
    const index = sibling && source ? siblings.findIndex(issue => issue.id === source.id) + Number(where === "after") : siblings.length;
    const before = siblings[index - 1]?.order;
    const after = siblings[index]?.order;
    const order = before === undefined ? (after ?? 1) - 1 : after === undefined ? before + 1 : before / 2 + after / 2;
    const level = sibling && source ? source.level : childLevel(levels, data.issues.get(parent));
    const values: Partial<Issue> = { title: "새 이슈", parent, level, order };
    if (view.mode === "class" && source) Object.assign(values, grouping === "product"
      ? { step: source.step } : groupPatch(source, grouping, bucket(source, grouping, links), fields, levels));
    const added = !all ? await addMember(values, source, where) : await ctx.createIssue(values);
    if (!active()) return;
    if (view.query) { view.query = ""; persist(); }
    if (where === "child" && source) setFolded(new Set([...folds].filter(id => id !== source.id)));
    if (view.mode === "class") setFolded(new Set([...folds].filter(key => key !== bucket(added, grouping, links))));
    redraw();
    choose(added.id, true);
    showCreated(added.id);
    edit(added.id, added);
  }

  function visibleSelection(): string[] {
    return contiguous.filter(id => view.selected.has(id));
  }

  function copy(ids = visibleSelection()): void {
    const selected = new Set(ids);
    if (!selected.size) { ctx.notify("먼저 행을 고르세요."); return; }
    void run(async () => {
      const copies = await copyIssues(data, selected, all ? buildTree(data.issues.values()) : tree, async (mapping, writes) => {
        if (all) return data.commit("이슈 복사", writes, {listAction:"이슈 복사"});
        await changeBoard({ label: "이슈 복사", writes, apply: current => {
          const next = attachMembers(current, [...mapping.values()]);
          for (const [old, id] of mapping) {
            const placement = current.placements[old];
            if (placement) next.placements[id] = { parent: mapping.get(placement.parent) ?? placement.parent, order: placement.order + .1 };
          }
          return next;
        } });
      });
      offerUndo(stateRoot, ctx, copies.length + "개를 복사했어요.");
      ctx.refresh();
    });
  }

  function exclude(ids = visibleSelection()): void {
    if (!ids.length) return ctx.notify("먼저 보이는 행을 고르세요.");
    void run(async () => {
      await changeBoard({ label: "구조에서 제외", writes: [], apply: current => excludeFromBoard(current, ids) });
      view.cursor = "";
      view.selected.clear();
      persist();
    });
  }

  function requestDelete(ids = visibleSelection()): void {
    if (!ids.length) return ctx.notify("먼저 보이는 행을 고르세요.");
    const affected = branchIds(buildTree(data.issues.values()), ids);
    const count = affected.length;
    const dialog = showDialog(host, "휴지통으로 옮기기", '<p>' + esc(affected.join(", ")) + ' 원본이 모든 구조와 오늘 목록에서 사라져요. 하위 이슈를 포함해 ' + count + '개를 휴지통으로 옮겨요. 일지 글은 남아요.</p>', async () => {
      const removed = await trashBranch(data, ids, affected);
      clearTimeout(detail);
      view.selected.clear();
      view.cursor = "";
      view.focus = "";
      persist();
      dialog.close();
      restoreFocus(scroller);
      offerUndo(stateRoot, ctx, removed + "개를 휴지통으로 옮겼어요.");
      ctx.select({});
      redraw();
      ctx.refresh();
    }, "휴지통으로 옮기기");
  }

  function requestMove(ids = visibleSelection()): void {
    if (!ids.length) return ctx.notify("먼저 보이는 행을 고르세요.");
    const dialog = showDialog(host, "이슈 이동", '<input type="search" aria-label="대상 이슈 찾기" data-move-query placeholder="번호 또는 제목">' +
      '<label class="mi-dialog-label">이동할 상위 이슈<select name="target" aria-label="이동할 상위 이슈" size="8" required></select></label>' +
      '<fieldset class="mi-board-zones"><legend>배치 위치</legend>' +
      '<label><input type="radio" name="zone" value="before">위</label><label><input type="radio" name="zone" value="inside" checked>하위</label>' +
      '<label><input type="radio" name="zone" value="after">아래</label></fieldset>',
    async form => {
      const target = new FormData(form).get("target");
      if (typeof target === "string" && target) await move(ids, target, new FormData(form).get("zone") as DropZone);
      redraw();
    }, "이동");
    const input = dialog.querySelector<HTMLInputElement>("[data-move-query]")!;
    const list = dialog.querySelector<HTMLSelectElement>("select")!;
    bindFilterEscape(input, list);
    const rejected = new Set(branchIds(tree, ids));
    const draw = () => {
      const query = input.value.trim().toLowerCase();
      list.innerHTML = [...tree.nodes.values()].filter(issue =>
        !rejected.has(issue.id) && (issue.id + " " + issue.title).toLowerCase().includes(query))
        .map(issue => '<option value="' + esc(issue.id) + '">' + esc(issue.id + " · " + issue.title) + '</option>').join("");
    };
    input.addEventListener("input", draw);
    draw();
    input.focus();
  }

  function requestConfig(): void {
    if (!configReady) return ctx.notify("구조 설정을 불러오지 못했어요. 설정 파일을 확인하세요.");
    const current = definitions;
    async function save(value: Definitions, replacements = new Map<string, string>()): Promise<void> {
      const text = JSON.stringify(value, null, 2);
      const writes: Write[] = [{ path: DEFINITIONS_PATH, expected: current.text, text }];
      if (replacements.size) {
        const affected = [...data.issues.values()].filter(issue => replacements.has(issue.level));
        for (const issue of affected) {
          const before = await snapshotIssue(data, issue);
          if (before.fields.level !== issue.level) throw new Error("이슈 수준이 바뀌었어요. 다시 확인하세요.");
          writes.push({ path: issue.path, expected: before.text, fields: { level: replacements.get(issue.level) } });
        }
      }
      await data.commit("구조 설정 변경", writes, {listAction:"구조 설정 변경"});
      definitions = { value, text };
      redraw();
    }
    if (view.mode !== "class") editLevels(host, levels, data.issues.values(), (values, replacements) => save({ ...current.value, levels: values }, replacements));
    else showDialog(host, "묶기 편집", '<label class="mi-dialog-label">분류 기준<select name="group">' +
      [...fieldNames()].map(([key, label]) => '<option value="' + esc(key) + '"' + (key === grouping ? " selected" : "") +
        '>' + esc(label) + '</option>').join("") + '</select></label>', async form => {
      const key = new FormData(form).get("group");
      if (typeof key === "string" && fieldNames().has(key)) await save({ ...current.value, groupBy: [key] });
    });
  }

  function history(redo = false, cancel?: () => Promise<void>): void {
    const pane = host.closest(".workspace-leaf");
    // The file can disappear before the board and definitions finish reloading,
    // and an undo may draw the whole view again. The next key waits for both.
    inTurn(ctx, async () => {
      while (busy && active()) await new Promise<void>(resolve => { idle = resolve; });
      if (active()) return replayHere(redo,cancel);
      const next = [...pane?.querySelectorAll<HTMLElement>(".mi-structure") ?? []].find(el => el.getClientRects().length);
      if (!next) return ctx.notify("작업한 구조를 열고 다시 시도하세요.");
      await (cancel ? cancel() : replay(ctx,next,{list:true},redo));
      ctx.refresh();
    });
  }

  function replayHere(redo: boolean, cancel?: () => Promise<void>): Promise<void> {
    return run(async () => {
      if (!active() || !host.getClientRects().length) {
        ctx.notify("작업한 구조를 열고 다시 시도하세요.");
        return;
      }
      if (cancel) await cancel();
      else await replay(ctx,host,{list:true},redo);
      if (!active()) return;
      if (!all) await reloadBoard();
      if (!active()) return;
      definitions = await readDefinitions(data);
      view.selected = new Set([...view.selected].filter(id => data.issues.has(id)));
      if (!data.issues.has(view.cursor)) view.cursor = "";
      if (!active()) return;
      persist();
      ctx.refresh();
    });
  }

  function search(input: HTMLInputElement): void {
    view.revealed = "";
    searchOtherFolded = false;
    view.query = input.value;
    searchFolds = new Set();
    boardMessage = "";
    scroller.scrollTop = 0;
    persist();
    redraw();
  }
  bar.addEventListener("input", event => {
    if (!(event as InputEvent).isComposing) search(event.target as HTMLInputElement);
  }, options);
  bar.addEventListener("compositionend", event => search(event.target as HTMLInputElement), options);

  let composing = false;
  host.addEventListener("compositionstart", () => { composing = true; }, options);
  host.addEventListener("compositionend", () => { composing = false; }, options);
  host.addEventListener("contextmenu", event => {
    const target = event.target as HTMLElement;
    if (event.defaultPrevented || composing || busy || !boardReady ||
        target.closest("dialog, input, textarea, select, [contenteditable], [data-inline-editor]")) return;
    const group = target.closest<HTMLElement>("[data-group]");
    if (group && view.mode === "class") {
      event.preventDefault();
      event.stopPropagation();
      const key = group.dataset.group!;
      const field = grouping;
      groupMenu(group, event, folds.has(key), create => {
        if (!active() || busy || !boardReady || view.mode !== "class" || grouping !== field) return;
        if (!create) return toggleFold(key);
        if (folds.has(key)) toggleFold(key);
        revealIndex(entries.findIndex(entry => "footer" in entry && entry.group === key));
        body.querySelector<HTMLElement>('[data-inline-group="' + CSS.escape(key) + '"] [data-inline-input=title]')?.focus();
      });
      return;
    }
    let row = target.closest<HTMLElement>("[data-issue]");
    if (!row && event.button !== 2) {
      const current = view.selected.has(view.cursor) && contiguous.includes(view.cursor)
        ? view.cursor : contiguous.find(key => view.selected.has(key));
      if (!current) return;
      reveal(current);
      row = body.querySelector<HTMLElement>('[data-issue="' + CSS.escape(current) + '"]');
    }
    if (!row || !body.contains(row)) return;
    event.preventDefault();
    event.stopPropagation();
    const id = row.dataset.issue!;
    clearTimeout(detail);
    if (!view.selected.has(id)) {
      view.anchor = id;
      view.selected = new Set([id]);
    }
    // Keep the displayed selection count and the command targets in sync across filters.
    const visible = visibleSelection();
    const ids = visible.length === view.selected.size ? visible : [...view.selected];
    if (!visible.includes(id)) return;
    if (ids.length === 1) view.cursor = id;
    updateSelection();
    const mode = view.mode;
    const sort = view.sort;
    rowMenu(row, event, {
      ids, tree, mode, board: !all, sorted: !!sort, folded: folds.has(id), focused: !!view.focus,
      valid(destination) {
        if (ids.some(key => !data.issues.has(key)) || destination && !data.issues.has(destination)) {
          ctx.notify("이슈가 없어졌어요. 목록을 확인하세요.");
          return false;
        }
        if (!active() || busy || !boardReady || view.mode !== mode || view.sort !== sort) return false;
        return view.selected.size === ids.length && ids.every(key => view.selected.has(key) && tree.nodes.has(key)) &&
          contiguous.includes(id) && (ids.length > 1 || view.cursor === id) && (!destination || tree.nodes.has(destination));
      },
      detail: () => { void ctx.open("inspector", id); },
      fold: () => toggleFold(id), branch: focusBranch, edit: () => edit(id),
      add: where => { void run(() => add(where), false); },
      move: (destination, zone) => { void run(() => move(ids, destination, zone)); },
      copy: () => copy(ids), requestMove: () => requestMove(ids), history,
      exclude: () => exclude(ids), remove: () => requestDelete(ids),
    });
  }, options);

  host.addEventListener("click", event => {
    const target = event.target as HTMLElement;
    const help = target.closest('[data-structure-help]');
    if (help) {
      const expanded = help.getAttribute('aria-expanded') !== 'true';
      help.setAttribute('aria-expanded',String(expanded));
      host.classList.toggle('mi-show-keys',expanded);
      return;
    }
    if (target.closest("[data-inline-child]")) {
      inlineParent = inlineParent ? "" : view.cursor;
      updateSelection();
      inline.focusAdd();
      return;
    }
    if (target.closest("dialog, [data-inline-add], [data-inline-editor]")) return;
    const cell = target.closest<HTMLElement>("[data-inline-field]");
    if (cell && cell.dataset.inlineField !== "title") return;
    if (cell && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
      const id = cell.dataset.inlineId!;
      if (event.detail <= 1 && (id !== view.cursor || view.selected.size !== 1)) choose(id);
      return;
    }
    const scope = target.closest<HTMLElement>("[data-board-scope]")?.dataset.boardScope as BoardScope | undefined;
    if (scope) { void run(() => switchScope(scope), false); return; }
    const newScope = target.closest<HTMLElement>("[data-board-new]")?.dataset.boardNew as BoardScope | undefined;
    if (newScope) { requestName(newScope); return; }
    const button = target.closest<HTMLElement>("[data-mode],[data-action]");
    const id = target.closest<HTMLElement>("[data-issue]")?.dataset.issue;
    const group = target.closest<HTMLElement>("[data-group]")?.dataset.group;
    const action = button?.dataset.action;
    const mode = button?.dataset.mode as Mode | undefined;
    if (button && toolbar.contains(button)) restoreFocus(scroller);
    if (!boardReady && action !== "all" && !all) return;
    if (mode) { void run(() => switchMode(mode)); return; }
    switch (action) {
      case "all": ctx.open("structure", "board:default"); return;
      case "rename": if (board.scope) requestName(board.scope, true); return;
      case "import": if (boardReady && !all) requestImport(); return;
      case "columns": requestColumns(); return;
      case "clear-filter": {
        const input = bar.querySelector<HTMLInputElement>('[data-board-search]')!;
        input.value = '';
        view.showDone = view.incomplete = false;
        search(input);
        return;
      }
      case "incomplete": view.showDone = false; view.incomplete = !view.incomplete; boardMessage = ""; persist(); redraw(); return;
      case "review": void run(async () => {
        clearTimeout(saveTimer);
        if (await data.reviewBoardViews()) {
          const latest = boardState(data, true);
          if (!active()) return;
          const next = boardView(latest.byBoard[boardId], all);
          view.revealed = "";
          view.showDone = false;
          Object.assign(view, next, { selected: new Set(next.selected), branchFolds: new Set(next.branchFolds), anchor: next.cursor });
          dirty = false;
          boardMessage = "다른 창에서 저장한 보기와 배치를 불러왔어요. 초안을 확인하세요.";
        } else if (dirty) persist();
        await reloadBoard();
        reviewed = true;
      }); return;
      case "reapply": {
        const edit = pending.get(boardId);
        if (edit && reviewed) void run(() => changeBoard(edit, true));
        return;
      }
      case "discard": pending.delete(boardId); redraw(); return;
      case "exclude": exclude(); return;
      case "grip":
        if (id && !view.selected.has(id)) choose(id);
        requestMove();
        return;
      case "redo": history(true); return;
      case "add": void run(() => add("after"), false); return;
      case "definitions": requestConfig(); return;
      case "expand": setFolded(new Set(), true); return;
      case "collapse": setFolded(new Set(view.mode === "class" ? groupOptions(grouping, levels, fields, [...tree.nodes.values()], links).map(([key]) => key) :
        [otherKey,...[...tree.children.keys()].filter(Boolean)]), true); return;
      case "focus": focusBranch(); return;
      case "delete": requestDelete(); return;
      case "undo": history(); return;
      case "priority":
      case "status": {
        const issue = id && data.issues.get(id);
        if (!issue || busy || !isTag(button, 'button')) return;
        restoreFocus(scroller);
        choose(issue.id);
        button.disabled = true;
        void run(async () => {
          const status = issue.status === "done" ? "todo" : "done";
          const priority = ({ high: "low", normal: "high", low: "normal" } as const)[issue.priority];
          try { await ctx.patchIssue(issue.id, action === "priority" ? { priority } : { status }); }
          finally { button.disabled = false; }
          offerUndo(stateRoot, ctx, issue.id + (action === "priority" ? " 중요도 변경" : status === "done" ? " 완료" : " 완료 해제"));
          ctx.refresh();
        });
        return;
      }
      case "copy": copy(); return;
      case "fold":
      case "group-fold": {
        const key = action === "fold" ? id : group;
        if (key !== undefined) toggleFold(key);
        return;
      }
      case "step": {
        const step = id ? data.issues.get(id)?.step : "";
        const link = step && links.get(step);
        if (step && link) { ctx.open("plan", link.plan.id); ctx.select({ step, plan: link.plan.id }); }
        else ctx.notify("연결된 Step을 찾지 못했어요. 제품 팩을 확인하세요.");
        return;
      }
    }
    if (!id || target.closest("input")) return;
    if (event.shiftKey && contiguous.includes(view.anchor)) {
      extendSelection(id);
    } else if (event.ctrlKey || event.metaKey) {
      if (!view.selected.delete(id)) view.selected.add(id);
      view.cursor = id;
      view.anchor = id;
      clearTimeout(detail);
      updateSelection();
    } else choose(id);
    persist();
    scroller.focus();
  }, options);
  body.addEventListener("dblclick", event => {
    const target = event.target as HTMLElement;
    const id = target.closest<HTMLElement>("[data-issue]")?.dataset.issue;
    if (!id || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ||
        target.closest("button,input,[data-inline-editor]")) return;
    ctx.select({ issue: id });
    ctx.open("inspector", id);
  }, options);
  host.addEventListener("mi-inline-idle", () => {
    if (inline.busy() || body.querySelector("[data-inline-held]")) return;
    const focused = host.ownerDocument.activeElement;
    const group = focused?.closest<HTMLElement>("[data-inline-group]")?.dataset.inlineGroup;
    const id = focused?.closest<HTMLElement>("[data-inline-id]")?.dataset.inlineId;
    redraw();
    if (id && focused && !focused.isConnected) reveal(id);
    if (id && focused?.isConnected && !focused.getClientRects().length) restoreFocus(scroller);
    if (group !== undefined && focused && !focused.isConnected) {
      body.querySelector<HTMLElement>('[data-inline-group="' + CSS.escape(group) + '"] [data-inline-input=title]')?.focus();
    }
  }, options);
  scroller.addEventListener("scroll", () => { view.scroll = scroller.scrollTop; view.left = scroller.scrollLeft; persist(); drawRows(); }, options);
  const resize = frameResize(scroller, ([entry]) => {
    measured = entry.contentRect.height > 0;
    if (!measured) return;
    if (stale && !busy && !inline.busy()) redraw();
    else drawRows();
    if (pendingRow) enterBoard();
  });
  resize.observe(scroller);
  let redrawQueued = false;
  const unsubscribe = data.subscribe(path => {
    if (path && !path.startsWith("MI/이슈/")) return;
    if (redrawQueued) return;
    redrawQueued = true;
    queueMicrotask(() => {
      redrawQueued = false;
      if (!active()) return;
      stale = true;
      if (!measured || busy || inline.busy()) return;
      // A save can precede the resize notification in the frame that hides the tab.
      if (scroller.checkVisibility()) redraw();
      else {
        measured = false;
        resize.unobserve(scroller);
        resize.observe(scroller);
      }
    });
  });

  const gridTarget = (event: KeyboardEvent) => event.target === scroller ||
    isElement(event.target) && event.target.matches(".str[data-issue]") && body.contains(event.target);
  // Obsidian consumes edit shortcuts at window capture, before they reach the table.
  host.ownerDocument.defaultView?.addEventListener("keydown", event => {
    if (!gridTarget(event) || keyboard(event,scroller,true)!=="list" || event.altKey ||
        (event.key !== "Enter" && event.key !== "F2")) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey || event.shiftKey)) {
      void run(() => add(event.shiftKey ? "child" : "after"), false);
    } else if (view.cursor) edit(view.cursor);
  }, { ...options, capture: true });
  host.addEventListener("keydown", event => {
    if (keyboard(event,host)!=="list") return;
    const action = bodyShortcut(event);
    if (action==="undo" || action==="redo") {
      event.preventDefault();
      event.stopPropagation();
      history(action==="redo");
      return;
    }
    if (!gridTarget(event)) return;
    const key = event.key;
    const id = view.cursor;
    const index = contiguous.indexOf(id);
    const cursor = tree.nodes.get(id);
    if (index >= 0 && tomorrowKey(event,ctx,host,id)) return;
    const go = (next?: string) => {
      if (!next) return;
      if (event.target !== scroller) restoreFocus(scroller);
      choose(next, true);
      reveal(next);
    };
    if (key === "Delete") requestDelete();
    else if (key === "Escape") {
      clearTimeout(detail);
      if (view.focus) focusBranch();
      else if (view.selected.size) { view.selected.clear(); view.cursor = ""; persist(); updateSelection(); }
      else ctx.select({});
    } else if ((key === "Home" || key === "End") && !event.altKey && !event.metaKey) {
      const next = contiguous[key === "Home" ? 0 : contiguous.length - 1];
      if (!next) return;
      if (event.shiftKey && view.selected.size && contiguous.includes(view.anchor)) {
        extendSelection(next);
        persist();
        reveal(next);
      } else go(next);
    } else if (key === "ArrowDown" || key === "ArrowUp") go(contiguous[index < 0 ? 0 : index + (key === "ArrowDown" ? 1 : -1)]);
    else if ((key === "ArrowLeft" || key === "ArrowRight") && cursor && view.mode !== "class") {
      const parent = tree.placement.get(id)?.parent ?? "";
      const children = tree.children.get(id) ?? [];
      if (event.altKey) {
        // Recalculate siblings after the previous indent has committed and redrawn.
        keyboardMove = keyboardMove.then(() => {
          if (!active() || view.mode === "class" || !tree.nodes.has(id)) return;
          const current = tree.placement.get(id)?.parent ?? "";
          const siblings = tree.children.get(current) ?? [];
          const target = key === "ArrowLeft" ? current : siblings[siblings.findIndex(issue => issue.id === id) - 1]?.id;
          if (target) return run(() => move([id], target, key === "ArrowLeft" ? "after" : "inside"));
        });
      } else if (key === "ArrowRight" && folds.has(id)) setFolded(new Set([...folds].filter(key => key !== id)));
      else if (key === "ArrowRight") go(children[0]?.id);
      else if (children.length && !folds.has(id)) setFolded(new Set([...folds, id]));
      else go(parent);
    } else return;
    event.preventDefault();
  }, options);

  function clearDrag(): void {
    highlight?.classList.remove("drop-b", "drop-a", "drop-in");
    highlight = null;
  }
  scroller.addEventListener("dragstart", event => {
    if ((event.target as HTMLElement).closest("input,[data-inline-field],[data-inline-editor],[data-inline-add]")) { event.preventDefault(); return; }
    drag = (event.target as HTMLElement).closest<HTMLElement>("[data-issue]")?.dataset.issue ?? "";
    if (drag && event.dataTransfer) {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", drag);
    }
  }, options);
  function destination(event: DragEvent) {
    const target = (event.target as HTMLElement).closest<HTMLElement>(view.mode === "class" ? "[data-group]" : "[data-issue]");
    if (!drag || !target || target.dataset.issue === drag) return null;
    const bounds = target.getBoundingClientRect();
    return { target, zone: view.mode === "class" ? "inside" as const : dropZone((event.clientY - bounds.top) / bounds.height) };
  }
  scroller.addEventListener("dragover", event => {
    clearDrag();
    const hit = destination(event);
    if (!hit) return;
    event.preventDefault();
    highlight = hit.target;
    highlight.classList.add({ before: "drop-b", after: "drop-a", inside: "drop-in" }[hit.zone]);
  }, options);
  scroller.addEventListener("drop", event => {
    clearDrag();
    const hit = destination(event);
    const source = drag;
    drag = "";
    if (!hit) return;
    event.preventDefault();
    const group = hit.target.dataset.group;
    const target = hit.target.dataset.issue;
    restoreFocus(scroller);
    void run(async () => {
      const issue = data.issues.get(source);
      if (group !== undefined && issue && bucket(issue, grouping, links) !== group) {
        const before = await snapshotIssue(data, issue);
        if (grouping === "product" || grouping === "assignee" || grouping === "due") {
          const field = grouping === "product" ? "step" : grouping;
          if ((before.fields[field] ?? "") !== (issue[field] ?? "")) throw new Error("이슈가 바뀌었어요. 다시 확인하세요.");
        }
        const change = grouping === "product" ? { step: await chooseProductStep(group) }
          : groupPatch(issue, grouping, group, fields, levels);
        await ctx.patchIssue(issue.id, change, { path: issue.path, text: before.text });
        offerUndo(stateRoot, ctx, "묶음을 바꿨어요.");
        ctx.refresh();
      } else if (target) await move(view.selected.has(source) ? contiguous.filter(id => view.selected.has(id)) : [source], target, hit.zone);
    });
  }, options);
  scroller.addEventListener("dragend", () => { drag = ""; clearDrag(); }, options);
  scroller.addEventListener("dragleave", event => {
    if (!isNode(event.relatedTarget) || !scroller.contains(event.relatedTarget)) clearDrag();
  }, options);

  function focusReveal(): void {
    if (!pendingRow || !scroller.clientHeight) return;
    reveal(pendingRow);
    const row = body.querySelector<HTMLElement>('[data-issue="' + CSS.escape(pendingRow) + '"]');
    if (!row) return;
    row.tabIndex = -1;
    if (!restoreFocus(row)) return;
    fill.show(row, pendingRow, false, 1500);
    ctx.select({ issue: pendingRow });
    pendingRow = "";
  }

  structureJumps.set(host, id => {
    clearTimeout(detail);
    if (!active()) return;
    if (!boardReady) {
      jump = id;
      if (loadError) ctx.open("structure", "board:default:" + id);
      else restoreFocus(stateRoot);
      return;
    }
    if (!all && !board.issueIds?.includes(id)) return ctx.open("structure", "board:default:" + id);
    if (!scroller.clientHeight) restoreFocus(stateRoot);
    if (contiguous.includes(id) && !stale) {
      choose(id);
      pendingRow = id;
    } else {
      jump = id;
      redraw();
      persist();
    }
    focusReveal();
  });

  const enterBoard = gridEntry(host, listeners.signal, () => {
    if (!boardReady || !contiguous.length) return;
    if (pendingRow) { focusReveal(); return; }
    if (createScope) return;
    if (!contiguous.includes(view.cursor)) {
      view.cursor = view.anchor = contiguous[0];
      if (!view.selected.size) view.selected.add(view.cursor);
      updateSelection();
    }
    restoreFocus(scroller);
  });

  function restore(): void {
    if (!active()) return;
    redraw();
    if (view.scroll) scroller.scrollTop = view.scroll;
    if (view.left) scroller.scrollLeft = view.left;
    if (view.scroll) drawRows();
    const child = newChildEdit.get(data);
    if (child && child.id === direct) {
      newChildEdit.delete(data);
      requestAnimationFrame(() => { if (active()) edit(direct, child); });
    }
    if (view.refFocus && host.ownerDocument.activeElement === host.ownerDocument.body) restoreFocus(stateRoot);
    enterBoard();
    if (newRef && createScope) requestName(createScope);
    if (newRef || session.lastBoardId !== boardId || !previous) announce();
  }
  if (!all) {
    redraw();
    void reloadBoard().then(() => { if (boardReady) restore(); }, error => {
      if (!active()) return;
      if (jump) {
        ctx.notify("구조를 읽지 못했어요. 전체 이슈로 돌아갑니다.");
        ctx.open("structure", "board:default:" + jump);
        return;
      }
      loadError = error instanceof Error ? error.message : String(error);
      redraw();
    });
  } else {
    boardReady = true;
    restore();
  }
  void readDefinitions(data).then(result => {
    if (!active()) return;
    const changed = JSON.stringify(definitions.value) !== JSON.stringify(result.value);
    definitions = result;
    configReady = true;
    if (!inline.busy() && boardReady && changed) redraw();
    else {
      const button = toolbar.querySelector<HTMLButtonElement>('[data-action="definitions"]');
      if (button) button.disabled = false;
    }
  }, error => { if (active()) { loadError = error instanceof Error ? error.message : String(error); redraw(); } });

  if (data.plans.size > 0) void Promise.all([stepRefs(data),loadTones(data)]).then(([result]) => {
    if (!active()) return;
    links = result;
    for (const row of body.querySelectorAll<HTMLElement>("[data-issue]")) {
      const issue = tree.nodes.get(row.dataset.issue!);
      const ring = row.querySelector<HTMLElement>(".mi-status-ring .mi-ring");
      if (issue && ring) ring.dataset.tone = String(issueTone(data,issue));
    }
    if (view.mode === "class" && grouping === "product" && !inline.busy() && !body.querySelector("[data-inline-held]")) {
      redraw();
      return;
    }
    for (const button of body.querySelectorAll<HTMLElement>('[data-action="step"]')) {
      const link = links.get(button.title);
      if (link && button.lastChild?.nodeType === Node.TEXT_NODE)
        button.lastChild.nodeValue = link.plan.plan + " · " + link.step.code;
    }
  }, error => { if (active()) notifyError(ctx, error); });
  return () => {
    const focused = host.ownerDocument.activeElement;
    structureJumps.delete(host);
    view.refFocus = focused === scroller || !!focused?.matches(".str[data-issue]");
    groupController?.abort();
    clearTimeout(detail);
    if (dirty) persist(true);
    clearTimeout(saveTimer);
    cancelAnimationFrame(previewFrame);
    listeners.abort();
    resize.disconnect();
    unsubscribe();
    for (const dialog of Array.from(host.querySelectorAll<HTMLDialogElement>("dialog.mi-structure-dialog"))) dialog.close();
    host.classList.remove("mi-structure","mi-show-keys");
  };
};
