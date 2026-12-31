import { encodeSelection } from "../clipboard/copy";
import { importSlides } from "../clipboard/importSlides";
import { REL_BASE, REL_NS, ensureRelationship, removeRelationship, relsPathFor, retargetRelationship } from "../ooxml/rels";
import {
	addSlide,
	availableLayouts,
	deleteSlide,
	layoutOf,
	PRESENTATION,
	nextSlidePath,
	nextNotesSlidePath,
	nextPartNumber,
	setSlideBackground,
	slidePaths,
	reorderSectionIds,
	slideOpParts,
} from "../ooxml/slideOps";
import type { CommandContext } from "./commands";
import { child, children } from "../pptx/xml";
import { CT, ensureOverride } from "../ooxml/contentTypes";
import type { PptxPackage } from "../pptx/package";
import { A_NS, P_NS, a, p, nextShapeId, shapeElements, spTreeOf } from "../ooxml/tree";
import { findPlaceholder, placeholderFamily } from "../pptx/shapes";
import { EMU_PER_PX } from "../pptx/types";

function placeholders(tree: Element | null) {
	return shapeElements(tree).flatMap(shape => {
		const ph = child(child(child(shape, "nvSpPr"), "nvPr"), "ph");
		return ph ? [{shape, ph, family:placeholderFamily(ph.getAttribute("type"))}] : [];
	});
}

export function listLayouts(ctx: CommandContext) {
	const layouts = new Map(availableLayouts(ctx.pkg).map(layout => [layout.path,layout.name]));
	for (const master of ctx.pkg.rels(PRESENTATION).values()) {
		if (master.kind !== "slideMaster" || master.external) continue;
		for (const link of ctx.pkg.rels(master.target).values()) {
			if (link.kind !== "slideLayout" || link.external || layouts.has(link.target)) continue;
			const name = child(ctx.pkg.xml(link.target)?.documentElement, "cSld")?.getAttribute("name");
			layouts.set(link.target, name || "레이아웃 " + (layouts.size + 1));
		}
	}
	return [...layouts].map(([path,name]) => {
		const master = ctx.pkg.relByKind(path,"slideMaster")?.target;
		const boxes = placeholders(spTreeOf(ctx.pkg,path)).flatMap(({shape,ph,family}) => {
			if (family === "other" && ["dt","ftr","sldNum"].includes(ph.getAttribute("type") ?? "")) return [];
			const inherited = master && findPlaceholder(spTreeOf(ctx.pkg,master),ph.getAttribute("type"),ph.getAttribute("idx"));
			const xf = child(child(shape,"spPr"),"xfrm") ?? child(child(inherited || null,"spPr"),"xfrm");
			const off = child(xf,"off"), ext = child(xf,"ext");
			if (!off || !ext) return [];
			const w = ctx.deck.width * EMU_PER_PX, h = ctx.deck.height * EMU_PER_PX;
			return [{left:Number(off.getAttribute("x"))/w, top:Number(off.getAttribute("y"))/h,
				width:Number(ext.getAttribute("cx"))/w, height:Number(ext.getAttribute("cy"))/h}];
		});
		return {path,name,boxes,ratio:ctx.deck.width/ctx.deck.height};
	});
}

function resetPosition(shape: Element): void {
	const transform = child(child(shape,"spPr"),"xfrm");
	if (!transform) return;
	child(transform,"off")?.remove();
	child(transform,"ext")?.remove();
	if (!transform.attributes.length && !transform.children.length) transform.remove();
}

export function resetLayout(ctx: CommandContext): boolean {
	if (!ctx.policy?.edit) return false;
	const path = ctx.slide.partPath;
	return ctx.editor.transact("원래대로", [path], () => {
		for (const {shape} of placeholders(spTreeOf(ctx.pkg,path))) resetPosition(shape);
		return true;
	});
}

