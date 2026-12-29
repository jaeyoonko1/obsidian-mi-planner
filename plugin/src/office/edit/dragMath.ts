/**
 * The geometry behind direct manipulation, with nothing in it that touches the
 * DOM or the deck.
 *
 * Resizing a rotated shape and snapping a drag are the two places where an
 * arithmetic slip does not throw, does not fail to save, and does not look
 * wrong until someone notices a box has crept. Keeping them here means they can
 * be tested against numbers rather than against a gesture.
 */
import { EMU_PER_PX, type Crop, type Frame, type Shape } from "../pptx/types";

export type HandleId = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

export interface Handle {
	id: HandleId;
	/** Where the handle sits on the box, as a fraction of its width and height. */
	fx: number;
	fy: number;
	cursor: string;
}

export const HANDLES: Handle[] = [
	{ id: "nw", fx: 0, fy: 0, cursor: "nwse-resize" },
	{ id: "n", fx: 0.5, fy: 0, cursor: "ns-resize" },
	{ id: "ne", fx: 1, fy: 0, cursor: "nesw-resize" },
	{ id: "e", fx: 1, fy: 0.5, cursor: "ew-resize" },
	{ id: "se", fx: 1, fy: 1, cursor: "nwse-resize" },
	{ id: "s", fx: 0.5, fy: 1, cursor: "ns-resize" },
	{ id: "sw", fx: 0, fy: 1, cursor: "nesw-resize" },
	{ id: "w", fx: 0, fy: 0.5, cursor: "ew-resize" },
];

export const DRAG_THRESHOLD = 2;
export const MIN_SIZE = 6;
export const SNAP = 6;
/** Rotation snaps to this many degrees while Shift is held. */
export const ROTATE_SNAP = 15;

/** Resize a rotated shape along its own axes, holding the anchor corner still. */
export function rotatedResize(
	start: Frame,
	handle: { fx: number; fy: number },
	dx: number,
	dy: number,
	keepAspect: boolean,
	centered = false,
): Frame {
	const theta = (start.rot * Math.PI) / 180;
	const cos = Math.cos(theta);
	const sin = Math.sin(theta);
	const factor = centered ? 2 : 1;
	const localDx = (dx * cos + dy * sin) * factor;
	const localDy = (-dx * sin + dy * cos) * factor;

	const movesLeft = handle.fx === 0;
	const movesRight = handle.fx === 1;
	const movesTop = handle.fy === 0;
	const movesBottom = handle.fy === 1;

	let w = start.w + (movesRight ? localDx : movesLeft ? -localDx : 0);
	let h = start.h + (movesBottom ? localDy : movesTop ? -localDy : 0);
	if (keepAspect && movesLeft !== movesRight && movesTop !== movesBottom && start.w > 0 && start.h > 0) {
		const ratio = start.w / start.h;
		if (Math.abs(w - start.w) <= Math.abs(h - start.h)) w = h * ratio;
		w = Math.max(w, MIN_SIZE, MIN_SIZE * ratio);
		h = w / ratio;
	}
	w = Math.max(MIN_SIZE, w);
	h = Math.max(MIN_SIZE, h);

	if (centered) return {...start, x:start.x + (start.w-w)/2, y:start.y + (start.h-h)/2, w, h};

	const anchorX = movesLeft ? 1 : 0;
	const anchorY = movesTop ? 1 : 0;
	const a0x = (anchorX ? start.w : 0) - start.w / 2;
	const a0y = (anchorY ? start.h : 0) - start.h / 2;
	const a1x = (anchorX ? w : 0) - w / 2;
	const a1y = (anchorY ? h : 0) - h / 2;
	const cx = start.x + start.w / 2 + (a0x - a1x) * cos - (a0y - a1y) * sin;
	const cy = start.y + start.h / 2 + (a0x - a1x) * sin + (a0y - a1y) * cos;
	return { ...start, x: cx - w / 2, y: cy - h / 2, w, h };
}

/** Keep the in-memory model in step so the selection survives without a rebuild. */
export function applyToModel(shape: Shape, frame: Frame): void {
	shape.frame.x = frame.x;
	shape.frame.y = frame.y;
	shape.frame.w = frame.w;
	shape.frame.h = frame.h;
}

export function unionFrame(frames: Frame[]): Frame {
	const left = Math.min(...frames.map((f) => f.x));
	const top = Math.min(...frames.map((f) => f.y));
	const right = Math.max(...frames.map((f) => f.x + f.w));
	const bottom = Math.max(...frames.map((f) => f.y + f.h));
	return { x: left, y: top, w: right - left, h: bottom - top, rot: 0, flipH: false, flipV: false };
}

export function sameFrame(a: Frame, b: Frame): boolean {
	return (
		Math.abs(a.x - b.x) < 0.01 &&
		Math.abs(a.y - b.y) < 0.01 &&
		Math.abs(a.w - b.w) < 0.01 &&
		Math.abs(a.h - b.h) < 0.01
	);
}

