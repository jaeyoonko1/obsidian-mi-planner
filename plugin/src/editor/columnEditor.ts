// Adapted from MI_Planner f04aa8c, web/js/note-columns.js:69-664.
import { reportFolder } from '../core/weekReport';
import { mountWeekNote } from './weekNote';
import { draftNoteId } from '../data/drafts';
import { createIssuePage } from '../actions';
import { separateFrontmatter } from '../core/markdown/serialize';
import { miNotice } from '../ui/notice';
import { collapseAt, fieldBounds, focusedRow, selectField } from './selection';
import type { Grid } from './excel/bridge.js';
import { readyForFirstInput } from './newNoteFocus';
import { lineEditors, registerFindEditor, stale, type FindEditor } from './findDocuments';
import { columnText } from '../core/markdown/columnLayout';
import { Menu, Scope, type App } from 'obsidian';
import { command, showMenu } from '../ui/menu';
import type { Context } from '../contract';
import { conflictFeedback, editorFailure } from './conflictNotice';
import { closedSave, closingSave, type EditorData } from './save';
import { MAX_COLUMNS, MAX_ROWS, rowsOf } from '../core/markdown/columns';
import { addRowBelow, deleteColumn, insertColumn, mergeTarget, moveLine, rowIndexOf,
  widthsAfterDelete, widthsAfterInsert, type Layout } from '../core/markdown/columnLayout';
import { columnLine, flushEditor, mountEditor } from './LineEditor';
import { createNoteToc } from './noteToc';
import { bindEditorScope, bodyShortcut, routePaletteKey } from './keys';
import { boundaryError, ColumnSession, type Frame } from './columnSession';
import { button, confirmPanel, divider, slider, toolbar, tools } from './columnTools';

interface Cell {
  id: number;
  node: HTMLElement;
  surface: HTMLElement;
  ribbon: HTMLElement;
  refresh(): void;
  close(): void;
}

const flushes = new WeakMap<HTMLElement, () => Promise<boolean>>();
export function flushColumnEditor(host: HTMLElement): Promise<boolean> {
  return flushes.get(host)?.() ?? flushEditor(host);
}

const table = '[data-excel-slot], table, [role="grid"], [data-excel-id], .mi-excel, textarea, input';
let helpNumber = 0;