function addPlaceholder(tree: Element, id: number, type: string, idx: string | null): Element {
	const doc = tree.ownerDocument;
	const shape = p(doc,"sp"), nv = p(doc,"nvSpPr"), props = p(doc,"cNvPr"), other = p(doc,"nvPr");
	props.setAttribute("id", String(id));
	props.setAttribute("name", type + " " + id);
	const ph = p(doc,"ph");
	ph.setAttribute("type", type);
	if (idx !== null) ph.setAttribute("idx", idx);
	other.append(ph);
	nv.append(props, p(doc,"cNvSpPr"), other);
	const body = p(doc,"txBody");
	body.append(a(doc,"bodyPr"), a(doc,"lstStyle"), a(doc,"p"));
	shape.append(nv, p(doc,"spPr"), body);
	tree.insertBefore(shape,child(tree,"extLst"));
	return body;
}

export function applyLayout(ctx: CommandContext, layout: string): boolean {
	const path = ctx.slide.partPath;
	const tree = spTreeOf(ctx.pkg,path), template = spTreeOf(ctx.pkg,layout);
	if (!ctx.policy?.edit || !tree || !template) return false;
	const link = ctx.pkg.relByKind(path,"slideLayout");
	return ctx.editor.transact("레이아웃 적용", [path,relsPathFor(path)], () => {
		if (link) {
			if (link.external || !retargetRelationship(ctx.pkg,path,link.id,layout)) return false;
		} else ensureRelationship(ctx.pkg,path,REL_BASE+"/slideLayout",layout);
		const sources = placeholders(tree);
		let id = nextShapeId(tree);
		for (const target of placeholders(template)) {
			if (target.family === "other") continue;
			const type = target.ph.getAttribute("type") ?? "obj", idx = target.ph.getAttribute("idx");
			let match = sources.findIndex(s => s.family === target.family && s.ph.getAttribute("idx") === idx);
			if (match < 0) match = sources.findIndex(s => s.family === target.family);
			if (match < 0) {
				addPlaceholder(tree,id++,type,idx);
				continue;
			}
			// Relink in place so runs, animations, links and shape ids survive.
			const [{ph,shape}] = sources.splice(match,1);
			ph.setAttribute("type",type);
			if (idx === null) ph.removeAttribute("idx");
			else ph.setAttribute("idx",idx);
			resetPosition(shape);
		}
		return true;
	});
}

/** Insert a slide after the current one. Returns its position, or -1. */
export function newSlide(ctx: CommandContext, layoutPath?: string): number {
	if (ctx.policy && !ctx.policy.edit) return -1;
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
	const last = ctx.slidePaths?.[ctx.slidePaths.length - 1];
	const slide = ctx.deck.slides.find(s => s.partPath === last) ?? ctx.slide;
	return data ? importSlides({...ctx, slide}, data.bytes) : -1;
}

export function deleteCurrentSlide(ctx: CommandContext): boolean {
	if (!canDeleteSlide(ctx)) return false;
	const paths = new Set(ctx.slidePaths ?? [ctx.slide.partPath]);
	const removed = new Set(paths);
	for (const path of paths) {
		const notes = ctx.pkg.relByKind(path, "notesSlide");
		if (notes && !notes.external) removed.add(notes.target);
	}
	const touched = [...removed].flatMap(path => [path, relsPathFor(path)]);

	// Snapshot incoming links with the deleted slide so undo restores both ends.
	const incoming = new Map<string, Set<string>>();
	for (const file of ctx.pkg.partPaths()) {
		const owner = file.replace(/(^|\/)_rels\/([^/]+)\.rels$/, "$1$2");
		if (owner === file || removed.has(owner)) continue;
		for (const link of ctx.pkg.rels(owner).values()) {
			if (link.external || !paths.has(link.target.split("#")[0])) continue;
			const ids = incoming.get(owner) ?? new Set<string>();
			ids.add(link.id);
			incoming.set(owner, ids);
		}
	}
	for (const owner of incoming.keys()) touched.push(owner, relsPathFor(owner));
	return ctx.editor.transact("Delete slide", slideOpParts(ctx.pkg, touched), () => {
		for (const path of paths) {
			if (!deleteSlide(ctx.pkg, path)) throw Error("슬라이드 순서가 바뀌었어요. 다시 선택하세요.");
		}
		for (const [owner, ids] of incoming) {
			for (const node of [...(ctx.pkg.xml(owner)?.getElementsByTagName("*") ?? [])]) {
				if (ids.has(node.getAttributeNS(REL_NS, "id") ?? "")) node.remove();
			}
			for (const id of ids) removeRelationship(ctx.pkg, owner, id);
		}
		return true;
	});
}

