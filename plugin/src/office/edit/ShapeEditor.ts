import { EMU_PER_PX, type Frame, type Shape, type TableShape } from "../pptx/types";
import { resizeBoundary, tableOf, writeTableSizes } from "../ooxml/table";
import { connectorSvg } from "../render/connector";
import { child } from "../pptx/xml";
import { shapeRegistry } from "../render/renderSlide";
import type { CommandContext } from "./commands";
import { deleteSelection } from "./commands";
import { duplicateAt, fitSavedTextBox, placeDrawing, startTextBox, type DrawingTool } from "./insertCommands";
import type { DeckEditor } from "./DeckEditor";
import {
	DRAG_THRESHOLD,
	drawnFrame,
	connectionSites,
	lineEndpoints,
	lineFrame,
	mappedAnchor,
	type Point,
	type HandleId,
	HANDLES,
	MIN_SIZE,
	ROTATE_SNAP,
	SNAP,
	applyToModel,
	bestSnap,
	moveOffset,
	contained,
	nudgeStep,
	rotatedResize,
	sameFrame,
	unionFrame,
} from "./dragMath";
import { type Connection, type End, writeConnection, writeEndpoints, writeFrame, writeRotation } from "./geometryWrite";
import { applyLive } from "./liveFrame";
import { SelectionOverlay } from "./SelectionOverlay";
import type { PartsPatch } from "./History";
import type { Selection } from "./Selection";

export interface ShapeEditorOptions {
	selection: Selection;
	editor: DeckEditor;
	/** False while a text box is being edited, so the two never fight over a drag. */
	isEnabled: () => boolean;
	/** Current CSS scale of the slide element, for converting pointer deltas. */
	getScale: () => number;
	getContext: () => CommandContext | null;
	onContextMenu: (event: MouseEvent) => void;
	/** Enter or F2 on a shape that holds text. */
	onEditText?: (shapeId: string) => void;
	onTextClick?: (box: HTMLElement, event: PointerEvent) => void;
	/**
	 * A printable key pressed on a selected shape, which retypes its text.
	 * Returns false when the shape holds no editable text, so the key can fall
	 * through to whatever else wanted it.
	 */
	onTypeText?: (shapeId: string, text: string) => boolean;
	/** Leave text editing, because this press was aimed at the shape itself. */
	onLeaveText?: () => void;
	/** Called when a click lands on a table cell, so the table editor can follow. */
	onCellPointerDown?: (shape: Shape, row: number, column: number, additive: boolean) => void;
	/** User guides to snap against, alongside the other shapes and the slide. */
	extraGuides?: () => { xs: number[]; ys: number[] };
	/** Gives the guide controller first refusal on a press, so guides can be dragged. */
	claimPointer?: (event: PointerEvent) => boolean;
}

interface DragItem {
	shape: Shape;
	el: HTMLElement;
	start: Frame;
}

interface DragBase {
	pointerId: number;
	originX: number;
	originY: number;
	items: DragItem[];
	before: PartsPatch;
	moved: boolean;
	frames: Map<string, Frame>;
	linked?: ((reset: boolean) => void)[];
}

interface ShapePress {
	kind: "press";
	pointerId: number;
	originX: number;
	originY: number;
	moved: boolean;
	shape: Shape;
	box: HTMLElement | null;
	cell: HTMLElement | null;
	selectOnly: boolean;
	toggle: boolean;
	copy: boolean;
}

interface MoveDrag extends DragBase {
	kind: "move";
	guides: { xs: number[]; ys: number[] };
	bounds: Frame;
	copies: HTMLElement[];
}

interface ResizeDrag extends DragBase {
	kind: "resize";
	handle: HandleId;
	/** Union of the starting frames: what the handles actually resize. */
	bounds: Frame;
	guides: { xs: number[]; ys: number[] };
}

interface RotateDrag extends DragBase {
	kind: "rotate";
	centerX: number;
	centerY: number;
	startAngle: number;
	originalTransform: string;
	rotations: Map<string, number>;
}

interface MarqueeDrag {
	kind: "marquee";
	pointerId: number;
	originX: number;
	originY: number;
	additive: boolean;
	baseIds: string[];
	moved: boolean;
}

interface DrawingDrag {
	kind: "draw";
	tool: DrawingTool;
	start: Point;
	connection: Connection | null;
	originX: number;
	originY: number;
	pointerId: number;
	moved: boolean;
}

interface TableEdge {
	id: string;
	index: number;
	column: boolean;
}

interface TableDrag extends TableEdge {
	kind: "table";
	pointerId: number;
	originX: number;
	originY: number;
	moved: boolean;
	shape: TableShape;
	el: HTMLElement;
	sizes: number[];
	preview: number[];
}

interface EndpointDrag {
	kind: "endpoint";
	end: End;
	shape: Shape;
	fixed: Point;
	pointerId: number;
	originX: number;
	originY: number;
	moved: boolean;
}

type Drag = EndpointDrag | TableDrag | DrawingDrag | ShapePress | MoveDrag | ResizeDrag | RotateDrag | MarqueeDrag;

/**
 * Direct manipulation on the slide: select, multi-select, move, resize, rotate.
 *
 * All geometry is computed in slide coordinates — pointer deltas are divided by
 * the view's zoom — so dragging feels the same at any zoom and the numbers
 * written into the XML never depend on how the deck was being viewed.
 */
export class ShapeEditor {
	private slideEl: HTMLElement | null = null;
	private tool: DrawingTool | null = null;
	private drag: Drag | null = null;
	private readonly overlay: SelectionOverlay;

	constructor(private readonly options: ShapeEditorOptions) {
		this.overlay = new SelectionOverlay(options.getScale);
		options.selection.onChange(() => this.syncOverlay());
	}

	attach(slideEl: HTMLElement): void {
		// A translated group coordinate space can extend far outside its visible
		// group. Only the children and the group frame should intercept presses.
		for (const inner of slideEl.querySelectorAll<HTMLElement>(".pptx-group > div")) {
			inner.style.pointerEvents = "none";
			for (const kid of Array.from(inner.children)) {
				if (kid.instanceOf(HTMLElement)) kid.style.pointerEvents = "auto";
			}
		}
		slideEl.addEventListener("input", this.onTextInput);
		slideEl.addEventListener("pointerdown", this.onPointerDown);
		slideEl.addEventListener("pointermove", this.onHover);
		slideEl.addEventListener("pointerleave", this.clearCursor);
		slideEl.addEventListener("dblclick", this.onDoubleClick, true);
		slideEl.addEventListener("contextmenu", this.onContextMenu);
	}

