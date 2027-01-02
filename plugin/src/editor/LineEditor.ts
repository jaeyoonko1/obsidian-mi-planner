import { reportFolder } from '../core/weekReport';
import { drawIcons } from '../util/dom';
import { hideWithMotion, openWithMotion } from '../ui/motion';
import { findShortcut } from './findBar';
import { editorsFor, lineEditors, registerFindEditor, stale, type FindEditor } from './findDocuments';
import { Menu, Scope, type App } from 'obsidian';
import { command, showMenu } from '../ui/menu';
import { IssueEdit, afterActions, commitJournal, type NoteDay } from '../actions';
import type { Context } from '../contract';
import { prepareChildIssues } from '../data/noteIssue';
import type { IssueChoice } from '../core/noteIssue';
import { pickerFoot, pickerRows } from '../views/issuePicker';
import { issueSlash, nextIssueId, slashFields } from './lineEditor/issueSlash';
import { journalPath, newJournal, splitDocument } from '../core/journal/link';
import { addDays } from '../core/dates';
import { issueTone, loadTones } from '../ui/tones';
import { isPresentation } from '../core/noteTree';
import { escapePlain, plainText, serializeInline, sliceInline, styledChars, emptyStyle } from '../core/markdown/inline';
import { adoptTaskLink, lineIssue, parseLine } from '../core/markdown/lines';
import { codeBody, replaceCode } from '../core/markdown/fence';
import { escapeHtml } from '../core/markdown/sanitize';
import { makeRow, physicalIndex, readDocument, rowSeparator, rowSource, serializedRow, writeDocument, type EditableRow, type Row } from '../core/markdown/serialize';
import { excelEditor } from './excelEditor';
import { pageEditorMenu, pageLinkDialog } from './pageEditorMenu';
import { bindFileDrop, bindPageGestures } from './pageGestures';
import { createNoteToc } from './noteToc';
import { headingsOf, slashMatches, slashQuery, tocSource, type SlashCommand, type SlashId } from '../core/tocSlash';
import { carryFolds, prepareFoldEdit, reconcileFolds, revealRows, visibleRange, type FoldEdit } from './lineEditor/folds';
import { foldPlan, restoredFolds, saveFolds } from './fold';
import { formatText, tools } from './format';
import type { Style } from '../core/markdown/inline';
import { linkAddress, pageBlock, pageLink, pageStyle } from './pageFormat';
import { editorPreferences, mountRibbon, type JournalRibbon } from './ribbon';
import { addColumns, childPage, linkStep } from './ribbonInsert';
import { undoToast } from '../ui/undoToast';
import { resizeEmbed } from '../core/markdown/image';
import { tablePictures } from './lineEditor/imageMarkup';
import { attachClipboardImage, moveImageRow, parseImage, removeImageRow,
  writeImageClipboard } from './images';
import { caret, editable, insertMathBlock, keyAction, removeSelection, bindEditorScope, routePaletteKey, runStructural, samePoint, visibleLength,
  type EditorSelection } from './keys';
import { completeLink, completionQuery, followLink, linkCandidates, previewLink, type LinkCandidate } from './links';
import { attachNoteFiles, clipboardImage, clipboardMarkdown, noteFiles, tableClipboardSource, tableSelectionHtml } from './paste';
import { offerPpt, registerPptTarget } from './pptDrop';
import { conflictFeedback, editorFailure } from './conflictNotice';
import { closedSave, closingSave, EditorSave, recoverEditorDraft, type EditorData, type SaveStatus } from './save';
import { atVisualEdge, caretRange, caretRect, clearCaret, collapseAt, domPoint, fieldBounds, followRows, hasCaret, moveSelection,
  placeSelection as placeDomSelection, pointerSelection, readSelection, rowText, selectAll, selectField, textRange, withFocus } from './selection';
import { button, completionMarkup, editorMarkup } from './lineEditor/markup';
import { changeJournalRows, journalFileMessage, noteTask, promoteButton, promoteRows, promotionTargets, renderEditorRows, richText,
  taskMarker, withIssueLinks, type JournalRowAction } from './lineEditor/rows';
import { registerStart } from './newNoteFocus';
export { focusStart } from './newNoteFocus';
import { TypingHistory, closeMarkup } from './lineEditor/typing';
import { centerInTall, followCaret } from './lineEditor/caret';
import { bindBulletDrag } from './lineEditor/bulletDrag';
import { editorMath } from './lineEditor/math';
import { chooseIssueValue } from '../views/issueConflict';
import { historyNotice } from '../ui/notice';
import { inputWaiting, lateWrite } from './lineEditor/journalInput';
import { boundaryPlace, notePlace, type InputPlace } from './lineEditor/inputPlace';
import type { MountPreview } from './lineEditor/inputPreview';
import { keepScroll, pageCommand } from './givenCaret';
import { rememberDetached, restoreDetached } from './lineEditor/detached';

let popupSequence = 0;
// History outlives an editor mount. Resolve the visible day again on each replay.
function visibleJournal(doc: Document, date: string, issues: string[] = []) {
  const visible = (el: HTMLElement) => !el.closest('.mi-ghost') && el.getClientRects().length > 0;
  return (ids = issues) => {
    if ([...doc.querySelectorAll<HTMLElement>(`.jr-day[data-day="${date}"], [data-day-panel="${date}"]`)].some(visible)) return true;
    if (!ids.length) return false;
    const listed = new Set([...doc.querySelectorAll<HTMLElement>('#tl2 [data-iss], .today-task[data-iss]')]
      .filter(visible).map(row=>row.dataset.iss));
    return ids.every(id=>listed.has(id));
  };
}

const journalDate = /^MI\/일지\/\d{4}\/(\d{4}-\d{2}-\d{2})\.md$/;
interface ImageSelection { valid(): boolean; remove(): void; copy(cut: boolean): void; clear(): void }
const selectedImages = new WeakMap<Context, ImageSelection>();
const bookmarks = new WeakMap<HTMLElement, () => (() => void) | undefined>();
const noteCarets = new WeakMap<Document,Map<string,{column:number;index:number;offset:number}>>();
const resume = new WeakMap<HTMLElement,{start:(event?:KeyboardEvent | string)=>boolean; preview:MountPreview}>();

function resumeColumn(host:HTMLElement,path:string) {
  const columns = host.querySelectorAll<HTMLElement>('.le');
  const column = noteCarets.get(host.ownerDocument)?.get(path)?.column ?? columns.length-1;
  return resume.get(columns[column] ?? columns[columns.length-1]);
}

export function previewNote(host:HTMLElement,path:string,node:HTMLElement) {
  return resumeColumn(host,path)?.preview(node);
}

/** Puts the caret where this note was last written, or at its end. A key or text given with it is then applied there. */
export function resumeNote(host:HTMLElement,path:string,event?:KeyboardEvent | string) {
  return resumeColumn(host,path)?.start(event) ?? false;
}

export function editorBookmark(root: HTMLElement): (() => void) | undefined {
  return bookmarks.get(root)?.();
}

export function selectedImageAction(ctx: Context): (() => void) | undefined {
  const selected = selectedImages.get(ctx);
  return selected?.valid() ? selected.remove : undefined;
}

// Resolve a dragged DOM row against the live model after the column flush.
const columnMoves = new WeakMap<HTMLElement,(row?: Element)=>number | undefined>();
export function columnLine(host: HTMLElement, row?: Element) {
  return columnMoves.get(host)?.(row);
}

const mountedFlushes = new WeakMap<HTMLElement, () => Promise<boolean>>();
const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const graphemes = new (Intl as typeof Intl & {
  Segmenter: new (locale: string, options: { granularity: 'grapheme' }) => {
    segment(text: string): { containing(index: number): { index: number; segment: string } | undefined };
  };
}).Segmenter('ko', { granularity: 'grapheme' });

export async function flushEditor(host: HTMLElement): Promise<boolean> {
  return await mountedFlushes.get(host)?.() ?? true;
}

