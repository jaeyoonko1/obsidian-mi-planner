// MI_Planner f04aa8c web/js/note-excel.js L1-639. Local host, incremental rendering, navigation.
import { replaceField, selectField } from "../selection";
import {
  clearExcelRange, copyExcelRange, editDisplayedCell, editExcelCell, encodeTable, EXCEL_RANGE_TYPE, fillExcelRange,
  pasteCopiedExcelRange, pasteExcelRange, pasteExcelTextRange, readExcelTable, replaceExcelTable, resizeExcelAxis, sortExcelRows,
} from "../../core/markdown/excel/excel-table-block.js";
import { normalizeRange } from "../../core/markdown/excel/note-table-range.js";
import { planPaste } from "../../core/markdown/excel/paste-doc.js";

import { excelGridHtml } from "./excel-render.js";
import { styleTable, sumCells, tableState } from "../../core/ribbonTable";
import { trackColumnResize } from "./column-resize.js";

const directions = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
};

const structureCommands = [
  [
    { key: "ArrowUp", hint: "↑", label: "위에 행 삽입", icon: "row-above", axis: "row", side: "before" },
    { key: "ArrowDown", hint: "↓", label: "아래에 행 삽입", icon: "row-below", axis: "row", side: "after" },
    { key: "Delete", hint: "Delete", label: "행 삭제", icon: "trash", axis: "row" },
  ],
  [
    { key: "ArrowLeft", hint: "←", label: "왼쪽에 열 삽입", icon: "col-left", axis: "column", side: "before" },
    { key: "ArrowRight", hint: "→", label: "오른쪽에 열 삽입", icon: "col-right", axis: "column", side: "after" },
    { key: "Backspace", hint: "Backspace", label: "열 삭제", icon: "trash", axis: "column" },
  ],
];

function cellBounds(cell) {
  const r0 = cell.parentElement.rowIndex;
  const c0 = Number(cell.dataset.excelX);
  return { r0, c0, r1: r0 + cell.rowSpan - 1, c1: c0 + cell.colSpan - 1 };
}

function gridCellAt(table, row, column) {
  for (let r = row; r >= 0; r--) {
    for (const cell of table.rows[r].cells) {
      const left = Number(cell.dataset.excelX);
      if (left <= column && column < left + cell.colSpan && row < r + cell.rowSpan) return cell;
    }
  }
  return null;
}

const intersects = (a, b) => a.r0 <= b.r1 && a.r1 >= b.r0 && a.c0 <= b.c1 && a.c1 >= b.c0;

function expandAcrossMerges(range, cells) {
  const merges = cells.filter(({ cell }) => cell.rowSpan > 1 || cell.colSpan > 1);
  let expanded;
  do {
    expanded = false;
    for (const { bounds } of merges) {
      if (!intersects(range, bounds)) continue;
      if (bounds.r0 >= range.r0 && bounds.r1 <= range.r1 && bounds.c0 >= range.c0 && bounds.c1 <= range.c1) continue;
      range.r0 = Math.min(range.r0, bounds.r0);
      range.r1 = Math.max(range.r1, bounds.r1);
      range.c0 = Math.min(range.c0, bounds.c0);
      range.c1 = Math.max(range.c1, bounds.c1);
      expanded = true;
    }
  } while (expanded);
}

export function fitExcelText(root) {
  const fits = [...root.querySelectorAll(".note-excel-fit")];
  for (const fit of fits) fit.firstElementChild.style.zoom = "";
  // Measure the full line after clearing previous zoom, then write all scales together.
  const scales = fits.map(fit => {
    const available = fit.getBoundingClientRect().width;
    const indent = getComputedStyle(fit).textIndent;
    const inset = Math.max(0, Number.parseFloat(indent) || 0) * (indent.endsWith("%") ? available / 100 : 1);
    const width = fit.firstElementChild.getBoundingClientRect().width;
    const usable = available - inset;
    return usable > 0.5 && width > usable ? (usable - 0.5) / width : 1;
  });
  fits.forEach((fit, index) => {
    if (scales[index] < 1) fit.firstElementChild.style.zoom = scales[index];
  });
}

