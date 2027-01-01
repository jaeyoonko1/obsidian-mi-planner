// Public boundary between MI surfaces and the native workspace. No vault access in views.
export type Kind = 'today'|'tasks'|'week'|'month'|'day'|'note'|'issues'|'kanban'|'structure'|'plan'|'evaluation'|'navigator'|'inspector'
type Status = 'todo'|'doing'|'hold'|'done'
type Mark = ''|'star'|'urgent'
export type RecordFields = Record<string, unknown>
export interface Issue {
 id:string; path:string; title:string; level:string; parent:string; order:number;
 status:Status; priority:'high'|'normal'|'low'; mark:Mark; planned:string; due:string;
 assignee?:string; labels?:string[]; created?:string; updated?:string;
 requester:string; step:string; fields:RecordFields
}
export interface Note { page?:'html'|'table'; id:string; path:string; title:string; order:number; step:string; issue:string }
export interface Plan { id:string; path:string; productId:string; productName:string; plan:string; owner:string; packVer:number }
export interface Step { [key:string]:string; id:string; code:string; name:string; kind:string; stage:string; owner:string; next_lot:string; tool_group:string; method:string; tool:string; ppid:string; note:string }
export interface Level { key:string; name:string; icon:string; color:string; rank:number }
export interface Selection { note?:string; issue?:string; step?:string; plan?:string }
export type HistoryScope = string | { list: true } | { open: string[]; note?: string; screen?: string } | { note: string; text?: string } | { path: string; text: string };
export interface HistoryDetail { movedTo?: string; notice?: string; listAction?: string; otherTitles?: number; note?: string; isSourceOpen?: () => boolean; typingGroup?: symbol }
export type HistoryNotice = (message: string, action?: {label: string; run(): Promise<void>}) => void;
export type Write = {path:string; text:string; expected:string|null; iconKeys?:string[]} | {path:string; fields:RecordFields; expected?:string} | {path:string; trash:true; expected:string}
export interface TreeMove { from:string; to:string; create?:string; importAttachment?:boolean }
export interface DropResult { path:string; warning?:string; undo(cancel?:boolean):Promise<void> }
export interface DropSource {name:string;path:string;size?:number;mtimeMs?:number;ino?:number;local?:string}
export type TreeDrop = (ctx:Context,source:DropSource,target:string,
  zone:import('./core/noteTree').Zone,copy:boolean,options?:import('./data/dropStream').Transfer)=>Promise<DropResult>;
