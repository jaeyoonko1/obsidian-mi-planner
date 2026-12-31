import { assert, describe, it } from "./office/browserSuite";
import { miniDeck, A_NS } from "./office/miniDeck";
import { DeckEditor } from "../src/office/edit/DeckEditor";
import { commitTextBody, replaceText } from "../src/office/edit/textEdit";
import { findInText, replaceAll } from "../src/office/edit/findReplace";
import { Selection } from "../src/office/edit/Selection";
import { rebuildDeck } from "../src/office/pptx/parse";
import { renderSlide, textBodyRegistry } from "../src/office/render/renderSlide";
import { cellAt, deleteColumn, deleteRow, insertColumn, insertRow, mergeCells, splitCells } from "../src/office/ooxml/table";
import { splitRun } from "../src/office/ooxml/format";
import { deleteCurrentSlide, reorderSlide, setSpeakerNotes, speakerNotes } from "../src/office/edit/slideCommands";
import { registerSlide } from "../src/office/ooxml/slideOps";
import { deleteSelection, ungroupSelection } from "../src/office/edit/commands";
import { addAnimation, moveAnimation } from "../src/office/ooxml/animation";
import { writeCrop } from "../src/office/edit/CropController";
import { readFrame } from "../src/office/edit/geometryWrite";
import { PptxPackage } from "../src/office/pptx/package";
import { printedSlides } from "../src/office/export/deckPdf";
import { renderSlideToPng } from "../src/office/export/png";

const path = "ppt/slides/slide1.xml";
const field = '<a:fld id="{00000000-0000-0000-0000-000000000001}" type="slidenum"><a:rPr b="1"/><a:t>12</a:t></a:fld>';
const run = (s: string) => '<a:r><a:t>' + s + '</a:t></a:r>';
function context(content = run("첫 장")) {
	const pkg = miniDeck([{}, {}]);
	const xml = new TextDecoder().decode(pkg.bytes(path)!).replace(/<a:r>.*?<\/a:r>/, content);
	pkg.replacePart(path, new TextEncoder().encode(xml));
	const deck = rebuildDeck(pkg, "시험");
	const editor = new DeckEditor(pkg, { onChanged() {} });
	return { pkg, deck, slide: deck.slides[0], editor, selection: new Selection(), policy: { edit: true, copy: true, export: false, cache: false } };
}

describe("PPTX edit", () => {
	it("field suffix survives refresh", () => {
		const { deck, slide, pkg } = context(field + '<a:br/>' + run("한글😀"));
		const root = renderSlide(deck, slide);
		const span = root.querySelector<HTMLElement>("[data-run]")!;
		span.textContent += "쪽";
		assert.ok(commitTextBody(span.closest(".pptx-text")!).changed);
		const p = pkg.xml(path)!.querySelector("p")!;
		assert.equal(p.querySelector("fld")!.textContent, "12");
		assert.equal(p.querySelector("r")!.textContent, "쪽");
		assert.equal(p.textContent, "12쪽한글😀");
	});
	it("tab inside field keeps one field", () => {
		const { deck, slide, pkg } = context(field);
		const box = renderSlide(deck, slide).querySelector<HTMLElement>(".pptx-text")!;
		const point = { paragraph: 0, offset: 1 };
		replaceText(textBodyRegistry.get(box)!, [point, point], "tab");
		const p = pkg.xml(path)!.querySelector("p")!;
		assert.equal(p.querySelectorAll("fld").length, 1);
		assert.equal(p.textContent, "12\t");
	});
	it("case folding uses original offsets", () => {
		const ctx = context(run("İ한") + run("글😀"));
		assert.equal(replaceAll(ctx, "한글", "말", { matchCase: false }, "replace"), 1);
		assert.equal(ctx.pkg.xml(path)!.querySelector("p")!.textContent, "İ말😀");
		assert.deepEqual(findInText("İ", "İ", false), [{ start: 0, length: 1 }]);
	});
	it("replace cannot cross equation", () => {
		const ctx = context(run("가") + '<a14:m xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main"><m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"/></a14:m>' + run("나"));
		assert.equal(replaceAll(ctx, "가나", "다", { matchCase: true }, "replace"), 0);
	});
	for (const live of [false, true]) it(live ? "undo live XML bytes" : "undo transaction XML bytes", () => {
		const { pkg, editor } = context();
		const raw = new TextEncoder().encode(new TextDecoder().decode(pkg.bytes(path)!).replace(/<\?xml.*?\?>\s*/, "").replace("<a:r>", "<a:r >"));
		pkg.replacePart(path, raw);
		const root = pkg.xml(path)!.documentElement;
		const change = () => { root.setAttribute("show", "0"); return true; };
		if (live) {
			const before = editor.capture([path]);
			change();
			editor.recordApplied("change", before);
		} else editor.transact("change", [path], change);
		pkg.toZip();
		const after = pkg.bytes(path);
		editor.undo();
		pkg.xml(path);
		pkg.toZip();
		assert.equal(new TextDecoder().decode(pkg.bytes(path)!), new TextDecoder().decode(raw));
		editor.redo();
		pkg.toZip();
		assert.deepEqual(pkg.bytes(path), after);
	});
});

