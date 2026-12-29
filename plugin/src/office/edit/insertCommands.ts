import { CONTENT_TYPES_PART } from "../ooxml/contentTypes";
import {
	addPictureMedia,
	buildLine,
	buildPicture,
	buildShape,
	buildTable,
	buildTextBox,
	type NewFrame,
	nextMediaPath,
} from "../ooxml/insert";
import { child } from "../pptx/xml";
import { pictureHeight } from "./dragMath";
import { REL_NS, relsPathFor } from "../ooxml/rels";
import { nextShapeId, reassignIds, shapeIdOf, spTreeOf } from "../ooxml/tree";
import { selectedShapes, type CommandContext } from "./commands";
import type { Frame } from "../pptx/types";
import { type Connection, readFrame, writeConnection, writeFlip, writeFrame } from "./geometryWrite";
import { DEFAULT_THEME } from "../pptx/color";
import { NO_INHERITANCE, parseShapeTree } from "../pptx/shapes";
import { renderSlide, textBodyRegistry } from "../render/renderSlide";
import { commitTextBody } from "./textEdit";

/** Where a newly inserted object lands: centred, at a comfortable default size. */
export function defaultFrame(ctx: CommandContext, widthRatio: number, heightRatio: number): NewFrame {
	const w = ctx.deck.width * widthRatio;
	const h = ctx.deck.height * heightRatio;
	return { x: (ctx.deck.width - w) / 2, y: (ctx.deck.height - h) / 2, w, h };
}

function parts(ctx: CommandContext): string[] {
	return [ctx.slide.partPath, relsPathFor(ctx.slide.partPath), CONTENT_TYPES_PART];
}

/** Insert an element built by `build`, then select it. */
export function insert(
	ctx: CommandContext,
	label: string,
	build: (spTree: Element) => Element | null,
	extraParts: string[] = [],
): boolean {
	const tree = spTreeOf(ctx.pkg, ctx.slide.partPath);
	if (!tree) return false;
	let newId: string | null = null;

	const done = ctx.editor.transact(label, [...parts(ctx), ...extraParts], () => {
		const el = build(tree);
		if (!el) return false;
		tree.appendChild(el);
		newId = shapeIdOf(el);
		return true;
	});

	if (done && newId) ctx.selection.set(ctx.slide.index - 1, [newId]);
	return done;
}

export type DrawingTool = { kind: "shape"; preset: string; label: string } | { kind: "text" } |
	{ kind: "line"; style: "line" | "arrow" | "elbow" };

export function insertAutoShape(ctx: CommandContext, preset: string, label: string): boolean {
	if (ctx.beginDraw) return ctx.beginDraw({kind: "shape", preset, label});
	const frame = defaultFrame(ctx, 0.25, 0.22);
	return insert(ctx, `Insert ${label.toLowerCase()}`, (tree) =>
		buildShape(tree, preset, frame, label),
	);
}

export function insertTextBox(ctx: CommandContext): boolean {
	if (ctx.beginDraw) return ctx.beginDraw({kind: "text"});
	const frame = defaultFrame(ctx, 0.4, 0.12);
	return insert(ctx, "Insert text box", (tree) => buildTextBox(tree, frame, "텍스트"));
}

export function insertLine(ctx: CommandContext): boolean {
	if (ctx.beginDraw) return ctx.beginDraw({kind: "line", style: "line"});
	const frame = defaultFrame(ctx, 0.3, 0);
	return insert(ctx, "Insert line", (tree) => buildLine(tree, { ...frame, h: 0 }));
}

export interface InsertImage {
	bytes: Uint8Array;
	extension: string;
	name: string;
	/** Natural size in pixels, used to keep the aspect ratio. */
	width?: number;
	height?: number;
}