	/**
	 * The empty space around the slide.
	 *
	 * A lasso meant to take in the shapes along the slide's edge naturally
	 * starts outside it, which used to do nothing at all: the only place a
	 * marquee could begin was on the slide's own background.
	 */
	attachBackdrop(el: HTMLElement): void {
		el.addEventListener("pointerdown", this.onBackdropPointerDown);
	}

	detachBackdrop(el: HTMLElement): void {
		el.removeEventListener("pointerdown", this.onBackdropPointerDown);
	}

	private onBackdropPointerDown = (event: PointerEvent): void => {
		if (event.button !== 0 || !this.slideEl) return;
		const target = event.target;
		// Only the backdrop itself: a press that reached a ruler, the toolbar or
		// the slide belongs to whatever it landed on.
		if (
			target !== event.currentTarget &&
			!(isHtmlElement(target) && target.classList.contains("pptx-canvas"))
		) {
			return;
		}
		if (this.drag || this.tool) this.cancelGesture();
		if (this.editing) this.options.onLeaveText?.();
		else if (!this.options.isEnabled()) return;
		this.beginMarquee(event, event.shiftKey || event.metaKey || event.ctrlKey);
	};

	detach(slideEl: HTMLElement): void {
		slideEl.removeEventListener("input", this.onTextInput);
		slideEl.removeEventListener("pointerdown", this.onPointerDown);
		slideEl.removeEventListener("pointermove", this.onHover);
		slideEl.removeEventListener("pointerleave", this.clearCursor);
		slideEl.removeEventListener("dblclick", this.onDoubleClick, true);
		slideEl.removeEventListener("contextmenu", this.onContextMenu);
		if (this.slideEl === slideEl) {
			if (this.drag || this.tool) this.cancelGesture();
			this.overlay.clear();
		}
	}

	/** Tell the editor which rendered slide is currently on screen. */
	setActive(slideEl: HTMLElement | null): void {
		if (this.slideEl !== slideEl && (this.drag || this.tool)) this.cancelGesture();
		this.slideEl = slideEl;
		this.overlay.setSlide(slideEl);
		this.syncOverlay();
	}

	/** True while a text box is open, which the selection is drawn to reflect. */
	private editing = false;

	/**
	 * The text editor opened or closed. A box is either being held — moved,
	 * resized, restyled as a whole — or being typed into, and the border says
	 * which: solid for held, dashed for typing, as in PowerPoint.
	 */
	setEditing(editing: boolean): void {
		if (this.editing === editing) return;
		this.editing = editing;
		this.syncOverlay();
	}

	refresh(): void {
		this.syncOverlay();
	}

	private get slideIndex(): number {
		return Number(this.slideEl?.dataset.slideIndex ?? 0) - 1;
	}

	// ------------------------------------------------------------- overlay

	private elementFor(id: string): HTMLElement | null {
		if (!this.slideEl) return null;
		return this.slideEl.querySelector<HTMLElement>(`[data-shape-id="${CSS.escape(id)}"]`);
	}

	private selectedItems(): { shape: Shape; el: HTMLElement }[] {
		const out: { shape: Shape; el: HTMLElement }[] = [];
		if (!this.slideEl || this.options.selection.slideIndex !== this.slideIndex) return out;
		if (this.options.selection.size > 1) {
			for (const el of this.slideEl.querySelectorAll<HTMLElement>("[data-shape-id]")) {
				const shape = shapeRegistry.get(el);
				if (shape && this.options.selection.has(shape.id)) out.push({shape,el});
			}
			return out;
		}
		for (const id of this.options.selection.ids) {
			const el = this.elementFor(id);
			const shape = el ? shapeRegistry.get(el) : undefined;
			if (el && shape) out.push({ shape, el });
		}
		return out;
	}

	private syncOverlay(): void {
		this.overlay.sync(this.selectedItems(), this.editing);
	}

	// -------------------------------------------------------------- input

	private onTextInput = (event: Event): void => {
		if (!isHtmlElement(event.target)) return;
		const box = event.target.closest<HTMLElement>(".pptx-text.is-editing");
		if (!box) return;
		fitSavedTextBox(box, false);
		const el = box.closest<HTMLElement>("[data-shape-id]");
		const shape = el && shapeRegistry.get(el);
		if (!shape || !el || shape.kind !== "shape" || shape.text?.wrap) return;
		const frame = {...shape.frame, w:parseFloat(el.style.width), h:parseFloat(el.style.height)};
		this.overlay.preview([{shape,el}], new Map([[shape.id,frame]]));
	};

	private onContextMenu = (event: MouseEvent): void => {
		if (!this.options.isEnabled()) return;
		const target = event.target;
		if (isHtmlElement(target)) {
			const shapeEl = target.closest<HTMLElement>("[data-shape-id]");
			const id = shapeEl?.dataset.shapeId;
			if (id && !this.options.selection.has(id)) {
				this.options.selection.set(this.slideIndex, [id]);
			}
		}
		event.preventDefault();
		this.options.onContextMenu(event);
	};

	/**
	 * A press that belongs to the text rather than to the box holding it: inside
	 * the box being edited, and away from its border. The band is measured in
	 * screen pixels because it is a grip for the pointer, not part of the slide.
	 */
	private insideBox(event: PointerEvent, box: HTMLElement): boolean {
		const rect = box.getBoundingClientRect();
		const edge = 6;
		return !(
			event.clientX - rect.left < edge ||
			rect.right - event.clientX < edge ||
			event.clientY - rect.top < edge ||
			rect.bottom - event.clientY < edge
		);
	}

	beginDraw(tool: DrawingTool): boolean {
		if (!this.slideEl || !this.options.getContext()?.policy.edit) return false;
		this.clearCursor();
		this.cancelGesture();
		this.options.selection.clear();
		this.tool = tool;
		this.overlay.drawing(true);
		this.focusCanvas();
		return true;
	}

