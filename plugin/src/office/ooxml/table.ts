import { EMU_PER_PX } from "../pptx/types";
import { boolAttr, child, children } from "../pptx/xml";
import { A_NS } from "./tree";

/**
 * Row and column surgery on a:tbl.
 *
 * OOXML tables are a dense grid: every position has an a:tc, and a merged cell
 * is expressed by the top-left cell carrying gridSpan/rowSpan while the covered
 * positions stay in the document marked hMerge/vMerge. Keeping that invariant is
 * what every operation here is really about — a table with a missing a:tc opens
 * as "repair needed".
 */

export function tableOf(shapeSource: Element): Element | null {
	const graphicData = child(child(shapeSource, "graphic"), "graphicData");
	return child(graphicData, "tbl");
}

export function tableRows(tbl: Element): Element[] {
	return children(tbl, "tr");
}

export function rowCells(tr: Element): Element[] {
	return children(tr, "tc");
}

export function gridColumns(tbl: Element): Element[] {
	return children(child(tbl, "tblGrid"), "gridCol");
}

/** An empty cell that copies a neighbour's borders and fill. */
function blankCell(doc: Document, template: Element | null): Element {
	const tc = doc.createElementNS(A_NS, "a:tc");
	const txBody = doc.createElementNS(A_NS, "a:txBody");
	txBody.appendChild(doc.createElementNS(A_NS, "a:bodyPr"));
	txBody.appendChild(doc.createElementNS(A_NS, "a:lstStyle"));
	const para = doc.createElementNS(A_NS, "a:p");
	// Carry the neighbour's end-of-paragraph run properties so typing into the new
	// cell comes out in the table's font rather than a bare default.
	const templateEnd = template ? child(child(child(template, "txBody"), "p"), "endParaRPr") : null;
	if (templateEnd) para.appendChild(templateEnd.cloneNode(true));
	txBody.appendChild(para);
	tc.appendChild(txBody);

	const templatePr = template ? child(template, "tcPr") : null;
	tc.appendChild(
		templatePr
			? (templatePr.cloneNode(true) as Element)
			: doc.createElementNS(A_NS, "a:tcPr"),
	);
	return tc;
}

// Insertions already have their blank stripe. For deletions the old anchor
// is still available to promote into the surviving rectangle.
function adjustMerges(tbl: Element, index: number, column: boolean, insert: boolean): void {
	const grid = tableRows(tbl).map(rowCells);
	const span = column ? "gridSpan" : "rowSpan";
	const flag = column ? "hMerge" : "vMerge";
	for (const [r, row] of grid.entries()) {
		for (const [c, tc] of row.entries()) {
			const start = column ? c : r;
			if (start > index || (insert && start === index)) continue;
			if (boolAttr(tc, "hMerge") || boolAttr(tc, "vMerge")) continue;
			const size = Number(tc.getAttribute(span) ?? 1);
			if (size <= 1 || start + size <= index) continue;
			const next = size + (insert ? 1 : -1);
			const crossSpan = column ? "rowSpan" : "gridSpan";
			const crossFlag = column ? "vMerge" : "hMerge";
			const width = Number(tc.getAttribute(crossSpan) ?? 1);
			for (let i = 0; i < width; i++) {
				const first = column ? grid[r + i]?.[c] : row[c + i];
				if (!first) break;
				if (next === 1) first.removeAttribute(span);
				else first.setAttribute(span, String(next));
				const target = insert ? index : index + 1;
				const covered = column ? grid[r + i]?.[target] : grid[target]?.[c + i];
				if (!covered) continue;
				if (!insert && start === index) covered.replaceWith(first.cloneNode(true));
				if (insert) {
					covered.setAttribute(flag, "1");
					if (i) covered.setAttribute(crossFlag, "1");
					else if (width > 1) covered.setAttribute(crossSpan, String(width));
				}
			}
		}
	}
}

