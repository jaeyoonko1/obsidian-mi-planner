import { guardFieldHistory } from '../contract';
import { parseLine } from '../core/markdown/lines';
import { plainText } from '../core/markdown/inline';
import { bodyShortcut } from '../editor/keys';
import { IssueEdit } from '../actions';
import { chooseIssueValue } from './issueConflict';
import { noteGlyph } from "../util/dom";
import { dirname, nodePath, notesRoot } from '../core/noteTree';
import { showIssuePage } from './pageDialog';
import { openLinkedNote } from './noteIssue';
import { bindDateInputs, bindPanelPopovers } from "./panelPopover";
import { unopenedInput } from "../editor/newNoteFocus";
import { newChild } from '../data/folderNotes';
import { stringifyYaml } from "obsidian";
import type { Data, Issue, Note, Plan, Render, Selection, Step } from "../contract";
import { addDays, isDateKey, isoWeek } from "../core/dates";
import { nextSequentialId } from "../core/ids";
import { usableIds } from "../data/stateFiles";
import { splitDocument as splitJournal, taskLines } from "../core/journal/link";
import { ISSUE_MARK_LABELS, ISSUE_PRIORITY_LABELS, ISSUE_STATUS_LABELS, isStage, STAGE_LABELS } from "../core/model";
import { stepRisk } from "../core/plan/risk";
import { ancestorLevels, DEFINITIONS_PATH, childLevel, fieldList, fieldValue, levelList, noteFolder } from "../core/structure/definitions";
import { ancestors, branchIds, buildTree, type Placement } from "../core/structure/tree";
import { splitDocument } from "../data/markdown";
import { flushEditor, mountEditor } from "../editor/LineEditor";
import { drawNoteIcons, watchNoteIcons, type MiIcon } from "../ui/icons";
import { boardScopeLabels, boardsChanged, readNamedBoards, type BoardSelection } from "./navigator";
import { ring } from "../ui/ring";
import { issueTone, loadTones } from "../ui/tones";
import { addRow, bindInline, editCell, dateLabel, dueLabel } from "./issueInline";
import { bindIssueMenu } from "./issueMenu";
import {
  bindIcons, esc, icon, jsonObject, levelIcon, mark, notifyError, readDefinitions,
  newChildEdit, offerUndo, showDialog, stepRefs, tool, trashBranch,
} from "./structure";

type DetailInput = HTMLInputElement | HTMLTextAreaElement;
type StepRef = { plan: Plan; step: Step; group?: Step };
const historyDepth = new WeakMap<HTMLElement, number>();

function hasReference(text: string, id: string): boolean {
  if (!id) return false;
  const token = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp("(^|[^a-zA-Z0-9_-])" + token + "(?=$|[^a-zA-Z0-9_-])", "u").test(text);
}
function issueReference(text: string, id: string): boolean {
  const doc = splitJournal(text);
  if ([...taskLines(doc.lines).values()].some(task => task.id === id)) return true;
  return doc.lines.some(line => [...line.text.matchAll(/\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]/g)].some(match =>
    match[1].trim().split("/").pop()?.replace(/\.md$/i, "") === id));
}

async function readMatches<T, R>(records: T[], read: (value: T) => Promise<R | null>): Promise<R[]> {
  const result: R[] = [];
  for (let offset = 0; offset < records.length; offset += 16) {
    const batch = await Promise.all(records.slice(offset, offset + 16).map(read));
    for (const item of batch) if (item !== null) result.push(item);
  }
  return result;
}