	private focusCanvas(): void {
		this.slideEl?.closest<HTMLElement>(".pptx-viewer")?.focus({preventScroll: true});
	}

	private point(event: MouseEvent): Point {
		const rect = this.slideEl!.getBoundingClientRect();
		const scale = Math.max(this.options.getScale(), 0.05);
		return {x: (event.clientX - rect.left) / scale, y: (event.clientY - rect.top) / scale};
	}

	private attachment(point: Point, disabled: boolean): {point: Point; connection: Connection | null} {
		const ctx = this.options.getContext();
		let closest = 18 / Math.max(this.options.getScale(), 0.05);
		const snap = closest * 2 / 3;
		let sites: Point[] = [];
		let active: Point | undefined;
		let connection: Connection | null = null;
		if (ctx && !disabled) {
			for (let i = ctx.slide.shapes.length - 1; i >= ctx.slide.templateShapes; i--) {
				const shape = ctx.slide.shapes[i];
				if (shape.hidden || !shape.source || shape.kind === "line") continue;
				const f = shape.frame;
				const angle = f.rot * Math.PI / 180;
				const dx = point.x - f.x - f.w / 2, dy = point.y - f.y - f.h / 2;
				if (Math.abs(dx*Math.cos(angle) + dy*Math.sin(angle)) > f.w/2 + closest ||
					Math.abs(dy*Math.cos(angle) - dx*Math.sin(angle)) > f.h/2 + closest) continue;
				const points = connectionSites(f);
				if (!sites.length) sites = points;
				points.forEach((site,index) => {
					const distance = Math.hypot(point.x-site.x, point.y-site.y);
					if (distance >= closest) return;
					closest = distance;
					sites = points;
					if (distance > snap) return;
					active = site;
					const ellipse = (shape.kind === "shape" || shape.kind === "image") && shape.geom === "ellipse";
					connection = {id:shape.id, idx:ellipse ? index*2 : index};
				});
			}
		}
		this.overlay.showSites(sites, active);
		return {point:active ?? point, connection};
	}

	private endpoint(drag: EndpointDrag, event: PointerEvent, finish: boolean): void {
		const source = drag.shape.source;
		if (!source || !drag.moved) return;
		const target = this.attachment(this.point(event), event.altKey);
		const a = drag.end === "stCxn" ? target.point : drag.fixed;
		const b = drag.end === "endCxn" ? target.point : drag.fixed;
		if (!finish) {
			this.overlay.showLine(a,b);
			return;
		}
		this.overlay.endGesture();
		this.options.editor.transact("Reconnect line", [drag.shape.sourcePart], () => {
			writeConnection(source, drag.end, target.connection);
			writeEndpoints(source, a, b, drag.shape.frame.rot);
			return true;
		});
	}

	private draw(drag: DrawingDrag, event: PointerEvent, finish: boolean): void {
		const ctx = this.options.getContext();
		if (!ctx?.policy.edit || !this.slideEl) return;
		const {tool, start} = drag;
		const line = tool.kind === "line";
		const target = line && drag.moved ? this.attachment(this.point(event),event.altKey) : null;
		const end = target?.point ?? this.point(event);
		const frame = drawnFrame(start, end, !target?.connection && event.shiftKey && tool.kind !== "text", line);
		if (!drag.moved) {
			frame.w = tool.kind === "text" ? 32 : ctx.deck.width * (line ? 0.3 : 0.25);
			frame.h = line ? 0 : tool.kind === "text" ? 40 : event.shiftKey ? frame.w : ctx.deck.height * 0.22;
			frame.x = start.x;
			frame.y = start.y;
		} else if (!line) {
			frame.w = Math.max(MIN_SIZE, frame.w);
			frame.h = Math.max(tool.kind === "text" ? 40 : MIN_SIZE, frame.h);
		}
		const flipH = drag.moved && end.x < start.x, flipV = drag.moved && end.y < start.y;
		if (!finish) {
			if (line) this.overlay.showLine(start, {x:start.x + (flipH ? -frame.w : frame.w), y:start.y + (flipV ? -frame.h : frame.h)});
			else this.overlay.showMarquee(frame);
			return;
		}
		this.overlay.endGesture();
		this.tool = null;
		this.overlay.drawing(false);
		if (tool.kind === "text") {
			const id = startTextBox(ctx, this.slideEl, frame, !drag.moved);
			if (id) this.options.onEditText?.(id);
		} else {
			placeDrawing(ctx, tool, frame, flipH, flipV, drag.connection, target?.connection);
			this.focusCanvas();
		}
	}

	private tableEdge(event: MouseEvent): TableEdge | null {
		const cell = (event.target as Element).closest<HTMLTableCellElement>("td[data-cell-row]");
		const id = cell?.closest<HTMLElement>("[data-selectable]")?.dataset.shapeId;
		if (!cell || !id) return null;
		const r = cell.getBoundingClientRect();
		const col = Number(cell.dataset.cellCol), row = Number(cell.dataset.cellRow);
		const x = event.clientX, y = event.clientY;
		if (Math.abs(x - r.right) <= 4) return {id, column:true, index:col + cell.colSpan - 1};
		if (col && Math.abs(x - r.left) <= 4) return {id, column:true, index:col - 1};
		if (Math.abs(y - r.bottom) <= 4) return {id, column:false, index:row + cell.rowSpan - 1};
		if (row && Math.abs(y - r.top) <= 4) return {id, column:false, index:row - 1};
		return null;
	}

	private hovered: HTMLElement | null = null;
	private clearCursor = (): void => {
		this.hovered?.style.removeProperty("cursor");
		this.hovered = null;
	};

	private onHover = (event: PointerEvent): void => {
		if (this.drag) return;
		if (this.tool?.kind === "line") {
			this.attachment(this.point(event), event.altKey);
			return;
		}
		this.clearCursor();
		if (!isHtmlElement(event.target)) return;
		const edge = this.tableEdge(event);
		if (!edge) return;
		this.hovered = event.target;
		event.target.style.cursor = edge.column ? "col-resize" : "row-resize";
	};