/** Keep gaps between disjoint ranges for a single step. At either end, pack them together. */
export function moveCurrentSlide(ctx: CommandContext, delta: number): number {
	const order = slidePaths(ctx.pkg);
	const selected = new Set(ctx.slidePaths ?? [ctx.slide.partPath]);
	if (Math.abs(delta) >= order.length) {
		order.sort((a,b) => Math.sign(delta) * (Number(selected.has(a)) - Number(selected.has(b))));
	} else {
		const step = Math.sign(delta);
		for (let n = 0; n < Math.abs(delta); n++) {
			for (let i = step > 0 ? order.length - 2 : 1; i >= 0 && i < order.length; i -= step) {
				if (selected.has(order[i]) && !selected.has(order[i + step]))
					[order[i], order[i + step]] = [order[i + step], order[i]];
			}
		}
	}
	return applyOrder(ctx, order) ? order.indexOf(ctx.slide.partPath) : -1;
}

function applyOrder(ctx: CommandContext, order: string[]): boolean {
	if (!ctx.policy?.edit) return false;
	const original = slidePaths(ctx.pkg);
	const list = child(ctx.pkg.xml(PRESENTATION)?.documentElement, "sldIdLst");
	const ids = children(list, "sldId");
	if (!list || ids.length !== original.length || original.every((path,i) => path === order[i])) return false;
	const entries = new Map(original.map((path,i) => [path, ids[i]]));
	return ctx.editor.transact("Reorder slides", [PRESENTATION], () => {
		for (const path of order) list.appendChild(entries.get(path)!);
		reorderSectionIds(list);
		return true;
	});
}

/** The drop gap is measured before removing the dragged slides. */
export function reorderSlide(ctx: CommandContext, from: number, gap: number): boolean {
	const order = slidePaths(ctx.pkg);
	const selected = new Set(ctx.slidePaths ?? [order[from]]);
	const keep = (path: string) => !selected.has(path);
	return applyOrder(ctx, [...order.slice(0,gap).filter(keep), ...order.filter(path => selected.has(path)),
		...order.slice(gap).filter(keep)]);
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
	return !!ctx.policy?.edit && ctx.deck.slides.length > (ctx.slidePaths?.length ?? 1);
}

function notesBody(tree: Element | null): Element | null {
	const body = placeholders(tree).find(({ph}) => ph.getAttribute("type") === "body");
	return child(body?.shape, "txBody");
}

function noteLine(paragraph: Element): string {
	return Array.from(paragraph.children, run =>
		run.localName === "br" ? "\n" : child(run,"t")?.textContent ?? "").join("");
}

export function speakerNotes(pkg: PptxPackage, path: string): {text:string; other:string} {
	const link = pkg.relByKind(path,"notesSlide");
	const tree = link && !link.external ? spTreeOf(pkg,link.target) : null;
	const body = notesBody(tree);
	const text = children(body,"p").map(noteLine).join("\n");
	const other = shapeElements(tree).flatMap(shape => {
		const content = child(shape,"txBody");
		if (!content || content === body || shape.querySelector('ph[type="sldNum"]')) return [];
		return children(content,"p").map(noteLine);
	}).join("\n").trim();
	return {text,other};
}

