// Adapted from MI_Planner f04aa8c, web/js/note-columns.js:69-664.
import { readyForFirstInput } from './newNoteFocus';
import { pushScope } from '../util/keyScope';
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
import { flushEditor, mountEditor } from './LineEditor';
import { createNoteToc } from './noteToc';
import { routePaletteKey } from './keys';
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

function lineIndex(row: Element): number {
  if (row.parentElement?.matches('.le > [contenteditable=false]')) row = row.parentElement;
  let index = 0;
  for (let prev = row.previousElementSibling; prev; prev = prev.previousElementSibling) {
    index += 1 + Number(prev.querySelector(':scope > .fcnt')?.textContent || 0);
  }
  return index;
}

export async function mountColumnEditor(host: HTMLElement, ctx: Context, path: string): Promise<() => void> {
  await closedSave(ctx.data, path);
  const original = await ctx.data.read(path);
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
  conflict.className = 'mi-editor';
  conflict.hidden = true;
  conflict.innerHTML = '<div class="le-conflict"><span>저장 안 됨</span>' +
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

  function message(text: string) {
    if (closed()) return;
    conflict.hidden = !session.conflict && !session.failed;
    if (!conflict.hidden) {
      const versions = conflict.querySelectorAll('pre');
      versions[0].textContent = session.text;
      versions[1].textContent = session.outside ?? '파일이 없어요.';
    }
    status.textContent = session.conflict ? '다른 곳에서 바뀌었어요. 두 글을 비교하세요.' :
      session.layoutFailed ? '배치를 저장하지 못했어요. 다시 저장하세요.' : text;
    retry.hidden = !session.conflict && !session.failed && !session.layoutFailed;
    retry.textContent = session.conflict ? '초안 복사 후 최신 본문 열기' : '다시 저장';
  }

  async function flush() {
    await session.drain();
    const saveAll = () => Promise.all(cells.map(cell => flushEditor(cell.surface)));
    const saved = await saveAll();
    let ok = await session.settled(saved.every(Boolean));
    // A superseded child save can report failure after its parent has already reconciled.
    if (!ok && !session.failed && !session.conflict) {
      ok = await session.settled((await saveAll()).every(Boolean));
    }
    if (!ok) {
      message('본문을 저장하지 못했어요. 다시 저장하세요.');
      retry.hidden = false;
    }
    return ok;
  }
  flushes.set(host, async () => {
    await work;
    return !closed() && !composing && await flush();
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
      const range = doc.createRange();
      range.selectNodeContents(line);
      range.collapse(!last);
      doc.getSelection()?.removeAllRanges();
      doc.getSelection()?.addRange(range);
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
    const key = (name: string) => id && name === 'editor-fold:' + path ? name + ':column:' + (id + 1) : name;
    const listeners = new Set<(changed: string) => void>();
    const data: EditorData = {
      ...ctx.data,
      drafts: undefined,
      afterHistory(edit) {
        if (!replays) return false;
        // Keep the edit between the two history commands that surrounded it.
        work = work.then(() => {
          if (!alive || session.conflict || session.failed) {
            ctx.notify('편집 위치가 바뀌어 입력하지 못했어요. 노트를 확인하고 다시 입력하세요.');
            return;
          }
          edit();
        }).catch(error => {
          console.error('MI Planner could not apply input after undo.',error);
          ctx.notify('되돌린 뒤 입력하지 못했어요. 본문을 확인하고 다시 입력하세요.');
        });
        return true;
      },
      columnText: () => session.text,
      columnInput: (draft,state) => {
        if (!alive) return;
        session.input(id,draft,state);
        if (session.conflict || session.failed) message('');
      },
      read: async file => file === path ? session.frame.columns.parts[session.frame.ids.indexOf(id)] ?? null : ctx.data.read(file),
      commit: (label, writes, replay) => alive ? session.commit(id, label, writes,
        typeof replay === 'string' ? replay : undefined, typeof replay === 'object' ? replay : undefined)
        : Promise.reject(new Error('편집기를 닫았어요.')),
      state: (name, fallback) => ctx.data.state(key(name), fallback),
      remember: (name, value) => ctx.data.remember(key(name), value),
      subscribe: listener => {
        listeners.add(listener);
        const stop = ctx.data.subscribe(file => { if (file !== path) listener(file); });
        return () => { listeners.delete(listener); stop(); };
      },
      undo: () => history(true), redo: () => history(false),
    };
    const dispose = await mountEditor(surface, { ...ctx, data }, path, ctx, toc, undefined, menu => {
      menu.addSeparator();
      columnMenu(menu, node);
    });
    const ribbon = surface.querySelector<HTMLElement>('.mi-ribbon')!;
    ribbon.remove();
    // Only the parent owns the mode switch, raw source and native-editor button.
    surface.querySelector('.raw')?.classList.remove('raw');
    surface.querySelector('.le-source-actions')?.remove();
    return { id, node, surface, ribbon, refresh() { for (const listener of listeners) listener(path); },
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

  async function update(next: Frame, label: string, layoutOnly = false) {
    await session.apply(next, label);
    toast.hidden = true;
    if (layoutOnly) paint(next.layout);
    else {
      await arrange();
      focus(next.focus);
    }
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

  async function history(undo: boolean) {
    if (closed()) return;
    replays++;
    await run(async () => {
      toast.hidden = true;
      const previous = session.frame;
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
        await arrange();
        focus(active());
      }
      await session.persist();
      if (!session.layoutFailed) message('');
    },false,true).finally(() => { replays--; });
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

  function move(from: number, line: number, to: number, before?: number) {
    void run(async () => {
      const frame = session.frame;
      const columns = moveLine(frame.columns, from, line, to, before);
      if (!columns) return message('옮길 줄과 대상 단의 구분선을 확인하세요.');
      await update({ ...frame, columns, focus: to }, '단 사이 줄 이동');
      if (before === undefined) focus(to, true);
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
        if (await ctx.data.read(path)===session.savedText || composing || !await flush()) return;
        const here = doc.activeElement;
        const owner = cellIndex(here);
        const selected = here?.closest('td,th');
        const excel = selected?.closest<HTMLElement>('[data-excel-id]');
        const address = selected && {
          row: selected.getAttribute('data-excel-row'),
          col: selected.getAttribute('data-excel-column'),
          id: excel?.dataset.excelId,
          index: Array.from(cells[owner]?.node.querySelectorAll('td,th') ?? []).indexOf(selected),
        };
        const before = shapeKey();
        if (!await session.refresh()) return;
        if (!raw && !selected && before === shapeKey()) {
          // Moving the cells would drop the caret of the pane that did not save.
          for (const cell of cells) cell.refresh();
          toc?.refresh();
          return;
        }
        session.frame.focus = Math.max(0, Math.min(owner, session.frame.ids.length - 1));
        await arrange();
        if (raw) setMode(true);
        else if (owner >= 0) {
          const node = cells[active()].node;
          const grid = address?.id && [...node.querySelectorAll<HTMLElement>('[data-excel-id]')]
            .find(el => el.dataset.excelId === address.id);
          const target = address && (grid ? [...grid.querySelectorAll<HTMLElement>('td[data-excel-row]')].find(el =>
            el.dataset.excelRow === address.row && el.dataset.excelColumn === address.col) :
            !address.id && node.querySelectorAll<HTMLElement>('td,th')[address.index]?.querySelector('textarea'));
          if (target) target.focus({ preventScroll: true });
          else focus(active());
        }
      },true);
    }, 0);
  }

  const unsubscribe = ctx.data.subscribe(file => { if (file === path) scheduleSync(); });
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
    } else if (id === 'native') ctx.source(path);
    else if (id === 'undo') void history(true);
    else if (id === 'merge' || id === 'drop') {
      panel?.querySelectorAll<HTMLElement>('[aria-pressed]').forEach(choice => choice.setAttribute('aria-pressed', String(el === choice)));
    } else if (id === 'cancel') closePanel(true);
    else if (id === 'mine' || id === 'outside' || id === 'both') void run(async () => {
      stack.inert = true;
      try {
        await flush();
        const feedback = conflictFeedback(ctx,path,id);
        await session.resolve(id,feedback.copy);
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

  // Buttons and separators do not get LineEditor's native scope.
  const app = (win as Window & { app?: App }).app;
  if (app) {
    const scope = new Scope(app.scope);
    let pushed = false;
    const leave = () => {
      if (pushed) app.keymap.popScope(scope);
      pushed = false;
    };
    scope.register(null, null, event => {
      if (!composing && root.contains(doc.activeElement) && routePaletteKey(event, ctx)) return false;
      if (event.isComposing || event.keyCode === 229 || composing || event.altKey || raw ||
          !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'z') return;
      event.preventDefault();
      void history(!event.shiftKey);
      return false;
    });
    root.addEventListener('focusin', () => queueMicrotask(() => {
      const el = doc.activeElement;
      if (!closed() && !pushed && el && root.contains(el) && !el.closest('.mi-editor')) {
        pushScope(app, scope, root);
        pushed = true;
      }
    }), bind);
    root.addEventListener('focusout', leave, bind);
    abort.signal.addEventListener('abort', leave, { once: true });
  }

  root.addEventListener('beforeinput', () => { toast.hidden = true; }, capture);
  // Capture before Obsidian consumes Alt+arrows and Mod+Z. Other panes and table cells own their keys.
  win.addEventListener('keydown', event => {
    const target = event.target as Element;
    if (raw || !root.contains(target) || composing || event.isComposing || event.keyCode === 229 || target.closest(table)) return;
    if (doc.querySelector('.menu.mi-overlay')) return;
    const ctrl = event.ctrlKey || event.metaKey;
    const index = active();
    const pressed = event.key;
    const structural: Record<string, string> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowDown: 'row', Delete: 'remove' };
    let task: (() => void) | undefined;
    if (pressed === 'Escape' && panel) task = () => closePanel(true);
    else if (!event.defaultPrevented && ctrl && !event.altKey && (pressed.toLowerCase() === 'z' || event.code === 'KeyZ')) task = () => void history(!event.shiftKey);
    else if (event.altKey && event.shiftKey && !ctrl && structural[pressed]) {
      task = () => void run(() => structure(structural[pressed], index));
    } else if (event.altKey && (ctrl || cells.length > 1) && !event.shiftKey && (pressed === 'ArrowLeft' || pressed === 'ArrowRight')) {
      const to = index + (pressed === 'ArrowLeft' ? -1 : 1);
      task = () => {
        if (!cells[to]) return message('이 방향에는 단이 없어요.');
        if (!ctrl) return focus(to);
        const node = doc.getSelection()?.focusNode;
        const row = (node?.nodeType === 1 ? node as Element : node?.parentElement)?.closest('.le-l');
        if (row && cells[index].node.contains(row)) move(index, lineIndex(row), to);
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
  let drag: { from: number; line: number } | null = null;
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
    drag = { from: cellIndex(hovered), line: lineIndex(hovered) };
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
      if (valid) move(drag.from, drag.line, to, row ? lineIndex(row) : undefined);
      finishDrag();
    }
  }, bind);
  win.addEventListener('beforeunload', event => {
    if (session.failed || session.conflict) { event.preventDefault(); event.returnValue = ''; }
  }, bind);
  await arrange();
  const child = (index: number) => lineEditors.get(cells[index]?.surface);
  const finder: FindEditor = {
    root, path, flush: () => flushColumnEditor(host),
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
    root.remove();
    // Keep adapters alive until pending images and debounced text have entered the parent queue.
    closingSave(ctx.data, path, work.then(flush).then(ok=>{
      if (!ok) editorFailure(ctx,path);
    }).finally(() => {
      session.close();
      for (const cell of cells) cell.close();
    }));
  };
}