it("partial formatting keeps field identity", () => {
	const { pkg } = context(field);
	const p = pkg.xml(path)!.querySelector("p")!;
	const target = splitRun(p.querySelector("fld")!, 0, 1);
	assert.equal(p.querySelectorAll("fld").length, 1);
	assert.equal(target?.textContent, "12");
});

function table() {
	const cell = (s: string) => '<a:tc><a:txBody><a:bodyPr/><a:p>' + s + '</a:p></a:txBody><a:tcPr/></a:tc>';
	const row = (s: string) => '<a:tr h="9000">' + cell(s) + cell("") + cell(run("옆")) + '</a:tr>';
	const xml = '<a:tbl xmlns:a="' + A_NS + '"><a:tblGrid>' + '<a:gridCol w="10000"/>'.repeat(3) +
		'</a:tblGrid>' + row(run("보존")) + row("") + row(run("끝")) + '</a:tbl>';
	return new DOMParser().parseFromString(xml, "application/xml").documentElement;
}
const rect = { r0: 0, c0: 0, r1: 1, c1: 1 };
for (const column of [false, true]) {
	const axis = column ? "column" : "row";
	const span = column ? "gridSpan" : "rowSpan";
	const flag = column ? "hMerge" : "vMerge";
	it("delete merged anchor " + axis, () => {
		const tbl = table();
		mergeCells(tbl, rect);
		(column ? deleteColumn : deleteRow)(tbl, 0);
		const anchor = cellAt(tbl, 0, 0)!;
		assert.equal(anchor.textContent, "보존");
		assert.equal(anchor.hasAttribute(flag), false);
		assert.equal(Number(anchor.getAttribute(span) ?? 1), 1);
		assert.equal(anchor.getAttribute(column ? "rowSpan" : "gridSpan"), "2");
	});
	it("insert inside merged " + axis, () => {
		const tbl = table();
		mergeCells(tbl, rect);
		(column ? insertColumn : insertRow)(tbl, 1, 0);
		assert.equal(cellAt(tbl, 0, 0)!.getAttribute(span), "3");
		assert.equal(cellAt(tbl, 1, 1)!.getAttribute(flag), "1");
		(column ? deleteColumn : deleteRow)(tbl, 1);
		assert.equal(cellAt(tbl, 0, 0)!.getAttribute(span), "2");
	});
}
it("merge preserves field break and styled paragraphs", () => {
	const tbl = table();
	const source = cellAt(tbl, 0, 1)!.querySelector("txBody")!;
	source.innerHTML = '<a:p>' + field + '<a:br/>' + run(" 한글 ") + '</a:p><a:p>' + run("😀") + '</a:p>';
	mergeCells(tbl, rect);
	const target = cellAt(tbl, 0, 0)!;
	assert.equal(target.textContent, "보존12 한글 😀");
	assert.equal(target.querySelectorAll("p").length, 3);
	assert.equal(target.querySelector("fld rPr")?.getAttribute("b"), "1");
	assert.ok(target.querySelector("br"));
});
it("split from anchor clears whole rectangle", () => {
	const tbl = table();
	mergeCells(tbl, rect);
	splitCells(tbl, { ...rect, r1: 0, c1: 0 });
	assert.equal(tbl.querySelectorAll("[hMerge],[vMerge],[gridSpan],[rowSpan]").length, 0);
});

