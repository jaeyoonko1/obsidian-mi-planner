import { centerInTall } from '../editor/lineEditor/caret';
import { dateLabel, dueLabel } from './issueInline';
import { ISSUE_STATUS_LABELS } from '../core/model';
import { otherTitle, otherTitles } from '../data/vaultTitles';
import { IssueEdit } from '../actions';
import { chooseIssueValue } from './issueConflict';
import { tagList } from '../core/model';
import { basename, logicalPath } from '../core/noteTree';
import { closeWithMotion, openWithMotion } from '../ui/motion';
import { editorBookmark } from '../editor/LineEditor';
import { invalidateBodies, journalQuery, loadPaletteBodies, watchBodies, norm, orderedGroups, PalettePage, snippet } from '../editor/paletteSearch';
import { editorsFor } from '../editor/findDocuments';
import { searchKey } from '../editor/keys';
import { clearFlash } from '../ui/flash';
import { ring } from '../ui/ring';
import { ago } from '../ui/recentShelfFlow';
import { M, play, still } from '../ui/spring';
import { slideThumb } from './journalMotion';
import { issueTone, loadTones } from '../ui/tones';
import { findBody, type BodyHit } from '../core/markdown/bodyFind';
import type { Grid } from '../editor/excel/bridge';
import { Modal, type App, type MarkdownView } from 'obsidian';
import { guardFieldHistory, keyboard, restoreFocus as focusVisible, type Context, type Data } from '../contract';
import type { Density } from '../settings';
import { drawNoteIcons, watchNoteIcons, type MiIcon } from '../ui/icons';
import { drawIcons, esc, icon, noteGlyph } from '../util/dom';
import { isTag } from '../util/node';

export function groupPage<T>(rows: T[], visible: number) {
  return {items:rows.slice(0,visible),more:rows.length>visible};
}

export interface PaletteCommand { id: string; title: string; glyph: MiIcon; hint?: string; run(): void }
interface Entry { expand?: () => void; key: string; group: '명령' | '이슈' | 'Step' | '노트' | '기록'; outside?:boolean; glyph: MiIcon; title: string; hint: string; haystack: string; path?: string; hit?: BodyHit; run(): void }
interface StepIndex { plan: string; step: string; stage: string; title: string; hint: string; haystack: string }
const stepIndexes = new WeakMap<Data, Promise<StepIndex[]>>();
const recent = new WeakMap<Data, string[]>();

export function invalidatePalette(data: Data, path = ''): void {
  if (!path || path.startsWith('MI/제품/') || path.endsWith('.steps.tsv')) stepIndexes.delete(data);
  invalidateBodies(data,path);
}

export function getStepIndex(data: Data): Promise<StepIndex[]> {
  const current = stepIndexes.get(data);
  if (current) return current;
  const loading = Promise.all([...data.plans.values()].map(async plan => {
    try {
      const rows = await data.steps(plan.id);
      return rows.filter(row => row.kind === 'mi').map(row => ({
        plan: plan.id, step: row.id, stage: row.stage, title: `${row.code} ${row.name} · ${plan.productName} ${plan.plan}`, hint: row.ppid,
        haystack: `${row.id} ${row.code} ${row.name} ${row.ppid} ${row.tool} ${plan.productName} ${plan.plan}`.normalize('NFC').toLowerCase(),
      }));
    } catch (error) {
      console.warn('MI Planner could not index a Plan for search.', { plan: plan.id, error });
      throw error;
    }
  })).then(plans => plans.flat());
  void loading.catch(() => { if (stepIndexes.get(data) === loading) stepIndexes.delete(data); });
  stepIndexes.set(data, loading);
  return loading;
}

export function rememberFocus(origin: HTMLElement | null) {
  const selection = isTag(origin, 'input') || isTag(origin, 'textarea')
    ? [origin.selectionStart, origin.selectionEnd, origin.selectionDirection ?? 'none'] as const : null;
  const restoreText = origin && editorBookmark(origin);
  const restoreRange = origin?.closest<Grid>('.note-table')?._rememberRange?.();
  const scroll: { node: HTMLElement; top: number; left: number }[] = [];
  for (let node = origin; node; node = node.parentElement) {
    if (node.scrollHeight > node.clientHeight || node.scrollWidth > node.clientWidth)
      scroll.push({ node, top: node.scrollTop, left: node.scrollLeft });
  }
  // Excel commits on blur and may replace both the input and its cell.
  const editor = origin?.closest('.le');
  const cell = origin?.closest<HTMLElement>('td[data-excel-row]');
  const table = cell?.closest<HTMLElement>('[data-excel-id]')?.dataset.excelId;
  return () => {
    if (!origin) return;
    let target = origin;
    if (!target.isConnected && cell && table && editor?.isConnected) {
      const grid = editor.querySelector('[data-excel-id="' + CSS.escape(table) + '"]');
      const replacement = grid?.querySelector<HTMLElement>('td[data-excel-row="' + CSS.escape(cell.dataset.excelRow!) +
        '"][data-excel-column="' + CSS.escape(cell.dataset.excelColumn!) + '"]');
      if (!replacement) return;
      target = replacement;
    }
    if (!focusVisible(target)) return;
    if (selection && selection[0] !== null && selection[1] !== null &&
        (isTag(target, 'input') || isTag(target, 'textarea')))
      target.setSelectionRange(...selection);
    restoreText?.();
    restoreRange?.();
    for (const { node, top, left } of scroll) node.scrollTo(left, top);
  };
}

