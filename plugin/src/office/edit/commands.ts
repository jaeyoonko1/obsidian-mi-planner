import { relsPathFor } from "../ooxml/rels";
import type { PptxPackage } from "../pptx/package";
import type { Deck, Frame, Shape, Slide } from "../pptx/types";
import { child } from "../pptx/xml";
import {
	findShapesById,
	groupChildren,
	insertAfter,
	nextShapeId,
	nonVisualProps,
	p as pEl,
	a as aEl,
	removeShape,
	shapeElements,
	shapeIdOf,
	spTreeOf,
} from "../ooxml/tree";
import type { OfficePolicy } from "../source";
import { encodeSelection } from "../clipboard/copy";
import { writeClipboard } from "../clipboard/system";
import { importShapes } from "../clipboard/importShapes";
import { deleteCurrentSlide } from "./slideCommands";
import type { DeckEditor } from "./DeckEditor";
import { writeFlip, writeFrame, writeRotation } from "./geometryWrite";
import { removeAnimationsFor } from "../ooxml/animation";
import type { Selection } from "./Selection";
import { EMU_PER_PX } from "../pptx/types";
import type { TableSelection } from "./tableCommands";
import { setRunText } from "./textEdit";
import { currentTextSelection } from "./textSelection";

const textKeys = {
	"Mod+KeyB": "bold", "Mod+KeyI": "italic", "Mod+KeyU": "underline",
	"Mod+Shift+KeyC": "copyFormat", "Mod+Shift+KeyV": "pasteFormat",
	"Mod+KeyL": "left", "Mod+KeyE": "center", "Mod+KeyR": "right", "Mod+KeyJ": "justify",
	"Mod+BracketRight": "grow", "Mod+BracketLeft": "shrink",
	"Mod+Shift+Period": "grow", "Mod+Shift+Comma": "shrink",
	"Mod+Equal": "subscript", "Mod+Shift+Equal": "superscript",
	"Mod+Space": "clearFormat", "Mod+KeyK": "link", "Shift+F3": "case",
	"Mod+KeyM": "newSlide", "Mod+KeyS": "save", "Mod+Shift+KeyS": "saveAs",
	"Mod+KeyF": "find", "Mod+KeyH": "replace", "Alt+Equal": "equation", "Mod+KeyV": "paste",
	"Mod+KeyZ": "undo", "Mod+Shift+KeyZ": "redo", "Mod+KeyY": "redo",
} as const;
const canvasKeys = {
	"Mod+KeyC": "copy", "Mod+KeyX": "cut", "Mod+KeyD": "duplicate", "Mod+KeyA": "selectAll",
	"Mod+Shift+KeyD": "duplicateSlide", "Mod+KeyG": "group", "Mod+Shift+KeyG": "ungroup",
	"Mod+Shift+BracketRight": "forward", "Mod+Shift+BracketLeft": "backward",
	"Alt+ArrowLeft": "rotateLeft", "Alt+ArrowRight": "rotateRight",
	F2: "editText", F5: "present", "Shift+F5": "presentCurrent",
	"Alt+F10": "selectionPane", "Alt+F9": "guides", "Mod+Alt+KeyV": "pasteSpecial",
	"Mod+Alt+KeyO": "fit", "Mod+Digit0": "fit", "Mod+NumpadAdd": "zoomIn",
	"Mod+Minus": "zoomOut", "Mod+NumpadSubtract": "zoomOut",
} as const;

export function pptShortcut(event: KeyboardEvent, editing: boolean, textTarget: boolean) {
	if (event.isComposing || event.keyCode === 229 || (event.ctrlKey && event.metaKey)) return;
	const chord = (event.ctrlKey || event.metaKey ? "Mod+" : "") +
		(event.altKey ? "Alt+" : "") + (event.shiftKey ? "Shift+" : "") + event.code;
	if (!editing && chord === "Mod+KeyK") return;
	if (!editing && !textTarget && (chord === "Mod+Equal" || chord === "Mod+Shift+Equal")) return "zoomIn";
	if (Object.prototype.hasOwnProperty.call(textKeys, chord)) return textKeys[chord as keyof typeof textKeys];
	if (!Object.prototype.hasOwnProperty.call(canvasKeys, chord)) return;
	const action = canvasKeys[chord as keyof typeof canvasKeys];
	if (!editing || ["present", "presentCurrent", "zoomIn", "zoomOut", "fit"].includes(action)) return action;
}

