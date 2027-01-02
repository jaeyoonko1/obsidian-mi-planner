import { flushColumnEditor } from './editor/columnEditor';
import { guardButtonInput } from './contract';
import { isElement, isTag } from './util/node';
import { showHistory } from './views/history';
import { collectWeek } from './views/week';
import { pageHost } from './views/pageDialog';
import { filterEscape } from './views/filterEscape';
import { fieldDraft } from './data/plans';
import { bufferFirstInput, collectEarlyKeys, readyForFirstInput, resumeFirstInput, stopEarlyKeys, titleFirst, titleWaiting, unopenedInput } from './editor/newNoteFocus';
import { inputWaiting } from './editor/lineEditor/journalInput';
import { isOpening, openingInput, stopOpening } from './editor/openingInput';
import { putFirstBody, recoverFirstInput } from './editor/newNoteRecovery';
import { historyCommands, navigateHistory, renderHelp } from './ui/shortcutHelp';
import { FileVisits, filePaletteEnabled, miWorkspaceFile, type CustomKeys } from './ui/fileNavigation';
import { inOwnerWindow, pushScope } from './util/keyScope';
import { miNotice } from './ui/notice';
import { remote, shell, webFrame, webUtils } from 'electron';
import { canLaunch, fileUrl } from './core/markdown/fileLink';
import { undoFileDrop } from './views/fileDrop';
import { openExternalLink } from './editor/links';
import { selectedImageAction } from './editor/LineEditor';
import { lineEnd } from './editor/selection';
import { bodyShortcut, canRouteBodyKey, emptyWorkspace, routePaletteKey, trackComposition, workspaceBlocked } from './editor/keys';
import { FileView, Modal, Scope, ItemView, TextFileView, WorkspaceLeaf, type FileSystemAdapter, type Menu, type Modifier, type Plugin, type TFile, type ViewState, type ViewStateResult } from 'obsidian';
import { dismissUndo, undoToast } from './ui/undoToast';
import { closeWithMotion, openWithMotion } from './ui/motion';
import { pageMotion } from './ui/pageMotion';
import { actions, afterActions, assignNumber, noteTitle } from './actions';
import { childFolder } from './data/folderNotes';
import { FindController, findShortcut } from './editor/findBar';
import type { Cleanup, Context, Data, HistoryScope, Kind, Render, Selection } from './contract';
import { isDateKey, todayInSeoul } from './core/dates';
import { journalPath } from './core/journal/link';
import { EVAL_PATH } from './core/eval/evalData';
import { formatJournalRef, parseJournalRef } from './core/journal/view';
import { openImport } from './import/importModal';
import { openPack } from './pack/packModal';
import { DENSITIES, type Density, type MiSettings } from './settings';
import type { FirstFive } from './setup/wizard';
import { clearSample } from './setup/sampleFiles';
import examples from 'mi:sample';
import { around } from './util/around';
import { refreshStatusInset, watchStatusInset } from './util/statusInset';
import { renderDay } from './views/day';
import { renderInspector } from './views/inspector';
import { renderIssues } from './views/issues';
import { renderKanban } from './views/kanban';
import { renderJournal } from './views/journal';
import { journalPlace, restoredJournal } from './views/journalDays';
import { showIssuePage } from './views/pageMenu';
import { openIssuePicker } from './views/issuePicker';
import { renderNavigator, updateNavigator } from './views/navigator';
import { mountHtml, htmlCommand } from './views/htmlPage';
import { iconStatePath, inNoteTree, isAttached, isPresentation, treePath } from './core/noteTree';
import { fileGlyph, noteIcon, noteIconChanged, paintNoteIcon, registerRibbonIcons } from './ui/icons';
import { renderNote } from './views/note';
import { GUIDE, SCHEMA } from './core/vaultGuide';
import { getStepIndex, invalidatePalette, openPalette, type PaletteCommand } from './views/palette';
import { commandOrder, readUsage, recordRun, type CommandUsage } from './core/commandOrder';
import { slashIds } from './core/tocSlash';
import { renderEvaluation } from './views/evaluation';
import { resetKey, wheelZoom, zoomScreen } from './util/wheelZoom';
import { renderPlan } from './views/plan';
import { editorsFor } from './editor/findDocuments';
import { saveLabel, type SaveStatus } from './editor/save';
import { draftNotice, renderStatusbar, watchWordCount } from './views/statusbar';
import { notifyError, renderStructure, replayStructure, structureJumps } from './views/structure';
import { renderTasks } from './views/tasks';

const journal = { label: '일지', icon: 'calendar', draw: renderJournal };
const views: Record<Kind, { label: string; icon: string; draw: Render }> = {
  today: journal, week: journal, month: journal, tasks: { label: '할 일', icon: 'square-check', draw: renderTasks },
  day: { label: '일지', icon: 'calendar', draw: renderDay }, note: { label: '노트', icon: 'file-text', draw: renderNote },
  issues: { label: '이슈 검색', icon: 'list-filter', draw: renderIssues },
  kanban: { label: '칸반', icon: 'columns-3', draw: renderKanban },
  evaluation: { label: '평가 현황판', icon: 'table', draw: renderEvaluation },
  structure: { label: '구조', icon: 'list-tree', draw: renderStructure }, plan: { label: '제품 · Step', icon: 'box', draw: renderPlan },
  navigator: { label: 'MI 탐색', icon: 'layout-dashboard', draw: renderNavigator }, inspector: { label: 'MI 상세', icon: 'panel-right', draw: renderInspector },
};
const kinds = Object.keys(views) as Kind[];
const viewType = (kind: Kind) => kind === 'navigator' ? 'mi-nav' : `mi-${kind}`;
const isFileView = (kind: Kind): kind is 'day' | 'note' | 'plan' => kind === 'day' || kind === 'note' || kind === 'plan';
const isDock = (kind: Kind) => kind === 'navigator' || kind === 'inspector';
const isJournal = (kind: Kind | ''): kind is 'today' | 'week' | 'month' => kind === 'today' || kind === 'week' || kind === 'month';
const isEditing = (target: EventTarget | null) => isElement(target) && !!target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])');
const readRef = (state: Record<string, unknown>) => typeof state.ref === 'string' ? state.ref : '';
const isBoardRequest = (kind: Kind, ref: string) => kind === 'structure' && (ref === 'free' || /^(board|board-new|reveal):/.test(ref));

interface HostOptions {
  settings(): MiSettings;
  update(change: Partial<MiSettings>): Promise<void>;
}

// Positions live on individual Obsidian back/forward entries, never in vault settings.
const scrollAreas = '.mi-note [data-editor-host], .jr-days:not(.mi-ghost), .jr-list, .jr-days:not(.mi-ghost) .jr-day-body, .mi-issues-scroll, .kb-grid, .kb-list, .mi-structure .st, .mi-plan .gr, #tl2';
type ViewPosition = {
  scroll: {top:number; left:number; day?:string}[];
  issue?:string;
  checked?:string[];
  card?:string;
  task?:string;
  caret?:{day?:string; line:number; offset:number};
};

class Mount {
  private cleanup?: Cleanup;
  private version = 0;
  private notePath?: string;
  private navigatorData?: Data;
  private root?: HTMLElement;
  private slot?: HTMLElement;
  private unbind?: () => void;
  private ref = '';
  private detailSelection?: Selection;
  private lastCard?:string;
  private lastCaret?:ViewPosition['caret'];
  private restoring?:AbortController;

  private caret() {
    const root = this.root;
    const selection = root?.ownerDocument.getSelection();
    if (!root || !selection?.rangeCount || !root.contains(selection.focusNode)) return;
    const node = selection.focusNode!;
    const text = (node.nodeType === 1 ? node as Element : node.parentElement)?.closest('.le-t');
    const editor = text?.closest('.le');
    if (!text || !editor) return;
    const range = root.ownerDocument.createRange();
    range.selectNodeContents(text);
    range.setEnd(node,selection.focusOffset);
    return {day:editor.closest<HTMLElement>('.jr-day')?.dataset.day,
      line:[...editor.querySelectorAll('.le-t')].indexOf(text),offset:range.toString().length};
  }

  position():ViewPosition | undefined {
    const root = this.root;
    if (!root || isDock(this.kind)) return;
    const areas = [...root.querySelectorAll<HTMLElement>(scrollAreas)];
    if (!areas.length) return;
    const scroll = areas.map(area=>({
      top:area.scrollTop, left:area.scrollLeft, day:area.closest<HTMLElement>('.jr-day')?.dataset.day,
    }));
    // A caret the page placed is not a place to come back to. The page places it again.
    const given = root.querySelector('.mi-note[data-given-caret]');
    const position: ViewPosition = {scroll,caret:given ? undefined : this.caret() ?? this.lastCaret,card:this.lastCard,
      task:root.querySelector<HTMLElement>('.mi-jr[data-history=list] .jr-pane [aria-selected=true]')?.dataset.iss};
    root.querySelector('.mi-issues-scroll')?.dispatchEvent(new CustomEvent('mi-read-issue',{detail:position}));
    return position;
  }

  restore(position?:ViewPosition) {
    const root = this.root;
    if (!root || !position?.scroll || root.querySelector('.mi-input-preview')) return;
    this.restoring?.abort();
    const controller = this.restoring = new AbortController();
    const {signal} = controller;
    const win = root.ownerDocument.defaultView!;
    // A slow read or a virtual list may finish after the history callback. User input always wins.
    const cancel = () => controller.abort();
    for (const type of ['wheel','pointerdown','keydown','mi-resumed']) root.addEventListener(type,cancel,{signal,capture:true});
    let frames = 0;
    const apply = () => {
      if (signal.aborted || !root.isConnected) return;
      const areas = [...root.querySelectorAll<HTMLElement>(scrollAreas)];
      const {caret,issue,checked,card,task} = position;
      const editor = caret && root.querySelector<HTMLElement>(caret.day ?
        '.jr-days:not(.mi-ghost) [data-day="'+CSS.escape(caret.day)+'"] .le' : '.mi-note .le');
      const lines = editor?.querySelectorAll<HTMLElement>('.le-t');
      const pending = !areas.length || root.querySelector('.mi-issues-scroll[aria-busy=true]') ||
        (caret && !lines?.length) || (this.kind === 'plan' && !root.querySelector('.gr [data-row]')) ||
        (this.kind === 'kanban' && !root.querySelector('.kb-list')) ||
        (isJournal(this.kind) && areas.length < position.scroll.length) ||
        (frames < 6 && areas.some((area,i)=>(position.scroll[i]?.top ?? 0) > area.scrollHeight-area.clientHeight+1));
      if (++frames < 45 && (frames < 3 || pending)) { win.requestAnimationFrame(apply); return; }
      if (issue || checked?.length) root.querySelector('.mi-issues-scroll')?.dispatchEvent(new CustomEvent('mi-restore-issue',{detail:position}));
      if (task) root.querySelector('.jr-list')?.dispatchEvent(new CustomEvent('mi-restore-task',{detail:task}));
      else if (caret && editor && lines?.length) {
        const line = lines[Math.min(caret.line,lines.length-1)];
        const walker = root.ownerDocument.createTreeWalker(line,4);
        let offset = caret.offset;
        let node = walker.nextNode();
        while (node && offset > node.textContent!.length) { offset -= node.textContent!.length; node = walker.nextNode(); }
        editor.focus({preventScroll:true});
        root.ownerDocument.getSelection()?.collapse(node ?? line,node ? offset : lineEnd(line));
      }
      const scroll = () => areas.forEach((el,index)=>{
        const day = el.closest<HTMLElement>('.jr-day')?.dataset.day;
        const saved = day ? position.scroll.find(item=>item.day === day) : position.scroll[index];
        if (!saved) return;
        el.scrollTop = saved.top;
        el.scrollLeft = saved.left;
      });
      scroll();
      // The editor may reveal its initial caret on the frame following focus.
      win.requestAnimationFrame(()=>{
        if (signal.aborted) return;
        scroll();
        if (card) root.querySelector<HTMLElement>('[data-kb-card="'+CSS.escape(card)+'"] [data-kb-grip]')?.focus({preventScroll:true});
        cancel();
      });
    };
    win.requestAnimationFrame(apply);
  }

  constructor(readonly kind: Kind, private readonly host: NativeHost, private readonly container: HTMLElement) {}

  attach(): HTMLElement {
    this.container.empty();
    this.container.addClass('mi-host-content');
    const root = this.container.createDiv({ cls: 'mi-root', attr: { tabindex: '-1' } });
    this.root = root;
    if (this.kind === 'kanban') root.addEventListener('focusin',event=>{
      const target = event.target as HTMLElement;
      if (target !== root) this.lastCard = target.closest<HTMLElement>('[data-kb-card]')?.dataset.kbCard;
    });
    if (this.kind === 'note' || isJournal(this.kind)) root.addEventListener('focusout',event=>{
      if ((event.target as HTMLElement).matches('.le') && !root.querySelector('.mi-note[data-given-caret]')) this.lastCaret = this.caret() ?? this.lastCaret;
    });
    if (isJournal(this.kind)) root.addEventListener('mi-journal-place', event => {
      this.ref = (event as CustomEvent<string>).detail;
      this.host.rememberJournal(this, this.ref);
    });
    this.slot = root.createDiv({ attr: { id: this.kind === 'navigator' ? 'side' : this.kind === 'inspector' ? 'insp' : 'host' } });
    const unbindKeys = this.host.bindKeys(root, this.kind);
    const unwatch = watchStatusInset(root);
    // Menus, shortcuts and selection belong to one window. Build the view again in the window it moved to.
    const unmove = this.container.onWindowMigrated(() => {
      const position = this.position();
      this.close();
      this.attach();
      this.draw(this.ref);
      this.restore(position);
    });
    this.unbind = () => { unbindKeys(); unwatch(); unmove(); };
    this.host.mounts.add(this);
    return root;
  }

  show(ref: string): void {
    if (isJournal(this.kind)) ref = formatJournalRef(journalPlace(ref, this.host.context.today, this.kind));
    if (this.version && this.ref === ref && this.slot?.childElementCount) return;
    if (isJournal(this.kind) && this.goJournal(ref)) return;
    this.draw(ref);
  }

  goJournal(ref: string): boolean {
    const view = this.slot?.querySelector('.mi-jr');
    if (!view) return false;
    view.dispatchEvent(new CustomEvent('mi-journal-go', { detail: ref }));
    return true;
  }

  flushJournal(saves: Promise<void>[]) {
    this.slot?.querySelector('.mi-jr')?.dispatchEvent(new CustomEvent('mi-journal-flush', { detail: saves }));
  }

  draw(ref: string): void {
    // Refresh a board being loaded in place, but open its creation dialog only on request.
    this.ref = this.kind === 'structure' && (ref === 'free' || /^(board-new|reveal):/.test(ref)) ? '' : ref;
    this.paintDensity();
    const { slot } = this;
    if (!slot || !this.host.ready) return;
    if (this.kind === 'note') {
      if (!ref) return; // TextFileView.onOpen runs before setState supplies the file.
      if (ref.endsWith('.md')) this.ref = ref = this.host.refForPath('note',ref);
      this.notePath = this.host.context.data.notes.get(ref)?.path;
    }
    if (this.kind === 'inspector') this.detailSelection = this.host.context.selection;
    if (this.kind === 'navigator') {
      if (this.navigatorData === this.host.context.data) {
        updateNavigator(slot, new Set(['']));
        return;
      }
      this.navigatorData = this.host.context.data;
    }
    this.lastCaret = undefined;
    this.lastCard = undefined;
    const current = ++this.version;
    this.cleanup?.();
    this.cleanup = undefined;
    // An old asynchronous renderer can finish after a tab switch, but only on its detached node.
    const scroll = slot.querySelector<HTMLElement>('#lbody')?.scrollTop ?? 0;
    let target: HTMLElement;
    if (this.kind === 'navigator') target = slot;
    else if (this.kind === 'inspector') {
      if (slot.contains(slot.ownerDocument.activeElement) && this.root?.classList.contains('mi-peek')) this.root.focus({ preventScroll: true });
      target = slot.ownerDocument.createElement('div');
      target.id = slot.id;
      slot.replaceWith(target);
      this.slot = target;
    } else {
      slot.empty();
      target = slot.createDiv({ cls: 'view' });
    }
    const renderedRef = this.kind === 'navigator' ? this.host.activeKind() : ref;
    const timed = isDock(this.kind) && this.host.startupDrawBudget > 0;
    if (timed) this.host.startupDrawBudget--;
    const start = timed ? performance.now() : undefined;
    let started = false;
    void Promise.resolve().then(() => {
      if (current !== this.version) return;
      started = true;
      return views[this.kind].draw(target, this.host.context, renderedRef);
    }).then(cleanup => {
      if (current === this.version) {
        this.cleanup = cleanup;
        const body = target.querySelector<HTMLElement>('#lbody');
        if (body && scroll) body.scrollTop = scroll;
        if (this.kind === 'navigator') {
          this.updateActive(this.host.activeKind());
        }
      } else cleanup?.();
    }).catch(error => {
      console.error('MI Planner could not render a workspace view.', { view: this.kind, ref, error });
      if (current === this.version) target.setText('화면을 열지 못했어요. 탭을 닫고 다시 여세요.');
    }).finally(() => {
      if (start !== undefined) performance.measure('mi-planner:mount:' + this.kind, {
        start, detail: { started, current: current === this.version },
      });
    });
  }