export function insertPicture(ctx: CommandContext, image: InsertImage): boolean {
	// Fit inside half the slide while keeping the image's own proportions.
	const maxW = ctx.deck.width * 0.5;
	const maxH = ctx.deck.height * 0.5;
	const naturalW = image.width && image.width > 0 ? image.width : maxW;
	const naturalH = image.height && image.height > 0 ? image.height : maxH;
	const scale = Math.min(maxW / naturalW, maxH / naturalH, 1);
	const w = naturalW * scale;
	const h = naturalH * scale;
	const frame: NewFrame = {
		x: (ctx.deck.width - w) / 2,
		y: (ctx.deck.height - h) / 2,
		w,
		h,
	};

	// The media part is named before the transaction starts so it is snapshotted
	// alongside everything else; otherwise undo would leave the image orphaned.
	const mediaPath = nextMediaPath(ctx.pkg, image.extension);
	return insert(
		ctx,
		"Insert picture",
		(tree) => buildPicture(ctx.pkg, tree, ctx.slide.partPath, image, frame, mediaPath),
		[mediaPath],
	);
}

export function insertTable(ctx: CommandContext, rows: number, columns: number): boolean {
	const frame = defaultFrame(ctx, 0.7, Math.min(0.6, 0.09 * rows));
	return insert(ctx, "Insert table", (tree) => buildTable(tree, frame, rows, columns));
}

// Same-slide copies share media relationships. Only the new nodes receive new ids.
export function duplicateAt(ctx: CommandContext, frames: Map<string, Frame>): boolean {
	if (!ctx.policy.edit || !ctx.policy.copy) return false;
	const tree = spTreeOf(ctx.pkg, ctx.slide.partPath);
	if (!tree) return false;
	const copies: Element[] = [];
	const ids = new Map<string, string>();
	const selection: string[] = [];
	let next = nextShapeId(tree);
	for (const shape of selectedShapes(ctx)) {
		const frame = frames.get(shape.id);
		if (!shape.source || !frame) continue;
		const copy = shape.source.cloneNode(true) as Element;
		if (!writeFrame(copy, frame)) return false;
		const previous = Array.from(copy.getElementsByTagNameNS("*", "cNvPr"), node => node.getAttribute("id"));
		let index = 0;
		reassignIds(copy, () => {
			const oldId = previous[index++];
			if (oldId) ids.set(oldId, String(next));
			return next++;
		});
		selection.push(shapeIdOf(copy)!);
		copies.push(copy);
	}
	if (!copies.length) return false;
	for (const copy of copies) {
		for (const tag of ["stCxn", "endCxn"]) {
			for (const ref of Array.from(copy.getElementsByTagNameNS("*", tag))) {
				const id = ids.get(ref.getAttribute("id") ?? "");
				if (id) ref.setAttribute("id", id);
				else ref.remove();
			}
		}
	}
	const done = ctx.editor.transact("Duplicate shapes", [ctx.slide.partPath], () => {
		tree.append(...copies);
		return true;
	});
	if (done) ctx.selection.set(ctx.slide.index - 1, selection);
	return done;
}

// A draft uses the normal rich-text editor but owns detached XML until commit.
// Leaving an empty box therefore cannot dirty the slide or clear redo history.
export const textDrafts = new WeakMap<HTMLElement, () => boolean>();

function fitTextWidth(box: HTMLElement): number {
	box.style.width = "max-content";
	const width = Math.max(32, box.offsetWidth + 2);
	box.style.removeProperty("width");
	return width;
}

/** PowerPoint's no-wrap auto-fit also applies when a saved text box is reopened. */
export function fitSavedTextBox(box: HTMLElement, commit: boolean): void {
	if (textDrafts.has(box)) return;
	const body = textBodyRegistry.get(box);
	const source = body?.source?.parentElement;
	if (!body || body.wrap || !source || source.localName !== "sp" ||
		!child(child(body.source, "bodyPr"), "spAutoFit")) return;
	const frame = readFrame(source);
	const el = box.closest<HTMLElement>("[data-shape-id]");
	if (!frame || !el) return;
	frame.w = fitTextWidth(box);
	el.style.width = frame.w + "px";
	frame.h = Math.max(frame.h, box.scrollHeight);
	el.style.height = frame.h + "px";
	if (commit) writeFrame(source, frame);
}