export function intersects(a: Frame, b: { x: number; y: number; w: number; h: number }): boolean {
	return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function bestSnap(
	values: number[],
	guides: number[],
	threshold: number,
): { delta: number; guide: number } | null {
	let best: { delta: number; guide: number } | null = null;
	for (const value of values) {
		for (const guide of guides) {
			const delta = guide - value;
			if (Math.abs(delta) > threshold) continue;
			if (!best || Math.abs(delta) < Math.abs(best.delta)) best = { delta, guide };
		}
	}
	return best;
}

export function moveOffset(
	bounds: Frame, dx: number, dy: number, guides: { xs: number[]; ys: number[] },
	threshold: number, shift: boolean,
) {
	const horizontal = Math.abs(dx) >= Math.abs(dy);
	const lockX = shift && !horizontal;
	const lockY = shift && horizontal;
	const x = bounds.x + dx, y = bounds.y + dy;
	const snap = threshold > 0 && (dx !== 0 || dy !== 0);
	const sx = snap && !lockX && bestSnap([x, x + bounds.w / 2, x + bounds.w], guides.xs, threshold);
	const sy = snap && !lockY && bestSnap([y, y + bounds.h / 2, y + bounds.h], guides.ys, threshold);
	return {
		dx: lockX ? 0 : dx + (sx ? sx.delta : 0),
		dy: lockY ? 0 : dy + (sy ? sy.delta : 0),
		xs: sx ? [sx.guide] : [], ys: sy ? [sy.guide] : [],
	};
}

export interface Point { x: number; y: number }

export function drawnFrame(a: Point, b: Point, shift: boolean, line: boolean) {
	let dx = b.x - a.x, dy = b.y - a.y;
	if (shift) {
		const size = Math.max(Math.abs(dx), Math.abs(dy));
		const limit = line ? size * Math.tan(Math.PI / 8) : 0;
		dx = Math.abs(dx) < limit ? 0 : dx < 0 ? -size : size;
		dy = Math.abs(dy) < limit ? 0 : dy < 0 ? -size : size;
	}
	return { x: a.x + Math.min(0, dx), y: a.y + Math.min(0, dy),
		w: Math.abs(dx), h: Math.abs(dy) };
}

export function nudgeStep(fine: boolean): number {
	return fine ? 1 : 72000 / EMU_PER_PX;
}

export function pictureHeight(width: number, naturalW: number, naturalH: number, crop: Crop | null): number {
	const visibleW = crop ? 1 - crop.l - crop.r : 1;
	const visibleH = crop ? 1 - crop.t - crop.b : 1;
	return width * naturalH * visibleH / (naturalW * visibleW);
}

export function contained(f: Frame, box: Pick<Frame, "x"|"y"|"w"|"h">): boolean {
	const radians = f.rot * Math.PI / 180;
	const c = Math.abs(Math.cos(radians)), s = Math.abs(Math.sin(radians));
	const halfW = (f.w * c + f.h * s) / 2, halfH = (f.w * s + f.h * c) / 2;
	const x = f.x + f.w / 2, y = f.y + f.h / 2;
	return x - halfW >= box.x - 1e-8 && x + halfW <= box.x + box.w + 1e-8 &&
		y - halfH >= box.y - 1e-8 && y + halfH <= box.y + box.h + 1e-8;
}

function rotatePoint(f: Frame, x: number, y: number): Point {
	const angle = f.rot * Math.PI / 180, c = Math.cos(angle), s = Math.sin(angle);
	if (f.flipH) x = -x;
	if (f.flipV) y = -y;
	return {x:f.x + f.w / 2 + x*c - y*s, y:f.y + f.h / 2 + x*s + y*c};
}

/** DrawingML rectangle indices run counter-clockwise from the top. */
export function connectionSites(f: Frame): Point[] {
	return [rotatePoint(f,0,-f.h/2), rotatePoint(f,-f.w/2,0),
		rotatePoint(f,0,f.h/2), rotatePoint(f,f.w/2,0)];
}

export function lineEndpoints(f: Frame): [Point,Point] {
	return [rotatePoint(f,-f.w/2,-f.h/2), rotatePoint(f,f.w/2,f.h/2)];
}

export function lineFrame(a: Point, b: Point, rot: number): Frame {
	const angle = rot * Math.PI / 180, c = Math.cos(angle), s = Math.sin(angle);
	const dx = (b.x-a.x)*c + (b.y-a.y)*s, dy = (b.y-a.y)*c - (b.x-a.x)*s;
	const w = Math.abs(dx), h = Math.abs(dy);
	return {x:(a.x+b.x-w)/2, y:(a.y+b.y-h)/2, w, h, rot, flipH:dx < 0, flipV:dy < 0};
}

/** Keep the original anchor for freeform shapes whose connection indices are custom. */
export function mappedAnchor(point: Point, from: Frame, to: Frame): Point {
	const angle = from.rot * Math.PI / 180, c = Math.cos(angle), s = Math.sin(angle);
	const dx = point.x - from.x - from.w/2, dy = point.y - from.y - from.h/2;
	const x = (dx*c + dy*s) * (from.flipH ? -1 : 1);
	const y = (dy*c - dx*s) * (from.flipV ? -1 : 1);
	return rotatePoint(to, from.w ? x*to.w/from.w : x, from.h ? y*to.h/from.h : y);
}