function measureColumnWidths(grid, { c0, c1 }) {
  const samples = [];
  for (const cell of grid.querySelectorAll("td")) {
    const column = Number(cell.dataset.excelX);
    if (column < c0 || column > c1 || cell.colSpan > 1 || !cell.textContent.trim()) continue;
    const wrapper = cell.firstElementChild;
    const content = wrapper?.matches(".note-excel-fit, .note-excel-overflow[data-align]")
      ? wrapper.firstElementChild : wrapper?.matches(".note-excel-overflow") ? wrapper : cell;
    const probe = grid.ownerDocument.createElement("span");
    probe.setAttribute("aria-hidden", "true");
    probe.className = "note-excel-width-probe";
    if (content === cell) probe.style.whiteSpace = cell.style.whiteSpace;
    probe.append(...Array.from(content.childNodes, node => node.cloneNode(true)));
    cell.append(probe);
    const box = probe.firstElementChild?.matches(".note-excel-oriented") ? probe.firstElementChild : probe;
    samples.push({ cell, column, probe, box });
  }

  // Batch DOM writes and reads. Measure the unscaled runs and explicit line breaks.
  const widths = new Map();
  for (const { cell, column, box } of samples) {
    const style = getComputedStyle(cell);
    const indent = Math.max(0, Number.parseFloat(style.textIndent) || 0);
    const fraction = style.textIndent.endsWith("%") ? indent / 100 : 0;
    if (fraction >= 1) continue;
    const textWidth = box.getBoundingClientRect().width + (fraction ? 0 : indent);
    const insets = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
      + parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth);
    let width = Math.ceil(textWidth / (1 - fraction) + insets);
    if (/^(?:normal|pre-wrap|pre-line)$/i.test(cell.style.whiteSpace)) {
      // A wrapped cell can shrink to fit, but does not make its column wider by itself.
      width = Math.min(width, Math.ceil(cell.getBoundingClientRect().width));
    }
    widths.set(column, Math.max(1, width, widths.get(column) ?? 0));
  }
  for (const { probe } of samples) probe.remove();
  return widths;
}