export function startTextBox(ctx: CommandContext, slide: HTMLElement, frame: NewFrame, auto: boolean): string | null {
	const tree = spTreeOf(ctx.pkg, ctx.slide.partPath);
	if (!tree || !ctx.policy.edit) return null;
	const sp = buildTextBox(tree, frame, "", auto);
	const parent = tree.cloneNode(false) as Element;
	parent.appendChild(sp);
	const shapes = parseShapeTree(parent, {pkg: ctx.pkg, partPath: ctx.slide.partPath, theme: DEFAULT_THEME}, NO_INHERITANCE);
	const el = renderSlide(ctx.deck, {...ctx.slide, shapes, templateShapes: 0}).firstElementChild as HTMLElement | null;
	const box = el?.querySelector<HTMLElement>('[data-editable="1"]');
	if (!el || !box) return null;
	slide.appendChild(el);
	// New input initially has no span from which to inherit the 18 pt default.
	box.style.fontSize = "18pt";
	const fit = () => {
		if (auto) {
			frame.w = fitTextWidth(box);
			el.style.width = frame.w + "px";
		}
		frame.h = Math.max(frame.h, box.scrollHeight);
		el.style.height = frame.h + "px";
		shapes[0].frame = {...shapes[0].frame, ...frame};
	};
	box.addEventListener("input", fit);
	textDrafts.set(box, () => {
		textDrafts.delete(box);
		box.removeEventListener("input", fit);
		fit();
		el.remove();
		if ((!box.textContent && !box.querySelector(".pptx-math")) || !ctx.policy.edit || !commitTextBody(box).changed) {
			ctx.selection.clear();
			return false;
		}
		writeFrame(sp, frame);
		return insert(ctx, "Insert text box", () => sp);
	});
	ctx.selection.set(ctx.slide.index - 1, [shapes[0].id]);
	return shapes[0].id;
}

export function placeDrawing(ctx: CommandContext, tool: Exclude<DrawingTool, {kind:"text"}>, frame: NewFrame,
	flipH: boolean, flipV: boolean, start: Connection | null = null, end: Connection | null = null): boolean {
	if (!ctx.policy.edit) return false;
	if (tool.kind === "shape") return insert(ctx, "Insert shape", tree => buildShape(tree, tool.preset, frame, tool.label));
	return insert(ctx, "Insert line", tree => {
		const line = buildLine(tree, frame, tool.style);
		writeConnection(line, "stCxn", start);
		writeConnection(line, "endCxn", end);
		writeFlip(line, "h", flipH);
		writeFlip(line, "v", flipV);
		return line;
	});
}

export function replacePicture(ctx: CommandContext, file: InsertImage): boolean {
	if (!ctx.policy.edit || ctx.selection.size !== 1 || !file.bytes.length ||
		!file.width || !file.height || !/^[a-z0-9]+$/i.test(file.extension)) return false;
	const [shape] = selectedShapes(ctx);
	if (shape?.kind !== "image" || !shape.source) return false;
	const source = shape.source;
	const blip = child(child(source, "blipFill"), "blip");
	if (!blip) return false;
	const h = pictureHeight(shape.frame.w, file.width, file.height, shape.crop);
	if (!Number.isFinite(h) || h <= 0) return false;
	const media = nextMediaPath(ctx.pkg, file.extension);
	return ctx.editor.transact("Replace picture", [...parts(ctx), media], () => {
		const id = addPictureMedia(ctx.pkg, ctx.slide.partPath, file, media);
		blip.removeAttributeNS(REL_NS, "link");
		blip.setAttributeNS(REL_NS, "r:embed", id);
		// A vector override would otherwise keep showing the previous picture.
		for (const svg of Array.from(blip.getElementsByTagNameNS("*", "svgBlip"))) svg.remove();
		if (Math.abs(shape.frame.h - h) > 0.001) writeFrame(source, {...shape.frame, h});
		return true;
	});
}