export async function mountEditor(host: HTMLElement, ctx: Context, path: string, owner:Context = ctx,
  noteToc?: ReturnType<typeof createNoteToc>, journalRibbon?: JournalRibbon,
  columnMenu?: (menu: Menu) => void): Promise<() => void> {
  await closedSave(ctx.data, path);
  const late = lateWrite(path);
  if (late) await late;
  const initial = await ctx.data.read(path);
  const document = host.ownerDocument;
  const view = document.defaultView!;
  const date = journalDate.exec(path)?.[1];
  const initialText = date ? newJournal(date) : '';
  const editorData: EditorData = ctx.data;
  const recovery = recoverEditorDraft(editorData, path);
  let model = readDocument(recovery.draft?.text ?? initial ?? initialText, !!editorData.columnInput);
  const unlinkNotices = new Map<string,()=>void>();
  function dismissUnlink(id:string) {
    unlinkNotices.get(id)?.();
    unlinkNotices.delete(id);
  }
  let detached = date ? restoreDetached(ctx.data,path,model.rows) : new Map<EditableRow,string>();
  let folds = restoredFolds(ctx, path, model.rows);
  let shown = foldPlan(model.rows, folds);
  const hiddenIds = new Set<number>();
  let foldKeysDirty = false;
  let raw = false;
  let busy = false;
  let closed = false;
  let retiring = false;
  let formatEnabled = ctx.data.state('editor-paste-format', true);
  let savingFormat = 0;
  let shortcuts = ctx.data.state('shortcuts', true);
  let composition: EditorSelection | null = null;
  let composing = false;
  let composingRelease = false;
  let composed = '';
  let quiet = false;
  let lastSelection: EditorSelection | null = null;
  let markedLine: HTMLElement | null = null;
  let plainRow = -1;
  let typingStyle: { row: EditableRow; offset: number; style: Style } | undefined;
  let completion: { start: number; end: number; index: number; entries: (LinkCandidate | SlashCommand | IssueChoice)[];
    active: number; picker?: {day:NoteDay; nextId:string} } | null = null;
  let dismissed: {row:number; start:number} | undefined;
  let makingIssue = false;
  let hoverTimer: ReturnType<typeof setTimeout> | undefined;
  let slowSaveTimer: ReturnType<typeof setTimeout> | undefined;
  let lastStatus: SaveStatus | undefined;
  let rowBytes: string[] | undefined;
  let imageSequence = Promise.resolve();
  let selectedImage: ImageSelection | undefined;
  let cancelImageDrag: (() => void) | undefined;
  let deletingImage = false;
  let copyingImage = false;
  let imageKey = '';
  const abort = new AbortController();
  const bind = { signal: abort.signal };
  const shell = document.createElement('div');
  shell.className = 'mi-editor';
  ctx.mountOffice?.(shell, path, abort.signal);
  const instance = ++popupSequence;
  shell.innerHTML = editorMarkup(instance);
  host.replaceChildren(shell);
  const root = shell.querySelector<HTMLElement>('.le')!;
  const source = shell.querySelector<HTMLElement>('.raw')!;
  const status = shell.querySelector<HTMLElement>('.le-status')!;
  const conflict = shell.querySelector<HTMLElement>('.le-conflict')!;
  const compare = shell.querySelector<HTMLElement>('.le-compare')!;
  const toolbar = shell.querySelector<HTMLElement>('.ftb')!;
  const popup = shell.querySelector<HTMLElement>('.le-link-popup')!;
  const choices = shell.querySelector<HTMLElement>('.le-link-complete')!;
  choices.id = 'mi-complete-' + instance;
  choices.popover = 'manual';
  Object.assign(choices.style, { margin: '0', inset: 'auto', border: 'none', color: 'inherit' });
  let slashHighlight: Highlight | undefined;
  function clearSlashHighlight() {
    if (slashHighlight && view.CSS.highlights.get('mi-slash-query') === slashHighlight) {
      view.CSS.highlights.delete('mi-slash-query');
    }
    slashHighlight = undefined;
  }
  abort.signal.addEventListener('abort',clearSlashHighlight,{once:true});
  const usage = owner.commandUsage;
  const mode = host.parentElement?.querySelector('.seg:has([data-editor="raw"])');
  const editButton = mode?.querySelector('[data-editor="edit"]');
  const rawButton = mode?.querySelector('[data-editor="raw"]');
  editButton?.setAttribute('aria-pressed', 'true');
  rawButton?.setAttribute('aria-pressed', 'false');
  const blankButton = button('first', '눌러서 쓰기', ' class="le-ph"');

  function notify(error: unknown, fallback: string): void {
    ctx.notify((date ? journalFileMessage(error) : undefined) ?? (error instanceof Error ? error.message : fallback));
  }

  function updateStatus(state: SaveStatus): void {
    if (retiring) return;
    if (state === 'saved' && foldKeysDirty) persistFolds();
    if (lastStatus === state && (state === 'pending' || state === 'saving')) return;
    lastStatus = state;
    clearTimeout(slowSaveTimer);
    status.hidden = state !== 'failed';
    status.innerHTML = state === 'failed' ? '저장 못 함 · ' + button('retry', '다시 시도', ' class="btn ghost"') : '';
    if (state === 'saving') slowSaveTimer = setTimeout(() => {
      save.protectDraft();
      status.textContent = '저장 중…';
      status.hidden = false;
    }, 1000);
    // A recovered draft reports its conflict while `save` is still being built.
    if (state === 'conflict' && conflict.hidden) queueMicrotask(()=>{ shownOutside = save.outside; });
    conflict.hidden = state !== 'conflict';
    if (conflict.hidden) compare.hidden = true;
    else conflict.innerHTML = '<span>다른 곳에서 바뀌었어요.</span>' +
      button('compare', '비교', ' class="btn"') + button('mine', '내 글로 저장', ' class="btn"') +
      button('outside', '바깥 글 쓰기', ' class="btn"') + button('both', '둘 다 남기기', ' class="btn"');
    if (!conflict.hidden && !compare.hidden) queueMicrotask(showVersions);
  }

  // The outside text the user last had in front of them. Newer text must be seen before it is replaced.
  let shownOutside: string | null = null;
  function showVersions() {
    if (closed || save.state !== 'conflict') return;
    shownOutside = save.outside;
    compare.hidden = false;
    compare.innerHTML = '<section><h3>내 편집</h3><pre>' + escapeHtml(save.draft ?? '') +
      '</pre></section><section><h3>바깥 변경</h3><pre>' + escapeHtml(save.outside ?? '파일이 없어요.') + '</pre></section>';
  }

  const typing = new TypingHistory();
  function applyFile(text: string | null): void {
    const restored = typing.restore(writeDocument(model), text);
    const here = restored ? null : currentSelection() ?? lastSelection;
    const before = model.rows.map(rowSource);
    rowBytes = undefined;
    model = readDocument(text ?? initialText, !!editorData.columnInput);
    if (date) {
      detached = restoreDetached(ctx.data,path,model.rows);
      for (const id of unlinkNotices.keys()) dismissUnlink(id);
    }
    const after = model.rows.map(rowSource);
    const selection = restored ?? (here && followRows(here,before,after));
    if (folds.size) {
      folds = carryFolds(before,shown,model.rows,after,restored);
      if (selection && folds.size) {
        const next = foldPlan(model.rows,folds);
        revealRows(model.rows,next,folds,selection.start.index,selection.end.index);
      }
      persistFolds();
    }
    if (raw) {
      source.textContent = writeDocument(model);
      draw();
    } else {
      if (restored && restored.end.index === model.rows.length) model.rows.push(makeRow());
      // A background replay must not reclaim focus from a dialog or another pane.
      const owned = root.contains(root.ownerDocument.activeElement);
      if (owned && root.ownerDocument.activeElement !== root) root.focus({preventScroll:true});
      draw(owned ? selection ?? undefined : undefined);
      if (selection) lastSelection = visibleRange(model.rows,shown,selection);
      // The line may have moved while a panel has the focus.
      if (behind && !owned) behind = selection && lastSelection || undefined;
      if (!selection) recoverCaret();
    }
  }

  const save = new EditorSave({
    initial, draft: recovery.draft, read: () => ctx.data.read(path),
    commit: async (before,after,replay,typingGroup) => {
      if (!date) return editorData.commit('노트 편집', [{ path, expected: before, text: after }],
        replay ?? (typingGroup ? {typingGroup} : undefined));
      const written = await commitJournal(ctx,path,before,after,'edit',typingGroup);
      if (detached.size && writeDocument(model) === after) {
        try { await rememberDetached(ctx.data,path,model.rows,detached); }
        catch (error) { notify(error,'연결 정보를 저장하지 못했어요. 이슈 번호를 확인하세요.'); }
      }
      return written;
    },
    apply: applyFile, status: updateStatus, recover: recovery.update,
  });
  let promotions = Promise.resolve();
  const pendingTasks = new Set<EditableRow>();
  // Replay can itself enqueue another edit or promotion. Wait for a stable set of tails.
  async function drainEdits() {
    for (;;) {
      const replay = replayQueue, images = imageSequence, tasks = promotions;
      await Promise.all([replay,images,tasks]);
      if (replay === replayQueue && images === imageSequence && tasks === promotions) return;
    }
  }
  const flush = async () => {
    await drainEdits();
    return save.flush();
  };
  mountedFlushes.set(host, flush);
  function refreshTasks() {
    if (closed) return;
    for (const chip of root.querySelectorAll<HTMLElement>('.tchip[data-issue]')) {
      const issue = ctx.data.issues.get(chip.dataset.issue!);
      const marker = chip.parentElement?.querySelector('.le-m');
      if (!issue || !marker) continue;
      const tone = issueTone(ctx.data,issue);
      const ring = marker.querySelector<HTMLElement>('.mi-ring');
      if (ring?.dataset.status !== issue.status || ring.dataset.tone !== String(tone)) {
        marker.innerHTML = taskMarker(issue,tone);
        marker.classList.toggle('le-done',issue.status === 'done');
      }
    }
  }
  function refreshTones() {
    void loadTones(ctx.data).then(refreshTasks,error => notify(error,'제품 색을 불러오지 못했어요. 일지를 다시 여세요.'));
  }
  const unsubscribe = ctx.data.subscribe(changed => {
    const next = editorData.columnPath?.();
    if (next && path !== next) {
      const saved = noteCarets.get(document);
      const point = saved?.get(path);
      if (point) { saved!.delete(path); saved!.set(next,point); }
      path = next;
      if (folds.size) persistFolds();
    }
    if (changed === path && !busy && !composing) void save.changedOutside();
    if (!date) return;
    if (!changed || changed.startsWith('MI/제품/') || changed.endsWith('.steps.tsv')) refreshTones();
    else if (changed.startsWith('MI/이슈/')) refreshTasks();
  });

  function enabled(): boolean { return !busy && !closed && !raw; }

  const math = editorMath(root, () => model, abort.signal, () => enabled() && !composing && !composingRelease, ctx,()=>path);

  const excel = excelEditor(shell, root, {
    tablePictures:text=>tablePictures(ctx,path,text),
    model: () => model, enabled, history, notify: message => ctx.notify(message),
    canRefresh: () => !save.dirty && save.state === 'saved',
    preview: (row,src) => save.compose(src && writeDocument({...model,
      rows:model.rows.map(item => item === row ? {...row,src} : item)})),
    changed: replay => {
      rowBytes = undefined;
      save.edit(writeDocument(model), replay);
    },
    redraw: () => {
      const at = root.ownerDocument.activeElement === root ? currentSelection() ?? lastSelection : null;
      changed(at ?? undefined);
    },
    leave: (index,direction) => {
      root.focus({preventScroll:true});
      const row = model.rows[index];
      if (editable(row) && !shown[index]?.hidden) {
        place(caret(index,direction===-1 ? visibleLength(row) : 0));
        revealCaret();
      } else if (direction) showEdge(direction===-1 ? index+1 : index);
    },
  }, abort.signal);
  excel.add.addEventListener('mousedown', event => event.preventDefault(), bind);
  excel.add.addEventListener('click', event => {
    const cmd = dndFix(event)?.closest<HTMLElement>('[data-xl]')?.dataset.xl;
    const selection = currentSelection();
    if (cmd && enabled() && !composing && selection && allowEdit(selection,'structure')) excel.create(selection.end.index, cmd === 'plain');
  }, bind);

  const note = path.startsWith('MI/노트/');
  const report = path.startsWith(reportFolder+'/');
  const toc = noteToc ?? (note ? createNoteToc(root,owner,abort.signal) : undefined);
  const updateGestures = note ? bindPageGestures(root, abort.signal,
    () => ({ rows: model.rows, sections: shown, folds }), () => enabled() && !composing, selection => {
      redrawFolds(currentSelection() ?? lastSelection ?? selection);
    }) : undefined;
  bindFileDrop(root,abort.signal,()=>model.rows,()=>enabled() && !composing && !composingRelease,
    ()=>ctx.officeEnabled !== false,note,(files,selection) => {
      selectedImage?.clear();
      if (files.some(file=>isPresentation(file.name))) {
        void offerPpt(root,owner,selection,files).catch(error=>notify(error,'파일을 읽지 못했어요. 파일 위치를 확인하세요.'));
        return;
      }
      const at = selection?.end;
      const anchor = at && model.rows[at.index];
      imageSequence = imageSequence.then(async () => {
        const md = await attachNoteFiles(ctx.data,files,{decks:[]});
        const index = anchor ? model.rows.indexOf(anchor) : -1;
        if (index >= 0 && editable(anchor)) insertMarkdown(caret(index,visibleLength(anchor)),md,true);
        else if (anchor && index < 0) throw Error('파일을 복사했지만 본문이 바뀌었어요. 첨부 폴더에서 다시 넣으세요.');
        else insertAfterBlock(index,md);
      }).catch(error => notify(error,'파일을 넣지 못했어요. 첨부 폴더와 파일 권한을 확인하세요.'));
    },text=>ctx.notify(text));

  function insertAfterBlock(index:number,md:string) {
    const lines = md.split('\n').map(text=>makeRow({text},model.eol));
    const target = index+1;
    model.rows.splice(target,0,...lines);
    const next = target+lines.length;
    if (!model.rows[next]) model.rows.push(makeRow());
    changed(editable(model.rows[next]) ? caret(next) : undefined);
  }

  function jumpToHeading(id: number) {
    if (!enabled() || composing || composingRelease) return;
    const index = model.rows.findIndex(row => row.id === id);
    if (index < 0) return;
    if (revealRows(model.rows,shown,folds,index)) redrawFolds(caret(index));
    root.focus({preventScroll:true});
    place(caret(index));
  }

  let outlineFrame = 0;
  function scheduleOutline() {
    if (toc && !retiring && !outlineFrame) outlineFrame = view.requestAnimationFrame(()=>{
      outlineFrame = view.requestAnimationFrame(()=>{
        outlineFrame = 0;
        if (!closed) updateOutline();
      });
    });
  }

  function updateOutline() {
    if (outlineFrame) view.cancelAnimationFrame(outlineFrame);
    outlineFrame = 0;
    if (!retiring) toc?.update(root,headingsOf(model.rows),jumpToHeading);
  }

  /** Where the caret was when something without text of its own took the focus. */
  let behind: EditorSelection | undefined;
  function place(range: EditorSelection) {
    behind = undefined;
    lastSelection = visibleRange(model.rows,shown,range);
    // A drawn formula hides its source, and a caret inside a hidden element cannot take text.
    if (!quiet && root.ownerDocument.activeElement === root) math.sync(lastSelection);
    if (!quiet) placeDomSelection(root,model.rows,lastSelection);
  }

  function persistFolds() {
    foldKeysDirty = false;
    void saveFolds(ctx,path,model.rows,folds).catch(error=>notify(error,'접힘을 저장하지 못했어요.'));
  }

  function redrawFolds(selection?: EditorSelection | null) {
    draw(selection ?? undefined);
    persistFolds();
  }

  function allowEdit(range: EditorSelection, edit: FoldEdit = 'range', destination?: number) {
    const decision = prepareFoldEdit(model.rows,shown,folds,range,edit,destination);
    if (decision === 'allow') return true;
    if (decision === 'split') { persistFolds(); return true; }
    redrawFolds(range);
    ctx.notify('접힌 줄을 펼쳤어요. 확인하고 다시 시도하세요.');
    return false;
  }

  if (editorData.columnInput) columnMoves.set(host,row=>{
    if (!enabled() || composing || composingRelease || row && !root.contains(row)) return;
    const index = row ? currentRowAction(row) : model.rows.length;
    if (index < 0) return;
    const at = Math.min(index,model.rows.length-1);
    if (at >= 0 && !allowEdit(caret(at),'structure')) return;
    return index;
  });

  function draw(selection?: EditorSelection, edited = false): void {
    clearEdge();
    if (completion) hideCompletion();
    selectedImage?.clear();
    rowBytes = model.rows.map((_,index)=>serializedRow(model,index));
    plainRow = -1;
    shown = foldPlan(model.rows, folds);
    if (edited && folds.size) shown = reconcileFolds(model.rows,folds,shown,hiddenIds);
    hiddenIds.clear();
    if (folds.size) shown.forEach((entry,i)=>{
      if (entry.hidden) hiddenIds.add(model.rows[i].id);
      if (!entry.count) folds.delete(model.rows[i].id);
    });
    if (selection) selection = visibleRange(model.rows,shown,selection);
    lastSelection = selection ?? null;
    updateGestures?.();
    const rows = renderEditorRows(ctx, model, shown, note, !!date, issueTone, path, report);
    root.innerHTML = rows + (model.rows.some(row => editable(row) || codeBody(row)) ? '' : blankButton);
    for (const item of pendingTasks) showPending(item);
    updateOutline();
    excel.mount();
    math.sync(selection ?? null, true);
    if (selection && !quiet) {
      const row = model.rows[selection.start.index];
      if (!selection.whole && row && !editable(row) && !codeBody(row) && samePoint(selection.start,selection.end))
        showEdge(selection.start.index+1,true);
      else place(selection);
      revealCaret();
    }
  }

  function writeActiveRow(index: number, preview?: EditableRow): string {
    // Quote gaps and block separators depend on both sides of a boundary.
    rowBytes ??= model.rows.map((_,i)=>serializedRow(model,i));
    const parts = preview ? rowBytes.slice() : rowBytes;
    const doc = preview ? {...model,rows:model.rows.slice()} : model;
    if (preview) doc.rows[index] = preview;
    if (index) parts[index-1] = serializedRow(doc,index-1);
    parts[index] = serializedRow(doc,index);
    const body = parts.join('');
    const join = body && model.header.length > 1 && !/[\r\n]$/.test(model.header) ? model.eol : '';
    return model.header + join + body;
  }

  function changed(selection?: EditorSelection, rowOnly = false, editedBytes?: string,
    before = currentSelection() ?? lastSelection ?? selection ?? caret(Math.max(0,model.rows.length-1)), typed?: string, cycle = false): void {
    // A quote's structural blank becomes an editable row when the quote ends.
    if (!rowOnly) for (let i = model.rows.length - 1; i >= 0; i--) {
      const row = model.rows[i];
      if (!editable(row) || row.kind === 'quote' || !row.quoteGap) continue;
      model.rows.splice(i+1,0,makeRow({},row.quoteGap));
      row.quoteGap = undefined;
      if (selection) {
        const {start,end} = selection;
        selection = {...selection,
          start:start.index > i ? {...start,index:start.index+1} : start,
          end:end.index > i ? {...end,index:end.index+1} : end};
      }
    }
    if (rowOnly && selection) {
      const row = model.rows[selection.start.index];
      if (row?.type === 'line' && adoptTaskLink(row)) {
        // A trailing task link becomes a separate chip, outside the editable text.
        selection = caret(selection.start.index, Math.min(selection.start.offset, visibleLength(row)));
        rowOnly = false;
        editedBytes = undefined;
      }
    }
    if (selection) lastSelection = selection;
    if (editedBytes === undefined) rowBytes = undefined;
    const bytes = editedBytes ?? writeDocument(model);
    typing.edit(save,bytes,before,selection ?? before,typed,cycle);
    if (raw) source.textContent = bytes;
    if (rowOnly && selection) {
      const index = selection.start.index;
      const text = rowText(root, model.rows, index);
      const row = model.rows[index];
      if (text && editable(row)) {
        text.innerHTML = (math.inBlock(index) ? escapeHtml(row.text) : richText(row,ctx,path,report)) || '<br>';
        if (date && !row.link) {
          const marker = text.previousElementSibling!;
          marker.querySelector('.le-promote')?.remove();
          marker.insertAdjacentHTML('beforeend',promoteButton(row));
        }
        math.changed(index, row.text);
        if (row.kind.startsWith('h')) scheduleOutline();
        // A renamed sibling can change the occurrence number of a folded
        // owner. Refresh keys at the save boundary, not on every keystroke.
        foldKeysDirty = folds.size > 0;
        if (!quiet) place(selection);
        refreshCompletion(selection);
        return;
      }
    }
    const hadFolds = folds.size > 0;
    draw(selection,true);
    if (selection) refreshCompletion(selection);
    if (hadFolds) persistFolds();
  }

  function recoverCaret(point = lastSelection?.start) {
    if (root.ownerDocument.activeElement !== root || selectedImage || edge || composing || quiet) return;
    if (point) point = visibleRange(model.rows,shown,caret(point.index,point.offset)).start;
    if (!point || !model.rows[point.index]) {
      ctx.notify('입력 위치가 바뀌었어요. 편집할 줄을 다시 선택하세요.');
      return;
    }
    if (!rowText(root,model.rows,point.index)) showEdge(point.index+1,true);
    else place(caret(point.index,point.offset));
    revealCaret();
  }

  function currentSelection(): EditorSelection | null {
    const range = selectedImage ? null : quiet ? lastSelection : readSelection(root, model.rows);
    return range && visibleRange(model.rows,shown,range);
  }

  // Only finish input that arrived while this editor still owned the keyboard.
  // A tab switch can detach its DOM before the preceding undo finishes saving.
  let replayQueue = Promise.resolve();
  let replays = 0;
  function afterHistory(edit:()=>void) {
    const queuedModel = model;
    let queued: EditorSelection | null = null;
    const apply = ()=>{
      // A redraw in another column can clear Chromium's range before this
      // keystroke runs. Only reuse coordinates from the same document.
      const fallback = queuedModel === model ? queued : lastSelection;
      if (root.ownerDocument.activeElement===root) {
        if (!currentSelection() && !edge && fallback) place(fallback);
        if (currentSelection() || edge) return edit();
        recoverCaret();
        ctx.notify('입력 위치가 바뀌었어요. 글을 확인하고 다시 입력하세요.');
        return;
      }
      lastSelection ??= fallback;
      if (!lastSelection || !model.rows[lastSelection.end.index]) {
        ctx.notify('입력 위치가 바뀌었어요. 글을 확인하고 다시 입력하세요.');
        return;
      }
      quiet=true;
      try { edit(); } finally { quiet=false; }
    };
    if (editorData.afterHistory) {
      const waiting = editorData.afterHistory(apply);
      if (waiting) queued = currentSelection();
      return waiting;
    }
    if (!replays) return false;
    queued = currentSelection();
    // Later keys wait behind this one, or they would be applied first.
    replays++;
    replayQueue = replayQueue.then(()=>{
      if (closed || save.state==='conflict') throw Error('일지가 바뀌었어요. 입력 위치를 다시 확인하세요.');
      apply();
    }).catch(error=>notify(error,'되돌린 뒤 입력하지 못했어요. 본문을 확인하세요.')).finally(()=>{ replays--; });
    return true;
  }

  root.addEventListener('click',event=>{
    if (event.detail !== 3 || composing || !enabled()) return;
    const text = dndFix(event)?.closest<HTMLElement>('.le-t');
    if (!text || text.closest('.mi-editor') !== shell) return;
    const index = currentRowAction(text);
    const row = model.rows[index];
    if (editable(row)) place({start:{index,offset:0},end:{index,offset:visibleLength(row)}});
  },bind);

  // Pointer selection is immediate in Chromium. Replay it between the keystrokes that surround it.
  root.addEventListener('mouseup', event => {
    const range = root.ownerDocument.activeElement === root && !selectedImage && pointerSelection(root,model.rows,event.detail);
    if (!range) return;
    let before: string[];
    if (afterHistory(() => {
      const at = followRows(range,before,model.rows.map(rowSource));
      place(at);
    })) before = model.rows.map(rowSource);
  },bind);

  // A caret beside an atomic block needs an editable DOM position, but it is
  // not a paragraph in the document until actual input arrives.
  let edge: {node:HTMLElement;index:number;object:boolean} | undefined;
  // Where the caret stood beside a table, or in an empty note, when a dialog took the focus.
  let edgeLeft: typeof edge;
  function clearEdge() {
    edge?.node.remove();
    edge = undefined;
  }
  function edgeLine(index:number) {
    const node = document.createElement('div');
    node.className = 'le-l k-p m-none';
    node.innerHTML = '<span class="le-m" contenteditable="false"></span><div class="le-t"><br></div>';
    const next = model.rows.find((_,i)=>i>=index && !shown[i].hidden);
    const line = next && root.querySelector('[data-row="'+next.id+'"]');
    root.insertBefore(node,line?.closest('.le > *') ?? null);
    return node;
  }
  function showEdge(index:number,object=false) {
    clearEdge();
    const node = edgeLine(index);
    edge = {node,index,object};
    collapseAt(node.lastElementChild!);
    revealCaret();
  }
  function beginEdge() {
    if (!edge || !hasCaret(edge.node)) return;
    const index = edge.index;
    clearEdge();
    model.rows.splice(index,0,makeRow());
    draw(caret(index));
    return index;
  }
  function previewAt(at:InputPlace, node:HTMLElement) {
    if (!enabled() || retiring || root.closest('[hidden],[inert],.mi-ghost') || !root.getClientRects().length) return;
    if ('edge' in at) {
      const line = edgeLine(at.edge);
      line.contentEditable = 'false';
      line.setAttribute('aria-hidden','true');
      line.lastElementChild!.replaceChildren(node);
      return line;
    }
    const point = domPoint(root,model.rows,at);
    if (!point) return;
    const range = document.createRange();
    range.setStart(...point);
    range.collapse(true);
    // A rendered inline formula hides its source, including the point just after its last character.
    const source = point[0].parentElement?.closest('.mi-math-source');
    if (source && point[1] === point[0].textContent?.length)
      range.setStartAfter(source.nextElementSibling?.matches('.mi-math-preview') ? source.nextElementSibling : source);
    if (range.startContainer.parentElement?.closest('[hidden],.mi-math-hidden')) return;
    range.insertNode(node);
    return node;
  }
  function applyPlace(at:InputPlace) {
    clearEdge();
    if ('edge' in at) return showEdge(at.edge,at.object);
    place(caret(at.index,at.offset));
  }
  function documentBoundary(end:boolean) {
    applyPlace(boundaryPlace(model.rows,shown,end));
  }

  function moveCaret(event:KeyboardEvent) {
    moveSelection(root,event);
    revealCaret();
  }
  if (note) {
    const saved = noteCarets.get(document) ?? new Map();
    noteCarets.set(document,saved);
    root.addEventListener('blur',()=>{
      const selection = currentSelection() ?? lastSelection;
      const columns = root.closest('.mi-note')?.querySelectorAll('.le');
      if (selection && columns) saved.set(path,{column:Array.from(columns).indexOf(root),
        ...(selection.backward ? selection.start : selection.end)});
      edgeLeft = edge && hasCaret(edge.node) ? edge : undefined;
      clearEdge();
    },bind);
    const location = () => notePlace(model.rows,shown,saved.get(path),math.inBlock(model.rows.length-1));
    resume.set(root,{preview:node=>previewAt(location(),node),start(event) {
      if (!enabled() || retiring || !root.isConnected) return false;
      if (root.ownerDocument.activeElement!==root) {
        root.focus({preventScroll:true});
        if (root.ownerDocument.activeElement!==root) return false;
        applyPlace(location());
        const point = saved.get(path);
        if (point && model.rows[point.index]) revealCaret();
      }
      if (!event) return true;
      // A page restored from the history must not move the caret from here on.
      root.dispatchEvent(new Event('mi-resumed',{bubbles:true}));
      if (typeof event === 'string') {
        beginEdge();
        const inserted = typeAtCaret(event);
        revealCaret();
        return inserted;
      }
      if (event.ctrlKey && (event.key === 'Home' || event.key === 'End')) documentBoundary(event.key === 'End');
      else if (event.key.startsWith('Arrow') || event.key === 'Home' || event.key === 'End') moveCaret(event);
      else {
        beginEdge();
        const selection = currentSelection();
        if (selection && event.key === 'Enter') breakLine(selection);
        else if (selection && !typedList(selection,event.key)) insertText(selection,event.key,true);
      }
      event.preventDefault();
      revealCaret();
      return true;
    }});
  }

  bookmarks.set(root, () => {
    const selection = currentSelection();
    if (!selection) return;
    const original = model;
    const start = model.rows[selection.start.index].id;
    const end = model.rows[selection.end.index].id;
    return () => {
      if (closed || model !== original || !root.isConnected) return;
      const first = model.rows.findIndex(row => row.id === start);
      const last = model.rows.findIndex(row => row.id === end);
      if (first < 0 || last < 0) return;
      place({ ...selection,
        start: {...selection.start,index:first}, end: {...selection.end,index:last} });
    };
  });

  function currentRowAction(target: Element): number {
    const id = Number(target.closest<HTMLElement>('[data-row]')?.dataset.row);
    return model.rows.findIndex(row => row.id === id);
  }

  function position(op: HTMLElement, rect: DOMRect, above = false): void {
    op.hidden = false;
    const pad = 8;
    if (op === choices) {
      // The top layer escapes transformed panes and scrolling month panels in the owning window.
      const opening = !op.matches(':popover-open');
      if (opening) op.showPopover();
      const gap = Math.ceil(rect.height/3);
      const below = view.innerHeight - rect.bottom - pad - gap;
      const aboveCaret = rect.top - pad - gap;
      op.style.maxWidth = Math.max(0,view.innerWidth - pad * 2) + 'px';
      op.style.maxHeight = 'min(var(--mi-px-400), ' + Math.max(0,aboveCaret,below) + 'px)';
      // Prefer a scrollable list below once several choices fit.
      const upward = below < Math.min(op.offsetHeight,rect.height*7) && aboveCaret > below;
      op.style.maxHeight = 'min(var(--mi-px-400), ' + Math.max(0,upward ? aboveCaret : below) + 'px)';
      op.style.left = Math.max(pad,Math.min(rect.left,view.innerWidth - op.offsetWidth - pad)) + 'px';
      op.style.top = Math.max(pad,Math.min(view.innerHeight - op.offsetHeight - pad,
        upward ? rect.top - op.offsetHeight - gap : rect.bottom + gap)) + 'px';
      op.classList.toggle('mi-above',upward);
      if (opening) openWithMotion(op);
      return;
    }
    // Obsidian panes can establish a local containing block even for fixed elements.
    const bounds = (journalRibbon ? host.parentElement! : shell.closest('.mi-root')!).getBoundingClientRect();
    op.style.maxWidth = Math.max(0, bounds.width - pad * 2) + 'px';
    op.style.maxHeight = Math.max(0, bounds.height - pad * 2) + 'px';
    op.style.left = op.style.top = '0px';
    const box = op.getBoundingClientRect();
    // Measure the layout box, independent of the opening scale.
    const moving = op === toolbar || op === popup;
    const width = moving ? op.offsetWidth : box.width;
    const height = moving ? op.offsetHeight : box.height;
    const left = above ? rect.left + (rect.width - width) / 2 : rect.left;
    const preferAbove = above && (!journalRibbon || rect.top - height - 4 >= bounds.top + pad);
    const top = preferAbove || rect.bottom + height > bounds.bottom - pad ? rect.top - height - 4 : rect.bottom + 4;
    op.style.left = Math.max(bounds.left + pad, Math.min(bounds.right - width - pad, left)) - box.left + 'px';
    op.style.top = Math.max(bounds.top + pad, Math.min(bounds.bottom - height - pad, top)) - box.top + 'px';
    if (moving) {
      op.classList.toggle('mi-above', !above && top < rect.top);
      openWithMotion(op);
    }
  }

  function hideCompletion(): void {
    if (!completion) return;
    completion = null;
    clearSlashHighlight();
    root.removeAttribute('aria-activedescendant');
    root.removeAttribute('aria-controls');
    if (choices.matches(':popover-open')) choices.hidePopover();
    choices.hidden = true;
  }
  const revealCaret = followCaret(root,abort.signal);
  bindBulletDrag(root,abort.signal,()=>model.rows,()=>enabled() && !composing && !composingRelease,(from,to)=>{
    root.focus({preventScroll:true});
    changed(caret(to),false,undefined,caret(from));
  },(from,to)=>allowEdit(caret(from),'structure',to));
  function repositionCompletion(event: Event) {
    if (!completion || event.target === choices || !choices.isConnected) return;
    const range = caretRange(root);
    if (!range) return hideCompletion();
    const rect = caretRect(range);
    if (rect.bottom < 0 || rect.top > view.innerHeight) return hideCompletion();
    position(choices,rect);
  }
  view.addEventListener('scroll',repositionCompletion,{...bind,capture:true});
  view.addEventListener('resize',repositionCompletion,bind);
  abort.signal.addEventListener('abort',hideCompletion,{once:true});
  function issueFoot() {
    if (!completion?.picker) return;
    const {picker,active,entries} = completion;
    choices.querySelector('.mi-issue-foot')!.innerHTML =
      pickerFoot(entries[active] as IssueChoice,picker.day,'insert',picker.nextId);
  }
  function selectOption(index: number, scroll = true) {
    if (!completion || !completion.entries[index]) return;
    choices.querySelector('[aria-selected=true]')?.setAttribute('aria-selected','false');
    completion.active = index;
    const active = choices.querySelector<HTMLElement>('[data-option="' + index + '"]')!;
    active.setAttribute('aria-selected','true');
    root.setAttribute('aria-activedescendant',active.id);
    issueFoot();
    if (scroll) active.scrollIntoView({block:'nearest'});
  }
  choices.addEventListener('mousemove',event => {
    const option = dndFix(event)?.closest<HTMLElement>('[data-option]');
    if (option && !composing && !composingRelease && Number(option.dataset.option) !== completion?.active)
      selectOption(Number(option.dataset.option),false);
  },bind);
  choices.addEventListener('click',event=>{
    if (!completion?.picker || composing || composingRelease || !enabled()) return;
    const button = dndFix(event)?.closest<HTMLButtonElement>('button');
    if (!button || button.disabled) return;
    const {day,option,commit} = button.dataset;
    if (day === 'today' || day === 'tomorrow' || day === 'none') {
      completion.picker.day = day;
      issueFoot();
    } else if (option !== undefined || commit !== undefined) chooseCompletion(Number(option ?? completion.active));
  },bind);

  function refreshCompletion(selection: EditorSelection, pending = ''): void {
    if (!enabled() || !samePoint(selection.start, selection.end)) { hideCompletion(); return; }
    const { index, offset } = selection.start;
    const row = model.rows[index];
    const text = editable(row) && (row.text.includes('[') || (note || date) && row.text.includes('/')) ? plainText(row.text) : '';
    const prefix = text.slice(0,offset) + pending;
    const link = text && completionQuery(prefix,prefix.length);
    const query = link || ((note || date) && text && slashQuery(prefix,prefix.length));
    if (dismissed) {
      if (!link && query && dismissed.row === row.id && dismissed.start === query.start) return hideCompletion();
      dismissed = undefined;
    }
    const selectionDom = caretRange(root);
    if (!query || !selectionDom) { hideCompletion(); return; }
    const ppt = !link && /^ppt /i.test(query.query);
    const issue = !link && /^이슈(?: |$)/.test(query.query);
    if (issue) {
      const {choices:entries,active} = issueSlash(owner,query.query,
        query.query.trim() === '이슈' ? editorData.columnText?.() ?? writeDocument(model) : '');
      const prior = completion?.index === index && completion.start === query.start && completion.picker;
      const picker = prior || {day:'today' as const,nextId:''};
      completion = {...query,index,end:offset,entries,active,picker};
      choices.innerHTML = '<div class="mi-issue-list" role="listbox">' +
        pickerRows(entries,active,choices.id,owner.today,item=>issueTone(owner.data,item))+'</div><div class="mi-issue-foot"></div>';
      drawIcons(choices);
      if (!prior) void nextIssueId(owner).then(id=>{
        if (completion?.picker === picker) { picker.nextId = id; issueFoot(); }
      },error=>notify(error,'번호를 읽지 못했어요. 번호 기록을 확인하세요.'));
    } else {
      const entries = ppt ? linkCandidates(ctx,query.query.slice(4),true)
        : link ? linkCandidates(ctx,query.query) : slashMatches(query.query,usage?.order ?? [],usage?.mode);
      if (!entries.length) { hideCompletion(); return; }
      completion = { ...query, index, end: offset, entries, active: 0 };
      choices.innerHTML = completionMarkup(entries,choices.id);
    }
    clearSlashHighlight();
    if (!link && view.CSS.highlights && view.Highlight) {
      const range = textRange(rowText(root,model.rows,index),query.start,offset);
      if (range) {
        slashHighlight = new view.Highlight(range);
        view.CSS.highlights.set('mi-slash-query',slashHighlight);
      }
    }
    choices.classList.toggle('pop',!issue);
    choices.classList.toggle('mi-slash',!link && !ppt && !issue);
    choices.classList.toggle('mi-issue-picker',issue);
    choices.setAttribute('role',issue ? 'dialog' : 'listbox');
    choices.setAttribute('aria-label',issue ? '이슈 넣기' : ppt ? 'PPT 선택' : link ? '링크 후보' : '넣기');
    root.setAttribute('aria-controls',choices.id);
    selectOption(completion.active,false);
    position(choices,caretRect(selectionDom));
    choices.scrollTop = 0;
  }

  function chooseCompletion(index: number): void {
    if (composing || composingRelease || !completion || !completion.entries[index]) return;
    const { start, end, index: rowIndex, entries, picker } = completion;
    const item = entries[index];
    const row = model.rows[rowIndex];
    if (!editable(row)) return;
    if ('kind' in item) {
      if (item.disabled || makingIssue) return;
      if (item.issue && !owner.data.issues.has(item.issue.id)) {
        ctx.notify('이슈가 없어졌어요. 다시 고르세요.');
        return;
      }
      hideCompletion();
      if (item.issue) {
        const completed = completeLink(row.text,start,end,{target:item.issue.id,label:item.title});
        row.text = completed.text;
        changed(caret(rowIndex,completed.offset),true);
      } else {
        dismissed = {row:row.id,start};
        void createInNote([row],{start,end,choice:item,day:picker!.day});
      }
      return;
    }
    hideCompletion();
    if ('id' in item) {
      void runSlash(item.id,row,{start:{index:rowIndex,offset:start},end:{index:rowIndex,offset:end}})
        .catch(error => notify(error,'명령을 넣지 못했어요. 본문을 확인하세요.'));
      return;
    }
    const completed = completeLink(row.text,start,end,item);
    row.text = completed.text;
    changed(caret(rowIndex, completed.offset), true);
  }

  // Only a contiguous sequence typed on a blank paragraph can start a list.
  // The dash has already become a bullet by the time the user finishes "- [ ] ".
  let prefix: { row: EditableRow; typed: string } | undefined;
  function typedList(selection: EditorSelection, input: string): boolean {
    const { index, offset } = selection.start;
    const row = model.rows[index];
    const prior = prefix;
    prefix = undefined;
    if (!editable(row) || !samePoint(selection.start, selection.end) || row.mark || row.link ||
        math.inBlock(index) || input.length > 6) return false;
    let typed = '';
    if (row.text || row.kind !== 'p') {
      if (prior?.row !== row) return false;
      typed = prior.typed;
      const visible = row.kind === 'b' ? typed.slice(2) : typed;
      if (offset !== visible.length || row.text !== escapePlain(visible)) return false;
    }
    typed += input;
    const markers = ['- ', '* ', '- [ ] ', '1. ', '[] ', '[ ] ', '> ', '# ', '## ', '### '];
    if (!markers.some(value => value.startsWith(typed))) return false;
    if (!markers.includes(typed)) {
      prefix = { row, typed };
      return false;
    }
    row.kind = 'p';
    row.text = escapePlain(typed);
    const literal = caret(index,typed.length);
    typing.edit(save,writeDocument(model),selection,literal,input);
    row.kind = typed === '1. ' ? 'n' : typed === '> ' ? 'quote' :
      typed === '# ' ? 'h1' : typed === '## ' ? 'h2' : typed === '### ' ? 'h3' : 'b';
    row.number = 1;
    row.mark = typed.includes('[') ? ' ' : '';
    row.text = '';
    if (typed === '- ') prefix = { row, typed };
    changed(caret(index),false,undefined,literal);
    return true;
  }

  function editCode(selection: EditorSelection, value:string, typed = false): boolean {
    const {start,end} = selection;
    if (selection.whole || start.index !== end.index) return false;
    const row = model.rows[start.index];
    const block = codeBody(row);
    if (!block || row.type !== 'raw') return false;
    const offset = replaceCode(row,block,start.offset,end.offset,value);
    changed(caret(start.index,offset),false,undefined,selection,typed ? value : undefined);
    return true;
  }

  function guideLine(row: EditableRow) {
    if (date && date === ctx.today) ctx.guideLine?.(root, () => !closed && !composing && !composingRelease &&
      model.rows.includes(row) && !!plainText(row.text).trim(), false);
  }

  function insertText(selection: EditorSelection, text: string, typingInput = false): boolean {
    if (!allowEdit(selection)) {
      // The rows were folded. Drop the selection, or the next letter would replace rows the user has only just seen.
      const focus = selection.backward ? selection.start : selection.end;
      if (typingInput) place(caret(focus.index,focus.offset));
      return false;
    }
    if (editCode(selection,text,typingInput)) return true;
    const mathCaret = !selection.whole && math.replace(selection, text);
    if (mathCaret) {
      const same = selection.start.index === selection.end.index && mathCaret.start.index === selection.start.index;
      changed(mathCaret, same, same ? writeActiveRow(selection.start.index) : undefined);
      return true;
    }
    const point = removeSelection(model, selection);
    if (!point) { ctx.notify('읽기 전용 블록과 연결 줄을 확인하세요.'); return false; }
    const row = model.rows[point.index] as EditableRow;
    const chars = styledChars(row.text);
    const prior = chars[point.offset - 1];
    const next = chars[point.offset];
    // Typing on right after an address must not leave a link that opens the shorter one. A space links it again.
    const auto = typingInput && /^[\x21-\x7e]$/.test(text) && prior?.atom?.kind === 'link' && !prior.atom.raw.startsWith('!') && next?.atom !== prior.atom &&
      prior.atom.target.replace(/^https:\/\/(?=www\.)/,'').startsWith(prior.atom.label) && /^(?:https?:\/\/|www\.)/i.test(prior.atom.label) ? prior.atom : undefined;
    if (auto) chars.forEach(char => { if (char.atom === auto) delete char.atom; });
    const pending = typingStyle?.row === row && typingStyle.offset === point.offset && samePoint(selection.start,selection.end)
      ? typingStyle : undefined;
    const style = pending?.style ?? (prior && !prior.atom ? prior.style : next && !next.atom && point.offset === 0 ? next.style : emptyStyle);
    const value = text.replace(/[\r\n]/g, ' ');
    const inserted = value.split('').map(ch => ({ ch, style }));
    chars.splice(point.offset, 0, ...inserted);
    let offset = point.offset + value.length;
    if (value.endsWith(']')) {
      const prefix = chars.slice(0, offset).map(char => char.ch).join('');
      const typedLink = /\[\[([^\[\]\\\x00-\x1f]+)\]\]$/.exec(prefix);
      if (typedLink && chars.slice(typedLink.index, offset).every(char => !char.atom)) {
        const link = styledChars(typedLink[0]);
        if (link[0]?.atom) {
          chars.splice(typedLink.index, typedLink[0].length, ...link.map(char => ({ ...char, style })));
          offset = typedLink.index + link.length;
        }
      }
    }
    row.text = serializeInline(chars);
    if (typingInput) guideLine(row);
    const nextSelection = caret(point.index, offset);
    const sameRow = !selection.whole && selection.start.index === selection.end.index &&
      !!rowText(root,model.rows,point.index);
    if (pending) pending.offset = offset;
    const formatted = !typingInput ? undefined : value === ' ' ? (!row.link && linkAddress(chars,offset-1) ? offset : undefined) :
      /[*~=_\x60)]$/.test(value) ? closeMarkup(chars,offset) : undefined;
    if (formatted !== undefined) {
      typing.edit(save,writeDocument(model),selection,nextSelection,value);
      row.text = serializeInline(chars);
      changed(caret(point.index,formatted),sameRow,undefined,nextSelection);
      return true;
    }
    changed(nextSelection,sameRow,sameRow ? writeActiveRow(point.index) : undefined,selection,typingInput ? value : undefined);
    return true;
  }

  function insertMarkdown(selection: EditorSelection, md: string, image = false, tableSource = false): void {
    if (!md || !allowEdit(selection,image || tableSource || /[\r\n]/.test(md) || parseLine(md).kind !== 'p' ? 'structure' : 'range')) return;
    const fenced = /^ {0,3}(?:\x60{3,}|~{3,})/m.test(md);
    const blocks = fenced || tableSource ? readDocument(md,true).rows : undefined;
    if (fenced && blocks && !excel.prepareTables(blocks,selection.start.index,selection.end.index)) return;
    const point = removeSelection(model, selection);
    if (!point) { ctx.notify('읽기 전용 블록을 지나지 않는 위치에 붙여넣으세요.'); return; }
    const row = model.rows[point.index] as EditableRow;
    const head = sliceInline(row.text, 0, point.offset);
    const tail = sliceInline(row.text, point.offset);
    const lines = md.split(/\r\n|\r|\n/);
    if (!image && lines.length === 1 && parseLine(lines[0]).kind === 'p' && parseLine(lines[0]).depth === 0) {
      row.text = serializeInline([...styledChars(head), ...styledChars(lines[0]), ...styledChars(tail)]);
      guideLine(row);
      changed(caret(point.index, point.offset + plainText(lines[0]).length),
        !selection.whole && selection.start.index === selection.end.index,undefined,selection);
      return;
    }
    const structured = image || fenced || tableSource || (row.link && !point.offset) || lines.some(line => {
      const parsed = parseLine(line);
      return parsed.depth || parsed.kind !== 'p';
    });
    const ending = row.eol;
    if (structured) {
      const inserted = blocks ?? lines.map(line => {
        const parsed = parseLine(line);
        return makeRow({ ...parsed, depth: parsed.depth + row.depth }, model.eol);
      });
      if (!point.offset && (row.link || row.mark || row.kind !== 'p' || row.text)) {
        model.rows.splice(point.index, 0, ...inserted);
        changed(caret(point.index + inserted.length),false,undefined,selection);
        return;
      }
      const before = row.link || head ? [row] : [];
      const after = makeRow({ depth: row.depth, kind: row.kind === 'b' || row.kind === 'n' ? row.kind : 'p', text: tail }, ending);
      row.text = head;
      row.eol = model.eol;
      model.rows.splice(point.index, 1, ...before, ...inserted, after);
      changed(caret(point.index + before.length + inserted.length),false,undefined,selection);
      return;
    }
    row.text = serializeInline([...styledChars(head), ...styledChars(lines[0])]);
    row.eol = model.eol;
    const following = lines.slice(1).map((line, index, all) =>
      makeRow({ depth: row.depth, kind: row.kind === 'b' || row.kind === 'n' ? row.kind : 'p',
        number: row.number + index + 1, text: index === all.length - 1
          ? serializeInline([...styledChars(line), ...styledChars(tail)]) : line },
      index === all.length - 1 ? ending : model.eol));
    model.rows.splice(point.index + 1, 0, ...following);
    guideLine(following.find(item => plainText(item.text).trim()) ?? row);
    changed(caret(point.index + following.length, plainText(lines[lines.length - 1]).length),false,undefined,selection);
  }

  function applyFormat(op: string | Partial<Style>, range: EditorSelection, toggle = false): void {
    if (!allowEdit(range)) return;
    const row = model.rows[range.start.index];
    if (toggle && (op === 'bold' || op === 'italic' || op === 'underline') &&
        editable(row) && !range.whole && samePoint(range.start,range.end)) {
      lastSelection = range;
      const {style} = ribbonStyle();
      typingStyle = {row,offset:range.start.offset,style:{...style,[op]:!style[op]}};
      ribbon.refresh();
      return;
    }
    typingStyle = undefined;
    const prior = op === 'clear' ? writeDocument(model) : undefined;
    const originals = new Map<EditableRow,string>();
    for (let index = range.start.index; index <= range.end.index; index++) {
      const row = model.rows[index];
      if (!editable(row)) continue;
      const start = index === range.start.index ? range.start.offset : 0;
      const end = index === range.end.index ? range.end.offset : visibleLength(row);
      if (start === end && range.start.index !== range.end.index) continue;
      if (op === 'clear') originals.set(row,row.text);
      const field = op === 'larger' || op === 'smaller' ? root.querySelector('[data-row="'+row.id+'"] .le-t') : null;
      const css = field && getComputedStyle(field);
      // Saved sizes are unscaled; wide windows paint them larger.
      const baseSize = css ? parseFloat(css.fontSize) / (parseFloat(css.getPropertyValue('--mi-wide')) || 1) : undefined;
      row.text = typeof op === 'string' ? formatText(row.text, start, end, op, baseSize) : pageStyle(row.text,start,end,op);
    }
    changed(range, range.start.index === range.end.index);
    if (prior !== undefined && prior !== writeDocument(model)) {
      const expected = writeDocument(model);
      undoToast(owner,'서식을 지웠어요.',async () => {
        if (!root.getClientRects().length) throw Error('서식을 지운 노트로 돌아가 실행 취소를 사용하세요.');
        if (!enabled() || composing || writeDocument(model) !== expected || [...originals.keys()].some(row => !model.rows.includes(row))) {
          throw Error('본문이 바뀌었어요. 편집기에서 실행 취소를 사용하세요.');
        }
        for (const [row,text] of originals) row.text = text;
        changed(range);
        if (!await flush()) throw Error('복원한 서식을 저장하지 못했어요. 편집기에서 다시 저장하세요.');
      });
    }
  }

  function dndFix(event: Event): HTMLElement | null {
    // Obsidian can adopt the mounted pane into another window without remounting it.
    const target = event.target as HTMLElement | null;
    return target?.nodeType === 1 ? target : null;
  }

  function deletion(action: 'backspace' | 'delete', selection: EditorSelection, word = false): void {
    const row = model.rows[selection.start.index];
    const block = !selection.whole && codeBody(row);
    if (block && selection.start.index === selection.end.index) {
      const {index,offset} = selection.start;
      if (!samePoint(selection.start,selection.end)) editCode(selection,'');
      else if (!block.text && action === 'backspace') {
        model.rows.splice(index,1,makeRow({},row.eol));
        changed(caret(index),false,undefined,selection);
      } else {
        const unit = graphemes.segment(block.text).containing(action === 'backspace' ? offset-1 : offset);
        if (unit) editCode({start:{index,offset:unit.index},end:{index,offset:unit.index+unit.segment.length}},'');
      }
      return;
    }
    if (!selection.whole && samePoint(selection.start, selection.end) && editable(row)) {
      const text = math.inBlock(selection.start.index) ? row.text : plainText(row.text);
      const { index, offset } = selection.start;
      const backward = action === 'backspace';
      const adjacent = backward ? text.slice(0, offset) : text.slice(offset);
      if (adjacent) {
        const unit = graphemes.segment(text).containing(backward ? offset - 1 : offset);
        const match = word ? (backward ? /(?:\S+\s*|\s+)$/.exec(adjacent) : /^(?:\s*\S+|\s+)/.exec(adjacent)) : null;
        const edge = match ? (backward ? offset - match[0].length : offset + match[0].length) :
          unit ? (backward ? unit.index : unit.index + unit.segment.length) : offset;
        insertText({ start: { index, offset: Math.min(offset, edge) }, end: { index, offset: Math.max(offset, edge) } }, '');
        return;
      }
    }
    structuralEdit(action,selection);
  }

  function structuralEdit(action:Parameters<typeof runStructural>[0], selection:EditorSelection) {
    const index = selection.start.index;
    const first = model.rows[index];
    const last = model.rows[selection.end.index];
    // Selected text goes at once. Deleting it later would also take what was typed since.
    const text = ['backspace','delete'].includes(action) && !samePoint(selection.start,selection.end);
    if (!text && !['up','down','indent','outdent'].includes(action) &&
        model.rows.slice(index,selection.end.index+1).some(row=>editable(row) && pendingTasks.has(row))) {
      // The line already shows as a task. Act on that task once it has its issue, not on the plain text.
      void promotions.then(()=>{
        const start = model.rows.indexOf(first), end = model.rows.indexOf(last);
        if (closed || start < 0 || end < 0 || !enabled() || composing || composingRelease || !editable(first) || !lineIssue(first)) return;
        const now = root.ownerDocument.activeElement === root ? currentSelection() : null;
        structuralEdit(action,{...selection,start:{...selection.start,index:start},end:{...selection.end,index:end}});
        if (now && !(samePoint(now.start,selection.start) && samePoint(now.end,selection.end))) place(now);
      });
      return;
    }
    if (action === 'indent' && first?.type === 'line' && first.kind === 'quote') {
      ctx.notify('인용문은 들여쓸 수 없어요. 본문으로 바꾼 뒤 다시 시도하세요.');
      return;
    }
    const edit = action === 'up' || action === 'down' || action === 'indent' ||
      action === 'backspace' || action === 'delete' ? action : 'structure';
    if (!allowEdit(selection,edit)) return;
    const prior = new Map<EditableRow,string>();
    if (date) for (const row of model.rows.slice(selection.start.index,selection.end.index+1)) {
      if (editable(row) && row.link) prior.set(row,row.link);
    }
    const next = runStructural(action,model,selection,folds);
    for (const [row,id] of prior) {
      if (row.link || row.mark || !model.rows.includes(row)) continue;
      const issue = ctx.data.issues.get(id);
      detached.set(row,id);
      if (!issue) {
        ctx.notify(id+' 연결을 풀었어요. 이슈를 찾을 수 없어 할 일 목록을 확인해야 해요.');
        continue;
      }
      dismissUnlink(id);
      const dismiss = historyNotice(id+' · 이슈는 할 일 목록에 남아 있어요',{
        label:'이슈도 지우기',
        async run() {
          if (closed || !root.getClientRects().length || !await flush() || closed ||
              !model.rows.includes(row) || row.link || detached.get(row)!==id ||
              ctx.data.issues.get(id)?.created !== issue.created || !ctx.data.issues.has(id))
            throw Error('연결이나 화면이 바뀌었어요. 할 일 목록에서 이슈를 확인하세요.');
          await ctx.trashIssue(id);
          const entry = ctx.data.captureUndo?.();
          if (entry?.label === id+' 휴지통') {
            entry.requireSource?.(visibleJournal(root.ownerDocument,date!),path);
            undoToast(owner,id+' 이슈를 휴지통으로 옮겼어요',entry.run);
          } else ctx.notify('할 일 목록에서 이슈의 상태를 확인하세요.');
        },
      });
      if (dismiss) unlinkNotices.set(id,dismiss);
    }
    for (const [row,id] of detached) {
      if (row.mark && !row.link && ctx.data.issues.has(id)) {
        row.link = id;
        dismissUnlink(id);
      }
    }
    changed(next,false,undefined,selection,undefined,!!date && action==='cycle');
  }

  async function createInNote(targets: EditableRow[], slash?: {start:number; end:number; choice:IssueChoice; day:NoteDay}) {
    if (makingIssue) return;
    makingIssue = true;
    hideCompletion();
    const row = targets[0];
    const prefix = slash && plainText(row.text).slice(0,slash.end);
    const valid = () => targets.every(item=>model.rows.includes(item)) &&
      (slash ? plainText(row.text).slice(0,slash.end) === prefix : targets.every(item=>!lineIssue(item)));
    try {
      await afterActions(owner.data,async()=>{
        if (!await flush() || !enabled()) return;
        const fields = slash ? [slashFields(owner,slash.choice,slash.day)] : targets.map(item=>noteTask(item,owner.today));
        const {issues,writes} = await prepareChildIssues(owner,path,fields);
        if ((save.dirty && !await flush()) || !enabled()) return;
        if (!valid() || composing || composingRelease) throw Error('본문이 바뀌었어요. 넣을 줄을 다시 선택하세요.');
        const ids = issues.map(issue=>issue.id);
        const label = slash ? ids[0]+' 만들고 넣기' : (ids.length === 1 ? ids[0] : ids.length+'개')+' 할 일로 만들기';
        const expected = writeDocument(model);
        const linked = () => withIssueLinks(model,targets,ids,slash);
        const text = writeDocument(linked());
        await save.commitTogether(text,async()=>{
          await ctx.data.commit(label,[{path,expected,text},...writes],{note:path});
          if (slash) {
            const entry = owner.data.captureUndo?.();
            if (entry?.label === label) undoToast(owner,ids[0]+' 만들고 글에 넣었어요.',entry.run);
            else owner.notify(ids[0]+' 만들고 글에 넣었어요.');
          }
        },()=>{
          if (composing) settle();
          if (!valid()) return writeDocument(model);
          const selection = currentSelection();
          const index = model.rows.indexOf(row);
          model = linked();
          if (slash && selection) {
            const delta = visibleLength(model.rows[index] as EditableRow)-visibleLength(row);
            for (const point of [selection.start,selection.end]) {
              if (point.index === index && point.offset >= slash.end) point.offset += delta;
            }
          }
          if (!closed) {
            if (raw) source.textContent = writeDocument(model);
            else draw(selection ?? undefined);
          }
          return writeDocument(model);
        });
      });
    } catch (error) { notify(error,'이슈를 만들지 못했어요. 본문을 확인하세요.'); }
    finally {
      makingIssue = false;
      if (slash && dismissed?.row === row.id && dismissed.start === slash.start) dismissed = undefined;
    }
  }

  function showPending(row: EditableRow) {
    const line = root.querySelector<HTMLElement>('[data-row="'+row.id+'"]');
    if (!line || line.hasAttribute('aria-busy')) return;
    line.setAttribute('aria-busy','true');
    line.insertAdjacentHTML('beforeend','<span class="tchip" contenteditable="false" role="status">할 일 저장 중</span>');
  }

  function promoteJournal(targets: EditableRow[]) {
    const items = targets.filter(row=>!pendingTasks.has(row));
    if (!items.length) return promotions;
    hideCompletion();
    for (const item of items) {
      pendingTasks.add(item);
      showPending(item);
    }
    // Keep browser input live. Serialize only the file transactions, never the caret.
    const images = imageSequence;
    promotions = promotions.then(async()=>{
      await images;
      if (!await save.flush() || save.dirty || items.some(item=>!model.rows.includes(item) || lineIssue(item)))
        throw Error('일지가 바뀌었어요. 올릴 줄을 다시 선택하세요.');
      const rows = model.rows.map(row=>({...row}));
      const snapshot = items.map(item=>rows[model.rows.indexOf(item)] as EditableRow);
      const links = new Map<EditableRow,string>();
      items.forEach((item,i)=>{
        const id = detached.get(item);
        if (id) links.set(snapshot[i],id);
      });
      const original = save.draft ?? writeDocument(model);
      let committed: string;
      await save.commitTogether(()=>committed,async()=>{
        committed = await promoteRows(owner,path,rows,snapshot,original,links,visibleJournal(root.ownerDocument,date!));
      },()=>{
        // The user may have moved, split or edited a row while the Store held the write.
        // Merge only the generated marker and ID into the same live object.
        const lines = splitDocument(committed).lines;
        items.forEach((item,i)=>{
          const prior = snapshot[i];
          const linked = parseLine(lines[physicalIndex(rows,rows.indexOf(prior))].text);
          if (!model.rows.includes(item) || lineIssue(item) || !linked.link) {
            ctx.notify('할 일을 만들었지만 줄이 바뀌었어요. 연결을 확인하세요.');
            return;
          }
          item.link = linked.link;
          if (item.mark === prior.mark || !item.mark) item.mark = linked.mark;
          if (item.kind === prior.kind) item.kind = linked.kind;
          detached.delete(item);
        });
        rowBytes = undefined;
        return writeDocument(model);
      });
      const entry = owner.data.captureUndo?.();
      if (entry?.label.endsWith(' 다시 연결')) undoToast(owner,entry.label+'했어요',entry.run);
    }).catch(error=>{
      const reason = journalFileMessage(error) ?? (error instanceof Error ? error.message : '');
      ctx.notify('할 일을 저장하지 못했어요. 줄을 확인하고 다시 시도하세요. ' + reason);
      return save.changedOutside();
    }).finally(()=>{
      for (const item of items) pendingTasks.delete(item);
      if (retiring) return;
      if (raw) source.textContent = writeDocument(model);
      else {
        const next = foldPlan(model.rows,folds);
        if (!composing && !composingRelease && next.some((fold,i)=>fold.count!==shown[i]?.count || fold.hidden!==shown[i]?.hidden)) {
          draw(root.ownerDocument.activeElement===root ? currentSelection() ?? undefined : undefined);
          return;
        }
        // Do not replace the text node that owns the selection or a live IME range.
        for (const item of items) {
          const line = root.querySelector<HTMLElement>('[data-row="'+item.id+'"]');
          if (!line) continue;
          line.removeAttribute('aria-busy');
          line.querySelector('.tchip[role=status]')?.remove();
          const index = model.rows.indexOf(item);
          if (index < 0 || !item.link || next[index].hidden) continue;
          const fragment = root.ownerDocument.createElement('div');
          fragment.innerHTML = renderEditorRows(ctx,{...model,rows:[item]},[next[index]],false,true,issueTone);
          const row = fragment.firstElementChild!;
          line.className = row.className;
          line.querySelector('.le-m')?.replaceWith(row.querySelector('.le-m')!);
          const chip = row.querySelector('.tchip');
          if (chip && !line.querySelector('.tchip')) line.querySelector('.le-t')?.after(chip);
        }
      }
    }).then(()=>{ if (!closed) ribbon.refresh(); });
    return promotions;
  }

  async function promoteRow(selection: EditorSelection, clicked = false): Promise<void> {
    if (!enabled() || composing || composingRelease || save.state === 'conflict') return;
    if (!allowEdit(selection)) return;
    const restore = clicked ? currentSelection() : selection;
    const targets = promotionTargets(model.rows,shown,selection);
    const row = targets[0] ?? model.rows[selection.start.index];
    if (!editable(row) || (clicked && (!targets.length || !(row.kind === 'b' || row.mark)))) return;
    const issue = lineIssue(row);
    if (issue) { ctx.select({issue}); await ctx.open('inspector',issue); return; }
    if (!plainText(row.text).trim()) { ctx.notify('할 일 제목을 먼저 입력하세요.'); return; }
    if (!targets.length && selection.start.index !== selection.end.index) return;
    if (note && owner !== ctx) return createInNote(targets.length ? targets : [row]);
    if (date) return promoteJournal(targets.length ? targets : [row]);
    busy = true;
    // Keep the selection owner focusable during the asynchronous write.
    root.tabIndex = -1;
    root.contentEditable = 'false';
    hideCompletion();
    try {
      if (!await flush() || closed) return;
      if (!model.rows.includes(row)) {
        ctx.notify('본문이 바뀌었어요. 올릴 줄을 다시 선택하세요.');
        return;
      }
      if (targets.length <= 1) {
        const issue = await owner.createIssue(noteTask(row,owner.today));
        const entry = owner.data.captureUndo?.();
        if (entry?.label === issue.id+' 추가') undoToast(owner,issue.id+' 할 일로 만들었어요',entry.run);
        else owner.notify(issue.id+' 할 일을 만들었어요.');
      } else {
        await promoteRows(owner,undefined,model.rows,targets,save.draft ?? writeDocument(model));
        const entry = owner.data.captureUndo?.();
        if (entry?.label.endsWith(' 다시 연결')) undoToast(owner,entry.label+'했어요',entry.run);
      }
    } catch (error) { notify(error, '할 일로 올리지 못했어요. 다시 시도하세요.'); }
    finally {
      await save.changedOutside();
      busy = false;
      root.contentEditable = 'true';
      root.removeAttribute('tabindex');
      if (!closed && restore && model.rows[restore.start.index]?.type === 'line' &&
          (root.ownerDocument.activeElement === root || root.ownerDocument.activeElement === root.ownerDocument.body)) {
        root.focus({preventScroll:true});
        place(restore);
      }
    }
  }

  async function journalAction(run: () => Promise<void>) {
    if (!date || !enabled() || composing || composingRelease || save.state === 'conflict') return;
    busy = true;
    root.contentEditable = 'false';
    hideCompletion();
    try {
      if (await flush() && !closed) await run();
    } catch (error) { notify(error,'일지를 바꾸지 못했어요. 내용을 확인하고 다시 시도하세요.'); }
    finally {
      await save.changedOutside();
      busy = false;
      root.contentEditable = 'true';
    }
  }

  function history(undo: boolean): void {
    // The parent flushes every column. Queue replay synchronously before the next key.
    if (editorData.columnInput) {
      void (undo ? ctx.data.undo(path) : ctx.data.redo(path));
      return;
    }
    // Serialize the replay and its readback with the next keystroke, as the column editor does.
    // The pane may close before Chromium dispatches selectionchange.
    if (!replays) lastSelection = currentSelection() ?? lastSelection;
    replays++;
    const settled = ctx.data.drafts?.pendingField(path);
    replayQueue = replayQueue.then(async () => {
      // The public flush includes this replay and would wait on itself.
      await Promise.all([imageSequence,promotions]);
      if (!enabled() || !await save.flush()) return;
      // An offer still on screen is the latest change, such as an issue just dragged to another day.
      const offer = undo && root.closest('.workspace-leaf')?.querySelector<HTMLButtonElement>('.toast.show button');
      if (offer) { offer.click(); return; }
      if (undo) await ctx.data.undo(path); else await ctx.data.redo(path);
      await save.changedOutside();
    }).catch(error=>notify(error,'편집 기록을 적용하지 못했어요.')).finally(()=>{ replays--; settled?.(); });
  }

  // An input method can stop without compositionend. Left waiting, the browser would edit the page itself:
  // Enter splits the row's own markup and nothing typed is saved. Take over what is on screen instead.
  function settle(commit?:string): void {
    const at = composition;
    const text = at && enabled() ? commit ?? composedText(at) : '';
    if (at) save.compose();
    composing = false;
    composition = null;
    root.classList.remove('le-composing');
    if (!at || !enabled()) { if (!at) draw(lastSelection ?? undefined); return; }
    if (text) insertText(at, text, true);
    draw(text ? lastSelection ?? at : at);
  }

  function composedText({ start, end }: EditorSelection): string {
    const row = model.rows[start.index];
    const el = rowText(root, model.rows, start.index)?.cloneNode(true) as HTMLElement | undefined;
    if (start.index !== end.index || !editable(row) || !el) return composed;
    el.querySelectorAll('.mi-math-preview').forEach(preview => preview.remove());
    const shown = (el.textContent ?? '').replace(/\u00a0/g, ' ');
    const before = plainText(row.text).replace(/\u00a0/g, ' ');
    // Nothing was typed: putting the selected text back would only strip its formatting.
    if (shown === before) return '';
    const tail = before.slice(end.offset);
    return shown.length >= start.offset + tail.length && shown.startsWith(before.slice(0, start.offset)) && shown.endsWith(tail)
      ? shown.slice(start.offset, shown.length - tail.length) : composed;
  }

  function breakLine(selection: EditorSelection): boolean {
    if (!allowEdit(selection,'enter')) return false;
    if (editCode(selection,'\n')) return true;
    const mathCaret = math.replace(selection, '\n');
    if (mathCaret) { changed(mathCaret); return true; }
    const row = model.rows[selection.start.index];
    if (date === ctx.today && editable(row) && !composing && !composingRelease)
      ctx.guideLine?.(root, () => !!plainText(row.text).trim(), true);
    if (note && editable(row) && row.kind === 'p' && !row.depth && !row.link && !row.mark &&
        samePoint(selection.start,selection.end) && selection.start.offset === 3 && plainText(row.text) === '```') {
      const code = readDocument(['```','','```'].join(model.eol)).rows[0];
      code.eol = row.eol;
      model.rows.splice(selection.start.index,1,code);
      changed(caret(selection.start.index),false,undefined,selection);
      return true;
    }
    if (editable(row) && row.kind === 'p' && !row.depth && !row.link && !row.mark &&
        samePoint(selection.start,selection.end) && selection.start.offset === 3 && plainText(row.text) === '---') {
      // A leading pair of dash rules would be parsed as frontmatter on reopen.
      const divider = readDocument('***').rows[0];
      divider.eol = model.eol;
      model.rows.splice(selection.start.index,1,divider,makeRow({},row.eol));
      changed(caret(selection.start.index+1),false,undefined,selection);
      return true;
    }
    if (editable(row) && !row.link && samePoint(selection.start,selection.end)) {
      const chars = styledChars(row.text);
      if (linkAddress(chars,selection.start.offset)) row.text = serializeInline(chars);
    }
    changed(runStructural('enter', model, selection, folds),false,undefined,selection,'');
    return true;
  }

  function onKey(event: KeyboardEvent, replayed = false): void {
    if (!replayed && (root.ownerDocument.querySelector('.menu.mi-overlay') || event.target !== root.ownerDocument.activeElement)) return;
    if (excel.key(event) || dndFix(event)?.closest('.mi-editor') !== shell) return;
    if (event.isComposing || event.keyCode === 229) return;
    if (composing) settle();
    if (!enabled()) return;
    const target = dndFix(event);
    if (target?.matches('[data-toc-select]') && (event.key === 'Delete' || event.key === 'Backspace')) {
      event.preventDefault();
      event.stopPropagation();
      const index = currentRowAction(target);
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || model.rows[index]?.type !== 'raw') return;
      model.rows.splice(index,1);
      if (!model.rows.some(editable)) model.rows.push(makeRow());
      root.focus({preventScroll:true});
      const next = model.rows.findIndex((row,i) => i >= index && editable(row));
      changed(caret(next >= 0 ? next : model.rows.findIndex(editable)));
      return;
    }
    if (target !== root) return;
    if (selectedImage && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey &&
        (event.code === 'KeyX' || event.code === 'KeyC')) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) selectedImage.copy(event.code === 'KeyX');
      return;
    }
    if ((event.key === 'Backspace' || event.key === 'Delete') &&
        (selectedImage || deletingImage || (event.repeat && imageKey === event.key))) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        imageKey = event.key;
        selectedImage?.remove();
      }
      return;
    }
    if (selectedImage && (/^(Escape|Arrow.*|Home|End|PageUp|PageDown|Tab)$/.test(event.key) ||
        ((event.ctrlKey || event.metaKey) && event.code === 'KeyA'))) {
      selectedImage.clear();
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); return; }
    }
    const action = keyAction(event, shortcuts);
    const navigation = event.key.startsWith('Arrow') || event.key==='Home' || event.key==='End';
    if (quiet && replayed && (navigation || event.ctrlKey && event.code==='KeyA')) {
      // Never call Selection.modify on the pane the user just switched to.
      lastSelection=null;
      return;
    }
    if (!replayed && (!event.altKey || action) && (navigation || event.code==='KeyA' && event.ctrlKey ||
        event.key === 'Enter' || action && !['undo','redo','esc'].includes(action)) && afterHistory(()=>onKey(event,true))) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.code === 'KeyA') {
      event.preventDefault();
      if (folds.size) {
        folds.clear();
        redrawFolds();
      }
      selectAll(root);
      return;
    }
    const completionKey = completion && ['ArrowUp', 'ArrowDown', 'Enter', 'Tab', 'Escape'].includes(event.key);
    const shiftEnter = event.key === 'Enter' && event.shiftKey && !event.altKey && !event.ctrlKey;
    const documentEdge = event.ctrlKey && !event.metaKey && !event.altKey &&
      (event.key === 'Home' || event.key === 'End');
    // Chromium can stop on a fold badge or its non-editable button.
    if (folds.size && !event.altKey && !event.ctrlKey && !event.metaKey &&
        (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      const range = currentSelection();
      if (range && (event.shiftKey || samePoint(range.start,range.end))) {
        const point = range.backward ? range.start : range.end;
        const row = model.rows[point.index], left = event.key === 'ArrowLeft';
        if (editable(row) && point.offset === (left ? 0 : visibleLength(row))) {
          let index = point.index + (left ? -1 : 1);
          while (shown[index]?.hidden) index += left ? -1 : 1;
          const other = model.rows[index];
          if (!other || editable(other)) {
            event.preventDefault();
            if (other) place(withFocus(range,{index,offset:left ? visibleLength(other) : 0},event.shiftKey));
            return;
          }
        }
      }
    }
    if (!action && !completionKey && !shiftEnter && !documentEdge) {
      if (replayed && navigation) moveCaret(event);
      return;
    }
    if (edge && (action==='enter' || shiftEnter)) {
      const object = edge.object;
      const index = beginEdge();
      if (object && index !== undefined) {
        event.preventDefault();
        event.stopPropagation();
        changed(caret(index));
        return;
      }
    }
    if (action === 'undo' || action === 'redo') {
      event.preventDefault();
      event.stopPropagation();
      return history(action === 'undo');
    }
    const selection = currentSelection() ?? (documentEdge ? caret(0) : null);
    if (!selection) {
      if (!shiftEnter && action !== 'delete' && action !== 'backspace' && action !== 'enter') return;
      event.preventDefault();
      return recoverCaret();
    }
    if (action === 'done' && math.contains(selection)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (action === 'indent' && editCode(selection,'  ')) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (documentEdge) {
      const end = event.key === 'End';
      let index = end ? model.rows.length - 1 : 0;
      if (note && !event.shiftKey) {
        event.preventDefault();
        event.stopPropagation();
        documentBoundary(end);
        revealCaret();
        return;
      }
      while (model.rows[index] && (shown[index].hidden || !editable(model.rows[index]) && !codeBody(model.rows[index]))) index += end ? -1 : 1;
      const row = model.rows[index];
      if (!row) return;
      const length = editable(row) ? visibleLength(row) : codeBody(row)?.text.length ?? 0;
      event.preventDefault();
      event.stopPropagation();
      place(withFocus(selection, { index, offset: end ? length : 0 }, event.shiftKey));
      revealCaret();
      return;
    }
    if (completionKey && completion) {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') {
        if (completion.picker) dismissed = {row:model.rows[completion.index].id,start:completion.start};
        hideCompletion();
      }
      else if (event.key === 'Enter' || event.key === 'Tab') chooseCompletion(completion.active);
      else {
        const { entries, active } = completion;
        selectOption((active + (event.key === 'ArrowDown' ? 1 : -1) + entries.length) % entries.length);
      }
      return;
    }
    if (!action) {
      if (shiftEnter) {
        event.preventDefault();
        breakLine(selection);
      }
      return;
    }
    if (action === 'previous' || action === 'next') {
      const point = selection.backward ? selection.start : selection.end;
      const direction = action === 'previous' ? -1 : 1;
      const block = codeBody(model.rows[point.index]);
      if (!(block && point.offset === (direction > 0 ? block.text.length : 0)) &&
          !atVisualEdge(root, model.rows, point, direction)) return;
      let next = point.index + direction;
      while (model.rows[next] && (shown[next].hidden || !editable(model.rows[next]) && !codeBody(model.rows[next]))) next += direction;
      if (block && !model.rows[next] && direction > 0 && !event.shiftKey) {
        event.preventDefault();
        firstLine();
        return;
      }
      const adjacent = model.rows[next];
      if (!adjacent) {
        const row = model.rows[point.index];
        if (folds.size && editable(row)) {
          event.preventDefault();
          place(withFocus(selection,{index:point.index,offset:direction < 0 ? 0 : visibleLength(row)},event.shiftKey));
        }
        return;
      }
      const length = editable(adjacent) ? visibleLength(adjacent) : codeBody(adjacent)?.text.length ?? 0;
      event.preventDefault();
      event.stopPropagation();
      const destination = withFocus(selection, { index: next,
        offset: Math.min(point.offset, length) }, event.shiftKey);
      math.sync(destination);
      place(destination);
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (action === 'esc') {
      if ([popup, toolbar].some(el => !el.hidden && !el.inert)) {
        [popup, toolbar].forEach(hideWithMotion);
        return;
      }
      if (root.closest('.mi-month-edit')) root.dispatchEvent(new CustomEvent('mi-close-month-editor', { bubbles: true }));
      else if (!samePoint(selection.start, selection.end)) place(caret(selection.end.index, selection.end.offset));
      else { root.blur(); clearCaret(root); }
    } else if (action === 'backspace' || action === 'delete') deletion(action, selection);
    else if (action === 'enter') breakLine(selection);
    else if (action === 'promote') void promoteRow(selection);
    else if (action === 'date' || action === 'time') insertText(selection, action === 'date' ? ctx.today : time.format(new Date()));
    else if (tools.some(([op]) => op === action)) applyFormat(action, selection, true);
    else structuralEdit(action,selection);
  }

  // Obsidian consumes its own shortcuts before the DOM keydown reaches the editor.
  root.addEventListener('focus', () => {
    shortcuts = ctx.data.state('shortcuts', true);
    // Closing the menu brings the focus back before the new choice is stored.
    if (!savingFormat) formatEnabled = ctx.data.state('editor-paste-format', true);
    (view as Window & typeof globalThis).CSS?.highlights?.delete('mi-held');
    queueMicrotask(() => {
      if (root.ownerDocument.activeElement !== root || composing) return;
      const left = edgeLeft, page = root.closest<HTMLElement>('.mi-note[data-given-caret]');
      edgeLeft = undefined;
      // No line holds this caret, so the browser cannot bring it back, and the next letters would be lost.
      if (left && !edge && page && left.index <= model.rows.length) {
        behind = undefined;
        keepScroll(page,() => showEdge(left.index,left.object));
        return;
      }
      // Chromium puts the caret at the top of a page that has none. A click still places its own afterwards.
      // Text selected right after the focus, as Ctrl+A does, is newer than the remembered caret.
      const now = behind && currentSelection();
      if (behind && !(now && !samePoint(now.start,now.end)) && model.rows[behind.start.index] && model.rows[behind.end.index] && !edge && !selectedImage)
        place(visibleRange(model.rows,shown,behind));
      behind = undefined;
      math.sync(currentSelection());
    });
  }, bind);
  const app = (view as Window & { app?: App }).app;
  if (app) {
    const scope = new Scope(app.scope);
    scope.register(['Mod'],'F',event=>{ if (findShortcut(document,event)) return false; });
    scope.register([], 'Escape', event => {
      if (selectedImage) { onKey(event); return false; }
      if (event.target !== root || !root.closest('.mi-month-edit') || completion) return;
      if (!composing && !event.isComposing && event.keyCode !== 229)
        root.dispatchEvent(new CustomEvent('mi-close-month-editor', {bubbles:true}));
      return false;
    });
    scope.register(null, null, event => {
      if (pageCommand(root,event,()=>resume.get(root)?.start())) return false;
      if (!composing && !composingRelease && root.contains(root.ownerDocument.activeElement) && routePaletteKey(event, ctx)) return false;
      if (findShortcut(document,event)) return false;
      if (dndFix(event)?.closest('[data-excel-slot]')) {
        if (excel.key(event, true) && event.defaultPrevented) return false;
        return;
      }
      if (event.target !== root || !(event.ctrlKey || event.metaKey || event.altKey)) return;
      // The page put the caret here by itself, so the page's own shortcut still means the page.
      if (root.closest('[data-given-caret]') && (event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey &&
          (event.code === 'Period' || event.code === 'Comma')) {
        if (event.code === 'Period') ctx.action('density');
        event.preventDefault();
        return false;
      }
      if (!keyAction(event, shortcuts) && !(selectedImage && (event.code === 'KeyX' || event.code === 'KeyC'))) return;
      onKey(event);
      if (event.defaultPrevented) return false;
    });
    bindEditorScope(app,scope,root,abort.signal);
  }
  root.addEventListener('keydown', event => {
    // The shortcut that follows may open a dialog, which takes the caret away before the blur event.
    if (['Alt','Control','Meta'].includes(event.key) && !composing && !replays) lastSelection = currentSelection() ?? lastSelection;
  }, { ...bind, capture: true });
  root.addEventListener('keydown', onKey, { ...bind, capture: true });
  root.addEventListener('keyup', event => { if (event.key === imageKey) imageKey = ''; }, bind);
  function acceptInput(event: InputEvent, replayed = false) {
    if (dndFix(event)?.closest('[data-excel-slot]') || dndFix(event)?.closest('.mi-editor') !== shell) return;
    if (!replayed && root.ownerDocument.querySelector('.menu.mi-overlay')) { event.preventDefault(); return; }
    // Chromium can commit an empty-line preedit as ordinary text without compositionend.
    // Replace the preedit at its original range before the browser appends a second copy.
    if (composing && !event.isComposing && event.inputType==='insertText' && event.data!==null) {
      event.preventDefault();
      settle(event.data);
      return;
    }
    if (composing || composingRelease || event.isComposing) {
      if (event.inputType !== 'insertParagraph' && event.inputType !== 'insertLineBreak') return;
      // Never let the browser split a row. Finish the composition first, then break the line.
      event.preventDefault();
      if (composing) settle();
      queueMicrotask(() => {
        const selection = enabled() && !composing ? currentSelection() : null;
        if (selection) breakLine(selection);
      });
      return;
    }
    event.preventDefault();
    if (!enabled() || (!replayed && root.ownerDocument.activeElement !== root)) return;
    if (!replayed && afterHistory(()=>acceptInput(event,true))) return;
    if (event.inputType.startsWith('insert')) beginEdge();
    if ((selectedImage || deletingImage) && (event.inputType === 'deleteContentBackward' || event.inputType === 'deleteContentForward')) {
      if (root.ownerDocument.activeElement === root) selectedImage?.remove();
      return;
    }
    const selection = currentSelection();
    if (!selection) return recoverCaret();
    if (!selection.whole && event.inputType === 'insertText' && event.data && typedList(selection, event.data)) return;
    if (event.inputType !== 'insertText') prefix = undefined;
    if (event.inputType === 'insertText' || event.inputType === 'insertReplacementText') {
      if (event.data !== null) insertText(selection, event.data, true);
    } else if (event.inputType === 'insertParagraph' || event.inputType === 'insertLineBreak') {
      breakLine(selection);
    } else if (event.inputType.startsWith('delete') && event.inputType !== 'deleteByCut') {
      deletion(event.inputType.endsWith('Forward') ? 'delete' : 'backspace', selection, event.inputType.includes('Word'));
    } else if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') history(event.inputType === 'historyUndo');
  }
  root.addEventListener('beforeinput', acceptInput, bind);
  // A view switch can move focus away and leave the caret here. The browser would then write into the page only.
  document.addEventListener('beforeinput', event => {
    const target = event.target as HTMLElement;
    // A focused menu is not editable, so the browser would write at the caret behind it.
    if (target.closest('.menu.mi-overlay') && !target.isContentEditable && !target.matches('input, textarea')) { event.preventDefault(); return; }
    if (event.inputType !== 'insertText' || !event.data || target !== root.ownerDocument.activeElement ||
        target !== root.closest('.mi-root') || !root.getClientRects().length || root.ownerDocument.querySelector('.menu.mi-overlay')) return;
    const selection = !composing && enabled() ? currentSelection() : null;
    if (!selection) return;
    event.preventDefault();
    root.focus({ preventScroll: true });
    insertText(selection, event.data, true);
  }, { ...bind, capture: true });
  root.addEventListener('input', event => {
    // The browser already applied this edit because a composition looked active, but it was not part of one.
    if (composing && !(event as InputEvent).isComposing && dndFix(event)?.closest('.mi-editor') === shell) settle();
  }, bind);
  root.addEventListener('compositionstart', event => {
    if (dndFix(event)?.closest('[data-excel-slot]') || dndFix(event)?.closest('.mi-editor') !== shell) return;
    beginEdge();
    prefix = undefined;
    composition = enabled() ? currentSelection() : null;
    if (composition && !allowEdit(composition)) {
      // Chromium owns a non-cancelable preedit. Keep it out of the draft.
      const focus = composition.backward ? composition.start : composition.end;
      place(caret(focus.index,focus.offset));
      composition = null;
      composing = true;
      return;
    }
    // Let Chromium compose inside one text node. Replace the saved range only at commit.
    if (composition && composition.start.index !== composition.end.index)
      place(caret(composition.start.index,composition.start.offset));
    if (composition) save.compose(save.draft ?? initialText);
    composing = true;
    composed = '';
    if (date) root.classList.add('le-composing');
  }, bind);
  root.addEventListener('compositionupdate', event => {
    if (dndFix(event)?.closest('[data-excel-slot]') || dndFix(event)?.closest('.mi-editor') !== shell) return;
    composed = event.data ?? '';
    if (composition) {
      // Work on a copy: Chromium owns the live range until compositionend.
      const {start,end} = composition;
      const active = model.rows[start.index];
      if (!composition.whole && samePoint(start,end) && editable(active)) {
        const text = sliceInline(active.text,0,start.offset)+escapePlain(composed)+sliceInline(active.text,start.offset);
        save.compose(writeActiveRow(start.index,{...active,text}));
        refreshCompletion(composition,composed);
        return;
      }
      const copy = {...model,rows:model.rows.map(row=>({...row}))};
      const row = copy.rows[start.index];
      const block = codeBody(row);
      if (row?.type==='raw' && block && start.index===end.index) {
        replaceCode(row,block,start.offset,end.offset,composed);
      } else {
        const at = removeSelection(copy,composition);
        if (at) {
          const line = copy.rows[at.index] as EditableRow;
          line.text = sliceInline(line.text,0,at.offset)+escapePlain(composed)+sliceInline(line.text,at.offset);
        }
      }
      save.compose(writeDocument(copy));
    }
    if (composition && samePoint(composition.start, composition.end)) refreshCompletion(composition, event.data ?? '');
  }, bind);
  root.addEventListener('compositionend', event => {
    if (!composing || dndFix(event)?.closest('[data-excel-slot]')) return;
    composing = false;
    composingRelease = true;
    const selection = composition;
    composition = null;
    queueMicrotask(() => {
      composingRelease = false;
      root.classList.remove('le-composing');
      if (selection) save.compose();
      if (!enabled()) return;
      if (!selection) { draw(lastSelection ?? undefined); return; }
      if (event.data) insertText(selection, event.data, true);
      else draw(selection);
      void save.changedOutside();
      const current = currentSelection();
      if (current) refreshCompletion(current);
    });
  }, bind);
  root.addEventListener('blur', event => {
    prefix = undefined;
    hideCompletion();
    if (composing) {
      // Do not pull focus back while it is leaving.
      quiet = true;
      try { settle(); } finally { quiet = false; }
    }
    math.sync(null);
    // A dialog takes the page's caret into its own field before this event.
    const left = composing ? null : currentSelection() ?? lastSelection;
    void flush();
    queueMicrotask(() => {
      // A click moves the focus only after this event.
      const to = event.relatedTarget as Element | null ?? root.ownerDocument.activeElement;
      if (closed || composing || !(root.contains(to) ? to!.matches('.tchip,td[data-excel-row],[data-editor=done]') :
          to?.closest('.mi-peek,dialog,.modal-container,.menu,.le [data-editor=done]'))) return;
      // Korean input goes to the page's caret, not to the focus, and would write behind the panel.
      const at = currentSelection();
      if (!at) {
        if (left) lastSelection = behind = left;
        return;
      }
      const native = root.ownerDocument.getSelection();
      const win = view as Window & typeof globalThis;
      if (native?.rangeCount && !native.isCollapsed) win.CSS?.highlights?.set('mi-held',new win.Highlight(native.getRangeAt(0).cloneRange()));
      native?.removeAllRanges();
      lastSelection = behind = at;
    });
  }, { ...bind, capture: false });

  registerPptTarget(root,{
    get path() { return path; },
    current:()=>root.isConnected && enabled() && !composing && !composingRelease && !selectedImage ?
      writeDocument(model) : undefined,
    insert(selection,md) {
      root.focus({preventScroll:true});
      const anchor = selection ? model.rows[selection.start.index] : undefined;
      if (selection && anchor && !editable(anchor) && samePoint(selection.start,selection.end))
        return insertAfterBlock(selection.start.index,md);
      if (selection && samePoint(selection.start,selection.end) && !selection.start.offset && editable(anchor)) {
        // Keep the original list marker, issue and heading on the line after the cards.
        const cards = md.split('\n').map(text => makeRow({text,depth:anchor.depth},model.eol));
        model.rows.splice(selection.start.index,0,...cards);
        changed(caret(selection.start.index + cards.length));
      } else {
        if (!selection) model.rows.push(makeRow());
        insertMarkdown(selection ?? caret(model.rows.length-1),md,true);
      }
    },
  },abort.signal);

  root.addEventListener('paste', event => {
    if (root.ownerDocument.querySelector('.menu.mi-overlay')) { event.preventDefault(); return; }
    if (dndFix(event)?.closest('[data-excel-slot]') || dndFix(event)?.closest('.mi-editor') !== shell) return;
    event.preventDefault();
    event.stopPropagation();
    if (!enabled() || root.ownerDocument.activeElement !== root || !event.clipboardData || composing || composingRelease) return;
    beginEdge();
    const selection = currentSelection();
    if (!selection && model.rows.length) return recoverCaret();
    const embed = event.clipboardData.getData('text/plain');
    const blocks = /[\r\n\t]/.test(embed) || /<table[\s>]/i.test(event.clipboardData.getData('text/html'));
    if (selection && !allowEdit(selection,blocks ? 'structure' : 'range')) return;
    if (selection && embed && editCode(selection,embed)) return;
    const files = noteFiles(event.clipboardData,true,note);
    if (files.some(file => isPresentation(file.name))) {
      if (ctx.officeEnabled === false || selectedImage) return;
      // Folder conversion flushes every open column, including this one. Never enqueue it on imageSequence.
      void offerPpt(root,owner,selection,files).catch(error => notify(error,'파일을 읽지 못했어요. 파일 위치를 확인하세요.'));
      return;
    }
    if (!selectedImage && !event.clipboardData.getData('application/x-mi-lines') &&
        (selection ? samePoint(selection.start, selection.end) : !model.rows.length) &&
        embed.startsWith('![[') && parseImage(embed) && !/[\r\n]/.test(embed)) {
      const expected = writeDocument(model);
      const anchor = selection && model.rows[selection.start.index];
      imageSequence = Promise.all([imageSequence,promotions]).then(async () => {
        if (!await save.flush() || !enabled() || composing || composingRelease || selectedImage || save.dirty ||
            !samePasteTarget(selection,anchor,expected)) {
          ctx.notify('붙여넣을 위치가 바뀌었어요. 그림을 다시 붙여넣으세요.');
          return;
        }
        quiet = !root.isConnected;
        try { pasteEmbed(selection,embed); } finally { quiet = false; }
        await save.flush();
      }).catch(error=>notify(error,'그림을 붙여넣지 못했어요. 다시 시도하세요.'));
      return;
    }
    if (!selection) return recoverCaret();
    if (embed && math.inBlock(selection.start.index)) {
      const mathCaret = math.replace(selection, embed);
      if (mathCaret) { changed(mathCaret); return; }
    }
    const own = event.clipboardData.getData('application/x-mi-lines');
    const tableSource = !!tableClipboardSource(event.clipboardData);
    if (!tableSource && !/^ {0,3}(?:\x60{3,}|~{3,})/m.test(own) && excel.paste(event.clipboardData, selection.start.index, formatEnabled)) return;
    const image = clipboardImage(event.clipboardData);
    const anchor = model.rows[selection.start.index];
    if (image && editable(anchor)) {
      const expected = writeDocument(model);
      imageSequence = imageSequence.then(async () => {
        const md = await attachClipboardImage(ctx.data, image);
        if (!samePasteTarget(selection,anchor,expected))
          return ctx.notify('붙여넣을 위치가 바뀌었어요. 첨부한 이미지를 다시 선택하세요.');
        quiet = !root.isConnected;
        try { insertMarkdown(selection,md,true); } finally { quiet = false; }
      }).catch(error => notify(error, '이미지를 붙여넣지 못했어요. 다시 시도하세요.'));
    } else {
      insertMarkdown(selection, clipboardMarkdown(document, event.clipboardData, formatEnabled), false, tableSource);
    }
  }, bind);
  function samePasteTarget(selection: EditorSelection | null, anchor: Row | null, expected: string) {
    if (writeDocument(model) !== expected || (selection && model.rows[selection.start.index] !== anchor)) return false;
    // A detached pane has no DOM range. Its captured range still belongs to the unchanged model.
    if (!root.isConnected) return true;
    if (root.ownerDocument.activeElement !== root) return false;
    const current = currentSelection();
    return selection ? current && samePoint(selection.start,current.start) && samePoint(selection.end,current.end) : !model.rows.length;
  }
  function pasteEmbed(selection: EditorSelection | null, embed: string) {
    if (selection) {
      const anchor = model.rows[selection.start.index];
      // Keep the original line intact at its start, including task markers and issue ownership.
      if (selection.start.offset === 0 && editable(anchor)) {
        model.rows.splice(selection.start.index, 0, makeRow({ text: embed, depth: anchor.depth }, model.eol));
        changed(caret(selection.start.index + 1));
      } else insertMarkdown(selection, embed, true);
    } else if (!model.rows.length) {
      model.rows.push(makeRow({ text: embed }));
      changed();
    }
  }
  function copy(event: ClipboardEvent): void {
    if (dndFix(event)?.closest('[data-excel-slot]') || dndFix(event)?.closest('.mi-editor') !== shell) return;
    if (selectedImage && root.ownerDocument.activeElement === root) {
      event.preventDefault();
      event.stopPropagation();
      selectedImage.copy(event.type === 'cut');
      return;
    }
    const range = currentSelection();
    if (!range || !range.whole && samePoint(range.start, range.end) || !event.clipboardData) return;
    if (!allowEdit(range)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const code = !range.whole && range.start.index === range.end.index && codeBody(model.rows[range.start.index]);
    const selected = model.rows.slice(range.start.index, range.end.index + 1);
    const lines = code ? [code.text.slice(range.start.offset,range.end.offset)] : selected.map((row, index, rows) => {
      if (!range.whole && row.type === 'raw') {
        const block = codeBody(row);
        if (block && !index && range.start.offset) return block.text.slice(range.start.offset);
        if (block && index === rows.length-1 && range.end.offset < block.text.length) return block.text.slice(0,range.end.offset);
      }
      if (!editable(row)) return rowSource(row);
      const from = index === 0 ? range.start.offset : 0;
      const to = index === rows.length - 1 ? range.end.offset : visibleLength(row);
      return from === 0 && to === visibleLength(row) ? rowSource(row) : sliceInline(row.text, from, to);
    });
    const html = !code && tableSelectionHtml(selected, lines);
    const source = html ? lines.map((line, i) => line + rowSeparator(selected[i], selected[i+1], '\n')).join('\n') : lines.join('\n');
    event.clipboardData.setData('text/plain', source);
    event.clipboardData.setData('application/x-mi-lines', source);
    if (html) event.clipboardData.setData('text/html', html);
    event.preventDefault();
    event.stopPropagation();
    if (event.type === 'cut') deletion('delete', range);
  }
  root.addEventListener('copy', copy, bind);
  root.addEventListener('cut', copy, bind);

  function imageRange(text:string,control:HTMLElement) {
    const index = control.closest<HTMLElement>('[data-picture]')?.dataset.picture;
    if (index === undefined) return parseImage(text) ? {start:0,end:text.trimEnd().length,offset:0} : undefined;
    const spans: {start:number;end:number}[] = [];
    let n = 0;
    const offset = styledChars(text,spans).findIndex(char=>char.atom?.kind === 'image' && n++ === Number(index));
    return spans[offset] && {...spans[offset],offset};
  }

  function selectImage(target: HTMLElement): ImageSelection | undefined {
    const row = model.rows[currentRowAction(target)];
    const control = target.closest('.le-image')?.querySelector<HTMLElement>('[data-editor="select-image"]');
    if (!control || row?.type !== 'line' || !enabled() || composing || deletingImage) return;
    const range = imageRange(row.text,control);
    if (!range) return;
    selectedImages.get(owner)?.clear();
    const { id, text } = row;
    const selection: ImageSelection = {
      valid: () => selectedImage === selection && enabled() && !composing && !composingRelease &&
        root.isContentEditable && root.getClientRects().length > 0 && control.isConnected &&
        model.rows[currentRowAction(control)] === row && row.id === id && row.text === text,
      clear() {
        if (selectedImage !== selection) return;
        cancelImageDrag?.();
        selectedImage = undefined;
        if (selectedImages.get(owner) === selection) selectedImages.delete(owner);
        control.setAttribute('aria-pressed', 'false');
      },
      copy(cut) {
        if (copyingImage || deletingImage || !selection.valid()) return;
        copyingImage = true;
        void writeImageClipboard(document, text.slice(range.start,range.end), control.querySelector('img'))
          .then(() => { if (cut) selection.remove(); })
          .catch(() => ctx.notify('클립보드에 쓰지 못했어요. 권한을 확인하고 다시 시도하세요.'))
          .finally(() => { copyingImage = false; });
      },
      remove() {
        if (deletingImage || !selection.valid()) return;
        void editImage(selection, row, undefined, control);
      },
    };
    selectedImages.set(owner, selection);
    selectedImage = selection;
    lastSelection = null;
    hideCompletion();
    hideWithMotion(toolbar);
    root.focus({ preventScroll: true });
    clearCaret(root);
    control.setAttribute('aria-pressed', 'true');
    return selection;
  }

  async function editImage(selection: ImageSelection, row: EditableRow, gap?: number, control?:HTMLElement) {
    deletingImage = true;
    try {
      // Commit preceding typing separately, then revalidate after any asynchronous save or reload.
      if (!await flush() || !selection.valid()) return;
      await save.changedOutside();
      if (!selection.valid() || save.dirty || save.state !== 'saved') return;
      const index = model.rows.indexOf(row);
      if (index < 0) return;
      if (gap !== undefined) {
        if (!allowEdit(caret(index),'structure',gap)) return;
        if (!moveImageRow(model, row.id, gap)) return;
        selection.clear();
        changed();
        await save.flush();
        return;
      }
      if (control?.closest('[data-picture]')) {
        const range = imageRange(row.text,control);
        if (!range || !allowEdit(caret(index))) return;
        row.text = row.text.slice(0,range.start) + row.text.slice(range.end);
        selection.clear();
        root.focus({preventScroll:true});
        changed(caret(index,range.offset));
        await save.flush();
        return;
      }
      if (!removeImageRow(model, row.id)) return;
      const visible = foldPlan(model.rows, folds);
      let next = index;
      while (next < model.rows.length && (visible[next].hidden || !editable(model.rows[next]))) next++;
      let previous = index - 1;
      while (previous >= 0 && (visible[previous].hidden || !editable(model.rows[previous]))) previous--;
      const prior = model.rows[previous];
      const focus = next < model.rows.length ? caret(next) :
        editable(prior) ? caret(previous, visibleLength(prior)) : undefined;
      selection.clear();
      root.focus({ preventScroll: true });
      changed(focus);
      await save.flush();
    } catch (error) {
      notify(error, '이미지를 편집하지 못했어요. 본문을 확인하고 다시 시도하세요.');
    } finally {
      deletingImage = false;
    }
  }

  function resizeImage(index:number,value:string,control:HTMLElement):void {
    const row = model.rows[index];
    if (row?.type !== 'line' || !control.isConnected || !allowEdit(caret(index))) return;
    const range = imageRange(row.text,control);
    if (!range) return;
    const {start,end} = range;
    selectedImage?.clear();
    row.text = row.text.slice(0,start) + resizeEmbed(row.text.slice(start,end),value) + row.text.slice(end);
    root.focus({preventScroll:true});
    changed();
  }

  function firstLine(): void {
    if (!enabled()) return;
    model.rows.push(makeRow());
    root.focus({preventScroll:true});
    draw(caret(model.rows.length-1));
  }

  mode?.addEventListener('click', event => {
    const choice = dndFix(event)?.closest<HTMLElement>('[data-editor]')?.dataset.editor;
    if (!choice || busy || composing) return;
    selectedImage?.clear();
    raw = choice === 'raw';
    ribbon.el.hidden = raw;
    excel.add.hidden = raw;
    root.hidden = raw;
    source.hidden = !raw;
    editButton?.classList.toggle('on', !raw);
    rawButton?.classList.toggle('on', raw);
    editButton?.setAttribute('aria-pressed', String(!raw));
    rawButton?.setAttribute('aria-pressed', String(raw));
    hideCompletion();
    [toolbar, popup].forEach(hideWithMotion);
    if (raw) {
      source.textContent = writeDocument(model);
      void flush();
    }
  }, bind);

  /** Where the caret was when a checkbox was pressed. Cancelling the press would keep it, but would stop drags from the mark. */
  let pressed: EditorSelection | undefined;
  shell.addEventListener('mousedown', event => {
    if (dndFix(event)?.closest('.ftb,.le-link-complete,.le-promote,.le-f')) event.preventDefault();
    const doc = root.ownerDocument, active = doc.activeElement as HTMLElement | null;
    const mark = !event.button && dndFix(event)?.closest('[data-editor=done]');
    const chip = !event.button && dndFix(event)?.closest<HTMLElement>('.tchip');
    // Coming from a table cell, the page has no caret to go back to. Closing the detail then lands on the pressed line.
    if (chip && active !== root && root.contains(active) && !behind) {
      const index = currentRowAction(chip), row = model.rows[index];
      if (row && editable(row)) behind = caret(index,row.text.length);
    }
    pressed = mark && active === root ? currentSelection() ?? undefined : undefined;
    if (mark && active?.matches('.le')) {
      // The day being written keeps the keyboard, also when the mark of another day is clicked or dragged.
      const done = new AbortController();
      const held = active === root ? currentSelection() ?? lastSelection : null;
      const giveBack = (ended: Event) => {
        done.abort();
        // A cancelled drag changes nothing, so the caret goes back even if the focus left before it was remembered.
        if (held && ended.type === 'dragend' && doc.activeElement !== root) behind ??= held;
        if (active.isConnected && doc.activeElement !== active) active.focus({preventScroll:true});
      };
      for (const type of ['click','drop','dragend']) doc.addEventListener(type,giveBack,{signal:done.signal});
      doc.addEventListener('mousedown',()=>done.abort(),{signal:done.signal,capture:true});
    }
    if (!date || event.button || event.target !== root || composing || !enabled()) return;
    let index = model.rows.length - 1;
    while (index >= 0 && shown[index]?.hidden) index--;
    const last = root.querySelectorAll<HTMLElement>('.le-l:not([hidden])');
    if (index < 0 || event.clientY < (last[last.length - 1]?.getBoundingClientRect().bottom ?? 0)) return;
    event.preventDefault();
    startInput('',false);
  }, bind);
  shell.addEventListener('click', event => {
    const target = dndFix(event);
    if (target?.closest('[data-excel-slot]') || target?.closest('.mi-editor') !== shell) return;
    if (!raw && !model.rows.some(editable) && (target === root || target === shell)) {
      firstLine();
      return;
    }
    const link = target?.closest<HTMLElement>('[data-link]');
    if (link) {
      event.preventDefault();
      if (event.ctrlKey || event.metaKey || event.detail === 0) followLink(ctx, link.dataset.link!);
      return;
    }
    const control = target?.closest<HTMLElement>('button[data-editor]');
    if (!control) return;
    const index = currentRowAction(control);
    const row = model.rows[index];
    switch (control.dataset.editor) {
      case 'select-image': selectImage(control); break;
      case 'first': firstLine(); break;
      case 'promote': if (date && index >= 0) void promoteRow(caret(index),true); break;
      case 'issue':
        ctx.select({ issue: control.dataset.issue! });
        ctx.open('inspector', control.dataset.issue);
        break;
      case 'done':
        if (pressed && root.ownerDocument.activeElement !== root && enabled() &&
            model.rows[pressed.start.index] && model.rows[pressed.end.index]) {
          root.focus({preventScroll:true});
          place(visibleRange(model.rows,shown,pressed));
        }
        pressed = undefined;
        if (date && editable(row) && row.link && control.classList.contains('jr-check')) {
          const id = row.link;
          const done = control.querySelector('.mi-ring')?.getAttribute('data-status') === 'done';
          const issue = ctx.data.issues.get(id);
          const mark = !done ? 'x' : issue?.mark === 'star' ? '*' : issue?.mark === 'urgent' ? '!' : ' ';
          // Saving the line updates the issue too, and the next line takes text meanwhile.
          if (issue && row.mark !== mark && save.state !== 'conflict' && !pendingTasks.has(row)) {
            if (!enabled() || composing || composingRelease) break;
            const at = root.ownerDocument.activeElement === root ? currentSelection() : undefined;
            row.mark = mark;
            changed(at ?? undefined);
            void flush();
            break;
          }
          void journalAction(() => ctx.patchIssue(id,{status:done ? 'todo' : 'done'}));
        } else if (enabled() && !composing && !composingRelease) {
          const at = root.ownerDocument.activeElement === root ? currentSelection() : null;
          structuralEdit('done',caret(index));
          if (at && root.ownerDocument.activeElement === root) place(at);
        }
        break;
      case 'fold': {
        if (!row || !enabled() || composing || composingRelease) break;
        const position = currentSelection() ?? lastSelection;
        if (folds.has(row.id)) folds.delete(row.id); else if (shown[index].count) folds.add(row.id);
        const focused = root.ownerDocument.activeElement?.closest('.le');
        if (focused && focused !== root) {
          redrawFolds();
          if (position) lastSelection = visibleRange(model.rows,shown,position);
        } else redrawFolds(position ?? caret(index,editable(row) ? visibleLength(row) : 0));
        break;
      }
      case 'width': if (enabled()) resizeImage(index,control.dataset.width!,control); break;
      case 'resize': {
        if (!enabled() || event.detail !== 0) break;
        const img = control.parentElement?.querySelector('img');
        if (img) resizeImage(index,String(img.width + 60),control);
        break;
      }
      case 'readonly': ctx.notify('이 블록은 읽기 전용이에요. 원문에서 확인하세요.'); break;
      case 'format':
        if (enabled() && lastSelection) applyFormat(control.dataset.format!, lastSelection);
        break;
      case 'complete': if (enabled()) chooseCompletion(Number(control.dataset.option)); break;
      case 'retry': void save.flush(); break;
      case 'mine': case 'outside': case 'both': {
        const choice = control.dataset.editor;
        const feedback = conflictFeedback(ctx,path,choice);
        conflict.inert = true;
        const resolve = async () => {
          await save.changedOutside();
          if (save.state==='conflict' && save.outside !== shownOutside) {
            showVersions();
            throw Error('바깥 글이 다시 바뀌었어요. 비교한 뒤 다시 고르세요.');
          }
          // Our own save made less than five minutes ago has no archive copy of its own.
          const dropped = choice === 'mine' ? save.outside : choice === 'outside' ? save.draft : null;
          if (save.state==='conflict' && dropped !== null) await ctx.data.keepVersion?.(path,dropped);
          if (choice === 'mine') await save.flush(true);
          else if (choice === 'outside') save.useOutside();
          else await save.keepBoth(feedback.copy);
          if (save.state==='saved') feedback.done();
        };
        void resolve().catch(error=>notify(error,'글을 저장하지 못했어요. 원문을 확인하세요.'))
          .finally(()=>{ conflict.inert = false; });
        break;
      }
      case 'compare': if (compare.hidden) showVersions(); else compare.hidden = true; break;
      case 'native':
        void flush().then(ok => { if (ok && !closed) ctx.source(path); });
        break;
    }
  }, bind);

  const sourceButton = document.createElement('div');
  sourceButton.className = 'le-source-actions';
  sourceButton.innerHTML = button('native', '원문 편집기로 열기', ' class="btn ghost"');
  source.before(sourceButton);
  sourceButton.hidden = true;
  mode?.addEventListener('click', () => { sourceButton.hidden = !raw; }, bind);

  root.addEventListener('pointerdown', start => {
    const control = dndFix(start)?.closest<HTMLElement>('[data-editor="select-image"]');
    if (!control || control.closest('[data-picture]') || start.button !== 0 || !start.isPrimary || start.pointerType !== 'mouse' ||
        !enabled() || composing || composingRelease || deletingImage) return;
    const row = model.rows[currentRowAction(control)];
    if (row?.type !== 'line') return;
    const drag = new AbortController();
    const options = { signal: drag.signal };
    let selection: ImageSelection | undefined;
    let marker: HTMLElement | undefined;
    function clearMarker() {
      marker?.removeAttribute('data-image-drop');
      marker = undefined;
    }
    function cancel() {
      clearMarker();
      cancelImageDrag = undefined;
      drag.abort();
      if (control!.hasPointerCapture(start.pointerId)) control!.releasePointerCapture(start.pointerId);
    }
    function locate(event: PointerEvent) {
      clearMarker();
      const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-row]');
      if (!target || target.parentElement !== root || !selection?.valid()) return;
      const rect = target.getBoundingClientRect();
      const after = event.clientY >= rect.top + rect.height / 2;
      const index = currentRowAction(target);
      if (index < 0) return;
      const gap = index + (after ? 1 + (shown[index].closed ? shown[index].count : 0) : 0);
      if (model.rows[gap] === row || model.rows[gap - 1] === row) return;
      marker = target;
      marker.dataset.imageDrop = after ? 'after' : 'before';
      return gap;
    }
    control.setPointerCapture(start.pointerId);
    control.addEventListener('pointermove', event => {
      if (event.pointerId !== start.pointerId) return;
      if (!selection) {
        if (Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) < 5) return;
        selection = selectImage(control);
        if (!selection) return cancel();
        cancelImageDrag = cancel;
      }
      locate(event);
    }, options);
    control.addEventListener('pointerup', event => {
      if (event.pointerId !== start.pointerId) return;
      const gap = locate(event);
      cancel();
      if (selection && gap !== undefined) void editImage(selection, row, gap);
    }, options);
    control.addEventListener('pointercancel', cancel, options);
    control.addEventListener('lostpointercapture', cancel, options);
    view.addEventListener('blur', cancel, options);
    abort.signal.addEventListener('abort', cancel, options);
  }, bind);
  shell.addEventListener('pointerdown', event => {
    const handle = dndFix(event)?.closest<HTMLElement>('[data-editor=resize]');
    if (!handle || !enabled() || event.button !== 0) return;
    const index = currentRowAction(handle);
    const row = model.rows[index];
    const img = handle.parentElement?.querySelector('img');
    if (!img) return;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    const start = img.width;
    const oldWidth = img.getAttribute('width');
    const left = event.clientX;
    const update = (e: PointerEvent) => {
      img.width = Math.max(60, Math.min(2400, start + e.clientX - left));
    };
    const end = (e: PointerEvent) => {
      handle.removeEventListener('pointermove', update);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      if (e.type === 'pointerup' && !closed && model.rows[index] === row && img.width !== start) resizeImage(index,String(img.width),handle);
      else if (oldWidth === null) img.removeAttribute('width');
      else img.setAttribute('width', oldWidth);
    };
    handle.addEventListener('pointermove', update, bind);
    handle.addEventListener('pointerup', end, bind);
    handle.addEventListener('pointercancel', end, bind);
  }, bind);
  shell.addEventListener('dragstart', event => {
    const chip = dndFix(event)?.closest<HTMLElement>('[data-issue]');
    if (!chip || !event.dataTransfer) return;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('application/x-mi-issue', chip.dataset.issue!);
    event.dataTransfer.setData('text/plain', chip.dataset.issue!);
  }, bind);
  root.addEventListener('drop', event => {
    if (dndFix(event)?.closest('[data-excel-slot]') || dndFix(event)?.closest('.mi-editor') !== shell) return;
    if (!event.dataTransfer?.types.includes('application/x-mi-issue')) event.preventDefault();
  }, bind);
  shell.addEventListener('pointerover', event => {
    const link = dndFix(event)?.closest<HTMLElement>('[data-link],.tchip');
    if (!link || link.hasAttribute('data-office-embed')) return;
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => {
      if (!link.isConnected) return;
      const preview = previewLink(ctx, link.dataset.link || link.dataset.issue || '');
      popup.innerHTML = '<div class="pt">' + escapeHtml(preview.title) + '</div><div class="meta">' +
        escapeHtml(preview.detail) + '</div>';
      position(popup, link.getBoundingClientRect());
    }, 280);
  }, bind);
  shell.addEventListener('pointerout', event => {
    if (!dndFix(event)?.closest('[data-link],.tchip')) return;
    clearTimeout(hoverTimer);
    hideWithMotion(popup);
  }, bind);
  root.addEventListener('contextmenu', event => {
    const target = dndFix(event);
    if (!target || target.closest('[data-excel-slot]') || target.closest('.mi-editor') !== shell) return;
    if (!enabled() || composing || composingRelease) return;
    const image = target.closest<HTMLElement>('.le-image');
    if (image) {
      event.preventDefault();
      event.stopPropagation();
      const selected = selectImage(image);
      if (!selected) return;
      const menu = new Menu();
      command(menu,'본문에서 이미지 삭제',selected.remove);
      columnMenu?.(menu);
      showMenu(menu,image,event);
      return;
    }
    const keyboard = target === root && event.button !== 2;
    if (columnMenu && !keyboard && !target.closest('.le-t')) return;
    let selection = currentSelection();
    const clicked = date && !keyboard ? currentRowAction(target) : -1;
    if (clicked >= 0 && editable(model.rows[clicked]) && (!selection || clicked < selection.start.index ||
        clicked > selection.end.index || clicked === selection.end.index && !selection.end.offset && clicked > selection.start.index)) {
      selection = caret(clicked);
    }
    if (!selection) return;
    event.preventDefault();
    event.stopPropagation();
    if (!allowEdit(selection,'structure')) return;
    lastSelection = selection;
    const menu = new Menu();
    const original = date && writeDocument(model);
    const selectedModel = model;
    const journalRows = date && original && save.state !== 'conflict' ?
      (action: JournalRowAction, first: number, last: number) => journalAction(async () => {
        if (action === 'move') {
          const next = journalPath(addDays(date,1));
          for (const editor of editorsFor(ctx.data,next)) {
            if (!await editor.flush()) throw Error('다음 날 일지의 변경을 먼저 저장하세요.');
          }
        }
        if (closed || (selectedModel === model && original !== writeDocument(model))) throw Error(stale);
        await changeJournalRows(ctx,path,selectedModel,first,last,action,visibleJournal(root.ownerDocument,date));
      }) : undefined;
    const restoreSelection = pageEditorMenu(ctx, root, menu, event, !!date, selection, {
      rows: () => model.rows, enabled: () => enabled() && !composing && !composingRelease,
      pending: model.rows.slice(selection.start.index,selection.end.index+1).some(row=>editable(row) && pendingTasks.has(row)),
      promote: (date || note) && save.state !== 'conflict' && promotionTargets(model.rows,shown,selection).length ?
        () => promoteRow(selection) : undefined,
      checkpoint: () => save.checkpoint(), changed, format: applyFormat, paste: () => ribbonClipboard('paste'),
      journalRows,
      unlink: () => structuralEdit('backspace',caret(selection.start.index)),
      move: direction => structuralEdit(direction,selection),
      patch: (issue,fields) => journalAction(async()=>{
        if (closed || selectedModel !== model || original !== writeDocument(model)) throw Error(stale);
        const edit = new IssueEdit(ctx,issue);
        if (await edit.save(fields,(mine,outside)=>chooseIssueValue(shell,mine,outside))) {
          const entry = ctx.data.captureUndo?.();
          if (date && entry?.label === issue.id+' 수정') {
            entry.requireSource?.(visibleJournal(root.ownerDocument,date,[issue.id]),path);
            undoToast(owner,issue.id+' 할 일을 변경했어요',entry.run);
          }
        }
      }),
      editorOptions(parent) {
        parent.addSeparator();
        command(parent,'붙여넣기 서식', () => {
          formatEnabled = !formatEnabled;
          savingFormat++;
          void ctx.data.remember('editor-paste-format', formatEnabled)
            .catch(error => notify(error, '설정을 저장하지 못했어요.')).finally(() => { savingFormat--; });
        }, { checked: formatEnabled });
        command(parent,'편집기 단축키', () => void ribbon.run('shortcuts'), { checked: shortcuts });
        columnMenu?.(parent);
      },
    });
    hideWithMotion(toolbar);
    showMenu(menu,rowText(root,model.rows,selection.end.index) ?? root,event,restoreSelection);
  }, bind);
  function leaveImage(event: Event) {
    if (!selectedImage) return;
    const target = dndFix(event);
    if (event.type === 'focusin' && target === root) return;
    if (target?.closest('.menu,.modal-container,.prompt,.le-inline-image .blkcap,.le-inline-image .le-image-handle')) return;
    selectedImage.clear();
  }
  document.addEventListener('focusin', leaveImage, bind);
  document.addEventListener('pointerdown', leaveImage, bind);
  function ribbonSelection(): EditorSelection {
    if (root.querySelector('[data-excel-slot]:focus-within')) throw Error('본문에 적용할 줄을 선택하세요. 셀 편집에는 표 탭을 사용하세요.');
    const selection = currentSelection() ?? (root.ownerDocument.activeElement !== root ? lastSelection : null);
    if (!selection || !editable(model.rows[selection.start.index]) || shown[selection.start.index]?.hidden)
      throw Error('본문에 적용할 줄을 먼저 선택하세요.');
    root.focus({preventScroll:true});
    place(selection);
    return selection;
  }
  async function ribbonClipboard(op:'paste'|'cut'|'copy') {
    const cell = root.querySelector<HTMLElement>('[data-excel-slot] :focus');
    const selection = cell ? null : ribbonSelection();
    if (selection && op !== 'paste' && samePoint(selection.start,selection.end)) {
      const index = selection.start.index;
      const row = model.rows[index];
      if (editable(row)) place({ start:caret(index).start,end:caret(index,visibleLength(row)).end });
    }
    if (document.execCommand(op)) return;
    if (op !== 'paste' || !view.navigator.clipboard?.read) {
      throw Error('클립보드에 접근하지 못했어요. 키보드 단축키로 다시 시도하세요.');
    }
    // Chromium may reject execCommand('paste') but allow an explicit clipboard
    // read. Reuse the normal paste handler, and never paste into a new selection.
    const before = writeDocument(model);
    const data = new view.DataTransfer();
    try {
      for (const item of await view.navigator.clipboard.read()) {
        for (const type of item.types) {
          if (type === 'text/html' || type === 'text/plain') data.setData(type,await (await item.getType(type)).text());
          else if (type.startsWith('image/')) data.items.add(new view.File([await item.getType(type)],'이미지',{type}));
        }
      }
    } catch (error) {
      console.warn('MI ribbon clipboard read failed.',error instanceof Error ? error.name : 'unknown');
      throw Error('클립보드를 읽지 못했어요. Ctrl+V로 붙여넣으세요.');
    }
    const current = currentSelection();
    if (!enabled() || composing || writeDocument(model) !== before || (cell ?? root) !== root.ownerDocument.activeElement ||
        selection && (!current || !samePoint(selection.start,current.start) || !samePoint(selection.end,current.end))) {
      throw Error('붙여넣을 위치가 바뀌었어요. 다시 선택하세요.');
    }
    if (!data.types.length || (cell ?? root).dispatchEvent(new view.ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}))) {
      throw Error('붙여넣을 내용을 확인하고 Ctrl+V로 다시 시도하세요.');
    }
  }
  function ribbonStyle() {
    const range = lastSelection;
    const {index,offset} = range?.start ?? {index:0,offset:0};
    const row = model.rows[index];
    const line = editable(row) ? row : undefined;
    const chars = line && /[*_~=<]/.test(line.text) ? styledChars(line.text) : [];
    const pos = range && samePoint(range.start,range.end) && offset ? offset-1 : offset;
    const style = typingStyle && line === typingStyle.row && typingStyle.offset === offset ?
      typingStyle.style : chars[pos]?.style ?? emptyStyle;
    const pressed = {
      bullet:line?.kind === 'b' || line?.kind === 'n', check:line?.mark === 'x' || line?.mark === ' ',
      star:line?.mark === '*', urgent:line?.mark === '!', fold:folds.size>0,
      h1:line?.kind === 'h1', h2:line?.kind === 'h2', h3:line?.kind === 'h3', body:line?.kind === 'p',
    };
    return {style,pressed, linked:!!line && !!lineIssue(line) && range?.start.index === range?.end.index};
  }
  function foldAll() {
    const expand = shown.some(item => item.closed);
    folds.clear();
    if (!expand) shown.forEach((item,index) => { if (item.count) folds.add(model.rows[index].id); });
    redrawFolds(currentSelection() ?? lastSelection);
  }
  function ribbonInsert(op:'date'|'time'|'link'|'table'|'plain'|'image'|'code', selection = ribbonSelection()) {
    if (!allowEdit(selection,['code','table','plain','image'].includes(op) ? 'structure' : 'range')) return;
    if (op === 'code') {
      const row = model.rows[selection.end.index];
      if (editable(row)) insertCode(row,selection.end.index,selection.end.offset);
      return;
    }
    if (op === 'table' || op === 'plain') { excel.create(selection.end.index,op === 'plain'); return; }
    if (op === 'image') {
      const picker = document.createElement('input');
      picker.type = 'file';
      picker.accept = 'image/png,image/jpeg,image/gif,image/webp,image/bmp,image/avif,image/x-icon';
      const expected = writeDocument(model);
      picker.onchange = () => {
        const file = picker.files?.[0];
        if (!file || retiring || !enabled()) return;
        imageSequence = imageSequence.then(async () => {
          const md = await attachClipboardImage(ctx.data,file);
          if (expected !== writeDocument(model)) throw Error('본문이 바뀌었어요. 첨부 폴더에서 이미지를 다시 선택하세요.');
          insertMarkdown(selection,md,true);
        }).catch(error => notify(error,'이미지를 첨부하지 못했어요. 파일을 확인하세요.'));
      };
      picker.click();
      return;
    }
    if (op === 'link') {
      const row = model.rows[selection.start.index];
      if (!samePoint(selection.start,selection.end)) {
        if (selection.start.index !== selection.end.index || !editable(row)) throw Error('링크로 만들 글을 한 줄에서 선택하세요.');
        const label = plainText(row.text).slice(selection.start.offset,selection.end.offset);
        if (!label.trim() || /[\[\]\\|]/.test(label)) throw Error('대괄호와 구분자가 없는 노트 이름을 선택하세요.');
        insertText(selection,'[['+label+']]');
      } else insertText(selection,'[[');
      return;
    }
    insertText(selection,op === 'date' ? owner.today : time.format(new Date()));
  }
  function insertCode(row: EditableRow, index:number, offset:number) {
    const block = readDocument(['```','','```'].join(model.eol)).rows[0];
    const head = sliceInline(row.text,0,offset), tail = sliceInline(row.text,offset);
    const before = head || row.link || row.mark ? [row] : [];
    const after = makeRow({text:tail,depth:row.depth},row.eol);
    row.text = head;
    row.eol = block.eol = model.eol;
    model.rows.splice(index,1,...before,block,after);
    changed(caret(index+before.length));
  }

  async function runSlash(id: SlashId, row: EditableRow, range: EditorSelection) {
    const {index,offset} = range.start;
    if (!enabled() || composing || composingRelease || root.ownerDocument.activeElement !== root) return;
    if (save.state === 'conflict') throw Error('다른 곳에서 바뀌었어요. 충돌을 해결한 뒤 다시 넣으세요.');
    const selection = currentSelection();
    if (!selection || !samePoint(selection.start,range.end) || !samePoint(selection.end,range.end)) return;
    if (row.link && ['h1','h2','h3','bullet','number','fold'].includes(id)) {
      ctx.notify('이슈에 연결된 줄이에요. 다른 줄에서 명령을 넣으세요.');
      return;
    }
    if (!allowEdit(range,'structure')) return;
    const point = caret(index,offset);
    if (id === 'issue') {
      save.checkpoint();
      insertText(range,'/이슈 ');
    } else if (id === 'ppt') {
      if (ctx.officeEnabled === false) { ctx.notify('설정에서 PPT 편집기를 켠 뒤 다시 시도하세요.'); return; }
      if (!linkCandidates(ctx,'',true).length) { ctx.notify('PPT가 없어요. 볼트에 .pptx 파일을 넣어 주세요.'); return; }
      save.checkpoint();
      insertText(range,'/PPT ');
    } else if (id === 'link') {
      const expected = row.text;
      pageLinkDialog(root,url => {
        if (!enabled() || model.rows[index] !== row || row.text !== expected)
          throw Error('본문이 바뀌었어요. 취소하고 다시 선택하세요.');
        const md = pageLink(url,0,url.length,url);
        return () => insertMarkdown(range,md);
      });
    } else if (id === 'image') {
      // A cancelled picker leaves the query and the original line intact.
      ribbonInsert('image',range);
    } else {
      save.checkpoint();
      removeSelection(model,range);
      if (id === 'table' || id === 'excel' || id === 'date' || id === 'note') {
        ribbonInsert(id === 'note' ? 'link' : id === 'table' ? 'plain' : id === 'excel' ? 'table' : id,point);
      } else if (id === 'math') {
        const next = insertMathBlock(model,point);
        if (next) changed(next);
      } else if (id === 'h1' || id === 'h2' || id === 'h3') {
        changed(runStructural(id,model,point,folds));
      } else if (id === 'bullet' || id === 'number' || id === 'check') {
        pageBlock(row,id === 'check' ? 'check' : id === 'number' ? 'n' : 'b',1);
        changed(point);
      } else if (id === 'code') {
        insertCode(row,index,offset);
      } else if (id === 'fold') {
        row.kind = 'quote';
        row.depth = 0;
        row.mark = '';
        row.callout = '[!note]+ ';
        if (!row.text.trim()) row.text = '접히는 영역';
        const child = makeRow({kind:'quote'},row.eol);
        row.eol = model.eol;
        model.rows.splice(index+1,0,child);
        folds.delete(row.id);
        changed(caret(index+1));
      } else {
        const source = id === 'toc' ? tocSource(model.eol) : id === 'rule' ? '***' :
          '> ';
        const block = readDocument(source).rows[0];
        const head = sliceInline(row.text,0,offset);
        const tail = sliceInline(row.text,offset);
        const before = head || row.link || row.mark ? [row] : [];
        const after = makeRow({text:tail,depth:row.depth},row.eol);
        row.text = head;
        row.eol = block.eol = model.eol;
        model.rows.splice(index,1,...before,block,after);
        changed(caret(index+before.length+1));
      }
      void save.flush();
    }
    usage?.record(id);
  }

  function updateSelection() {
    if (edge && !hasCaret(edge.node)) clearEdge();
    if (!enabled()) { hideWithMotion(toolbar); return; }
    const selection = currentSelection();
    if (dismissed && !composing && (!selection || model.rows[selection.start.index]?.id !== dismissed.row ||
        selection.start.offset <= dismissed.start)) dismissed = undefined;
    if (date) {
      const index = selection && (selection.backward ? selection.start : selection.end).index;
      const row = index !== null ? model.rows[index] : null;
      const line = index !== null && row?.type === 'line' && row.mark && !row.link ?
        rowText(root,model.rows,index)?.parentElement ?? null : null;
      if (markedLine !== line) {
        markedLine?.classList.remove('le-current');
        line?.classList.add('le-current');
        markedLine = line;
      }
    }
    if (!composing && !composingRelease && root.ownerDocument.activeElement === root) math.sync(selection);
    if (selection && !composing) {
      if (completion && !samePoint(selection.start,selection.end)) hideCompletion();
      lastSelection = selection;
      // Plain typing within the same line cannot change the selected formatting.
      const row = model.rows[selection.start.index];
      if (typingStyle && (typingStyle.row !== row || selection.start.offset !== typingStyle.offset ||
          !samePoint(selection.start,selection.end))) {
        typingStyle = undefined;
        plainRow = -1;
      }
      const plain = row?.type === 'line' && !/[*_~=<]/.test(row.text) ? row.id : -1;
      if (plain < 0 || plain !== plainRow) ribbon.refresh();
      plainRow = plain;
    }
    const domSelection = caretRange(root);
    if (!selection || !domSelection || samePoint(selection.start, selection.end)) {
      hideWithMotion(toolbar);
      // The IME moves the DOM caret ahead of the committed offset.
      if (!composing && completion && (!selection || selection.start.index !== completion.index ||
        selection.start.offset !== completion.end)) hideCompletion();
      return;
    }
    if (!ribbon.collapsed()) { hideWithMotion(toolbar); return; }
    const rect = domSelection.getBoundingClientRect();
    if (rect.width) position(toolbar, rect, true); else hideWithMotion(toolbar);
  }
  document.addEventListener('selectionchange',updateSelection,bind);
  const ribbon = mountRibbon(shell,root,owner,{
    enabled:() => enabled() && !composing && !composingRelease,
    shortcuts:value => { shortcuts = value; },
    strip:updateSelection,
    style:ribbonStyle,
    format:op => applyFormat(op,ribbonSelection(),true),
    structural:op => {
      const selection = ribbonSelection();
      structuralEdit(op,selection);
    },
    clipboard:ribbonClipboard,
    history, fold:foldAll, insert:ribbonInsert, chart:excel.chart,
    promote:() => promoteRow(ribbonSelection()),
    child:async html => { if (await flush()) await childPage(owner,path,html); },
    columns:() => addColumns(shell,owner),
    step:() => linkStep(shell,owner,path,id => insertText(ribbonSelection(),'[['+id+']]'),flush),
  },abort.signal,journalRibbon);
  if (note || date) root.addEventListener('mi-link-selection', event => {
    if (!editorPreferences(owner)?.settings().linkSelection || !enabled() || composing || composingRelease ||
        root.ownerDocument.activeElement !== root) return;
    const selection = currentSelection();
    if (!selection || samePoint(selection.start,selection.end)) return;
    event.preventDefault();
    void ribbon.run('link');
  },bind);
  updateStatus(save.state);
  if (recovery.draft) showVersions();
  const finder: FindEditor = {
    root, path, flush, text: () => writeDocument(model),
    async replace(before,after) {
      if (!date || !enabled() || composing || finder.text() !== before) throw Error(stale);
      busy = true;
      try {
        await commitJournal(ctx,path,before,after,'body');
        await save.changedOutside();
      } finally { busy = false; }
    },
    bookmark() {
      const selection = currentSelection() ?? lastSelection;
      const target = root.ownerDocument.activeElement as HTMLElement | null;
      const field = target?.matches('textarea,input') ? target as HTMLTextAreaElement : null;
      const bounds = field && fieldBounds(field);
      return (changes,replacement = '') => {
        if (changes) {
          if (selection) for (const point of [selection.start,selection.end]) {
            for (const hit of changes.slice().sort((a,b)=>b.start-a.start)) {
              if (hit.row !== point.index || hit.start >= point.offset) continue;
              point.offset = Math.max(hit.start,point.offset-(hit.end-hit.start))+replacement.length;
            }
          }
          return;
        }
        if (!root.isConnected) return;
        if (target && root.contains(target) && target !== root) {
          target.focus({preventScroll:true});
          if (field && bounds) selectField(field,...bounds);
        } else {
          root.focus({preventScroll:true});
          if (selection) place(selection);
        }
      };
    },
    reveal(hit) {
      if (revealRows(model.rows,shown,folds,hit.row)) redrawFolds();
      const el = root.querySelector<HTMLElement>('[data-row="'+model.rows[hit.row]?.id+'"]');
      const field = hit.cell && el?.querySelector<HTMLTextAreaElement>('textarea[data-row="'+hit.cell[0]+'"][data-column="'+hit.cell[1]+'"]');
      if (field) selectField(field,hit.start,hit.end);
      (field || el)?.scrollIntoView({block:'center',inline:'nearest'});
      const found = !hit.cell && el && this.range(hit,false);
      if (found) centerInTall(el,found);
    },
    range(hit,active) {
      const el = root.querySelector('[data-row="'+model.rows[hit.row]?.id+'"]');
      if (!el) return null;
      let target = el.querySelector(hit.chip ? '.tchip' : '.le-t,pre');
      if (hit.cell) {
        const [y,x] = hit.cell;
        const field = el.querySelector('textarea[data-row="'+y+'"][data-column="'+x+'"]');
        const cell = field?.closest('td,th') ?? el.querySelectorAll('tbody tr')[y]?.querySelector('[data-excel-x="'+x+'"]');
        if (cell && (active || !cell.hasAttribute('data-find-cell'))) {
          cell.setAttribute('data-find-cell',active ? 'current' : 'match');
          if (active) cell.scrollIntoView({block:'nearest',inline:'nearest'});
        }
        target = field ? cell?.querySelector('.note-table-view') ?? null : cell ?? null;
      }
      const code = codeBody(model.rows[hit.row]);
      const start = (hit.blockOffset ?? 0) - (code ? code.open.replace(/\r\n/g,'\n').length : 0);
      if (start < 0) return null;
      return textRange(target,start+hit.start,start+hit.end);
    },
  };
  if (date || owner === ctx) registerFindEditor(ctx.data,finder,abort.signal);
  else if (owner !== ctx) lineEditors.set(host,finder);
  draw();
  function typeAtCaret(text:string) {
    for (let [i,value] of text.split(/\r\n?|\n/).entries()) {
      let selection = currentSelection();
      if (!selection) { recoverCaret(); return false; }
      if (i) {
        if (!breakLine(selection)) return false;
        selection = currentSelection();
      }
      // A marker starts a list here as it does when it is typed in the editor.
      const marker = /^(?:- \[ \] |\[ ?\] |[-*] |1\. |> |#{1,3} )/.exec(value)?.[0];
      if (marker && selection) {
        const row = model.rows[selection.start.index];
        // Enter already went on with the list.
        const goes = editable(row) && !row.text && !row.mark && row.kind === 'b' && marker === '- ';
        if (goes || typedList(selection,marker)) {
          value = value.slice(marker.length);
          selection = currentSelection();
        }
      }
      if (value && (!selection || !typedList(selection,value) && !insertText(selection,value,true))) return false;
    }
    return true;
  }
  function startIndex(hasText:boolean) {
    let index = date ? model.rows.length-1 : model.rows.findIndex((r,i)=>editable(r) && !shown[i].hidden && !r.text && !r.mark && !r.link);
    // Opening a report must not append a synthetic blank to a hand-edited final line.
    if (report && !hasText && index<0) index = model.rows.findIndex((row,i)=>editable(row) && !shown[i].hidden);
    const last = model.rows[index];
    if (date && (!editable(last) || shown[index].hidden || last.text || last.mark || last.link || last.kind !== 'p')) index = -1;
    return index;
  }
  function startInput(text: string, reveal = true, bounds?: ReturnType<typeof fieldBounds>) {
    if (!enabled() || composing || composingRelease || !root.isConnected) return false;
    root.focus({preventScroll:true});
    if (root.ownerDocument.activeElement !== root) return false;
    let index = startIndex(!!text);
    if (index < 0) {
      index = model.rows.length;
      if (revealRows(model.rows,shown,folds,index-1)) persistFolds();
      model.rows.push(makeRow());
      draw();
    }
    place(caret(index));
    if (text && !typeAtCaret(text)) return false;
    if (text && bounds && (bounds[0] !== text.length || bounds[1] !== text.length)) {
      const point = (offset:number) => {
        const lines = text.slice(0,offset).split('\n');
        const at = index+lines.length-1;
        const row = model.rows[at];
        return editable(row) ? {index:at,offset:Math.min(visibleLength(row),lines.at(-1)!.length)} : undefined;
      };
      const start = point(bounds[0]), end = point(bounds[1]);
      if (start && end) place({start,end,backward:bounds[2]==='backward'});
    }
    if (reveal) revealCaret();
    return true;
  }
  registerStart(host,root,path,(text,bounds)=>startInput(text,true,bounds),abort.signal,node=>{
    const index = startIndex(true);
    return previewAt(index < 0 ? {edge:model.rows.length} : {index,offset:0},node);
  });
  if (date && root.querySelector('.tchip')) refreshTones();
  if (date && host.closest('.mi-month-edit') && !inputWaiting(document)) startInput('',false);
  void save.changedOutside();
  return () => {
    columnMoves.delete(host);
    lineEditors.delete(host);
    if (closed || retiring) return;
    retiring = true;
    root.querySelector<HTMLElement>('[data-excel-slot] textarea:focus')?.blur();
    selectedImage?.clear();
    if (foldKeysDirty) persistFolds();
    view.cancelAnimationFrame(outlineFrame);
    outlineFrame = 0;
    for (const id of unlinkNotices.keys()) dismissUnlink(id);
    abort.abort();
    unsubscribe();
    clearTimeout(hoverTimer);
    clearTimeout(slowSaveTimer);
    // Keep the detached model alive until accepted history and input have drained.
    closingSave(ctx.data, path, drainEdits().then(async () => {
      const ok = await save.close();
      closed = true;
      clearTimeout(slowSaveTimer);
      recovery.retire();
      if (!ok && !editorData.columnInput) editorFailure(ctx,path);
    }));
    if (mountedFlushes.get(host) === flush) mountedFlushes.delete(host);
    shell.remove();
  };
}
