import type { CommandContext } from "../edit/commands";
import { writeFrame } from "../edit/geometryWrite";
import { applyRunPatch, paragraphProps } from "../ooxml/format";
import { findShapesById, shapeIdOf, spTreeOf } from "../ooxml/tree";
import { EMU_PER_PX, PT_TO_PX, type Shape } from "../pptx/types";
import { child, children } from "../pptx/xml";
import { REL_NS, relativeTarget } from "../ooxml/rels";
import { GVML_FORMAT, SLIDES_FORMAT, writeGvml, writeSlidesPackage, type ClipPart, type ClipRel } from "./index";
import { contentTypes, decode, relationships, required, targetPath } from "./opc";
import type { OfficeBytes } from "./system";
import type { ZipArchive } from "../ooxml/zip";
import { cssColor } from "./html";

// GVML drops p:nvPr (and thus p:ph). Freeze the model's resolved layout/master
// values on the clone before converting it to a standalone drawing.
function expandPlaceholder(clone: Element, shape: Shape): void {
	if (!clone.querySelector(":scope > nvSpPr > nvPr > ph, :scope > nvPicPr > nvPr > ph")) return;
	writeFrame(clone, shape.frame);
	if (shape.kind !== "shape" || !shape.text) return;
	const align = { left: "l", center: "ctr", right: "r", justify: "just" };
	const paragraphs = children(child(clone, "txBody"), "p");
	for (const [i, paragraph] of shape.text.paragraphs.entries()) {
		const p = paragraphs[i];
		if (!p) continue;
		const props = paragraphProps(p);
		if (!props.hasAttribute("algn")) props.setAttribute("algn", align[paragraph.align]);
		const runs = [...p.children].filter(n => n.localName === "r" || n.localName === "fld");
		let index = 0;
		for (const run of paragraph.runs) {
			if (run.source?.localName !== "r" && run.source?.localName !== "fld") continue;
			const el = runs[index++];
			if (!el) continue;
			const rPr = child(el, "rPr");
			const hasFill = rPr && [...rPr.children].some(n => n.localName.endsWith("Fill"));
			applyRunPatch(el, {
				size: run.size / PT_TO_PX,
				bold: run.bold,
				italic: run.italic,
				color: hasFill ? undefined : cssColor(run.color) ?? undefined,
				font: child(rPr, "latin") || child(rPr, "ea") ? undefined : run.font,
			});
		}
	}
}

export function encodeSelection(ctx: Pick<CommandContext, "pkg" | "slide" | "selection" | "policy" | "slidePaths">, slide = ctx.selection.isEmpty): OfficeBytes | null {
	if (!ctx.policy?.copy) return null;
	const { pkg, selection } = ctx;
	const path = ctx.slide.partPath;
	const dirty = new Set(pkg.dirtyPartPaths);
	const archive: ZipArchive = {
		names: () => pkg.partPaths(), has: name => pkg.has(name),
		read: name => dirty.has(name) ? pkg.serializePart(name) : pkg.bytes(name),
	};
	if (slide) return { format: SLIDES_FORMAT, bytes: writeSlidesPackage(archive, ctx.slidePaths?.length ? [...ctx.slidePaths] : [path]) };
	const targets = findShapesById(spTreeOf(pkg, path), new Set(selection.ids));
	if (!targets.length) return null;
	const ids = new Set<string>();
	for (const el of targets) for (const node of [el, ...el.getElementsByTagName("*")]) {
		for (const attr of node.attributes) if (attr.namespaceURI === REL_NS) ids.add(attr.value);
	}
	const parts: ClipPart[] = [];
	const type = contentTypes(archive);
	const queued = new Set<string>();
	const drawing = "clipboard/drawings/drawing1.xml";
	function links(owner: string, output: string): ClipRel[] {
		const result: ClipRel[] = [];
		for (const rel of relationships(archive, owner)) {
			if (owner === path && !ids.has(rel.id)) continue;
			if (rel.external) { result.push(rel); continue; }
			const target = targetPath(owner, rel.target);
			// Do not include unselected slides through a hyperlink.
			if (rel.type.endsWith("/slide")) continue;
			queued.add(target);
			result.push({ ...rel, target: relativeTarget(output, target.replace(/^ppt\//, "clipboard/")) });
		}
		return result;
	}
	const rels = links(path, drawing);
	const selected = ctx.slide.shapes.slice(ctx.slide.templateShapes).filter(s => selection.has(s.id));
	const byId = new Map(selected.map(s => [s.id, s]));
	const shapes = targets.map(el => {
		const clone = el.cloneNode(true) as Element;
		const shape = byId.get(shapeIdOf(el)!);
		if (shape) expandPlaceholder(clone, shape);
		for (const n of clone.getElementsByTagName("*")) {
			const id = n.getAttributeNS(REL_NS, "id");
			if (id && !rels.some(rel => rel.id === id) && n.localName.startsWith("hlink")) n.remove();
		}
		return new XMLSerializer().serializeToString(clone);
	});
	for (const source of queued) {
		const output = source.replace(/^ppt\//, "clipboard/");
		parts.push({ path: output, bytes: required(archive, source), contentType: type(source), rels: links(source, output) });
	}
	const layout = pkg.relByKind(path, "slideLayout")?.target;
	const master = layout && pkg.relByKind(layout, "slideMaster")?.target;
	const theme = master && pkg.relByKind(master, "theme")?.target;
	const frames = selected.map(s => s.frame);
	const extent = (axis: "x" | "y", size: "w" | "h") => !frames.length ? 0 : Math.round(EMU_PER_PX *
		(Math.max(...frames.map(f => f[axis] + f[size])) - Math.min(...frames.map(f => f[axis]))));
	const bytes = writeGvml({ shapes, rels, parts, themeXml: theme ? decode(required(archive, theme)) : null,
		width: extent("x", "w"), height: extent("y", "h") });
	return { format: GVML_FORMAT, bytes, fromSlide: true };
}