export function saveAsPath(original: string, name: string): string | null {
	const title = name.trim().replace(/\.pptx$/i, "");
	if (!title || /[\\/:*?"<>|\x00-\x1f]|[. ]$/.test(title) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(title)) return null;
	const path = original.slice(0, original.lastIndexOf("/") + 1) + (/\.pptx$/i.test(name.trim()) ? name.trim() : title + ".pptx");
	return path.toLowerCase() === original.toLowerCase() ? null : path;
}

export function toggleSlideHidden(ctx: CommandContext): boolean {
	if (!ctx.policy.edit) return false;
	const paths = ctx.slidePaths ?? [ctx.slide.partPath];
	return ctx.editor.transact("Toggle hidden slide", [...paths], () => {
		for (const path of paths) {
			const root = ctx.pkg.xml(path)!.documentElement;
			if (ctx.slide.hidden) root.removeAttribute("show");
			else root.setAttribute("show", "0");
		}
		return true;
	});
}

/** Cell clipboard operations never fall through to cutting the table shape. */
export function selectedCells(ctx: CommandContext) {
	const sel = ctx.tableSelection, range = sel?.cells;
	const shape = selectedShapes(ctx).find(s => s.id === sel?.shapeId);
	if (!range || shape?.kind !== "table") return [];
	return shape.table.rows.slice(range.r0, range.r1 + 1).map(row => row.cells.slice(range.c0, range.c1 + 1));
}

export function writeCellText(ctx: CommandContext, text: string): boolean {
	if (!ctx.policy.edit) return false;
	const cells = selectedCells(ctx);
	const lines = text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n").map(line => line.split("\t"));
	const fill = lines.length === 1 && lines[0].length === 1;
	if (!cells.length || lines.length > cells.length || lines.some((line, r) => line.length > cells[r].length)) return false;
	return ctx.editor.transact("Change cell text", [ctx.slide.partPath], () => {
		cells.forEach((row, r) => row.forEach((cell, c) => {
			const value = fill ? lines[0][0] : lines[r]?.[c];
			if (cell.merged || value === undefined || !cell.text?.source) return;
			const runs = cell.text.paragraphs.flatMap(p => p.runs).map(run => run.source)
				.filter((el): el is Element => el?.localName === "r");
			if (!runs.length && value) {
				const p = child(cell.text.source, "p");
				if (!p) return;
				const run = aEl(p.ownerDocument, "r");
				p.insertBefore(run, child(p, "endParaRPr"));
				runs.push(run);
			}
			runs.forEach((el, i) => setRunText(el, i === 0 ? value : ""));
		}));
		return true;
	});
}

export function cycleCase(text: string): string {
	const lower = text.toLowerCase();
	if (text !== lower) return text === text.toUpperCase() ? lower : text.toUpperCase();
	return lower.replace(/(^|[^\p{L}\p{N}])(\p{L})/gu, (_, prefix, letter) => prefix + letter.toUpperCase());
}

export function changeCase(ctx: CommandContext): boolean {
	if (!ctx.policy.edit) return false;
	const box = ctx.textEditor?.formatBox;
	const selection = currentTextSelection(box ?? null, true);
	if (box && !selection) return false;
	const bodies = selectedShapes(ctx).flatMap(shape => shape.kind === "shape" ? [shape.text] :
		shape.kind === "table" ? selectedCells(ctx).flat().filter(cell => !cell.merged).map(cell => cell.text) : []);
	const ranges = selection?.runs ?? bodies.flatMap(body => body?.paragraphs.flatMap(p =>
		p.runs.map(run => ({ run, start: 0, end: run.text.length }))) ?? []);
	const targets = ranges.filter(({ run }) => run.source?.localName === "r");
	const text = targets.map(({ run, start, end }) => run.text.slice(start, end)).join("");
	const next = cycleCase(text);
	if (text === next || text.length !== next.length) return false;
	return ctx.editor.transact("Change case", [ctx.slide.partPath], () => {
		let at = 0;
		for (const { run, start, end } of targets) {
			const value = run.text.slice(0, start) + next.slice(at, at + end - start) + run.text.slice(end);
			if (value !== run.text) setRunText(run.source!, value);
			at += end - start;
		}
		return true;
	});
}

export interface CommandContext {
	textEditor?: import("./EditController").EditController;
	beginDraw?: (tool: import("./insertCommands").DrawingTool) => boolean;
	policy: OfficePolicy;
	notify?: (message: string) => void;
	editor: DeckEditor;
	pkg: PptxPackage;
	deck: Deck;
	slide: Slide;
	slidePaths?: readonly string[];
	selection: Selection;
	tableSelection?: TableSelection;
}

export function parts(ctx: CommandContext): string[] {
	return [ctx.slide.partPath, relsPathFor(ctx.slide.partPath)];
}

/** The selected shapes, in z-order, with their resolved frames. */
export function selectedShapes(ctx: CommandContext): Shape[] {
	const own = ctx.slide.shapes.slice(ctx.slide.templateShapes);
	return own.filter((s) => s.source && ctx.selection.has(s.id));
}

function slidePath(ctx: CommandContext): string {
	return ctx.slide.partPath;
}

// -------------------------------------------------------------- delete

export function deleteSelection(ctx: CommandContext): boolean {
	const path = slidePath(ctx);
	const tree = spTreeOf(ctx.pkg, path);
	const targets = findShapesById(tree, new Set(ctx.selection.ids));
	if (targets.length === 0) return false;

	const done = ctx.editor.transact(
		targets.length > 1 ? `Delete ${targets.length} shapes` : "Delete shape",
		[path],
		() => {
			const removed = new Set<string>();
			for (const el of targets) {
				for (const node of el.getElementsByTagNameNS("*", "cNvPr")) {
					const id = node.getAttribute("id");
					if (id) removed.add(id);
				}
				removeShape(el);
			}
			const slide = tree!.ownerDocument.documentElement;
			for (const id of removed) removeAnimationsFor(slide, id);
			for (const ref of slide.querySelectorAll("stCxn, endCxn")) {
				if (removed.has(ref.getAttribute("id") ?? "")) ref.remove();
			}
			return true;
		},
	);
	if (done) ctx.selection.clear();
	return done;
}

// ------------------------------------------------------------ clipboard

export { clearClipboard } from "../clipboard/system";

export function copySelection(ctx: Pick<CommandContext, "pkg" | "slide" | "selection" | "policy" | "slidePaths">): boolean {
	if (!ctx.policy?.copy) return false;
	const data = encodeSelection(ctx);
	if (!data) return false;
	writeClipboard(data);
	return true;
}

export function cutSelection(ctx: CommandContext): boolean {
	if (!ctx.policy?.edit) return false;
	if (ctx.selection.isEmpty && ctx.deck.slides.length <= (ctx.slidePaths?.length ?? 1)) return false;
	const data = encodeSelection(ctx);
	if (!data) return false;
	if (!writeClipboard(data) && !ctx.policy.cache) {
		ctx.notify?.("앱 안에서만 복사했어요. 문서를 닫기 전에 붙여넣으세요. 원본은 유지했어요.");
		return false;
	}
	return ctx.selection.isEmpty ? deleteCurrentSlide(ctx) : deleteSelection(ctx);
}

export function duplicateSelection(ctx: CommandContext): boolean {
	if (!ctx.policy?.copy || !ctx.policy.edit) return false;
	const data = encodeSelection(ctx, false);
	return !!data && importShapes(ctx, data.bytes, true, 12);
}

// -------------------------------------------------------------- z-order

export type ReorderMode = "front" | "back" | "forward" | "backward";

export function reorderSelection(ctx: CommandContext, mode: ReorderMode): boolean {
	const path = slidePath(ctx);
	const tree = spTreeOf(ctx.pkg, path);
	if (!tree) return false;
	const ids = new Set(ctx.selection.ids);
	const targets = findShapesById(tree, ids);
	if (targets.length === 0) return false;

	const labels: Record<ReorderMode, string> = {
		front: "Bring to front",
		back: "Send to back",
		forward: "Bring forward",
		backward: "Send backward",
	};

	return ctx.editor.transact(labels[mode], [path], () => {
		const order = shapeElements(tree);
		if (mode === "front") {
			for (const el of targets) tree.appendChild(el);
			return true;
		}
		if (mode === "back") {
			const first = order[0];
			let anchor: Node | null = first ?? null;
			for (const el of targets) tree.insertBefore(el, anchor);
			// Keep relative order among the moved shapes.
			anchor = targets[targets.length - 1]?.nextSibling ?? null;
			return true;
		}
		// One step: walk from the end for "forward" so shapes cannot pass each other.
		const sequence = mode === "forward" ? [...targets].reverse() : targets;
		for (const el of sequence) {
			const siblings = shapeElements(tree);
			const index = siblings.indexOf(el);
			if (index === -1) continue;
			if (mode === "forward") {
				const next = siblings[index + 1];
				if (next && !ids.has(shapeIdOf(next) ?? "")) insertAfter(tree, el, next);
			} else {
				const previous = siblings[index - 1];
				if (previous && !ids.has(shapeIdOf(previous) ?? "")) tree.insertBefore(el, previous);
			}
		}
		return true;
	});
}

// ---------------------------------------------------------------- align

export type AlignMode = "left" | "centerH" | "right" | "top" | "middle" | "bottom";

export function alignSelection(ctx: CommandContext, mode: AlignMode): boolean {
	const shapes = selectedShapes(ctx);
	if (shapes.length === 0) return false;

	// One shape aligns to the slide; several align to each other, which is what
	// PowerPoint does and what people expect from a single Ctrl-click.
	const bounds =
		shapes.length === 1
			? { x: 0, y: 0, w: ctx.deck.width, h: ctx.deck.height }
			: unionBounds(shapes.map((s) => s.frame));

	const labels: Record<AlignMode, string> = {
		left: "Align left",
		centerH: "Align centre",
		right: "Align right",
		top: "Align top",
		middle: "Align middle",
		bottom: "Align bottom",
	};

	return ctx.editor.transact(labels[mode], [slidePath(ctx)], () => {
		let changed = false;
		for (const shape of shapes) {
			if (!shape.source) continue;
			const f = shape.frame;
			const next = { ...f };
			switch (mode) {
				case "left":
					next.x = bounds.x;
					break;
				case "centerH":
					next.x = bounds.x + (bounds.w - f.w) / 2;
					break;
				case "right":
					next.x = bounds.x + bounds.w - f.w;
					break;
				case "top":
					next.y = bounds.y;
					break;
				case "middle":
					next.y = bounds.y + (bounds.h - f.h) / 2;
					break;
				case "bottom":
					next.y = bounds.y + bounds.h - f.h;
					break;
			}
			if (Math.abs(next.x - f.x) > 0.01 || Math.abs(next.y - f.y) > 0.01) {
				writeFrame(shape.source, next);
				changed = true;
			}
		}
		return changed;
	});
}

export function distributeSelection(ctx: CommandContext, axis: "h" | "v"): boolean {
	const shapes = selectedShapes(ctx);
	if (shapes.length < 3) return false;

	const sorted = [...shapes].sort((a, b) =>
		axis === "h" ? a.frame.x - b.frame.x : a.frame.y - b.frame.y,
	);
	const first = sorted[0].frame;
	const last = sorted[sorted.length - 1].frame;
	const span =
		axis === "h" ? last.x + last.w - first.x : last.y + last.h - first.y;
	const used = sorted.reduce((total, s) => total + (axis === "h" ? s.frame.w : s.frame.h), 0);
	const gap = (span - used) / (sorted.length - 1);

	return ctx.editor.transact(
		axis === "h" ? "Distribute horizontally" : "Distribute vertically",
		[slidePath(ctx)],
		() => {
			let cursor = axis === "h" ? first.x : first.y;
			let changed = false;
			for (const shape of sorted) {
				if (!shape.source) continue;
				const f = shape.frame;
				const next = axis === "h" ? { ...f, x: cursor } : { ...f, y: cursor };
				if (Math.abs((axis === "h" ? next.x : next.y) - (axis === "h" ? f.x : f.y)) > 0.01) {
					writeFrame(shape.source, next);
					changed = true;
				}
				cursor += (axis === "h" ? f.w : f.h) + gap;
			}
			return changed;
		},
	);
}

// ---------------------------------------------------------------- group

export function groupSelection(ctx: CommandContext): boolean {
	const shapes = selectedShapes(ctx);
	if (shapes.length < 2) return false;
	const path = slidePath(ctx);
	const tree = spTreeOf(ctx.pkg, path);
	if (!tree) return false;

	const bounds = unionBounds(shapes.map((s) => s.frame));
	let groupId = "";

	const done = ctx.editor.transact("Group", [path], () => {
		const doc = tree.ownerDocument;
		const id = nextShapeId(tree);
		groupId = String(id);

		const group = pEl(doc, "grpSp");
		const nvGrpSpPr = pEl(doc, "nvGrpSpPr");
		const cNvPr = pEl(doc, "cNvPr");
		cNvPr.setAttribute("id", groupId);
		cNvPr.setAttribute("name", `그룹 ${groupId}`);
		nvGrpSpPr.appendChild(cNvPr);
		nvGrpSpPr.appendChild(pEl(doc, "cNvGrpSpPr"));
		nvGrpSpPr.appendChild(pEl(doc, "nvPr"));
		group.appendChild(nvGrpSpPr);

		const grpSpPr = pEl(doc, "grpSpPr");
		const xfrm = aEl(doc, "xfrm");
		const emu = (v: number) => String(Math.round(v * EMU_PER_PX));
		const off = aEl(doc, "off");
		off.setAttribute("x", emu(bounds.x));
		off.setAttribute("y", emu(bounds.y));
		const ext = aEl(doc, "ext");
		ext.setAttribute("cx", emu(bounds.w));
		ext.setAttribute("cy", emu(bounds.h));
		// Child space matches the group's own box, so members keep the coordinates
		// they already had and nothing shifts at the moment of grouping.
		const chOff = aEl(doc, "chOff");
		chOff.setAttribute("x", emu(bounds.x));
		chOff.setAttribute("y", emu(bounds.y));
		const chExt = aEl(doc, "chExt");
		chExt.setAttribute("cx", emu(bounds.w));
		chExt.setAttribute("cy", emu(bounds.h));
		xfrm.append(off, ext, chOff, chExt);
		grpSpPr.appendChild(xfrm);
		group.appendChild(grpSpPr);

		const topmost = shapes[shapes.length - 1].source!;
		tree.insertBefore(group, topmost.nextSibling);

		for (const shape of shapes) {
			if (!shape.source) continue;
			// A placeholder inside a group must carry its own frame; otherwise it
			// would keep inheriting one from a layout that knows nothing about it.
			writeFrame(shape.source, shape.frame);
			group.appendChild(shape.source);
		}
		return true;
	});

	if (done && groupId) ctx.selection.set(ctx.slide.index - 1, [groupId]);
	return done;
}

export function ungroupSelection(ctx: CommandContext): boolean {
	const shapes = selectedShapes(ctx).filter(isGroup);
	if (shapes.length === 0) return false;
	const path = slidePath(ctx);
	const tree = spTreeOf(ctx.pkg, path);
	if (!tree) return false;

	const freed: string[] = [];
	const done = ctx.editor.transact("Ungroup", [path], () => {
		for (const shape of shapes) {
			if (shape.kind !== "group" || !shape.source) continue;
			const group = shape.source;
			const sx = shape.childOffset.w > 0 ? shape.frame.w / shape.childOffset.w : 1;
			const sy = shape.childOffset.h > 0 ? shape.frame.h / shape.childOffset.h : 1;
			const { x, y, w, h, rot, flipH, flipV } = shape.frame;
			const angle = rot * Math.PI / 180;

			for (const kid of shape.children) {
				if (!kid.source) continue;
				// Map the child out of the group's coordinate space and back onto the slide.
				const width = kid.frame.w * sx, height = kid.frame.h * sy;
				const dx = ((kid.frame.x - shape.childOffset.x) * sx + (width - w) / 2) * (flipH ? -1 : 1);
				const dy = ((kid.frame.y - shape.childOffset.y) * sy + (height - h) / 2) * (flipV ? -1 : 1);
				writeFrame(kid.source, {
					x: x + (w - width) / 2 + dx * Math.cos(angle) - dy * Math.sin(angle),
					y: y + (h - height) / 2 + dx * Math.sin(angle) + dy * Math.cos(angle),
					w: width, h: height,
				});
				if (rot || flipH !== flipV) writeRotation(kid.source, rot + (flipH !== flipV ? -kid.frame.rot : kid.frame.rot));
				if (flipH) writeFlip(kid.source, "h", !kid.frame.flipH);
				if (flipV) writeFlip(kid.source, "v", !kid.frame.flipV);
				tree.insertBefore(kid.source, group);
				const id = shapeIdOf(kid.source);
				if (id) freed.push(id);
			}
			// Anything the model did not surface (an unsupported child) still has to
			// come out, or ungrouping would delete it along with the group.
			for (const orphan of groupChildren(group)) tree.insertBefore(orphan, group);
			removeShape(group);
		}
		return freed.length > 0;
	});

	if (done) ctx.selection.set(ctx.slide.index - 1, freed);
	return done;
}

// -------------------------------------------------------------- helpers

export function unionBounds(frames: Frame[]): { x: number; y: number; w: number; h: number } {
	const left = Math.min(...frames.map((f) => f.x));
	const top = Math.min(...frames.map((f) => f.y));
	const right = Math.max(...frames.map((f) => f.x + f.w));
	const bottom = Math.max(...frames.map((f) => f.y + f.h));
	return { x: left, y: top, w: right - left, h: bottom - top };
}

/** True when a shape can be ungrouped. */
export function isGroup(shape: Shape): boolean {
	return shape.kind === "group" && shape.source !== null && child(shape.source, "grpSpPr") !== null;
}

// ------------------------------------------------------- shape identity

/** Show or hide a shape, the way the selection pane's eye toggle does. */
export function setShapeHidden(ctx: CommandContext, id: string, hidden: boolean): boolean {
	const tree = spTreeOf(ctx.pkg, slidePath(ctx));
	const el = findShapesById(tree, new Set([id]))[0];
	const props = el ? nonVisualProps(el) : null;
	if (!props) return false;
	return ctx.editor.transact(hidden ? "Hide shape" : "Show shape", [slidePath(ctx)], () => {
		if (hidden) props.setAttribute("hidden", "1");
		else props.removeAttribute("hidden");
		return true;
	});
}

export function renameShape(ctx: CommandContext, id: string, name: string): boolean {
	const tree = spTreeOf(ctx.pkg, slidePath(ctx));
	const el = findShapesById(tree, new Set([id]))[0];
	const props = el ? nonVisualProps(el) : null;
	if (!props || props.getAttribute("name") === name) return false;
	return ctx.editor.transact("Rename shape", [slidePath(ctx)], () => {
		props.setAttribute("name", name);
		return true;
	});
}

/** Shapes on the slide in z-order, top-most first, for the selection pane. */
export function shapeListing(ctx: CommandContext): Shape[] {
	return [...ctx.slide.shapes.slice(ctx.slide.templateShapes)].filter((s) => s.source).reverse();
}
