import type { Run, Shape, TextBody, Paragraph } from "../pptx/types";
import { PT_TO_PX } from "../pptx/types";
import { child } from "../pptx/xml";
import {
	type OutlinePatch,
	type ParagraphPatch,
	type RunPatch,
	applyGeometry,
	applyHyperlink,
	applyParagraphPatch,
	applyParagraphPatchToBody,
	applyRunPatch,
	applyRunPatchToBody,
	applyShapeFill,
	applyShapeOutline,
	applyTextAnchor,
	splitRun,
} from "../ooxml/format";
import { REL_BASE, ensureRelationship, relsPathFor } from "../ooxml/rels";
import { writeFlip, writeFrame, writeRotation } from "./geometryWrite";
import type { CommandContext } from "./commands";
import { selectedShapes } from "./commands";
import { currentTextSelection } from "./textSelection";

function parts(ctx: CommandContext): string[] {
	return [ctx.slide.partPath, relsPathFor(ctx.slide.partPath)];
}

function targetBodies(ctx: CommandContext): TextBody[] {
	const out: TextBody[] = [];
	for (const shape of selectedShapes(ctx)) {
		if (shape.kind === "shape" && shape.text?.source) out.push(shape.text);
		if (shape.kind !== "table") continue;
		const cells = ctx.tableSelection?.shapeId === shape.id ? ctx.tableSelection.cells : null;
		shape.table.rows.forEach((row, r) => row.cells.forEach((cell, c) => {
			if (cell.merged || !cell.text?.source) return;
			if (cells && (r > cells.r1 || r + cell.rowSpan <= cells.r0 || c > cells.c1 || c + cell.colSpan <= cells.c0)) return;
			out.push(cell.text);
		}));
	}
	return out;
}

export function applyTextFormat(ctx: CommandContext, patch: RunPatch, label: string): boolean {
	if (!ctx.policy.edit) return false;
	const box = ctx.textEditor?.formatBox;
	if (box) {
		const selection = currentTextSelection(box, true);
		if (!selection) return false;
		if (!selection.runs.length && selection.collapsed) {
			ctx.textEditor!.setTyping(patch, selection.range[0]);
			return true;
		}
		return ctx.editor.transact(label, [ctx.slide.partPath], () => {
			let changed = false;
			for (const { run, start, end } of selection.runs) {
				if (!run.source || run.equation) continue;
				const target = splitRun(run.source, start, end);
				if (target) { applyRunPatch(target, patch); changed = true; }
			}
			return changed;
		});
	}

	const bodies = targetBodies(ctx);
	if (bodies.length === 0) return false;
	return ctx.editor.transact(label, [ctx.slide.partPath], () => {
		let changed = false;
		for (const body of bodies) {
			if (body.source && applyRunPatchToBody(body.source, patch)) changed = true;
		}
		return changed;
	});
}

export const fontSizes = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 66, 72, 80, 88, 96];

export function stepFontSize(ctx: CommandContext, delta: 1 | -1): boolean {
	const current = textState(ctx)?.size;
	if (current == null) return false;
	const size = delta > 0 ? fontSizes.find(n => n > current) : [...fontSizes].reverse().find(n => n < current);
	return size !== undefined && applyTextFormat(ctx, { size }, "글자 크기");
}

export function clearTextFormat(ctx: CommandContext): boolean {
	return applyTextFormat(ctx, { clear: true }, "글자 서식 지우기");
}

export const scriptBaseline = { superscript: 30000, subscript: -25000 } as const;

export function toggleScript(ctx: CommandContext, script: keyof typeof scriptBaseline, label: string): boolean {
	const baseline = scriptBaseline[script];
	return applyTextFormat(ctx, { baseline: textState(ctx)?.baseline === baseline ? 0 : baseline }, label);
}

export function alignParagraph(ctx: CommandContext, align: NonNullable<ParagraphPatch["align"]>): boolean {
	return applyParagraphFormat(ctx, { align }, "단락 맞춤");
}

export function applyParagraphFormat(ctx: CommandContext, patch: ParagraphPatch, label: string): boolean {
	if (!ctx.policy.edit) return false;
	const box = ctx.textEditor?.formatBox;
	if (box) {
		const selection = currentTextSelection(box);
		if (!selection?.paragraphs.length) return false;
		return ctx.editor.transact(label, [ctx.slide.partPath], () => {
			for (const para of selection.paragraphs) applyParagraphPatch(para, patch);
			return true;
		});
	}

	const bodies = targetBodies(ctx);
	if (!bodies.length) return false;
	return ctx.editor.transact(label, [ctx.slide.partPath], () => {
		let changed = false;
		for (const body of bodies) {
			if (body.source && applyParagraphPatchToBody(body.source, patch)) changed = true;
		}
		return changed;
	});
}