export async function mountColumnEditor(host: HTMLElement, ctx: Context, path: string, ref?:string): Promise<() => void> {
  const noteId = ref ?? ctx.data.noteIdAt?.(path) ?? [...ctx.data.notes.values()].find(note=>note.path===path)?.id;
  await closedSave(ctx.data, noteId ?? path);
  let original;
  do {
    if (noteId) path = ctx.data.notes.get(noteId)?.path ?? path;
    original = await ctx.data.read(path);
  } while (noteId && ctx.data.notes.has(noteId) && ctx.data.notes.get(noteId)?.path !== path);
  const actualId = original && draftNoteId(original);
  if (noteId && (ctx.data.notes.get(noteId)?.path !== path || actualId && actualId !== noteId))
    throw Error('노트가 이동했어요. 다시 여세요.');
  if (original === null) return mountEditor(host, ctx, path);
  const doc = host.ownerDocument;
  const win = doc.defaultView!;
  const abort = new AbortController();
  const bind = { signal: abort.signal };
  const capture = { ...bind, capture: true };
  const mode = host.parentElement?.querySelector('.seg:has([data-editor="raw"])');
  const root = doc.createElement('div');
  root.className = 'col-root';
  root.innerHTML = toolbar('column-help-' + ++helpNumber);
  host.replaceChildren(root);
  const stack = root.querySelector<HTMLElement>('.col-stack')!;
  const toc = path.startsWith('MI/노트/') ? createNoteToc(stack, ctx, abort.signal) : undefined;
  const bar = root.querySelector<HTMLElement>('.col-bar')!;
  const help = root.querySelector<HTMLElement>('.col-help')!;
  const status = bar.querySelector<HTMLElement>('[role=status]')!;
  const toast = root.querySelector<HTMLElement>('.col-toast')!;
  const action = (id: string) => bar.querySelector<HTMLButtonElement>('[data-column-action="' + id + '"]')!;
  const retry = action('retry');
  const conflict = doc.createElement('div');
  conflict.className = 'mi-editor le-conflict-dock';
  conflict.hidden = true;
  conflict.innerHTML = '<div class="le-conflict"><span>저장 안 됨</span>' +
    '<button type="button" class="btn" data-conflict-versions>비교</button>' +
    '<button type="button" class="btn" data-column-action="mine">내 글로 저장</button>' +
    '<button type="button" class="btn" data-column-action="outside">바깥 글 쓰기</button>' +
    '<button type="button" class="btn" data-column-action="both">둘 다 남기기</button></div>' +
    '<div class="le-compare"><section><h3>내 편집</h3><pre></pre></section><section><h3>바깥 변경</h3><pre></pre></section></div>';
  // The outline shares a row with the note, so the comparison goes above both.
  (stack.closest('.mi-toc-layout') ?? stack).before(conflict);
  const session = new ColumnSession(ctx.data, path, original, message);
  const shape = () => rowsOf(session.frame.columns.separators);
  const active = () => session.frame.focus;
  const shapeKey = () => JSON.stringify([session.frame.ids, session.frame.layout, session.frame.columns.separators]);
  const closed = () => abort.signal.aborted;
  const cells: Cell[] = [];
  let raw = false;
  let busy = false;
  let replays = 0;
  let composing = false;
  let changed = false;
  let panel: HTMLElement | null = null;
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let syncTimer: ReturnType<typeof setTimeout> | undefined;

  const saveCopy = doc.createElement('button');
  saveCopy.type = 'button';
  saveCopy.className = 'btn';
  saveCopy.textContent = '새 노트로 저장';
  conflict.querySelector('.le-conflict')!.append(saveCopy);
  conflict.querySelector<HTMLElement>('[data-conflict-versions]')!.onclick = () => root.scrollIntoView();
  const missing = () => session.conflict && session.outside === null;
  async function restore(text:string) {
    const title = '복구한 노트 ' + Date.now();
    return createIssuePage(ctx,title,'','',undefined,separateFrontmatter(text).body);
  }
  saveCopy.onclick = () => void run(async()=>{
    if (!missing() || session.isCopied) return;
    stack.inert = true;
    try {
      await flush();
      const text = session.text;
      const note = await restore(text);
      if (session.text !== text) throw Error('초안이 바뀌었어요. 새 노트와 비교하세요.');
      session.copied();
      conflict.hidden = true;
      status.textContent = '새 노트에 저장했어요.';
      await ctx.open('note',note.id);
    } finally { stack.inert = session.isCopied; }
  },true);

  function message(text: string) {
    if (closed()) return;
    conflict.hidden = !session.failed;
    if (!conflict.hidden) {
      // The notice stays in sight below the ribbon while a long note scrolls.
      conflict.style.setProperty('--mi-conflict-top',(root.querySelector<HTMLElement>(':scope > .mi-ribbon')?.offsetHeight ?? 0) + 'px');
      saveCopy.hidden = !missing();
      for (const button of conflict.querySelectorAll<HTMLButtonElement>('[data-column-action]')) button.hidden = missing();
      const versions = conflict.querySelectorAll('pre');
      versions[0].textContent = session.text;
      versions[1].textContent = session.outside ?? '파일이 없어요.';
    }
    status.textContent = missing() ? '노트가 없어졌어요. 초안을 새 노트로 저장하세요.' : session.conflict ? '다른 곳에서 바뀌었어요. 두 글을 비교하세요.' :
      session.layoutFailed ? '배치를 저장하지 못했어요. 다시 저장하세요.' : text;
    retry.hidden = missing() || !session.failed && !session.layoutFailed;
    retry.textContent = session.conflict ? '초안 복사 후 최신 본문 열기' : '다시 저장';
  }

  async function flush() {
    await session.drain();
    const saveAll = async () => session.settled((await Promise.all(cells.map(cell => flushEditor(cell.surface)))).every(Boolean));
    // A superseded child save can report failure after its parent has already reconciled.
    const ok = await saveAll() || !session.failed && await saveAll();
    if (!ok) {
      message('본문을 저장하지 못했어요. 다시 저장하세요.');
      retry.hidden = missing();
    }
    return ok;
  }
  flushes.set(host, async () => {
    let pending;
    do {
      pending = work;
      await pending;
      if (closed() || composing || !await flush()) return false;
    } while (work !== pending);
    return true;
  });

  function focus(index: number, last = false) {
    const cell = cells[index];
    if (!cell || raw || closed()) return;
    activate(index);
    const editor = cell.surface.querySelector<HTMLElement>('.le')!;
    const start = editor.querySelector<HTMLButtonElement>('[data-editor=first]');
    if (start && !editor.querySelector('.le-t')) {
      if (!session.frame.columns.parts[index].trim()) start.click();
      else start.focus();
      return;
    }
    editor.focus({ preventScroll: true });
    const lines = editor.querySelectorAll('.le-t');
    const line = lines[last ? lines.length - 1 : 0];
    if (line) {
      collapseAt(line,last);
      line.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }

  function activate(index: number) {
    if (!cells[index]) return;
    const ribbon = cells[index].ribbon;
    if (root.firstElementChild !== ribbon) {
      root.querySelector(':scope > .mi-ribbon')?.remove();
      root.prepend(ribbon);
    }
    ribbon.hidden = raw;
    session.frame.focus = index;
    const rows = shape();
    action('right').disabled = rows[rowIndexOf(rows, index)].length >= MAX_COLUMNS;
    action('row').disabled = rows.length >= MAX_ROWS;
    cells.forEach((cell, i) => cell.node.toggleAttribute('data-current', i === index));
  }

  function cellIndex(node: Element | null) {
    return cells.findIndex(cell => cell.node === node?.closest('.col-cell'));
  }

  async function makeCell(id: number): Promise<Cell> {
    const node = doc.createElement('section');
    node.className = 'col-cell';
    node.innerHTML = '<div class="col-head" role="toolbar"></div><div class="col-surface"></div>';
    const surface = node.querySelector<HTMLElement>('.col-surface')!;
    let alive = true;
    const key = (name: string) => id && name === 'editor-fold:' + session.path ? name + ':column:' + (id + 1) : name;
    const listeners = new Set<(changed: string) => void>();
    const data: EditorData = {
      ...ctx.data,
      drafts: undefined,
      afterHistory(edit) {
        if (!replays) return false;
        // Keep the edit between the two history commands that surrounded it,
        // and every later key behind it until it has been applied.
        replays++;
        work = work.then(() => {
          if (!alive || session.failed) {
            ctx.notify('편집 위치가 바뀌어 입력하지 못했어요. 노트를 확인하고 다시 입력하세요.');
            return;
          }
          edit();
        }).catch(error => {
          console.error('MI Planner could not apply input after undo.',error);
          ctx.notify('되돌린 뒤 입력하지 못했어요. 본문을 확인하고 다시 입력하세요.');
        }).finally(()=>{ replays--; });
        return true;
      },
      columnText: () => session.text,
      columnPath: () => session.path,
      columnInput: (draft,state) => {
        if (!alive) return;
        session.input(id,draft,state);
        if (session.failed) message('');
      },
      read: async file => file === session.path || file === path ? session.frame.columns.parts[session.frame.ids.indexOf(id)] ?? null : ctx.data.read(file),
      commit: (label, writes, replay) => alive ? session.commit(id, label, writes,
        typeof replay === 'string' ? replay : undefined, typeof replay === 'object' ? replay : undefined)
        : Promise.reject(new Error('편집기를 닫았어요.')),
      state: (name, fallback) => ctx.data.state(key(name), fallback),
      remember: (name, value) => ctx.data.remember(key(name), value),
      subscribe: listener => {
        listeners.add(listener);
        let source = session.path;
        const stop = ctx.data.subscribe(file => {
          if (source !== session.path) {
            source = session.path;
            listener('');
          } else if (file !== source) listener(file);
        });
        return () => { listeners.delete(listener); stop(); };
      },
      undo: () => history(true), redo: () => history(false),
    };
    const dispose = await mountEditor(surface, { ...ctx, data }, session.path, ctx, toc, undefined, menu => {
      menu.addSeparator();
      columnMenu(menu, node);
    });
    const ribbon = surface.querySelector<HTMLElement>('.mi-ribbon')!;
    ribbon.remove();
    // Only the parent owns the mode switch, raw source and native-editor button.
    surface.querySelector('.raw')?.classList.remove('raw');
    surface.querySelector('.le-source-actions')?.remove();
    return { id, node, surface, ribbon, refresh() { for (const listener of listeners) listener(session.path); },
      close() { alive = false; dispose(); node.remove(); } };
  }

  function paintRow(row: number, widths: number[]) {
    const grid = stack.children[row] as HTMLElement;
    grid.style.gridTemplateColumns = widths.map(width => 'minmax(0,' + width + 'fr)').join(' var(--mi-px-12) ');
    grid.querySelectorAll<HTMLButtonElement>('.col-divider').forEach((el, i) => slider(el, widths, i));
    grid.querySelectorAll<HTMLElement>('.col-size').forEach((el, i) => { el.textContent = widths[i] + '%'; });
  }

  function paint(layout: Layout) {
    const span = Math.max(...layout.rows.map(row => row.length));
    root.dataset.mode = layout.mode;
    root.dataset.columns = String(cells.length);
    stack.style.setProperty('--mi-column-count', String(span));
    for (const id of ['fit', 'scroll']) {
      const el = action(id);
      el.hidden = span === 1;
      el.classList.toggle('on', layout.mode === id);
      el.setAttribute('aria-pressed', String(layout.mode === id));
    }
    layout.rows.forEach((widths, row) => paintRow(row, widths));
  }

  async function arrange() {
    panel?.remove();
    panel = null;
    const { ids, layout } = session.frame;
    const old = new Map(cells.map(cell => [cell.id, cell]));
    for (const cell of cells) if (!ids.includes(cell.id)) cell.close();
    const next = await Promise.all(ids.map(id => old.get(id) ?? makeCell(id)));
    if (closed()) { for (const cell of next) cell.close(); return; }
    cells.splice(0, cells.length, ...next);
    const rows = shape();
    stack.replaceChildren(...rows.map((indexes, row) => {
      const grid = doc.createElement('div');
      grid.className = 'col-grid';
      indexes.forEach((index, pos) => {
        const cell = cells[index];
        const name = indexes.length > 1 ? (pos + 1) + '단' : rows.length > 1 ? (row + 1) + '행' : '본문';
        const head = cell.node.querySelector<HTMLElement>('.col-head')!;
        head.setAttribute('aria-label', name + ' 도구');
        head.innerHTML = '<b>' + name + ' · <span class="col-size"></span></b>' + tools(indexes.length, rows.length);
        cell.surface.querySelector('.le-name')!.textContent = cells.length === 1 ? 'MI 편집기' :
          '본문 ' + (row + 1) + '행 ' + (pos + 1) + '단';
        if (pos) {
          const label = (rows.length > 1 ? (row + 1) + '행 ' : '') + pos + '단과 ' + (pos + 1) + '단 너비 조절';
          grid.append(divider(grid, label, pos - 1, () => session.frame.layout.rows[row],
            widths => paintRow(row, widths), widths => resize(row, widths)));
        }
        grid.append(cell.node);
      });
      return grid;
    }));
    for (const cell of cells) if (old.has(cell.id)) cell.refresh();
    paint(layout);
    activate(active());
    toc?.refresh();
    await Promise.resolve();
  }

  let work = Promise.resolve();
  function run(job: () => Promise<void>, skipFlush = false, drainOnClose = false) {
    work = work.then(() => execute(job, skipFlush, drainOnClose));
    return work;
  }
  async function execute(job: () => Promise<void>, skipFlush: boolean, drainOnClose: boolean) {
    if ((!drainOnClose && closed()) || composing) return;
    busy = true;
    try {
      if (!skipFlush && !await flush()) return;
      if (drainOnClose || !closed()) await job();
    } catch (error) {
      const reason = error instanceof Error ? error.message : '단 변경을 저장하지 못했어요. 다시 시도하세요.';
      if (closed() && drainOnClose) ctx.notify(reason);
      else message(reason);
    } finally {
      busy = false;
      if (changed && !closed()) scheduleSync();
    }
  }

  async function arrangeAndFocus(index: number) {
    const here = doc.activeElement;
    // The pane around the editor takes the focus when the focused cell leaves the page.
    const owned = root.contains(here) || !!here?.contains(root);
    await arrange();
    if (owned && (doc.activeElement?.contains(root) || doc.activeElement === here)) focus(index);
  }

  async function update(next: Frame, label: string, layoutOnly = false) {
    await session.apply(next, label);
    toast.hidden = true;
    if (layoutOnly) paint(next.layout);
    else await arrangeAndFocus(next.focus);
    await session.persist();
  }

  function resize(row: number, widths: number[]) {
    void run(async () => {
      const current = session.frame;
      const rows = [...current.layout.rows];
      if (rows[row].every((width, i) => width === widths[i])) return;
      rows[row] = widths;
      await update({ ...current, layout: { ...current.layout, rows } }, '단 너비 조절', true);
    });
  }

  async function history(undo: boolean, expected?: Frame) {
    if (closed()) return;
    replays++;
    const settled = ctx.data.drafts?.pendingField(session.path);
    await run(async () => {
      toast.hidden = true;
      const previous = session.frame;
      if (expected && (previous !== expected || closed() || raw || !root.getClientRects().length)) {
        ctx.notify('보고가 바뀌었어요. 최근 편집을 확인하세요.');
        return;
      }
      if (!await session.replay(undo)) {
        message(undo ? '되돌릴 변경이 없어요.' : '다시 실행할 변경이 없어요.');
        return;
      }
      const current = session.frame;
      if (previous.ids === current.ids && previous.layout === current.layout) {
        // A content edit preserves column identity. Reparenting the editable
        // here would move a newly placed caret to the first heading.
        cells.forEach((cell, index) => {
          if (previous.columns.parts[index] !== current.columns.parts[index]) cell.refresh();
        });
        const focused = cellIndex(doc.activeElement);
        activate(focused >= 0 ? focused : active());
      } else if (!closed()) {
        await arrangeAndFocus(active());
      }
      await session.persist();
      if (!session.layoutFailed) message('');
    },false,true).finally(() => { replays--; settled?.(); });
  }

  function closePanel(restore = false) {
    panel?.remove();
    panel = null;
    if (restore) focus(active());
  }

  async function structure(kind: string, index: number) {
    const current = session.frame;
    const { columns, layout } = current;
    const rows = shape();
    const row = rowIndexOf(rows, index);
    const indexes = rows[row];
    const pos = indexes.indexOf(index);
    const ids = [...current.ids];
    const widths = [...layout.rows];
    const whole = indexes.length === 1;
    const drop = panel?.querySelector('[data-column-action=drop]')?.getAttribute('aria-pressed') === 'true';
    closePanel();
    if (kind === 'remove' || kind === 'confirm') {
      if (ids.length === 1) return message('마지막 단은 삭제할 수 없어요.');
      if (kind === 'remove' && columns.parts[index].trim()) {
        cells[index].node.insertAdjacentHTML('afterbegin', confirmPanel(whole, mergeTarget(columns.separators, index) < index));
        panel = cells[index].node.querySelector('.col-confirm')!;
        panel.querySelector('button')!.focus();
        return;
      }
      const result = deleteColumn(columns, index, drop ? 'drop' : 'merge');
      if (!result) return message(boundaryError);
      ids.splice(index, 1);
      if (whole) widths.splice(row, 1);
      else widths[row] = widthsAfterDelete(widths[row], pos);
      const target = result.target < 0 ? Math.min(index, ids.length - 1) : result.target - Number(result.target > index);
      const label = (whole ? '행' : '단') + '을 삭제했어요.' + (result.merged !== null ? ' 내용을 합쳤어요.' : '');
      await update({ columns: result, layout: { ...layout, rows: widths }, ids, focus: target }, label);
      toast.innerHTML = label + button('undo', '되돌리기');
      toast.hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { toast.hidden = true; }, 5000);
      return;
    }
    const below = kind === 'row';
    if (below && rows.length >= MAX_ROWS) return message('행은 6개까지 둘 수 있어요.');
    if (!below && indexes.length >= MAX_COLUMNS) return message('한 행에는 단을 4개까지 둘 수 있어요.');
    const side = kind === 'left' ? 'left' : 'right';
    const result = below ? addRowBelow(columns, row) : insertColumn(columns, index, side);
    if (!result) return message(boundaryError);
    const at = below ? indexes[indexes.length - 1] + 1 : index + Number(side === 'right');
    if (below) widths.splice(row + 1, 0, [100]);
    else widths[row] = widthsAfterInsert(widths[row], pos, side);
    ids.splice(at, 0, session.nextId());
    const label = below ? '아래에 새 행을 추가했어요.' : '단을 추가했어요.';
    await update({ columns: result, layout: { ...layout, rows: widths }, ids, focus: at }, label);
    if (!session.layoutFailed) message(label + ' Ctrl+Z로 되돌리기');
  }

  function move(from: number, row: Element, to: number, before?: Element) {
    const source = cells[from], target = cells[to];
    void run(async () => {
      if (cells[from] !== source || cells[to] !== target || !source || !target ||
          !source.node.contains(row) || before && !target.node.contains(before))
        return message('줄 위치가 바뀌었어요. 다시 옮기세요.');
      const line = columnLine(source.surface,row);
      if (line === undefined) return;
      const gap = columnLine(target.surface,before);
      if (gap === undefined) return;
      const frame = session.frame;
      const columns = moveLine(frame.columns, from, line, to, before ? gap : undefined);
      if (!columns) return message('옮길 줄과 대상 단의 구분선을 확인하세요.');
      await update({ ...frame, columns, focus: to }, '단 사이 줄 이동');
      if (before === undefined && (root.contains(doc.activeElement) || doc.activeElement?.contains(root))) focus(to, true);
    });
  }

  // In a short note the space below the last line belongs to the scroll surface.
  function dropInSpace(event: DragEvent) {
    if (raw || busy || composing || event.target !== host || !event.dataTransfer?.types.includes('Files')) return;
    const cell = cells[active()];
    const editor = cell?.surface.querySelector<HTMLElement>('.le');
    if (!editor || event.clientY < editor.getBoundingClientRect().bottom) return;
    const accepted = !editor.dispatchEvent(new win.DragEvent(event.type,{
      bubbles:true,cancelable:true,dataTransfer:event.dataTransfer,clientX:event.clientX,clientY:event.clientY,
    }));
    if (accepted) { event.preventDefault(); event.stopPropagation(); }
  }
  host.addEventListener('dragover',dropInSpace,bind);
  host.addEventListener('drop',dropInSpace,bind);

  function setMode(source: boolean) {
    raw = source;
    for (const el of mode?.querySelectorAll<HTMLElement>('[data-editor]') ?? []) {
      const selected = (el.dataset.editor === 'raw') === source;
      el.classList.toggle('on', selected);
      el.setAttribute('aria-pressed', String(selected));
    }
    root.querySelector('.col-raw')?.remove();
    stack.hidden = bar.hidden = source;
    if (cells[active()]) cells[active()].ribbon.hidden = source;
    help.hidden = true;
    action('help').setAttribute('aria-expanded', 'false');
    toast.hidden = true;
    closePanel();
    if (source) {
      const native = doc.createElement('div');
      native.className = 'col-raw';
      native.innerHTML = '<div class="le-source-actions">' + button('native', '원문 편집기로 열기') + '</div><pre class="raw"></pre>';
      native.querySelector('pre')!.textContent = session.text;
      root.append(native);
    }
  }

  mode?.addEventListener('click', event => {
    const choice = (event.target as Element).closest<HTMLElement>('[data-editor]')?.dataset.editor;
    if (choice === 'raw' || choice === 'edit') void run(async () => setMode(choice === 'raw'));
  }, bind);

  function scheduleSync() {
    changed = true;
    clearTimeout(syncTimer);
    if (busy || composing || closed()) return;
    syncTimer = setTimeout(() => {
      changed = false;
      void run(async () => {
        // A notification for our own periodic save must not force another flush of newer typing.
        await session.drain();
        const actual = await session.readCurrent();
        if (composing) return;
        if (session.conflict && actual === session.text) {
          if (await session.refresh()) { for (const cell of cells) cell.refresh(); message(''); }
          return;
        }
        if (actual === session.savedText && !missing()) return;
        const editingExcel = root.querySelector<HTMLTextAreaElement>('.note-excel-field:focus');
        // Letters typed and deleted again leave undo steps, not text. Writing those would clash with the new file.
        if (!editingExcel && session.text !== session.savedText && !await flush()) return;
        const here = doc.activeElement;
        const owner = cellIndex(here);
        const selected = here?.closest('td,th');
        const excel = selected?.closest<Grid>('[data-excel-id]');
        const plain = selected?.closest<HTMLElement>('[data-excel-slot]');
        const field = here instanceof win.HTMLTextAreaElement ? here : undefined;
        const address = selected && {
          row: selected.getAttribute('data-excel-row'),
          col: selected.getAttribute('data-excel-column'),
          id: excel?.dataset.excelId,
          source: plain?.dataset.src,
          index: Array.from(plain?.querySelectorAll('td,th') ?? []).indexOf(selected),
          editing: field && (field.closest('[data-editing]') || field.matches('.note-excel-field'))
            ? fieldBounds(field) : undefined,
        };
        const before = shapeKey();
        let preview:string|undefined;
        const prepare = editingExcel && address ? (text:string) => {
          if (composing || doc.activeElement !== editingExcel || !excel?._prepareRefresh) return false;
          address.editing = fieldBounds(editingExcel);
          const result = excel._prepareRefresh(text);
          if (result.error) {
            message(result.error);
            ctx.notify(result.error);
            editingExcel.addEventListener('blur', scheduleSync, { once:true });
            return false;
          }
          preview = result.value;
          return true;
        } : undefined;
        if (!await session.refresh(false,undefined,prepare)) return;
        if (!raw && !selected && before === shapeKey()) {
          // Moving the cells would drop the caret of the pane that did not save.
          for (const cell of cells) cell.refresh();
          toc?.refresh();
          return;
        }
        const restore = owner >= 0 && (doc.activeElement === here || !!prepare && !!doc.activeElement?.contains(root));
        session.frame.focus = Math.max(0, Math.min(owner, session.frame.ids.length - 1));
        await arrange();
        if (closed()) return;
        if (raw) setMode(true);
        else if (restore && (doc.activeElement?.contains(root) || doc.activeElement === here)) {
          const node = cells[active()].node;
          const grids = [...root.querySelectorAll<HTMLElement>('[data-excel-id]')]
            .filter(el => el.dataset.excelId === address?.id);
          const grid = grids.length === 1 ? grids[0] : undefined;
          const matches = address?.source && [...node.querySelectorAll<HTMLElement>('[data-excel-slot]')]
            .filter(el=>el.dataset.src === address.source);
          const target = address && (grid ? [...grid.querySelectorAll<HTMLElement>('td[data-excel-row]')].find(el =>
            el.dataset.excelRow === address.row && el.dataset.excelColumn === address.col) :
            !address.id && matches && matches.length === 1 && matches[0].querySelectorAll('td,th')[address.index]?.querySelector('textarea'));
          if (target) {
            target.focus({ preventScroll: true });
            if (address?.editing) {
              target.dispatchEvent(new win.KeyboardEvent('keydown',{key:'F2',bubbles:true,cancelable:true}));
              const input = doc.activeElement;
              if (input instanceof win.HTMLTextAreaElement && (!grid || target.contains(input))) {
                if (preview !== undefined) {
                  input.value = preview;
                  input.dispatchEvent(new win.Event('input',{bubbles:true}));
                  preview = undefined;
                }
                selectField(input,...address.editing);
              }
            }
          } else if (address) ctx.notify('표가 바뀌었어요. 칸을 다시 선택하세요.');
          else focus(active());
        }
        if (preview !== undefined) {
          // The incoming table can be inside a folded section with no mounted cell.
          const fragment = doc.createDocumentFragment();
          fragment.createSpan({text:'편집하던 칸을 열 수 없어요. 입력한 글을 복사하세요.'});
          const copy = fragment.createEl('textarea',{attr:{readonly:'','aria-label':'복구할 칸의 글'}});
          copy.value = preview;
          copy.onclick = event=>event.stopPropagation();
          miNotice(fragment,0);
        }
      },true);
    }, 0);
  }

  let watched = path;
  const unsubscribe = ctx.data.subscribe(file => {
    const next = session.path;
    if (file === watched || watched.startsWith(file+'/') || next !== watched) {
      watched = next;
      scheduleSync();
    }
  });
  root.addEventListener('compositionstart', () => { composing = true; }, capture);
  const endComposition = () => { composing = false; if (changed) scheduleSync(); };
  root.addEventListener('compositionend', endComposition, capture);
  root.addEventListener('beforeinput', event => {
    if (composing && !event.isComposing && event.inputType==='insertText') endComposition();
  }, capture);
  root.addEventListener('focusin', event => {
    const index = cellIndex(event.target as Element);
    if (index >= 0) activate(index);
  }, bind);
  root.addEventListener('mousedown', event => {
    if ((event.target as Element).closest('.col-head button,.col-bar button')) event.preventDefault();
  }, bind);
  root.addEventListener('click', event => {
    const el = (event.target as Element).closest<HTMLButtonElement>('[data-column-action]');
    if (!el || el.disabled || composing) return;
    const id = el.dataset.columnAction!;
    const owner = cellIndex(el);
    const index = owner < 0 ? active() : owner;
    if (id === 'help') {
      help.hidden = !help.hidden;
      el.setAttribute('aria-expanded', String(!help.hidden));
    } else if (id === 'native') ctx.source(session.path);
    else if (id === 'undo') void history(true);
    else if (id === 'merge' || id === 'drop') {
      panel?.querySelectorAll<HTMLElement>('[aria-pressed]').forEach(choice => choice.setAttribute('aria-pressed', String(el === choice)));
    } else if (id === 'cancel') closePanel(true);
    else if (id === 'mine' || id === 'outside' || id === 'both') void run(async () => {
      stack.inert = true;
      try {
        await flush();
        const feedback = conflictFeedback(ctx,session.path,id);
        // The status line sits below the comparison, where a refused choice looks like nothing happened.
        await session.resolve(id,feedback.copy).catch(error=>{ ctx.notify(error instanceof Error ? error.message : '저장하지 못했어요. 다시 시도하세요.'); throw error; });
        feedback.done();
        for (const cell of cells.splice(0)) cell.close();
        await arrange();
        message('');
      } finally { stack.inert = false; }
    },true);
    else if (id === 'retry') void run(async () => {
      if (session.conflict) {
        await flush();
        const draft = session.text;
        await win.navigator.clipboard.writeText(draft);
        await flush();
        if (draft !== session.text) return message('초안이 바뀌었어요. 다시 복사하세요.');
        if (!await session.refresh(true)) return message('최신 본문을 찾지 못했어요. 파일을 확인하세요.');
        for (const cell of cells.splice(0)) cell.close();
        await arrange();
        message('초안을 복사하고 최신 본문을 열었어요.');
      } else if (await flush()) {
        await session.persist();
        message('저장됨');
      }
    }, true);
    else if (id === 'fit' || id === 'scroll') void run(async () => {
      const frame = session.frame;
      if (frame.layout.mode !== id) await update({ ...frame, layout: { ...frame.layout, mode: id } }, '단 배치 변경', true);
    });
    else void run(() => structure(id, index));
  }, bind);

  function columnMenu(menu: Menu, node: HTMLElement) {
    const blocked = busy || session.conflict;
    for (const button of node.querySelectorAll<HTMLButtonElement>('.col-head [data-column-action]')) {
      if (button.dataset.columnAction === 'remove') {
        command(menu, '단·행 변경 되돌리기', () => void history(true), { disabled: blocked || !session.undoable });
      }
      command(menu, button.getAttribute('aria-label')!, () => button.click(), { disabled: blocked || button.disabled });
    }
  }

  root.addEventListener('contextmenu', event => {
    const target = event.target as Element;
    if (event.defaultPrevented || composing || raw || target.closest(table)) return;
    const index = cellIndex(target);
    if (index < 0) return;
    event.preventDefault();
    event.stopPropagation();
    const menu = new Menu();
    columnMenu(menu, cells[index].node);
    showMenu(menu, cells[index].node, event);
  }, bind);

  // Native shortcuts can run before DOM keydown, including on the pane immediately after Escape.
  const pane = root.closest<HTMLElement>('.mi-root') ?? root;
  const paneHistory = (target: EventTarget | null) => target === pane && doc.activeElement === pane &&
    root.getClientRects().length && (replays || session.hasEdits) && !pane.querySelector('.toast.show button');
  const app = (win as Window & { app?: App }).app;
  if (app) {
    const scope = new Scope(app.scope);
    scope.register(null, null, event => {
      if (!composing && root.contains(doc.activeElement) && routePaletteKey(event, ctx)) return false;
      const shortcut = bodyShortcut(event);
      if (!shortcut || shortcut === 'palette' || event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
          composing || raw || !root.contains(doc.activeElement) && !paneHistory(event.target)) return;
      event.preventDefault();
      void history(shortcut === 'undo');
      return false;
    });
    bindEditorScope(app,scope,root,abort.signal,pane);
  }

  root.addEventListener('beforeinput', () => { toast.hidden = true; }, capture);
  // Capture before Obsidian consumes Alt+arrows and Mod+Z. Other panes and table cells own their keys.
  win.addEventListener('keydown', event => {
    const target = event.target as Element;
    if (raw || composing || event.isComposing || event.keyCode === 229 || target.closest(table)) return;
    const shortcut = bodyShortcut(event);
    if (!root.contains(target) && !(shortcut && shortcut !== 'palette' && paneHistory(target))) return;
    if (doc.querySelector('.menu.mi-overlay')) return;
    const ctrl = event.ctrlKey || event.metaKey;
    const index = active();
    const pressed = event.key;
    const structural: Record<string, string> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowDown: 'row', Delete: 'remove' };
    let task: (() => void) | undefined;
    if (pressed === 'Escape' && panel) task = () => closePanel(true);
    else if (!event.defaultPrevented && (shortcut === 'undo' || shortcut === 'redo')) task = () => void history(shortcut === 'undo');
    else if (event.altKey && event.shiftKey && !ctrl && structural[pressed]) {
      task = () => void run(() => structure(structural[pressed], index));
    } else if (event.altKey && (ctrl || cells.length > 1) && !event.shiftKey && (pressed === 'ArrowLeft' || pressed === 'ArrowRight')) {
      const to = index + (pressed === 'ArrowLeft' ? -1 : 1);
      task = () => {
        if (!cells[to]) return message('이 방향에는 단이 없어요.');
        if (!ctrl) return focus(to);
        const row = focusedRow(cells[index].node);
        if (row) move(index, row, to);
      };
    }
    if (task) {
      event.preventDefault();
      event.stopImmediatePropagation();
      task();
    }
  }, capture);

  const handle = doc.createElement('button');
  handle.type = 'button';
  handle.className = 'col-grip';
  handle.draggable = false;
  handle.title = '다른 단으로 줄 끌기';
  handle.setAttribute('aria-label', handle.title);
  handle.textContent = '⠿';
  let drag: { from: number; line: Element } | null = null;
  let hovered: Element | null = null;
  root.addEventListener('pointerover', event => {
    if (drag || cells.length < 2 || event.target === handle) return;
    const row = (event.target as Element).closest<HTMLElement>('.le-l');
    if (!row || !row.isConnected || row.closest('.mi-toc-block') || row.querySelector('.mi-toc-block')) {
      handle.remove();
      return;
    }
    const index = cellIndex(row);
    if (index < 0) return;
    hovered = row;
    const cell = cells[index].node;
    cell.append(handle);
    handle.style.top = (row.getBoundingClientRect().top - cell.getBoundingClientRect().top) + 'px';
  }, bind);
  handle.addEventListener('pointerdown', event => {
    if (!hovered?.isConnected || composing || event.button !== 0) return;
    event.preventDefault();
    drag = { from: cellIndex(hovered), line: hovered };
    handle.setPointerCapture(event.pointerId);
  }, bind);
  function finishDrag() {
    drag = null;
    handle.remove();
    for (const cell of cells) cell.node.removeAttribute('data-over');
  }
  handle.addEventListener('pointercancel', finishDrag, bind);
  handle.addEventListener('lostpointercapture', finishDrag, bind);
  for (const type of ['pointermove', 'pointerup'] as const) handle.addEventListener(type, event => {
    if (!drag) return;
    const target = doc.elementFromPoint(event.clientX, event.clientY);
    const to = cellIndex(target);
    const valid = to >= 0 && to !== drag.from;
    if (type === 'pointermove') {
      cells.forEach((cell, i) => cell.node.toggleAttribute('data-over', valid && i === to));
    } else {
      const row = target?.closest('.le-l');
      if (valid) move(drag.from, drag.line, to, row ?? undefined);
      finishDrag();
    }
  }, bind);
  win.addEventListener('beforeunload', event => {
    if (session.failed) { event.preventDefault(); event.returnValue = ''; }
  }, bind);
  await arrange();
  const child = (index: number) => lineEditors.get(cells[index]?.surface);
  const finder: FindEditor = {
    root, get path() { return session.path; }, flush: () => flushColumnEditor(host),
    text: () => columnText(session.prefix, { ...session.frame.columns,
      parts: cells.map((_,i)=>child(i)!.text()) }),
    async replace(before,after) {
      let applied = false;
      await run(async () => {
        if (finder.text() !== before || composing) throw Error(stale);
        await session.replace(before,after);
        applied = true;
        for (const cell of cells) cell.refresh();
        await Promise.resolve();
      });
      if (!applied) throw Error(status.textContent || stale);
    },
    reveal(hit) {
      if (raw) setMode(false);
      activate(hit.column);
      child(hit.column)?.reveal(hit);
    },
    range: (hit,active) => child(hit.column)?.range(hit,active) ?? null,
    bookmark() {
      const index = active(), restore = child(index)?.bookmark();
      return (changes,value) => {
        if (!changes) activate(index);
        restore?.(changes?.filter(h=>h.column===index),value);
      };
    },
  };
  registerFindEditor(ctx.data,finder,abort.signal);
  if (path.startsWith(reportFolder+'/')) mountWeekNote(ctx,finder,abort.signal,()=>{
    const expected = session.frame;
    return () => history(true,expected);
  });
  setMode(false);
  message('');
  scheduleSync();
  readyForFirstInput(host,path);
  return () => {
    abort.abort();
    unsubscribe();
    clearTimeout(syncTimer);
    clearTimeout(toastTimer);
    flushes.delete(host);
    root.querySelector<HTMLTextAreaElement>('[data-excel-slot] textarea:focus')?.blur();
    root.remove();
    // Keep adapters alive until pending images and debounced text have entered the parent queue.
    closingSave(ctx.data, session.noteId ?? path, work.then(flush).then(async ok=>{
      if (ok || session.isCopied) return;
      if (!missing() || !session.noteId) return editorFailure(ctx,session.path);
      // Obsidian can close the leaf before the create half of a folder rename arrives.
      const id = session.noteId;
      if (!ctx.data.notes.has(id)) await new Promise<void>(resolve=>{
        const finish = () => { clearTimeout(timer); stop(); resolve(); };
        const timer = setTimeout(finish,1000);
        const stop = ctx.data.subscribe(()=>{ if (ctx.data.notes.has(id)) finish(); });
      });
      if (ctx.data.notes.has(id) && await flush()) return;
      const text = session.text;
      const fragment = doc.createDocumentFragment();
      const body = fragment.createDiv();
      body.createSpan({text:'저장하지 못한 초안이에요.'});
      const copy = body.createEl('textarea',{attr:{readonly:'','aria-label':'복구할 초안'}});
      copy.value = text;
      copy.onclick = e=>e.stopPropagation();
      const button = body.createEl('button',{text:'새 노트로 저장',attr:{type:'button'}});
      const notice = miNotice(fragment,0);
      button.onclick = async e=>{
        e.stopPropagation();
        button.disabled = true;
        try {
          const note = await restore(text);
          session.copied();
          notice.hide();
          await ctx.open('note',note.id);
        } catch (error) {
          button.disabled = false;
          ctx.notify(error instanceof Error ? error.message : '저장하지 못했어요. 초안을 복사하세요.');
        }
      };
    }).finally(() => {
      session.close();
      for (const cell of cells) cell.close();
    }));
  };
}
