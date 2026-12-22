import { encodeSelection } from "../clipboard/copy";
import { importSlides } from "../clipboard/importSlides";
import { REL_NS, removeRelationship, relsPathFor } from "../ooxml/rels";
import {
	addSlide,
	availableLayouts,
	deleteSlide,
	layoutOf,
	moveSlide,
	nextSlidePath,
	setSlideBackground,
	slidePaths,
	slideOpParts,
} from "../ooxml/slideOps";
import type { CommandContext } from "./commands";

export function listLayouts(ctx: CommandContext): { path: string; name: string }[] {
	return availableLayouts(ctx.pkg);
}

/** Insert a slide after the current one. Returns its position, or -1. */
export function newSlide(ctx: CommandContext, layoutPath?: string): number {
	const position = ctx.slide.index; // 1-based index of the current slide == insert after it
	const layout = layoutPath ?? layoutOf(ctx.pkg, ctx.slide.partPath) ?? availableLayouts(ctx.pkg)[0]?.path;
	if (!layout) return -1;

	// The path is predictable, so the part being created can be snapshotted along
	// with the rest: one undo then puts the whole operation back, not two.
	const created = nextSlidePath(ctx.pkg);
	const done = ctx.editor.transact(
		"New slide",
		slideOpParts(ctx.pkg, [created, relsPathFor(created)]),
		() => {
			addSlide(ctx.pkg, layout, position, created);
			return true;
		},
	);
	return done ? position : -1;
}

export function duplicateCurrentSlide(ctx: CommandContext): number {
	if (!ctx.policy?.copy || !ctx.policy.edit) {
		ctx.notify?.("문서 권한으로 복제할 수 없어요.");
		return -1;
	}
	const data = encodeSelection(ctx, true);
	return data ? importSlides(ctx, data.bytes) : -1;
}

export function deleteCurrentSlide(ctx: CommandContext): boolean {
	const path = ctx.slide.partPath;
	const notes = ctx.pkg.relByKind(path, "notesSlide")?.target;
	const touched = [path, relsPathFor(path)];
	if (notes) touched.push(notes, relsPathFor(notes));

	// Snapshot incoming links with the deleted slide so undo restores both ends.
	const incoming = new Map<string, Set<string>>();
	for (const file of ctx.pkg.partPaths()) {
		const owner = file.replace(/(^|\/)_rels\/([^/]+)\.rels$/, "$1$2");
		if (owner === file || owner === path || owner === notes) continue;
		for (const link of ctx.pkg.rels(owner).values()) {
			if (link.external || link.target.split("#")[0] !== path) continue;
			const ids = incoming.get(owner) ?? new Set<string>();
			ids.add(link.id);
			incoming.set(owner, ids);
		}
	}
	for (const owner of incoming.keys()) touched.push(owner, relsPathFor(owner));
	return ctx.editor.transact("Delete slide", slideOpParts(ctx.pkg, touched), () => {
		if (!deleteSlide(ctx.pkg, path)) return false;
		for (const [owner, ids] of incoming) {
			for (const node of [...(ctx.pkg.xml(owner)?.getElementsByTagName("*") ?? [])]) {
				if (ids.has(node.getAttributeNS(REL_NS, "id") ?? "")) node.remove();
			}
			for (const id of ids) removeRelationship(ctx.pkg, owner, id);
		}
		return true;
	});
}

/** Move the current slide by `delta` positions. Returns its new index, or -1. */
export function moveCurrentSlide(ctx: CommandContext, delta: number): number {
	const order = slidePaths(ctx.pkg);
	const from = order.indexOf(ctx.slide.partPath);
	if (from === -1) return -1;
	const to = Math.max(0, Math.min(order.length - 1, from + delta));
	if (to === from) return -1;

	const done = ctx.editor.transact("Reorder slides", slideOpParts(ctx.pkg), () =>
		moveSlide(ctx.pkg, from, to),
	);
	return done ? to : -1;
}

/** Move a slide from one position to another, for thumbnail drag and drop. */
export function reorderSlide(ctx: CommandContext, from: number, to: number): boolean {
	return ctx.editor.transact("Reorder slides", slideOpParts(ctx.pkg), () => moveSlide(ctx.pkg, from, to));
}

/** Set or clear the current slide's own background colour. */
export function setSlideBackgroundColor(ctx: CommandContext, color: string | null): boolean {
	return ctx.editor.transact(
		color === null ? "Reset background" : "Slide background",
		[ctx.slide.partPath],
		() => setSlideBackground(ctx.pkg, ctx.slide.partPath, color),
	);
}

export function canDeleteSlide(ctx: CommandContext): boolean {
	return ctx.deck.slides.length > 1;
}
