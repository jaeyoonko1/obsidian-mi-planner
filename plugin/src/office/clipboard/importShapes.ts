import type { CommandContext } from "../edit/commands";
import { A_NS, P_NS, nextShapeId, shapeIdOf, spTreeOf } from "../ooxml/tree";
import { REL_NS, ensureRelationship } from "../ooxml/rels";
import { EMU_PER_PX } from "../pptx/types";
import { parseXml } from "../pptx/xml";
import { readGvml, resolveThemeColors } from "./gvml";
import { encode, relPath, rootPart, targetPath } from "./opc";
import { openZip } from "../ooxml/zip";
import { PartImport } from "./parts";

export function importShapes(ctx: CommandContext, bytes: Uint8Array, destination = false, offset = 0, centerUnpositioned = false): boolean {
	if (!ctx.policy?.edit) return false;
	const clip = readGvml(bytes);
	const { shapes, parts, rels } = destination ? clip : resolveThemeColors(clip);
	const drawing = rootPart(openZip(bytes), "drawing");
	const path = ctx.slide.partPath;
	const tree = spTreeOf(ctx.pkg, path);
	if (!tree || !shapes.length) return false;
	const graph = new PartImport(ctx.pkg);
	const links = rels.filter(rel => !rel.type.endsWith("/theme"));
	const sources = new Map(parts.map(p => [p.path, p]));
	const queue = new Set(links.filter(rel => !rel.external).map(rel => targetPath(drawing, rel.target)));
	for (const source of queue) {
		const part = sources.get(source);
		if (!part) throw Error("개체의 연결 파일이 없어요. 다시 복사하세요.");
		graph.add(part);
		for (const rel of part.rels) if (!rel.external) queue.add(targetPath(source, rel.target));
	}
	const root = parseXml(encode('<root xmlns:a="' + A_NS + '" xmlns:p="' + P_NS + '" xmlns:r="' + REL_NS + '">' +
		shapes.join("") + '</root>')).documentElement;
	// GVML has no slide layout. Destination theme references resolve on the host slide.
	if (!destination && clip.themeXml) {
		const theme = parseXml(encode(clip.themeXml));
		for (const face of root.querySelectorAll("latin, ea, cs")) {
			const ref = /^\+(mj|mn)-(lt|ea|cs)$/.exec(face.getAttribute("typeface") ?? "");
			if (!ref) continue;
			const family = theme.querySelector(ref[1] === "mj" ? "majorFont" : "minorFont");
			const font = family?.querySelector(ref[2] === "lt" ? "latin" : ref[2])?.getAttribute("typeface");
			if (font) face.setAttribute("typeface", font);
		}
	}
	const ids = new Map<string, string>();
	let next = nextShapeId(tree);
	for (const node of root.getElementsByTagNameNS(P_NS, "cNvPr")) {
		const id = node.getAttribute("id")!;
		if (!ids.has(id)) ids.set(id, String(next++));
		node.setAttribute("id", ids.get(id)!);
	}
	for (const node of [...root.querySelectorAll("stCxn, endCxn")]) {
		const id = ids.get(node.getAttribute("id")!);
		if (id) node.setAttribute("id", id);
		else node.remove();
	}
	// Standalone Office drawings use a local origin. Keep slide offsets and internal duplicates intact.
	const origins = root.querySelectorAll(":scope > * > spPr > xfrm > off, :scope > * > grpSpPr > xfrm > off, :scope > * > xfrm > off, :scope > * > Choice > sp > spPr > xfrm > off, :scope > * > Fallback > sp > spPr > xfrm > off");
	let dx = offset * EMU_PER_PX, dy = dx;
	if (centerUnpositioned && root.children.length === 1 && origins[0]?.getAttribute("x") === "0" && origins[0].getAttribute("y") === "0") {
		dx += Math.round((ctx.deck.width * EMU_PER_PX - clip.width) / 2);
		dy += Math.round((ctx.deck.height * EMU_PER_PX - clip.height) / 2);
	}
	if (dx || dy) for (const off of origins) {
		off.setAttribute("x", String(Number(off.getAttribute("x")) + dx));
		off.setAttribute("y", String(Number(off.getAttribute("y")) + dy));
	}
	const selected: string[] = [];
	const done = ctx.editor.transact("개체 붙여넣기", [path, relPath(path), ...graph.paths()], () => {
		graph.write();
		const mapped = new Map(links.map(rel => [rel.id,
			ensureRelationship(ctx.pkg, path, rel.type, graph.target(drawing, rel), rel.external)]));
		for (const node of root.getElementsByTagName("*")) for (const attr of node.attributes) {
			if (attr.namespaceURI !== REL_NS || !attr.value) continue;
			const id = mapped.get(attr.value);
			if (!id) throw Error("개체 연결이 잘못되었어요. 다시 복사하세요.");
			attr.value = id;
		}
		for (const el of root.children) {
			const id = shapeIdOf(el);
			if (id) selected.push(id);
			tree.insertBefore(tree.ownerDocument.importNode(el, true), tree.querySelector(":scope > extLst"));
		}
		return true;
	});
	if (done) ctx.selection.set(ctx.slide.index - 1, selected);
	return done;
}
