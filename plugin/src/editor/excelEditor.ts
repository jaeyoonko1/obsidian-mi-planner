import { replaceField } from './selection';
import { bindTopLayerMotion } from '../ui/motion';
import { isExcelBlock } from '../core/markdown/excelBlock';
import { searchKey } from './keys';
import { hasHeader, styleTable, type Area } from '../core/ribbonTable';
import { escapeHtml } from '../core/markdown/sanitize';
import { makeRow, readDocument, type DocumentModel, type RawRow, type Row } from '../core/markdown/serialize';
import { chartForm, chartHtml } from './excelChart';
import type { TableReplay } from './save';
import { excelGridHtml, excelTableFromPaste, fitExcelText, inspectExcelTableBlock, mountNoteExcel, mountTable,
  parseNoteTable, pasteNotes, planPaste, readPayload, serializeExcelChart, serializeExcelTable, tableBlockToSource,
  validChart, type Chart, type Chip, type Command, type Commands, type Grid, type Table } from './excel/bridge.js';

// MI_Planner f04aa8c web/js/note-table.js L933-1204, adapted to RawRow and EditorSave.
interface Host {
  tablePictures(text:string):string;
  model(): DocumentModel;
  enabled(): boolean;
  canRefresh(): boolean;
  preview(row: RawRow, source?: string): void;
  changed(replay?: TableReplay): void;
  redraw(): void;
  notify(message: string): void;
  history(undo: boolean): void;
  leave(index: number, direction?: number): void;
}
interface Entry {
  row: RawRow;
  el: Grid;
  id?: string;
  table?: Table;
  chart?: Chart;
  refresh(): void;
}
const mounted = new WeakMap<Element, Entry[]>();
const slot = '[data-excel-slot]';
function all(root: HTMLElement) {
  const columns = root.closest('.col-root');
  return columns ? [...columns.querySelectorAll('.mi-editor .le')].flatMap(el => mounted.get(el) ?? [])
    : mounted.get(root) ?? [];
}
function unique(entry: Entry, scope: Entry[]) {
  return scope.filter(item => item.id === entry.id && isExcelBlock(item.row.block!) === isExcelBlock(entry.row.block!)).length === 1;
}
const control = (action: string, name: string) => '<button type="button" data-xl="' + action + '">' + name + '</button>';