const pres = "ppt/presentation.xml";
function sections() {
	const ctx = context();
	const root = ctx.pkg.xml(pres)!.documentElement;
	root.insertAdjacentHTML("beforeend", '<p:extLst><p:ext uri="test"><p14:sectionLst xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main"><p14:section name="A"><p14:sldIdLst><p14:sldId id="257"/><p14:sldId id="258"/></p14:sldIdLst></p14:section></p14:sectionLst></p:ext></p:extLst>');
	ctx.pkg.markDirty(pres);
	return ctx;
}
const sectionIds = (pkg: PptxPackage) => Array.from(pkg.xml(pres)!.querySelectorAll("section sldId"), n => n.getAttribute("id"));
it("delete removes section reference", () => {
	const ctx = sections();
	assert.ok(deleteCurrentSlide(ctx));
	assert.deepEqual(sectionIds(PptxPackage.open(ctx.pkg.toZip())), ["258"]);
	ctx.editor.undo();
	assert.deepEqual(sectionIds(ctx.pkg), ["257", "258"]);
});
it("move reorders section references", () => {
	const ctx = sections();
	assert.ok(reorderSlide(ctx, 0, 2));
	assert.deepEqual(sectionIds(ctx.pkg), ["258", "257"]);
});
it("register inserts section reference", () => {
	const { pkg } = sections();
	pkg.addPart("ppt/slides/slide3.xml", pkg.bytes(path)!);
	registerSlide(pkg, "ppt/slides/slide3.xml", 1);
	assert.deepEqual(sectionIds(pkg), ["257", "259", "258"]);
});
it("slide id stays in valid range", () => {
	const pkg = miniDeck([{ id: 2147483647 }, { id: 256 }]);
	pkg.addPart("ppt/slides/slide3.xml", pkg.bytes(path)!);
	registerSlide(pkg, "ppt/slides/slide3.xml", 2);
	assert.equal(pkg.xml(pres)!.querySelector("sldId:last-child")!.getAttribute("id"), "257");
});
it("shape deletion detaches animation and connector", () => {
	const ctx = context();
	const doc = ctx.pkg.xml(path)!;
	addAnimation(doc.documentElement, "2", "fade", "click");
	doc.querySelector("spTree")!.insertAdjacentHTML("beforeend", '<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="3" name="선"/><p:cNvCxnSpPr><a:stCxn id="2" idx="0"/></p:cNvCxnSpPr><p:nvPr/></p:nvCxnSpPr><p:spPr/></p:cxnSp>');
	ctx.pkg.markDirty(path);
	ctx.selection.set(0, ["2"]);
	assert.ok(deleteSelection(ctx));
	assert.equal(doc.querySelectorAll("spTgt, stCxn").length, 0);
	ctx.editor.undo();
	assert.ok(ctx.pkg.xml(path)!.querySelector("spTgt"));
});
it("ungroup maps reflected rotated child", () => {
	const ctx = context();
	const doc = ctx.pkg.xml(path)!;
	const shape = doc.querySelector("sp")!;
	shape.querySelector("ext")!.setAttribute("cx", "190500");
	shape.querySelector("ext")!.setAttribute("cy", "190500");
	shape.querySelector("xfrm")!.setAttribute("rot", "1800000");
	shape.insertAdjacentHTML("beforebegin", '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="3" name="그룹"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm rot="5400000" flipH="1"><a:off x="0" y="0"/><a:ext cx="952500" cy="952500"/><a:chOff x="0" y="0"/><a:chExt cx="952500" cy="952500"/></a:xfrm></p:grpSpPr></p:grpSp>');
	doc.querySelector("grpSp")!.append(shape);
	ctx.pkg.markDirty(path);
	ctx.selection.set(0, ["3"]);
	assert.ok(ungroupSelection(ctx));
	const frame = readFrame(shape)!;
	assert.deepEqual([frame.x, frame.y, frame.rot, frame.flipH], [80, 80, 60, true]);
});
it("negative crop survives write", () => {
	const pic = new DOMParser().parseFromString('<pic><blipFill><blip/><stretch/></blipFill></pic>', "application/xml").documentElement;
	writeCrop(pic, { l: -0.1, r: 0.2, t: 0, b: 0 });
	assert.equal(pic.querySelector("srcRect")!.getAttribute("l"), "-10000");
});
it("notes edit keeps untouched soft break and field", () => {
	const ctx = context();
	setSpeakerNotes(ctx, "가\n나");
	const notes = ctx.pkg.relByKind(path, "notesSlide")!.target;
	const p = ctx.pkg.xml(notes)!.querySelector('sp:has(ph[type="body"]) txBody p')!;
	p.innerHTML = field + '<a:br/>' + run("가");
	ctx.pkg.markDirty(notes);
	assert.equal(speakerNotes(ctx.pkg, path).text, "12\n가\n나");
	setSpeakerNotes(ctx, "12\n가\n다");
	assert.equal(speakerNotes(ctx.pkg, path).text, "12\n가\n다");
	assert.ok(p.querySelector("fld") && p.querySelector("br"), "lost field or break");
});