export function applyParagraphFormatAt(
	ctx: CommandContext,
	shapeId: string,
	paragraphIndex: number,
	patch: ParagraphPatch,
	label: string,
): boolean {
	const own = ctx.slide.shapes.slice(ctx.slide.templateShapes);
	const shape = own.find((s) => s.id === shapeId);
	if (!shape || shape.kind !== "shape") return false;
	const para = shape.text?.paragraphs[paragraphIndex]?.source;
	if (!para) return false;
	return ctx.editor.transact(label, parts(ctx), () => {
		applyParagraphPatch(para, patch);
		return true;
	});
}

export function setFill(ctx: CommandContext, color: string | null): boolean {
	const shapes = selectedShapes(ctx).filter((s) => s.source && child(s.source, "spPr"));
	if (shapes.length === 0) return false;
	return ctx.editor.transact(color === null ? "No fill" : "Fill", parts(ctx), () => {
		let changed = false;
		for (const shape of shapes) {
			if (shape.source && applyShapeFill(shape.source, color)) changed = true;
		}
		return changed;
	});
}

export function setOutline(ctx: CommandContext, patch: OutlinePatch, label: string): boolean {
	const shapes = selectedShapes(ctx).filter((s) => s.source && child(s.source, "spPr"));
	if (shapes.length === 0) return false;
	return ctx.editor.transact(label, parts(ctx), () => {
		let changed = false;
		for (const shape of shapes) {
			if (shape.source && applyShapeOutline(shape.source, patch)) changed = true;
		}
		return changed;
	});
}

export function setVerticalAnchor(ctx: CommandContext, anchor: "t" | "ctr" | "b"): boolean {
	const shapes = selectedShapes(ctx).filter((s) => s.kind === "shape" && s.text);
	if (shapes.length === 0) return false;
	return ctx.editor.transact("Vertical alignment", parts(ctx), () => {
		let changed = false;
		for (const shape of shapes) {
			if (shape.source && applyTextAnchor(shape.source, anchor)) changed = true;
		}
		return changed;
	});
}

// ------------------------------------------------------- current values

export interface TextState {
	baseline: number | null;
	bold: boolean;
	italic: boolean;
	underline: boolean;
	strike: boolean;
	/** Points, or null when the selection is mixed. */
	size: number | null;
	color: string | null;
	font: string | null;
	align: string | null;
	bulleted: boolean;
	numbered: boolean;
}

/** What the ribbon should show for the current selection. */
export function textState(ctx: CommandContext | null): TextState | null {
	if (!ctx) return null;
	const runs: Run[] = [];
	const box = ctx.textEditor?.formatBox;
	const selection = currentTextSelection(box ?? null);
	const paragraphs: Paragraph[] = [];
	if (box) {
		if (!selection) return null;
		const [a, b] = selection.range;
		paragraphs.push(...selection.body.paragraphs.slice(a.paragraph, b.paragraph + 1));
		for (const { run } of selection.runs) runs.push(run);
		if (!runs.length && selection.caretRun) runs.push(selection.caretRun);
	} else {
		for (const body of targetBodies(ctx)) {
			for (const para of body.paragraphs) {
				paragraphs.push(para);
				for (const run of para.runs) if (run.text || para.runs.length === 1) runs.push(run);
			}
		}
	}
	if (!runs.length) return null;
	const align = paragraphs.every(p => p.align === paragraphs[0]?.align) ? paragraphs[0]?.align ?? null : null;
	const bulleted = paragraphs.every(p => {
		const props = child(p.source, "pPr");
		return !!(p.bullet || (box && p.editingBullet) || child(props, "buChar") || child(props, "buAutoNum"));
	});
	const numbered = bulleted && paragraphs.every(p => (p.bullet ?? p.editingBullet)?.kind === "number");
	const typing = selection?.collapsed ? ctx.textEditor?.typing : undefined;

	const all = <T>(pick: (r: Run) => T): T | null => {
		const first = pick(runs[0]);
		return runs.every((r) => pick(r) === first) ? first : null;
	};

	return {
		baseline: typing?.baseline ?? all(r => r.baseline * 1000),
		bold: typing?.bold ?? runs.every((r) => r.bold),
		italic: typing?.italic ?? runs.every((r) => r.italic),
		underline: typing?.underline ?? runs.every((r) => r.underline),
		strike: typing?.strike ?? runs.every((r) => r.strike),
		size: typing?.size ?? (() => {
			const px = all((r) => Math.round(r.size * 100) / 100);
			return px === null ? null : Math.round((px / PT_TO_PX) * 10) / 10;
		})(),
		color: typing?.color ?? all((r) => r.color),
		font: typing?.font ?? all((r) => r.font),
		align,
		bulleted,
		numbered,
	};
}