	private tableDrag(edge: TableEdge, event: MouseEvent): TableDrag | null {
		const el = this.elementFor(edge.id);
		const shape = el && shapeRegistry.get(el);
		if (!el || shape?.kind !== "table" || !shape.source || !this.options.getContext()?.policy.edit) return null;
		const sizes = edge.column ? shape.table.columns : shape.table.rows.map(r => r.height);
		if (edge.index >= sizes.length) return null;
		return {...edge, kind:"table", pointerId:0, originX:event.clientX, originY:event.clientY,
			el, shape, moved:false, sizes, preview:sizes};
	}

	private previewTable(drag: TableDrag, sizes: number[]): void {
		drag.preview = sizes;
		const dim = drag.column ? "width" : "height";
		drag.el.querySelectorAll<HTMLElement>(drag.column ? "col" : "tr").forEach((node, i) => {
			node.style[dim] = sizes[i] + "px";
		});
		const extent = sizes.reduce((a,b) => a+b, 0);
		drag.el.style[dim] = extent + "px";
		const frame = {...drag.shape.frame, [drag.column ? "w" : "h"]:extent};
		this.overlay.preview([drag], new Map([[drag.id, frame]]));
	}

	private commitTable(drag: TableDrag): void {
		const {shape, column, sizes, preview} = drag;
		const source = shape.source;
		const tbl = source && tableOf(source);
		if (!source || !tbl || sizes.every((v,i) => Math.round(v*EMU_PER_PX) === Math.round(preview[i]*EMU_PER_PX))) return;
		const extent = preview.reduce((a,b) => a+b, 0);
		const frame = {...shape.frame, [column ? "w" : "h"]:extent};
		this.options.editor.transact(column ? "Resize column" : "Resize row", [shape.sourcePart], () => {
			writeFrame(source, frame);
			writeTableSizes(tbl, column, Math.round(extent * EMU_PER_PX), preview);
			return true;
		});
	}

