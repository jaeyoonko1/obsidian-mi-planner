// MI_Planner f04aa8c web/js/excel-table-block.js L1-495 (local adapter).
// Candidate Markdown storage for editable Excel tables. Unknown blocks stay in the Markdown source.
import { joinBlocks, segment } from "./mdblocks.js";
import { esc, escapeAttribute, excelTextFormat, needsTextFormat, sameCellBreak } from "./excel-inline.js";
import { clipboardTableText, compareTableValues, parseClipboardTable, tableSortValue } from "./note-table-model.js";
import { isExcelDimension, isExcelFillPattern, isExcelNumber, isExcelStyle } from "./paste-excel.js";

const OPEN = /^(`{3,}|~{3,})mi-excel-table[ \t]*$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const MAX_SOURCE_LENGTH = 4 * 1024 * 1024;
const MAX_ROWS = 1000;
const MAX_COLS = 60;
const MAX_CELLS = 20000;
export const EXCEL_RANGE_TYPE = "application/x-mi-excel-range";

const isRecord = (value) => Object.getPrototypeOf(value ?? false) === Object.prototype;
export const isExcelTableId = (value) => typeof value === "string" && ID.test(value);
const hasOnly = (value, keys) => Object.keys(value).every((key) => keys.includes(key));
const optionalDimension = (value) => value === undefined || value === null || isExcelDimension(value);
const validStyles = (styles) => isRecord(styles) && Object.entries(styles).every(([key, value]) => isExcelStyle(key, value));
const separator = (value) => value === null || (typeof value === "string" && value.length <= 32);

function validValue(value) {
  if (value === null) return true;
  return isRecord(value) && hasOnly(value, ["type", "raw"]) && typeof value.raw === "string"
    && (value.type === "text" || (value.type === "number" && isExcelNumber(value.raw)));
}

function validRichText(lines) {
  return Array.isArray(lines) && [...lines].every(line => Array.isArray(line) && [...line].every(run =>
    isRecord(run) && hasOnly(run, ["text", "styles", "script"]) && typeof run.text === "string" && validStyles(run.styles)
    && (run.script === undefined || run.script === "sup" || run.script === "sub")));
}

function validFill(fill) {
  return isRecord(fill) && hasOnly(fill, ["pattern", "foreground"]) && isExcelFillPattern(fill.pattern, fill.foreground);
}

const CELL_KEYS = [
  "displayText", "value", "numberFormat", "rowSpan", "colSpan",
  "styles", "richText", "fillPattern", "width", "height", "overflowRight",
];

function validCell(cell) {
  return isRecord(cell) && hasOnly(cell, CELL_KEYS)
    && typeof cell.displayText === "string" && validValue(cell.value)
    && (cell.numberFormat === undefined || cell.numberFormat === null || typeof cell.numberFormat === "string")
    && (cell.styles === undefined || validStyles(cell.styles))
    && (cell.richText === undefined || validRichText(cell.richText))
    && (cell.fillPattern === undefined || validFill(cell.fillPattern))
    && (cell.overflowRight === undefined || (Number.isInteger(cell.overflowRight)
      && cell.overflowRight > 0 && cell.overflowRight < MAX_COLS))
    && optionalDimension(cell.width) && optionalDimension(cell.height);
}

function validGrid(rows, cols) {
  const ids = new Set();
  const occupied = new Uint8Array(rows.length * cols);
  for (const [r, row] of rows.entries()) {
    if (!isRecord(row) || !hasOnly(row, ["id", "cells", "height"]) || !isExcelTableId(row.id) || ids.has(row.id)
      || !optionalDimension(row.height) || !Array.isArray(row.cells) || row.cells.length !== cols) return false;
    ids.add(row.id);
    for (const [c, cell] of row.cells.entries()) {
      if (cell === null) continue;
      if (!validCell(cell)) return false;
      const rowSpan = cell.rowSpan === undefined ? 1 : cell.rowSpan;
      const colSpan = cell.colSpan === undefined ? 1 : cell.colSpan;
      if (!Number.isInteger(rowSpan) || rowSpan < 1 || rowSpan > rows.length - r
        || !Number.isInteger(colSpan) || colSpan < 1 || colSpan > cols - c) return false;
      for (let y = r; y < r + rowSpan; y++) {
        for (let x = c; x < c + colSpan; x++) {
          const offset = y * cols + x;
          if (occupied[offset]) return false;
          occupied[offset] = 1;
        }
      }
    }
  }
  return true;
}

function validSize(rows, cols) {
  return Number.isInteger(rows) && Number.isInteger(cols) && rows > 0 && rows <= MAX_ROWS
    && cols > 0 && cols <= MAX_COLS && rows * cols <= MAX_CELLS;
}

function isSupported(table) {
  if (!isRecord(table) || !hasOnly(table, ["version", "id", "columns", "rows", "columnWidths", "numberSeparators"])
    || table.version !== 1 || !isExcelTableId(table.id)) return false;
  const { rows, columns, columnWidths, numberSeparators } = table;
  if (!Array.isArray(columns) || !Array.isArray(rows) || !validSize(rows.length, columns.length)
    || ![...columns].every(isExcelTableId)) return false;
  const columnIds = new Set(columns);
  if (columnIds.size !== columns.length) return false;
  const validWidths = columnWidths === undefined || (isRecord(columnWidths)
    && Object.entries(columnWidths).every(([id, width]) => columnIds.has(id) && isExcelDimension(width)));
  const validSeparators = numberSeparators === undefined || (isRecord(numberSeparators)
    && hasOnly(numberSeparators, ["decimal", "thousands"])
    && separator(numberSeparators.decimal) && separator(numberSeparators.thousands));
  return validWidths && validSeparators && validGrid(rows, columns.length);
}

/** Convert the projected Excel clipboard range into the candidate model. The caller assigns fresh IDs. */
export function excelTableFromPaste(block, { id, rowIds, columnIds }) {
  if (!block?.excel || !Array.isArray(block.rows) || !Array.isArray(rowIds) || !Array.isArray(columnIds)
    || !validSize(rowIds.length, columnIds.length)
    || rowIds.length !== block.rows.length || columnIds.length !== block.cols) return null;
  const { columnWidths, rowHeights, cells, numberSeparators } = block.excel;
  if (!Array.isArray(columnWidths) || columnWidths.length !== columnIds.length
    || !Array.isArray(rowHeights) || rowHeights.length !== rowIds.length || !Array.isArray(cells)) return null;
  const columns = [...columnIds];
  const widths = Object.fromEntries(columns.flatMap((key, index) =>
    columnWidths[index] == null ? [] : [[key, columnWidths[index]]]));
  const rows = rowIds.map((key, index) => ({
    id: key,
    height: rowHeights[index] ?? null,
    cells: Array(columns.length).fill(null),
  }));
  for (const { row, col, ...cell } of cells) {
    if (!Number.isInteger(row) || !Number.isInteger(col) || col < 0 || col >= columns.length
      || !rows[row] || rows[row].cells[col] !== null) return null;
    rows[row].cells[col] = cell;
  }
  const table = { version: 1, id, columns, rows, columnWidths: widths, numberSeparators };
  return isSupported(table) ? structuredClone(table) : null;
}

function readPayload(block) {
  if (block.kind !== "code" || block.src.length > MAX_SOURCE_LENGTH) return null;
  const lines = block.src.split(/\r\n?|\n/);
  const open = OPEN.exec(lines[0].replace(/^ {1,3}/, ""));
  if (!open || lines.length < 3) return null;
  const [marker] = open[1];
  const close = new RegExp(`^ {0,3}\\${marker}{${open[1].length},}[ \\t]*$`);
  if (!close.test(lines.at(-1))) return null;
  try {
    const json = lines.slice(1, -1).join("\n");
    const table = JSON.parse(json);
    // Indented fences may be nested in a list. Reserve their IDs without rewriting them.
    if (lines[0].startsWith(" ")) return { id: table?.id };
    // JSON.parse keeps only the last duplicate member. Reserve the ID but never
    // offer a lossy rewrite of the original block, including nested cell data.
    const keys = [];
    // A large table is written compact. Text that serialises back unchanged has no duplicates, and skips the slow scan.
    if (JSON.stringify(table) !== json) for (const [token] of json.matchAll(/[{}]|"(?:[^"\\]|\\.)*"\s*:?/g)) {
      if (token === "{") keys.push(new Set());
      else if (token === "}") keys.pop();
      else if (token.endsWith(":")) {
        const name = token.slice(0, -1).trimEnd();
        const key = name.includes("\\") ? JSON.parse(name) : name.slice(1, -1);
        if (keys.at(-1).has(key)) return { id: table.id };
        keys.at(-1).add(key);
      }
    }
    // Legacy display-only blocks omit the raw value. Never infer numbers.
    if (Array.isArray(table?.rows)) for (const row of table.rows) {
      if (Array.isArray(row?.cells)) for (const cell of row.cells) {
        if (isRecord(cell) && !Object.hasOwn(cell, "value")) cell.value = null;
      }
    }
    return table;
  } catch {
    return null;
  }
}

/** A readable ID reserves the name even when the grid or version cannot be rendered. */
export function inspectExcelTableBlock(block) {
  const table = readPayload(block);
  return isRecord(table) && isExcelTableId(table.id)
    ? { id: table.id, table: isSupported(table) ? table : null }
    : null;
}

function* tablesWithId(document, id) {
  for (const block of document.blocks) {
    const table = readPayload(block);
    if (isRecord(table) && table.id === id) yield { block, table };
  }
}

// An unsupported block with a readable ID also reserves the ID, so it cannot be silently shadowed.
function findBlock(document, id) {
  let match = null;
  for (const entry of tablesWithId(document, id)) {
    if (match) return null;
    match = entry;
  }
  return match && isSupported(match.table) ? match : null;
}

/** Apply a row permutation while keeping the same ordered row IDs inside each vertical merge. */
export function reorderExcelRows(table, rowIds) {
  if (!isSupported(table) || !Array.isArray(rowIds) || rowIds.length !== table.rows.length
    || new Set(rowIds).size !== rowIds.length) return null;
  const rowsById = new Map(table.rows.map(row => [row.id, row]));
  const rows = Array.from(rowIds, id => rowsById.get(id));
  if (rows.includes(undefined)) return null;
  const positions = new Map(rowIds.map((id, index) => [id, index]));
  for (const [index, row] of table.rows.entries()) {
    const span = Math.max(1, ...row.cells.map(cell => cell?.rowSpan ?? 1));
    const start = positions.get(row.id);
    for (let offset = 1; offset < span; offset++) {
      if (rowIds[start + offset] !== table.rows[index + offset].id) return null;
    }
  }
  return { ...table, rows };
}

/** Sort body rows by the selected column, keeping the first row and stable row IDs. */
export function sortExcelRows(table, column, direction) {
  if (!isSupported(table) || !table.columns.includes(column) || (direction !== 1 && direction !== -1)) return null;
  const index = table.columns.indexOf(column);
  const rows = table.rows.slice(1).map(row => {
    const cell = row.cells[index];
    const text = cell?.value?.type === "number" ? cell.value.raw : cell?.displayText ?? "";
    return { row, key: tableSortValue(text, cell?.value?.type === "text") };
  }).sort((a, b) => compareTableValues(a.key, b.key, direction)).map(({ row }) => row);
  if (rows.every((row, index) => row === table.rows[index + 1])) return table;
  return reorderExcelRows(table, [table.rows[0].id, ...rows.map(row => row.id)]);
}

/** Insert or remove a contiguous band, leaving surviving row and column IDs in place. */
export function resizeExcelAxis(table, { axis, index, count, ids }) {
  if ((axis !== "row" && axis !== "column") || !isSupported(table)) return { error: "invalid" };
  const byRow = axis === "row";
  const inserting = ids !== undefined;
  const oldIds = byRow ? table.rows.map(row => row.id) : table.columns;
  if (!Number.isInteger(index) || !Number.isInteger(count) || count < 1 || index < 0
    || index + (inserting ? 0 : count) > oldIds.length) return { error: "invalid" };
  const length = oldIds.length + (inserting ? count : -count);
  if (length === 0) return { error: "last" };
  if (!validSize(byRow ? length : table.rows.length, byRow ? table.columns.length : length)) {
    return { error: "limit" };
  }
  if (inserting && (!Array.isArray(ids) || ids.length !== count
    || ![...ids].every(isExcelTableId) || new Set([...oldIds, ...ids]).size !== length)) {
    return { error: "invalid" };
  }

  const spanKey = byRow ? "rowSpan" : "colSpan";
  const rows = [];
  for (const [y, row] of table.rows.entries()) {
    const cells = [...row.cells];
    for (const [x, cell] of cells.entries()) {
      if (!cell) continue;
      const start = byRow ? y : x;
      const span = cell[spanKey] ?? 1;
      const end = start + span;
      if (inserting && start < index && index < end) {
        cells[x] = { ...cell, [spanKey]: span + count };
      } else if (!inserting && start < index + count && index < end
        && (start < index || end > index + count)) {
        return { error: "merge" };
      }
    }
    if (!byRow) cells.splice(index, inserting ? 0 : count, ...Array(inserting ? count : 0).fill(null));
    rows.push({ ...row, cells });
  }

  const result = { ...table, rows };
  if (byRow) {
    const added = inserting ? ids.map(id => ({ id, cells: Array(table.columns.length).fill(null) })) : [];
    rows.splice(index, inserting ? 0 : count, ...added);
  } else {
    const columns = [...table.columns];
    columns.splice(index, inserting ? 0 : count, ...(ids ?? []));
    result.columns = columns;
    if (table.columnWidths) {
      const widths = { ...table.columnWidths };
      if (inserting) {
        const near = Math.min(index, oldIds.length - 1);
        const neighbor = [oldIds[near], oldIds[near - 1]]
          .find(id => id !== undefined && Object.hasOwn(widths, id));
        if (neighbor !== undefined) {
          for (const id of ids) widths[id] = widths[neighbor];
        }
      } else {
        for (const id of oldIds.slice(index, index + count)) delete widths[id];
      }
      result.columnWidths = widths;
    }
  }
  return serializeExcelTable(result) === null ? { error: "limit" } : { table: result };
}

function withCellValue(cell, displayText, value) {
  const replacement = { ...cell, displayText, value };
  if (cell?.displayText !== displayText || (displayText === "" && value === null)) delete replacement.richText;
  return replacement;
}

/** Edit a cell by stable IDs. A covered coordinate must be edited through its merge anchor. */
export function editExcelCell(table, rowId, columnId, { displayText, value }) {
  if (!isSupported(table) || typeof displayText !== "string" || !validValue(value)) return null;
  const y = table.rows.findIndex(row => row.id === rowId);
  const x = table.columns.indexOf(columnId);
  if (y < 0 || x < 0) return null;
  const row = table.rows[y];
  const cell = row.cells[x];
  if (cell === null) {
    for (let r = 0; r <= y; r++) {
      for (let c = 0; c <= x; c++) {
        const anchor = table.rows[r].cells[c];
        if (anchor && r + (anchor.rowSpan ?? 1) > y && c + (anchor.colSpan ?? 1) > x) return null;
      }
    }
  }
  const edited = replaceCell(table, y, x, displayText, value);
  return serializeExcelTable(edited) === null ? null : edited;
}

// Only the mounted, validated grid can supply a visible anchor.
export function editDisplayedCell(table, rowId, columnId, text) {
  const y = table.rows.findIndex(row => row.id === rowId);
  const x = table.columns.indexOf(columnId);
  return y >= 0 && x >= 0 ? replaceCell(table, y, x, text, null) : null;
}

function replaceCell(table, y, x, displayText, value) {
  const row = table.rows[y];
  const cell = row.cells[x];
  const rows = [...table.rows];
  rows[y] = { ...row, cells: [...row.cells] };
  rows[y].cells[x] = withCellValue(cell, displayText, value);
  return { ...table, rows };
}

function validRange(table, { r0, r1, c0, c1 }) {
  return isSupported(table) && [r0, r1, c0, c1].every(Number.isInteger)
    && r0 >= 0 && c0 >= 0 && r1 >= r0 && c1 >= c0 && r1 < table.rows.length && c1 < table.columns.length;
}

function includesWholeMerges(table, { r0, r1, c0, c1 }) {
  for (let r = 0; r <= r1; r++) {
    for (let c = 0; c <= c1; c++) {
      const cell = table.rows[r].cells[c];
      if (!cell) continue;
      const lastRow = r + (cell.rowSpan ?? 1) - 1;
      const lastColumn = c + (cell.colSpan ?? 1) - 1;
      if (lastRow >= r0 && lastColumn >= c0 && (r < r0 || c < c0 || lastRow > r1 || lastColumn > c1)) return false;
    }
  }
  return true;
}

/** Clear the values of the anchors in a worksheet rectangle, keeping all cell formatting. */
export function clearExcelRange(table, range) {
  if (!validRange(table, range)) return null;
  const { r0, r1, c0, c1 } = range;
  let changed = false;
  const rows = table.rows.map((row, y) => {
    if (y < r0 || y > r1) return row;
    let cells;
    for (let x = c0; x <= c1; x++) {
      const cell = row.cells[x];
      if (!cell || !(cell.displayText || cell.value || cell.richText)) continue;
      cells ??= [...row.cells];
      cells[x] = withCellValue(cell, "", null);
    }
    if (!cells) return row;
    changed = true;
    return { ...row, cells };
  });
  return changed ? { ...table, rows } : table;
}

function validClipboardGrid(cells) {
  const width = cells?.[0]?.length;
  return Array.isArray(cells) && validSize(cells.length, width)
    && validGrid(cells.map((row, i) => ({ id: `r${i}`, cells: row })), width);
}

/** Copy the cells, excluding any neighbor covered only by the visual text overflow. */
export function copyExcelRange(table, range) {
  if (!validRange(table, range) || !includesWholeMerges(table, range)) return null;
  const { r0, r1, c0, c1 } = range;
  const cells = table.rows.slice(r0, r1 + 1).map(row => row.cells.slice(c0, c1 + 1));
  if (!validClipboardGrid(cells)) return null;
  const data = JSON.stringify({ version: 1, cells });
  if (data.length > MAX_SOURCE_LENGTH) return null;
  return { data, text: clipboardTableText(cells.map(row => row.map(cell => cell?.displayText ?? ""))),
    html: excelClipboardDocument(rangeHtml(table, range)) };
}

// Formats and separators retain Office's original CSS quoting. Unlike cell styles,
// they are free strings in v1. Allow a single CSS value, never another declaration.
function officeValue(value) {
  return value && !/[\0\r\n\f]/.test(value)
    && /^(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|(?:[\p{L}\d _.,%#$@+\-/:?[\]]|\\.)+)$/u.test(value) ? value : "";
}

function styleAttribute(styles) {
  // A newline can terminate a quoted font name before the closing quote.
  const css = Object.entries(styles).filter(([, value]) => value && !/[\0\r\n\f]/.test(value))
    .map(([name, value]) => name + ":" + value);
  return css.length ? ' style="' + escapeAttribute(css.join(";")) + '"' : "";
}

function copyText(text) {
  const html = esc(text).replace(/\r\n?|\n/g, sameCellBreak);
  return /(^|\n) | {2}|\t| ($|\r?\n)/.test(text) ? '<span style="white-space:pre-wrap">' + html + '</span>' : html;
}

function cellHtml(cell) {
  if (!cell) return "<td></td>";
  const { value, displayText, richText, styles, fillPattern, width, height, rowSpan, colSpan } = cell;
  const number = value?.type === "number";
  const raw = value ? ' x:' + (number ? "num" : "str") + '="' + escapeAttribute(value.raw) + '"' : "";
  const format = officeValue(cell.numberFormat);
  const protect = !number && (needsTextFormat(displayText) || (value && (!format || needsTextFormat(value.raw))));
  const css = styleAttribute({ ...styles, width: points(width), height: points(height),
    "mso-pattern": fillPattern && fillPattern.foreground + " " + fillPattern.pattern,
    "mso-number-format": protect ? excelTextFormat : format });
  const spans = (rowSpan > 1 ? ' rowspan="' + rowSpan + '"' : "") + (colSpan > 1 ? ' colspan="' + colSpan + '"' : "");
  const content = richText ? richText.map(line => line.map(run => {
    const tag = run.script || "span";
    // The reader normalizes <u> and <s> to the CSS longhand. Office uses the shorthand.
    const { "text-decoration-line": lines, ...font } = run.styles;
    if (lines) font["text-decoration"] = lines;
    return "<" + tag + styleAttribute(font) + ">" + copyText(run.text) + "</" + tag + ">";
  }).join("")).join(sameCellBreak) : copyText(displayText);
  return "<td" + spans + raw + css + ">" + content + "</td>";
}

// Excel divides pixel sizes by the display scale (88px becomes 44px at 200%). Points keep their size.
const points = (value) => value && value.replace(/^([\d.]+)(?:px)?$/i, (_, size) => +(size * 0.75).toFixed(3) + "pt");

function sizeAttribute(name, value) {
  if (!value) return "";
  const size = points(value);
  const pixels = Math.round(parseFloat(size) * 4 / 3);
  return ' ' + name + '="' + pixels + '" style="' + name + ':' + size + '"';
}

// Only called with a validated table and whole merges. A null outside a merge
// still needs a td so the next value stays in its original column.
function rangeHtml(table, { r0, r1, c0, c1 }) {
  const separators = table.numberSeparators;
  const css = styleAttribute({ "border-collapse": "collapse",
    "mso-displayed-decimal-separator": officeValue(separators?.decimal),
    "mso-displayed-thousand-separator": officeValue(separators?.thousands) });
  let html = "<table" + css + ">";
  const coveredUntil = new Uint16Array(table.columns.length);
  for (let c = c0; c <= c1; c++) {
    const id = table.columns[c];
    const width = table.columnWidths && Object.hasOwn(table.columnWidths, id) && table.columnWidths[id];
    html += "<col" + sizeAttribute("width", width) + ">";
  }
  for (let r = r0; r <= r1; r++) {
    const row = table.rows[r];
    html += "<tr" + sizeAttribute("height", row.height) + ">";
    for (let c = c0; c <= c1; c++) {
      if (coveredUntil[c] > r) continue;
      const cell = row.cells[c];
      html += cellHtml(cell);
      if (cell?.rowSpan > 1 || cell?.colSpan > 1) {
        coveredUntil.fill(r + (cell.rowSpan ?? 1), c, c + (cell.colSpan ?? 1));
      }
    }
    html += "</tr>";
  }
  return html + "</table>";
}

export function excelTableBlockHtml(block) {
  const table = inspectExcelTableBlock(block)?.table;
  return table && rangeHtml(table, { r0: 0, r1: table.rows.length - 1, c0: 0, c1: table.columns.length - 1 });
}

export function excelClipboardDocument(html) {
  return '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="utf-8"></head><body>'
    + html + "</body></html>";
}

export function pasteCopiedExcelRange(table, rowId, columnId, data, { valuesOnly = false } = {}) {
  if (data.length > MAX_SOURCE_LENGTH) return { error: "source" };
  let payload;
  try {
    payload = JSON.parse(data);
  } catch {
    return { error: "source" };
  }
  if (payload?.version !== 1 || !validClipboardGrid(payload.cells)) return { error: "source" };
  const { cells } = payload;
  return replaceExcelRange(table, rowId, columnId, cells.length, cells[0].length, valuesOnly, () => cells);
}

/** Repeat the first row or column while keeping the selection's existing merge layout. */
export function fillExcelRange(table, range, direction) {
  if (!validRange(table, range) || !["down", "right"].includes(direction)) return { error: "source" };
  if (!includesWholeMerges(table, range)) return { error: "merge" };
  const { r0, r1, c0, c1 } = range;
  const down = direction === "down";
  if (down ? r0 === r1 : c0 === c1) return { table };
  const rows = [...table.rows];
  for (let r = r0; r <= r1; r++) {
    const cells = [...rows[r].cells];
    for (let c = c0; c <= c1; c++) {
      const from = table.rows[down ? r0 : r].cells[down ? c : c0];
      const to = cells[c];
      if ((from?.rowSpan ?? 1) !== (to?.rowSpan ?? 1)
        || (from?.colSpan ?? 1) !== (to?.colSpan ?? 1)) return { error: "merge" };
      cells[c] = from;
    }
    rows[r] = { ...rows[r], cells };
  }
  return { table: { ...table, rows } };
}

/** Replace a rectangle of cells without resizing the destination or changing its IDs. */
export function pasteExcelRange(table, rowId, columnId, block, { valuesOnly = false } = {}) {
  if (!block?.excel || !Array.isArray(block.rows) || block.truncated) return { error: "source" };
  return replaceExcelRange(table, rowId, columnId, block.rows.length, block.cols, valuesOnly, ids =>
    excelTableFromPaste(block, ids)?.rows.map(row => row.cells));
}

/** Import a rectangular clipboard range as literal display strings without inferring numbers. */
export function pasteExcelTextRange(table, rowId, columnId, text) {
  if (text.length > MAX_SOURCE_LENGTH) return { error: "source" };
  const grid = parseClipboardTable(text, MAX_CELLS);
  const width = grid?.[0].length;
  if (!width || width > MAX_COLS || grid.some(row => row.length !== width)) return { error: "source" };
  if (grid.length === 1 && width === 1) return { error: "single-cell" };
  return replaceExcelRange(table, rowId, columnId, grid.length, width, true, () =>
    grid.map(row => row.map(displayText => displayText ? { displayText, value: null } : null)));
}

function replaceExcelRange(table, rowId, columnId, height, width, valuesOnly, readCells) {
  if (!isSupported(table)) return { error: "source" };
  const y = table.rows.findIndex(row => row.id === rowId);
  const x = table.columns.indexOf(columnId);
  if (!validSize(height, width)) return { error: "source" };
  const bottom = y + height;
  const right = x + width;
  if (y < 0 || x < 0 || bottom > table.rows.length || right > table.columns.length) {
    return { error: "bounds" };
  }
  const covered = valuesOnly ? new Uint8Array(height * width) : null;
  for (let r = 0; r < bottom; r++) {
    for (let c = 0; c < right; c++) {
      const cell = table.rows[r].cells[c];
      if (!cell) continue;
      const endRow = r + (cell.rowSpan ?? 1);
      const endColumn = c + (cell.colSpan ?? 1);
      if (endRow > y && endColumn > x && (r < y || c < x || endRow > bottom || endColumn > right)) {
        return { error: "merge" };
      }
      if (!covered || r < y || c < x) continue;
      for (let ry = r; ry < endRow; ry++) {
        for (let cx = c; cx < endColumn; cx++) {
          if (ry !== r || cx !== c) covered[(ry - y) * width + cx - x] = 1;
        }
      }
    }
  }
  const source = readCells({
    id: table.id,
    rowIds: table.rows.slice(y, bottom).map(row => row.id),
    columnIds: table.columns.slice(x, right),
  });
  if (!source) return { error: "source" };
  const rows = [...table.rows];
  for (const [offset, row] of source.entries()) {
    const destination = rows[y + offset];
    const cells = [...destination.cells];
    for (const [c, cell] of row.entries()) {
      if (!valuesOnly) {
        cells[x + c] = cell;
      } else if (covered[offset * width + c]) {
        if (cell?.displayText || cell?.value) return { error: "merge" };
      } else if (cell || cells[x + c]) {
        cells[x + c] = withCellValue(cells[x + c], cell?.displayText ?? "", cell?.value ?? null);
      }
    }
    rows[y + offset] = { ...destination, cells };
  }
  return { table: { ...table, rows } };
}

export function readExcelTable(markdown, id) {
  return isExcelTableId(id) ? findBlock(segment(markdown), id)?.table ?? null : null;
}

export function serializeExcelTable(table, eol = "\n") {
  if (!isSupported(table) || !["\n", "\r\n", "\r"].includes(eol)) return null;
  return encodeTable(table, eol);
}

// Only for a validated model with a display-only change.
export function encodeTable(table, eol) {
  const json = table.rows.length * table.columns.length > 10000
    ? JSON.stringify(table) : JSON.stringify(table, null, 2).replaceAll("\n", eol);
  const source = ["```mi-excel-table", json, "```"].join(eol);
  return source.length <= MAX_SOURCE_LENGTH ? source : null;
}

/** Replace one unambiguous table with the same ID, preserving every other block and separator. */
export function replaceExcelTable(markdown, id, replacement) {
  if (!isExcelTableId(id) || replacement?.id !== id) return null;
  const document = segment(markdown);
  const match = findBlock(document, id);
  if (!match) return null;
  const eol = match.block.src.match(/\r\n?|\n/)[0];
  const source = serializeExcelTable(replacement, eol);
  if (source === null) return null;
  match.block.src = source;
  return joinBlocks(document);
}