  refreshNavigator(paths: ReadonlySet<string>): void {
    if (this.kind === 'navigator' && this.slot) updateNavigator(this.slot, paths);
  }

  refreshQuery(): void {
    if (this.kind === 'issues' || this.kind === 'kanban' || this.kind === 'tasks') {
      this.slot?.firstElementChild?.dispatchEvent(new Event('mi-query-context'));
    }
  }

  followMovedNote(): void {
    if (this.kind !== 'note') return;
    const note = this.host.context.data.notes.get(this.ref);
    if (!note || !this.notePath || note.path === this.notePath) return;
    // ColumnSession follows the id. Replacing the DOM here interrupts the native IME.
    this.notePath = note.path;
    if (note.page === 'html') this.redraw();
  }

  updateActive(kind: Kind | ''): void {
    if (this.kind !== 'navigator') return;
    if (this.slot) {
      const item = this.host.context.activeTreeItem?.() ?? '';
      const plan = kind === 'plan' ? this.host.activePlanRef() : '';
      if (this.slot.dataset.screen === kind && this.slot.dataset.activePlan === plan &&
          this.slot.dataset.activeItem === item && kind !== 'structure') return;
      this.slot.dataset.activeItem = item;
      this.slot.dataset.screen = kind;
      this.slot.dataset.activePlan = plan;
    }
    this.refreshNavigator(new Set());
    for (const item of this.root?.querySelectorAll<HTMLElement>('[data-nav]') ?? []) {
      const selected = item.dataset.nav === kind;
      item.classList.toggle('on', selected);
      if (selected) {
        if (!item.hasAttribute('aria-current')) item.setAttribute('aria-current', 'page');
      } else item.removeAttribute('aria-current');
    }
  }

  paintDensity(): void {
    if (!this.root) return;
    this.root.dataset.density = this.host.density;
    this.root.dataset.lineSpacing = this.host.lineSpacing;
    const { listLine, journalLine } = this.host.linePitch;
    this.root.style.setProperty('--mi-list-line', String(listLine));
    this.root.style.setProperty('--mi-journal-line', String(journalLine));
  }
  redraw(rebuilt = false): void {
    const page = !rebuilt && isJournal(this.kind) && this.slot?.querySelector('.mi-jr');
    if (page) {
      page.dispatchEvent(new Event('mi-journal-refresh'));
      return;
    }
    // An open menu or input stays. The detail view keeps its values current by itself.
    if ((this.kind === 'structure' || this.kind === 'inspector' && this.detailSelection === this.host.context.selection) &&
        this.slot?.querySelector('[data-inline-held], .mi-native-inspector [data-panel-open][aria-expanded=true]')) return;
    // A location jump is a one-time request. Background redraws must not
    // reveal that issue again and undo a user's later collapse or selection.
    this.draw(this.kind === 'structure' ? this.ref.replace(/^(board:[^:]+):.+$/, '$1') : this.ref);
  }
  focus(): void {
    if (this.root && !this.root.contains(this.root.ownerDocument.activeElement)) this.root.focus({ preventScroll: true });
  }

  close(): void {
    this.restoring?.abort();
    this.version++;
    this.navigatorData = undefined;
    this.cleanup?.();
    this.cleanup = undefined;
    this.unbind?.();
    this.host.mounts.delete(this);
    this.root?.remove();
    this.root = undefined;
    this.slot = undefined;
  }
}

class MiView extends ItemView {
  private ref = '';
  private stateRequest = 0;
  readonly mount: Mount;
  constructor(leaf: WorkspaceLeaf, readonly kind: Kind, private readonly host: NativeHost) {
    super(leaf);
    // Obsidian skips non-navigable ItemViews when saving and traversing leaf history.
    this.navigation = !isDock(kind);
    this.mount = new Mount(kind, host, this.contentEl);
  }
  getViewType(): string { return viewType(this.kind); }
  getDisplayText(): string { return views[this.kind].label; }
  getIcon(): string { return views[this.kind].icon; }
  getState(): Record<string, unknown> {
    return { ...super.getState(), ref: this.ref };
  }
  override getEphemeralState() { return { ...super.getEphemeralState(), miPosition:this.mount.position() }; }
  override setEphemeralState(state:unknown) {
    super.setEphemeralState(state);
    this.mount.restore((state as {miPosition?:ViewPosition} | null)?.miPosition);
  }
  async setState(state: Record<string, unknown>, result: ViewStateResult): Promise<void> {
    const request = ++this.stateRequest;
    await super.setState(state, result);
    if (request !== this.stateRequest) return;
    const ref = this.kind === 'structure' && state.mode === 'free' ? 'free' : readRef(state);
    if (this.ref && ref !== this.ref) result.history = true;
    if (isBoardRequest(this.kind, ref)) {
      this.ref = '';
      this.mount.draw(ref);
    } else {
      this.ref = ref;
      this.mount.show(ref);
    }
  }
  async onOpen(): Promise<void> {
    if (this.kind === 'kanban') this.tabHeader()?.classList.add('mi-kanban-tab');
    this.mount.attach();
    // Obsidian calls setState after onOpen. Drawing an empty ref here would
    // mount the day editors before the requested week or month arrives.
    if (isDock(this.kind)) this.mount.show(this.ref);
  }
  async onClose(): Promise<void> {
    if (this.kind === 'kanban') this.tabHeader()?.classList.remove('mi-kanban-tab');
    this.stateRequest++;
    this.mount.close();
  }
  override onPaneMenu(menu:Menu,source:string) {
    super.onPaneMenu(menu,source);
    if (isJournal(this.kind)) {
      const place = parseJournalRef(this.contentEl.querySelector<HTMLElement>('.mi-jr')?.dataset.ref ?? '');
      if (place) historyMenu(menu,this.host,journalPath(place.date));
    }
  }
  private tabHeader(): HTMLElement | undefined {
    return (this.leaf as WorkspaceLeaf & { tabHeaderEl?: HTMLElement }).tabHeaderEl;
  }
}

function historyMenu(menu:Menu, host:NativeHost, path:string) {
  menu.addItem(item=>item.setTitle('이전 글 보기').setIcon('history').onClick(()=>host.action('history',path)));
}

function htmlMenu(menu:Menu,content:HTMLElement,path:string) {
  menu.addItem(item=>item.setTitle('수정').setIcon('pencil').onClick(()=>htmlCommand(content,path,'edit')));
  menu.addItem(item=>item.setTitle('새로고침').setIcon('refresh-cw').onClick(()=>htmlCommand(content,path,'reload')));
}

class MiFileView extends TextFileView {
  private ref = '';
  private document = '';
  readonly mount: Mount;
  constructor(leaf: WorkspaceLeaf, readonly kind: 'day' | 'note' | 'plan', private readonly host: NativeHost) {
    super(leaf);
    this.allowNoFile = kind === 'day' || kind === 'plan';
    this.mount = new Mount(kind, host, this.contentEl);
  }
  getViewType(): string { return viewType(this.kind); }
  getDisplayText(): string { return this.host.displayName(this.kind, this.currentRef()) || this.file?.basename || views[this.kind].label; }
  getIcon(): string {
    return this.kind === 'note' && this.host.ready && noteIcon(this.host.context.data, this.currentRef())?.shape || views[this.kind].icon;
  }
  syncTab(clear = false) {
    if (this.kind !== 'note') return;
    const id = this.currentRef();
    // WorkspaceLeaf has no public tab colour API. Never resolve tabs by display text.
    const header = (this.leaf as WorkspaceLeaf & {tabHeaderEl?: unknown}).tabHeaderEl;
    if (!header || typeof header !== 'object' || !('querySelector' in header) || typeof header.querySelector !== 'function') return;
    const el: HTMLElement | null = header.querySelector('.workspace-tab-header-inner-icon');
    if (!el) return;
    const choice = !clear && this.host.ready ? noteIcon(this.host.context.data, id) : null;
    if (choice) {
      el.dataset.noteIcon = id;
      paintNoteIcon(el, choice);
    } else if (el.dataset.noteIcon) {
      delete el.dataset.noteIcon;
      paintNoteIcon(el, null);
    }
  }
  getState(): Record<string, unknown> { return { ...super.getState(), ref: this.currentRef() }; }
  override getEphemeralState() { return { ...super.getEphemeralState(), miPosition:this.mount.position() }; }
  override setEphemeralState(state:unknown) {
    super.setEphemeralState(state);
    this.mount.restore((state as {miPosition?:ViewPosition} | null)?.miPosition);
  }
  async setState(state: Record<string, unknown>, result: ViewStateResult): Promise<void> {
    if (this.file && state.file && state.file !== this.file.path) result.history = true;
    this.ref = readRef(state);
    await super.setState(state, result);
    this.mount.show(this.currentRef());
    this.syncTab();
  }
  override onPaneMenu(menu:Menu,source:string) {
    super.onPaneMenu(menu,source);
    const note = this.kind==='note' && this.host.ready && this.host.context.data.notes.get(this.currentRef());
    if (this.file && this.kind!=='plan') historyMenu(menu,this.host,this.file.path);
    if (note && note.page==='html') htmlMenu(menu,this.contentEl,note.path);
  }
  getViewData(): string { return this.document; }
  setViewData(data: string): void { this.document = data; }
  clear(): void { this.document = ''; }
  override async save(clear?: boolean): Promise<void> { if (clear) this.clear(); }
  private currentRef(): string { return this.file && this.host.refForPath(this.kind, this.file.path) || this.ref; }
  async onOpen(): Promise<void> { this.mount.attach(); }
  async onClose(): Promise<void> { this.syncTab(true); this.mount.close(); }
}

const htmlFileType = 'mi-html-file';

// Obsidian replays unknown panes after registerView with the old ghost metadata.
// DeferredView reads the outer state before the registered view is constructed.
type TabState = ViewState & {title?: string; icon?: string};
export function restoredTab(state: TabState): TabState {
  if (!state.type?.startsWith('mi-') || (state.icon && !state.icon.endsWith('ghost') && state.title && state.title !== state.type)) return state;
  const kind = kinds.find(kind => viewType(kind) === state.type);
  const html = state.type === htmlFileType;
  const deck = state.type === 'mi-office-pptx';
  if (!kind && !html && !deck) return state;
  const file = state.state?.file;
  const name = typeof file === 'string' && (deck || html || kind && isFileView(kind))
    ? file.split('/').pop()?.replace(/\.(html?|md|p[op]tx)$/i,'') : '';
  const {label,icon} = kind ? views[kind] : deck ? {label:'PPT',icon:'presentation'} : {label:'HTML',icon:'code'};
  return { ...state, title: name || label, icon };
}
class HtmlFileView extends FileView {
  private request = 0;
  private cleanup?:()=>void;
  constructor(leaf:WorkspaceLeaf, private readonly host:NativeHost) {
    super(leaf);
    this.contentEl.addClass('mi-root','mi-host-content');
    this.register(host.bindKeys(this.contentEl,'note'));
  }
  getViewType() { return htmlFileType; }
  getIcon() { return 'code'; }
  canAcceptExtension(ext:string) { return /^html?$/i.test(ext); }
  override onPaneMenu(menu:Menu,source:string) {
    super.onPaneMenu(menu,source);
    if(this.file)htmlMenu(menu,this.contentEl,this.file.path);
  }
  async onLoadFile(file:TFile) {
    const request = ++this.request, path = file.path;
    if (!this.host.ready) return;
    try {
      if (!inNoteTree(path) && !isAttached(path) || !this.canAcceptExtension(file.extension)) throw Error('HTML 파일 위치를 확인하세요.');
      this.cleanup?.();
      this.cleanup=undefined;
      const wrapper=this.contentEl.ownerDocument.createElement('div');
      this.contentEl.replaceChildren(wrapper);
      const dispose=await mountHtml(wrapper,this.host.context,path,undefined,file);
      if(request!==this.request)dispose();
      else this.cleanup=dispose;
    } catch (error) {
      if (request !== this.request) return;
      console.error('MI Planner could not load the HTML file.', error);
      this.contentEl.textContent = 'HTML을 읽지 못했어요. 파일 위치와 읽기 권한을 확인하세요.';
    }
  }
  async onUnloadFile() {
    this.request++;
    this.cleanup?.();
    this.cleanup=undefined;
    this.contentEl.empty();
  }
}

type Hotkey = { modifiers: Modifier[]; key: string };
type NativeCommand = { id: string; name: string; hotkeys?: Hotkey[] };
type NativeApp = Plugin['app'] & {
  viewRegistry?: { getTypeByExtension?(ext:string):string | null };
  openWithDefaultApp?(path:string):Promise<void>;
  commands?: { commands: Record<string, NativeCommand>; executeCommandById(id: string): boolean };
  hotkeyManager?: { getHotkeys(id: string): Hotkey[] | undefined; customKeys?:CustomKeys };
  setting?: { open(): void; openTabById(id: string): void };
};

const shortcuts: [Hotkey, string, string][] = [
  [{ modifiers: ['Mod'], key: 'K' }, 'palette', '찾기 팔레트'],
  [{ modifiers: ['Ctrl'], key: 'Space' }, 'palette', '찾기 팔레트'],
  [{ modifiers: [], key: '/' }, 'palette', '찾기 팔레트'],
  [{ modifiers: ['Alt'], key: 'N' }, 'issue-page', '이슈와 노트 만들기'],
  [{ modifiers: ['Alt'], key: 'I' }, 'note-issue', '이슈 연결'],
  [{ modifiers: [], key: 'N' }, 'quick', '이슈 추가'],
  [{ modifiers: [], key: '[' }, 'left', '왼쪽 사이드바'],
  [{ modifiers: [], key: ']' }, 'right', '오른쪽 상세'],
  [{ modifiers: ['Mod', 'Shift'], key: '.' }, 'density', '밀도 바꾸기'],
  [{ modifiers: ['Mod'], key: 'Z' }, 'undo', '되돌리기'],
  [{ modifiers: ['Mod', 'Shift'], key: 'Z' }, 'redo', '다시 실행'],
  [{ modifiers: ['Ctrl'], key: 'Y' }, 'redo', '다시 실행'],
  [{ modifiers: [], key: '?' }, 'help', '단축키 도움말'],
];