function markedTitle(title:string, query:string) {
  const at = query ? title.toLowerCase().indexOf(query.toLowerCase()) : -1;
  if (at<0) return esc(title);
  return esc(title.slice(0,at))+'<b>'+esc(title.slice(at,at+query.length))+'</b>'+esc(title.slice(at+query.length));
}

function switchHeading(title:string, label:string, key:'order'|'count', value:string,
                       choices:Record<string,string>) {
  const buttons = Object.entries(choices).map(([id,text]) =>
    `<button type="button" data-${key}="${id}" class="${id===value?'on':''}" aria-pressed="${id===value}">${text}</button>`);
  return `<div class="pg pg-switch ${key==='order'?'pg-commands':'pg-recent'}">${title}<span class="seg" role="group" aria-label="${label}">
    <i class="jr-thumb" aria-hidden="true"></i>${buttons.join('')}</span></div>`;
}

const searches = new WeakMap<Document, AbortController>();

function highlightLine(line:Element, signal:AbortSignal) {
  // CodeMirror immediately strips foreign DOM attributes, including classes.
  if (line.matches('.cm-line')) {
    const fill = {backgroundColor:'var(--mi-sel, var(--background-modifier-hover))'};
    const animation = line.animate([fill,fill], {duration:1600,id:'mi-palette-hit'});
    const cancel = () => animation.cancel();
    signal.addEventListener('abort',cancel,{once:true});
    animation.onfinish = () => signal.removeEventListener('abort',cancel);
    return;
  }
  line.classList.add('mi-palette-hit');
  const clear = () => line.classList.remove('mi-palette-hit');
  signal.addEventListener('abort',clear,{once:true});
  line.ownerDocument.defaultView!.setTimeout(()=>{
    signal.removeEventListener('abort',clear);
    clear();
  },1600);
}

async function openResult(app:App, doc:Document, ctx:Context, entry:Entry, search:AbortSignal) {
  // Someone who clicks before the match is found has chosen another place to write.
  const clicked = new AbortController();
  const signal = AbortSignal.any([search,clicked.signal]);
  doc.addEventListener('pointerdown',()=>clicked.abort(),{capture:true,once:true,signal:search});
  const saved = entry.hit!;
  const journal = entry.group==='기록';
  const plain = !journal && entry.key===entry.path;
  if (plain) ctx.openFile(entry.key);
  else await ctx.open(journal?'day':'note',entry.key);
  // Both the journal and native source view can finish mounting after open resolves.
  const win = doc.defaultView!;
  const term = saved.text.slice(saved.start,saved.end);
  const locate = (text:string) => {
    const hits = findBody(text,term,false);
    return hits.find(h=>h.from===saved.from && h.line===saved.line) ??
      hits.find(h=>h.text===saved.text && h.start===saved.start) ?? hits[0];
  };
  for (let i=0; i<180 && !signal.aborted; i++) {
    await new Promise(resolve=>win.requestAnimationFrame(resolve));
    if (signal.aborted || doc.querySelector('dialog:modal,.modal-container')) return;
    const leaf = app.workspace?.activeLeaf;
    if (plain) {
      const view = leaf?.view as MarkdownView | undefined;
      if (view?.getViewType()!=='markdown' || view.file?.path!==entry.path || !view.editor) continue;
      const editor = view.editor;
      const hit = locate(editor.getValue());
      if (!hit) continue;
      const from = editor.offsetToPos(hit.from), to = editor.offsetToPos(hit.to);
      editor.focus();
      editor.setSelection(from,to);
      editor.scrollIntoView({from,to},true);
      // CodeMirror mounts the selected line asynchronously after a viewport change.
      for (let frame=0; frame<60 && !signal.aborted; frame++) {
        await new Promise(resolve=>win.requestAnimationFrame(resolve));
        if (signal.aborted || app.workspace.activeLeaf !== leaf) return;
        const selection = doc.getSelection();
        const line = selection?.anchorNode?.parentElement?.closest('.cm-line');
        if (!line || !view.containerEl.contains(line) || selection?.toString() !== term) continue;
        line.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
        highlightLine(line,signal);
        ctx.guideStep?.(5);
        return;
      }
      break;
    }
    const editor = editorsFor(ctx.data,entry.path).find(e=>e.root.ownerDocument===doc &&
      (!leaf || leaf.view.containerEl.contains(e.root)) && e.root.getClientRects().length &&
      (!journal || e.root.closest('.mi-jr')?.getAttribute('data-ref')==='day:'+entry.key));
    if (!editor) continue;
    let moving = false;
    for (let el:HTMLElement|null=editor.root; el; el=el.parentElement) {
      if (el.getAnimations().some(a=>a.playState==='running' && a.effect?.getTiming().iterations!==Infinity)) {
        moving = true;
        break;
      }
    }
    if (moving) continue;
    const hit = locate(editor.text());
    if (!hit) break;
    editor.reveal(hit);
    const range = editor.range(hit);
    if (!range) continue;
    const parent = range.startContainer.parentElement!;
    if (!focusVisible(parent.closest<HTMLElement>('.le'))) return;
    const selection = doc.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    const line = parent.closest<HTMLElement>('.le-l') ?? parent;
    line.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
    centerInTall(line,range);
    highlightLine(line,signal);
    ctx.guideStep?.(5);
    return;
  }
  if (!signal.aborted) ctx.notify('본문에서 일치하는 위치를 찾지 못했어요. 다시 검색하세요.');
}