export function insertRow(tbl: Element, at: number, copyFrom: number): boolean {
	const rows = tableRows(tbl);
	const template = rows[Math.max(0, Math.min(rows.length - 1, copyFrom))];
	if (!template) return false;
	const doc = tbl.ownerDocument;

	const tr = doc.createElementNS(A_NS, "a:tr");
	const height = template.getAttribute("h");
	if (height) tr.setAttribute("h", height);
	for (const cell of rowCells(template)) {
		const copy = blankCell(doc, cell);
		const span = cell.getAttribute("gridSpan");
		if (span) copy.setAttribute("gridSpan", span);
		if (boolAttr(cell, "hMerge")) copy.setAttribute("hMerge", "1");
		tr.appendChild(copy);
	}

	const anchor = rows[at] ?? null;
	tbl.insertBefore(tr, anchor);
	adjustMerges(tbl, at, false, true);
	return true;
}

export function deleteRow(tbl: Element, index: number): boolean {
	const rows = tableRows(tbl);
	if (rows.length <= 1 || !rows[index]) return false;
	adjustMerges(tbl, index, false, false);
	tbl.removeChild(rows[index]);
	return true;
}

export function insertColumn(tbl: Element, at: number, copyFrom: number): boolean {
	const grid = child(tbl, "tblGrid");
	const columns = gridColumns(tbl);
	const template = columns[Math.max(0, Math.min(columns.length - 1, copyFrom))];
	if (!grid || !template) return false;
	const doc = tbl.ownerDocument;

	// Take the new column's width out of the one it was copied from, so the table
	// keeps its overall width instead of growing off the slide.
	const width = Number(template.getAttribute("w") ?? 0);
	const half = Math.max(Math.round(width / 2), Math.round(0.25 * EMU_PER_PX));
	template.setAttribute("w", String(Math.max(half, width - half)));

	const col = doc.createElementNS(A_NS, "a:gridCol");
	col.setAttribute("w", String(half));
	grid.insertBefore(col, columns[at] ?? null);

	for (const tr of tableRows(tbl)) {
		const cells = rowCells(tr);
		const neighbour = cells[Math.max(0, Math.min(cells.length - 1, copyFrom))] ?? null;
		tr.insertBefore(blankCell(doc, neighbour), cells[at] ?? null);
	}
	adjustMerges(tbl, at, true, true);
	return true;
}

export function deleteColumn(tbl: Element, index: number): boolean {
	const grid = child(tbl, "tblGrid");
	const columns = gridColumns(tbl);
	if (!grid || columns.length <= 1 || !columns[index]) return false;

	// Give the removed width back to a neighbour rather than shrinking the table.
	const removed = Number(columns[index].getAttribute("w") ?? 0);
	const neighbour = columns[index + 1] ?? columns[index - 1];
	if (neighbour) {
		neighbour.setAttribute("w", String(Number(neighbour.getAttribute("w") ?? 0) + removed));
	}
	adjustMerges(tbl, index, true, false);
	grid.removeChild(columns[index]);

	for (const tr of tableRows(tbl)) {
		const cells = rowCells(tr);
		if (cells[index]) tr.removeChild(cells[index]);
	}
	return true;
}

export interface CellRange {
	r0: number;
	c0: number;
	r1: number;
	c1: number;
}

export function normaliseRange(range: CellRange): CellRange {
	return {
		r0: Math.min(range.r0, range.r1),
		c0: Math.min(range.c0, range.c1),
		r1: Math.max(range.r0, range.r1),
		c1: Math.max(range.c0, range.c1),
	};
}

/**
 * Merge a rectangle of cells into the one at its top-left.
 *
 * The covered cells stay in the document — that is how OOXML represents a merge —
 * but are flagged, and their text is folded into the surviving cell so nothing
 * the user typed silently disappears.
 */