it("empty field survives sibling edit", () => {
	const { deck, slide, pkg } = context(field.replace("12", "") + run("안녕"));
	const box = renderSlide(deck, slide).querySelector<HTMLElement>(".pptx-text")!;
	box.querySelector<HTMLElement>("[data-run]:last-child")!.textContent = "안녕하세요";
	assert.ok(commitTextBody(box).changed);
	assert.equal(pkg.xml(path)!.querySelectorAll("fld").length, 1);
});
it("notes edit keeps trailing paragraph with soft break", () => {
	const ctx = context();
	setSpeakerNotes(ctx, "가\n나");
	const notes = ctx.pkg.relByKind(path, "notesSlide")!.target;
	const p = ctx.pkg.xml(notes)!.querySelector('sp:has(ph[type="body"]) txBody p:last-child')!;
	p.innerHTML = field + '<a:br/>' + run("나");
	ctx.pkg.markDirty(notes);
	setSpeakerNotes(ctx, "다\n12\n나");
	assert.equal(speakerNotes(ctx.pkg, path).text, "다\n12\n나");
	assert.ok(p.querySelector("fld") && p.querySelector("br"), "lost trailing field or break");
});
it("split intersection does not split unrelated neighbors", () => {
	const tbl = table();
	mergeCells(tbl, rect);
	mergeCells(tbl, { r0: 2, c0: 1, r1: 2, c1: 2 });
	splitCells(tbl, { r0: 1, c0: 0, r1: 2, c1: 0 });
	assert.equal(cellAt(tbl, 0, 0)!.hasAttribute("rowSpan"), false);
	assert.equal(cellAt(tbl, 2, 1)!.getAttribute("gridSpan"), "2");
});
it("delete anchor keeps sparse merge continuation", () => {
	const tbl = table();
	mergeCells(tbl, rect);
	cellAt(tbl, 0, 1)!.removeAttribute("rowSpan");
	cellAt(tbl, 1, 0)!.removeAttribute("gridSpan");
	deleteRow(tbl, 0);
	assert.equal(cellAt(tbl, 0, 1)!.hasAttribute("vMerge"), false);
	assert.equal(cellAt(tbl, 0, 1)!.getAttribute("hMerge"), "1");
});
it("overlapping merge does not hide other cells", () => {
	const tbl = table();
	mergeCells(tbl, rect);
	const before = tbl.outerHTML;
	assert.equal(mergeCells(tbl, { r0: 1, c0: 1, r1: 1, c1: 2 }), false);
	assert.equal(tbl.outerHTML, before);
});