interface TreeFiles {
 drop:TreeDrop;
 inspectDrop(source:DropSource):Promise<DropSource>;
 dropTable(source:DropSource):Promise<{text?:string;reason?:string}>;
 files:ReadonlySet<string>;
 duplicates?:ReadonlyMap<string,string>;
 folders:ReadonlySet<string>;
 setPresentationGuard(flush:(path:string)=>Promise<void>):void;
 trashBranch(path:string,files:string[],order?:Write):Promise<void>;
 kind(path:string):'file'|'folder'|undefined;
 moving():boolean;
 canReplay(redo:boolean):boolean;
 apply(moves:TreeMove[], writes:()=>Promise<Write[]>, notice?:string):Promise<void>;
 plain(path:string):Promise<void>;
 prune(path:string):Promise<void>;
}
export type RecentKind = 'note' | 'journal' | 'issue';
export interface RecentFile {
 id:string; path:string; kind:RecentKind; title:string; recent:number; mtime:number;
}
/** A file that links to a note. `date` is the journal's day, or the day the file was last changed. */
export interface Mention { path:string; kind:RecentKind; title:string; date:string }
/** `line` is 1-based. `find` is the link as the editor shows it, `lines` how many lines mention the note. */
export interface MentionText { before:string; label:string; find:string; after:string; line:number; lines:number }
export interface Data {
 flushBackup?():Promise<void>;
 restoreBackup?(request:import('./backup/restore').RestoreRequest,guard:import('./backup/restore').Guard):Promise<import('./backup/restore').RestoreRequest>;
 /** Archive a text that a conflict choice is about to drop. */
 keepVersion?(path:string,text:string):Promise<void>;
 problems?: ReadonlyMap<string,string>;
 drafts?: import('./data/drafts').Drafts;
 mentions?:{ find(path:string):Mention[]; text(source:string,path:string):Promise<MentionText|undefined>; watch(fn:()=>void):()=>void };
 agents?:import('./data/agents').AgentFiles;
 html: {
   get(key:string):Promise<Record<string,string>>;
   set(key:string,values:unknown):void;
   flush(key?:string):Promise<void>;
 };
 readHtml(path:string):Promise<Uint8Array>;
 recentFiles(limit:number, kind?:RecentKind|'documents', excludePath?:string):RecentFile[];
 visitJournal(date:string):void;
 listBoardIds():Promise<string[]>;
 reviewBoardViews():Promise<boolean>;
 reviewNoteIcons?():Promise<void>;
 tree?: TreeFiles;
 presentationPaths?():Iterable<string>;
 isDropAppend?(path:string,before:string,after:string):boolean;
 captureUndo?(createdPath?: string | { path:string; before:string }): { label: string; run(): Promise<void>; requireSource?(open: () => boolean, sourcePath?: string): void } | undefined;
 issues: Map<string,Issue>; notes: Map<string,Note>; plans: Map<string,Plan>; journals:Map<string,string>;
 canConvert?(path:string):boolean;
 duplicateTitle?(path:string):string|undefined;
 documentIdAt?(path:string):string|undefined;
 noteIdAt?(path:string):string|undefined;
 linkInfo(path:string):{ title:string; search:string; recent:number; created?:number; duplicate:boolean } | undefined;
 archives?(path:string,id:string):Promise<ReturnType<typeof import('./data/backup').archiveVersions>>;
 read(path:string):Promise<string|null>;
 steps(planId:string):Promise<Step[]>;
 writeSteps(planId:string,rows:Step[],previous?:readonly Step[]):Promise<void>;
 commit(label:string,writes:Write[],detail?:HistoryDetail):Promise<void>;
 // The workspace host explicitly resolves undefined to its visible paths. Screens use replay.
 undo(path:HistoryScope):Promise<void>; redo(path:HistoryScope):Promise<void>;
 state<T>(key:string,fallback:T):T; remember(key:string,value:unknown,guard?:{ expected:unknown }):Promise<void>;
 attach(file:Blob,name:string,ppt?:{folder:string; powerPointSource?:string}):Promise<string>; resource(path:string):string;
 trashEmptySampleFolder(path:string):Promise<boolean>;
 attachmentMatches(path:string, expectedHash:string):Promise<boolean>;
 trashUnchangedAttachment(path:string, expectedHash:string):Promise<boolean>;
 move(path:string,to:string):Promise<void>;
 subscribe(fn:(path:string)=>void):()=>void
}
export interface Context {
 guideStep?(step: import('./core/firstFive').Step): void;
 guideLine?(editor: HTMLElement, hasText: () => boolean, enter: boolean): void;
 commandUsage?: {
   readonly mode:import('./core/commandOrder').CommandMode;
   readonly recentCount:import('./core/commandOrder').RecentCount;
   setRecentCount(count:import('./core/commandOrder').RecentCount):void;
   readonly order:readonly string[];
   setMode(mode:import('./core/commandOrder').CommandMode):void;
   record(id:string):void;
 };
 readonly officeEnabled?:boolean;
 filePath?(file:File):string;
 shortcutTarget?(path:string):string;
 trashItem?(path:string):Promise<void>;
 office?: {
   open(path:string):Promise<void>;
   create(folder:string,title?:string,template?:string):Promise<string>;
   flush(path:string):Promise<void>;
 };
 mountOffice?(root:HTMLElement,path:string,signal:AbortSignal):void;
 data:Data; today:string; me:string; selection:Selection;
 open(view:Kind,ref?:string):void|Promise<void>; source(path:string):void; select(value:Selection):void;
 assignNumber(path:string,duplicate?:string):void;
 openFile(path:string,external?:boolean):void;
 showInFolder(path:string):void;
 htmlAction(path:string,action:'edit'|'reload'):void;
 activeTreeItem?():string;
 activeHtml(host:HTMLElement):boolean;
 htmlTab(previous:boolean):void;
 refresh():void; notify(message:string):void; action(name:string,ref?:string):void;
 levels():Level[];
 createIssue(fields:Partial<Issue>):Promise<Issue>;
 patchIssue(id:string,fields:Partial<Issue>,source?:{path:string;text:string;restoreAliases?:unknown}):Promise<void>;
 trashIssue(id:string):Promise<void>;
 newNote(title:string,issue?:string,folder?:string,page?:'html'):Promise<Note>;
}
type Owner = 'dialog' | 'menu' | 'detail' | 'editor' | 'list' | 'nothing';
const layers = 'dialog[open],.modal,.mi-palette-panel,.menu,:popover-open:not(.toast,.eval-toast),.mi-peek';
function layer(doc: Document) {
  return [...doc.querySelectorAll<HTMLElement>(layers)].reverse().find(el =>
    !el.closest('[inert],.mi-closing,[hidden]') && el.getClientRects().length);
}