async function journalMentions(data: Data, today: string, issue = "", step = "") {
  const bound = step ? addDays(today, -59) : "";
  const entries = [...data.journals].filter(([date]) => !step || date >= bound && date <= today)
    .sort(([a], [b]) => b.localeCompare(a));
  const mentions = await readMatches(entries, async ([date, path]) => {
    const text = await data.read(path);
    if (text === null) return null;
    const doc = splitJournal(text);
    const matches = [];
    for (const line of doc.lines) {
      if (!(step ? hasReference(line.text, step) : issueReference(line.text, issue))) continue;
      const row = parseLine(line.text);
      const mark = { ' ': '○ ', x: '✓ ', '*': '★ ', '!': '! ', '': '' }[row.mark];
      const label = plainText(row.text).trim() || data.issues.get(row.link)?.title || row.link;
      matches.push({ date, text: mark + label });
      if (step) break;
    }
    return matches;
  });
  return mentions.flat();
}
async function linkedNotes(data: Data, issue: string, step: string): Promise<Note[]> {
  const notes = [...data.notes.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  if (step) return notes.filter(note => note.step === step);
  return readMatches(notes, async note => {
    if (note.issue === issue) return note;
    const text = await data.read(note.path);
    return text && issueReference(text, issue) ? note : null;
  });
}

function row(label: string, glyph: MiIcon, content: string): string {
  return '<div class="fr mi-panel-row"><label>' + icon(glyph) + esc(label) + '</label><div class="v">' + content + '</div></div>';
}
function prop(label: string, content: string): string {
  return '<div class="mi-prop mi-panel-row"><span title="' + esc(label) + '">' + esc(label) + '</span><div class="v">' + content + '</div></div>';
}
function chip(label: string, name: string, value = "", selected = false, prefix = ""): string {
  return '<button type="button" class="chip' + (selected ? " on" : "") + '" aria-pressed="' + selected +
    '" data-field="' + esc(name) + '" data-value="' + esc(value) + '">' + prefix + esc(label) + '</button>';
}
function fieldRow(label: string, name: string, options: [string, string][], current: string): string {
  return prop(label, fieldGroup(label, name, options, current));
}
function fieldGroup(label: string, name: string, options: [string, string][], current: string): string {
  return '<div role="group" aria-label="' + esc(label) + '">' +
    options.map(([value, title]) => chip(title, name, value, current === value,
      name === "mark" ? '<span aria-hidden="true" class="mk ' + esc(value) + '">' + (value === "star" ? "★" : "!") + '</span>' : "")).join("") + '</div>';
}
function action(name: string, title: string, glyph?: MiIcon, value = "", classes = "chip"): string {
  return '<button type="button" class="' + classes + '" data-action="' + name + '" data-value="' + esc(value) +
    '">' + (name === "note" ? noteGlyph(value) : glyph ? icon(glyph) : "") + esc(title) + '</button>';
}
function picker(name: "planned" | "due" | "requester" | "assignee", label: string, value: string, display: string, choices: string): string {
  const key = name === "planned" ? "D" : name === "due" ? "U" : name === "requester" ? "R" : "";
  const person = name === "requester" || name === "assignee";
  return prop(label,
    '<button type="button" class="mi-panel-value' + (value ? '' : ' mi-empty') + '" data-panel-open="' + name + '" aria-expanded="false" aria-haspopup="dialog"' +
    (key ? ' aria-keyshortcuts="' + key + '"' : '') + ' aria-label="' + label + ' ' + esc(value || "없음") +
    '" title="' + label + (key ? ' (' + key + ')' : '') + ' · ' + esc(value || "없음") + '">' +
    '<span>' + display + '</span>' + (key ? '<kbd>' + key + '</kbd>' : '') + '</button>' +
    '<div popover="manual" role="dialog" aria-label="' + label + '" data-panel-pop="' + name + '">' +
    '<div class="meta">' + label + '</div><div class="mi-panel-choices">' + choices + '</div>' +
    '<label class="meta">직접 입력<input type="' + (person ? "text" : "date") + '" data-input="' + name +
    '" aria-label="' + label + (person ? ' 직접 입력' : '') + '" value="' + esc(value) + '"' +
    (person ? ' placeholder="새 이름 입력"' : '') + '></label></div>');
}
function dateRow(name: "planned" | "due", issue: Issue, today: string): string {
  const value = issue[name];
  const label = name === "planned" ? "할 날" : "납기";
  const options = [["", "없음"], [today, "오늘"], [addDays(today, 1), "내일"],
    [addDays(today, 3), "3일 후"], [addDays(isoWeek(today).monday, 7), "다음 주 월"]];
  const mode = name === "planned" ? "planned" : issue.status === "done" ? "done" : "list";
  const display = value ? dateLabel(value,today,mode) : "없음";
  return picker(name, label, value, display, options.map(([date, text]) => chip(text, name, date, value === date)).join(""));
}
function empty(text = "아직 없음"): string { return '<div class="meta">' + esc(text) + '</div>'; }
function heading(label: string, count?: number, suffix = ""): string {
  return '<div class="ih mi-inspector-heading">' + esc(label) + (count === undefined ? "" : '<span class="n">' + count + '</span>') + suffix + '</div>';
}
function noteList(notes: Note[]): string {
  return notes.map(note => action("note", note.title, "file", note.id, "irow mi-inspector-row")).join("") || empty();
}
function journalList(journals: { date: string; text: string }[], issueMode = false): string {
  return journals.map(({ date, text }) => '<button type="button" class="irow mi-inspector-row" data-action="journal" data-value="' +
    esc(date) + '">' + (issueMode ? '<time>' + esc(date.slice(5).replace("-", "/")) + '</time><span class="tt">' :
      icon("cal") + '<span class="tt">' + esc(date.slice(5).replace("-", "/")) + ' · ') + esc(text) + '</span></button>').join("") || empty();
}
function top(id: string, middle: string, end: string, hasBack: boolean): string {
  return (hasBack ? action("back", "돌아가기", "back", "", "lnk mi-inspector-back") : "") +
    '<div class="itop"><span class="mono">' + esc(id) + '</span><span>·</span>' + middle + '<span class="sp"></span>' + end + '</div>';
}

async function createStepNote(data: Data, title: string, folder: string, step: string): Promise<string> {
  const idsPath = "MI/.mi/ids.json";
  const previous = await data.read(idsPath);
  const allocation = jsonObject<{ N?: number }>(previous, {});
  const { id, sequence } = nextSequentialId("N", allocation.N ?? 0, usableIds(data.notes.keys()));
  const order = [...data.notes.values()].filter(note => note.path.slice(0, note.path.lastIndexOf("/")) === folder)
    .reduce((next, note) => Math.max(next, note.order + 1), 0);
  const fields = { mi_type: "note", mi_id: id, mi_order: order, mi_step: step, tags: ["mi"] };
  const path = folder + "/" + title + ".md";
  if (await data.read(path) !== null) throw new Error("같은 이름의 노트가 있어요. 제목을 바꾸세요.");
  await data.commit("Step 노트 만들기", [
    { path: idsPath, expected: previous, text: JSON.stringify({ ...allocation, N: sequence }, null, 2) + "\n" },
    { path, expected: null, text: "---\n" + stringifyYaml(fields).trimEnd() + "\n---\n" },
  ]);
  return id;
}

function noteTitle(value: string): string {
  const title = value.trim();
  if (!title || /[<>:"/\\|?*\u0000-\u001f]|[. ]$/.test(title) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(title)) {
    throw new Error("파일 이름에 쓸 수 있는 제목을 입력하세요.");
  }
  return title;
}

export const renderInspector: Render = (host, ctx) => {
  const data = ctx.data;
  const stateRoot = host.closest<HTMLElement>(".mi-root") ?? host;
  const undoHost = stateRoot.closest(".workspace-leaf-content")?.querySelector<HTMLElement>(".mi-root:not(.mi-peek)") ?? stateRoot;
  const controller = new AbortController();
  const options = { signal: controller.signal };
  const active = () => !controller.signal.aborted;
  let generation = 0;
  let failedRead: { id: string; path: string } | undefined;
  let boardRequest = 0;
  let activeBoard = data.state<BoardSelection>("structureBoards", {}).lastBoardId ?? "default";
  let placements: Map<string, Placement> | undefined;
  let definitionRequest = 0;
  const rendered = new WeakMap<HTMLElement, string>();
  let boardLocationMarkup = "";
  let relatedMarkup = "";
  let currentLabelsMarkup = "";
  let pending = 0;
  let operations = Promise.resolve();
  let issue: Issue | undefined;
  let step: StepRef | undefined;
  let stepFile: string | undefined;
  let links = new Map<string, StepRef>();
  let levels = levelList(undefined, ctx.levels());
  let fields = fieldList(undefined);
  const fieldsByName = new Map<string, typeof fields>();
  let noteRules: unknown;
  let editor: HTMLElement | undefined;
  let cleanEditor: (() => void) | undefined;
  let titleTimer: ReturnType<typeof setTimeout> | undefined;
  const edits = new WeakMap<DetailInput,{edit:IssueEdit; value:string; submitted?:string}>();
  const cancelled = new WeakSet<DetailInput>();
  const pendingFields = new Map<DetailInput,()=>void>();
  const clearPending = (input:DetailInput) => {
    pendingFields.get(input)?.();
    pendingFields.delete(input);
  };
  controller.signal.addEventListener('abort',()=>{ for (const release of pendingFields.values()) release(); });
  guardFieldHistory(stateRoot, controller.signal);
  stateRoot.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
        (event.target as HTMLElement).closest("dialog, input, select, textarea, [contenteditable], [data-inspector-memo]")) return;
    const action = bodyShortcut(event);
    if (action !== "undo" && action !== "redo") return;
    event.preventDefault();
    event.stopPropagation();
    const path = issue?.path ?? stepFile;
    if (path) run(() => data[action](path), false);
  }, { ...options, capture: true });
  if (!stateRoot.classList.contains('mi-peek')) stateRoot.addEventListener('keydown',event=>{
    if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229 || event.defaultPrevented ||
        event.target !== stateRoot || stateRoot.querySelector('dialog[open],:popover-open')) return;
    event.preventDefault();
    event.stopPropagation();
    ctx.action('right');
  },options);
  let tabNavigation = false;
  const endNavigation = () => { tabNavigation = false; };
  stateRoot.addEventListener("pointerdown", endNavigation, options);
  host.addEventListener("beforeinput", endNavigation, options);
  stateRoot.addEventListener("keydown", event => {
    if (!host.classList.contains("mi-issue-mode") || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    if (event.key !== "Tab" || event.ctrlKey || event.metaKey || event.altKey) {
      if (event.key !== "Shift") endNavigation();
      return;
    }
    const target = event.target as HTMLElement;
    if (target.closest("dialog, [data-panel-pop], [data-inline-editor]")) return;
    if (target.matches("[data-inspector-memo] .le")) {
      if (!tabNavigation) return;
      event.stopPropagation();
    } else tabNavigation = true;
    const rail = host.querySelector<HTMLElement>(".mi-issue-rail");
    if (!rail || getComputedStyle(rail).display !== "contents") return;
    const groups = [".mi-issue-props", ".mi-issue-main", ".mi-issue-links", ".mi-peek-close"];
    const index = groups.findIndex(selector => target.closest(selector));
    if (index < 0) return;
    const edge = (selector: string, last: boolean) => {
      const group = stateRoot.querySelector<HTMLElement>(selector);
      if (!group || group.matches("button")) return group;
      const controls = Array.from(group.querySelectorAll<HTMLElement>("button,input,select,textarea,a[href],.le[contenteditable=true],[tabindex]"));
      return (last ? controls.reverse() : controls).find(el =>
        !el.matches(':disabled,[tabindex="-1"]') && el.getClientRects().length);
    };
    const next = groups[index + (event.shiftKey ? -1 : 1)];
    if (!next || target !== edge(groups[index], !event.shiftKey)) return;
    const to = edge(next, event.shiftKey);
    if (!to) return;
    event.preventDefault();
    to.focus();
  }, { ...options, capture: true });
  let titleDraft: { input: DetailInput; text: string; edit: IssueEdit } | undefined;
  const choose = (mine:unknown,outside:unknown) => chooseIssueValue(stateRoot,mine,outside);
  // An own value being edited stays visible when it turns into an inherited one.
  // A class, because a :has() rule here slows every keystroke in the window.
  for (const type of ['focusin','focusout'] as const) host.addEventListener(type, event => {
    const target = event.target as Element;
    if (!target.closest('[data-ancestor]')) target.closest('.v')?.classList.toggle('mi-own-focus',type === 'focusin');
  },options);
  host.addEventListener('focusin', event => {
    const input = event.target as DetailInput;
    if (!issue || !input.matches('[data-input],input[data-label-input]')) return;
    cancelled.delete(input);
    edits.set(input,{edit:new IssueEdit(ctx,issue),value:input.value});
  },options);
  host.addEventListener('keydown', event => {
    const input = event.target as DetailInput;
    if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229 || !input.matches('[data-input]')) return;
    const entry = edits.get(input);
    if (!entry) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    cancelled.add(input);
    clearPending(input);
    input.value = entry.value;
    if (input.dataset.input === 'title') {
      clearTimeout(titleTimer);
      titleDraft = undefined;
      operations = operations.then(()=>entry.edit.cancelTitle()).catch(error=>notifyError(ctx,error));
    }
    const person = input.closest(':is([data-panel-pop=assignee],[data-panel-pop=requester])')?.previousElementSibling as HTMLButtonElement | null;
    if (person) person.click();
    else stateRoot.focus({preventScroll:true});
    input.blur();
  },{...options,capture:true});
  host.classList.add("mi-native-inspector");
  // A :has() here would restyle the whole pane on every letter typed in it.
  const pane = host.parentElement;
  pane?.toggleAttribute("data-native-inspector", true);
  controller.signal.addEventListener("abort", watchNoteIcons(host, data));
  bindDateInputs(host, 'input[type=date][data-input]', controller.signal, input => {
    if (!cancelled.has(input)) patch(input.dataset.input!, input.value, false, edits.get(input)?.edit);
  }, input => { if (!cancelled.has(input)) unfinished(input); });
  /** The field reads empty or as another year, so saving it would replace the good value. */
  function unfinished(input: DetailInput) {
    clearPending(input);
    input.value = edits.get(input)?.value ?? input.defaultValue;
    ctx.notify((input.ariaLabel || '날짜') + ' 입력이 끝나지 않아 저장하지 않았어요. 이전 값을 그대로 뒀어요.');
  }
  // Keep the input mounted throughout composition. Only the choice buttons change.
  const filterPeople = (event:Event) => {
    const input = event.target as HTMLInputElement;
    if (!issue || !input.matches(':is([data-panel-pop=assignee],[data-panel-pop=requester]) input')) return;
    const choices = input.closest('[data-panel-pop]')!.querySelector('.mi-panel-choices')!;
    const typed = event.type==='focusin' ? '' : input.value.trim();
    const name = input.dataset.input as 'assignee' | 'requester';
    choices.innerHTML = personChoices(name,issue[name] ?? '',typed);
  };
  for (const type of ['focusin','input','compositionend']) host.addEventListener(type,filterPeople,options);
  // The search prefix must never be committed by blur before the chosen chip.
  host.addEventListener('click',event=>{
    const pop = (event.target as Element).closest('[data-field]')?.closest(':is([data-panel-pop=assignee],[data-panel-pop=requester])');
    const input = pop?.querySelector<HTMLInputElement>('input');
    if (input) {
      cancelled.add(input);
      clearPending(input);
      input.value = input.defaultValue;
    }
  },{...options,capture:true});
  bindPanelPopovers(stateRoot, host, controller.signal);
  bindIssueMenu(host, ctx, controller.signal, {
    selector: ".mi-native-inspector, .mi-inspector-inline-row",
    current: () => host,
    id: row => row === host ? issue?.id ?? "" : row.querySelector<HTMLElement>('[data-action="issue"]')!.dataset.value!,
    beforeWrite: finishEdits,
    close: clearMissingIssue,
  });
  const inline = bindInline(host, ctx, {
    defaults: () => issue ? { parent: issue.id, level: childLevel(levels, issue) } :
      { step: step?.step.id, level: childLevel(levels) },
    create: async values => {
      await finishMemo();
      if (!active()) throw new Error("상세를 다시 연 뒤 이슈를 추가하세요.");
      return ctx.createIssue(values);
    },
    saved: id => offerUndo(stateRoot, ctx, id + " 저장"),
  }, controller.signal);
  stateRoot.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey ||
        event.altKey || event.shiftKey || (event.code !== "KeyN" && event.key.toLowerCase() !== "n") ||
        !host.classList.contains("mi-issue-mode") || stateRoot.querySelector("dialog[open], :popover-open:not(.toast,.eval-toast)") ||
        (event.target as HTMLElement).closest("input, textarea, select, [contenteditable], [data-inspector-memo], dialog, [popover]")) return;
    event.preventDefault();
    event.stopPropagation();
    inline.focusAdd();
  }, options);
  host.addEventListener("mi-inline-idle", refreshInline, options);
  const hasBack = () => (historyDepth.get(stateRoot) ?? 0) > 0;
  const display = (html: string, issueMode = false) => {
    host.classList.toggle("mi-issue-mode", issueMode);
    cleanEditor?.();
    cleanEditor = undefined;
    editor = undefined;
    boardLocationMarkup = "";
    relatedMarkup = currentLabelsMarkup = "";
    host.innerHTML = '<div class="insp" tabindex="-1"><fieldset class="mi-detail-fields">' + html + '</fieldset></div>';
    bindIcons(host);
    drawNoteIcons(host, data);
  };

  async function finishMemo(): Promise<void> {
    // The title is saved into the same file, and a memo that meets that save has to go again.
    if (editor && !await flushEditor(editor) && !await flushEditor(editor)) throw new Error("메모 저장 상태를 확인한 뒤 다시 시도하세요.");
  }

  async function finishEdits(): Promise<void> {
    saveTitle();
    await operations;
    await finishMemo();
  }

  function saveTitle(): void {
    clearTimeout(titleTimer);
    const draft = titleDraft;
    titleDraft = undefined;
    if (!draft || !draft.text) return;
    const {edit,input,text} = draft;
    const entry = edits.get(input);
    if (entry?.submitted === text) { clearPending(input); return; }
    if (entry) entry.submitted = text;
    operations = operations.then(async () => {
      if (cancelled.has(input)) return;
      await finishMemo();
      const saved = await edit.save({title:text},choose);
      if (input.value.trim() === text) clearPending(input);
      if (!active() || titleDraft || issue?.id !== edit.start.id) return;
      const latest = data.issues.get(edit.start.id);
      if (latest) issue = latest;
      if (!saved && latest && input.value.trim() === text) input.value = latest.title;
    }).catch(error => {
      if (entry) entry.submitted = undefined;
      notifyError(ctx,error);
    });
  }

  function queueTitle(input:DetailInput) {
    if (!issue) return;
    const entry = edits.get(input) ?? {edit:new IssueEdit(ctx,issue),value:issue.title};
    edits.set(input,entry);
    titleDraft = {input,text:input.value.trim(),edit:entry.edit};
  }

  function jump(selection: Selection): void {
    saveTitle();
    historyDepth.set(stateRoot, Math.min(20, (historyDepth.get(stateRoot) ?? 0) + 1));
    ctx.select(selection);
  }

  // A rename or undo can replace an index entry before the next frame.
  function clearMissingIssue(): void {
    const id = ctx.selection.issue;
    if (!id || data.issues.has(id)) return;
    host.ownerDocument.defaultView!.requestAnimationFrame(() => {
      if (active() && ctx.selection.issue === id && !data.issues.has(id)) ctx.select({});
    });
  }

  async function paint(retryRename = true): Promise<void> {
    const current = ++generation;
    failedRead = undefined;
    const selection = ctx.selection;
    const selectedIssue = selection.issue ? data.issues.get(selection.issue) : undefined;
    issue = selectedIssue;
    stepFile = undefined;
    step = undefined;
    const selectedNote = selection.note ? data.notes.get(selection.note) : undefined;
    if (selectedNote && !selection.step) {
      const path = nodePath(selectedNote.path);
      const parent = dirname(path);
      const children = [...data.notes.values()].filter(n => dirname(nodePath(n.path)) === path);
      const controls = path.startsWith(notesRoot + '/') ? action("new-child", "새 하위 노트", "plus", selectedNote.id) : "";
      display(heading("노트") + action("note", selectedNote.title, "file", selectedNote.id, "irow mi-inspector-row") +
        row("상위 경로", "tree", esc(parent.replace(/^MI\//, '').split('/').join(' › '))) +
        heading("하위 노트", children.length, controls) + noteList(children));
      return;
    }
    if (!selectedIssue && !selection.step) {
      clearMissingIssue();
      historyDepth.delete(stateRoot);
      display('<div class="iempty"><b>선택한 항목이 없어요</b><br>구조·할 일·제품 표에서 행을 고르면 여기에 상세가 열려요.<br><br>' +
        '<kbd>↑</kbd><kbd>↓</kbd> 이동하면 따라옴 · <kbd>Esc</kbd> 닫기<br>일지 줄 끝의 번호 칩을 눌러도 열려요.</div>');
      return;
    }
    const [definitions, loaded, journal, notes, text] = await Promise.all([
      readDefinitions(data),
      selection.step || selectedIssue?.step ? stepRefs(data, selection.plan) : Promise.resolve(new Map<string, StepRef>()),
      journalMentions(data, ctx.today, selectedIssue?.id, selectedIssue ? "" : selection.step),
      linkedNotes(data, selectedIssue?.id ?? "", selectedIssue ? "" : selection.step ?? ""),
      selectedIssue ? data.read(selectedIssue.path).catch(error => ({error})) : Promise.resolve(null),
      data.plans?.size ? loadTones(data) : undefined,
    ]);
    if (!active() || current !== generation) return;
    if (selectedIssue && text !== null && typeof text === "object") {
      const latest = data.issues.get(selectedIssue.id);
      if (retryRename && latest && latest.path !== selectedIssue.path) return paint(false);
      failedRead = {id:selectedIssue.id, path:selectedIssue.path};
      if (!latest) {
        clearMissingIssue();
        return;
      }
      throw text.error;
    }
    levels = levelList(definitions.value.levels, ctx.levels());
    fields = fieldList(definitions.value.fields);
    noteRules = definitions.value.locations;
    links = loaded;
    if (selectedIssue && text !== null) {
      issue = data.issues.get(selectedIssue.id) ?? selectedIssue;
      renderIssue(issue, journal, notes);
      const memoHost = host.querySelector<HTMLElement>("[data-inspector-memo]")!;
      editor = memoHost;
      const cleanup = await mountEditor(memoHost, ctx, selectedIssue.path);
      if (!active() || current !== generation) cleanup();
      else cleanEditor = cleanup;
    }
    else if (selection.step && links.has(selection.step)) {
      step = links.get(selection.step);
      const planText = await data.read(step!.plan.path);
      if (!active() || current !== generation) return;
      const metadata = planText === null ? {} : splitDocument(planText).fields;
      stepFile = typeof metadata.steps_file === 'string'
        ? step!.plan.path.slice(0, step!.plan.path.lastIndexOf('/') + 1) + metadata.steps_file : step!.plan.path;
      const source = typeof metadata.source === "object" && metadata.source !== null ? metadata.source as Record<string, unknown> : {};
      const imported = typeof source.imported === "string" ? source.imported : "";
      renderStep(step!, journal, notes, imported);
    } else display('<div class="iempty">' + (hasBack() ? action("back", "돌아가기", "back", "", "lnk") + "<br>" : "") +
      '선택한 항목을 찾지 못했어요. 구조나 Plan에서 다시 고르세요.</div>');
  }

  async function updateBoardLocations(): Promise<void> {
    const value = issue;
    const region = host.querySelector<HTMLElement>("[data-board-locations]");
    if (!value || !region) return;
    const request = ++boardRequest;
    let markup: string;
    let placement: Map<string, Placement> | undefined;
    try {
      const { boards, error } = await readNamedBoards(data);
      const selected = activeBoard;
      const rows: string[] = [];
      for (const [id, board] of boards) {
        if (!board.scope || !board.issueIds?.includes(value.id)) continue;
        if (id === selected) {
          const members = new Set(board.issueIds);
          placement = new Map(Object.entries(board.placements).filter(([child, entry]) =>
            members.has(child) && members.has(entry.parent)));
        }
        const parentId = board.placements[value.id]?.parent;
        const parent = parentId && board.issueIds.includes(parentId) ? data.issues.get(parentId) : undefined;
        const detail = boardScopeLabels[board.scope] + " · " + (parent ? parent.title + " 아래" : "최상위") +
          (id === selected ? " · 지금 보는 보드" : "");
        rows.push('<button type="button" class="mi-board-location mi-link-card" data-action="board-location" data-value="' +
          esc(id) + '"' + (id === selected ? ' aria-current="true"' : "") + '>' + icon("tree") +
          '<span><b>' + esc(board.name) + '</b><small>' + esc(detail) + '</small></span></button>');
      }
      markup = heading("보드", rows.length) + (rows.join("") || (!error ? empty("연결한 보드 없음") : "")) +
        (error ? '<div class="meta" role="status">' + esc(error) + '</div>' : "");
    } catch (error) {
      console.warn("MI Planner could not load Structure locations.", error);
      markup = heading("보드") + '<div class="meta" role="status">보드 위치를 읽지 못했어요. 보드 파일을 확인하세요.</div>';
    }
    if (!active() || request !== boardRequest || value.id !== issue?.id ||
        !host.contains(region)) return;
    placements = placement;
    refreshHierarchy();
    if (markup === boardLocationMarkup) return;
    const focused = host.ownerDocument.activeElement;
    const focusId = focused && region.contains(focused) ? focused.getAttribute("data-value") : null;
    region.innerHTML = markup;
    boardLocationMarkup = markup;
    bindIcons(region);
    if (focusId) {
      const next = region.querySelector<HTMLElement>('[data-value="' + CSS.escape(focusId) + '"]');
      (next ?? region).focus({ preventScroll: true });
    }
  }


  function relatedRows(related: Issue[]): string {
    return related.map(item => '<div class="mi-inspector-inline-row">' +
      '<button type="button" class="irow mi-inspector-row" data-action="issue" data-value="' + esc(item.id) + '">' +
      ring(item.status,issueTone(data,item)) + '<span class="tt">' + esc(item.title) + '</span>' + mark(item) + dueLabel(item, ctx.today) +
      '</button><div class="mi-inline-fields">' +
      editCell(item, "title").replace(/>[^<]*<\/button>$/, '>제목 편집</button>') +
      editCell(item, "status", undefined, false, {today:ctx.today,tone:issueTone(data,item)}) + editCell(item, "assignee") + editCell(item, "due", undefined, false, ctx) + editCell(item, "priority") +
      '</div></div>').join("") || empty();
  }

  function childCount(rows: Issue[]): string {
    return rows.length ? rows.filter(item => item.status === "done").length + "/" + rows.length : "0";
  }

  function childRows(rows: Issue[]): string {
    return rows.map(item => {
      const cell = (field: "status" | "title" | "priority" | "assignee" | "due", content?: string) => {
        let html = editCell(item, field, content === undefined ? undefined : "");
        if (!item[field] || (field === "priority" && item.priority === "normal")) {
          html = html.replace('class="mi-inline-cell', 'class="mi-inline-cell mi-quiet');
        }
        if (field === "title") html = html.replace('<button ', '<button aria-label="제목 편집" ');
        return content === undefined ? html : html.replace('</button>', () => content + '</button>');
      };
      return '<div class="mi-inspector-inline-row mi-child-row">' + cell("status", ring(item.status,issueTone(data,item))) +
        '<button type="button" data-action="issue" data-value="' + esc(item.id) + '"><span class="tt">' +
        esc(item.title) + '</span>' + mark(item) + '</button>' + cell("title", icon("pen")) +
        cell("priority") + cell("assignee") + cell("due", dueLabel(item, ctx.today)) + '</div>';
    }).join("");
  }

  function issueLabels(value: Issue): string[] {
    return value.labels ?? [];
  }

  function labelsHtml(value: Issue): string {
    return issueLabels(value).map(label => '<button type="button" class="chip" data-action="remove-label" data-value="' + esc(label) +
      '" aria-label="' + esc(label + ' 라벨 제거') + '">' + esc(label) + ' ×</button>').join("");
  }

  function issueChildren(id: string, tree = buildTree(data.issues.values())): Issue[] {
    return tree.children.get(id) ?? [];
  }

  function refreshInline(): void {
    if (!active()) return;
    const selected = issue && data.issues.get(issue.id);
    const related = host.querySelector<HTMLElement>("[data-inline-related]");
    if (related && !related.querySelector("[data-inline-editor]")) {
      const rows = selected ? issueChildren(selected.id) : [...data.issues.values()].filter(item => step && item.step === step.step.id);
      const markup = selected ? childRows(rows) : relatedRows(rows);
      if (relatedMarkup !== markup) {
        related.innerHTML = markup;
        if (selected) bindIcons(related);
        relatedMarkup = markup;
        const count = host.querySelector<HTMLElement>("[data-inline-related-count]");
        if (count) count.textContent = selected ? childCount(rows) : String(rows.length);
      }
    }
    if (!selected) return;
    refreshHierarchy();
    const labels = host.querySelector<HTMLElement>("[data-inline-labels]");
    const markup = labelsHtml(selected);
    if (labels && currentLabelsMarkup !== markup) {
      labels.innerHTML = markup;
      currentLabelsMarkup = markup;
    }
    if (issue && issue.labels !== selected.labels) issue = { ...issue, labels: selected.labels };
  }

  function changeLabel(remove?: string): void {
    const input = host.querySelector<DetailInput>("[data-label-input]");
    const edit = input && remove === undefined ? edits.get(input)?.edit : undefined;
    const current = edit?.start ?? issue;
    if (!current || !input) return;
    const value = (remove ?? input.value).trim().normalize("NFC");
    if (!value) { input.focus(); return; }
    const key = value.toLocaleLowerCase("ko");
    const labels = issueLabels(current);
    const kept = labels.filter(label => label.normalize("NFC").toLocaleLowerCase("ko") !== key);
    if (remove === undefined && kept.length !== labels.length) {
      ctx.notify("이미 추가한 라벨이에요. 다른 이름을 입력하세요.");
      return;
    }
    run(async () => {
      const text = await data.read(current.path);
      const raw = text === null ? null : splitDocument(text).fields;
      if (text === null || raw?.mi_id !== current.id || data.issues.get(current.id)?.path !== current.path) {
        throw new Error("이슈 원본이 바뀌었어요. 상세를 다시 열고 라벨을 확인하세요.");
      }
      if (raw.labels != null && (!Array.isArray(raw.labels) || raw.labels.some(label => typeof label !== "string"))) {
        throw new Error("원문 라벨 형식을 확인한 뒤 다시 시도하세요.");
      }
      if (!await (edit ?? new IssueEdit(ctx,current)).save({
        labels: remove === undefined ? [...labels,value] : kept
      },choose)) return;
      if (active()) {
        if (remove === undefined) closeLabel(input, true);
        refreshInline();
        offerUndo(stateRoot, ctx, current.id + (remove === undefined ? " 라벨 추가 · " : " 라벨 제거 · ") + value);
      }
    }, false);
  }

  function closeLabel(input: DetailInput, restoreFocus = false): void {
    const trigger = host.querySelector<HTMLButtonElement>('[data-action="open-label"]')!;
    input.value = "";
    input.hidden = true;
    trigger.hidden = false;
    const doc = host.ownerDocument;
    if (restoreFocus) doc.defaultView?.requestAnimationFrame(() => {
      if (active() && (doc.activeElement === doc.body || doc.activeElement === input)) trigger.focus();
    });
  }

  function personChoices(name: "assignee" | "requester", current:string, typed = ""):string {
    const people = new Set([...data.issues.values()].reverse().map(item => item[name] || "").filter(Boolean));
    const query = typed.normalize('NFC').toLowerCase();
    const recent = [...people].filter(person=>!query || person.normalize('NFC').toLowerCase().includes(query)).slice(0,5);
    if (typed) return recent.map(person => chip(person,name,person,current===person)).join("") +
      (recent.includes(typed) ? "" : chip(people.has(typed) ? typed : typed + " 입력",name,typed));
    if (current && !recent.includes(current)) recent.unshift(current);
    return chip("없음", name, "", !current) + recent.map(person => chip(person, name, person, current === person)).join("");
  }

  function personRow(name: "assignee" | "requester", value: Issue): string {
    const current = value[name] || "";
    return picker(name, name === "assignee" ? "담당자" : "요청자", current, esc(current || "없음"),personChoices(name,current));
  }

  function levelContent(value: Issue): string {
    const level = levels.find(item => item.key === value.level);
    return levelIcon(level) + '<span>' + esc(level?.name ?? value.level) + '</span>';
  }

  // Only replace derived content. Fields, the memo editor and open popovers can hold drafts.
  function replaceDerived(region: HTMLElement, markup: string): void {
    if (rendered.get(region) === markup) return;
    const focused = host.ownerDocument.activeElement;
    const restore = region.contains(focused);
    region.innerHTML = markup;
    rendered.set(region, markup);
    bindIcons(region);
    if (restore) (region.querySelector<HTMLElement>("button") ?? stateRoot).focus({ preventScroll: true });
  }

  function fieldText(current: unknown): string {
    return Array.isArray(current) ? current.join(", ") : String(current ?? "");
  }

  function customControl(field: typeof fields[number], current: unknown): string {
    const choices = field.options ?? [];
    if (field.type === "boolean" || field.type === "checkbox") {
      return fieldGroup(field.name, field.key, [["true", "예"], ["false", "아니요"], ["", "없음"]], fieldText(current));
    }
    if (choices.length) {
      const saved = Array.isArray(current) ? current.map(String) : [fieldText(current)];
      return '<span data-unlisted="' + esc(field.key) + '"></span>' +
        choices.map(label => chip(label, field.key, label, saved.includes(label))).join("") +
        (!field.list ? chip("없음", field.key, "", !fieldText(current)) : "");
    }
    const type = field.type === "number" ? "number" : field.type === "date" ? "date" : "text";
    return '<input aria-label="' + esc(field.name) + '" type="' + type + '" data-input="' +
      esc(field.key) + '"' + (type === "date" ? "" : ' placeholder="없음"') +
      ' value="' + esc(fieldText(current)) + '">';
  }

  function ancestorValue(parent: Issue, own?: string): string {
    const different = !!own && own !== parent.title;
    const edit = own !== undefined && !different;
    return '<div class="mi-ancestor' + (different ? ' meta' : '') + '">' +
      action("issue", (different ? "구조: " : "") + parent.title, undefined, parent.id, "lnk") +
      '<button type="button" class="ib" data-action="reveal" aria-label="구조에서 보기" title="구조에서 보기">' + icon("tree") + '</button>' +
      (edit ? '<button type="button" class="ib" data-action="edit-own" aria-label="직접 입력" title="직접 입력">' + icon("pen") + '</button>' : "") +
      '</div>';
  }

  function refreshHierarchy(): void {
    const value = issue && data.issues.get(issue.id);
    const path = host.querySelector<HTMLElement>("[data-parent-path]");
    const extra = host.querySelector<HTMLElement>(".mi-level-fields");
    if (!value || !path || !extra) return;
    const parents = ancestors({ nodes: data.issues, placement: placements ?? data.issues }, value.id);
    replaceDerived(path, parents.map(parent => action("issue", parent.title, undefined, parent.id, "lnk"))
      .join('<span>›</span>') || empty("최상위"));
    const inherited = ancestorLevels(levels, value, parents);
    for (const slot of host.querySelectorAll<HTMLElement>("[data-ancestor]")) {
      const name = slot.dataset.ancestor!;
      const parent = inherited.get(name);
      inherited.delete(name);
      const own = (fieldsByName.get(name) ?? []).map(field => fieldText(value.fields[field.key])).filter(Boolean);
      for (const input of slot.parentElement!.querySelectorAll<HTMLInputElement>("input[data-input]")) {
        const saved = fieldText(value.fields[input.dataset.input!]);
        if (input.defaultValue === saved || input === host.ownerDocument.activeElement || pendingFields.has(input)) continue;
        if (input.value === input.defaultValue) input.value = saved;
        input.defaultValue = saved;
      }
      for (const span of slot.parentElement!.querySelectorAll<HTMLElement>("[data-unlisted]")) {
        const field = fieldsByName.get(name)?.find(item => item.key === span.dataset.unlisted);
        if (!field) continue;
        const raw = value.fields[field.key];
        const saved = Array.isArray(raw) ? raw.map(String) : [fieldText(raw)];
        span.textContent = saved.filter(item => item && !field.options?.includes(item)).join(", ");
      }
      replaceDerived(slot, parent ? ancestorValue(parent, own.join(", ")) : "");
      slot.parentElement!.classList.toggle("mi-inherited", !!slot.querySelector("[data-action=edit-own]"));
    }
    replaceDerived(extra, [...inherited].map(([name,parent]) => prop(name, ancestorValue(parent))).join(""));
  }

  function renderIssue(value: Issue, journals: { date: string; text: string }[], notes: Note[]): void {
    const tree = buildTree(data.issues.values());
    const children = issueChildren(value.id, tree);
    const linked = links.get(value.step);
    fieldsByName.clear();
    for (const field of fields) {
      const group = fieldsByName.get(field.name);
      if (group) group.push(field);
      else fieldsByName.set(field.name, [field]);
    }
    const custom = [...fieldsByName].map(([name, group]) => prop(name,
      group.map(field => customControl(field, value.fields[field.key])).join("") +
      '<div data-ancestor="' + esc(name) + '"></div>')).join("");
    const lot = linked?.step.next_lot && value.status !== "done" ? dateLabel(linked.step.next_lot,ctx.today) : "";
    const detail = linked && [esc(linked.step.name), isStage(Number(linked.step.stage)) ? "셋업 " + esc(linked.step.stage) + "/6" : "",
      lot].filter(Boolean).join(" · ");
    const path = '<div class="mi-issue-path" aria-label="상위 경로">' +
      (hasBack() ? action("back", "돌아가기", "back", "", "lnk") : "") +
      '<div data-parent-path></div>' +
      '<span class="sp"></span><button type="button" class="ib" data-panel-open="more" aria-label="더 보기" aria-expanded="false" aria-haspopup="dialog">' +
      icon("more") + '</button><div popover="manual" role="dialog" aria-label="더 보기" data-panel-pop="more">' +
      tool("reveal", "구조에서 보기", "tree") + tool("source", "파일 원문", "code") + '<button type="button" class="btn" data-action="undo">' + icon("undo") +
      '되돌리기<kbd>Ctrl+Z</kbd></button>' + tool("trash", "원본 휴지통으로", "trash", "danger") + '</div></div>';
    const levelPicker = '<button type="button" class="mi-panel-level" data-panel-open="level" data-panel-align="start" aria-expanded="false" ' +
      'aria-haspopup="dialog" aria-keyshortcuts="L" title="수준 변경 (L)">' + levelContent(value) + '</button>' +
      '<div popover="manual" role="dialog" aria-label="수준" data-panel-pop="level"><div class="meta">수준</div>' +
      '<div class="mi-panel-choices">' + levels.map(item => chip(item.name, "level", item.key, item.key === value.level, levelIcon(item))).join("") + '</div></div>';
    const status = '<div class="seg mi-status-segment" role="group" aria-label="상태">' +
      (Object.keys(ISSUE_STATUS_LABELS) as Issue["status"][]).map(key =>
        chip(ISSUE_STATUS_LABELS[key], "status", key, key === value.status, ring(key,issueTone(data,value)))).join("") + '</div>';
    const props = status + dateRow("planned", value, ctx.today) + dateRow("due", value, ctx.today) +
      personRow("assignee", value) + personRow("requester", value) +
      fieldRow("우선순위", "priority", Object.entries(ISSUE_PRIORITY_LABELS), value.priority) +
      fieldRow("표시", "mark", [["star", "중요"], ["urgent", "긴급"]], value.mark) +
      prop("라벨", '<div class="mi-inspector-labels"><div data-inline-labels>' + labelsHtml(value) + '</div>' +
        '<button type="button" class="chip meta" data-action="open-label">+ 라벨</button>' +
        '<input type="text" aria-label="새 라벨" data-label-input hidden></div>') +
      (custom ? '<div class="mi-custom-fields">' + custom + '</div>' : "") +
      '<div class="mi-level-fields"></div>';
    const spacer = '<span class="sp"></span>';
    const stepCard = heading("제품 · Step", undefined, spacer +
      (value.step ? action("link-step", "바꾸기") + action("clear-step", "해제") : action("link-step", "연결…"))) +
      (linked ? '<button type="button" class="mi-link-card" data-action="step" data-value="' + esc(linked.step.id) + '">' +
        icon("box") + '<span><b>' + esc(linked.plan.productName + " " + linked.plan.plan + " · " + linked.step.code) +
        '</b><small>' + detail + '</small></span></button>' :
        empty(value.step ? value.step + " · 연결을 확인하세요." : "제품·Step 연결 없음"));
    const main = '<section data-section="memo">' + heading("메모") +
      '<div class="mi-inspector-memo" data-inspector-memo role="group" aria-label="이슈 메모" title="이슈 파일 본문"></div></section>' +
      '<section data-section="children">' + heading("하위 이슈", undefined,
        '<span class="n" data-inline-related-count>' + childCount(children) + '</span>' + spacer +
        '<button type="button" class="chip" data-action="child" title="새 하위 이슈를 만들고 그 이슈로 가기">' + icon("plus") + '하위 추가</button>') +
      '<div data-inline-related>' + childRows(children) + '</div>' +
      addRow("하위 이슈 만들기", { hint: "제목을 이어서 입력해 하위 이슈 만들기" }) + '</section>' +
      '<section data-section="journal">' + heading("일지", journals.length) + journalList(journals, true) + '</section>' +
      '<section data-section="notes">' + heading("노트", notes.length, spacer + action("issue-page", "페이지로 확장") +
        '<button type="button" class="chip" data-action="create-note" aria-label="노트 만들기">+ 노트</button>') + noteList(notes) + '</section>';
    display('<header class="mi-detail-head">' + path +
      '<textarea class="ititle" data-input="title" rows="1" aria-label="제목">' + esc(value.title) + '</textarea>' +
      '<div class="itop">' + levelPicker + '<span>·</span><span class="mono">' + esc(value.id) + '</span></div></header>' +
      '<div class="mi-issue-body"><div class="mi-issue-main">' + main + '</div>' +
      '<aside class="mi-issue-rail" aria-label="속성"><div class="mi-issue-props">' + props + '</div>' +
      '<div class="mi-issue-links">' + stepCard + '<div class="mi-board-locations" data-board-locations tabindex="-1">' +
      heading("보드") + '<div class="meta" role="status">보드 위치를 불러오는 중이에요.</div></div></div></aside></div>', true);
    host.querySelector("[data-inline-open]")!.insertAdjacentHTML("beforeend", '<kbd aria-hidden="true">N</kbd>');
    if (activeBoard === "default") refreshHierarchy();
    void updateBoardLocations();
  }

  function renderStep(value: StepRef, journals: { date: string; text: string }[], notes: Note[], imported: string): void {
    const { plan, step, group } = value;
    const foreign = !!plan.owner && plan.owner !== ctx.me;
    const stage = Number(step.stage);
    const risk = stepRisk({ kind: "mi", stage: isStage(stage) ? stage : null, next_lot: step.next_lot }, ctx.today);
    const lot = dateLabel(step.next_lot,ctx.today);
    const connected = [...data.issues.values()].filter(item => item.step === step.id);
    const stageOptions = Object.entries(STAGE_LABELS);
    const cell = (label: string, text: string, css = "") =>
      '<div><small>' + label + '</small><b class="' + css + '">' + esc(text || "—") + '</b></div>';
    const packLabel = plan.packVer ? "팩 v" + plan.packVer : "";
    display('<header class="mi-detail-head">' + top(step.id, icon("box") + "Step", foreign ? icon("lock") + '<span>' + esc(plan.owner + " 팩") + '</span>' : "", hasBack()) +
      '<div class="ititle">' + esc(step.code + " · " + step.name) + '</div></header><div class="meta mi-step-path">' +
      esc([plan.productName, plan.plan, group ? group.code + " " + group.name : ""].filter(Boolean).join(" › ")) + '</div>' +
      '<div class="stepper ' + risk + '" aria-label="셋업 단계">' + stageOptions.map(([key, label]) =>
        '<button type="button" class="' + (Number(key) <= stage ? "f" : "") + '" data-action="stage" data-value="' +
        key + '" aria-label="' + label + '" aria-pressed="' + (Number(key) === stage) + '" title="' + label + '"' +
        (foreign ? " disabled" : "") + '></button>').join("") + '</div><div class="steplb">' +
      stageOptions.map(([key, label]) => '<span class="' + (Number(key) === stage ? "on" : "") + '">' + label + '</span>').join("") +
      '</div><div class="kv">' + cell("방식", step.method) + cell("설비군 · 설비", [step.tool_group, step.tool].filter(Boolean).join(" · ")) +
      cell("PPID", step.ppid, "mono") + cell("담당", step.owner) + '<div><small>다음 Lot</small><b>' + lot + '</b></div>' +
      cell("셋업", isStage(stage) ? STAGE_LABELS[stage] + " (" + stage + "/6)" : "") + '</div><div class="hr"></div>' +
      heading("연결 이슈", undefined, '<span class="meta" data-inline-related-count>' + connected.length +
        '</span><span class="sp"></span>' + action("add-issue", "이 Step에 이슈", "plus")) +
      '<div data-inline-related>' + relatedRows(connected) + '</div>' + addRow("연결 이슈 추가") +
      heading("노트", notes.length, ctx.selection.note ?
        action("new-child", "새 하위 노트", "plus", ctx.selection.note) : "") + noteList(notes) +
      heading("일지 언급", journals.length) + journalList(journals) + heading("이력") +
      ((packLabel || imported) ? '<div class="irow">' + icon("clock") + '<span class="tt">' +
        esc([imported, packLabel, plan.owner].filter(Boolean).join(" · ")) + '</span></div>' : empty()) +
      '<div class="ifoot">' + tool("create-note", "노트 만들기", "file") + tool("table", "표에서 보기", "box", "ghost") +
      (!foreign ? tool("undo", "되돌리기", "undo", "ghost") : "") + '</div>');
  }

  function run(operation: () => Promise<void>, update = true): void {
    pending++;
    host.setAttribute("aria-busy", "true");
    operations = operations.then(async () => {
      await finishMemo();
      if (!active() && update) return;
      await operation();
      if (update && active()) await paint();
    }).catch(error => notifyError(ctx, error)).finally(() => {
      if (--pending === 0 && active()) host.removeAttribute("aria-busy");
    });
  }

  function patch(name: string, value: string, fromChip: boolean, edit?: IssueEdit): void {
    if (!issue) return;
    const target = issue;
    const field = fields.find(field => field.key === name);
    const level = levels.find(item => item.key === value);
    const queued = pending > 0;
    const toggleMark = name === "mark" && fromChip;
    run(async () => {
      // Resolve at the head of the queue, including a click back to the original value.
      const current = edit?.start ?? (queued || toggleMark ? data.issues.get(target.id) : target);
      if (!current || current.path !== target.path) throw new Error("이슈가 바뀌었어요. 상세를 다시 여세요.");
      let change: Partial<Issue>;
      if (field) {
        const existing = current.fields[name];
        const list = Array.isArray(existing) ? existing : [];
        try {
          const next = field.list && fromChip ? list.includes(value) ? list.filter(item => item !== value) : [...list, value]
            : fieldValue(field, value);
          change = { fields: { [name]: next } };
        } catch (error) { notifyError(ctx, error); return; }
      } else {
        if (!["title", "planned", "due", "requester", "assignee", "level", "status", "priority", "mark"].includes(name)) return;
        if (name === "title" && !value) { ctx.notify("이슈 제목을 입력하세요."); return; }
        if (name === "level" && !level) return;
        if (name === "status" && !Object.prototype.hasOwnProperty.call(ISSUE_STATUS_LABELS, value)) return;
        if (name === "priority" && !Object.prototype.hasOwnProperty.call(ISSUE_PRIORITY_LABELS, value)) return;
        if (name === "mark" && !["", "star", "urgent"].includes(value)) return;
        if (toggleMark && current.mark === value) value = "";
        if ((current[name as keyof Issue] ?? "") === value) return;
        change = { [name]: value };
      }
      if (!await (edit ?? new IssueEdit(ctx,current)).save(change,choose) || !active()) return;
      const labels: Record<string, string> = { status:"상태를", priority:"우선순위를", mark:"표시를",
        planned:"할 날을", due:"납기를", requester:"요청자를", assignee:"담당자를", level:"수준을", title:"제목을" };
      const choices: Record<string, Record<string,string>> = {
        status: ISSUE_STATUS_LABELS, priority: ISSUE_PRIORITY_LABELS, mark: ISSUE_MARK_LABELS
      };
      const choice = choices[name]?.[value];
      const result = !value ? "비웠어요" : choice ?
        choice + (["doing","high","normal","low","urgent"].includes(value) ? "으로" : "로") + " 바꿨어요" :
        "바꿨어요 · " + (name === "level" ? level?.name : value);
      offerUndo(stateRoot, ctx, target.id + " " + (field ? field.name + " 값을" : labels[name]) + " " + result);
    }, false);
  }

  function makeNote(): void {
    const current = issue;
    const related = current ? links.get(current.step) : step;
    if (!current && !related) return;
    if (current && openLinkedNote(ctx,current,host.ownerDocument)) return;
    const parents = current ? ancestors(buildTree(data.issues.values()), current.id) : [];
    const values = {
      ...Object.fromEntries(Object.entries(current?.fields ?? {}).map(([key, value]) => [key, String(value ?? "")])),
      issue: current?.id ?? "", level: current?.level ?? "", status: current?.status ?? "",
      requester: current?.requester ?? "", type: parents.find(parent => parent.level === "type")?.title ?? "",
      product: related?.plan.productName ?? "", plan: related?.plan.plan ?? "", step: related?.step.id ?? "",
    };
    const folder = noteFolder(noteRules, values);
    const initial = (current?.title || (related ? related.step.code + " " + related.step.name : "새 노트"))
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").replace(/[. ]+$/, "");
    const dialog = showDialog(host, "노트 만들기", '<label class="mi-dialog-label">제목<input name="title" required value="' +
      esc(initial) + '"></label><div class="meta mi-note-preview" data-note-preview></div>', async form => {
      const title = noteTitle(String(new FormData(form).get("title") ?? ""));
      await finishMemo();
      const id = current ? (await ctx.newNote(title, current.id, folder)).id : await createStepNote(data, title, folder, related!.step.id);
      ctx.open("note", id);
      ctx.refresh();
      if (active()) await paint();
    }, "생성");
    const input = dialog.querySelector<DetailInput>('input[name="title"]')!;
    const preview = dialog.querySelector<HTMLElement>("[data-note-preview]")!;
    const update = () => { preview.textContent = folder + "/" + (input.value.trim() || "제목") + ".md"; };
    input.addEventListener("input", update);
    update();
    input.select();
  }

  function changeStage(value: string): void {
    const current = step;
    if (!current || !isStage(Number(value)) || current.step.stage === value) return;
    run(async () => {
      const latest = data.plans.get(current.plan.id);
      if (!latest || latest.owner && latest.owner !== ctx.me) throw new Error("다른 담당자의 팩이에요. 변경을 요청하세요.");
      const rows = await data.steps(latest.id);
      if (!rows.some(row => row.id === current.step.id)) throw new Error("Step을 찾을 수 없어요. 제품 팩을 확인하세요.");
      await data.writeSteps(latest.id, rows.map(row => row.id === current.step.id ? { ...row, stage: value } : row), rows);
      ctx.notify("셋업 단계를 저장했어요.");
      ctx.refresh();
    });
  }

  host.addEventListener("click", event => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!button || button.closest("dialog")) return;
    const value = button.dataset.value ?? "";
    if (button.closest('[data-panel-pop="more"]')) host.querySelector<HTMLButtonElement>('[data-panel-open="more"]')!.click();
    if (button.dataset.field) {
      const input = button.closest(':is([data-panel-pop=assignee],[data-panel-pop=requester])')?.querySelector<HTMLInputElement>('input');
      patch(button.dataset.field, value, true, input ? edits.get(input)?.edit : undefined);
      return;
    }
    switch (button.dataset.action) {
      case "edit-own": {
        const cell = button.closest<HTMLElement>(".v")!;
        cell.classList.add("mi-edit-own");
        cell.querySelector<HTMLElement>("input, [data-field]")?.focus();
        break;
      }
      case "reveal": {
        const id = issue?.id;
        if (id) run(async () => ctx.open("structure", "reveal:" + id), false);
        break;
      }
      case "source": if (issue) ctx.source(issue.path); break;
      case "back": historyDepth.set(stateRoot, Math.max(0, (historyDepth.get(stateRoot) ?? 0) - 1)); ctx.action("back"); break;
      case "issue": jump({ issue: value }); break;
      case "open-label": {
        const input = host.querySelector<DetailInput>("[data-label-input]")!;
        button.hidden = true;
        input.hidden = false;
        input.focus();
        break;
      }
      case "remove-label": changeLabel(value); break;
      case "board-location": {
        const id = issue?.id;
        if (id && value) run(async () => ctx.open("structure", "board:" + value + ":" + id), false);
        break;
      }
      case "journal": if (isDateKey(value)) ctx.open(value === ctx.today ? "today" : "day", value); break;
      case "note": ctx.open("note", value); break;
      case "step": { const selected = links.get(value); if (selected) jump({ step: value, plan: selected.plan.id }); break; }
      case "link-step": {
        const id = issue?.id;
        if (id) run(async () => ctx.action("palette", "S-"), false);
        break;
      }
      case "clear-step": {
        const id = issue?.id;
        if (id && issue) {
          const edit = new IssueEdit(ctx,issue);
          run(async () => { await edit.save({step:""},choose); ctx.refresh(); });
        }
        break;
      }
      case "stage": changeStage(value); break;
      case "table": if (step) { ctx.open("plan", step.plan.id); ctx.select({ step: step.step.id, plan: step.plan.id }); } break;
      case "new-child": {
        const note = data.notes.get(value);
        if (note) run(() => newChild(ctx, nodePath(note.path)));
        break;
      }
      case "issue-page": if (issue) showIssuePage(ctx, issue, false, host.ownerDocument); break;
      case "create-note": makeNote(); break;
      case "undo": {
        const path = issue?.path ?? stepFile;
        if (path) run(async () => { await data.undo(path); ctx.refresh(); });
        break;
      }
      case "child": {
        const parent = issue;
        if (parent) run(async () => {
          const child = await ctx.createIssue({ title: "새 이슈", parent: parent.id, level: childLevel(levels, parent) });
          newChildEdit.set(data, child);
          ctx.open("structure", "board:default:" + child.id);
          jump({ issue: child.id });
        }, false);
        break;
      }
      case "add-issue": {
        const linked = step;
        if (linked) run(async () => {
          const newIssue = await ctx.createIssue({ title: linked.step.code + " " + linked.step.name, step: linked.step.id, level: childLevel(levels) });
          jump({ issue: newIssue.id });
        }, false);
        break;
      }
      case "trash": {
        const selected = issue?.id;
        if (!selected) break;
        const affected = branchIds(buildTree(data.issues.values()), [selected]);
        const count = affected.length;
        // An earlier change may redraw or replace the detail while this is open.
        showDialog(host.closest<HTMLElement>(".mi-root") ?? host, "이슈 휴지통", '<p>하위 이슈를 포함해 ' + count +
          '개를 휴지통으로 옮겨요. 해당 이슈는 모든 보드와 오늘 할 일에서 사라져요. 일지 글은 남아요.</p>',
          async () => {
            await finishEdits();
            cleanEditor?.();
            cleanEditor = undefined;
            editor = undefined;
            await trashBranch(data, [selected], affected);
            ctx.refresh();
            offerUndo(undoHost, ctx, "휴지통으로 옮겼어요.");
          }, "휴지통");
        break;
      }
    }
  }, options);
  host.addEventListener("input", event => {
    const input = event.target as DetailInput;
    if (!issue || !input.dataset.input || (event as InputEvent).isComposing) return;
    if (input.value === edits.get(input)?.value && input.dataset.input !== 'title') clearPending(input);
    else if (!pendingFields.has(input) && data.drafts) pendingFields.set(input,data.drafts.pendingField(issue.path));
    if (input.dataset.input !== 'title') return;
    if (/[\r\n]/.test(input.value)) {
      ctx.notify("이슈 제목은 한 줄로 저장해요. 줄바꿈을 공백으로 바꿨어요.");
      const caret = input.selectionStart;
      input.value = input.value.replace(/[\r\n]/g, " ");
      input.setSelectionRange(caret, caret);
    }
    const text = input.value.trim();
    queueTitle(input);
    clearTimeout(titleTimer);
    if (text) titleTimer = setTimeout(saveTitle, 300);
  }, options);
  host.addEventListener("change", event => {
    const input = event.target as DetailInput;
    if (input.dataset.input !== 'title') clearPending(input);
    if (input.type === "date" || cancelled.has(input)) return;
    if (input.validity.badInput) { unfinished(input); return; }
    const name = input.dataset.input;
    if (name === "title" && issue) {
      if (!input.value.trim()) {
        ctx.notify("이슈 제목을 입력하세요.");
        input.value = issue.title;
        clearPending(input);
      }
      queueTitle(input);
      saveTitle();
    } else if (name) patch(name, input.value.trim(), false, edits.get(input)?.edit);
  }, options);
  host.addEventListener("keydown", event => {
    if (event.isComposing || event.keyCode === 229 || (event.target as HTMLElement).closest("dialog")) return;
    const input = event.target as DetailInput;
    if (input.hasAttribute("data-label-input") && (event.key === "Enter" || event.key === "Escape")) {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Enter") changeLabel();
      else closeLabel(input, true);
      return;
    }
    if (input.dataset.input && event.key === "Enter") {
      event.preventDefault();
      if (stateRoot.classList.contains("mi-peek")) stateRoot.focus({ preventScroll: true });
      else input.blur();
    }
  }, options);
  host.addEventListener("focusout", event => {
    const input = event.target as DetailInput;
    if (!event.relatedTarget && input.matches("[data-inspector-memo] .le")) {
      // The editor blurs on Escape after dismissing its own tools and selections.
      queueMicrotask(() => {
        if (active() && host.ownerDocument.activeElement === host.ownerDocument.body)
          stateRoot.focus({ preventScroll: true });
      });
    }
    if (input.matches("[data-label-input]") && !input.value.trim() && !input.hidden && !pending) closeLabel(input);
  }, options);
  host.ownerDocument.addEventListener(boardsChanged, event => {
    // The board selection is persisted asynchronously after the switch.
    activeBoard = (event as CustomEvent<{id: string}>).detail?.id ?? data.state<BoardSelection>("structureBoards", {}).lastBoardId ?? "default";
    void updateBoardLocations();
  }, options);
  // Keep the active memo editor mounted while another view updates the linked issue.
  const unsubscribe = data.subscribe(path => {
    clearMissingIssue();
    if (failedRead && active() && ctx.selection.issue === failedRead.id) {
      const latest = data.issues.get(failedRead.id);
      if (latest && latest.path !== failedRead.path) {
        void paint().catch(error => notifyError(ctx, error));
        return;
      }
    }
    if (path === DEFINITIONS_PATH) {
      const request = ++definitionRequest;
      void readDefinitions(data).then(({value}) => {
        if (!active() || request !== definitionRequest) return;
        levels = levelList(value.levels, ctx.levels());
        refreshHierarchy();
      }).catch(error => notifyError(ctx, error));
    }
    if (path.startsWith("MI/.mi/boards/")) void updateBoardLocations();
    if (!path || path.startsWith("MI/이슈/")) refreshInline();
    const missingStep = issue?.step && !links.has(issue.step) && path.startsWith("MI/제품/");
    if ((!path || missingStep) && !pending && !titleDraft && !host.hasAttribute("data-inline-held") &&
        !host.contains(host.ownerDocument.activeElement)) {
      void paint().catch(error => notifyError(ctx, error));
      return;
    }
    if (!issue || path !== issue.path) return;
    const latest = data.issues.get(issue.id);
    if (!latest) return;
    const title = host.querySelector<DetailInput>('[data-input="title"]');
    if (title && title !== host.ownerDocument.activeElement && !titleDraft && title.value === issue.title) title.value = latest.title;
    for (const name of ["planned", "due", "requester", "assignee"] as const) {
      if (latest[name] === issue[name] && (name !== "due" || latest.status === issue.status)) continue;
      const row = host.querySelector('[data-panel-open="' + name + '"]')?.closest(".mi-panel-row");
      if (row && !row.querySelector(":popover-open")) {
        const restore = row.contains(host.ownerDocument.activeElement);
        const section = row.parentElement!;
        row.outerHTML = name === "assignee" || name === "requester" ? personRow(name,latest) : dateRow(name, latest, ctx.today);
        bindIcons(section);
        if (restore) stateRoot.focus({preventScroll:true});
      }
    }
    if (latest.level !== issue.level) {
      const level = levels.find(item => item.key === latest.level);
      const button = host.querySelector<HTMLElement>("[data-panel-open=level]");
      if (button) { button.innerHTML = levelContent(latest); bindIcons(button); }
    }
    for (const chip of host.querySelectorAll<HTMLElement>("button[data-field]")) {
      const name = chip.dataset.field!;
      const value = fields.some(field => field.key === name)
        ? latest.fields[name] : latest[name as keyof Issue];
      const selected = Array.isArray(value) ? value.includes(chip.dataset.value) : String(value ?? "") === chip.dataset.value;
      chip.setAttribute("aria-pressed", String(selected));
      chip.classList.toggle("on", selected);
    }
    issue = latest;
  });
  display('<div class="iempty" role="status">상세를 불러오는 중이에요.</div>');
  void paint().catch(error => {
    if (!active()) return;
    display('<div class="iempty" role="alert">' + esc(error instanceof Error ? error.message : "상세를 불러오지 못했어요.") + '</div>');
  });
  /** A field saves when it loses the keyboard. Quitting and a page change take it away without that. */
  const takeField = () => {
    const input = host.ownerDocument.activeElement;
    if (input && host.contains(input) && input.matches('[data-input]')) (input as HTMLElement).blur();
    const label = host.querySelector<DetailInput>('[data-label-input]');
    if (label && !label.hidden && label.value.trim()) changeLabel();
  };
  const leave = async () => { takeField(); await finishEdits(); };
  unopenedInput.add(leave);
  return () => {
    unopenedInput.delete(leave);
    takeField();
    unsubscribe();
    controller.abort();
    saveTitle();
    cleanEditor?.();
    host.classList.remove("mi-native-inspector", "mi-issue-mode");
    pane?.removeAttribute("data-native-inspector");
    host.removeAttribute("aria-busy");
    for (const dialog of Array.from(host.querySelectorAll<HTMLDialogElement>("dialog.mi-structure-dialog"))) dialog.close();
  };
};