export function openPalette(app: App, ctx: Context, commands: PaletteCommand[], density: Density, linkIssue?: string): void {
  const modal = new Modal(app);
  const doc = modal.containerEl.ownerDocument;
  searches.get(doc)?.abort();
  const search = new AbortController();
  searches.set(doc,search);
  clearFlash(doc);
  modal.containerEl.classList.add('mi-palette');
  modal.modalEl.classList.add('mi-root','mi-palette-panel');
  modal.modalEl.dataset.density = density;
  modal.scope.register([], 'Escape', event => {
    if (keyboard(event,modal.modalEl)==='dialog') modal.close();
    return false;
  });
  const target = linkIssue && ctx.data.issues.get(linkIssue);
  const edit = target && new IssueEdit(ctx,target);
  modal.setTitle(linkIssue ? '연결할 Step 찾기' : '찾기 · 이동 · 명령');
  const root = modal.contentEl.createDiv({ cls: 'mi-overlay-root' });
  const placeholder = linkIssue ? 'Step 코드·PPID·설비 찾기' : '노트, 기록, 이슈, Step, 명령 찾기';
  root.innerHTML = '<div class="pal"><div class="pq">'+icon('search')+
    '<span id="mi-palette-label" hidden>찾기</span><input type="search" aria-labelledby="mi-palette-label" placeholder="'+placeholder+'" aria-controls="mi-palette-list" autocomplete="off">'+
    '<kbd>esc</kbd></div><div class="pl" id="mi-palette-list" role="listbox">'+
    '<i class="hl" aria-hidden="true" hidden></i><div class="pr"></div></div></div>';
  drawIcons(root);
  const rows = root.querySelector<HTMLElement>('.pr')!;
  const bar = root.querySelector<HTMLElement>('.hl')!;
  const input = root.querySelector('input')!;
  const list = root.querySelector<HTMLElement>('.pl')!;
  const origin = doc.activeElement as HTMLElement | null;
  const restoreFocus = rememberFocus(origin);
  let restore = true;
  let generation = 0;
  let failed = false;
  const pages = new Map<Entry['group'], PalettePage<Entry>>();
  const usage = ctx.commandUsage;
  const activeItem = ctx.activeTreeItem?.() ?? '';
  const activePath = ctx.data.journals.get(activeItem) ?? (activeItem || app.workspace?.getActiveFile()?.path);
  const win = doc.defaultView!;
  let bodies: Awaited<ReturnType<typeof loadPaletteBodies>> | undefined;
  let bodyGeneration = 0;
  let reading = false;
  let progressFrame = 0;
  let stopProgress: (()=>void) | undefined;
  let waitingEnter: string | undefined;
  let lastMarkup: string | undefined;
  let frame = 0;
  let selected: Entry | undefined;
  let loading = false;
  let active = 0;
  let current: Entry[] = [];
  let alive = true;
  let outsideLimit = 8;
  let searchIndexed = false;
  const unsubscribe = ctx.data.subscribe(path=>{
    if (!alive) return;
    if (generation && (!path || path.startsWith('MI/제품/') || path.endsWith('.steps.tsv'))) loadIndex();
    if (linkIssue) return;
    const issuesChanged = !path || path==='MI/이슈' || path.startsWith('MI/이슈/') || issueEntries.length!==ctx.data.issues.size ||
      (/\.md$/i.test(path) && issueEntries.some(entry=>entry.path===path));
    const notesChanged = !path || path.startsWith('MI/노트/') || path==='MI/노트' || ctx.data.tree?.duplicates?.has(path) ||
      (/\.md$/i.test(path) && noteEntries.some(entry=>entry.path===path));
    if (issuesChanged) indexIssues();
    const recordsChanged = !path || path==='MI/일지' || path.startsWith('MI/일지/') || recordEntries.length!==ctx.data.journals.size ||
      recordEntries.some(entry=>entry.path===path);
    if (!input.value.trim()) searchIndexed = false;
    else {
      if (notesChanged) indexNotes();
      if (recordsChanged) indexRecords();
      if (notesChanged || recordsChanged || issuesChanged) loadBodies();
    }
    if (issuesChanged || notesChanged || recordsChanged) draw(true);
  });
  const stopIcons = watchNoteIcons(list, ctx.data);
  const resize = new win.ResizeObserver(()=>select(active,false));
  resize.observe(input);
  modal.onClose = () => {
    resize.disconnect();
    stopIcons();
    stopProgress?.();
    win.cancelAnimationFrame(progressFrame);
    waitingEnter = undefined;
    alive = false;
    win.cancelAnimationFrame(frame);
    unsubscribe();
    closeWithMotion(modal.modalEl, () => {}); // Obsidian detaches its own modal.
    if (restore) queueMicrotask(restoreFocus);
  };
  const issueEntries: Entry[] = [];
  const noteEntries: Entry[] = [];
  let recordEntries: Entry[] = [];
  function indexRecords() {
    pages.delete('기록');
    recordEntries = [...ctx.data.journals].sort(([a],[b])=>b.localeCompare(a)).map(([date,path])=>({
      key:date, path, group:'기록', glyph:'cal', title:date, hint:'', haystack:'',
      run:()=>ctx.open('day',date),
    }));
  }
  function indexIssues() {
    pages.delete('이슈');
    issueEntries.length = 0;
    for (const issue of ctx.data.issues.values()) issueEntries.push({ key: issue.id, group: '이슈', glyph: 'diamond', path:issue.path,
      title: `${issue.id} ${issue.title}`, hint: issue.requester,
      haystack: norm(`${issue.id} ${issue.title} ${issue.requester}`), run: () => ctx.open('inspector', issue.id) });
  }
  // Typing #tag matches the start of a tag, so #ai does not list #mail.
  const tags = (path:string) => tagList(app.metadataCache?.getCache(path)?.frontmatter?.tags).map(tag=>' #'+tag).join('');
  function indexNotes() {
    pages.delete('노트');
    noteEntries.length = 0;
    for (const note of ctx.data.notes.values()) noteEntries.push({ key: note.id, group: '노트', glyph: 'file', path: note.path,
      title: note.title, hint: note.id + ' · ' + logicalPath(note.path).replace(/^MI\/노트\//,''),
      haystack: norm(`${note.id} ${note.title} ${logicalPath(note.path)} ${note.path}${tags(note.path)}`), run: () => ctx.open('note', note.id) });
    const notes = new Set([...ctx.data.notes.values()].map(note => note.path));
    const files = new Set(ctx.data.tree?.files);
    for (const path of ctx.data.tree?.duplicates?.keys() ?? []) files.add(path);
    for (const path of files) if (!notes.has(path)) noteEntries.push({ key: path, group: '노트', glyph: 'file', path,
      title: basename(path), hint: path.replace(/^MI\/노트\//,''), haystack: norm(path+' '+(ctx.data.tree?.duplicates?.get(path) ?? '')+' '+(ctx.data.duplicateTitle?.(path) ?? '')+tags(path)), run: () => ctx.openFile(path) });
  }
  if (!linkIssue) indexIssues();
  const commandEntries: Entry[] = commands.map(command => ({ key: command.id, group: '명령', glyph: command.glyph,
    title: command.title, hint: command.hint ?? '', haystack: norm(`MI: ${command.title}`), run: command.run }));
  let stepEntries: Entry[] = [];

  function loadBodies() {
    win.cancelAnimationFrame(frame);
    frame = 0;
    const token = ++bodyGeneration;
    bodies = undefined;
    reading = true;
    stopProgress?.();
    win.cancelAnimationFrame(progressFrame);
    progressFrame = 0;
    stopProgress = watchBodies(ctx.data,index=>{
      if (progressFrame || !input.value.trim() || current.some(entry=>entry.hit)) return;
      progressFrame = win.requestAnimationFrame(()=>{
        progressFrame = 0;
        if (!alive || token!==bodyGeneration || !reading || !input.value.trim()) return;
        bodies = index;
        if (frame) return;
        for (const page of pages.values()) page.restartBodies();
        draw(true);
      });
    });
    void loadPaletteBodies(ctx.data).then(index=>{
      if (!alive || token!==bodyGeneration) return;
      stopProgress?.();
      reading = false;
      win.cancelAnimationFrame(frame);
      frame = 0;
      bodies = index;
      for (const page of pages.values()) page.restartBodies();
      if (input.value.trim()) draw(true);
    });
  }
  function reset() {
    waitingEnter = undefined;
    win.cancelAnimationFrame(frame);
    frame = 0;
    outsideLimit = 8;
    pages.clear();
    selected = undefined;
    active = 0;
    list.scrollTop = 0;
    if (!linkIssue && input.value.trim() && !searchIndexed) {
      indexNotes();
      indexRecords();
      loadBodies();
      searchIndexed = true;
      if (!generation) return loadIndex();
    }
    draw();
  }
  function draw(preserve = false, moving?:HTMLElement) {
    const scroll = list.scrollTop;
    const focused = rows.querySelector<HTMLElement>('.seg button:focus')?.dataset;
    const previousThumb = moving?.parentElement?.querySelector<HTMLElement>('.jr-thumb')?.style.transform;
    const query = input.value.trim();
    let recentStart = -1, recentEnd = -1;
    function add(entries:Entry[], limit:number) {
      if (!entries.length || pages.has(entries[0].group)) return;
      pages.set(entries[0].group,new PalettePage(entries,query,limit,entries===commandEntries ? usage?.order : undefined));
    }
    function visibleRows(page:PalettePage<Entry>):Entry[] {
      const {group} = page;
      const {items,more} = groupPage(page.rows,page.visible);
      if (more) items.push({
        key:'more:'+group, group, glyph:'plus', title:group+' 더 보기', hint:'', haystack:'',
        run:()=>{}, expand:()=>{ page.visible += page.limit; }
      });
      return items;
    }
    if (linkIssue || query) {
      add(stepEntries,linkIssue ? 30 : 6);
      if (!linkIssue) {
        add(noteEntries,8);
        add(recordEntries,5);
        add(issueEntries,6);
        add(commandEntries,8);
      }
      const deadline = performance.now()+6;
      for (const page of pages.values()) {
        const {group} = page;
        if (group!=='노트' && group!=='기록' && group!=='이슈') page.advance();
        else if (!frame && page.advance(bodies,deadline)) {
          frame = win.requestAnimationFrame(()=>{ frame = 0; draw(true); });
        }
      }
      current = orderedGroups([...pages.values()]).flatMap(visibleRows);
      // Exact lines in either group precede excerpts from the other group.
      if ([...pages.values()].some(page=>page.lineFirst)) {
        const phrase = norm(query);
        const rank = (entry: Entry) => !entry.hit ? (entry.expand ? 3 : 0) :
          norm(entry.hit.text.trim())===phrase ? 1 : 2;
        current.sort((a,b)=>rank(a)-rank(b));
      }
      // A mixed group can contain both kinds. Keep scattered hits behind every visible phrase.
      if (/\s/.test(query) && [...pages.values()].some(page=>page.phraseFirst)) {
        const phrase = norm(query);
        const partial = (entry:Entry) => entry.expand || (entry.hit &&
          norm(entry.hit.text.slice(entry.hit.start,entry.hit.end))!==phrase);
        current = [...current.filter(entry=>!partial(entry)),...current.filter(partial)];
      }
    } else {
      add(commandEntries,5);
      const commands = pages.get('명령');
      commands?.advance();
      current = commands ? visibleRows(commands) : [];
      recentStart = current.length;
      for (const file of ctx.data.recentFiles(usage?.recentCount ?? 5,'documents',activePath)) {
        const journal = file.kind==='journal';
        const page = !journal && ctx.data.notes.get(file.id)?.page;
        current.push({key:file.id, group:journal?'기록':'노트', path:file.path, title:file.title,
          glyph:journal?'cal':page==='html'?'code':page==='table'?'table':'file', hint:ago(file.recent),
          haystack:'', run:()=>ctx.open(journal?'day':'note',file.id)});
      }
      recentEnd = current.length;
      for (const key of recent.get(ctx.data) ?? []) {
        const entry = issueEntries.find(e=>e.key===key) ?? stepEntries.find(e=>e.key===key);
        if (entry) current.push(entry);
      }
    }
    if (!linkIssue && query) {
      const matches = otherTitles(ctx.data,query,outsideLimit+1);
      for (const row of matches.slice(0,outsideLimit)) current.push({
        key:row.path, group:'노트', outside:true, glyph:'file', title:row.title, hint:row.folder, haystack:row.search,
        run:()=>{
          if (otherTitle(ctx.data,row.path)) return ctx.source(row.path);
          else ctx.notify('노트를 열 수 없어요. 위치와 제외 설정을 확인하세요.');
        },
      });
      if (matches.length>outsideLimit) current.push({key:'more:볼트 노트', group:'노트', outside:true, glyph:'plus',
        title:'볼트 노트 더 보기', hint:'', haystack:'', run:()=>{}, expand:()=>{ outsideLimit+=8; }});
      // Promote individual rows, not all the partial matches in the winning group.
      const phrase = norm(query);
      const day = journalQuery(phrase,ctx.today);
      const rank = (entry:Entry) => {
        if (entry.expand || entry.hit) return 3;
        if (entry.key==='T-'+phrase) return 0;
        if (entry.key==='N-'+phrase) return 1;
        const title = norm(entry.title);
        if (title===phrase || norm(entry.key)===phrase ||
            (entry.group==='이슈' && title===norm(entry.key)+' '+phrase)) return 2;
        // Several words in this very order are a title someone remembers.
        if (phrase.includes(' ') && title.includes(phrase)) return 2.5;
        return 3;
      };
      current.sort((a,b)=>rank(a)-rank(b));
      if (day) {
        current = current.filter(entry=>entry.group!=='기록' || entry.key!==day || entry.hit);
        current.unshift({group:'기록',key:day,title:day,glyph:'cal',haystack:'',
          hint:ctx.data.journals.has(day) ? '일지' : '이 날 열기',run:()=>ctx.open('day',day)});
      }
    }
    if (failed) current.push({ key:'retry', group:'Step', glyph:'search', title:'색인을 읽지 못했습니다. 다시 시도하세요.',
      hint:'재시도', haystack:'', run: () => {}, expand: loadIndex });
    if (preserve) {
      const previous = selected;
      active = previous ? current.findIndex(e=>e.group===previous.group && e.key===previous.key) : 0;
      if (active<0 && recentEnd>recentStart && (previous?.group==='노트' || previous?.group==='기록')) {
        active = recentEnd-1;
        selected = current[active];
      }
    }
    active = Math.max(0, Math.min(active, current.length - 1));
    const headings = new Set<string>();
    const recentHeader = recentStart<0 ? '' :
      switchHeading('최근 노트','최근 노트 개수','count',String(usage?.recentCount ?? 5),{5:'5',10:'10',20:'20'}) +
      (recentStart===recentEnd ? '<div class="empty">최근 노트가 없어요.</div>' : '');
    const markup = current.map((entry, index) => {
      const isRecent = index>=recentStart && index<recentEnd;
      const group = entry.outside ? '볼트 노트' : entry.group;
      const prior = current[index-1];
      const sameGroup = prior && (prior.outside ? '볼트 노트' : prior.group)===group;
      const label = isRecent || (query ? sameGroup : headings.has(group)) ? '' : entry.group==='명령' && usage && !headings.has(group) ?
        switchHeading('명령','명령 정렬','order',usage.mode,{frequency:'자주 쓴 순',recent:'최근 실행순'}) :
        `<div class="pg">${group}</div>`;
      headings.add(group);
      const issue = entry.group==='이슈' && ctx.data.issues.get(entry.key);
      const glyph = issue ? ring(issue.status,issueTone(ctx.data,issue)) :
        isRecent ? (entry.group==='기록' ? icon('cal') : noteGlyph(entry.key,entry.glyph)) :
        entry.group==='노트' && !entry.outside && !entry.expand ? noteGlyph(entry.key) :
        entry.group==='기록' && !entry.expand ? '<i class="dot" aria-hidden="true"></i>' : icon(entry.glyph);
      const record = entry.group==='기록' && entry.hit;
      const title = record ? snippet(record) : markedTitle(entry.title,query);
      const hint = record ? esc(entry.key) : entry.hit ? snippet(entry.hit) : esc(entry.hint);
      const meta = issue ? ISSUE_STATUS_LABELS[issue.status] + (issue.due ? ' · ' + dueLabel(issue,ctx.today)
        : issue.planned ? ' · ' + dateLabel(issue.planned,ctx.today,'planned') : '') + (hint ? ' · ' + hint : '') : hint;
      const shortcut = issue && !entry.expand ? '<span class="mi-reveal-key"><kbd>Ctrl+Enter</kbd> 구조에서 보기</span>' : '';
      return `${index===recentStart?recentHeader:''}${label}<button type="button" tabindex="-1" class="pi" role="option" id="mi-palette-${index}" aria-selected="false" data-result="${index}"${isRecent?' data-recent':''}>${glyph}<span class="tt">${title}</span><span class="k meta">${meta}</span>${shortcut}</button>`;
    }).join('') + (recentStart===current.length ? recentHeader : '') +
      (!linkIssue && query && (reading || !bodies || frame) ? '<div class="empty" role="status">본문을 읽고 있어요.</div>' :
      loading ? '<div class="empty" role="status">색인을 만드는 중입니다.</div>' :
      current.length || recentHeader ? '' : '<div class="empty" role="status">결과가 없습니다. 검색어를 줄여 보세요.</div>');
    if (waitingEnter === query && current.length && !current[0].expand) {
      waitingEnter = undefined;
      choose(0);
      return;
    }
    if (!reading && !loading && !frame) waitingEnter = undefined;
    if (markup === lastMarkup) {
      select(active,!preserve);
      return;
    }
    lastMarkup = markup;
    rows.innerHTML = markup;
    for (const segment of rows.querySelectorAll<HTMLElement>('.seg')) {
      const thumb = segment.querySelector<HTMLElement>('.jr-thumb')!;
      const buttons = [...segment.querySelectorAll('button')];
      const on = buttons.findIndex(button=>button.classList.contains('on'));
      const transform = `translateX(${on*100}%)`;
      slideThumb(thumb,transform);
      if (moving && previousThumb && previousThumb!==transform && !still(thumb) &&
          buttons[on].hasAttribute(moving.hasAttribute('data-order')?'data-order':'data-count'))
        play(thumb,[{transform:previousThumb},{transform}],M.move);
    }
    drawIcons(rows);
    drawNoteIcons(rows, ctx.data);
    if (preserve) list.scrollTop = scroll;
    select(active,!preserve);
    if (focused) (rows.querySelector<HTMLElement>(focused.order ? `[data-order="${focused.order}"]` :
      `[data-count="${focused.count}"]`) ?? input).focus({preventScroll:true});
  }

  function select(index:number, reveal:boolean) {
    const previous = rows.querySelector('.pi.on');
    previous?.classList.remove('on');
    previous?.setAttribute('aria-selected','false');
    const row = rows.querySelector<HTMLElement>('[data-result="'+index+'"]');
    if (!row) {
      bar.hidden = true;
      input.removeAttribute('aria-activedescendant');
      return;
    }
    active = index;
    row.classList.add('on');
    row.setAttribute('aria-selected','true');
    input.setAttribute('aria-activedescendant',row.id);
    // The highlight is input feedback, so it never animates behind a held arrow key.
    bar.style.transform = 'translateY('+row.offsetTop+'px)';
    bar.hidden = false;
    if (reveal) row.scrollIntoView({block:'nearest'});
  }

  function choose(index: number, key?: KeyboardEvent) {
    const entry = current[index];
    if (!entry) return;
    if (entry.expand) {
      active = index;
      entry.expand();
      focusVisible(input);
      draw();
      selected = current[active];
      return;
    }
    // Undo leaves the detail panel open, so the keyboard goes back into it.
    restore = entry.group === '명령' && (entry.key === 'undo' || entry.key === 'redo') && !!origin?.closest('.mi-peek');
    if (entry.group === '이슈' || entry.group === 'Step')
      recent.set(ctx.data, [entry.key, ...(recent.get(ctx.data) ?? []).filter(key => key !== entry.key)].slice(0, 5));
    modal.close();
    const reveal = entry.group === '이슈' && key?.ctrlKey && !key.altKey && !key.shiftKey && !key.metaKey;
    // Words found inside an issue's memo open at those words.
    if (entry.hit && !reveal) {
      void openResult(app,doc,ctx,entry,search.signal).catch(error=>{
        console.warn('MI Planner could not open a body search result.',error);
        ctx.notify('본문을 열지 못했어요. 파일을 확인하고 다시 찾으세요.');
      });
    } else {
      if (entry.group==='명령') usage?.record(entry.key);
      const opening = reveal ? ctx.open('structure','reveal:' + entry.key) : entry.run();
      if (!linkIssue && entry.group !== '명령' && ctx.guideStep) {
        void Promise.resolve(opening).then(() => {
          const view = app.workspace.activeLeaf?.view;
          if (!view) return;
          const opened = entry.group === '이슈' ? ctx.data.issues.has(entry.key) &&
            (reveal ? view.getViewType() === 'mi-structure' : ctx.selection.issue === entry.key && !!doc.querySelector('.mi-peek')) :
            entry.group === 'Step' ? view.getViewType() === 'mi-plan' && ctx.selection.step === entry.key :
            entry.group === '기록' ? !!view.containerEl.querySelector('.mi-jr[data-ref="day:' + entry.key + '"]') :
            app.workspace.getActiveFile()?.path === (entry.path ?? entry.key);
          if (opened) ctx.guideStep?.(5);
        });
      }
    }
  }

  guardFieldHistory(modal.modalEl);
  modal.modalEl.addEventListener('keydown',event=>{
    if (event.key!=='Tab' || keyboard(event,modal.modalEl)!=='dialog') return;
    const stops = [...modal.modalEl.querySelectorAll<HTMLElement>('input,button,[tabindex]')]
      .filter(el=>el.tabIndex>=0 && !el.matches(':disabled') && el.getClientRects().length);
    const index = stops.indexOf(event.target as HTMLElement);
    event.preventDefault();
    event.stopPropagation();
    focusVisible(stops[(index + (event.shiftKey ? -1 : 1) + stops.length) % stops.length] ?? input);
  });
  // A page that finishes loading behind the palette, such as a PDF, takes the focus with it.
  const takeBack = () => {
    if (alive && doc.hasFocus() && (doc.activeElement === doc.body || doc.activeElement?.closest('.workspace'))) focusVisible(input);
  };
  input.addEventListener('blur', () => { queueMicrotask(takeBack); win.setTimeout(takeBack); });
  input.addEventListener('input', reset);
  input.addEventListener('keydown', event => {
    if (keyboard(event,root)!=='dialog') {event.stopPropagation(); return;}
    if (event.key === 'Escape' || searchKey(event)) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) modal.close();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!current.length) return;
      select((active+(event.key==='ArrowDown' ? 1 : -1)+current.length)%current.length,true);
      selected = current[active];
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (!current.length && (reading || frame || loading) && !event.ctrlKey && !event.altKey &&
          !event.shiftKey && !event.metaKey && input.value.trim()) waitingEnter = input.value.trim();
      else choose(active, event);
    }
  });
  list.addEventListener('mousemove',event=>{
    const row = (event.target as Element).closest<HTMLElement>('[data-result]');
    if (!row || Number(row.dataset.result)===active) return;
    select(Number(row.dataset.result),false);
    selected = current[active];
  });
  list.addEventListener('keydown',event=>{
    if (keyboard(event,root)!=='dialog') {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const button = (event.target as HTMLElement).closest('.seg button');
    if (button && (event.key==='ArrowLeft' || event.key==='ArrowRight')) {
      event.preventDefault();
      const choices = [...button.parentElement!.querySelectorAll('button')];
      choices[(choices.indexOf(button as HTMLButtonElement)+(event.key==='ArrowRight'?1:-1)+choices.length)%choices.length].focus();
    }
  });
  list.addEventListener('click', event => {
    const button = (event.target as HTMLElement).closest<HTMLElement>('.seg button');
    const mode = button?.dataset.order;
    const count = Number(button?.dataset.count);
    if (usage && button && (count===5 || count===10 || count===20)) {
      focusVisible(input);
      if (usage.recentCount===count) return;
      selected = current[active];
      usage.setRecentCount(count);
      draw(true,button);
      return;
    }
    if (usage && button && (mode==='frequency' || mode==='recent')) {
      focusVisible(input);
      const previous = pages.get('명령');
      if (!previous || usage.mode===mode) return;
      selected = current[active];
      usage.setMode(mode);
      const page = new PalettePage(commandEntries,input.value,previous.limit,usage.order);
      page.visible = previous.visible;
      page.advance();
      // A selected command can move beyond the current page when the order changes.
      while (selected?.group==='명령' && !selected.expand && page.rows.length>page.visible &&
          !page.rows.slice(0,page.visible).includes(selected)) {
        page.visible++;
        page.advance();
      }
      pages.set('명령',page);
      draw(true,button);
      select(active,true);
      return;
    }
    const result = (event.target as HTMLElement).closest<HTMLElement>('[data-result]');
    if (result) choose(Number(result.dataset.result));
  });
  modal.open();
  focusVisible(input);
  openWithMotion(modal.modalEl);
  // An empty palette with no previous issue or Step needs only file metadata.
  if (linkIssue || recent.get(ctx.data)?.length) loadIndex();
  else draw();
  function loadIndex() {
    const token = ++generation;
    failed = false;
    loading = true;
    stepEntries = [];
    pages.delete('Step');
    draw(true);
    void Promise.all([getStepIndex(ctx.data),loadTones(ctx.data)]).then(([steps]) => {
    if (!alive || token !== generation) return;
    stepEntries = steps.map(step => ({ key: step.step, group: 'Step', glyph: 'box', title: step.title, hint: step.hint,
      haystack: step.haystack, run: () => {
        if (linkIssue) {
          if (!edit) return ctx.notify('이슈가 없어요. 목록을 다시 확인하세요.');
          void edit.save({step:step.step},(mine,outside)=>chooseIssueValue(modal.contentEl,mine,outside)).then(() => ctx.refresh()).catch(error => {
            ctx.notify(error instanceof Error ? error.message : 'Step을 연결하지 못했어요. 이슈를 다시 여세요.');
          });
        } else {
          const opening = ctx.open('plan', step.plan);
          ctx.select({ plan: step.plan, step: step.step });
          return opening;
        }
      } }));
    loading = false;
    draw(true);
    }).catch(() => {
      if (!alive || token !== generation) return;
      failed = true;
      loading = false;
      draw(true);
    });
  }
}