it("deleting last click preserves independent timing", () => {
	const ctx = context();
	const root = ctx.pkg.xml(path)!.documentElement;
	addAnimation(root, "2", "fade", "click");
	root.querySelector("cTn > childTnLst")!.insertAdjacentHTML("beforeend",
		'<p:seq><p:cTn id="90" nodeType="interactiveSeq"><p:childTnLst><p:par><p:cTn id="91" dur="indefinite"/></p:par></p:childTnLst></p:cTn></p:seq>');
	ctx.pkg.markDirty(path);
	ctx.selection.set(0, ["2"]);
	deleteSelection(ctx);
	assert.ok(root.querySelector('[nodeType="interactiveSeq"]'), "unrelated timing lost");
});
it("adding animation preserves time references", () => {
	const { pkg } = context();
	const root = pkg.xml(path)!.documentElement;
	addAnimation(root, "2", "fade", "click");
	const effect = root.querySelector('[nodeType="clickEffect"]')!;
	effect.setAttribute("id", "89");
	effect.querySelector("cond")!.insertAdjacentHTML("beforeend", '<p:tn val="89"/>');
	addAnimation(root, "2", "wipe", "click");
	assert.equal(effect.querySelector("tn")!.getAttribute("val"), effect.getAttribute("id"));
});
it("tab caret follows atomic field", () => {
	const { deck, slide } = context(field + run("뒤"));
	const box = renderSlide(deck, slide).querySelector<HTMLElement>(".pptx-text")!;
	const point = { paragraph: 0, offset: 1 };
	assert.equal(replaceText(textBodyRegistry.get(box)!, [point, point], "tab").offset, 3);
});
it("notes edit next to field keeps cached field", () => {
	const ctx = context();
	setSpeakerNotes(ctx, "가");
	const notes = ctx.pkg.relByKind(path, "notesSlide")!.target;
	const p = ctx.pkg.xml(notes)!.querySelector('sp:has(ph[type="body"]) txBody p')!;
	p.innerHTML = field + run("가");
	ctx.pkg.markDirty(notes);
	setSpeakerNotes(ctx, "12다");
	assert.equal(p.querySelector("fld")?.textContent, "12");
	assert.equal(p.textContent, "12다");
});

it("reordering preserves custom effect duration", () => {
	const root = context().pkg.xml(path)!.documentElement;
	addAnimation(root, "2", "fade", "click");
	addAnimation(root, "3", "wipe", "click");
	const duration = root.querySelector('animEffect cTn')!;
	duration.setAttribute("dur", "2375");
	assert.ok(moveAnimation(root, 0, 1));
	assert.ok(root.querySelector('animEffect cTn[dur="2375"]'), "duration reset");
});
it("adding first click preserves interactive sequence", () => {
	const root = context().pkg.xml(path)!.documentElement;
	addAnimation(root, "2", "fade", "click");
	root.querySelector('[nodeType="mainSeq"]')!.setAttribute("nodeType", "interactiveSeq");
	addAnimation(root, "3", "wipe", "click");
	assert.equal(root.querySelectorAll('[nodeType="interactiveSeq"]').length, 1);
});
it("unreadable page cannot print as blank", () => {
	const { pkg, deck } = context();
	pkg.replacePart("ppt/slides/slide2.xml", new TextEncoder().encode("<broken"));
	assert.throws(() => printedSlides(deck), /슬라이드/);
});
it("missing slide never silently shifts page numbers", () => {
	const pkg = miniDeck([{}, {}, {}]);
	pkg.replacePart("ppt/slides/slide2.xml", null);
	assert.throws(() => printedSlides(rebuildDeck(pkg, "시험")), /슬라이드/);
});

