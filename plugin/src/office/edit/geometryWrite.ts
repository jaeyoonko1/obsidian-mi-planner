import { tableOf, writeTableSizes } from "../ooxml/table";
import { connectionSites, lineEndpoints, lineFrame, mappedAnchor, type Point } from "./dragMath";
import { geometryName, parseFrame } from "../pptx/geometry";
import type { Frame, Shape } from "../pptx/types";
import { EMU_PER_PX } from "../pptx/types";
import { child } from "../pptx/xml";

const A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main";
const P_NS = "http://schemas.openxmlformats.org/presentationml/2006/main";

const emu = (px: number) => Math.round(px * EMU_PER_PX);

/** The element that owns a shape's a:xfrm, and where the xfrm belongs inside it. */
function transformHost(source: Element): { host: Element; ns: string; after: string | null } | null {
	switch (source.localName) {
		case "sp":
		case "pic":
		case "cxnSp": {
			const spPr = child(source, "spPr");
			return spPr ? { host: spPr, ns: A_NS, after: null } : null;
		}
		case "grpSp": {
			const grpSpPr = child(source, "grpSpPr");
			return grpSpPr ? { host: grpSpPr, ns: A_NS, after: null } : null;
		}
		case "graphicFrame":
			// A graphic frame carries p:xfrm directly, between nvGraphicFramePr and graphic.
			return { host: source, ns: P_NS, after: "nvGraphicFramePr" };
		default:
			return null;
	}
}

/**
 * Write a shape's position and size back into its XML.
 *
 * A placeholder that inherited its frame from the layout has no a:xfrm of its
 * own; moving it creates one, which is exactly what PowerPoint does.
 */
export function writeShapeFrame(shape: Shape, frame: Frame): string | null {
	if (!shape.source) return null;
	return writeFrame(shape.source, frame) ? shape.sourcePart : null;
}

/** Write position and size onto a shape element. Returns false if it has no home for one. */
export function writeFrame(source: Element, frame: { x: number; y: number; w: number; h: number }): boolean {
	const target = transformHost(source);
	if (!target) return false;

	const doc = source.ownerDocument;
	const prefix = target.ns === P_NS ? "p" : "a";
	let xfrm = child(target.host, "xfrm");
	if (!xfrm) {
		xfrm = doc.createElementNS(target.ns, `${prefix}:xfrm`);
		const anchor = target.after ? child(target.host, target.after) : null;
		target.host.insertBefore(xfrm, anchor ? anchor.nextSibling : target.host.firstChild);
	}

	const linked = source.localName !== "cxnSp" && source.parentElement?.localName === "spTree"
		&& source.parentElement.getElementsByTagNameNS(P_NS, "cxnSp").length > 0;
	const oldFrame = linked ? parseFrame(xfrm) : null;
	let off = child(xfrm, "off");
	if (!off) {
		off = doc.createElementNS(A_NS, "a:off");
		xfrm.insertBefore(off, xfrm.firstChild);
	}
	let ext = child(xfrm, "ext");
	if (!ext) {
		ext = doc.createElementNS(A_NS, "a:ext");
		off.parentNode?.insertBefore(ext, off.nextSibling);
	}

	off.setAttribute("x", String(emu(frame.x)));
	off.setAttribute("y", String(emu(frame.y)));
	const cx = emu(Math.max(frame.w, 0)), cy = emu(Math.max(frame.h, 0));
	const tbl = source.localName === "graphicFrame" && tableOf(source);
	if (tbl) {
		if (Number(ext.getAttribute("cx")) !== cx) writeTableSizes(tbl, true, cx);
		if (Number(ext.getAttribute("cy")) !== cy) writeTableSizes(tbl, false, cy);
	}
	ext.setAttribute("cx", String(cx));
	ext.setAttribute("cy", String(cy));

	if (linked) {
		const actual = parseFrame(xfrm);
		if (actual) followConnections(source, actual, oldFrame);
	}
	return true;
}

/**
 * Set a shape's rotation, in degrees clockwise. OOXML stores it in sixtieths of
 * a degree, normalised to [0, 360).
 */
export function writeRotation(source: Element, degrees: number): boolean {
	const target = transformHost(source);
	if (!target) return false;
	const xfrm = child(target.host, "xfrm");
	if (!xfrm) return false;
	const normalised = ((degrees % 360) + 360) % 360;
	if (Math.abs(normalised) < 0.01) xfrm.removeAttribute("rot");
	else xfrm.setAttribute("rot", String(Math.round(normalised * 60000)));
	return true;
}

/** Toggle a horizontal or vertical flip. */
export function writeFlip(source: Element, axis: "h" | "v", flipped: boolean): boolean {
	const target = transformHost(source);
	if (!target) return false;
	const xfrm = child(target.host, "xfrm");
	if (!xfrm) return false;
	const name = axis === "h" ? "flipH" : "flipV";
	if (flipped) xfrm.setAttribute(name, "1");
	else xfrm.removeAttribute(name);
	return true;
}

/** Read a shape element's own frame, ignoring anything it inherits. */
export function readFrame(source: Element): Frame | null {
	const target = transformHost(source);
	if (!target) return null;
	return parseFrame(child(target.host, "xfrm"));
}

export interface Connection { id: string; idx: number }
export type End = "stCxn" | "endCxn";

export function writeConnection(line: Element, end: End, site: Connection | null): void {
	const props = child(child(line,"nvCxnSpPr"),"cNvCxnSpPr");
	if (!props) return;
	let ref = child(props,end);
	if (!site) {
		ref?.remove();
		return;
	}
	if (!ref) {
		ref = line.ownerDocument.createElementNS(A_NS,"a:"+end);
		const next = end === "stCxn" ? child(props,"endCxn") : null;
		props.insertBefore(ref, next ?? child(props,"extLst"));
	}
	ref.setAttribute("id",site.id);
	ref.setAttribute("idx",String(site.idx));
}

export function writeEndpoints(line: Element, a: Point, b: Point, rotation: number): void {
	const f = lineFrame(a,b,rotation);
	writeFrame(line,f);
	writeFlip(line,"h",f.flipH);
	writeFlip(line,"v",f.flipV);
}

function followConnections(source: Element, frame: Frame, previous: Frame | null): void {
	const tree = source.parentElement!;
	const lines = tree.getElementsByTagNameNS(P_NS, "cxnSp");
	if (!lines.length) return;
	const id = source.getElementsByTagNameNS(P_NS,"cNvPr")[0]?.getAttribute("id");
	if (!id) return;
	const sites = connectionSites(frame);
	const geom = geometryName(child(source,"spPr"));
	for (const line of Array.from(lines)) {
		if (line.parentElement !== tree) continue;
		const props = child(child(line,"nvCxnSpPr"),"cNvCxnSpPr");
		const startRef = child(props, "stCxn"), endRef = child(props, "endCxn");
		if (startRef?.getAttribute("id") !== id && endRef?.getAttribute("id") !== id) continue;
		const current = readFrame(line);
		if (!current) continue;
		const [a,b] = lineEndpoints(current);
		const resolve = (ref: Element | null, point: Point) => {
			if (!ref || ref.getAttribute("id") !== id) return;
			const index = Number(ref.getAttribute("idx"));
			if (previous?.w && previous.h && !["rect", "roundRect", "ellipse"].includes(geom))
				return mappedAnchor(point, previous, frame);
			return sites[geom === "ellipse" ? index / 2 : index] ??
				(previous && mappedAnchor(point, previous, frame));
		};
		const start = resolve(startRef, a), end = resolve(endRef, b);
		writeEndpoints(line, start ?? a, end ?? b, current.rot);
	}
}