/** consumed: Obsidian already ran preventDefault for its own hotkey, which finds no editor to act on. */
export function keyboard(event: KeyboardEvent, root: HTMLElement, consumed = false): Owner {
  const el = event.target as HTMLElement;
  if (event.defaultPrevented && !consumed || event.isComposing || event.keyCode === 229 || el !== root.ownerDocument.activeElement ||
      !root.contains(el) || !el.getClientRects().length || el.closest('[inert],.mi-ghost,.mi-closing')) return 'nothing';
  const top = layer(root.ownerDocument);
  if (top && !top.contains(el)) return 'nothing';
  if (top) return top.matches('.mi-peek') ? 'detail' : top.matches('.menu,:popover-open') ? 'menu' : 'dialog';
  return el.closest('input:not([type=checkbox]),textarea,select,[contenteditable],.le') ? 'editor' : 'list';
}

export function restoreFocus(target?: HTMLElement | null) {
  if (!target?.isConnected || !target.getClientRects().length || target.closest('[hidden],[inert],.mi-closing')) return false;
  const top = layer(target.ownerDocument);
  if (top && !top.contains(target)) return false;
  target.focus({preventScroll:true});
  return target.ownerDocument.activeElement === target;
}

// On Tab, Chromium can leave its IME range in the previous textarea even though
// the next beforeinput targets a button and is not cancelable.
export function guardButtonInput(root:HTMLElement,signal?:AbortSignal) {
  root.addEventListener('focusin',event=>{
    const next = event.target as HTMLElement;
    if (next.closest('button,[role=button]') && !next.matches('input,textarea,[contenteditable=true]') &&
        (event.relatedTarget as Element|null)?.matches?.('input,textarea,[contenteditable=true]') &&
        !(event.relatedTarget as Element).contains(next))
      root.ownerDocument.getSelection()?.removeAllRanges();
  },{signal,capture:true});
  root.addEventListener('beforeinput',event=>{
    const target = event.target as HTMLElement;
    if (target.closest('button,[role=button]') && !target.matches('input,textarea,[contenteditable=true]')) {
      root.ownerDocument.getSelection()?.removeAllRanges();
      event.preventDefault();
    } else if (target.matches('input,textarea') && target !== root.ownerDocument.activeElement) event.preventDefault();
  },{signal,capture:true});
}

// Chromium's native history spans inputs, even across a modal boundary.
export function guardFieldHistory(root: HTMLElement, signal?: AbortSignal) {
  guardButtonInput(root,signal);
  const history = new WeakMap<Element, { past:string[]; future:string[] }>();
  root.addEventListener('beforeinput', event => {
    const input = event.target as HTMLInputElement;
    if (!input.matches('input,textarea') || event.defaultPrevented) return;
    const stack = history.get(input) ?? {past:[],future:[]};
    if (stack.past.at(-1) !== input.value) stack.past.push(input.value);
    if (stack.past.length>100) stack.past.shift();
    stack.future.length = 0;
    history.set(input,stack);
  }, {signal});
  root.addEventListener('keydown', event => {
    if (event.ctrlKey === event.metaKey || event.altKey || !/^[zy]$/i.test(event.key) || keyboard(event,root)==='nothing') return;
    const input = event.target as HTMLInputElement;
    if (!input.matches('input,textarea') && !root.matches('.modal')) return;
    event.preventDefault();
    event.stopPropagation();
    const stack = history.get(input);
    if (!stack || input.readOnly) return;
    const redo = event.shiftKey || event.key.toLowerCase()==='y';
    const value = (redo ? stack.future : stack.past).pop();
    if (value === undefined) return;
    (redo ? stack.past : stack.future).push(input.value);
    input.value = value;
    input.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:redo?'historyRedo':'historyUndo'}));
  }, {signal,capture:true});
}

export type Cleanup = void|(()=>void)
export type Render = (host:HTMLElement,ctx:Context,ref:string)=>Cleanup|Promise<Cleanup>

