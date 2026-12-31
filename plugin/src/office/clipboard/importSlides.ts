import type { CommandContext } from "../edit/commands";
import { ensureRelationship, REL_NS } from "../ooxml/rels";
import { layoutOf, PRESENTATION, registerSlide, slideOpParts } from "../ooxml/slideOps";
import { child, children, p } from "../ooxml/tree";
import { parseXml } from "../pptx/xml";
import type { PptxPackage } from "../pptx/package";
import { readSlidesPackage, type SlidesClip } from "./slides";
import { PartImport } from "./parts";
import { contentTypes, declaration, documentRels, encode, relationships, required, targetPath } from "./opc";
import { sameBytes } from "./system";

function serialise(root: Element): Uint8Array {
	return encode(declaration + new XMLSerializer().serializeToString(root));
}

function scalePart(root: Element, x: number, y: number): void {
	// Nested group coordinates are in chOff/chExt space, not slide space.
	for (const xf of root.querySelectorAll("xfrm")) {
		if (xf.closest("grpSp") && xf.parentElement?.parentElement !== xf.closest("grpSp")) continue;
		if (xf.closest("grpSp")?.parentElement?.closest("grpSp")) continue;
		for (const [node, axis, ratio] of [
			["off", "x", x], ["off", "y", y], ["ext", "cx", x], ["ext", "cy", y],
		] as const) {
			const el = child(xf, node);
			if (el?.hasAttribute(axis)) el.setAttribute(axis, String(Math.round(Number(el.getAttribute(axis)) * ratio)));
		}
	}
	for (const el of root.querySelectorAll("rPr, defRPr, endParaRPr")) {
		if (el.hasAttribute("sz")) el.setAttribute("sz", String(Math.round(Number(el.getAttribute("sz")) * Math.min(x, y))));
	}
	for (const el of root.querySelectorAll("gridCol, tr")) {
		const width = el.localName === "gridCol", attr = width ? "w" : "h";
		if (el.hasAttribute(attr)) el.setAttribute(attr, String(Math.round(Number(el.getAttribute(attr)) * (width ? x : y))));
	}
}

// Match a subset package too: writeSlidesPackage omits unused sibling layouts.
// Compare the XML and referenced resources, ignoring only assigned layout IDs.
function matchMaster(pkg: PptxPackage, clip: SlidesClip, source: string, x: number, y: number): Map<string,string> | null {
	const zip = clip.archive;
	for (const rel of pkg.rels(PRESENTATION).values()) {
		if (rel.kind !== "slideMaster" || rel.external) continue;
		const pairs = new Map<string,string>([[source, rel.target]]);
		let equal = true;
		for (const [from, to] of pairs) {
			const original = required(zip, from);
			const current = pkg.bytes(to);
			if (!current) { equal = false; break; }
			if (from === source || /\/slideLayouts\//.test(from)) {
				const a = parseXml(original).documentElement;
				const b = pkg.xml(to)?.documentElement.cloneNode(true) as Element | undefined;
				if (!b) { equal = false; break; }
				child(a, "sldLayoutIdLst")?.remove();
				child(b, "sldLayoutIdLst")?.remove();
				if (x !== 1 || y !== 1) scalePart(a, x, y);
				if (!a.isEqualNode(b)) { equal = false; break; }
			} else if (!sameBytes(original, current)) { equal = false; break; }
			for (const link of relationships(zip, from)) {
				const candidate = pkg.rels(to).get(link.id);
				if (!candidate || candidate.type !== link.type || candidate.external !== link.external ||
					(link.external && candidate.target !== link.target)) { equal = false; break; }
				if (!link.external) {
					const part = targetPath(from, link.target);
					if (pairs.has(part) && pairs.get(part) !== candidate.target) { equal = false; break; }
					pairs.set(part, candidate.target);
				}
			}
			if (!equal) break;
		}
		if (equal) return pairs;
	}
	return null;
}