function updateNoteLine(paragraph: Element, value: string): void {
	const old = noteLine(paragraph);
	if (value === old) return;
	const doc = paragraph.ownerDocument;
	const runs = [...paragraph.children].filter(run => run.localName === "r" || run.localName === "fld")
		.map(run => child(run,"t")).filter((t): t is Element => !!t);
	// Keep the unchanged ends in their original formatted runs.
	let start = 0, end = 0;
	while (start < old.length && old[start] === value[start]) start++;
	while (end < Math.min(old.length,value.length)-start && old[old.length-1-end] === value[value.length-1-end]) end++;
	if (runs.length && !child(paragraph,"br")) {
		let offset = 0, inserted = false;
		for (const text of runs) {
			const previous = text.textContent ?? "";
			const next = offset + previous.length;
			if (text.parentElement?.localName === "fld") {
				if (offset >= old.length - end || next <= start) {
					if (!inserted && offset === start && value.length > start + end) {
						const run = a(doc,"r"), added = a(doc,"t");
						added.textContent = value.slice(start,value.length-end);
						run.append(added);
						paragraph.insertBefore(run,text.parentElement);
						inserted = true;
					}
					offset = next;
					continue;
				}
				const run = a(doc,"r");
				const props = child(text.parentElement,"rPr");
				if (props) run.append(props.cloneNode(true));
				text.parentElement.replaceWith(run);
				run.append(text);
			}
			if (next >= start && offset <= old.length-end) {
				text.textContent = previous.slice(0,Math.max(0,start-offset)) +
					(inserted ? "" : value.slice(start,value.length-end)) + previous.slice(Math.max(0,old.length-end-offset));
				inserted = true;
			}
			offset = next;
		}
		if (!inserted && value.length > start + end) {
			const run = a(doc,"r"), added = a(doc,"t");
			added.textContent = value.slice(start,value.length-end);
			run.append(added);
			paragraph.insertBefore(run,child(paragraph,"endParaRPr"));
		}
		return;
	}
	const run = a(doc,"r"), text = a(doc,"t");
	const props = child(child(paragraph,"r"),"rPr");
	if (props) run.append(props.cloneNode(true));
	for (const node of [...paragraph.children]) if (["r","br","fld"].includes(node.localName)) node.remove();
	text.textContent = value;
	run.append(text);
	paragraph.insertBefore(run, child(paragraph,"endParaRPr"));
}

function createNotesPart(pkg: PptxPackage, path: string, master: boolean): Element {
	const tag = master ? "notesMaster" : "notes";
	const end = master
		? '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>'
		: '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>';
	const xml = `<p:${tag} xmlns:p="${P_NS}" xmlns:a="${A_NS}"><p:cSld><p:spTree>` +
		'<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>' +
		`</p:spTree></p:cSld>${end}</p:${tag}>`;
	pkg.addPart(path,new TextEncoder().encode(xml));
	ensureOverride(pkg,path,master ? "application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml" : CT.notesSlide);
	const tree = spTreeOf(pkg,path)!;
	addPlaceholder(tree,2,"sldImg",null);
	addPlaceholder(tree,3,"body","1");
	if (master) {
		const size = child(pkg.xml(PRESENTATION)?.documentElement,"notesSz");
		const width = Number(size?.getAttribute("cx")) || 6858000;
		const height = Number(size?.getAttribute("cy")) || 9144000;
		for (const [i,shape] of shapeElements(tree).entries()) {
			const doc = tree.ownerDocument;
			const xf = a(doc,"xfrm"), off = a(doc,"off"), ext = a(doc,"ext");
			off.setAttribute("x",String(Math.round(width * 0.1)));
			off.setAttribute("y",String(Math.round(height * (i ? 0.52 : 0.05))));
			ext.setAttribute("cx",String(Math.round(width * 0.8)));
			ext.setAttribute("cy",String(Math.round(height * 0.42)));
			xf.append(off,ext);
			child(shape,"spPr")!.append(xf);
		}
	}
	return tree;
}