export function mountNoteExcel(block, host) {
  const { changed, registerContext, toast, showPasteChip, hidePasteChip, current, update } = host;
  const document = block.ownerDocument;
  const id = block.dataset.excelId;
  const undo = [];
  const redo = [];
  let active;
  let anchor;
  let field;
  let dragging = false;
  let selection;
  let painted = new Set();

  const grid = () => block.querySelector(":scope > .note-excel-grid");
  const location = cell => [cell.dataset.excelRow, cell.dataset.excelColumn];
  const selectorFor = ([row, column]) => `[data-excel-row="${row}"][data-excel-column="${column}"]`;
  const cellAt = (table, [row, column]) => table.rows.find(item => item.id === row).cells[table.columns.indexOf(column)];
  function select(cell, focus = true, start = cell) {
    if (active && active !== cell) active.tabIndex = -1;
    active = cell;
    anchor = start;
    active.tabIndex = 0;
    paintSelection();
    if (focus) active.focus({ preventScroll: true });
  }

  function paintSelection() {
    const first = cellBounds(anchor);
    const last = cellBounds(active);
    selection = normalizeRange([first.r0, first.c0], [last.r0, last.c0]);
    const selected = new Set();
    if (anchor !== active) {
      const cells = [...grid().querySelectorAll("td")].map(cell => ({ cell, bounds: cellBounds(cell) }));
      expandAcrossMerges(selection, cells);
      for (const { cell, bounds } of cells) {
        if (!intersects(selection, bounds)) continue;
        const edge = (bounds.r0 === selection.r0 ? "t" : "") + (bounds.r1 === selection.r1 ? "b" : "")
          + (bounds.c0 === selection.c0 ? "l" : "") + (bounds.c1 === selection.c1 ? "r" : "");
        if (cell.dataset.edge !== edge) cell.dataset.edge = edge;
        if (!painted.has(cell)) cell.setAttribute("aria-selected", "true");
        selected.add(cell);
      }
    } else {
      selection = last;
    }
    for (const cell of painted) {
      if (selected.has(cell)) continue;
      delete cell.dataset.edge;
      cell.removeAttribute("aria-selected");
    }
    painted = selected;
  }

  function show(source, { position, range = false, start = position, layout = false, coords, edited }, focus = true, replay) {
    const template = document.createElement("template");
    const model = edited ?? readExcelTable(source, id);
    if (!model) return;
    // Updating a cell must not rebuild 20,000 DOM nodes or reparse the note.
    const row = !range && !layout && model.rows.find(item => item.id === position[0]);
    template.innerHTML = excelGridHtml(row ? { ...model, rows: [row] } : model);
    const selector = selectorFor(position);
    const table = grid();
    const replacementGrid = template.content.querySelector(".note-excel-grid");
    if (layout || range) {
      table.toggleAttribute("data-excel-large", replacementGrid.hasAttribute("data-excel-large"));
      table.style.cssText = replacementGrid.style.cssText;
      table.toggleAttribute("data-excel-fixed", replacementGrid.hasAttribute("data-excel-fixed"));
      // A range can change which coordinates have a visible cell.
      table.replaceChildren(...replacementGrid.children);
    } else {
      // Keep the cells mounted. A blur may be moving focus to the next cell.
      const replacement = template.content.querySelector(selector);
      const cell = active?.matches(selector) ? active : table.querySelector(selector);
      cell.style.cssText = replacement.style.cssText;
      cell.replaceChildren(...replacement.childNodes);
      // A value entered into an empty cell can clip text from either side.
      for (const sibling of cell.parentElement.cells) {
        if (sibling === cell) continue;
        const next = replacement.parentElement.querySelector('[data-excel-x="' + sibling.dataset.excelX + '"]');
        if (!next) continue;
        if (sibling.firstElementChild?.classList.contains("note-excel-overflow")
          || next.firstElementChild?.classList.contains("note-excel-overflow")) {
          sibling.replaceChildren(...next.childNodes);
        }
      }
    }
    fitExcelText(range || layout ? table : table.querySelector(selector));
    update(model);
    block._source = source;
    if (coords) select(gridCellAt(table, ...coords), focus);
    else if (range || layout || focus) select(table.querySelector(selector), focus, table.querySelector(selectorFor(start)));
    changed(replay);
  }

  function remember(entry, focus = true) {
    undo.push(entry);
    if (undo.length > 20) undo.shift();
    redo.length = 0;
    show(entry.after, entry, focus);
    delete entry.edited;
  }

  function restore(from, to, reverse) {
    const entry = from.at(-1);
    const expected = reverse ? entry?.after : entry?.before;
    if (!entry || block._source !== expected || !current()) return;
    from.pop();
    to.push(entry);
    show(reverse ? entry.before : entry.after, reverse ? { ...entry, coords: null } : entry, true, reverse ? "undo" : "redo");
  }

  function editStructure({ axis, side }) {
    const table = current();
    if (!table || field) return;
    const byRow = axis === "row";
    const { r0, r1, c0, c1 } = selection;
    const first = byRow ? r0 : c0;
    const last = byRow ? r1 : c1;
    const index = side === "after" ? last + 1 : first;
    const count = last - first + 1;
    const ids = side ? Array.from({ length: count }, () => crypto.randomUUID()) : undefined;
    const result = resizeExcelAxis(table, { axis, index, count, ids });
    const before = block._source;
    const after = result.table && replaceExcelTable(before, id, result.table);
    if (!after) {
      const message = {
        last: "표에는 행과 열이 하나 이상 있어야 해요.",
        merge: "병합 셀에 걸친 행이나 열을 모두 선택해 주세요.",
        limit: "표의 크기 한도를 넘었어요.",
      }[result.error] ?? "행이나 열 변경을 저장할 수 없어요.";
      toast(message, { error: true });
      return;
    }
    const bounds = cellBounds(active);
    const coords = byRow ? [Math.min(index, result.table.rows.length - 1), bounds.c0]
      : [bounds.r0, Math.min(index, result.table.columns.length - 1)];
    remember({ before, after, position: location(active), start: location(anchor), layout: true, coords });
  }

  function sortRows(column, direction) {
    const table = current();
    if (!table || field) return;
    const sorted = sortExcelRows(table, table.columns[column], direction);
    if (!sorted) {
      toast("정렬하면 세로 병합 셀이 나뉘어요. 병합을 확인해 주세요.", { error: true });
      return;
    }
    if (sorted === table) return;
    const before = block._source;
    const after = replaceExcelTable(before, id, sorted);
    if (!after) {
      toast("정렬한 표를 저장할 수 없어요.", { error: true });
      return;
    }
    // Keep the same active cell, and collapse the selection because sorted rows can separate it.
    remember({ before, after, position: location(active), range: true });
  }

  function autoFitColumns() {
    const table = current();
    if (!table || field || !block.hasAttribute("data-excel-visible")) return;
    const element = grid();
    const measured = measureColumnWidths(element, selection);
    if (!measured.size) {
      toast("선택한 열에 너비를 맞출 셀 값이 없어요.");
      return;
    }
    saveColumnWidths(table, measured);
  }

  function saveColumnWidths(table, measured) {
    const element = grid();
    const columnWidths = { ...table.columnWidths };
    if (!element.hasAttribute("data-excel-fixed")) {
      // Establish a fixed layout while keeping other columns at their displayed widths.
      element.querySelectorAll("col").forEach((col, index) => {
        columnWidths[table.columns[index]] = `${Math.max(1, col.getBoundingClientRect().width)}px`;
      });
    }
    for (const [index, width] of measured) columnWidths[table.columns[index]] = `${width}px`;
    const before = block._source;
    const after = replaceExcelTable(before, id, { ...table, columnWidths });
    if (!after) {
      toast("열 너비를 저장할 수 없어요. 표의 크기 한도를 확인해 주세요.", { error: true });
      return;
    }
    if (before !== after) remember({ before, after, position: location(active), start: location(anchor), layout: true });
  }

  function resizeColumn(event) {
    const handle = event.target.closest(".note-excel-resize");
    if (!handle || !event.isPrimary || event.button !== 0 || field
      || !block.hasAttribute("data-excel-visible")) return;
    const table = current();
    if (!table) return;
    event.preventDefault();

    const element = grid();
    const columns = element.querySelectorAll("col");
    const cell = handle.parentElement;
    const column = cellBounds(cell).c1;
    const before = block._source;
    const startWidth = columns[column].getBoundingClientRect().width;
    const minWidth = Math.min(16, Math.round(startWidth) || 1);
    const blockRect = block.getBoundingClientRect();
    const startScroll = block.scrollLeft;
    const edge = cell.getBoundingClientRect().right - blockRect.left - block.clientLeft + startScroll;
    const guide = document.createElement("span");
    guide.className = "note-excel-resize-guide";
    guide.setAttribute("aria-hidden", "true");
    guide.hidden = true;
    let moved = false;

    const delta = e => e.clientX - event.clientX + block.scrollLeft - startScroll;
    const width = e => Math.max(minWidth, Math.round(startWidth + delta(e)));
    const started = trackColumnResize(element, event, e => {
      moved ||= Math.abs(delta(e)) >= 3;
      if (!moved) return;
      guide.hidden = false;
      guide.style.left = `${edge + width(e) - startWidth - 1}px`;
    }, e => {
      guide.remove();
      if (!e || !moved || field || before !== block._source || !current()) return;
      const next = width(e);
      if (next !== Math.round(startWidth)) saveColumnWidths(table, [[column, next]]);
    });
    if (started) block.append(guide);
  }

  function edit(cell, replacement, atEnd = false) {
    if (field || !block.hasAttribute("data-excel-visible")) return;
    const table = current();
    if (!table) return;
    select(cell);
    const position = location(cell);
    const sourceCell = cellAt(table, position);
    const previous = block._source;
    const input = document.createElement("textarea");
    input.className = "note-table-cell note-excel-field";
    input.rows = 1;
    input.spellcheck = false;
    input.setAttribute("aria-label", `Excel ${cell.parentElement.rowIndex + 1}행 ${Number(cell.dataset.excelX) + 1}열 표시 값`);
    input.title = "Enter 확정 · Esc 취소 · Alt+Enter 줄바꿈";
    input.value = sourceCell?.displayText ?? "";
    const initial = input.value;
    let pending;
    let blocked;
    function preview() {
      const edited = editDisplayedCell(table, ...position, input.value);
      const after = edited && encodeTable(edited, previous.match(/\r\n?|\n/)[0]);
      if (!after) {
        input.value = pending?.value ?? initial;
        return toast("표의 크기 한도를 넘었어요. 내용을 줄여 다시 입력하세요.", { error: true });
      }
      pending = input.value === initial ? undefined : { before: previous, after, position, edited, value: input.value };
      host.preview?.(pending?.after);
    }

    function finish(commit, focus, nextKey, reverse) {
      if (field !== input) return;
      if (commit && pending && blocked) return toast(blocked, { error: true });
      if (commit && pending && (block._source !== previous || !current())) {
        return toast("표가 바뀌었어요. 입력한 글을 복사한 뒤 칸을 다시 선택하세요.", { error: true });
      }
      field = null;
      delete block._prepareRefresh;
      // Transfer focus directly before removing the field. A transient focus on
      // the document body would invalidate focus styles across the whole pane.
      const step = nextKey === "Enter" && (reverse ? -1 : cell.rowSpan);
      const target = step ? cell.parentElement.rowIndex + step : -1;
      if (focus) {
        if (target >= 0 && target < grid().rows.length) move(nextKey, reverse);
        else select(cell);
      }
      input.remove();
      if (!pending) return;
      if (commit) remember(pending, false);
      host.preview?.();
    }

    input.addEventListener("input", event => { event.stopPropagation(); preview(); });
    input.addEventListener("paste", event => event.stopPropagation());
    input.addEventListener("blur", () => finish(true, false));
    input.addEventListener("keydown", event => {
      event.stopPropagation();
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "Escape") {
        event.preventDefault();
        finish(false, true);
      } else if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        if (event.altKey) { replaceField(input,"\n"); preview(); }
        else {
          finish(true, true, event.key, event.shiftKey);
          if (!field && event.key === "Tab") move(event.key, event.shiftKey);
        }
      }
    });
    field = input;
    // Release the preview only after checking the same anchor in the incoming document.
    block._prepareRefresh = source => {
      const refuse = message => {
        blocked = message;
        return { error: message };
      };
      const next = readExcelTable(source, id);
      if (!next || !editExcelCell(next, ...position, { displayText: input.value, value: null }))
        return refuse("편집하던 칸을 찾을 수 없어요. 입력한 글을 복사하세요.");
      const incoming = cellAt(next, position);
      if (pending && (incoming?.displayText !== sourceCell?.displayText ||
          JSON.stringify(incoming?.value) !== JSON.stringify(sourceCell?.value)))
        return refuse("다른 곳에서 칸을 바꿨어요. 입력한 글을 복사하고 확인하세요.");
      // Never drop another unsaved edit when detaching this field from its old row.
      if (!host.canRefresh())
        return refuse("저장하지 않은 글이 있어요. 칸의 글을 복사하고 본문을 확인하세요.");
      const value = pending?.value;
      finish(false, false);
      return { value };
    };
    cell.append(input);
    input.focus({ preventScroll: true });
    if (atEnd) selectField(input, input.value.length);
    else selectField(input);
    if (replacement !== undefined) { replaceField(input,replacement); preview(); }
  }

  function move(key, reverse) {
    const table = grid();
    const last = current();
    if (!last) return;
    const { r0, r1, c0, c1 } = cellBounds(active);
    let row = r0;
    let column = c0;
    if (key === "Enter") row = reverse ? r0 - 1 : r1 + 1;
    else {
      column = reverse ? c0 - 1 : c1 + 1;
      if (column < 0) { column = last.columns.length - 1; row--; }
      if (column >= last.columns.length) { column = 0; row++; }
      if (row === table.rows.length) {
        select(active);
        editStructure({ axis: "row", side: "after" });
      }
    }
    if (row >= 0 && row < table.rows.length) select(gridCellAt(table, row, column));
  }

  block._selection = () => ({ ...selection });
  block._ribbonState = () => {
    const table = current();
    return table ? tableState(table, selection) : {};
  };
  block._ribbon = (command, value) => {
    field?.blur();
    const table = current();
    if (!table || field) return toast("표를 다시 선택하세요.");
    if (command === "delete") return editStructure({ axis: value });
    const structure = structureCommands.flat().find(item => item.icon === command);
    if (structure) return editStructure(structure);
    if (command === "sort") return sortRows(cellBounds(active).c0, value === "asc" ? 1 : -1);
    if (command === "fit") return autoFitColumns();
    let model;
    let coords;
    if (command === "sum") {
      const cells = sumCells(table, selection);
      const inserted = resizeExcelAxis(table, { axis: "row", index: table.rows.length, count: 1, ids: [crypto.randomUUID()] });
      if (!inserted.table) return toast("행 한도를 넘었어요. 표 크기를 줄이세요.");
      model = inserted.table;
      model.rows.at(-1).cells = cells;
      coords = [table.rows.length, selection.c0];
    } else {
      model = styleTable(table, selection, command);
      if (command === "merge") coords = [selection.r0, selection.c0];
    }
    const before = block._source;
    const after = replaceExcelTable(before, id, model);
    if (!after) return toast("셀을 바꿀 수 없어요. 병합 범위와 표 크기를 확인하세요.");
    if (before !== after) remember({ before, after, position: location(active), start: location(anchor), layout: true, coords });
  };
  grid().setAttribute("role", "grid");
  grid().setAttribute("aria-multiselectable", "true");
  select(grid().querySelector("td"), false);
  block._tableHistory = {
    editing: () => !!field,
    canUndo: () => undo.length > 0,
    canRedo: () => redo.length > 0,
    undo: () => restore(undo, redo, true),
    redo: () => restore(redo, undo, false),
  };
  registerContext(block, ({ target }) => {
    const cell = target.closest("td[data-excel-row]");
    if (!cell || field || !block.hasAttribute("data-excel-visible")) return null;
    if (!intersects(selection, cellBounds(cell))) select(cell);
    const groups = structureCommands.map(group => group.map(command => ({
      label: command.label, icon: command.icon, keys: "Alt+Shift+" + command.hint,
      danger: !command.side, run: () => editStructure(command),
    })));
    const column = cellBounds(cell).c0;
    const sort = {
      label: `${column + 1}열 정렬 · 첫 행 고정`, icon: "sort-asc",
      disabled: grid().rows.length < 3 && "정렬할 본문 행이 부족해요",
      items: [
        { label: "오름차순", icon: "sort-asc", run: () => sortRows(column, 1) },
        { label: "내림차순", icon: "sort-desc", run: () => sortRows(column, -1) },
      ],
    };
    return [[{ label: "열 너비 자동 맞춤", run: autoFitColumns }, sort], ...groups];
  });
  block.addEventListener("focusin", event => {
    if (event.target !== active && event.target.matches("td[data-excel-row]")) select(event.target, false);
  });
  block.addEventListener("pointerdown", resizeColumn);
  block.addEventListener("mousedown", event => {
    dragging = false;
    const cell = event.target.closest("td[data-excel-row]");
    if (event.button === 2 && !event.ctrlKey && cell && !field && intersects(selection, cellBounds(cell))) {
      event.preventDefault(); // Keep the selected columns when opening their context menu.
      return;
    }
    if (event.button !== 0 || !cell || field?.parentElement === cell || event.target.closest(".note-excel-resize")) return;
    event.preventDefault();
    select(cell, true, event.shiftKey ? anchor : cell);
    dragging = true;
  });
  block.addEventListener("mousemove", event => {
    if (!(event.buttons & 1)) dragging = false;
    if (!dragging) return;
    const cell = event.target.closest("td[data-excel-row]");
    if (cell && cell !== active) select(cell, true, anchor);
  });
  block.addEventListener("mouseup", () => { dragging = false; });
  block.addEventListener("focusout", event => {
    if (!block.contains(event.relatedTarget)) dragging = false;
  });
  block.addEventListener("dblclick", event => {
    const cell = event.target.closest("td[data-excel-row]");
    if (!cell || event.target.closest(".note-excel-resize")) return;
    event.stopPropagation();
    edit(cell);
  });
  function transferRange(event) {
    if (field || !block.hasAttribute("data-excel-visible") || !event.target.closest("td[data-excel-row]")) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.clipboardData) return;
    const cut = event.type === "cut";
    const table = current();
    const contents = table && copyExcelRange(table, selection);
    if (!contents) {
      toast(cut ? "선택한 범위를 잘라낼 수 없어요. 표 상태와 크기를 확인해 주세요."
        : "선택한 범위를 복사할 수 없어요. 표 상태와 크기를 확인해 주세요.", { error: true });
      return;
    }
    const before = block._source;
    const cleared = cut ? clearExcelRange(table, selection) : table;
    const after = cleared === table ? before : cleared && replaceExcelTable(before, id, cleared);
    if (!after) {
      toast("선택한 범위를 잘라낼 수 없어요. 표 상태와 크기를 확인해 주세요.", { error: true });
      return;
    }
    try {
      event.clipboardData.setData("text/plain", contents.text);
      event.clipboardData.setData("text/html", contents.html);
      event.clipboardData.setData(EXCEL_RANGE_TYPE, contents.data);
    } catch {
      toast("클립보드에 쓸 수 없어요. 복사 권한을 확인하세요.", { error: true });
      return;
    }
    if (before !== after) {
      remember({ before, after, position: location(active), range: anchor !== active, start: location(anchor) });
    }
  }
  block.addEventListener("copy", transferRange);
  block.addEventListener("cut", transferRange);
  block.addEventListener("paste", event => {
    const cell = event.target.closest("td[data-excel-row]");
    if (!cell) return;
    event.stopPropagation();
    event.preventDefault();
    if (field || !block.hasAttribute("data-excel-visible")) return;
    const payload = event.clipboardData?.getData(EXCEL_RANGE_TYPE);
    const html = !payload && event.clipboardData?.getData("text/html");
    const plan = html && planPaste({ html, keepSingleExcelCell: true });
    const excel = plan?.kind === "table" && plan.block.excel;
    const text = event.clipboardData?.getData("text/plain") ?? "";
    const table = current();
    if (!table) {
      toast("표가 바뀌었거나 같은 ID의 표가 있어 붙여넣지 못했어요.", { error: true });
      return;
    }
    const position = location(cell);
    const paste = payload
      ? options => pasteCopiedExcelRange(table, ...position, payload, options)
      : excel && (options => pasteExcelRange(table, ...position, plan.block, options));
    const result = paste ? paste() : pasteExcelTextRange(table, ...position, text);
    const before = block._source;
    const after = result.table && replaceExcelTable(before, id, result.table);
    if (!after) {
      const message = {
        bounds: "붙여넣을 범위가 표를 벗어나요.",
        merge: paste ? "붙여넣을 범위가 기존 병합 셀의 일부만 덮어요."
          : "붙여넣을 텍스트 범위가 기존 병합 셀과 겹쳐요.",
        source: "붙여넣을 범위의 크기와 각 행의 열 수를 확인해 주세요.",
        "single-cell": "일반 텍스트를 붙여넣으려면 F2로 셀을 여세요.",
      }[result.error] ?? "범위 전체를 붙여넣을 수 없어요. 복사한 범위와 표 크기를 확인해 주세요.";
      toast(message, { error: result.error !== "single-cell" });
      return;
    }
    if (before === after) return;
    const values = paste ? paste({ valuesOnly: true }) : null;
    const valuesSource = values?.table && replaceExcelTable(before, id, values.table);
    const notes = [];
    if (values?.error === "merge") notes.push("기존 병합에 값이 겹쳐 이 범위는 값만 붙일 수 없어요.");
    else if (paste && !valuesSource) notes.push("표 크기 한도로 이 범위는 값만 붙일 수 없어요.");
    const entry = { before, after, position, range: true };
    remember(entry);
    function isCurrent() {
      return block.isConnected && !field && undo.at(-1) === entry && block._source === entry.after
        && current();
    }
    showPasteChip({
      message: excel ? `Excel ${plan.block.rows.length}행 × ${plan.block.cols}열 붙여넣기`
        : payload ? "복사한 Excel 범위를 붙여넣었어요." : "텍스트 범위를 표에 붙여넣었어요.",
      notes,
      canFormat: Boolean(valuesSource && valuesSource !== after) || undefined,
      plainLabel: "값만",
      format: true,
      onFormat: (format) => {
        if (!isCurrent()) {
          hidePasteChip();
          return false;
        }
        entry.after = format ? after : valuesSource;
        show(entry.after, entry, false);
      },
      onUndo: () => {
        if (isCurrent()) restore(undo, redo, true);
      },
    });
  });
  block.addEventListener("keydown", block._gridKey = event => {
    const cell = event.target.closest("td[data-excel-row]");
    if (!cell || !block.hasAttribute("data-excel-visible")) return;
    event.stopPropagation();
    if (event.isComposing || event.keyCode === 229) {
      // A Korean letter starts here. Give it a field before the composition begins.
      if (/^Key/.test(event.code)) edit(cell);
      return;
    }
    const mod = event.ctrlKey || event.metaKey;
    const column = event.ctrlKey && event.altKey && !event.metaKey && !event.shiftKey && event.code === "Space";
    if (event.altKey && !column) {
      const command = event.shiftKey && !mod && !field && structureCommands.flat()
        .find(item => item.key === event.key);
      if (command) {
        event.preventDefault();
        editStructure(command);
      }
      return;
    }
    const key = event.key.toLowerCase();
    const fill = mod && !event.shiftKey && (key === "d" || key === "r");
    if ((mod && key === "a") || column || (event.code === "Space" && event.shiftKey)) {
      event.preventDefault();
      const { r0, c0 } = cellBounds(cell);
      const table = grid();
      const rows = key === "a" || mod;
      const cols = key === "a" || event.shiftKey;
      select(gridCellAt(table, rows ? table.rows.length - 1 : r0, cols ? current().columns.length - 1 : c0),
        true, gridCellAt(table, rows ? 0 : r0, cols ? 0 : c0));
      return;
    }
    if (mod && !fill && !Object.hasOwn(directions, event.key)) return;
    if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      move(event.key, event.shiftKey);
    } else if (event.key === "F2") {
      event.preventDefault();
      edit(cell, undefined, true);
    } else if (fill || (event.key === "Delete" && !event.shiftKey)) {
      event.preventDefault();
      const table = current();
      const area = { ...selection };
      if (fill && key === "d" && area.r0 === area.r1 && area.r0) area.r0--;
      if (fill && key === "r" && area.c0 === area.c1 && area.c0) area.c0--;
      const result = table && (fill ? fillExcelRange(table, area, key === "d" ? "down" : "right")
        : { table: clearExcelRange(table, selection) });
      if (!result?.table) {
        const message = result?.error === "merge" ? "병합 모양이 같은 행이나 열에만 채울 수 있어요."
          : "표가 바뀌었거나 같은 ID의 표가 있어 선택 범위를 수정하지 못했어요.";
        toast(message, { error: true });
        return;
      }
      if (result.table === table) return;
      const before = block._source;
      const after = replaceExcelTable(before, id, result.table);
      if (!after) {
        toast("범위 변경을 저장할 수 없어요. 표의 크기 한도를 확인해 주세요.", { error: true });
        return;
      }
      if (before === after) return;
      remember({ before, after, position: location(cell), range: fill || anchor !== cell, start: location(anchor) });
    } else if (!mod && event.key.length === 1) {
      event.preventDefault();
      edit(cell, event.key);
    } else if (event.key === "Escape" && anchor !== cell) {
      event.preventDefault();
      select(cell);
    } else if (Object.hasOwn(directions, event.key)) {
      event.preventDefault();
      const [dx, dy] = directions[event.key];
      const x = Number(cell.dataset.excelX) + dx * (dx > 0 ? cell.colSpan : 1);
      const y = cell.parentElement.rowIndex + dy * (dy > 0 ? cell.rowSpan : 1);
      const table = grid();
      if (x < 0 || y < 0 || y >= table.rows.length) return;
      const target = gridCellAt(table, mod && dy ? (dy < 0 ? 0 : table.rows.length - 1) : y,
        mod && dx ? (dx < 0 ? 0 : current().columns.length - 1) : x);
      if (target) select(target, true, event.shiftKey ? anchor : target);
    }
  });
}