	private onDoubleClick = (event: MouseEvent): void => {
		if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) {
			event.stopImmediatePropagation();
			return;
		}
		const edge = this.tableEdge(event);
		if (!edge) return;
		event.stopImmediatePropagation();
		event.preventDefault();
		if (!edge.column) return;
		const drag = this.tableDrag(edge, event);
		if (!drag) return;
		let needed = 6;
		for (const cell of drag.el.querySelectorAll<HTMLTableCellElement>("td[data-cell-col]")) {
			const start = Number(cell.dataset.cellCol), end = start + cell.colSpan;
			if (edge.index < start || edge.index >= end) continue;
			const body = cell.querySelector<HTMLElement>(".pptx-text");
			if (!body) continue;
			const css = getComputedStyle(cell);
			const padding = parseFloat(css.paddingLeft) + parseFloat(css.paddingRight) + 2;
			const others = drag.sizes.slice(start,end).reduce((a,b) => a+b,0) - drag.sizes[edge.index];
			const oldWidth = body.style.width;
			body.style.width = "max-content";
			needed = Math.max(needed, body.scrollWidth + padding - others);
			body.style.width = oldWidth;
		}
		drag.preview = resizeBoundary(drag.sizes, edge.index, needed - drag.sizes[edge.index], true);
		this.commitTable(drag);
	};

	private onPointerDown = (event: PointerEvent): void => {
		if (event.button !== 0 || this.drag) return;
		const target = isHtmlElement(event.target) ? event.target : (event.target as Element)?.closest<HTMLElement>(".pptx-line[data-selectable]");
		if (!target) return;
		this.slideEl = event.currentTarget as HTMLElement;
		if (this.tool) {
			event.preventDefault();
			event.stopPropagation();
			const point = this.point(event);
			const start = this.tool.kind === "line" ? this.attachment(point,event.altKey) : {point,connection:null};
			this.drag = {kind:"draw", tool:this.tool, start:start.point, connection:start.connection, moved:false,
				pointerId:event.pointerId, originX:event.clientX, originY:event.clientY};
			this.listen();
			return;
		}

		// What was pressed is read before anything else happens: leaving a text
		// edit re-renders the slide, and these elements do not survive that. Ids
		// and screen coordinates do, and they are all the rest of this needs.
		const edge = this.tableEdge(event);
		const onRotate = Boolean(target.closest("[data-rotate]"));
		const handleId = target.closest<HTMLElement>("[data-handle]")?.dataset.handle as
			| HandleId
			| undefined;
		const shapeId = target.closest<HTMLElement>('[data-selectable="1"]')?.dataset.shapeId;
		const cellEl = target.closest<HTMLElement>("[data-cell-row]");
		const box = target.closest<HTMLElement>('[data-editable="1"]');
		const inside = box && (cellEl || this.insideBox(event, box));
		// Runs are inline fragments. The paragraph and runs containers also span
		// the empty space to either side of each rendered line.
		const hitText = inside && (target.closest("[data-run]:not(.pptx-math)") ||
			(box.parentElement?.hasAttribute("data-placeholder") && !box.textContent && !box.querySelector(".pptx-math")));

		if (this.editing) {
			// While the caret is in a box there are two gestures on it: the text
			// takes presses in its middle, and the box itself takes everything else
			// — its border, its handles, and any other shape on the slide. Leaving
			// the text first is what turns the press back into a plain grab.
			if (!edge && !onRotate && !handleId && inside && box.classList.contains("is-editing")) return;
			event.preventDefault();
			this.options.onLeaveText?.();
		} else if (!this.options.isEnabled()) {
			return;
		}

		this.focusCanvas();
		// A press on a guide moves the guide, not whatever is behind it.
		if (!onRotate && !handleId && this.options.claimPointer?.(event)) return;

		const end = target.dataset.endpoint;
		if (end === "stCxn" || end === "endCxn") {
			const shape = this.selectedItems()[0]?.shape;
			if (shape?.kind !== "line" || !shape.source) return;
			event.preventDefault();
			event.stopPropagation();
			this.drag = {kind:"endpoint", end, shape, fixed:lineEndpoints(shape.frame)[end === "stCxn" ? 1 : 0],
				pointerId:event.pointerId, originX:event.clientX, originY:event.clientY, moved:false};
			this.listen();
			return;
		}
		if (edge && !event.ctrlKey && !event.altKey && !event.metaKey) {
			const drag = this.tableDrag(edge, event);
			if (!drag) return;
			event.preventDefault();
			event.stopPropagation();
			this.options.selection.set(this.slideIndex, [edge.id]);
			drag.pointerId = event.pointerId;
			this.drag = drag;
			this.listen();
			return;
		}
		if (onRotate) {
			this.beginRotate(event);
			return;
		}
		if (handleId) {
			this.beginResize(event, handleId);
			return;
		}

		const additive = event.shiftKey || event.metaKey || event.ctrlKey;
		if (!shapeId) {
			this.beginMarquee(event, additive);
			return;
		}

		const multi = this.options.selection.size > 1;
		const cellPress = cellEl && !event.ctrlKey && !event.metaKey && !event.altKey;
		const toggle = additive && !cellPress;
		if (!toggle && !this.options.selection.has(shapeId)) {
			this.options.selection.set(this.slideIndex, [shapeId]);
		}

		const shapeEl = this.elementFor(shapeId);
		const shape = shapeEl ? shapeRegistry.get(shapeEl) : undefined;
		if (!shape || !shapeEl) return;
		if (toggle || event.altKey) event.preventDefault();

		// Committing the previous box may have replaced the slide under the press.
		let cell: HTMLElement | null = null;
		let editBox: HTMLElement | null = null;
		if (!multi && shape.kind === "table" && cellPress && cellEl) {
			const row = Number(cellEl.dataset.cellRow);
			const col = Number(cellEl.dataset.cellCol);
			cell = shapeEl.querySelector(`[data-cell-row="${row}"][data-cell-col="${col}"]`);
			this.options.onCellPointerDown?.(shape, row, col, event.shiftKey);
			if (!event.shiftKey && cell) editBox = cell.querySelector('[data-editable="1"]');
		} else if (!multi && hitText) {
			editBox = box.isConnected ? box : shapeEl.querySelector('[data-editable="1"]');
		}
		this.drag = {
			kind: "press", pointerId: event.pointerId, originX: event.clientX, originY: event.clientY,
			moved: false, shape, cell, box: editBox, selectOnly: multi, toggle, copy: event.ctrlKey || event.metaKey,
		};
		event.stopPropagation();
		this.listen();
	};

	private listen(): void {
		window.addEventListener("pointermove", this.onPointerMove);
		window.addEventListener("pointerup", this.onPointerUp);
		window.addEventListener("pointercancel", this.onPointerUp);
	}

	private unlisten(): void {
		window.removeEventListener("pointermove", this.onPointerMove);
		window.removeEventListener("pointerup", this.onPointerUp);
		window.removeEventListener("pointercancel", this.onPointerUp);
	}

	private dragItems(): DragItem[] {
		return this.selectedItems()
			.filter((i) => i.shape.source)
			.map((i) => ({ ...i, start: { ...i.shape.frame } }));
	}

	private moveDrag(pointerId: number, originX: number, originY: number, duplicated: boolean): MoveDrag | null {
		const items = this.dragItems();
		if (items.length === 0) return null;
		return {
			kind: "move",
			pointerId, originX, originY,
			items,
			before: duplicated ? {} : this.options.editor.capture([items[0].shape.sourcePart]),
			guides: this.collectGuides(new Set(items.map((i) => i.shape.id))),
			moved: false,
			frames: new Map(),
			bounds: unionFrame(items.map(i => i.start)),
			copies: duplicated ? items.map(({el}) => {
				const clone = el.cloneNode(true) as HTMLElement;
				clone.removeAttribute("data-shape-id");
				clone.removeAttribute("data-selectable");
				clone.style.pointerEvents = "none";
				this.slideEl?.appendChild(clone);
				return clone;
			}) : [],
		};
	}

	private beginResize(event: PointerEvent, handle: HandleId): void {
		const items = this.dragItems();
		if (items.length === 0) return;
		this.drag = {
			kind: "resize",
			handle,
			pointerId: event.pointerId,
			originX: event.clientX,
			originY: event.clientY,
			items,
			bounds: items.length === 1 ? { ...items[0].start } : unionFrame(items.map((i) => i.start)),
			before: this.options.editor.capture([items[0].shape.sourcePart]),
			guides: this.collectGuides(new Set(items.map((i) => i.shape.id))),
			moved: false,
			frames: new Map(),
		};
		event.preventDefault();
		event.stopPropagation();
		this.listen();
	}

	private beginRotate(event: PointerEvent): void {
		const items = this.dragItems();
		if (items.length !== 1 || !this.slideEl) return;
		const start = items[0].start;
		const rect = this.slideEl.getBoundingClientRect();
		const scale = Math.max(this.options.getScale(), 0.05);
		const centerX = rect.left + (start.x + start.w / 2) * scale;
		const centerY = rect.top + (start.y + start.h / 2) * scale;

		this.drag = {
			kind: "rotate",
			pointerId: event.pointerId,
			originX: event.clientX,
			originY: event.clientY,
			items,
			before: this.options.editor.capture([items[0].shape.sourcePart]),
			moved: false,
			frames: new Map(),
			centerX,
			centerY,
			originalTransform: items[0].el.style.transform,
			startAngle: Math.atan2(event.clientY - centerY, event.clientX - centerX),
			rotations: new Map(),
		};
		event.preventDefault();
		event.stopPropagation();
		this.listen();
	}

	private beginMarquee(event: PointerEvent, additive: boolean): void {
		this.drag = {
			kind: "marquee",
			pointerId: event.pointerId,
			originX: event.clientX,
			originY: event.clientY,
			additive,
			baseIds: [...this.options.selection.ids],
			moved: false,
		};
		if (!additive) this.options.selection.clear();
		this.listen();
	}

	private onPointerMove = (event: PointerEvent): void => {
		let drag = this.drag;
		if (!drag || event.pointerId !== drag.pointerId) return;
		const dxScreen = event.clientX - drag.originX;
		const dyScreen = event.clientY - drag.originY;
		if (!drag.moved && Math.hypot(dxScreen, dyScreen) < DRAG_THRESHOLD) return;
		if (drag.kind === "press") {
			if (drag.cell) {
				drag.moved = true;
				const cell = drag.cell.ownerDocument.elementFromPoint(event.clientX, event.clientY)
					?.closest<HTMLElement>("[data-cell-row]");
				if (cell && cell !== drag.cell && cell.closest("[data-shape-id]") === drag.cell.closest("[data-shape-id]")) {
					drag.cell = cell;
					this.options.onCellPointerDown?.(drag.shape, Number(cell.dataset.cellRow), Number(cell.dataset.cellCol), true);
				}
				return;
			}
			// A click needs neither a serialized slide snapshot nor snapping guides.
			const copy = drag.copy || event.ctrlKey || event.metaKey;
			if (copy && !this.options.getContext()?.policy.copy) {
				this.cancelGesture();
				return;
			}
			if (!this.options.selection.has(drag.shape.id)) this.options.selection.set(this.slideIndex, [drag.shape.id]);
			drag = this.moveDrag(drag.pointerId, drag.originX, drag.originY, copy);
			if (!drag) return;
			this.drag = drag;
		}
		drag.moved = true;

		const scale = Math.max(this.options.getScale(), 0.05);
		switch (drag.kind) {
			case "endpoint":
				this.endpoint(drag,event,false);
				return;
			case "table":
				this.previewTable(drag, resizeBoundary(drag.sizes, drag.index, (drag.column ? dxScreen : dyScreen) / scale, drag.column));
				return;
			case "draw":
				this.draw(drag, event, false);
				return;
			case "marquee":
				this.updateMarquee(drag, event);
				return;
			case "rotate":
				this.updateRotate(drag, event);
				return;
			case "move":
				this.updateMove(drag, dxScreen / scale, dyScreen / scale, scale, event);
				return;
			case "resize":
				this.updateResize(drag, dxScreen / scale, dyScreen / scale, scale, event);
				return;
		}
	};

	private cancelGesture(): void {
		const drag = this.drag;
		this.drag = null;
		this.tool = null;
		this.overlay.drawing(false);
		this.unlisten();
		this.overlay.endGesture();
		if (drag?.kind === "table") {
			this.previewTable(drag, drag.sizes);
			applyLive(drag.el, drag.shape, drag.shape.frame);
		}
		if (drag?.kind === "marquee") this.options.selection.set(this.slideIndex, drag.baseIds);
		if (drag?.kind === "move") drag.copies.forEach(el => el.remove());
		if (drag && "items" in drag) {
			drag.linked?.forEach(update => update(true));
			for (const {el, shape, start} of drag.items) {
				applyLive(el, shape, start);
				if (shape.kind === "table" && drag.kind === "resize") this.scaleTable(el, shape, start, start);
				if (drag.kind === "rotate") el.style.transform = drag.originalTransform;
			}
		}
		this.syncOverlay();
	}

	private onPointerUp = (event: PointerEvent): void => {
		const drag = this.drag;
		if (!drag || event.pointerId !== drag.pointerId) return;
		if (event.type === "pointercancel" || !this.options.getContext()?.policy.edit ||
			(drag.kind === "move" && Math.hypot(event.clientX - drag.originX, event.clientY - drag.originY) < DRAG_THRESHOLD)) {
			this.cancelGesture();
			return;
		}
		this.unlisten();
		this.drag = null;
		this.overlay.endGesture();
		if (drag.kind === "endpoint") {
			this.endpoint(drag,event,true);
			return;
		}
		if (drag.kind === "table") {
			if (drag.moved) this.commitTable(drag);
			return;
		}
		if (drag.kind === "draw") {
			this.draw(drag, event, true);
			return;
		}

		if (drag.kind === "press") {
			if (drag.moved || event.type !== "pointerup" || event.button !== 0 ||
				Math.hypot(event.clientX - drag.originX, event.clientY - drag.originY) >= DRAG_THRESHOLD ||
				!this.options.isEnabled()) return;
			if (drag.toggle) {
				this.options.selection.toggle(this.slideIndex, drag.shape.id);
				return;
			}
			if (!this.options.selection.has(drag.shape.id)) return;
			if (drag.selectOnly) this.options.selection.set(this.slideIndex, [drag.shape.id]);
			else if (drag.box && this.slideEl?.contains(drag.box) && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey) {
				this.options.onTextClick?.(drag.box, event);
			}
			return;
		}

		if (!drag.moved || drag.kind === "marquee") {
			this.syncOverlay();
			return;
		}

		if (drag.kind === "move" && drag.copies.length) {
			drag.copies.forEach(el => el.remove());
			const ctx = this.options.getContext();
			if (ctx && drag.items.some(i => !sameFrame(i.start, drag.frames.get(i.shape.id)!))) duplicateAt(ctx, drag.frames);
			this.syncOverlay();
			return;
		}

		let changed = false;
		for (const item of drag.items) {
			if (!item.shape.source) continue;
			if (drag.kind === "rotate") {
				const rotation = drag.rotations.get(item.shape.id);
				if (rotation === undefined || Math.abs(rotation - item.start.rot) < 0.01) continue;
				writeRotation(item.shape.source, rotation);
				item.shape.frame.rot = rotation;
				changed = true;
				continue;
			}
			const frame = drag.frames.get(item.shape.id);
			if (!frame || sameFrame(frame, item.start)) continue;
			writeFrame(item.shape.source, frame);
			applyToModel(item.shape, frame);
			changed = true;
		}

		if (!changed) drag.linked?.forEach(update => update(true));
		if (changed) {
			const label =
				drag.kind === "rotate"
					? "Rotate"
					: drag.kind === "resize"
						? "Resize"
						: drag.items.length > 1
							? `Move ${drag.items.length} shapes`
							: "Move shape";
			const rebuild = this.hasConnections() || (drag.kind === "resize" && drag.items.some(i => i.shape.kind === "table" || i.shape.kind === "line"));
			this.options.editor.recordApplied(label, drag.before, rebuild);
		}
		this.syncOverlay();
	};

	// --------------------------------------------------------------- move

	private updateMove(
		drag: MoveDrag,
		dx: number,
		dy: number,
		scale: number,
		event: PointerEvent,
	): void {
		const snap = !event.altKey && drag.items.every(i => !i.start.rot);
		const matched = moveOffset(drag.bounds, dx, dy, drag.guides, snap ? SNAP / scale : 0, event.shiftKey);
		drag.items.forEach((item, index) => {
			const frame = { ...item.start, x: item.start.x + matched.dx, y: item.start.y + matched.dy };
			drag.frames.set(item.shape.id, frame);
			applyLive(drag.copies[index] ?? item.el, item.shape, frame);
		});
		this.drawGuides(matched);
		this.previewOverlay(drag.frames);
	}

	// ------------------------------------------------------------- resize

	private scaleTable(el: HTMLElement, shape: TableShape, start: Frame, frame: Frame): void {
		el.querySelectorAll<HTMLElement>("col").forEach((node,i) => {
			node.style.width = shape.table.columns[i] * frame.w / (start.w || 1) + "px";
		});
		el.querySelectorAll<HTMLElement>("tr").forEach((node,i) => {
			node.style.height = shape.table.rows[i].height * frame.h / (start.h || 1) + "px";
		});
	}

	private updateResize(
		drag: ResizeDrag,
		dx: number,
		dy: number,
		scale: number,
		event: PointerEvent,
	): void {
		const handle = HANDLES.find((h) => h.id === drag.handle);
		if (!handle) return;
		const single = drag.items.length === 1 ? drag.items[0] : null;

		const b0 = drag.bounds;
		const corner = handle.fx !== 0.5 && handle.fy !== 0.5;
		const aspect = corner && (event.shiftKey || single?.shape.kind === "image") && b0.w > 0 && b0.h > 0;
		const center = event.ctrlKey || event.metaKey;
		let bounds = rotatedResize(b0, handle, dx, dy, aspect, center);
		const matched: { xs: number[]; ys: number[] } = { xs: [], ys: [] };
		if (!event.altKey && !b0.rot) {
			const x = bounds.x + bounds.w * handle.fx, y = bounds.y + bounds.h * handle.fy;
			const fitX = handle.fx === 0.5 ? null : bestSnap([x], drag.guides.xs, SNAP / scale);
			const fitY = handle.fy === 0.5 ? null : bestSnap([y], drag.guides.ys, SNAP / scale);
			// Snap only the driving dimension for a proportional resize.
			const useX = fitX && (!aspect || !fitY || Math.abs(fitX.delta) <= Math.abs(fitY.delta));
			const useY = fitY && (!aspect || !useX);
			if (useX || useY) {
				const stretchX = useX ? x + fitX.delta - (b0.x + b0.w * handle.fx) : aspect ? 0 : dx;
				const stretchY = useY ? y + fitY.delta - (b0.y + b0.h * handle.fy) : aspect ? 0 : dy;
				bounds = rotatedResize(b0, handle, stretchX, stretchY, aspect, center);
				if (useX) matched.xs.push(fitX.guide);
				if (useY) matched.ys.push(fitY.guide);
			}
		}
		const {x, y, w, h} = bounds;
		// Every shape keeps its place within the box as the box is scaled.
		const sx = b0.w > 0 ? w / b0.w : 1;
		const sy = b0.h > 0 ? h / b0.h : 1;
		for (const item of drag.items) {
			const frame: Frame = {
				...item.start,
				x: x + (item.start.x - b0.x) * sx,
				y: y + (item.start.y - b0.y) * sy,
				w: Math.max(MIN_SIZE, item.start.w * sx),
				h: Math.max(MIN_SIZE, item.start.h * sy),
			};
			drag.frames.set(item.shape.id, frame);
			applyLive(item.el, item.shape, frame);
			if (item.shape.kind === "table") this.scaleTable(item.el, item.shape, item.start, frame);
		}
		this.drawGuides(matched);
		this.previewOverlay(drag.frames);
	}

	// ------------------------------------------------------------- rotate

	private updateRotate(drag: RotateDrag, event: PointerEvent): void {
		const angle = Math.atan2(event.clientY - drag.centerY, event.clientX - drag.centerX);
		const delta = ((angle - drag.startAngle) * 180) / Math.PI;
		for (const item of drag.items) {
			let rotation = item.start.rot + delta;
			if (event.shiftKey) rotation = Math.round(rotation / ROTATE_SNAP) * ROTATE_SNAP;
			rotation = ((rotation % 360) + 360) % 360;
			drag.rotations.set(item.shape.id, rotation);
			// No origin is set: an element turns about its centre by default,
			// which is the pivot PowerPoint rotates a shape around.
			item.el.setCssStyles({ transform: `rotate(${rotation}deg)` });
		}
		this.overlay.previewRotation(drag.rotations.get(drag.items[0].shape.id) ?? 0);
	}

	// ------------------------------------------------------------ marquee

	private updateMarquee(drag: MarqueeDrag, event: PointerEvent): void {
		const slideEl = this.slideEl;
		if (!slideEl) return;
		const rect = slideEl.getBoundingClientRect();
		const scale = Math.max(this.options.getScale(), 0.05);
		const toSlide = (cx: number, cy: number) => ({
			x: (cx - rect.left) / scale,
			y: (cy - rect.top) / scale,
		});
		const a = toSlide(drag.originX, drag.originY);
		const b = toSlide(event.clientX, event.clientY);
		const box = {
			x: Math.min(a.x, b.x),
			y: Math.min(a.y, b.y),
			w: Math.abs(a.x - b.x),
			h: Math.abs(a.y - b.y),
		};

		this.overlay.showMarquee(box);

		const hits = new Set(drag.additive ? drag.baseIds : []);
		for (const el of Array.from(slideEl.querySelectorAll<HTMLElement>("[data-shape-id]"))) {
			const shape = shapeRegistry.get(el);
			if (!shape || shape.hidden) continue;
			if (contained(shape.frame, box)) hits.add(shape.id);
		}
		this.options.selection.set(this.slideIndex, hits);
	}

	// ------------------------------------------------------------- guides

	private collectGuides(exclude: Set<string>): { xs: number[]; ys: number[] } {
		const slideEl = this.slideEl;
		const xs: number[] = [];
		const ys: number[] = [];
		if (!slideEl) return { xs, ys };
		const width = parseFloat(slideEl.style.width) || slideEl.offsetWidth;
		const height = parseFloat(slideEl.style.height) || slideEl.offsetHeight;
		xs.push(0, width / 2, width);
		ys.push(0, height / 2, height);
		const extra = this.options.extraGuides?.();
		if (extra) {
			xs.push(...extra.xs);
			ys.push(...extra.ys);
		}
		for (const el of Array.from(slideEl.querySelectorAll<HTMLElement>("[data-shape-id]"))) {
			const shape = shapeRegistry.get(el);
			if (!shape || exclude.has(shape.id) || shape.hidden || shape.frame.rot) continue;
			const f = shape.frame;
			xs.push(f.x, f.x + f.w / 2, f.x + f.w);
			ys.push(f.y, f.y + f.h / 2, f.y + f.h);
		}
		return { xs, ys };
	}

	private drawGuides(matched: { xs: number[]; ys: number[] }): void {
		this.overlay.showGuides(matched);
	}

	private previewOverlay(frames: Map<string, Frame>): void {
		const drag = this.drag;
		if (!drag || !("items" in drag)) return;
		this.overlay.preview(drag.items, frames);
		if (drag.kind === "move" && drag.copies.length) return;
		if (!drag.linked) {
			drag.linked = [];
			const starts = new Map(drag.items.map(item => [item.shape.id, item.start]));
			const ctx = this.options.getContext();
			if (!ctx) return;
			for (const line of ctx.slide.shapes.slice(ctx.slide.templateShapes)) {
				if (line.kind !== "line" || !line.stroke || !line.source || starts.has(line.id)) continue;
				const props = child(child(line.source,"nvCxnSpPr"),"cNvCxnSpPr");
				const from = child(props,"stCxn")?.getAttribute("id") ?? "";
				const to = child(props,"endCxn")?.getAttribute("id") ?? "";
				if (!starts.has(from) && !starts.has(to)) continue;
				const el = this.elementFor(line.id);
				if (!el) continue;
				const [a,b] = lineEndpoints(line.frame);
				const preview = (id: string, point: Point) => {
					const start = starts.get(id), frame = frames.get(id);
					return start && frame ? mappedAnchor(point, start, frame) : point;
				};
				drag.linked.push(reset => {
					const frame = reset ? line.frame : lineFrame(preview(from,a), preview(to,b), line.frame.rot);
					applyLive(el, line, frame);
					el.style.transform = `rotate(${frame.rot}deg) scale(${frame.flipH ? -1 : 1},${frame.flipV ? -1 : 1})`;
					el.replaceChildren(connectorSvg({...line,frame}, line.stroke!));
				});
			}
		}
		drag.linked.forEach(update => update(false));
	}

	// ----------------------------------------------------------- keyboard

	/** Returns true when the key was consumed by the selection. */
	handleKey(event: KeyboardEvent): boolean {
		if (event.isComposing || event.keyCode === 229 || !this.options.isEnabled()) return false;
		if ((this.drag || this.tool) && event.key === "Escape") {
			this.cancelGesture();
			return true;
		}
		const ctx = this.options.getContext();

		if (event.key === "Escape" && !this.options.selection.isEmpty) {
			this.options.selection.clear();
			return true;
		}

		// Tab walks the slide in stacking order, which is the only way to reach a
		// shape sitting exactly behind another one from the keyboard.
		if (event.key === "Tab") {
			const ids = this.shapeIds();
			if (ids.length === 0) return false;
			const current = [...this.options.selection.ids][0];
			const at = current ? ids.indexOf(current) : -1;
			const step = event.shiftKey ? -1 : 1;
			const next = ids[(at + step + ids.length) % ids.length] ?? ids[0];
			this.options.selection.set(this.slideIndex, [next]);
			return true;
		}

		if ((event.key === "Enter" || event.key === "F2") && this.options.selection.size === 1) {
			const id = [...this.options.selection.ids][0];
			if (id) {
				this.options.onEditText?.(id);
				return true;
			}
		}
		if ((event.key === "Delete" || event.key === "Backspace") && ctx) {
			if (this.options.selection.isEmpty) return false;
			deleteSelection(ctx);
			return true;
		}
		// Typing over a selected shape replaces its text, as in PowerPoint. This
		// sits above the modifier bail-out so Shift-typed capitals still count.
		if (
			event.key.length === 1 &&
			!event.metaKey &&
			!event.ctrlKey &&
			!event.altKey &&
			this.options.selection.size === 1
		) {
			const id = [...this.options.selection.ids][0];
			if (id && this.options.onTypeText?.(id, event.key)) return true;
		}

		if (!event.key.startsWith("Arrow") || this.options.selection.isEmpty) return false;
		if (!ctx?.policy.edit || event.altKey) return true;
		const step = nudgeStep(event.ctrlKey || event.metaKey);
		let dx = 0;
		let dy = 0;
		if (event.key === "ArrowLeft") dx = -step;
		else if (event.key === "ArrowRight") dx = step;
		else if (event.key === "ArrowUp") dy = -step;
		else if (event.key === "ArrowDown") dy = step;
		else return false;

		const items = this.dragItems();
		if (items.length === 0) return true;

		const before = this.options.editor.capture([items[0].shape.sourcePart]);
		for (const item of items) {
			const frame = { ...item.shape.frame, x: item.shape.frame.x + dx, y: item.shape.frame.y + dy };
			writeFrame(item.shape.source!, frame);
			applyToModel(item.shape, frame);
			applyLive(item.el, item.shape, frame);
		}
		this.options.editor.recordApplied("Nudge", before, this.hasConnections());
		this.syncOverlay();
		return true;
	}

	private hasConnections(): boolean {
		return this.options.getContext()?.slide.shapes.some(shape => shape.kind === "line" &&
			shape.source?.localName === "cxnSp" && (shape.source.getElementsByTagNameNS("*", "stCxn").length ||
				shape.source.getElementsByTagNameNS("*", "endCxn").length)) ?? false;
	}

	private shapeIds(): string[] {
		if (!this.slideEl) return [];
		return Array.from(this.slideEl.querySelectorAll<HTMLElement>("[data-shape-id]"))
			.map((el) => el.dataset.shapeId)
			.filter((id): id is string => Boolean(id));
	}

	clearSelection(): void { this.options.selection.clear(); }

	/** Select everything on the current slide. */
	selectAll(): void {
		const slideEl = this.slideEl;
		if (!slideEl) return;
		void slideEl;
		this.options.selection.set(this.slideIndex, this.shapeIds());
	}
}

// ------------------------------------------------------------- helpers

function isHtmlElement(value: EventTarget | null): value is HTMLElement {
	return (value as Node | null)?.instanceOf(HTMLElement) === true;
}