// Search the current master first when multiple themes contain the same layout.
function destinationLayout(pkg: PptxPackage, source: Element, fallback: string): string {
	const type = source.getAttribute("type") ?? "cust";
	const name = (el: Element) => (child(el, "cSld")?.getAttribute("name") || el.getAttribute("matchingName"))?.trim();
	const wanted = name(source);
	const masters = new Set<string>();
	const current = pkg.relByKind(fallback, "slideMaster");
	if (current && !current.external) masters.add(current.target);
	for (const rel of pkg.rels(PRESENTATION).values()) {
		if (rel.kind === "slideMaster" && !rel.external) masters.add(rel.target);
	}
	let sameType: string | undefined;
	for (const master of masters) {
		for (const rel of pkg.rels(master).values()) {
			if (rel.kind !== "slideLayout" || rel.external) continue;
			const root = pkg.xml(rel.target)?.documentElement;
			if (!root || (root.getAttribute("type") ?? "cust") !== type) continue;
			if (wanted && name(root) === wanted) return rel.target;
			sameType ??= rel.target;
		}
	}
	return sameType ?? fallback;
}

// Author IDs belong to one deck. Kept as they are, a pasted comment would show another person's name.
function remapAuthors(source: Element, target: Element, comments: Element[]): void {
	const same = (a: Element, b: Element) => ["name", "initials"].every(key => a.getAttribute(key) === b.getAttribute(key));
	for (const comment of comments) for (const cm of children(comment, "cm")) {
		const author = children(source, "cmAuthor").find(el => el.getAttribute("id") === cm.getAttribute("authorId"));
		if (!author) continue;
		const list = children(target, "cmAuthor");
		let own = list.find(el => same(el, author));
		if (!own) {
			own = target.ownerDocument.importNode(author, true);
			own.setAttribute("id", String(Math.max(-1, ...list.map(el => Number(el.getAttribute("id")))) + 1));
			own.setAttribute("lastIdx", "0");
			target.append(own);
		}
		const index = String(Number(own.getAttribute("lastIdx")) + 1);
		own.setAttribute("lastIdx", index);
		cm.setAttribute("authorId", own.getAttribute("id")!);
		cm.setAttribute("idx", index);
	}
}