export class NativeHost {
  readonly mounts = new Set<Mount>();
  readonly context: Context;
  startupDrawBudget = 16;
  private readonly finder: FindController;
  private data?: Data;
  private selection: Selection = {};
  private history: Selection[] = [];
  private priorToNote: Selection = {};
  private peek?: { leaf: WorkspaceLeaf; current: () => boolean; panel: HTMLElement; mount: Mount; opener: HTMLElement | null; escape: (event: KeyboardEvent) => void };
  private readonly sourceLeaves = new WeakMap<WorkspaceLeaf, string>();
  private readonly visits = new FileVisits();
  private unsubscribe?: () => void;
  private queueFrame?: number;
  private pendingPaths = new Set<string>();
  private readonly status: HTMLElement;
  private saving = 0;
  private saveFailed = false;
  private readonly words: ReturnType<typeof watchWordCount>;
  private disposed = false;
  private pendingPalette = false;
  private autoFoldedLeft = false;
  private narrow = false;
  private pendingNote?: string;
  private lastMain?: WorkspaceLeaf;
  private readonly switching = new WeakMap<WorkspaceLeaf, { ready: Promise<void>; queued: number }>();
  private pressedPane: Element | null = null;
  private lastJournal?: { ref: string; on: string };

  constructor(private readonly plugin: Plugin, private readonly options: HostOptions) {
    const host = this;
    // setData installs the issue and note actions only after the index is ready.
    const initial: Omit<Context, keyof ReturnType<typeof actions>> = {
      get data() {
        if (!host.data) throw new Error('MI workspace data is not ready.');
        return host.data;
      },
      guideStep: step => host.guide?.complete(step),
      guideLine: (editor, hasText, enter) => host.guide?.line(editor, hasText, enter),
      get officeEnabled() { return options.settings().officeEnabled; },
      filePath: file => webUtils?.getPathForFile?.(file) || (file as File & {path?:string}).path || '',
      // The renderer's own shell.trashItem fails on Windows (no COM there).
      shortcutTarget: path=>shell.readShortcutLink(path).target,
      trashItem: remote && (path => remote!.shell.trashItem(path)),
      get today() { return todayInSeoul(); }, get me() { return options.settings().name; }, get selection() { return host.selection; },
      open: (kind: Kind, ref?: string): ReturnType<Context['open']> => host.run(host.open(kind, ref)),
      source: path => host.run(host.source(path)),
      assignNumber: (path:string,duplicate?:string) => void host.run(host.numberFile(path,duplicate)),
      openFile: (path, external) => host.run(host.openFile(path, external)),
      showInFolder: (path:string) => host.showInFolder(path),
      htmlAction: (path,action) => void host.run(host.htmlAction(path,action)),
      activeTreeItem: () => host.activeTreeItem(),
      activeHtml: root => !!host.app.workspace.activeLeaf?.view.containerEl.contains(root),
      htmlTab: previous => { host.app.commands?.executeCommandById(previous?'workspace:previous-tab':'workspace:next-tab'); },
      select: (selection: Selection) => host.select(selection),
      refresh: () => host.refresh(),
      notify: (message: string) => { miNotice(message); },
      action: (name: string, ref?: string) => host.action(name, ref),
    };
    const ctx = initial as Context;
    this.context = ctx;
    this.finder = new FindController(ctx,()=>this.ready,id=>this.open('note',id));
    this.status = plugin.addStatusBarItem();
    this.status.classList.add('mi-root', 'mi-status');
    this.words = watchWordCount(this.status);
    plugin.register(this.words.dispose);
    const deckStatus = () => this.paintStatus();
    this.status.ownerDocument.addEventListener('mi-deck-status',deckStatus);
    plugin.register(()=>this.status.ownerDocument.removeEventListener('mi-deck-status',deckStatus));
  }

  private resizeTree(width:number) {
    const tree = this.app.workspace.leftSplit;
    const narrow = width < 980;
    if (narrow && !this.narrow && !tree.collapsed) {
      this.autoFoldedLeft = true;
      tree.collapse();
    } else if (this.autoFoldedLeft && (!narrow || !tree.collapsed)) {
      if (!narrow && tree.collapsed) tree.expand();
      this.autoFoldedLeft = false;
    }
    this.narrow = narrow;
  }

  private get app(): NativeApp { return this.plugin.app; }
  get ready(): boolean { return !!this.data && !this.disposed; }
  get density(): Density { return this.options.settings().density; }
  get linePitch(): Pick<MiSettings, 'listLine' | 'journalLine'> { return this.options.settings(); }
  get lineSpacing(): MiSettings['lineSpacing'] { return this.options.settings().lineSpacing; }

  private paletteKeyEnabled() {
    const manager = this.app.hotkeyManager;
    if (!manager) return true;
    const id = this.plugin.manifest.id + ':palette';
    return filePaletteEnabled(manager.customKeys ?? {
      [id]:manager.getHotkeys(id), 'editor:insert-link':manager.getHotkeys('editor:insert-link'),
    },id);
  }

  private visitTab = (key:keyof typeof historyCommands) => {
    const ws = this.app.workspace;
    const leaf = ws.activeLeaf;
    const target = leaf && this.visits.target(leaf,key);
    if (!target) return false;
    ws.setActiveLeaf(target,{focus:true});
    // Obsidian announces the change a little later. A file opened before that must come back here.
    this.lastMain = target;
    return true;
  };