export function setSpeakerNotes(ctx: CommandContext, text: string): boolean {
	const {pkg, slide} = ctx;
	const path = slide.partPath;
	if (!ctx.policy?.edit || speakerNotes(pkg,path).text === text) return false;
	const existing = pkg.relByKind(path,"notesSlide");
	if (existing?.external) return false;
	const notes = existing?.target ?? nextNotesSlidePath(pkg);
	const master = pkg.relByKind(PRESENTATION,"notesMaster")?.target ??
		pkg.partPaths().find(part => /^ppt\/notesMasters\/notesMaster\d+\.xml$/.test(part)) ?? "ppt/notesMasters/notesMaster1.xml";
	const ownTheme = `ppt/theme/theme${nextPartNumber(pkg,/^ppt\/theme\/theme(\d+)\.xml$/)}.xml`;
	const parts = existing ? [notes] : slideOpParts(pkg,[notes,relsPathFor(notes),relsPathFor(path),master,relsPathFor(master),ownTheme,relsPathFor(ownTheme)]);
	return ctx.editor.transact("발표자 노트", parts, () => {
		if (!existing) {
			if (!pkg.has(master)) {
				createNotesPart(pkg,master,true);
				const theme = pkg.partPaths().find(part => /^ppt\/theme\/theme\d+\.xml$/.test(part));
				// PowerPoint calls the file corrupt when two masters share one theme part.
				if (theme) {
					pkg.addPart(ownTheme,pkg.serializePart(theme)!);
					const links = pkg.serializePart(relsPathFor(theme));
					if (links) pkg.addPart(relsPathFor(ownTheme),links);
					ensureOverride(pkg,ownTheme,"application/vnd.openxmlformats-officedocument.theme+xml");
					ensureRelationship(pkg,master,REL_BASE+"/theme",ownTheme);
				}
			}
			if (!pkg.relByKind(PRESENTATION,"notesMaster")) {
				const pres = pkg.xml(PRESENTATION)!.documentElement;
				const id = ensureRelationship(pkg,PRESENTATION,REL_BASE+"/notesMaster",master);
				const entry = p(pres.ownerDocument,"notesMasterId");
				entry.setAttributeNS(REL_NS,"r:id",id);
				const list = p(pres.ownerDocument,"notesMasterIdLst");
				list.append(entry);
				pres.insertBefore(list,child(pres,"handoutMasterIdLst") ?? child(pres,"sldIdLst"));
			}
			createNotesPart(pkg,notes,false);
			ensureRelationship(pkg,path,REL_BASE+"/notesSlide",notes);
			ensureRelationship(pkg,notes,REL_BASE+"/slide",path);
			ensureRelationship(pkg,notes,REL_BASE+"/notesMaster",master);
		}
		const tree = spTreeOf(pkg,notes);
		if (!tree) throw Error("노트를 읽을 수 없어요. 원본 파일을 확인하세요.");
		const body = notesBody(tree) ?? addPlaceholder(tree,nextShapeId(tree),"body","1");
		const paragraphs = children(body,"p"), lines = text.split("\n");
		// A soft break occupies a textarea line but does not end its XML paragraph.
		let line = 0;
		for (const para of paragraphs) {
			const value = noteLine(para);
			const count = value.split("\n").length;
			if (lines.slice(line, line + count).join("\n") !== value) break;
			if (count > 1) lines.splice(line, count, value);
			line++;
		}
		let first = 0;
		while (first < paragraphs.length && first < lines.length && noteLine(paragraphs[first]) === lines[first]) first++;
		while (paragraphs.length > first && lines.length > first) {
			const value = noteLine(paragraphs[paragraphs.length-1]);
			const count = value.split("\n").length;
			if (lines.length - first < count || lines.slice(-count).join("\n") !== value) break;
			paragraphs.pop();
			lines.splice(-count);
		}
		const tail = children(body,"p")[paragraphs.length] ?? null;
		for (let i = first; i < lines.length; i++) {
			const para = paragraphs[i] ?? a(body.ownerDocument,"p");
			if (!paragraphs[i]) body.insertBefore(para,tail);
			updateNoteLine(para,lines[i]);
		}
		for (const para of paragraphs.slice(lines.length)) para.remove();
		return true;
	},{rebuild:false});
}