export function importSlides(ctx: CommandContext, bytes: Uint8Array, destination = false): number {
	if (!ctx.policy?.edit) return -1;
	const { pkg, slide } = ctx;
	const clip = readSlidesPackage(bytes);
	const { archive: zip, slides } = clip;
	if (!slides.length || !clip.slideWidth || !clip.slideHeight) throw Error("슬라이드 크기와 목록을 확인하세요.");
	const pres = pkg.xml(PRESENTATION)!.documentElement;
	const size = child(pres, "sldSz")!;
	const x = Number(size.getAttribute("cx")) / clip.slideWidth;
	const y = Number(size.getAttribute("cy")) / clip.slideHeight;
	const graph = new PartImport(pkg);
	const type = contentTypes(zip);
	const layout = layoutOf(pkg, slide.partPath);
	const masterIds = children(child(pres, "sldMasterIdLst"), "sldMasterId");
	const used = new Set(masterIds.map(el => Number(el.getAttribute("id"))));
	for (const link of pkg.rels(PRESENTATION).values()) if (link.kind === "slideMaster") {
		for (const id of pkg.xml(link.target)?.querySelectorAll("sldLayoutId") ?? []) used.add(Number(id.getAttribute("id")));
	}
	let next = 2147483648;
	function allocate(): string {
		while (used.has(next)) next++;
		if (next > 4294967295) throw Error("마스터 번호를 할당할 수 없어요. 슬라이드 수를 줄이세요.");
		return String(next++);
	}
	const registration = new Map<string, string>();
	const queue = new Set(slides);
	const notes = pkg.relByKind(PRESENTATION, "notesMaster");
	for (const link of relationships(zip, clip.presentationPath)) {
		if (link.external || !link.type.endsWith("/tableStyles") || pkg.relByKind(PRESENTATION, "tableStyles")) continue;
		const target = targetPath(clip.presentationPath, link.target);
		registration.set(target, "tableStyles");
		queue.add(target);
	}
	const authors = pkg.relByKind(PRESENTATION, "commentAuthors");
	const authorLink = relationships(zip, clip.presentationPath).find(r => !r.external && r.type.endsWith("/commentAuthors"));
	const clipAuthors = authorLink && targetPath(clip.presentationPath, authorLink.target);
	const comments: string[] = [];
	for (const source of queue) {
		if (graph.targets.has(source)) continue;
		const rels = relationships(zip, source);
		const kind = type(source);
		if (kind.endsWith(".slideLayout+xml")) {
			if (destination && layout) {
				graph.targets.set(source, destinationLayout(pkg, parseXml(required(zip, source)).documentElement, layout));
				continue;
			}
			const link = rels.find(r => r.type.endsWith("/slideMaster") && !r.external);
			if (link) {
				const master = targetPath(source, link.target);
				if (!graph.targets.has(master)) {
					const match = matchMaster(pkg, clip, master, x, y);
					if (match?.has(source)) {
						for (const [src, dst] of match) graph.targets.set(src, dst);
						continue;
					}
				}
			}
		}
		if (kind.endsWith(".notesMaster+xml") && notes) { graph.targets.set(source, notes.target); continue; }
		if (kind.endsWith(".notesMaster+xml")) registration.set(source, "notesMaster");
		if (kind.endsWith(".slideMaster+xml")) registration.set(source, "slideMaster");
		if (clipAuthors && kind.endsWith(".comments+xml")) {
			if (authors) comments.push(source);
			else { registration.set(clipAuthors, "commentAuthors"); queue.add(clipAuthors); }
		}
		const dropped = new Set<string>();
		const links = rels.filter(link => {
			if (link.external) return true;
			const target = targetPath(source, link.target);
			if (link.type.endsWith("/slide") && !slides.includes(target)) { dropped.add(link.id); return false; }
			queue.add(target);
			return true;
		});
		let data = required(zip, source);
		const master = registration.get(source) === "slideMaster";
		const scale = (x !== 1 || y !== 1) && (slides.includes(source) || master || kind.endsWith(".slideLayout+xml"));
		if (scale || master || dropped.size) {
			const root = parseXml(data).documentElement;
			if (scale) scalePart(root, x, y);
			if (master) for (const id of root.querySelectorAll("sldLayoutId")) id.setAttribute("id", allocate());
			if (dropped.size) for (const node of [...root.getElementsByTagName("*")]) {
				if (dropped.has(node.getAttributeNS(REL_NS, "id") ?? "")) node.remove();
			}
			data = serialise(root);
		}
		graph.add({ path: source, bytes: data, contentType: kind, rels: links });
	}

	const done = ctx.editor.transact("슬라이드 붙여넣기", slideOpParts(pkg, [...graph.paths(), ...(comments.length ? [authors!.target] : [])]), () => {
		graph.write();
		if (comments.length) {
			const paths = comments.map(source => graph.targets.get(source)!);
			remapAuthors(parseXml(required(zip, clipAuthors!)).documentElement, pkg.xml(authors!.target)!.documentElement,
				paths.map(path => pkg.xml(path)!.documentElement));
			for (const path of [...paths, authors!.target]) pkg.markDirty(path);
		}
		for (const [source, kind] of registration) {
			const id = ensureRelationship(pkg, PRESENTATION, documentRels + "/" + kind, graph.targets.get(source)!);
			if (kind === "tableStyles" || kind === "commentAuthors") continue;
			const tag = kind === "slideMaster" ? "sldMasterId" : "notesMasterId";
			const entry = p(pres.ownerDocument, tag);
			entry.setAttributeNS(REL_NS, "r:id", id);
			if (kind === "slideMaster") entry.setAttribute("id", allocate());
			let list = child(pres, tag + "Lst");
			if (!list) {
				list = p(pres.ownerDocument, tag + "Lst");
				pres.insertBefore(list, kind === "slideMaster" ? pres.firstChild :
					child(pres, "handoutMasterIdLst") ?? child(pres, "sldIdLst"));
			}
			list.append(entry);
		}
		slides.forEach((source, i) => registerSlide(pkg, graph.targets.get(source)!, slide.index + i));
		return true;
	});
	return done ? slide.index : -1;
}