  register(): void {
    const { plugin, app } = this;
    const doc = app.workspace.containerEl.ownerDocument;
    const blank = () => {
      const target = doc.activeElement;
      if (!target || (target !== doc.body && !target.closest('.mod-root [data-type=empty], .workspace-split.mod-root')) ||
          target.closest('.mi-root, input, textarea, select, [contenteditable=true], .workspace-sidedock') ||
          doc.querySelector('.modal-container, dialog[open], .prompt')) return false;
      const types: string[] = [];
      app.workspace.iterateRootLeaves(leaf => { types.push(leaf.view.getViewType()); });
      return emptyWorkspace(types);
    };
    // A redraw can detach the focused control without focusing its replacement.
    // The most recent root leaf may be behind a sidebar or a native Markdown tab.
    const activeMiTab = () => {
      const leaf = app.workspace.activeLeaf;
      if (!leaf || leaf.getRoot() !== app.workspace.rootSplit ||
          !(leaf.view instanceof MiView || leaf.view instanceof MiFileView) ||
          leaf.view.containerEl.ownerDocument !== doc || isDock(leaf.view.kind)) return;
      return leaf.view;
    };
    const fileView = () => {
      const leaf = app.workspace.activeLeaf;
      if (!leaf || leaf.getRoot()!==app.workspace.rootSplit || leaf.view instanceof MiView ||
          leaf.view instanceof MiFileView || leaf.view.containerEl.ownerDocument!==doc ||
          (doc.activeElement!==doc.body && !leaf.view.containerEl.contains(doc.activeElement))) return;
      if (miWorkspaceFile(leaf.getViewState().state?.file)) return leaf.view;
    };
    const onWorkspaceKey = (event: KeyboardEvent) => {
      // What was typed for an opening note goes into it first. The field sends the key on by itself.
      if (event.defaultPrevented || inputWaiting(doc) && doc.activeElement!.matches('[aria-label="노트 입력"]')) return;
      const ctrlK = (event.ctrlKey || event.metaKey) && (event.code==='KeyK' || event.key.toLowerCase()==='k');
      if (ctrlK && !this.paletteKeyEnabled()) return;
      if (this.ready && (ctrlK || event.altKey) && fileView() && event.target===doc.activeElement &&
          !workspaceBlocked(doc)) {
        if (ctrlK && routePaletteKey(event,this.context)) return false;
        if (navigateHistory(this.app,event,this.visitTab)) return false;
      }
      if (this.ready && !event.isComposing && event.keyCode !== 229 && event.altKey &&
          !event.ctrlKey && !event.metaKey && !event.shiftKey && (event.code === 'KeyN' || event.code === 'KeyI') &&
          (isElement(event.target) && event.target.closest('.mi-root') || activeMiTab() && event.target === doc.body) &&
          !doc.querySelector('dialog[open],.modal-container,.prompt,.menu')) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!event.repeat) this.action(event.code === 'KeyI' ? 'note-issue' : 'issue-page');
        return false;
      }
      if (this.ready && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
          !event.isComposing && event.keyCode !== 229 && (event.code === 'Digit1' || event.key === '1') &&
          !workspaceBlocked(doc)) {
        const tab = activeMiTab();
        if (tab && !isJournal(tab.kind) && isElement(event.target) &&
            (event.target === doc.body || tab.containerEl.contains(event.target)) &&
            !event.target.closest('.le, .mi-office, .mi-html, [contenteditable=true], textarea, .mi-find, .mi-palette')) {
          event.preventDefault();
          event.stopImmediatePropagation();
          if (!event.repeat) this.context.open('day',this.context.today);
          return false;
        }
      }
      // Native history restores a leaf with BODY focused after replacing its view.
      if (event.altKey && activeMiTab() && canRouteBodyKey(doc,event) && navigateHistory(this.app,event,this.visitTab)) return false;
      const action = bodyShortcut(event);
      if (action && (this.ready || action === 'palette') && activeMiTab() && canRouteBodyKey(doc,event)) {
        if (action === 'palette' && event.repeat) return;
        event.preventDefault();
        event.stopPropagation();
        this.action(action);
        return false;
      }
      if (this.ready && event.target === doc.activeElement && action === 'palette' &&
          blank() && routePaletteKey(event, this.context)) return false;
    };
    const workspaceKeys = app.scope.register(null, null, onWorkspaceKey);
    // Obsidian 1.13 handles insert-link before app.scope handlers, even on its empty tab.
    let workspaceScope: Scope | undefined;
    let parent: Scope | undefined;
    // A press moves focus itself. Recovering in between returns the caret to the pane being left.
    let pressing = false;
    const syncWorkspaceScope = () => {
      if (this.disposed) return;
      const view = app.workspace.activeLeaf?.view;
      if (!pressing && doc.activeElement === doc.body && this.ready && (view instanceof MiView || view instanceof MiFileView) &&
          view.containerEl.ownerDocument === doc && !workspaceBlocked(doc)) view.mount.focus();
      const file = this.ready && fileView();
      const needed = file && !workspaceBlocked(doc) ? file.scope ?? app.scope :
        (doc.activeElement === doc.body && !!activeMiTab() && !workspaceBlocked(doc)) ||
        (this.ready && blank()) ? app.scope : undefined;
      if (needed === parent) return;
      if (workspaceScope) app.keymap.popScope(workspaceScope);
      parent = needed;
      workspaceScope = needed && new Scope(needed);
      if (workspaceScope) {
        workspaceScope.register(null, null, onWorkspaceKey);
        pushScope(app, workspaceScope, doc);
      }
    };
    plugin.registerDomEvent(doc, 'focusin', syncWorkspaceScope);
    plugin.registerDomEvent(doc, 'wheel', wheelZoom(step => this.action('zoom', String(step))), { passive: false });
    plugin.registerDomEvent(doc, 'keydown', event => {
      if (!resetKey(event)) return;
      event.preventDefault();
      this.action('zoom-reset');
    });
    plugin.registerDomEvent(doc, 'pointerdown', event => {
      this.pressedPane = (event.target as Element).closest('.workspace-leaf');
      pressing = true;
    }, true);
    // A native drag ends the press with pointercancel instead of pointerup.
    for (const type of ['pointerup', 'pointercancel'] as const) {
      plugin.registerDomEvent(doc, type, () => { pressing = false; queueMicrotask(syncWorkspaceScope); }, true);
    }
    // A redraw while another window had focus left the scope unregistered.
    plugin.registerDomEvent(doc.defaultView!, 'focus', syncWorkspaceScope);
    // A theme can move the status bar without resizing it.
    plugin.registerEvent(app.workspace.on('css-change', () => refreshStatusInset(doc)));
    // Closing a modal can leave BODY active without dispatching focusin.
    plugin.registerDomEvent(doc, 'focusout', event => {
      if (event.relatedTarget) return;
      // Chromium reports BODY and a null relatedTarget until focus enters a sandboxed frame.
      if (activeMiTab()?.containerEl.querySelector('.mi-html iframe') || doc.querySelector('.mi-html iframe:hover'))
        doc.defaultView!.setTimeout(syncWorkspaceScope, 0);
      else queueMicrotask(syncWorkspaceScope);
    });
    plugin.registerEvent(app.workspace.on('layout-change', syncWorkspaceScope));
    // Typing waits a few seconds for its save. Quitting must not.
    plugin.registerEvent(app.workspace.on('quit', tasks => {
      if (this.context?.data) for (const editor of editorsFor(this.context.data)) tasks.add(async () => { await editor.flush(); });
      // One field that cannot be saved must not end the wait for the others.
      for (const write of unopenedInput) tasks.add(() => write().catch(error => console.error('MI Planner could not save a field on quit.',error)));
    }));
    plugin.registerEvent(app.workspace.on('active-leaf-change', syncWorkspaceScope));
    plugin.registerEvent(app.workspace.on('file-open', syncWorkspaceScope));
    // Chrome may omit focusout when a focused descendant is removed.
    const removed = new MutationObserver(records => {
      if (doc.activeElement === doc.body && records.some(record => record.removedNodes.length)) syncWorkspaceScope();
    });
    removed.observe(doc.body, { childList: true, subtree: true });
    plugin.register(() => removed.disconnect());
    plugin.registerDomEvent(doc.defaultView!, 'keydown', onWorkspaceKey, true);
    plugin.register(() => {
      if (workspaceScope) app.keymap.popScope(workspaceScope);
      app.scope.unregister(workspaceKeys);
    });
    const scheme = app.workspace.containerEl.ownerDocument.defaultView!.matchMedia('(prefers-color-scheme: dark)');
    const applySystem = () => {
      if (this.options.settings().appearance === 'system') this.applyAppearance(true);
    };
    scheme.addEventListener('change', applySystem);
    plugin.register(() => scheme.removeEventListener('change', applySystem));
    app.workspace.onLayoutReady(() => { if (!this.disposed) this.applyAppearance(); });
    try {
      plugin.register(around(WorkspaceLeaf.prototype, 'setViewState', original => {
        const host = this;
        return async function (this: WorkspaceLeaf, state, ...args) {
          const redirected = host.redirect(this, state);
          const opened = host.expectInput(this, redirected);
          try {
            if (redirected === state) return await original.call(this, restoredTab(state), ...args);
            try { await original.call(this, redirected, ...args); }
            catch (error) {
              console.warn('MI Planner fell back to the native Markdown editor.', error);
              await original.call(this, state, ...args);
              host.banner(this);
            }
          } finally { opened?.(true); }
        };
      }));
      // Showing a page takes the keyboard from everything outside it. What is being typed for that page waits outside it.
      plugin.register(around(WorkspaceLeaf.prototype, 'setEphemeralState', original => function (this: WorkspaceLeaf, state) {
        const waits = state?.focus && (this.view instanceof MiView || this.view instanceof MiFileView) && inputWaiting(this.view.containerEl.ownerDocument);
        original.call(this, waits ? {...state, focus: false} : state);
      }));
    } catch (error) { console.warn('MI Planner could not intercept native Markdown opens.', error); }
    // Obsidian calls getViewType in its base constructor, before parameter properties exist.
    for (const kind of kinds) {
      const type = viewType(kind);
      const View = isFileView(kind)
        ? class extends MiFileView { override getViewType() { return type; } }
        : class extends MiView { override getViewType() { return type; } };
      plugin.registerView(type, leaf => isFileView(kind)
        ? new (View as typeof MiFileView)(leaf, kind, this)
        : new (View as typeof MiView)(leaf, kind, this));
    }
    plugin.registerView(htmlFileType,leaf=>new HtmlFileView(leaf,this));
    this.finder.install(plugin);
    const commands = this.commands(true);
    const known = new Set([...commands.map(command=>command.id),...slashIds]);
    const key = 'mi-planner:command-usage';
    let usage:CommandUsage;
    try { usage = readUsage(app.loadLocalStorage(key),known); }
    catch { console.warn('MI Planner could not read local command usage.'); usage = readUsage(null,known); }
    const saveUsage = (next:CommandUsage) => {
      usage = next;
      try { app.saveLocalStorage(key,usage); }
      catch { this.context.notify('기기에 찾기 설정을 저장하지 못했어요. 저장 공간을 확인하세요.'); }
    };
    this.context.commandUsage = {
      get mode() { return usage.mode; },
      get recentCount() { return usage.recentCount; },
      setRecentCount: recentCount=>saveUsage({...usage,recentCount}),
      get order() { return commandOrder(usage); },
      setMode: mode=>saveUsage({...usage,mode}),
      record: id=>saveUsage(recordRun(usage,id,Date.now(),known)),
    };
    for (const command of commands) {
      const item = plugin.addCommand({ id: command.id, name: command.title, checkCallback: checking => {
        if (!this.ready || (command.id === 'remove-image-embed' && !selectedImageAction(this.context))) return false;
        if (command.id === 'choose-note-icon' && !this.noteButton()) return false;
        if (command.id === 'toggle-note-branches' && !this.branchButton()) return false;
        if (command.id === 'find-body' && !this.finder.available()) return false;
        if (!checking) command.run();
        return true;
      } });
      item.name = `MI: ${command.title}`;
    }
    registerRibbonIcons(plugin);
    plugin.addRibbonIcon('mi-navigator', 'MI 탐색', () => this.run(this.open('navigator')));
    plugin.addRibbonIcon('mi-finder', 'MI 찾기', () => this.action('palette'));
    plugin.addRibbonIcon('mi-journal', 'MI 일지', () => this.run(this.open('today')));
    plugin.addRibbonIcon('mi-shortcuts', 'MI 단축키 도움말', () => this.action('help'));
    plugin.registerEvent(app.workspace.on('layout-change', () => {
      refreshStatusInset(doc);
      this.checkPeek();
      if (this.ready) {
        this.syncTabs();
        // Native history and setViewState can replace the view in the same active leaf.
        const kind = this.activeKind();
        for (const mount of this.mounts) mount.updateActive(kind);
      }
    }));
    plugin.registerEvent(app.workspace.on('file-open', () => {
      this.checkPeek();
      const leaf = this.mainLeaf();
      if (leaf) this.banner(leaf);
      if (this.ready) {
        const kind = this.activeKind();
        for (const mount of this.mounts) mount.updateActive(kind);
      }
    }));
    plugin.registerEvent(app.workspace.on('active-leaf-change', leaf => {
      if (leaf?.getRoot() === app.workspace.rootSplit) this.lastMain = leaf;
      this.checkPeek();
      this.paintStatus();
      if (leaf && !(leaf.view instanceof MiView || leaf.view instanceof MiFileView)) this.pendingPalette = false;
      const kind = this.activeKind();
      if (this.ready && leaf?.view instanceof MiView && isJournal(leaf.view.kind)) {
        const place = parseJournalRef(readRef(leaf.getViewState().state ?? {}));
        if (place?.view === 'day') this.context.data.visitJournal(place.date);
      }
      if (!this.ready && this.pressedPane && leaf?.view instanceof MiFileView && leaf.view.kind === 'note' && leaf.view.file)
        this.pendingNote = leaf.view.file.path;
      if (this.ready && leaf?.view instanceof MiFileView && leaf.view.kind === 'note') {
        const ref = readRef(leaf.getViewState().state ?? {});
        // Returning focus from the tree can activate the note after its issue peek opens.
        if (this.peek?.leaf !== leaf && this.context.data.notes.has(ref)) this.selectNote(ref);
      } else if (leaf && this.selection.note && kind && !isDock(kind) && kind !== 'note') {
        this.select(this.priorToNote);
      }
      for (const mount of this.mounts) mount.updateActive(kind);
    }));
    const activeWindow = app.workspace.containerEl.ownerDocument.defaultView;
    if (activeWindow) {
      let compact = false;
      plugin.registerEvent(app.workspace.on('layout-change',()=>{
        if (this.narrow && !app.workspace.leftSplit.collapsed) this.autoFoldedLeft = false;
      }));
      const resize = () => {
        if (activeWindow.innerWidth < 1180 && !compact) app.workspace.rightSplit.collapse();
        this.resizeTree(activeWindow.innerWidth);
        compact = activeWindow.innerWidth < 1180;
      };
      let shownDate = this.context.today;
      let checkingDate = false;
      const syncDate = async () => {
        if (!this.ready || checkingDate || shownDate === this.context.today) return;
        checkingDate = true;
        try {
          const saves: Promise<void>[] = [];
          for (const mount of this.mounts) if (isJournal(mount.kind)) mount.flushJournal(saves);
          await Promise.all(saves);
          if (!this.ready) return;
          shownDate = this.context.today;
          for (const mount of this.mounts) {
            if (isJournal(mount.kind) || mount.kind === 'navigator') mount.redraw();
            else mount.refreshQuery();
          }
          this.paintStatus();
        } finally { checkingDate = false; }
      };
      const sync = () => this.run(syncDate());
      plugin.registerInterval(activeWindow.setInterval(sync, 15000));
      activeWindow.addEventListener('focus', sync);
      plugin.register(() => activeWindow.removeEventListener('focus', sync));
      activeWindow.addEventListener('resize', resize);
      plugin.register(() => activeWindow.removeEventListener('resize', resize));
    }
  }

  setData(data: Data): void {
    this.unsubscribe?.();
    const record = async (promise: Promise<void>, label: string, message?: string) => {
      await this.track(promise);
      if (this.disposed || (!message && !/할 일로 만들기|다음 날로 옮기기|노트 트리 편집/.test(label))) return;
      const last = data.captureUndo?.();
      if (last?.label === label) undoToast(this.context, message ?? label.replace(/할 일로 만들기$/, '할 일로 만들었어요.'), () => this.track(last.run()));
      else if (message && label.includes('할 일')) this.context.notify(message);
    };
    if (this.context.office) data.tree?.setPresentationGuard(this.context.office.flush);
    this.data = { ...data,
      tree: data.tree && { ...data.tree,
        trashBranch: (...args) => {
          dismissUndo(this.context);
          const release = this.keepFocus();
          return this.track(data.tree!.trashBranch(...args)).finally(release);
        },
        apply: (moves, writes, notice) => record(data.tree!.apply(moves,writes), '노트 트리 편집',
          notice ?? '하위 페이지를 만들었어요.') },
      commit: (label,writes,detail) => {
        const release = writes.some(write => 'trash' in write) ? this.keepFocus() : undefined;
        return record(data.commit(label,writes,detail),label,detail?.notice).finally(release);
      }, writeSteps: (...args) => this.track(data.writeSteps(...args)),
      undo: path => { dismissUndo(this.context); return this.track(data.undo(path)); },
      redo: path => { dismissUndo(this.context); return this.track(data.redo(path)); },
    };
    Object.assign(this.context, actions(this.context));
    if (data.drafts) {
      const refreshNotice = draftNotice(this.status.ownerDocument,this.context,data.drafts.paths);
      data.drafts.changed = () => { this.paintStatus(); refreshNotice?.(); };
    }
    const prior = data.state<Selection>('lastSelection', {});
    if (prior?.issue && data.issues.has(prior.issue)) this.selection = prior;
    this.unsubscribe = data.subscribe(path => {
      if (path === GUIDE || path === SCHEMA) return;
      invalidatePalette(this.context.data, path);
      this.scheduleRefresh(path);
    });
    void recoverFirstInput(this.app,this.context);
    for (const leaf of this.app.workspace.getLeavesOfType('markdown')) this.banner(leaf);
    // A rebuilt index has new subscriptions. Ordinary date refreshes keep the editors alive.
    for (const mount of this.mounts) mount.redraw(true);
    for (const {view} of this.app.workspace.getLeavesOfType(htmlFileType)) {
      if (view instanceof HtmlFileView && view.file) void view.onLoadFile(view.file);
    }
    this.paintStatus();
  }

  private stateRef(kind: Kind): string {
    const [leaf] = this.app.workspace.getLeavesOfType(viewType(kind));
    return readRef(leaf?.getViewState().state ?? {});
  }

  async removeSample(doc: Document): Promise<void> {
    let cancelled = false;
    const count = await clearSample(this.context.data, examples, total => new Promise<boolean>(resolve => {
      const modal = doc.createElement('dialog');
      modal.className = 'mi-root mi-sample-confirm';
      modal.setAttribute('aria-label', '예시 치우기');
      modal.createEl('h3', { text: '예시 파일 ' + total + '개를 휴지통으로 옮길까요?' });
      modal.createEl('p', { text: '직접 쓰거나 수정한 파일은 그대로 남아요.' });
      const actions = modal.createDiv({cls:'mf'});
      actions.createEl('button', {text:'취소',cls:'btn',attr:{type:'button'}}).onclick = () => modal.close();
      actions.createEl('button', {text:'휴지통으로 옮기기',cls:'btn pri',attr:{type:'button'}}).onclick = () => modal.close('trash');
      modal.onclose = () => {
        cancelled = modal.returnValue !== 'trash';
        modal.remove();
        resolve(!cancelled);
      };
      doc.body.append(modal);
      modal.showModal();
    }), () => Promise.all(editorsFor(this.context.data).map(editor => editor.flush())));
    if (!cancelled) this.context.notify(count ? `예시 파일과 빈 폴더 ${count}개를 휴지통으로 옮겼어요. 수정한 파일은 남겼어요.` : '치울 예시 파일이 없어요.');
  }

  guide?: FirstFive;

  guideLeaf() {
    return this.mainLeaf()?.view.containerEl;
  }

  private historyLeaf() {
    const workspace = this.app.workspace;
    if (workspace.activeLeaf) return workspace.activeLeaf;
    const recent = workspace.getMostRecentLeaf(workspace.rootSplit);
    const root = recent?.view.containerEl;
    return root?.contains(root.ownerDocument.activeElement) ? recent : null;
  }

  /** A closed page hands focus to another note, in the next pane or its own, where the next key would edit that note. */
  private keepFocus(): ()=>void {
    const doc = this.viewDocument(), from = doc.activeElement as HTMLElement;
    // A pressed dialog button is disabled while it works, which leaves nothing focused.
    const origin = from === doc.body ? doc.querySelector('dialog[open]') ?? from : from;
    const pane = origin.closest('.mod-root .workspace-leaf');
    const dock = origin.closest('.mod-left-split,.mod-right-split') ?? doc.querySelector('.mod-left-split');
    if (!dock) return () => {};
    const shown = () => {
      let file: TFile | null = null;
      this.app.workspace.iterateAllLeaves(({view}) => { if (pane?.contains(view.containerEl) && view instanceof FileView) file = view.file; });
      return file as TFile | null;
    };
    const page = shown(), name = page?.name;
    const guard = () => {
      if (!doc.activeElement?.closest('.mod-root')) return;
      const now = pane?.isConnected ? shown() : null;
      if (pane?.isConnected && (now === page || now?.name === name)) return;
      const target = from.isConnected && dock.contains(from) ? from : dock.querySelector<HTMLElement>('[data-node][tabindex="0"]') ??
        dock.querySelector<HTMLElement>('[data-type="mi-nav"] button');
      target?.focus({preventScroll:true});
    };
    const stop = new AbortController(), options = {capture:true,signal:stop.signal};
    doc.addEventListener('focusin', guard, options);
    // The pane can swap its page without moving focus.
    const timer = setInterval(guard, 50);
    stop.signal.addEventListener('abort', () => clearInterval(timer));
    doc.addEventListener('pointerdown', () => stop.abort(), options);
    // These may leave the dock on purpose. Arrows, letters and another undo stay in it.
    doc.addEventListener('keydown', event => {
      if (['Enter','Tab','Escape',' '].includes(event.key) || /^F\d/.test(event.key) ||
        ((event.ctrlKey || event.metaKey || event.altKey) && !/^[zy]$|^(Control|Shift|Alt|Meta)$/i.test(event.key))) stop.abort();
    }, options);
    return () => { setTimeout(() => stop.abort(), 3000); };
  }

  /** Files on screen. Undo never reaches text in a file that is not visible. */
  private openPaths(): string[] {
    const paths: string[] = [];
    this.app.workspace.iterateAllLeaves(({view}) => {
      if (!view.containerEl.getClientRects().length) return;
      if (view instanceof FileView && view.file) paths.push(view.file.path);
      const table = view.containerEl.querySelector<HTMLElement>('.mi-plan[data-step-file]');
      if (table?.dataset.stepFile && table.getClientRects().length) paths.push(table.dataset.stepFile);
      for (const day of view.containerEl.querySelectorAll<HTMLElement>('.mi-jr:not(.mi-ghost) .jr-day[data-day]'))
        if (day.getClientRects().length) paths.push(journalPath(day.dataset.day!));
    });
    // The memo in an open detail panel is on screen too.
    const peek = this.peek, issue = peek && !peek.panel.inert && peek.current() && this.context.data.issues.get(this.selection.issue ?? '');
    if (issue) paths.push(issue.path);
    return paths;
  }

  private historyTarget(leaf: WorkspaceLeaf): HistoryScope | undefined {
    const root = leaf.view.containerEl;
    if (root.closest('[inert],.mi-ghost')) return;
    // A drop in the native explorer leaves nothing focused, so fall back to the pane last pressed.
    const pane = root.ownerDocument.activeElement?.closest('.workspace-leaf') ?? this.pressedPane;
    // The note tree or another dock: a moved note, an icon, or a change in a visible file.
    if (pane && !pane.contains(root) || root.closest('.mod-left-split,.mod-right-split'))
      return (pane ?? root).getClientRects().length ? {open:this.openPaths(),screen:this.mainLeaf()?.view.getViewType()} : undefined;
    if (!root.getClientRects().length) return;
    const {type,state} = leaf.getViewState();
    const file = typeof state?.file === 'string' ? state.file : undefined;
    const ref = readRef(state ?? {});
    if (type === 'mi-tasks') return {list:true};
    // A plan undoes its own table, as Ctrl+Z in it does.
    if (type === 'mi-plan') return root.querySelector<HTMLElement>('[data-step-file]')?.dataset.stepFile || file;
    if (['mi-structure','mi-kanban','mi-issues','mi-evaluation'].includes(type)) return {open:this.openPaths(),screen:type};
    if (type === 'mi-note' && root.querySelector('.mi-note')?.getClientRects().length) {
      const note = this.context.data.notes.get(ref);
      if (note && file && note.path !== file) return;
      return {open:this.openPaths(),note:note?.path ?? file};
    }
    if (type === 'mi-day' && root.querySelector('.mi-day')?.getClientRects().length) {
      return file || (isDateKey(ref) ? journalPath(ref) : undefined);
    }
    if (!['mi-today','mi-week','mi-month'].includes(type)) return;
    const page = root.querySelector<HTMLElement>('.mi-jr:not(.mi-ghost)');
    if (!page?.getClientRects().length) return;
    if (page.dataset.history === 'list') return {list:true};
    const place = parseJournalRef(page.dataset.ref ?? '');
    if (place) return this.context.data.journals.get(place.date) ?? journalPath(place.date);
  }

  rememberJournal(mount: Mount, ref: string): void {
    const active = this.mainLeaf()?.view;
    if (!(active instanceof MiView) || active.mount !== mount) return;
    // The journal changes days inside one view without a native file-open event.
    const place = parseJournalRef(ref);
    if (place?.view === 'day') this.context.data.visitJournal(place.date);
    // Keep the previous ref in getState until Obsidian snapshots this date change.
    // A late journal snapshot must not replace a note that is already opening.
    if (active.getState().ref !== ref && !this.switching.has(active.leaf)) {
      const change = {ready:active.leaf.setViewState({type:active.getViewType(),state:{ref}}),queued:0};
      this.switching.set(active.leaf,change);
      this.run(change.ready.finally(()=>this.switching.delete(active.leaf)).then(()=>{
        for (const view of this.mounts) view.refreshNavigator(new Set());
      }));
    }
    this.lastJournal = { ref, on: this.context.today };
    for (const view of this.mounts) view.refreshNavigator(new Set());
    this.app.workspace.requestSaveLayout();
    this.run(this.context.data.remember('lastView', { kind: 'today', ref, journal: this.lastJournal }));
  }

  async showStart(firstRun=false): Promise<void> {
    const { workspace } = this.app;
    const priorTab = workspace.getMostRecentLeaf(workspace.rootSplit)?.getViewState();
    const navStart = performance.now();
    await workspace.ensureSideLeaf(viewType('navigator'), 'left', { reveal: true });
    performance.measure('mi-planner:ensureSideLeaf:navigator', { start: navStart });
    const data = this.context.data;
    const prior = data.state<Selection>('lastSelection', {});
    const previous = this.selection;
    if (prior.issue && data.issues.has(prior.issue)) this.selection = prior;
    else {
      let first = '';
      for (const issue of data.issues.values()) {
        if (issue.status === 'doing' && issue.planned === this.context.today &&
          (!first || issue.id.localeCompare(first) < 0)) first = issue.id;
      }
      this.selection = first ? { issue: first } : {};
    }
    if (previous.issue !== this.selection.issue || previous.note !== this.selection.note ||
      previous.step !== this.selection.step || previous.plan !== this.selection.plan) this.refresh('inspector');
    const initial = this.options.settings().start === 'plan' ? 'plan' : 'today';
    const saved = data.state<{kind:Kind,ref:string,journal?:{ref:string;on:string}}|null>('lastView', null);
    if (saved?.journal?.on === this.context.today && typeof saved.journal.ref === 'string') this.lastJournal = saved.journal;
    const canRestore = saved && typeof saved.ref === 'string' && kinds.includes(saved.kind) && !isDock(saved.kind)
      && (saved.kind !== 'plan' || !saved.ref || data.plans.has(saved.ref))
      && (saved.kind !== 'day' || isDateKey(saved.ref))
      && (saved.kind !== 'note' || data.notes.has(saved.ref) || data.issues.has(saved.ref));
    const requested = this.pendingNote;
    this.pendingNote = undefined;
    if (requested && data.notes.has(requested)) await this.open('note',requested);
    else if (requested && this.typeFor(requested)==='note') await this.open('note',requested);
    else if (requested && inNoteTree(requested)) await this.source(requested);
    else if (!firstRun && saved && canRestore) {
      if ((isJournal(saved.kind) || saved.kind === 'day') && saved.journal && !this.lastJournal) await this.open('day', this.context.today);
      else await this.open(saved.kind, ['structure','issues','kanban'].includes(saved.kind) ? '' : saved.ref);
    } else {
      const legacy = !firstRun && initial === 'today' && priorTab
        ? restoredJournal(priorTab.type, readRef(priorTab.state ?? {}), this.context.today) : undefined;
      await this.open(initial, initial === 'today' ? legacy ?? this.context.today : '');
    }
    this.startupDrawBudget = 0;
    const width = workspace.containerEl.ownerDocument.defaultView?.innerWidth ?? 1440;
    if (width < 1180) workspace.rightSplit.collapse();
    this.resizeTree(width);
    if (this.pendingPalette) {
      this.pendingPalette = false;
      const doc = workspace.containerEl.ownerDocument;
      const leaf = workspace.activeLeaf;
      if (!workspaceBlocked(doc) && leaf?.getRoot() === workspace.rootSplit &&
          (leaf.view instanceof MiView || leaf.view instanceof MiFileView) &&
          (doc.activeElement === doc.body || (doc.activeElement?.closest('.mi-host-content > .mi-root') && !isEditing(doc.activeElement)))) this.action('palette');
    }
  }

  async open(kind: Kind, ref = '', newTab = false): Promise<void> {
    const doc = this.ready && this.mainLeaf()?.view.containerEl.ownerDocument;
    if (doc && kind !== 'note' && kind !== 'inspector') { stopEarlyKeys(doc); stopOpening(doc); }
    if (!doc || kind !== 'note' && kind !== 'day') { await this.openNow(kind,ref,newTab); return; }
    if (kind === 'note' && ref.endsWith('.md')) ref = this.refForPath('note',ref);
    const asked = kind === 'note' && !newTab && this.app.vault.getFileByPath(this.context.data.notes.get(ref)?.path ?? '');
    if (asked && resumeFirstInput(doc,asked.path,asked.stat.ctime)) return;
    const opened = this.waitsForInput(doc,kind,ref) ? openingInput(doc,this.context,kind,ref,() => this.mainLeaf()?.view.containerEl) : undefined;
    let done = false;
    try { done = !!(kind === 'note' ? await this.openNote(doc,ref,newTab) : await this.openNow(kind,ref,newTab)); }
    finally { opened?.(done || kind === 'day'); }
  }

  /** Going back or forward, and links Obsidian opens itself, do not pass through open(). */
  private expectInput(leaf: WorkspaceLeaf, state: ViewState) {
    if (!this.ready || this.app.workspace.activeLeaf !== leaf || this.mainLeaf() !== leaf) return;
    const doc = leaf.view.containerEl.ownerDocument, ref = readRef(state.state ?? {});
    const kind = state.type === viewType('note') ? 'note' : state.type === viewType('day') ? 'day' : undefined;
    if (!kind) { if (leaf.getViewState().type !== state.type) stopOpening(doc); return; }
    if (ref && this.waitsForInput(doc,kind,ref)) return openingInput(doc,this.context,kind,ref,() => leaf.view.containerEl);
  }

  /** Whether another page is about to replace the one that has the keyboard. */
  private waitsForInput(doc: Document, kind: 'note' | 'day', ref: string) {
    const active = doc.activeElement, leaf = this.mainLeaf()!;
    // A new note brings a field of its own, and a dialog or a name being typed keeps the keyboard.
    if (titleFirst.get(doc) === ref || titleWaiting(doc) || active?.closest('dialog[open],.modal-container,.mi-peek') ||
        isEditing(active) && !leaf.view.containerEl.contains(active) && !(leaf.view.getViewType() === 'empty' && active!.closest('.mod-root .le')) && !active!.matches('textarea[aria-label="노트 입력"]')) return false;
    if (kind === 'day') return isDateKey(ref) && !isJournal(this.activeKind() || 'note');
    const note = this.context.data.notes.get(ref), shown = leaf.getViewState();
    return !!note && note.page !== 'html' && (isOpening(doc) || !(shown.type === viewType('note') && readRef(shown.state ?? {}) === ref));
  }

  private async openNote(doc: Document, ref: string, newTab: boolean) {
    const early = collectEarlyKeys(doc,ref);
    let leaf: WorkspaceLeaf | void = undefined;
    try { leaf = await this.openNow('note',ref,newTab); }
    finally {
      const keys = early();
      const root = leaf?.view.containerEl.querySelector<HTMLElement>('.mi-root');
      // A note that was already open mounts nothing, so it receives the keys as if they came now.
      if (keys.length && root) for (const event of keys) root.dispatchEvent(new KeyboardEvent('keydown',event));
      else if (keys.length) this.context.notify('노트가 열리기 전에 위치가 바뀌었어요. 입력한 글을 확인하세요.');
    }
    return leaf;
  }

  private async openNow(kind: Kind, ref: string, newTab: boolean): Promise<WorkspaceLeaf | void> {
    if (!this.ready) {
      if (kind==='note' && ref && !this.disposed) this.pendingNote = ref;
      return;
    }
    const { workspace } = this.app;
    if (kind === 'inspector') return this.showPeek(ref);
    if (kind === 'navigator') { await workspace.ensureSideLeaf(viewType(kind), 'left', { reveal: true }); return; }
    const { data, today } = this.context;
    if (kind === 'note' && ref.endsWith('.md')) ref = this.refForPath('note',ref);
    const reveal = kind === 'structure' && ref.startsWith('reveal:') ? ref.slice(7) : '';
    if (reveal && !data.issues.has(reveal)) {
      this.context.notify('이 구조에서 이슈를 찾을 수 없어요. 전체 이슈를 확인하세요.');
      return;
    }
    const quick = kind === 'today' && ref === 'quick-add';
    if (kind === 'day' && !newTab) {
      kind = 'today';
      if (!isDateKey(ref)) ref = today;
    }
    const page = isJournal(kind);
    if (isJournal(kind)) {
      const saved = this.lastJournal?.on === today ? this.lastJournal.ref : '';
      const date = parseJournalRef(saved)?.date ?? today;
      ref = formatJournalRef(journalPlace(ref || (kind === 'today' ? saved : date), today, kind));
      kind = 'today';
    }
    if (kind === 'plan' && !ref) ref = data.plans.keys().next().value ?? '';
    if (kind === 'day' && !isDateKey(ref)) ref = today;
    const path = kind === 'plan' ? data.plans.get(ref)?.path : kind === 'note' ? data.notes.get(ref)?.path ?? data.issues.get(ref)?.path ?? ref : kind === 'day' ? data.journals.get(ref) : undefined;
    const file = path ? this.app.vault.getFileByPath(path) : null;
    if ((kind === 'note' || (kind === 'plan' && (ref || data.plans.size))) && !file) {
      this.context.notify(kind === 'plan' ? '열 수 있는 Plan이 없어요. 제품을 가져오세요.' : '노트 파일을 찾을 수 없어요. 목록을 다시 확인하세요.');
      return;
    }
    const recent = this.mainLeaf();
    // Obsidian exposes the new file view before setViewState finishes loading it.
    // A second replacement during that interval can be silently ignored.
    const pending = !newTab && recent && this.switching.get(recent);
    if (pending) {
      const request = ++pending.queued;
      try { await pending.ready; } catch { /* The initiating open reports the load error. */ }
      if (pending.queued !== request || this.disposed || this.mainLeaf() !== recent) return;
    }
    recent?.view.containerEl.ownerDocument.dispatchEvent(new Event('mi-navigation'));
    if (reveal) {
      this.closePeek(false);
      const boards = workspace.getLeavesOfType(viewType('structure'));
      const existing = recent && boards.includes(recent) ? recent : boards[0];
      if (existing) {
        if (workspace.activeLeaf !== existing) await workspace.revealLeaf(existing);
        const grid = existing.view.containerEl.querySelector<HTMLElement>('.mi-structure');
        const jump = grid && structureJumps.get(grid);
        if (grid?.querySelector('[data-inline-held]') || grid?.hasAttribute('data-inline-held')) {
          // Keep unfinished edits mounted, including group input rows outside the viewport.
          newTab = true;
        } else if (jump) {
          if (workspace.activeLeaf !== existing) workspace.setActiveLeaf(existing, {focus:true});
          jump(reveal);
          await data.remember('lastView', {kind,ref:'',journal:this.lastJournal});
          return existing;
        }
      }
    }
    const surface = (item: WorkspaceLeaf) => item.view.containerEl.querySelector<HTMLElement>(
      '.mi-host-content > .mi-root > #host > .view:not(.mi-ghost)');
    const enter = recent && pageMotion(surface(recent), this.activeKind(), kind);
    // Ordinary MI navigation participates in one leaf's native history. Respect pinned and explicit new tabs.
    const reuse = !newTab && recent && !recent.getViewState().pinned &&
      (recent.view instanceof MiView || recent.view instanceof MiFileView);
    const list = reuse || newTab ? [] : page ? ['mi-today', 'mi-week', 'mi-month'].flatMap(type => workspace.getLeavesOfType(type))
      : workspace.getLeavesOfType(viewType(kind));
    const leaf = reuse ? recent : list.find(candidate => {
      const state = candidate.getViewState().state;
      if (file) return state?.file === file.path;
      return !isFileView(kind) || state?.ref === ref;
    }) ?? workspace.getLeaf('tab');
    const state = { ref, ...(file ? { file: file.path } : {}) };
    const existing = leaf.getViewState();
    const live = page && leaf.view instanceof MiView && isJournal(leaf.view.kind) ? leaf.view.mount : undefined;
    if (!live && (existing.type !== viewType(kind) || existing.state?.ref !== ref || existing.state?.file !== state.file)) {
      // Finish replay and its queued input while their source is still visible.
      const editor = reuse && leaf.view.containerEl.querySelector<HTMLElement>('.mi-note [data-editor-host]');
      const change = { ready: Promise.resolve().then(async()=>{
        if (editor) await flushColumnEditor(editor);
        if (!this.disposed) await leaf.setViewState({type:viewType(kind),state});
      }), queued: 0 };
      this.switching.set(leaf, change);
      // Nothing more is typed into the note that is going away.
      const text = reuse && leaf.view.containerEl.ownerDocument.activeElement as HTMLElement | null;
      if (text && text.matches('.le') && leaf.view.containerEl.contains(text)) text.blur();
      if (editor) editor.inert = true;
      try { await change.ready; }
      finally { this.switching.delete(leaf); if (editor) editor.inert = false; }
      if (change.queued || this.disposed) return;
      // Replacing the view in the active leaf doesn't emit active-leaf-change.
      // Rebind the word counter so it releases the previous editor immediately.
      if (reuse && workspace.activeLeaf === leaf) this.paintStatus();
    }
    if (!reuse) await workspace.revealLeaf(leaf);
    // The palette may have opened while startup was restoring the saved tab.
    const doc = leaf.view.containerEl.ownerDocument;
    // Taking the focus would end a syllable that is still being composed.
    const typing = inputWaiting(doc);
    const preserveFocus = !!doc.querySelector('.mi-palette input, .mi-page-rename:not(.mi-closing)') || page && (
      !!doc.querySelector('.modal-container, dialog[open], .prompt') ||
      !leaf.view.containerEl.contains(doc.activeElement) && isEditing(doc.activeElement));
    if (workspace.activeLeaf !== leaf) workspace.setActiveLeaf(leaf, { focus: !preserveFocus && !typing });
    this.guide?.schedule();
    const activeKind = this.activeKind();
    for (const mount of this.mounts) mount.updateActive(activeKind);
    enter?.(surface(leaf));
    if (!preserveFocus && !typing && (leaf.view instanceof MiView || leaf.view instanceof MiFileView)) leaf.view.mount.focus();
    // A link to the note it is written in opens nothing. The keyboard goes back from the link to the text.
    const link = kind === 'note' && !preserveFocus && !typing && doc.activeElement;
    if (link && !link.matches('.le') && leaf.view.containerEl.contains(link)) link.closest<HTMLElement>('.le')?.focus({preventScroll:true});
    if (kind === 'note' && file) readyForFirstInput(leaf.view.containerEl, file.path, preserveFocus);
    if (kind === 'note' && data.notes.has(ref)) this.selectNote(ref);
    else if (kind !== 'note' && this.selection.note) this.select(this.priorToNote);
    if (page) {
      if (live?.goJournal(quick ? 'quick-add' : ref)) return;
      if (leaf.view instanceof MiView) {
        if (quick) leaf.view.mount.goJournal('quick-add');
        const place = parseJournalRef(ref);
        if (place?.view === 'day') data.visitJournal(place.date);
        this.lastJournal = { ref, on: today };
      }
    }
    await data.remember('lastView',{kind,ref:isBoardRequest(kind, ref) ? '' : ref, journal: this.lastJournal});
    return leaf;
  }

  private async htmlAction(path:string,action:'edit'|'reload') {
    const {workspace}=this.app;
    const type=/\.html?$/i.test(path)?htmlFileType:viewType('note');
    const find=()=>{
      const leaves=workspace.getLeavesOfType(type).filter(leaf=>leaf.getViewState().state?.file===path);
      const recent=workspace.getMostRecentLeaf();
      return recent && leaves.includes(recent) ? recent : leaves[0];
    };
    let leaf=find();
    if(leaf){
      await workspace.revealLeaf(leaf);
      workspace.setActiveLeaf(leaf,{focus:true});
    }else{
      if(type===htmlFileType)await this.openFile(path);
      else await this.open('note',this.refForPath('note',path));
      leaf=find();
    }
    if(leaf?.getViewState().state?.file===path && (leaf.view instanceof MiFileView || leaf.view instanceof HtmlFileView)) {
      htmlCommand(leaf.view.contentEl,path,action);
    }
  }

  private showInFolder(path:string) {
    if (!this.app.vault.getAbstractFileByPath(path) && !this.data?.tree?.files.has(path)) throw new Error('파일을 찾지 못했어요. 트리에서 다시 확인하세요.');
    shell.showItemInFolder((this.app.vault.adapter as FileSystemAdapter).getFullPath(path));
  }

  private async openFile(path:string, external=false) {
    const {vault,workspace,viewRegistry} = this.app;
    const file = vault.getFileByPath(path);
    const known = file || this.data?.tree?.files.has(path);
    if (!known && (path.split('/').some(p=>!p || p.startsWith('.')) || /[\\:\x00-\x1f]/.test(path)
      || (await vault.adapter.stat(path))?.type!=='file')) throw Error('파일을 찾지 못했어요. 위치를 확인하세요.');
    if (!file || external || (!canLaunch(path) && !/\.(canvas|base)$/i.test(path))) {
      return openExternalLink(fileUrl((vault.adapter as FileSystemAdapter).getFullPath(path)),shell);
    }
    if (resumeFirstInput(this.viewDocument(),path,file.stat.ctime)) return;
    const reusable = /\.(?:html?|png|jpe?g|gif|bmp|svg|webp|avif|p[op]tx)$/i.test(path);
    const origin = miWorkspaceFile(path) ? this.mainLeaf() : undefined;
    const opener = origin?.view;
    const remember = (leaf:WorkspaceLeaf, loading=false) => {
      if (origin && origin.view===opener && (loading || leaf.getViewState().state?.file===path) &&
          (opener instanceof MiView || opener instanceof MiFileView || opener instanceof HtmlFileView)) {
        this.visits.link(origin,leaf,loading ? path : undefined);
      }
    };
    const existing = (type?:string) => {
      if (!reusable) return;
      let found:WorkspaceLeaf | undefined;
      workspace.iterateAllLeaves(leaf => {
        const state = leaf.getViewState(), root = leaf.getRoot?.();
        // Side panels such as backlinks name the file they describe.
        if (root && (root === workspace.leftSplit || root === workspace.rightSplit)) return;
        if (state.state?.file === path && (!type || state.type === type) && (!found || leaf === workspace.activeLeaf)) found = leaf;
      });
      return found;
    };
    const reveal = async (leaf:WorkspaceLeaf) => {
      await workspace.revealLeaf(leaf);
      workspace.setActiveLeaf(leaf,{focus:true});
      remember(leaf);
    };
    const openNative = async () => {
      const open = existing();
      if (open) return reveal(open);
      const leaf = workspace.getLeaf('tab');
      remember(leaf,true);
      await leaf.openFile(file,{active:true});
    };
    const ext = file.extension.toLowerCase();
    const viewable = viewRegistry?.getTypeByExtension?.(ext) || /^(pdf|png|jpe?g|gif|bmp|svg|webp|avif|mp3|wav|mp4|webm|ogg|flac|canvas|base)$/.test(ext);
    const html = async () => {
      const open = existing(htmlFileType);
      if (open) return reveal(open);
      const leaf = workspace.getLeaf('tab');
      remember(leaf,true);
      await leaf.setViewState({type:htmlFileType,state:{file:path},active:true});
      await workspace.revealLeaf(leaf);
    };
    const attached = isAttached(path) && file.path === path;
    if (attached && /^html?$/.test(ext)) return html();
    // Obsidian opens an empty tab for a type it cannot show. Its own program opens that.
    if (viewable && attached) return openNative();
    if (/^MI\/첨부\//.test(path)) return openExternalLink(fileUrl((vault.adapter as FileSystemAdapter).getFullPath(path)),shell);
    if (!inNoteTree(path) && !this.data?.tree?.duplicates?.has(path)) throw Error('파일을 찾을 수 없어요. 트리에서 다시 선택하세요.');
    if (ext === 'md') return this.source(path);
    if (isPresentation(path) && this.context.office && this.context.officeEnabled !== false) return this.context.office.open(path);
    if (/^html?$/.test(ext)) return html();
    if (viewable) return openNative();
    return openExternalLink(fileUrl((vault.adapter as FileSystemAdapter).getFullPath(path)),shell);
  }

  async source(path: string): Promise<void> {
    const file = this.app.vault.getFileByPath(path);
    if (!file) { this.context.notify('원문 파일을 찾을 수 없어요. 파일 위치를 확인하세요.'); return; }
    const { workspace } = this.app;
    const leaf = workspace.getMostRecentLeaf(workspace.rootSplit) ?? workspace.getLeaf('tab');
    this.sourceLeaves.set(leaf, path);
    await leaf.setViewState({ type: 'markdown', state: { file: path, mode: 'source' } });
    await workspace.revealLeaf(leaf);
    // Typing and Ctrl+F must reach the opened file, not the list it was opened from.
    workspace.setActiveLeaf(leaf,{focus:true});
    this.banner(leaf);
  }

  private async numberFile(path:string,duplicate?:string) {
    const data = this.context.data;
    const sources = () => this.app.workspace.getLeavesOfType('markdown').filter(leaf=>leaf.getViewState().state?.file===path);
    for (const leaf of sources()) {
      if (leaf.view instanceof TextFileView) await leaf.view.save();
    }
    const id = await assignNumber(data,path,duplicate);
    const undo = data.captureUndo?.();
    if (undo) undoToast(this.context,duplicate ? '새 번호를 붙였어요.' : 'MI 노트로 바꿨어요.',async()=>{
      await this.track(undo.run());
      for (const leaf of this.app.workspace.getLeavesOfType('mi-note')) {
        if (leaf.getViewState().state?.file===path) {
          this.sourceLeaves.set(leaf,path);
          await leaf.setViewState({type:'markdown',state:{file:path,mode:'source'}});
          this.banner(leaf);
        }
      }
    });
    for (const leaf of sources()) {
      this.sourceLeaves.delete(leaf);
      await leaf.setViewState({type:'mi-note',state:{file:path,ref:id}});
    }
  }

  private typeFor(path: string): 'day' | 'note' | 'plan' | undefined {
    if (this.data?.tree?.duplicates?.has(path) || this.data?.canConvert?.(path)) return;
    if (this.data?.documentIdAt?.(path)) return 'note';
    const fields = this.app.metadataCache.getCache(path)?.frontmatter;
    if (fields?.mi_type === 'plan') return 'plan';
    if (fields?.mi_type === 'journal') return 'day';
    if (fields?.mi_type === 'note' || fields?.mi_type === 'issue') {
      const owner = this.data?.notes.get(fields.mi_id) ?? this.data?.issues.get(fields.mi_id);
      if (!owner || owner.path===path) return 'note';
    }
    return undefined;
  }

  refForPath(kind: Kind, path: string): string {
    if (kind === 'day') return /(?:^|\/)(\d{4}-\d{2}-\d{2})\.md$/.exec(path)?.[1] ?? '';
    if (kind==='note') {
      if (this.data?.tree?.duplicates?.has(path)) return path;
      const indexed = this.data?.documentIdAt?.(path);
      if (indexed) return indexed;
    }
    const id = this.app.metadataCache.getCache(path)?.frontmatter?.mi_id;
    if (typeof id === 'string') return id;
    // A newly opened leaf can precede the native metadata cache.
    if (kind === 'note' && this.data) {
      for (const [ref, note] of this.data.notes) if (note.path === path) return ref;
      for (const [ref, issue] of this.data.issues) if (issue.path === path) return ref;
    }
    return path;
  }

  displayName(kind: Kind, ref: string): string {
    if (kind === 'day') return isDateKey(ref) ? ref : '';
    if (kind === 'note') return this.data?.notes.get(ref)?.title ?? this.data?.issues.get(ref)?.title ?? '';
    const plan = this.data?.plans.get(ref);
    return plan ? `${plan.productName} · ${plan.plan}` : '';
  }

  private redirect(leaf: WorkspaceLeaf, state: ViewState): ViewState {
    const path = state.state?.file;
    const source = this.sourceLeaves.get(leaf);
    if (source && source !== path) this.sourceLeaves.delete(leaf);
    if (state.type !== 'markdown' || typeof path !== 'string' || source === path) return state;
    if (!this.ready) {
      if (this.pressedPane && inNoteTree(path)) this.pendingNote = path;
      return state;
    }
    const kind = this.typeFor(path);
    return kind ? { ...state, type: viewType(kind), state: { ...state.state, ref: this.refForPath(kind, path) } } : state;
  }

  private banner(leaf: WorkspaceLeaf): void {
    const state = leaf.getViewState();
    const path = state.state?.file;
    if (!this.ready || state.type !== 'markdown' || typeof path !== 'string' || !(leaf.view instanceof ItemView)) return;
    const container = leaf.view.contentEl;
    container.querySelector('.mi-switch-view')?.remove();
    const duplicate = this.data?.tree?.duplicates?.get(path);
    if (duplicate || this.data?.canConvert?.(path)) {
      const label = duplicate ? '새 번호 주기' : 'MI 노트로 바꾸기';
      const message = duplicate ? (duplicate.startsWith('T-') ? '번호가 다른 이슈와 겹쳐요.' : '번호가 다른 노트와 겹쳐요.')
        : '이 파일은 일반 노트예요.';
      const line = container.createEl('div',{cls:'mi-switch-view',prepend:true});
      line.createEl('span',{text:message});
      const button = line.createEl('button',{text:label,attr:{type:'button'}});
      button.onclick = () => this.context.assignNumber(path,duplicate);
      return;
    }
    const kind = this.typeFor(path);
    if (!kind) return;
    const button = container.createEl('button', { text: 'MI로 열기', cls: 'mi-switch-view', attr: { type: 'button' }, prepend: true });
    button.addEventListener('click', () => {
      this.sourceLeaves.delete(leaf);
      this.run(leaf.setViewState({ type: viewType(kind), state: { file: path, ref: this.refForPath(kind, path) } }));
    });
  }

  // getMostRecentLeaf tests layout visibility across every tab, even when
  // the active leaf already belongs to the main workspace.
  private mainLeaf() {
    const ws = this.app.workspace;
    const active = ws.activeLeaf;
    if (active && active.getRoot() === ws.rootSplit) return active;
    // Sidebar clicks activate the dock. Reuse the last visible pane without
    // asking Obsidian to measure every tab on each layout notification.
    const previous = this.lastMain;
    if (previous?.view.containerEl.isConnected && previous.getRoot() === ws.rootSplit &&
        previous.view.containerEl.closest<HTMLElement>('.workspace-leaf')?.style.display !== 'none') return previous;
    return ws.getMostRecentLeaf(ws.rootSplit);
  }

  private activeTreeItem(): string {
    const tab = this.mainLeaf()?.getViewState();
    if (!tab) return '';
    const ref = readRef(tab.state ?? {});
    if (tab.type === 'mi-day') return ref;
    if (['mi-today','mi-week','mi-month'].includes(tab.type)) {
      const place = parseJournalRef(ref);
      return place?.view === 'day' ? place.date : '';
    }
    const path = tab.type === 'mi-note' ? this.data?.notes.get(ref)?.path ?? tab.state?.file : tab.state?.file;
    return typeof path === 'string' && (inNoteTree(path) || this.data?.tree?.duplicates?.has(path)) ? path : '';
  }

  private syncTabs(changed?: string) {
    const docs = new Set<Document>([this.app.workspace.containerEl.ownerDocument]);
    this.app.workspace.iterateAllLeaves(leaf => {
      if (changed !== undefined) docs.add(leaf.view.containerEl.ownerDocument);
      if (leaf.view instanceof MiFileView) return leaf.view.syncTab();
      if (!(leaf.view instanceof FileView)) return;
      const path = leaf.view.file?.path;
      const glyph = path && fileGlyph(path);
      if (!glyph) return;
      const header = (leaf as WorkspaceLeaf & {tabHeaderEl?: HTMLElement}).tabHeaderEl;
      const el = header?.querySelector<HTMLElement>('.workspace-tab-header-inner-icon');
      if (!el) return;
      const choice = noteIcon(this.context.data,path);
      if (choice || el.dataset.noteIcon) {
        if (choice) el.dataset.noteIcon = path;
        else delete el.dataset.noteIcon;
        paintNoteIcon(el,choice,glyph);
      }
    });
    if (changed !== undefined) for (const doc of docs)
      doc.dispatchEvent(new CustomEvent(noteIconChanged, {detail:{noteId:changed}}));
  }

  activePlanRef(): string {
    return readRef(this.mainLeaf()?.getViewState().state ?? {});
  }

  activeKind(): Kind | '' {
    const active = this.mainLeaf()?.getViewState().type;
    const kind = kinds.find(kind => viewType(kind) === active) ?? '';
    return isJournal(kind) || kind === 'day' ? 'today' : kind;
  }

  private selectNote(note:string): void {
    const {step,plan} = this.selection;
    const linked = step && this.context.data.notes.get(note)?.step === step;
    this.select(linked ? {note,step,plan} : {note});
  }

  private select(value: Selection, openingPeek = false): void {
    if (value.note === this.selection.note && value.issue === this.selection.issue && value.step === this.selection.step && value.plan === this.selection.plan) return;
    if (this.selection.issue && !this.context.data.issues.has(this.selection.issue)) {
      if (!openingPeek && this.peek && !this.peek.panel.inert) this.closePeek(this.peek.leaf === this.app.workspace.activeLeaf);
    } else if (this.selection.note || this.selection.issue || this.selection.step) this.history = [...this.history.slice(-29), this.selection];
    if (value.note && !this.selection.note) this.priorToNote = this.selection;
    this.selection = value;
    if(this.ready) this.run(this.context.data.remember('lastSelection',value));
    this.refresh('inspector');
    for (const mount of this.mounts) mount.refreshNavigator(new Set());
  }

  private async showPeek(ref: string): Promise<void> {
    const ws = this.app.workspace;
    const leaf = ws.activeLeaf?.getRoot() === ws.rootSplit ? ws.activeLeaf : ws.getMostRecentLeaf(ws.rootSplit);
    if (!leaf) return;
    const container = leaf.view.containerEl;
    const opener = container.ownerDocument.activeElement as HTMLElement | null;
    const state = leaf.getViewState().state ?? {};
    // Step indexing can finish after the user has moved to another pane or file.
    const current = () => {
      if (!container.isConnected || leaf.view.containerEl !== container || !container.getClientRects().length) return false;
      const next = leaf.getViewState().state ?? {};
      return next.file === state.file && readRef(next) === readRef(state);
    };
    if (ref && this.context.data.issues.has(ref)) this.select({ issue: ref }, true);
    else if (ref && (this.selection.step !== ref || !this.selection.plan)) {
      const previous = this.selection;
      const step = (await getStepIndex(this.context.data)).find(item => item.step === ref);
      if (!this.ready || previous !== this.selection || !current()) return;
      if (step) this.select({ step: ref, plan: step.plan }, true);
    }
    // A chip takes no typing, and a redraw replaces it. Go back to the text it stands in.
    const back = opener?.matches('.le .tchip') ? opener.closest<HTMLElement>('.le') : opener;
    if (this.peek?.leaf === leaf && this.peek.current() && this.peek.panel.isConnected) {
      if (this.peek.panel.inert) {
        this.peek.opener = back;
        this.peek.panel.parentElement?.removeClass('mi-closing');
        openWithMotion(this.peek.panel);
      }
      this.peek.mount.focus();
      return;
    }
    this.closePeek(false);
    const scrim = container.createDiv({ cls: 'mi-peek-scrim' });
    // Tab goes round inside the panel. Beyond it lies the page's selection, which typing would replace.
    const edge = () => scrim.createSpan({ attr: { tabindex: '0', 'aria-hidden': 'true' } });
    const mount = new Mount('inspector', this, scrim);
    const panel = mount.attach();
    panel.addClass('mi-peek');
    const before = edge();
    scrim.prepend(before);
    edge().addEventListener('focus', () => panel.focus({ preventScroll: true }));
    before.addEventListener('focus', () => {
      const fields = Array.from(panel.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex], [contenteditable=true]'));
      const last = fields.reverse().find(field => {
        if (field.tabIndex < 0) return false;
        field.focus();
        return field.ownerDocument.activeElement === field;
      });
      if (!last) panel.focus({ preventScroll: true });
    });
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'MI 상세');
    const close = panel.createEl('button', { cls: 'mi-peek-close', attr: { type: 'button', 'aria-label': '닫기' } });
    close.createEl('kbd', { text: 'Esc' });
    close.createSpan({ text: '×' });
    scrim.addEventListener('click', event => {
      if (event.target === scrim || close.contains(event.target as Node)) this.closePeek();
    });
    // Let editors, popovers and dialogs handle Escape before the surrounding surface.
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
          panel.inert || ws.activeLeaf !== leaf || !current()) return;
      const doc = panel.ownerDocument;
      if (!scrim.contains(event.target as Node) && (isEditing(event.target) ||
          event.target !== doc.body && !container.contains(event.target as Node))) return;
      if (doc.querySelector('.menu, .modal-container, .prompt, .popover, dialog[open], :popover-open:not(.toast,.eval-toast), ' +
          '[role=dialog]:not(.mi-peek,dialog,[popover],[hidden]), [role=menu]:not([hidden],[popover]), [data-inline-editor], [data-inline-composing]')) return;
      event.preventDefault();
      event.stopPropagation();
      this.closePeek();
    };
    this.peek = { leaf, current, panel, mount, opener: back, escape };
    container.ownerDocument.addEventListener('keydown', escape);
    mount.show('');
    openWithMotion(panel);
    if (container.ownerDocument.activeElement === opener) mount.focus();
  }

  private checkPeek(): void {
    const peek = this.peek;
    if (peek && (!peek.panel.isConnected || !peek.current())) this.closePeek(false);
  }

  private closePeek(restore = true): void {
    const peek = this.peek;
    if (!peek) return;
    const scrim = peek.panel.parentElement;
    const remove = () => {
      if (this.peek !== peek) return;
      this.peek = undefined;
      peek.panel.ownerDocument.removeEventListener('keydown', peek.escape);
      peek.mount.close();
      scrim?.remove();
    };
    if (!restore) return remove();
    scrim?.addClass('mi-closing');
    closeWithMotion(peek.panel, remove);
    let target = peek.opener;
    // The row may still be mounted while the list reloads after deletion.
    const id = target?.dataset.issueDetail ?? target?.closest<HTMLElement>('[data-kb-card]')?.dataset.kbCard;
    const removed = id && !this.context.data.issues.has(id);
    if (removed || !target?.isConnected || target === peek.panel.ownerDocument.body) {
      const view = peek.leaf.view.containerEl;
      target = id && !removed ? view.querySelector(`[data-issue-detail="${CSS.escape(id)}"], [data-kb-card="${CSS.escape(id)}"] [data-kb-field=key]`) : null;
      target ??= view.querySelector('.mi-issues-scroll, .mi-structure .st, #tl2');
      target ??= view.querySelector('.view-content > .mi-root');
    }
    target?.focus({ preventScroll: true });
  }

  refresh(kind?: Kind): void {
    for (const mount of this.mounts) if (kind ? mount.kind === kind || kind === 'today' && isJournal(mount.kind) : isDock(mount.kind) || mount.kind === 'structure') mount.redraw();
    this.paintStatus();
  }

  private appliedAppearance?: MiSettings['appearance'];
  private applyAppearance(force = false) {
    const mode = this.options.settings().appearance;
    if (!mode || (!force && mode === this.appliedAppearance)) return;
    const doc = this.app.workspace.containerEl.ownerDocument;
    const dark = mode === 'system' ? doc.defaultView!.matchMedia('(prefers-color-scheme: dark)').matches : mode === 'dark';
    if (doc.body.classList.contains('theme-dark') !== dark) {
      const commands = this.app.commands;
      const id = dark ? 'theme:use-dark' : 'theme:use-light';
      if (!commands?.executeCommandById(id) && !commands?.executeCommandById('theme:toggle-light-dark')) {
        this.context.notify('모양을 바꾸지 못했어요. 설정에서 테마를 확인하세요.');
        return;
      }
    }
    this.appliedAppearance = mode;
  }

  repaintSettings(nameChanged = false): void {
    this.applyAppearance();
    for (const mount of this.mounts) {
      mount.paintDensity();
      if (nameChanged) mount.refreshQuery();
    }
    this.refresh();
  }

  private scheduleRefresh(path: string): void {
    this.pendingPaths.add(path);
    if (this.disposed || this.queueFrame !== undefined) return;
    this.queueFrame = window.requestAnimationFrame(() => {
      this.queueFrame = undefined;
      const paths = this.pendingPaths;
      this.pendingPaths = new Set();
      for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
        const path = leaf.getViewState().state?.file;
        if (paths.has('') || typeof path==='string' && paths.has(path)) this.banner(leaf);
      }
      for (const mount of this.mounts) mount.refreshNavigator(paths);
      if (paths.has(iconStatePath) || paths.has(treePath)) this.syncTabs('');
      this.paintStatus();
      for (const mount of this.mounts) mount.followMovedNote();
      if (this.selection.note) this.refresh('inspector');
    });
  }

  private paintStatus(): void {
    if (!this.ready) return;
    if (this.status.dataset.density !== this.density) this.status.dataset.density = this.density;
    const ws = this.app.workspace;
    const leaf = this.mainLeaf();
    const tab = leaf?.getViewState();
    const date = parseJournalRef(readRef(tab?.state ?? {}))?.date;
    const active = String(tab?.state?.file ?? (date && this.data?.journals.get(date)) ?? '');
    const states: {path:string; state:SaveStatus; soon?:boolean}[] = [...this.context.data.drafts?.states ?? []].map(({path,state,draft})=>
      ({path,state,soon:state==='pending' && !!draft}));
    for (const leaf of ws.getLeavesOfType('mi-office-pptx')) {
      const deck = (leaf.view as {saveStatus?:{path:string;state:SaveStatus}}).saveStatus;
      if (deck) states.push(deck);
    }
    const fallback = this.saving ? '저장 중' : this.saveFailed ? '저장 실패' : '저장됨';
    renderStatusbar(this.status, this.context, this.density, saveLabel(active,states,fallback));
    this.words.update(tab && ['mi-today','mi-week','mi-month','mi-day','mi-note'].includes(tab.type) ? leaf?.view.containerEl : undefined);
  }

  private async track<T>(promise: Promise<T>): Promise<T> {
    this.saving++;
    this.paintStatus();
    try {
      const result = await promise;
      this.saveFailed = false;
      return result;
    } catch (error) { this.saveFailed = true; throw error; }
    finally { this.saving--; this.paintStatus(); }
  }

  private run<T>(promise: Promise<T>): Promise<T | void> {
    return promise.catch(error => {
      console.error('MI Planner workspace action failed.', error);
      this.context.notify(error instanceof Error ? error.message : '작업을 완료하지 못했어요. 다시 시도하세요.');
    });
  }

  action(name: string, ref?: string): void {
    if (name === 'open-link') {
      if (ref) this.run(openExternalLink(ref, shell));
      return;
    }
    if (name === 'settings') {
      this.app.setting?.open();
      this.app.setting?.openTabById(this.plugin.manifest.id);
      return;
    }
    if (!this.ready) {
      if (name === 'palette' && !this.disposed) this.pendingPalette = true;
      return;
    }
    const ctx = this.context;
    const activePlan = ref || ctx.selection.plan || (this.activeKind() === 'plan' ? this.stateRef('plan') : undefined);
    switch (name) {
      case 'journal-file':
        if (isDateKey(ref) && ctx.data.journals.has(ref)) this.run(this.open('day', ref, true));
        break;
      case 'note-icon-changed': {
        if (!ref) return;
        this.syncTabs(ref);
        break;
      }
      case 'back': this.selection = this.history.pop() ?? {}; this.refresh('inspector'); break;
      case 'html-back':
      case 'html-forward': {
        const key = name==='html-back' ? 'ArrowLeft' : 'ArrowRight';
        if (!this.visitTab(key)) this.app.commands?.executeCommandById(historyCommands[key]);
        break;
      }
      case 'palette':
        if (ref==='html-key' && !this.paletteKeyEnabled()) return;
        this.pendingPalette = false;
        inOwnerWindow(this.viewDocument(),()=>openPalette(this.app, ctx, this.commands(), this.density, ref === 'S-' ? ctx.selection.issue : undefined));
        break;
      case 'clear-sample': this.run(this.removeSample(this.viewDocument())); break;
      case 'step-link': openPalette(this.app, ctx, this.commands(), this.density, ref || ctx.selection.issue); break;
      case 'import': openImport(ctx, activePlan); break;
      case 'packin': openPack(ctx, 'in', activePlan); break;
      case 'packout': openPack(ctx, 'out', activePlan); break;
      case 'quick': {
        const root = this.app.workspace.getMostRecentLeaf(this.app.workspace.rootSplit)?.view.containerEl;
        if (this.activeKind() === 'tasks') {
          root?.querySelector<HTMLButtonElement>('[data-a=add]')?.click();
          break;
        }
        const page = root?.querySelector('.mi-jr');
        if (page) {
          page.dispatchEvent(new Event('mi-journal-add'));
          break;
        }
        const active = root?.ownerDocument.activeElement;
        const scope = active?.closest('[data-kb-column], .mi-native-inspector');
        const row = scope?.querySelector('.mi-inline-compact') ?? root?.querySelector('.mi-inline-compact');
        const open = row?.querySelector<HTMLButtonElement>('[data-inline-open]');
        if (open) {
          if (open.hidden) row?.querySelector<HTMLInputElement>('[data-inline-input=title]')?.focus();
          else open.click();
          break;
        }
        const add = this.activeKind() === 'structure' ? root?.querySelector<HTMLButtonElement>('[data-action="add"], button[aria-label="이슈 추가"]') : null;
        if (add) add.click();
        else ctx.open('today', 'quick-add');
        break;
      }
      case 'week-report': {
        const view = this.app.workspace.getMostRecentLeaf(this.app.workspace.rootSplit)?.view;
        const journal = view?.containerEl.querySelector('.mi-jr');
        if (journal) journal.dispatchEvent(new Event('mi-week-report'));
        else this.run(collectWeek(pageHost(this.viewDocument()),ctx,ctx.today));
        break;
      }
      case 'history': {
        const ws = this.app.workspace;
        const view = ws.getMostRecentLeaf(ws.rootSplit)?.view;
        const place = parseJournalRef(view?.containerEl.querySelector<HTMLElement>('.mi-jr')?.dataset.ref ?? '');
        const selected = ctx.data.issues.get(ctx.selection.issue ?? '')?.path;
        const inspector = this.viewDocument().querySelector('.mi-peek') || this.activeKind() === 'inspector';
        const path = ref || (inspector && selected) || (place ? journalPath(place.date) :
          view instanceof MiFileView && view.kind !== 'plan' ? view.file?.path : selected);
        if (!path) { ctx.notify('노트나 일지, 이슈를 먼저 열어 주세요.'); break; }
        const saves: Promise<void>[] = [];
        if (path.startsWith('MI/일지/')) for (const mount of this.mounts) if (isJournal(mount.kind)) mount.flushJournal(saves);
        const host = pageHost(this.viewDocument());
        this.run(Promise.all(saves).then(()=>showHistory(host,ctx,path)));
        break;
      }
      case 'issue-page': showIssuePage(ctx,undefined,false,this.viewDocument()); break;
      case 'note-issue': {
        const picker = this.viewDocument().querySelector<HTMLElement>('.mi-issue-picker:popover-open');
        if (picker) { picker.hidePopover(); break; }
        const note = this.noteButton()?.closest<HTMLElement>('[data-note-id]');
        const chip = note?.querySelector<HTMLElement>('.mi-note-issue');
        if (chip && note?.dataset.noteId) openIssuePicker(ctx,note.dataset.noteId,chip);
        else ctx.notify('노트를 열고 이슈를 연결하세요.');
        break;
      }
      case 'child-plain': this.newNote(ref, undefined, true, true); break;
      case 'child-note': this.newNote(ref, undefined, false, true); break;
      case 'newhtml': this.newNote(ref, 'html'); break;
      case 'newnote': this.newNote(ref); break;
      case 'note-tab': if (ref) this.run(this.open('note',ref,true)); break;
      case 'left': this.autoFoldedLeft = false; this.app.workspace.leftSplit.toggle(); break;
      case 'right':
        if (this.app.workspace.getLeavesOfType(viewType('inspector')).length) this.app.workspace.rightSplit.toggle();
        else this.run(this.app.workspace.ensureSideLeaf(viewType('inspector'), 'right', { reveal: true }));
        break;
      case 'density': {
        const densities = Object.keys(DENSITIES) as Density[];
        this.run(this.options.update({ density: densities[(densities.indexOf(this.density) + 1) % densities.length] }));
        break;
      }
      case 'undo':
      case 'redo': {
        const focused = this.viewDocument().activeElement;
        const dock = focused?.closest('.mod-left-split,.mod-right-split');
        const refuse = () => ctx.notify('작업한 파일이나 목록을 열고 다시 시도하세요.');
        if (dock && (!dock.getClientRects().length || focused?.closest('[inert],.mi-ghost'))) { refuse(); break; }
        if (name==='undo' && ref!=='later' && focused?.closest('[data-type="mi-nav"]') && undoFileDrop(ctx,()=>this.action('undo','later'))) break;
        // A focused dock owns the shortcut even while trashing the active file clears activeLeaf.
        const leaf = dock ? null : this.historyLeaf();
        // The evaluation saves its own pending edit before it goes back.
        const evaluation = leaf?.view.containerEl.querySelector<HTMLElement>('.mi-eval-page');
        if (evaluation?.getClientRects().length) { evaluation.dispatchEvent(new CustomEvent('mi-history',{detail:name === 'redo'})); break; }
        const target = dock ? {open:this.openPaths(),screen:this.mainLeaf()?.view.getViewType()} : leaf && this.historyTarget(leaf);
        if (!target) { refuse(); break; }
        const offer = name === 'undo' && leaf?.view.containerEl.querySelector<HTMLButtonElement>('.toast.show button');
        if (offer && offer.getClientRects().length) { offer.click(); break; }
        const board = leaf?.view.containerEl.querySelector('.mi-kanban');
        const release = this.keepFocus();
        this.run(afterActions(ctx.data, async () => {
          // A queued move may have renamed the files on screen, but never another day or list.
          // Undoing a new note closes its pane. A redo pressed in the note tree meanwhile still means the files on screen.
          const scope = dock ? dock.getClientRects().length && {open:this.openPaths(),screen:this.mainLeaf()?.view.getViewType()}
            : leaf && this.historyLeaf()?.view.containerEl === leaf.view.containerEl && this.historyTarget(leaf);
          if (!scope || typeof scope !== typeof target || (typeof scope === 'string' && scope !== target)) return refuse();
          let changed = false;
          const stop = board && name === 'undo' ? ctx.data.subscribe(path => {
            if (path.startsWith('MI/이슈/') || path === 'MI/.mi/kanban.json') changed = true;
          }) : undefined;
          try { await ctx.data[name](scope); }
          catch (error) { notifyError(ctx,error); return; }
          finally { stop?.(); release(); }
          if (board && changed) board.dispatchEvent(new Event('mi-undo'));
          ctx.refresh();
          // The open detail redraws what was undone, and the keyboard would be left on the page behind it.
          const open = this.peek, doc = open?.panel.ownerDocument;
          if (open && !open.panel.inert && open.current() && doc?.activeElement === doc?.body) open.mount.focus();
        }));
        break;
      }
      case 'first-five': this.guide?.reopen(); break;
      case 'help': inOwnerWindow(this.viewDocument(),()=>this.help()); break;
      case 'zoom': zoomScreen(this.app, webFrame.getZoomLevel(), Number(ref)); break;
      case 'zoom-reset': this.app.commands?.executeCommandById('window:reset-zoom'); break;
      case 'theme': {
        const dark = this.app.workspace.containerEl.ownerDocument.body.classList.contains('theme-dark');
        this.run(this.options.update({appearance: dark ? 'light' : 'dark'}));
        break;
      }
    }
  }

  private viewDocument(): Document {
    const ws = this.app.workspace;
    return (ws.activeLeaf ?? ws.getMostRecentLeaf(ws.rootSplit))?.view.containerEl.ownerDocument ?? ws.containerEl.ownerDocument;
  }

  private newNote(folder?: string, page?: 'html', plain = false, child = false): void {
    const doc = this.viewDocument();
    const existing = doc.querySelector<HTMLInputElement>('.mi-new-note input');
    if (existing) { existing.focus(); return; }
    const modal = inOwnerWindow(doc,()=>new Modal(this.app));
    modal.containerEl.classList.add('mi-new-note');
    modal.containerEl.classList.add('mi-overlay');
    modal.setTitle(page ? '새 HTML 페이지' : '새 노트');
    const form = modal.contentEl.createEl('form');
    const input = form.createEl('input', { attr: { type: 'text', 'aria-label': '노트 제목', placeholder: '노트 제목', required: 'required' } });
    const footer = form.createDiv({cls:'mf'});
    const cancel = footer.createEl('button',{text:'취소',attr:{type:'button'}});
    cancel.onclick = () => { if (!button.disabled) modal.close(); };
    const button = footer.createEl('button', { text: '만들기', cls: 'mod-cta', attr: { type: 'submit' } });
    const parent = child && [...this.context.data.notes.values()].find(note=>note.path===folder);
    const destination = async (title:string) => {
      if (!child || !folder) return folder;
      if (parent && this.context.data.notes.get(parent.id)?.path !== folder)
        throw Error('상위 노트가 바뀌었어요. 위치를 다시 확인하세요.');
      if (parent && title.toLowerCase()===parent.title.toLowerCase())
        throw Error('상위 노트와 다른 제목을 입력하세요.');
      folder = await childFolder(this.context,folder);
      return folder;
    };
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (button.disabled) return;
      button.disabled = true;
      if (plain && folder && this.context.data.tree) {
        const name = input.value.trim();
        if (!name || /[\\/:*?"<>|]|^\.|[. ]$/.test(name)) {
          this.context.notify('노트 제목에 쓸 수 있는 이름을 입력하세요.');
          button.disabled = false;
          return;
        }
        const tree = this.context.data.tree;
        this.run(destination(name).then(async target => {
          const path = target + '/' + name + '.md';
          await tree.plain(path);
          // Closing first would hand the keyboard back to the note underneath.
          const file = this.app.vault.getFileByPath(path);
          if (file) await this.app.workspace.getLeaf().openFile(file);
          modal.close();
        }).finally(() => { button.disabled = false; }));
        return;
      }
      // The dialog holds the focus while it is open, and closing it later would cut the syllable being typed.
      if (!page) {
        modal.shouldRestoreSelection = false;
        modal.close();
        modal.shouldRestoreSelection = true;
      }
      const buffer = !page ? bufferFirstInput(input,message=>this.context.notify(message),
        fieldDraft(doc,this.context,folder ?? 'MI/노트',input.value.trim(),'newNoteBody',''),
        (path,text)=>putFirstBody(this.context,path,text)) : undefined;
      const title = input.value;
      const create = async () => {
        const target = child ? await destination(noteTitle(title)) : folder;
        return this.context.newNote(title, undefined, target, page);
      };
      this.run(create().then(async note => {
        if (!buffer) {
          await this.context.open('note', note.id);
          modal.close();
          return;
        }
        if (buffer.open(note.path)) await this.context.open('note', note.id);
        buffer.settled();
      }).catch(error=>{
        if (buffer) {
          inOwnerWindow(doc,()=>modal.open());
          buffer.failed();
        }
        throw error;
      }).finally(() => { button.disabled = false; }));
    });
    inOwnerWindow(doc,()=>modal.open());
    input.focus();
  }

  private help(): void {
    const existing = this.viewDocument().querySelector<HTMLElement>('.mi-shortcut-help input');
    if (existing) { existing.focus(); return; }
    const modal = new Modal(this.app);
    modal.containerEl.classList.add('mi-overlay','mi-shortcut-help');
    modal.contentEl.tabIndex = -1;
    modal.setTitle('MI 단축키');
    const screen = this.app.workspace.activeLeaf?.getViewState().type ?? '';
    const input = renderHelp(modal.contentEl, screen.replace(/^mi-/,''));
    const guide = modal.contentEl.createEl('button',{text:'처음 5분 다시 보기',attr:{type:'button'}});
    input.after(guide);
    guide.onclick = () => { modal.close(); this.guide?.reopen(); };
    modal.open();
    input.focus();
  }

  private noteButton() {
    const view = this.app.workspace.getMostRecentLeaf(this.app.workspace.rootSplit)?.view;
    if (!(view instanceof MiFileView) || view.kind !== 'note') return;
    const button = view.containerEl.querySelector<HTMLButtonElement>('[data-choose-icon]');
    const id = button?.querySelector<HTMLElement>('[data-note-icon]')?.dataset.noteIcon;
    if (id && id === view.getState().ref && this.context.data.notes.has(id)) return button;
  }

  private branchButton() {
    return this.app.workspace.getLeavesOfType('mi-nav')[0]?.view.containerEl
      .querySelector<HTMLButtonElement>('[data-action="toggle-note-branches"]:enabled:not([aria-busy])');
  }

  private commands(register = false): PaletteCommand[] {
    const remove = selectedImageAction(this.context);
    const iconTarget = register ? undefined : this.noteButton();
    const image: PaletteCommand = { id: 'remove-image-embed', title: '본문에서 이미지 삭제', glyph: 'trash',
      run: register ? () => selectedImageAction(this.context)?.() : () => remove?.() };
    const open = (kind: Kind) => () => this.context.open(kind);
    const command = (id: string, title: string, glyph: PaletteCommand['glyph'], action: string, hint?: string): PaletteCommand =>
      ({ id, title, glyph, hint, run: () => this.action(action) });
    return [
      { id: 'today', title: '오늘 일지 열기', glyph: 'cal', run: () => this.context.open('day', this.context.today) },
      { id: 'tasks', title: '할 일 열기', glyph: 'check', run: open('tasks') },
      { id: 'week', title: '주간 일지 열기', glyph: 'cal', run: open('week') },
      { id: 'month', title: '월간 일지 열기', glyph: 'calm', run: open('month') },
      { id: 'structure', title: '구조 열기', glyph: 'tree', run: open('structure') },
      { id: 'evaluation', title: '평가 현황판 열기', glyph: 'table', run: open('evaluation') },
      command('week-report', '주간 보고로 모으기', 'cal', 'week-report'),
      command('history', '이전 글 보기', 'undo', 'history'),
      command('issue-page', '이슈와 노트 만들기', 'file', 'issue-page', 'Alt N'),
      command('note-issue', '이슈 연결', 'link', 'note-issue', 'Alt I'),
      { id: 'issues', title: '이슈 검색 열기', glyph: 'search', run: open('issues') },
      { id: 'kanban', title: '칸반 열기', glyph: 'cols', run: open('kanban') },
      command('new-html', '새 HTML 페이지', 'code', 'newhtml'),
      { id: 'plan', title: '제품 · Step 열기', glyph: 'box', run: open('plan') },
      command('quick-add', '이슈 추가', 'plus', 'quick', 'N'), command('palette', '찾기 팔레트', 'search', 'palette', 'Ctrl K / Ctrl Space'),
      command('import', '엑셀에서 Step 가져오기', 'imp', 'import'), command('pack-in', '제품 팩 가져오기', 'pack', 'packin'),
      command('pack-out', '제품 팩 내보내기', 'exp', 'packout'), command('new-note', '새 노트', 'file', 'newnote'),
      ...(register || iconTarget ? [{ id: 'choose-note-icon', title: '노트 아이콘 변경',
        glyph: 'star' as const, run: () => {
          const current = this.noteButton();
          if (register || current === iconTarget) current?.click();
        } }] : []),
      ...(register || this.branchButton() ? [{ id: 'toggle-note-branches', title: '노트 전체 접기/펼치기',
        glyph: 'collapse' as const, run: () => this.branchButton()?.click() }] : []),
      command('density', '밀도 바꾸기', 'rows', 'density', 'Ctrl Shift .'), command('theme', '테마 바꾸기 (라이트/다크)', 'moon', 'theme'),
      command('left', '왼쪽 사이드바 접기/펴기', 'pl', 'left', '['), command('right', '오른쪽 상세 접기/펴기', 'pr', 'right', ']'),
      ...(register || this.finder.available() ? [
        { id:'find-body', title:'현재 본문 찾기와 바꾸기', glyph:'search' as const, hint:'Ctrl F', run:()=>this.finder.command(false,this.viewDocument()) },
      ] : []),
      { id:'find-body-all', title:'전체 노트 본문 찾기', glyph:'search' as const, hint:'노트와 일지', run:()=>this.finder.command(true,this.viewDocument()) },
      ...(register || remove ? [image] : []),
      command('undo', '되돌리기', 'undo', 'undo'), command('redo', '다시 실행', 'undo', 'redo'),
      command('clear-sample', '예시 데이터 치우기', 'trash', 'clear-sample'),
      command('first-five', '처음 5분 다시 보기', 'help', 'first-five'),
      command('settings', '설정', 'gear', 'settings'), command('help', '단축키 도움말', 'help', 'help', '?'),
    ];
  }

  conflicts(): string[] {
    const used = new Map<string, string>();
    for (const command of Object.values(this.app.commands?.commands ?? {})) {
      if (command.id.startsWith(this.plugin.manifest.id + ':')) continue;
      for (const key of this.app.hotkeyManager?.getHotkeys(command.id) ?? command.hotkeys ?? []) used.set(hotkeyLabel(key), command.name);
    }
    return shortcuts.flatMap(([key, , label]) => {
      const text = hotkeyLabel(key);
      const conflict = used.get(text);
      return conflict ? [`${text} · ${label} / ${conflict}`] : [];
    });
  }

  bindKeys(root: HTMLElement, kind: Kind): () => void {
    const scope = new Scope(this.app.scope);
    const abort = new AbortController();
    const capture = { capture: true, signal: abort.signal };
    trackComposition(root, abort.signal);
    guardButtonInput(root,abort.signal);
    // Let Structure and column editors handle their local arrows before history.
    root.addEventListener('keydown', event => {
      if (event.altKey && !(event.target as Element).closest('dialog,[role=dialog],.modal-container') &&
          !root.ownerDocument.querySelector('dialog:modal,.modal-container,.prompt')) navigateHistory(this.app,event,this.visitTab);
    }, {signal:abort.signal});
    const palette = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && (event.code==='KeyK' || event.key.toLowerCase()==='k') && !this.paletteKeyEnabled()) return;
      if (isElement(event.target) && root.contains(event.target) && event.target.hasAttribute('data-inline-input') &&
          (event.isComposing || event.keyCode === 229 || event.target.hasAttribute('data-inline-composing')) &&
          (event.ctrlKey || event.metaKey) && ['k', ' '].includes(event.key.toLowerCase())) {
        event.preventDefault();
        event.stopPropagation();
        return false;
      }
      if (root.contains(root.ownerDocument.activeElement) && routePaletteKey(event, this.context)) return false;
    };
    scope.register(null, null, palette);
    // Plan and other nested scopes can consume insert-link before the root receives keydown.
    root.ownerDocument.defaultView!.addEventListener('keydown', palette, capture);
    // Closing a menu or activating a new note can leave focus ahead of Obsidian's scope.
    if (isJournal(kind) || kind === 'navigator' || kind === 'evaluation') root.addEventListener('keydown', event => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      // Some keyboard layouts report Shift+Slash separately from the '?' binding.
      if (isJournal(kind) && !isEditing(event.target) && !event.ctrlKey && !event.metaKey && !event.altKey &&
          (event.key === '?' || (event.shiftKey && event.code === 'Slash' && event.key === '/'))) {
        event.preventDefault();
        event.stopPropagation();
        this.action('help');
        return;
      }
      if (event.target !== root.ownerDocument.activeElement || isEditing(event.target) ||
          (kind === 'navigator' ? workspaceBlocked(root.ownerDocument) : event.target !== root)) return;
      const action = bodyShortcut(event);
      if (action !== 'undo' && action !== 'redo') return;
      event.preventDefault();
      event.stopPropagation();
      this.action(action);
    }, capture);
    scope.register([], 'Escape', event => {
      if (root.contains(event.target as Node) && filterEscape(event)) return false;
    });
    scope.register([], 'F2', event => {
      if (event.isComposing || event.keyCode === 229 || !isElement(event.target)) return;
      // Keep F2 in the pane scope. A second app.scope would mask every other MI binding.
      const date = event.target.closest('.mog [data-day]');
      if (date && root.contains(date) && !isEditing(event.target)) {
        date.querySelector<HTMLButtonElement>('[data-mini-edit]')?.click();
        return false;
      }
      const cell = isTag(event.target, 'button') && event.target.matches('[data-inline-field]')
        ? event.target : kind === 'tasks' && event.target.id === 'tl2'
          ? event.target.querySelector<HTMLButtonElement>('.ir.sel [data-inline-field=title]') : null;
      if (cell && root.contains(cell)) { cell.click(); return false; }
    });
    scope.register(['Mod'],'F',event=>{
      if (root.contains(event.target as Node) && findShortcut(root.ownerDocument,event)) return false;
    });
    for (const [key, action] of shortcuts) if (!(action === 'palette' && (key.key !== '/' || kind === 'tasks'))) // The '?' key comes with Shift, which an empty list would refuse.
      scope.register(action === 'help' ? null : key.modifiers, key.key, event => {
      if (action === 'help' && (event.ctrlKey || event.metaKey || event.altKey)) return;
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || isEditing(event.target) || !root.contains(root.ownerDocument.activeElement)) return;
      if (action === 'quick' && isJournal(kind) && root.querySelector('.mi-jr[data-view="month"]')) return;
      // The journal itself tells a command from the first letter of a sentence.
      if (action === 'quick' && isJournal(kind) && !(isElement(event.target) && event.target.closest('.jr-pane, .jr-tools, .jr-day-tasks'))) return;
      if (action === 'quick' && !isJournal(kind) && kind !== 'structure' && !root.querySelector('.mi-inline-compact')) return;
      if ((action === 'undo' || action === 'redo') && kind === 'structure' && event.target === root) {
        // An undo is drawing the view again, so nothing in it can take this key.
        event.preventDefault();
        replayStructure(this.context,root,action === 'redo');
        return false;
      }
      if ((action === 'undo' || action === 'redo') && (kind === 'structure' || kind === 'plan' || kind === 'evaluation')) return;
      if (action === 'undo' || action === 'redo') event.preventDefault();
      this.action(action);
      return false;
    });
    let pushed = false;
    const enter = (event: FocusEvent) => {
      if (isJournal(kind) && isElement(event.target)) {
        // A completed row can disappear, leaving BODY focused for the next Ctrl+Z.
        const page = event.target.closest<HTMLElement>('.mi-jr');
        if (page) page.dataset.history = event.target.closest('.jr-pane, .jr-day-tasks, .mi-month-list') || event.target.matches('[data-day-panel]') ? 'list' : 'day';
      }
      if (!pushed) { pushed = true; pushScope(this.app, scope, root); }
    };
    const leave = () => { if (pushed) { pushed = false; this.app.keymap.popScope(scope); } };
    // Capture: a click flushes the editor's microtask before focusin bubbles here, which would put this scope on top.
    root.addEventListener('focusin', enter, {signal: abort.signal, capture: true});
    root.addEventListener('focusout', event => { if (!root.contains(event.relatedTarget as Node | null)) leave(); }, {signal: abort.signal});
    return () => { abort.abort(); leave(); };
  }

  dispose(): void {
    if(this.ready)void this.context.data.html.flush();
    this.disposed = true;
    this.closePeek(false);
    dismissUndo(this.context);
    this.unsubscribe?.();
    if (this.queueFrame !== undefined) window.cancelAnimationFrame(this.queueFrame);
    for (const mount of this.mounts) mount.close();
    this.app.workspace.detachLeavesOfType(htmlFileType);
    for (const kind of kinds) this.app.workspace.detachLeavesOfType(viewType(kind));
  }
}

function hotkeyLabel(hotkey: Hotkey): string {
  const key = hotkey.key === ' ' || hotkey.key.toLowerCase() === 'space' ? 'Space' : hotkey.key.toUpperCase();
  return [...hotkey.modifiers.map(modifier => modifier === 'Mod' ? 'Ctrl' : modifier).sort(), key].join('+');
}