it("unreadable page cannot export PNG", async () => {
	const { deck, pkg } = context();
	pkg.replacePart("ppt/slides/slide2.xml", new TextEncoder().encode("<broken"));
	await assert.rejects(renderSlideToPng(deck, deck.slides[1], pkg, 1), /슬라이드/);
});
it("missing last slide blocks partial PDF", () => {
	const pkg = miniDeck([{}, {}]);
	pkg.replacePart("ppt/slides/slide2.xml", null);
	assert.throws(() => printedSlides(rebuildDeck(pkg, "시험")), /슬라이드/);
});

import { importSlides } from "../src/office/clipboard/importSlides";
import { writeSlidesPackage } from "../src/office/clipboard/slides";
import { ensureOverride } from "../src/office/ooxml/contentTypes";
import { ensureRelationship, REL_BASE } from "../src/office/ooxml/rels";
import { blankPresentation } from "../src/office/source/create";
import { openZip } from "../src/office/ooxml/zip";
function commented(author: string): PptxPackage {
	const pkg = PptxPackage.open(blankPresentation());
	const ns = ' xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
	const type = "application/vnd.openxmlformats-officedocument.presentationml.";
	const add = (owner: string, part: string, kind: string, xml: string) => {
		pkg.addPart(part, new TextEncoder().encode(xml));
		ensureOverride(pkg, part, type + kind + "+xml");
		ensureRelationship(pkg, owner, REL_BASE + "/" + kind, part);
	};
	add("ppt/presentation.xml", "ppt/commentAuthors.xml", "commentAuthors",
		'<p:cmAuthorLst' + ns + '><p:cmAuthor id="0" name="' + author + '" initials="A" lastIdx="1" clrIdx="0"/></p:cmAuthorLst>');
	add(path, "ppt/comments/comment1.xml", "comments",
		'<p:cmLst' + ns + '><p:cm authorId="0" idx="1"><p:pos x="1" y="1"/><p:text>의견</p:text></p:cm></p:cmLst>');
	return pkg;
}
const commentAuthors = (pkg: PptxPackage) => rebuildDeck(pkg, "시험").slides.flatMap(slide => {
	const link = pkg.relByKind(slide.partPath, "comments");
	const list = pkg.relByKind("ppt/presentation.xml", "commentAuthors");
	return link ? [pkg.xml(link.target)!.querySelector("cm")!].map(cm =>
		list && pkg.xml(list.target)!.querySelector('cmAuthor[id="' + cm.getAttribute("authorId") + '"]')?.getAttribute("name")) : [];
});
it("pasted slide comments keep their author", () => {
	const bytes = writeSlidesPackage(openZip(commented("작성자 나").toZip()), [path]);
	for (const [pkg, before] of [[commented("작성자 가"), ["작성자 가"]], [PptxPackage.open(blankPresentation()), []]] as const) {
		const deck = rebuildDeck(pkg, "시험"), editor = new DeckEditor(pkg, { onChanged() {} });
		const ctx = { pkg, deck, slide: deck.slides[0], editor, selection: new Selection(), policy: { edit: true, copy: true, export: false, cache: false } };
		assert.equal(importSlides(ctx, bytes), 1);
		assert.deepEqual(commentAuthors(pkg), [...before, "작성자 나"]);
		assert.ok(editor.undo());
		assert.deepEqual(commentAuthors(pkg), [...before]);
	}
});