export function mergeCells(tbl: Element, range: CellRange): boolean {
	const box = normaliseRange(range);
	if (box.r0 === box.r1 && box.c0 === box.c1) return false;
	const rows = tableRows(tbl);
	const anchor = rowCells(rows[box.r0] ?? tbl)[box.c0];
	if (!anchor) return false;

	const body = child(anchor, "txBody");
	if (!body) return false;
	// A partial overlap would leave the old anchor outside the new merge.
	for (let r = box.r0; r <= box.r1; r++) {
		const cells = rowCells(rows[r]);
		for (let c = box.c0; c <= box.c1; c++) {
			const tc = cells[c];
			if (!tc || (c === box.c0 && boolAttr(tc, "hMerge")) || (r === box.r0 && boolAttr(tc, "vMerge")) ||
				c + Number(tc.getAttribute("gridSpan") ?? 1) > box.c1 + 1 ||
				r + Number(tc.getAttribute("rowSpan") ?? 1) > box.r1 + 1) return false;
		}
	}
	splitCells(tbl, box);
	for (let r = box.r0; r <= box.r1; r++) {
		const cells = rowCells(rows[r] ?? tbl);
		for (let c = box.c0; c <= box.c1; c++) {
			const tc = cells[c];
			if (!tc) continue;
			if (tc !== anchor) {
				const source = child(tc, "txBody");
				if (source && source.querySelector("r, fld, br, m, AlternateContent")) {
					for (const para of children(source, "p")) body.insertBefore(para, child(body, "extLst"));
					source.insertBefore(tbl.ownerDocument.createElementNS(A_NS, "a:p"), child(source, "extLst"));
				}
			}
			if (r > box.r0) tc.setAttribute("vMerge", "1");
			else if (box.r1 > r) tc.setAttribute("rowSpan", String(box.r1 - r + 1));
			if (c > box.c0) tc.setAttribute("hMerge", "1");
			else if (box.c1 > c) tc.setAttribute("gridSpan", String(box.c1 - c + 1));
		}
	}

	return true;
}

/** Undo a merge, leaving every covered position an ordinary empty cell. */
export function splitCells(tbl: Element, range: CellRange): boolean {
	const box = normaliseRange(range);
	const grid = tableRows(tbl).map(rowCells);
	let changed = false;
	for (let r = 0; r <= box.r1 && r < grid.length; r++) {
		for (let c = 0; c <= box.c1 && c < grid[r].length; c++) {
			const tc = grid[r][c];
			if (boolAttr(tc, "hMerge") || boolAttr(tc, "vMerge")) continue;
			const span = Number(tc.getAttribute("gridSpan") ?? 1);
			const rowSpan = Number(tc.getAttribute("rowSpan") ?? 1);
			if ((span <= 1 && rowSpan <= 1) || r + rowSpan <= box.r0 || c + span <= box.c0) continue;
			changed = true;
			for (const row of grid.slice(r, r + rowSpan)) {
				for (const cell of row.slice(c, c + span)) {
					for (const attr of ["gridSpan", "rowSpan", "hMerge", "vMerge"]) cell.removeAttribute(attr);
				}
			}
		}
	}
	return changed;
}

/** The a:tc at a grid position, or null. */
export function cellAt(tbl: Element, row: number, column: number): Element | null {
	const tr = tableRows(tbl)[row];
	if (!tr) return null;
	return rowCells(tr)[column] ?? null;
}

export function scaledSizes(values: number[], extent: number): number[] {
	const total = values.reduce((sum, value) => sum + value, 0);
	let offset = 0, previous = 0;
	return values.map((value, index) => {
		offset += value;
		const edge = Math.round(extent * (total ? offset / total : (index + 1) / values.length));
		const size = edge - previous;
		previous = edge;
		return size;
	});
}

export function resizeBoundary(values: number[], index: number, delta: number, column: boolean): number[] {
	const sizes = values.slice();
	const paired = column && index + 1 < sizes.length;
	const min = Math.min(6, sizes[index]);
	const change = Math.max(min - sizes[index], Math.min(delta, paired ? Math.max(0, sizes[index+1] - 6) : Infinity));
	sizes[index] += change;
	if (paired) sizes[index+1] -= change;
	return sizes;
}

export function writeTableSizes(tbl: Element, column: boolean, extent: number, sizes?: number[]): void {
	const nodes = column ? gridColumns(tbl) : tableRows(tbl);
	const attr = column ? "w" : "h";
	const values = sizes ?? nodes.map(node => Number(node.getAttribute(attr)));
	const scaled = scaledSizes(values, extent);
	nodes.forEach((node, i) => {
		if (Number(node.getAttribute(attr)) !== scaled[i]) node.setAttribute(attr, String(scaled[i]));
	});
}