/** The fill colour shown on the ribbon, when the selection agrees on one. */
export function fillState(ctx: CommandContext | null): string | null {
	if (!ctx) return null;
	const shapes = selectedShapes(ctx);
	if (shapes.length === 0) return null;
	const first = shapes[0];
	if (first.kind !== "shape" || !first.fill || first.fill.kind !== "solid") return null;
	return first.fill.color;
}

export function outlineState(ctx: CommandContext | null): string | null {
	if (!ctx) return null;
	const shapes = selectedShapes(ctx);
	const first = shapes[0];
	if (!first) return null;
	if (first.kind === "shape" || first.kind === "line") return first.stroke?.color ?? null;
	return null;
}

// ------------------------------------------------------ geometry & shape

export interface GeometryPatch {
	x?: number;
	y?: number;
	w?: number;
	h?: number;
	rotation?: number;
}

/** Position, size and rotation as the ribbon's number fields show them. */
export function geometryState(ctx: CommandContext | null): {
	x: number | null;
	y: number | null;
	w: number | null;
	h: number | null;
	rotation: number | null;
} | null {
	if (!ctx) return null;
	const shapes = selectedShapes(ctx);
	if (shapes.length === 0) return null;
	const agree = (pick: (s: Shape) => number): number | null => {
		const first = Math.round(pick(shapes[0]) * 100) / 100;
		return shapes.every((s) => Math.round(pick(s) * 100) / 100 === first) ? first : null;
	};
	return {
		x: agree((s) => s.frame.x),
		y: agree((s) => s.frame.y),
		w: agree((s) => s.frame.w),
		h: agree((s) => s.frame.h),
		rotation: agree((s) => s.frame.rot),
	};
}

export function setGeometry(ctx: CommandContext, patch: GeometryPatch, label: string): boolean {
	const shapes = selectedShapes(ctx).filter((s) => s.source);
	if (shapes.length === 0) return false;
	return ctx.editor.transact(label, parts(ctx), () => {
		let changed = false;
		for (const shape of shapes) {
			if (!shape.source) continue;
			const frame = {
				...shape.frame,
				x: patch.x ?? shape.frame.x,
				y: patch.y ?? shape.frame.y,
				w: Math.max(1, patch.w ?? shape.frame.w),
				h: Math.max(1, patch.h ?? shape.frame.h),
			};
			if (writeFrame(shape.source, frame)) changed = true;
			if (patch.rotation !== undefined && writeRotation(shape.source, patch.rotation)) {
				changed = true;
			}
		}
		return changed;
	});
}

/** Rotate by a relative amount, for the 90-degree buttons. */
export function rotateBy(ctx: CommandContext, degrees: number): boolean {
	const shapes = selectedShapes(ctx).filter((s) => s.source);
	if (shapes.length === 0) return false;
	return ctx.editor.transact(`Rotate ${degrees}°`, parts(ctx), () => {
		let changed = false;
		for (const shape of shapes) {
			if (!shape.source) continue;
			// A placeholder with no a:xfrm has nowhere to record a rotation yet.
			writeFrame(shape.source, shape.frame);
			if (writeRotation(shape.source, shape.frame.rot + degrees)) changed = true;
		}
		return changed;
	});
}

export function flipSelection(ctx: CommandContext, axis: "h" | "v"): boolean {
	const shapes = selectedShapes(ctx).filter((s) => s.source);
	if (shapes.length === 0) return false;
	return ctx.editor.transact(axis === "h" ? "Flip horizontal" : "Flip vertical", parts(ctx), () => {
		let changed = false;
		for (const shape of shapes) {
			if (!shape.source) continue;
			writeFrame(shape.source, shape.frame);
			const current = axis === "h" ? shape.frame.flipH : shape.frame.flipV;
			if (writeFlip(shape.source, axis, !current)) changed = true;
		}
		return changed;
	});
}

/** Swap the preset geometry of every selected shape. */
export function changeShape(ctx: CommandContext, preset: string, label: string): boolean {
	const shapes = selectedShapes(ctx).filter((s) => s.kind === "shape" && s.source);
	if (shapes.length === 0) return false;
	return ctx.editor.transact(`Change to ${label.toLowerCase()}`, parts(ctx), () => {
		let changed = false;
		for (const shape of shapes) {
			if (shape.source && applyGeometry(shape.source, preset)) changed = true;
		}
		return changed;
	});
}