export function excelEditor(shell: HTMLElement, root: HTMLElement, host: Host, signal: AbortSignal) {
  const doc = shell.ownerDocument;
  const view = doc.defaultView!;
  const add = doc.createElement('div');
  add.className = 'excel-add';
  add.innerHTML = control('new', '＋ Excel 표') + control('plain', '＋ 일반 표');
  root.before(add);
  const chip = doc.createElement('div');
  chip.className = 'excel-chip';
  chip.setAttribute('role', 'status');
  chip.hidden = true;
  add.after(chip);
  const popup = doc.createElement('div');
  popup.className = 'excel-menu';
  popup.setAttribute('popover', 'auto');
  shell.append(popup);
  bindTopLayerMotion(popup, () => popup.replaceChildren());
  const resize = new view.ResizeObserver(items => {
    for (const {target, contentRect} of items) if (contentRect.width && target.hasAttribute('data-excel-fixed')) fitExcelText(target);
  });
  let own: Entry[] = [];
  let observer: MutationObserver | undefined;
  const refresh = () => { for (const entry of all(root)) entry.refresh(); };
  signal.addEventListener('abort', () => { resize.disconnect(); observer?.disconnect(); });
  const hidePasteChip = () => { chip.hidden = true; chip.replaceChildren(); };
  function action(el: HTMLElement, name: string, run: () => void) {
    const b = doc.createElement('button');
    b.type = 'button';
    b.textContent = name;
    b.onclick = run;
    el.append(b);
    return b;
  }
  function showPasteChip(options: Chip) {
    hidePasteChip();
    chip.hidden = false;
    chip.textContent = [options.message, ...options.notes].join(' · ');
    if (options.canFormat) {
      action(chip, '서식 유지', () => options.onFormat?.(true));
      action(chip, options.plainLabel ?? '서식 없이', () => options.onFormat?.(false));
    }
    action(chip, '되돌리기', () => { options.onUndo(); hidePasteChip(); });
    action(chip, '닫기', hidePasteChip);
  }
  function toast(message: string, options?: {action?: Command}) {
    const cmd = options?.action;
    if (!cmd) return host.notify(message);
    showPasteChip({ message, notes: [], onUndo: () => {
      try { cmd.run?.(); } catch (error) { host.notify(error instanceof Error ? error.message : '상태를 확인하세요.'); }
    } });
  }
  function registerContext(block: Grid, commands: Commands) {
    function open(target: HTMLElement, x?: number, y?: number) {
      if (!host.enabled()) return;
      const groups = commands({target});
      if (!groups) return;
      popup.replaceChildren();
      function append(cmd: Command) {
        if (cmd.items) {
          const title = doc.createElement('small');
          title.textContent = cmd.label;
          popup.append(title);
          cmd.items.forEach(append);
          return;
        }
        const button = action(popup, cmd.label, () => {
          popup.hidePopover();
          if (block.isConnected && host.enabled()) cmd.run?.();
        });
        if (cmd.keys) {
          const hint = doc.createElement('kbd');
          hint.textContent = cmd.keys;
          button.append(hint);
        }
        if (cmd.disabled) { button.disabled = true; button.title = cmd.disabled; }
        if (cmd.danger) button.classList.add('danger');
      }
      groups.forEach(group => group.forEach(cmd => { if (cmd) append(cmd); }));
      const rect = target.getBoundingClientRect();
      popup.showPopover();
      popup.style.left = Math.max(0, Math.min(x ?? rect.left, view.innerWidth - popup.offsetWidth)) + 'px';
      popup.style.top = Math.max(0, Math.min(y ?? rect.bottom, view.innerHeight - popup.offsetHeight)) + 'px';
      popup.querySelector('button')?.focus();
    }
    block.addEventListener('contextmenu', event => {
      event.stopPropagation();
      if ((event.target as Element).closest('.note-excel-field')) return;
      event.preventDefault();
      open(event.target as HTMLElement, event.clientX, event.clientY);
    });
    block.addEventListener('keydown', event => {
      if (event.isComposing || event.keyCode === 229 || !event.shiftKey || event.key !== 'F10') return;
      event.preventDefault();
      open(event.target as HTMLElement);
    });
    const tools = block.parentElement?.querySelector<HTMLButtonElement>('[data-xl="tools"]');
    if (tools) tools.onclick = () => open(block.querySelector<HTMLElement>('td[tabindex="0"]')!);
  }

  function sync(row: RawRow, src: string, replay?: TableReplay) {
    if (!host.enabled() || !host.model().rows.includes(row)) return;
    row.src = src;
    row.block!.src = src;
    row.physical = 1 + (src.match(/\r\n?|\n/g)?.length ?? 0);
    host.changed(replay);
  }
  function insert(source: string, index: number, replace = false) {
    const doc = host.model();
    const row = readDocument(source).rows[0];
    if (!host.enabled() || row?.type !== 'raw' || row.src !== source) {
      host.notify('표 블록을 넣을 수 없어요. 원문을 확인하세요.');
      return;
    }
    row.eol = replace ? doc.rows[index].eol : doc.eol;
    doc.rows.splice(index, replace ? 1 : 0, row);
    if (index === doc.rows.length - 1) doc.rows.push(makeRow());
    host.redraw();
    const node = own.find(item => item.row === row)?.el;
    (node?.querySelector<HTMLElement>('td[tabindex="0"],textarea') ?? node?.querySelector('button') ?? node)?.focus({preventScroll:true});
    return row;
  }
  function remove(row: RawRow) {
    const model = host.model();
    const i = model.rows.indexOf(row);
    if (i < 0 || !host.enabled()) return;
    model.rows.splice(i, 1);
    if (!model.rows.length) model.rows.push(makeRow());
    host.redraw();
    host.leave(Math.min(i, model.rows.length - 1));
  }
  function configure(entry: Entry, editing = false, area?:Area) {
    const scope = all(root);
    const tables = scope.flatMap(item => item.table && unique(item, scope) ? [item.table] : []);
    if (!tables.length) return toast('연결할 표가 없어요. 먼저 Excel 표를 넣으세요.');
    const prior = editing ? entry.chart : undefined;
    const initial = entry.table ?? tables.find(t => t.id === prior?.source.tableId);
    chartForm(shell, tables, initial, area ?? entry.el.querySelector<Grid>('[data-excel-id]')?._selection?.(), prior, chart => {
      const index = host.model().rows.indexOf(entry.row);
      if (index < 0 || !entry.el.isConnected || !host.enabled()) return toast('본문이 바뀌었어요. 다시 선택하세요.');
      const src = serializeExcelChart(chart, entry.row.src.match(/\r\n?|\n/)?.[0] ?? host.model().eol);
      if (src) insert(src, index + (editing ? 0 : 1), editing);
      else toast('차트 범위가 커요. 행이나 열을 줄이세요.');
    });
  }
  function render(entry: Entry) {
    const {row, el} = entry;
    const scope = all(root);
    if (entry.id && !unique(entry, scope)) {
      el.innerHTML = '<p>같은 ID가 있어요. 원문에서 ID를 확인하세요.</p><pre>' + escapeHtml(row.src) + '</pre>';
      return;
    }
    if (entry.chart) {
      const table = scope.find(t => t.table?.id === entry.chart!.source.tableId && unique(t, scope))?.table;
      el.innerHTML = chartHtml(entry.chart, table);
      el.querySelector<HTMLButtonElement>('[data-chart-edit]')!.onclick = () => configure(entry, true);
      el.querySelector<HTMLButtonElement>('[data-chart-remove]')!.onclick = () => remove(row);
      return;
    }
    if (el.querySelector('[data-excel-visible]') || el.classList.contains('note-table')) return;
    if (entry.table) {
      const table = entry.table;
      el.innerHTML = '<header><b>Excel 표</b><small></small><span class="excel-actions">' +
        control('chart', '차트 만들기') + control('tools', '표 도구') + control('remove', '삭제') +
        '</span></header><div data-excel-visible data-excel-id="' + table.id + '">' + excelGridHtml(table) + '</div>';
      const grid = el.querySelector<Grid>('[data-excel-id]')!;
      const update = (model: Table) => {
        entry.table = model;
        const header = hasHeader(model);
        for (const cell of grid.querySelectorAll('tbody:first-of-type > tr:first-child > td')) {
          if (header) cell.setAttribute('role','columnheader');
          else cell.removeAttribute('role');
        }
        el.querySelector('small')!.textContent = model.rows.length + '행 × ' + model.columns.length + '열 · F2 편집 · Shift+F10 메뉴';
      };
      update(table);
      grid._source = row.src;
      mountNoteExcel(grid, {
        canRefresh: host.canRefresh,
        preview: source => host.preview(row,source),
        current: () => host.enabled() && grid.isConnected && row.src === grid._source ? entry.table! : null,
        update, toast, showPasteChip, hidePasteChip, registerContext,
        changed: replay => {
          sync(row, grid._source, replay);
          for (const other of all(root)) if (other.chart?.source.tableId === entry.id) other.refresh();
        },
      });
      resize.observe(grid.querySelector('table')!);
      el.querySelector<HTMLButtonElement>('[data-xl="chart"]')!.onclick = () => configure(entry);
      el.querySelector<HTMLButtonElement>('[data-xl="remove"]')!.onclick = () => {
        const dialog = doc.createElement('dialog');
        dialog.className = 'excel-dialog';
        dialog.textContent = '표를 삭제할까요? 연결 차트의 참조가 끊어져요.';
        action(dialog, '취소', () => dialog.close());
        action(dialog, '표 삭제', () => { dialog.close(); remove(row); });
        bindTopLayerMotion(dialog);
        shell.append(dialog);
        dialog.showModal();
      };
      return;
    }
    const plain = row.block?.kind === 'table' && parseNoteTable(row.src);
    if (!plain) {
      el.innerHTML = '<p>지원하지 않는 표 또는 차트예요. 원문을 확인하세요.</p><pre>' + escapeHtml(row.src) + '</pre>';
      return;
    }
    el.dataset.src = row.src;
    mountTable(el, plain, {
      tablePictures:host.tablePictures,
      excelCopy(command,cells,range) {
        // Markdown tables cannot encode merged coordinates or stable chart references.
        const table:Table = {
          version:1, id:crypto.randomUUID(), columns:cells[0].map((_,i) => 'c'+(i+1)),
          rows:cells.map((values,i) => ({id:'r'+(i+1),cells:values.map(displayText => {
            if (!displayText) return null;
            const numeric = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(displayText);
            return { displayText, value:numeric ? {type:'number',raw:displayText} : null };
          })})),
        };
        const next = command === 'merge' ? styleTable(table,range,'merge') : table;
        const src = serializeExcelTable(next,host.model().eol);
        if (!src) return toast('표가 너무 커요. 행 또는 열을 줄이세요.');
        const dialog = doc.createElement('dialog');
        dialog.className = 'excel-dialog';
        dialog.textContent = '일반 표는 그대로 두고 아래에 값만 복사한 Excel 표를 만들어 '+(command === 'merge'?'병합':'차트로 연결')+'할까요?';
        const before = row.src;
        action(dialog,'취소',() => dialog.close());
        action(dialog,'Excel 표로 복사',() => {
          dialog.close();
          const index = host.model().rows.indexOf(row);
          if (index < 0 || before !== row.src || !host.enabled()) return toast('표가 바뀌었어요. 다시 선택하세요.');
          const copy = insert(src,index+1);
          const added = own.find(item => item.row === copy);
          if (added && command === 'graph') configure(added,false,range);
        });
        bindTopLayerMotion(dialog);
        shell.append(dialog);
        dialog.showModal();
      },
      changed: replay => sync(row, el.dataset.src!, replay), toast, registerContext,
      removeBlock: () => remove(row), leave: (_, dir) => host.leave(host.model().rows.indexOf(row) + dir,dir),
      inMenu: node => popup.contains(node),
      pasteClipboard: plain => {
        if (!doc.execCommand(plain ? 'pasteAndMatchStyle' : 'paste')) toast('클립보드에 접근할 수 없어요. Ctrl+V로 붙여넣으세요.');
      },
    });
  }
  function mount() {
    resize.disconnect();
    hidePasteChip();
    if (popup.matches(":popover-open")) popup.hidePopover();
    const nodes = new Map([...root.querySelectorAll<Grid>(slot)].map(el => [Number(el.dataset.row), el]));
    own = [];
    mounted.set(root, own);
    for (const row of host.model().rows) {
      if (row.type !== 'raw' || !row.block) continue;
      const visible = nodes.get(row.id);
      // Folded sources still reserve their IDs and feed linked charts.
      if (!visible && row.block.kind !== 'code') continue;
      const el = visible ?? Object.assign(doc.createElement('div'), { _source: row.src });
      const inspected = inspectExcelTableBlock(row.block);
      const payload = readPayload(row.block);
      const id = inspected?.id ?? (payload && typeof payload === 'object' && 'id' in payload && typeof payload.id === 'string' ? payload.id : undefined);
      const entry: Entry = { row, el, id, table: inspected?.table ?? undefined,
        chart: validChart(payload) ? payload : undefined, refresh: () => { if (visible) render(entry); } };
      own.push(entry);
    }
    refresh();
    view.requestAnimationFrame(() => {
      const stack = root.closest('.col-root');
      if (!stack || signal.aborted || observer) return;
      observer = new view.MutationObserver(changes => {
        if (changes.some(c => (c.target as Element).matches('.col-stack,.col-grid,.le'))) refresh();
      });
      observer.observe(stack, { childList: true, subtree: true });
      refresh();
    });
  }

  function place(src: string, index: number) {
    const anchor = host.model().rows[index];
    const replace = anchor?.type === 'line' && !anchor.src && !anchor.text && !anchor.mark && !anchor.link;
    return insert(src, replace ? index : index + 1, replace);
  }
  function prepareTables(rows: Row[], start: number, end: number) {
    // Mounted entries include folded tables and other columns. Replaced rows release their IDs.
    const removed = new Set(host.model().rows.slice(start,end + 1));
    const ids = new Set(all(root).filter(item => !removed.has(item.row) && item.row.block && isExcelBlock(item.row.block)).map(item => item.id));
    for (const row of rows) {
      if (row.type !== 'raw' || !row.block || !isExcelBlock(row.block)) continue;
      const parsed = inspectExcelTableBlock(row.block);
      if (!parsed) continue;
      if (!ids.has(parsed.id)) { ids.add(parsed.id); continue; }
      const id = crypto.randomUUID();
      const src = parsed.table && serializeExcelTable({...parsed.table,id},host.model().eol);
      if (!src) {
        toast('표를 복사할 수 없어요. 원본 형식과 크기를 확인하세요.');
        return false;
      }
      const copy = readDocument(src,true).rows[0] as RawRow;
      row.src = src;
      row.block = copy.block;
      row.physical = copy.physical;
      ids.add(id);
    }
    return true;
  }
  function paste(data: DataTransfer, index: number, format: boolean) {
    const html = data.getData('text/html'), text = data.getData('text/plain');
    if (!/<table[\s>]/i.test(html) && !text.includes('\t')) return false;
    const plan = planPaste({ html, text, keepSingleExcelCell: true });
    if (plan?.kind !== 'table') return false;
    const {block} = plan;
    const {eol} = host.model();
    const table = block.excel && excelTableFromPaste(block, {
      id: crypto.randomUUID(), rowIds: block.rows.map((_, i) => 'r' + (i + 1)),
      columnIds: Array.from({length: block.cols}, (_, i) => 'c' + (i + 1)),
    });
    const source = table && serializeExcelTable(table, eol);
    const asSource = (styled: boolean) => (styled && source) || tableBlockToSource(block, { format: styled, eol });
    const anchor = host.model().rows[index];
    const atEnd = index === host.model().rows.length-1;
    let row = place(asSource(format), index);
    if (!row) return true;
    const rows = host.model().rows;
    const replaced = rows[index] === row;
    // insert() adds one empty writing row only when the table was last.
    const placeholder = atEnd ? rows.at(-1) : undefined;
    const notes = pasteNotes(block, {preserveMerges: !!source});
    if (block.excel && !source) notes.push('서식을 저장할 수 없어 일반 표로 붙였어요.');
    let expected = row.src;
    const valid = () => row && row.src === expected && host.model().rows.includes(row);
    const options: Chip = {
      message: block.rows.length + '행 × ' + block.cols + '열 붙여넣기', notes, canFormat: !!source || block.hasFormat,
      onFormat: styled => {
        if (!valid()) return toast('표가 바뀌었어요. 다시 붙여넣으세요.');
        expected = asSource(styled);
        row = insert(expected, host.model().rows.indexOf(row!), true);
        showPasteChip(options);
      },
      onUndo: () => {
        if (!valid()) return toast('표가 바뀌었어요. Ctrl+Z로 되돌리세요.');
        const current = host.model().rows;
        const at = current.indexOf(row!);
        const empty = placeholder?.type === 'line' && current[at+1] === placeholder && !placeholder.text &&
          placeholder.kind === 'p' && !placeholder.depth && !placeholder.mark && !placeholder.link && !placeholder.eol;
        current.splice(at,empty ? 2 : 1,...(replaced ? [anchor] : []));
        host.redraw();
      },
    };
    showPasteChip(options);
    return true;
  }
  function create(index: number, plain: boolean) {
    const {eol} = host.model();
    if (plain) return place(['| 열 1 | 열 2 |','| --- | --- |','|  |  |'].join(eol), index);
    const src = serializeExcelTable({version: 1, id: crypto.randomUUID(), columns: ['c1','c2','c3'],
      rows: Array.from({length: 4}, (_, i) => ({ id: 'r' + (i + 1), cells: i ? [null, null, null] :
        ['열 1','열 2','열 3'].map(displayText => ({displayText, value: null})) }))}, eol);
    if (src) return place(src, index);
  }
  function key(event: KeyboardEvent, fromScope = false) {
    const target = event.target as HTMLElement;
    if (target.closest('.mi-editor') !== shell || !target.closest(slot)) return false;
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || searchKey(event) || !host.enabled()) return true;
    const k = event.key.toLowerCase();
    if (event.altKey && k === 'enter' && target instanceof view.HTMLTextAreaElement &&
        target.closest<Grid>('[data-excel-id],.note-table')?._tableHistory?.editing()) {
      event.preventDefault();
      replaceField(target,'\n');
      target.dispatchEvent(new Event('input',{bubbles:true}));
      return true;
    }
    if (!event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
        (k==='arrowup' || k==='arrowdown')) {
      const cell = target.closest<HTMLTableCellElement>('td,th');
      const table = cell?.closest('table');
      const row = cell?.parentElement as HTMLTableRowElement | undefined;
      const block = target.closest<Grid>('[data-excel-id],.note-table');
      const direction = k==='arrowup' ? -1 : 1;
      if (cell && table && row && block && !block._tableHistory?.editing() &&
          (direction<0 ? row.rowIndex===0 : row.rowIndex+cell.rowSpan===table.rows.length)) {
        const entry = own.find(item=>item.el.contains(block));
        const index = entry ? host.model().rows.indexOf(entry.row) : -1;
        if (index>=0) {
          event.preventDefault();
          event.stopPropagation();
          host.leave(index+direction,direction);
          return true;
        }
      }
    }
    if ((event.ctrlKey || event.metaKey) && !event.altKey && (k === 'z' || k === 'y')) {
      const history = target.closest<Grid>('[data-excel-id],.note-table')?._tableHistory;
      if (history?.editing()) return true;
      event.stopPropagation();
      event.preventDefault();
      const undo = k === 'z' && !event.shiftKey;
      if (history && (undo ? history.canUndo() : history.canRedo())) {
        if (undo) history.undo(); else history.redo();
      } else host.history(undo);
    }
    if (fromScope && !event.defaultPrevented && (event.key === 'F2' ||
        (event.altKey && event.shiftKey && /^(Arrow|Delete|Backspace|h)/i.test(k)) ||
        ((event.ctrlKey || event.metaKey) && (event.code === 'Space' || (!event.shiftKey && /^(a|d|r)$/.test(k)))))) {
      const block = target.closest<Grid>('[data-excel-id],.note-table');
      if (!block?._tableHistory?.editing()) block?._gridKey?.(event);
    }
    return true;
  }
  // Obsidian can receive F2 before a newly focused cell's keymap scope is pushed.
  view.addEventListener('keydown', event => {
    if (event.target instanceof view.Element && root.contains(event.target) && key(event, true) && event.defaultPrevented) {
      event.stopImmediatePropagation();
    }
  }, { capture: true, signal });
  function chart(grid?: Grid) {
    const entry = all(root).find(item => item.table && item.el.isConnected && (!grid || item.el.contains(grid)));
    if (entry) entry.el.querySelector<HTMLButtonElement>('[data-xl=chart]')?.click();
    else toast('연결할 표가 없어요. 먼저 Excel 표를 넣으세요.');
  }
  return { mount, paste, prepareTables, create, key, add, chart };
}
