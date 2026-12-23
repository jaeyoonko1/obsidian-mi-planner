import { logicalPath } from '../core/noteTree';
import { closeWithMotion, openWithMotion } from '../ui/motion';
import { editorBookmark } from '../editor/LineEditor';
import { invalidateBodies, loadPaletteBodies, norm, orderedGroups, PalettePage, snippet } from '../editor/paletteSearch';
import type { BodyHit } from '../core/markdown/bodyFind';
import type { Grid } from '../editor/excel/bridge';
import { Modal, type App } from 'obsidian';
import type { Context, Data } from '../contract';
import type { Density } from '../settings';
import { drawNoteIcons, watchNoteIcons, type MiIcon } from '../ui/icons';
import { drawIcons, esc, icon, noteGlyph } from '../util/dom';

export function groupPage<T>(rows: T[], visible: number) {
  return {items:rows.slice(0,visible),more:rows.length>visible};
}

export interface PaletteCommand { id: string; title: string; glyph: MiIcon; hint?: string; run(): void }
interface Entry { expand?: () => void; key: string; group: '명령' | '이슈' | 'Step' | '노트'; glyph: MiIcon; title: string; hint: string; haystack: string; path?: string; hit?: BodyHit; run(): void }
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
  const selection = origin instanceof HTMLInputElement || origin instanceof HTMLTextAreaElement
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
    if (!origin || origin.ownerDocument.querySelector('.modal-container, dialog[open]')) return;
    let target = origin;
    if (!target.isConnected && cell && table && editor?.isConnected) {
      const grid = editor.querySelector('[data-excel-id="' + CSS.escape(table) + '"]');
      const replacement = grid?.querySelector<HTMLElement>('td[data-excel-row="' + CSS.escape(cell.dataset.excelRow!) +
        '"][data-excel-column="' + CSS.escape(cell.dataset.excelColumn!) + '"]');
      if (!replacement) return;
      target = replacement;
    }
    if (!target.isConnected || !target.getClientRects().length) return;
    target.focus({preventScroll:true});
    if (selection && selection[0] !== null && selection[1] !== null &&
        (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement))
      target.setSelectionRange(...selection);
    restoreText?.();
    restoreRange?.();
    for (const { node, top, left } of scroll) node.scrollTo(left, top);
  };
}