// ----------------------------------------------------------- hyperlinks

/** Attach a hyperlink to the selected text, or to all text in the shape. */
export function setHyperlink(ctx: CommandContext, url: string | null): boolean {
	const selection = currentTextSelection(ctx.textEditor?.formatBox ?? null, true);
	const targets: Element[] = [];

	if (!ctx.policy.edit || (ctx.textEditor?.formatBox && !selection)) return false;
	if (!selection) {
		for (const body of targetBodies(ctx)) {
			if (!body.source) continue;
			for (const para of Array.from(body.source.getElementsByTagName("*"))) {
				if (para.localName === "r") targets.push(para);
			}
		}
	}
	if (!selection?.runs.length && !targets.length) return false;

	return ctx.editor.transact(url ? "Add link" : "Remove link", parts(ctx), () => {
		for (const { run, start, end } of selection?.runs ?? []) {
			if (!run.source || run.equation) continue;
			const split = splitRun(run.source, start, end);
			if (split) targets.push(split);
		}
		if (!targets.length) return false;
		const relId =
			url === null
				? null
				: ensureRelationship(
						ctx.pkg,
						ctx.slide.partPath,
						`${REL_BASE}/hyperlink`,
						url,
						true,
					);
		for (const runEl of targets) applyHyperlink(runEl, relId);
		return true;
	});
}

/** The link on the first selected run, so the ribbon can prefill the prompt. */
export function hyperlinkState(ctx: CommandContext | null): string | null {
	if (!ctx) return null;
	for (const shape of selectedShapes(ctx)) {
		if (shape.kind !== "shape" || !shape.text) continue;
		for (const para of shape.text.paragraphs) {
			for (const run of para.runs) if (run.link) return run.link;
		}
	}
	return null;
}

// ------------------------------------------------------- format painter

interface CopiedFormat {
	run: RunPatch;
	fill: string | null | undefined;
	outline: string | null | undefined;
}

let copiedFormat: CopiedFormat | null = null;

export function clearCopiedFormat(): void { copiedFormat = null; }

export function hasCopiedFormat(): boolean {
	return copiedFormat !== null;
}

/** Remember the formatting of the first selected shape. */
export function copyFormatting(ctx: CommandContext): boolean {
	if (!ctx.policy?.copy) return false;
	const shapes = selectedShapes(ctx);
	const first = shapes[0];
	if (!first) return false;
	const box = ctx.textEditor?.formatBox;
	const selected = currentTextSelection(box ?? null)?.runs.find(({ run }) => run.source && !run.equation)?.run;
	if (box && !selected) return false;
	if (selected) {
		const { bold, italic, underline, strike, font, color, baseline, size } = selected;
		copiedFormat = {
			run: { bold, italic, underline, strike, font, color, baseline: baseline * 1000, size: size / PT_TO_PX },
			fill: undefined, outline: undefined,
		};
		return true;
	}
	const text = textState(ctx);
	copiedFormat = {
		run: text
			? {
					bold: text.bold,
					italic: text.italic,
					underline: text.underline,
					strike: text.strike,
					...(text.baseline !== null ? { baseline: text.baseline } : {}),
					...(text.size !== null ? { size: text.size } : {}),
					...(text.color !== null ? { color: text.color } : {}),
					...(text.font !== null ? { font: text.font } : {}),
				}
			: {},
		fill: first.kind === "shape" && first.fill?.kind === "solid" ? first.fill.color : undefined,
		outline:
			first.kind === "shape" || first.kind === "line" ? (first.stroke?.color ?? null) : undefined,
	};
	return true;
}

/** Apply the remembered formatting to the current selection. */
export function pasteFormatting(ctx: CommandContext): boolean {
	const format = copiedFormat;
	if (!format || !ctx.policy.edit) return false;
	if (ctx.textEditor?.formatBox || ctx.tableSelection?.cells || (format.fill === undefined && format.outline === undefined)) {
		return applyTextFormat(ctx, format.run, "서식 붙여넣기");
	}
	const shapes = selectedShapes(ctx).filter((s) => s.source);
	if (shapes.length === 0) return false;

	return ctx.editor.transact("Paste formatting", parts(ctx), () => {
		let changed = false;
		for (const shape of shapes) {
			if (!shape.source) continue;
			if (shape.kind === "shape" && shape.text?.source) {
				applyRunPatchToBody(shape.text.source, format.run);
				changed = true;
			}
			if (format.fill !== undefined && applyShapeFill(shape.source, format.fill)) changed = true;
			if (format.outline !== undefined) {
				applyShapeOutline(shape.source, { color: format.outline });
				changed = true;
			}
		}
		return changed;
	});
}