export function openPalette(app: App, ctx: Context, commands: PaletteCommand[], density: Density, linkIssue?: string): void {
  const modal = new Modal(app);
  const doc = modal.containerEl.ownerDocument;
  doc.querySelector('.mi-palette-exit')?.remove();
  modal.containerEl.classList.add('mi-palette');
  openWithMotion(modal.modalEl);
  modal.scope.register([], 'Escape', event => {
    if (!event.isComposing && event.keyCode !== 229) modal.close();
    return false;
  });
  modal.setTitle(linkIssue ? '연결할 Step 찾기' : '찾기 · 이동 · 명령');
  const root = modal.contentEl.createDiv({ cls: 'mi-root mi-overlay-root', attr: { 'data-density': density } });
  root.innerHTML = `<div class="pal"><input type="search" aria-label="찾기" placeholder="${linkIssue ? 'Step 코드·PPID·설비 찾기' : '노트 제목·내용, 이슈(T-), Step, 명령 찾기'}" aria-controls="mi-palette-list"><div class="pl" id="mi-palette-list" role="listbox"></div><div class="pfoot"><span><kbd>↑↓</kbd> 이동</span><span><kbd>Enter</kbd> ${linkIssue ? '연결' : '실행·열기'}</span><span><kbd>Esc</kbd> 닫기</span></div></div>`;
  const input = root.querySelector('input')!;
  const list = root.querySelector<HTMLElement>('.pl')!;
  const restoreFocus = rememberFocus(modal.containerEl.ownerDocument.activeElement as HTMLElement | null);
  let restore = true;
  let generation = 0;
  let failed = false;
  const pages = new Map<Entry['group'], PalettePage<Entry>>();
  const win = doc.defaultView!;
  let bodies: Awaited<ReturnType<typeof loadPaletteBodies>> | undefined;
  let bodyGeneration = 0;
  let frame = 0;
  let selected: Entry | undefined;
  let loading = true;
  let active = 0;
  let current: Entry[] = [];
  let alive = true;
  const unsubscribe = ctx.data.subscribe(path=>{
    if (!alive) return;
    if (!path || path.startsWith('MI/제품/') || path.endsWith('.steps.tsv')) loadIndex();
    if (linkIssue) return;
    const issuesChanged = !path || path.startsWith('MI/이슈/');
    const notesChanged = !path || path.startsWith('MI/노트/') || noteEntries.length!==ctx.data.notes.size ||
      (/\.md$/i.test(path) && noteEntries.some(entry=>entry.path===path));
    if (issuesChanged) indexIssues();
    if (notesChanged) {
      indexNotes();
      loadBodies();
    }
    if (issuesChanged || notesChanged) draw(true);
  });
  const stopIcons = watchNoteIcons(list, ctx.data);
  modal.onClose = () => {
    stopIcons();
    alive = false;
    win.cancelAnimationFrame(frame);
    unsubscribe();
    // Obsidian owns the modal scope and detaches its container on close.
    // Leave only an inert visual layer, outside the host's modal selectors.
    const exit = doc.createElement('div');
    exit.className = 'mi-palette-exit';
    exit.inert = true;
    exit.append(...modal.containerEl.children);
    doc.body.append(exit);
    closeWithMotion(modal.modalEl, () => exit.remove());
    if (restore) queueMicrotask(restoreFocus);
  };
  const issueEntries: Entry[] = [];
  const noteEntries: Entry[] = [];
  function indexIssues() {
    pages.delete('이슈');
    issueEntries.length = 0;
    for (const issue of ctx.data.issues.values()) issueEntries.push({ key: issue.id, group: '이슈', glyph: 'diamond',
      title: `${issue.id} ${issue.title}`, hint: issue.requester,
      haystack: norm(`${issue.id} ${issue.title} ${issue.requester}`), run: () => ctx.open('inspector', issue.id) });
  }
  function indexNotes() {
    win.cancelAnimationFrame(frame);
    frame = 0;
    pages.delete('노트');
    noteEntries.length = 0;
    for (const note of ctx.data.notes.values()) noteEntries.push({ key: note.id, group: '노트', glyph: 'file', path: note.path,
      title: note.title, hint: note.id + ' · ' + logicalPath(note.path).replace(/^MI\/노트\//,''),
      haystack: norm(`${note.id} ${note.title} ${logicalPath(note.path)} ${note.path}`), run: () => ctx.open('note', note.id) });
  }
  if (!linkIssue) { indexIssues(); indexNotes(); }
  const commandEntries: Entry[] = commands.map(command => ({ key: command.id, group: '명령', glyph: command.glyph,
    title: `MI: ${command.title}`, hint: command.hint ?? '', haystack: norm(`MI: ${command.title}`), run: command.run }));
  let stepEntries: Entry[] = [];

  function loadBodies() {
    const token = ++bodyGeneration;
    bodies = undefined;
    void loadPaletteBodies(ctx.data).then(index=>{
      if (!alive || token!==bodyGeneration) return;
      bodies = index;
      if (input.value.trim()) draw(true);
    });
  }
  function reset() {
    win.cancelAnimationFrame(frame);
    frame = 0;
    pages.clear();
    selected = undefined;
    active = 0;
    list.scrollTop = 0;
    draw();
  }
  function draw(preserve = false) {
    const scroll = list.scrollTop;
    const query = input.value.trim();
    function add(entries:Entry[], limit:number) {
      if (!entries.length || pages.has(entries[0].group)) return;
      pages.set(entries[0].group,new PalettePage(entries,query,limit));
    }
    if (linkIssue || query) {
      add(stepEntries,linkIssue ? 30 : 6);
      if (!linkIssue) {
        add(noteEntries,8);
        add(issueEntries,6);
        add(commandEntries,8);
      }
      current = orderedGroups([...pages.values()]).flatMap(page=>{
        const {group} = page;
        if (group!=='노트') page.advance();
        else if (!frame && page.advance(bodies,performance.now()+6)) {
          frame = win.requestAnimationFrame(()=>{ frame = 0; draw(true); });
        }
        const {items:rows,more} = groupPage(page.rows,page.visible);
        if (more) rows.push({
          key:'more:'+group, group, glyph:'plus', title:group+' 더 보기', hint:'', haystack:'',
          run:()=>{}, expand:()=>{ page.visible += page.limit; }
        });
        return rows;
      });
    } else {
      const entries = new Map([...issueEntries, ...stepEntries, ...noteEntries].map(entry => [entry.key, entry]));
      const latest = (recent.get(ctx.data) ?? []).flatMap(key => entries.get(key) ?? []);
      current = [...commandEntries.slice(0, 7), ...latest];
    }
    if (failed) current.push({ key:'retry', group:'Step', glyph:'search', title:'색인을 읽지 못했습니다. 다시 시도하세요.',
      hint:'재시도', haystack:'', run: () => {}, expand: loadIndex });
    if (preserve) {
      const previous = selected;
      active = previous ? current.findIndex(e=>e.group===previous.group && e.key===previous.key) : 0;
    }
    active = Math.max(0, Math.min(active, current.length - 1));
    let group = '';
    list.innerHTML = current.map((entry, index) => {
      const label = group === entry.group ? '' : `<div class="pg">${entry.group}</div>`;
      group = entry.group;
      return `${label}<button type="button" class="pi${index === active ? ' on' : ''}" role="option" id="mi-palette-${index}" aria-selected="${index === active}" data-result="${index}">${entry.group === '노트' && !entry.expand ? noteGlyph(entry.key) : icon(entry.glyph)}<span class="tt">${esc(entry.title)}</span><span class="k meta">${entry.hit ? snippet(entry.hit) : esc(entry.hint)}</span></button>`;
    }).join('') + (!linkIssue && query && (!bodies || frame) ? '<div class="empty" role="status">노트 내용을 읽는 중입니다.</div>' :
      loading ? '<div class="empty" role="status">색인을 만드는 중입니다.</div>' :
      current.length ? '' : '<div class="empty" role="status">결과가 없습니다. 검색어를 줄여 보세요.</div>');
    if (current.length) input.setAttribute('aria-activedescendant', `mi-palette-${active}`);
    else input.removeAttribute('aria-activedescendant');
    drawIcons(list);
    drawNoteIcons(list, ctx.data);
    if (preserve) list.scrollTop = scroll;
    else list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  }

  function choose(index: number) {
    const entry = current[index];
    if (!entry) return;
    if (entry.expand) {
      active = index;
      entry.expand();
      input.focus({preventScroll:true});
      draw();
      selected = current[active];
      return;
    }
    restore = false;
    if (entry.group !== '명령') recent.set(ctx.data, [entry.key, ...(recent.get(ctx.data) ?? []).filter(key => key !== entry.key)].slice(0, 5));
    modal.close();
    entry.run();
  }

  input.addEventListener('input', reset);
  input.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) {event.stopPropagation(); return;}
    if (event.key === 'Escape') { event.preventDefault(); modal.close(); return; }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      active += event.key === 'ArrowDown' ? 1 : -1;
      draw();
      selected = current[active];
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(active);
    }
  });
  list.addEventListener('click', event => {
    const result = (event.target as HTMLElement).closest<HTMLElement>('[data-result]');
    if (result) choose(Number(result.dataset.result));
  });
  draw();
  modal.open();
  input.focus();
  if (!linkIssue) loadBodies();
  loadIndex();
  function loadIndex() {
    const token = ++generation;
    failed = false;
    loading = true;
    stepEntries = [];
    pages.delete('Step');
    draw(true);
    void getStepIndex(ctx.data).then(steps => {
    if (!alive || token !== generation) return;
    stepEntries = steps.map(step => ({ key: step.step, group: 'Step', glyph: 'box', title: step.title, hint: step.hint,
      haystack: step.haystack, run: () => {
        if (linkIssue) {
          void ctx.patchIssue(linkIssue, { step: step.step }).then(() => ctx.refresh()).catch(error => {
            ctx.notify(error instanceof Error ? error.message : 'Step을 연결하지 못했어요. 이슈를 다시 여세요.');
          });
        } else {
          ctx.open('plan', step.plan);
          ctx.select({ plan: step.plan, step: step.step });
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
