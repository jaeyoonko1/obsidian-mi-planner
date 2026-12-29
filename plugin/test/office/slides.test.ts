import { assert, describe, it } from "./browserSuite";
import { miniDeck, miniDeckParts, packageOf, slideXml } from "./miniDeck";
import { DeckEditor } from "../../src/office/edit/DeckEditor";
import { Selection } from "../../src/office/edit/Selection";
import * as slides from "../../src/office/edit/slideCommands";
import { deleteCurrentSlide, duplicateCurrentSlide, moveCurrentSlide } from "../../src/office/edit/slideCommands";
import { slidePaths } from "../../src/office/ooxml/slideOps";
import { PptxPackage } from "../../src/office/pptx/package";
import { rebuildDeck } from "../../src/office/pptx/parse";
import { resetKey, wheelZoom } from "../../src/util/wheelZoom";
import { DeckViewer } from "../../src/office/render/DeckViewer";

import { Ribbon } from "../../src/office/ui/Ribbon";
import { buildTabs } from "../../src/office/ui/tabs";

function fixture() {
	const pkg = miniDeck([{notes:"첫 장"}, {}, {notes:"세 번째"}, {}]);
	const deck = rebuildDeck(pkg, "시험");
	const editor = new DeckEditor(pkg, { onChanged() {} });
	return { pkg, deck, editor, slide: deck.slides[2], selection: new Selection(),
		policy: {edit:true, copy:true, export:false, cache:false},
		slidePaths: [deck.slides[0].partPath, deck.slides[2].partPath] };
}

describe("WP-72 D", () => {
	it("keeps the pointer over the same coordinates while zooming", async () => {
		const host = document.body.createDiv({cls:"mi-root mi-office pptx-view"});
		host.style.width = "960px";
		host.style.height = "620px";
		const {pkg,deck} = fixture();
		const viewer = new DeckViewer(host, {pkg,deck,compact:false,chrome:"status",showThumbnails:true,showNotes:false,fitMode:"page"});
		try {
			viewer.mountChrome();
			await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
			const zoom = host.querySelector<HTMLInputElement>("input.pptx-zoom-label")!;
			assert.ok(zoom,"배율 직접 입력");
			zoom.focus();
			zoom.value = "150";
			zoom.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter"}));
			assert.equal(viewer.currentScale(),1.5);
			const canvas = host.querySelector(".pptx-canvas")!;
			const before = canvas.getBoundingClientRect();
			const x = Math.round(before.left+220), y = Math.round(before.top+150);
			let windowZoom = 0;
			host.addEventListener("wheel", wheelZoom(step => windowZoom += step), true);
			host.addEventListener("keydown", e => { if (resetKey(e)) windowZoom++; }, true);
			canvas.dispatchEvent(new WheelEvent("wheel",{bubbles:true,cancelable:true,ctrlKey:true,clientX:x,clientY:y,deltaY:-100}));
			canvas.dispatchEvent(new KeyboardEvent("keydown",{bubbles:true,ctrlKey:true,code:"Digit0",key:"0"}));
			assert.equal(windowZoom, 0);
			assert.ok(viewer.currentScale() > 1.5);
			const after = canvas.getBoundingClientRect();
			assert.ok(Math.abs((x-before.left)/1.5-(x-after.left)/viewer.currentScale())<1,"가로 위치");
			assert.ok(Math.abs((y-before.top)/1.5-(y-after.top)/viewer.currentScale())<1,"세로 위치");
		} finally { viewer.destroy(); host.remove(); }
	});

	it("maps title and body by family, preserves other shapes and resets only geometry", () => {
		const shape = (id:number, type:string, idx:number) =>
			`<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="항목"/><p:cNvSpPr/><p:nvPr>${type ? `<p:ph type="${type}" idx="${idx}"/>` : ""}</p:nvPr></p:nvSpPr>
			<p:spPr><a:xfrm rot="60000"><a:off x="1" y="2"/><a:ext cx="3" cy="4"/></a:xfrm></p:spPr>
			<p:txBody><a:bodyPr/><a:p><a:r><a:t>글${id}</a:t></a:r></a:p></p:txBody></p:sp>`;
		const parts = miniDeckParts([{shapes:shape(2,"title",0)+shape(3,"body",1)+shape(4,"",3)}]);
		const layout = "ppt/slideLayouts/slideLayout1.xml";
		parts[layout] = slideXml({shapes:shape(2,"obj",7)+shape(3,"ctrTitle",8)},1).replaceAll("p:sld ", "p:sldLayout ").replace("</p:sld>", "</p:sldLayout>");
		const pkg = packageOf(parts);
		const deck = rebuildDeck(pkg,"시험");
		const ctx = {...fixture(), pkg, deck, slide:deck.slides[0], editor:new DeckEditor(pkg,{onChanged(){}})};
		const xml = () => pkg.xml(ctx.slide.partPath)!;
		assert.ok(slides.resetLayout(ctx));
		assert.equal(xml().querySelectorAll("off").length,1);
		assert.equal(xml().querySelector("xfrm")?.getAttribute("rot"), "60000");
		ctx.editor.undo();
		assert.ok(slides.applyLayout(ctx,layout));
		assert.deepEqual([...xml().querySelectorAll("ph")].map(ph=>ph.getAttribute("idx")), ["8","7"]);
		assert.deepEqual([...xml().querySelectorAll("t")].map(t=>t.textContent), ["글2","글3","글4"]);
		assert.equal(pkg.relByKind(ctx.slide.partPath,"slideLayout")?.target, layout);
		ctx.editor.undo();
		assert.equal(xml().querySelectorAll("off").length,3);
		assert.ok(!pkg.relByKind(ctx.slide.partPath,"slideLayout"));
	});

	it("edits and creates notes without modifying the slide", () => {
		const ctx = fixture();
		const blank = miniDeck([{}]);
		const deck = rebuildDeck(blank,"시험");
		const editor = new DeckEditor(blank,{onChanged(){}});
		const path = deck.slides[0].partPath;
		assert.ok(slides.setSpeakerNotes({...ctx,pkg:blank,deck,editor,slide:deck.slides[0]}, "새 노트"));
		const reopened = PptxPackage.open(blank.toZip());
		const notes = reopened.relByKind(path,"notesSlide")!.target;
		assert.equal(reopened.relByKind(notes,"slide")?.target,path);
		assert.equal(reopened.relByKind(notes,"notesMaster")?.target,reopened.relByKind("ppt/presentation.xml","notesMaster")?.target);
		assert.equal(rebuildDeck(reopened,"시험").slides[0].notes,"새 노트");
		editor.undo();
		assert.ok(!blank.has(notes));
		assert.ok(!blank.relByKind(path,"notesSlide"));
		for (const index of [0,1]) {
			const slide = ctx.deck.slides[index];
			const before = ctx.pkg.bytes(slide.partPath);
			assert.ok(slides.setSpeakerNotes({...ctx,slide}, "첫째 & 둘째\n<내용>"));
			assert.equal(rebuildDeck(ctx.pkg,"시험").slides[index].notes,"첫째 & 둘째\n<내용>");
			assert.ok(!ctx.pkg.dirtyPartPaths.includes(slide.partPath));
			assert.deepEqual(ctx.pkg.bytes(slide.partPath),before);
			ctx.editor.undo();
			assert.equal(rebuildDeck(ctx.pkg,"시험").slides[index].notes,index ? "" : "첫 장");
		}
	});


	it("accepts decimal points and keeps named groups available when folded", () => {
		const ctx = fixture();
		ctx.selection.set(2, ["2"]);
		const host = document.body.createDiv({cls:"mi-office"});
		host.style.width = "950px";
		const actions = {ctx:()=>ctx,canEdit:()=>true,canCopy:()=>true,run:fn=>fn(ctx),
			tableSelection:{},canUndo:()=>false,canRedo:()=>false,isDirty:()=>false};
		const ribbon = new Ribbon(host, buildTabs(actions).slice(0,1));
		try {
			ribbon.showTab("home");
			const input = host.querySelector<HTMLInputElement>('input[aria-label="글꼴 크기"]')!;
			assert.ok(input, "크기 입력");
			input.focus();
			input.value = "10.5";
			input.dispatchEvent(new Event("input"));
			input.dispatchEvent(new KeyboardEvent("keydown", {key:"Enter"}));
			assert.equal(ctx.pkg.xml(ctx.slide.partPath)?.querySelector("rPr")?.getAttribute("sz"), "1050");
			assert.ok(host.querySelector('.pptx-ribbon-body [aria-label="양쪽 맞춤"]'), "단락");
			assert.ok(host.querySelector('.pptx-ribbon-body [title="굵게 (Ctrl+B)"]'), "굵게");
			assert.ok(host.querySelector(".pptx-ribbon-more")?.textContent !== "더 보기");
		} finally { ribbon.destroy(); host.remove(); }
	});

	it("routes only unmodified navigation outside inputs and keeps the range anchor", () => {
		const host = document.body.createDiv();
		const {pkg, deck} = fixture();
		const viewer = new DeckViewer(host, {pkg, deck, compact:false, chrome:"status", showThumbnails:true,
			showNotes:false, fitMode:"page"});
		try {
			viewer.mountChrome();
			const root = host.querySelector<HTMLElement>(".pptx-viewer")!;
			const key = (target: Element, key: string, init: KeyboardEventInit = {}) =>
				target.dispatchEvent(new KeyboardEvent("keydown", {key, bubbles:true, cancelable:true, ...init}));
			key(root, "j", {ctrlKey:true});
			key(root, "ArrowDown", {altKey:true});
			key(root, "n", {metaKey:true});
			key(root.createEl("input"), "PageDown");
			key(root.querySelector(".pptx-btn")!, "ArrowDown");
			assert.equal(viewer.currentSlideNumber, 1);
			assert.equal(viewer.notesShown, false);
			const thumbs = host.querySelectorAll<HTMLButtonElement>(".pptx-thumb");
			thumbs[2].click();
			thumbs[0].dispatchEvent(new MouseEvent("click", {ctrlKey:true}));
			assert.equal(document.activeElement, thumbs[0]);
			assert.deepEqual(viewer.selectedSlidePaths, [deck.slides[0].partPath,deck.slides[2].partPath]);
			key(thumbs[0], "ArrowDown", {shiftKey:true});
			key(thumbs[1], "ArrowDown", {shiftKey:true});
			key(thumbs[2], "ArrowUp", {shiftKey:true});
			key(thumbs[1], "ArrowDown", {isComposing:true});
			assert.deepEqual(viewer.selectedSlidePaths, deck.slides.slice(0,2).map(s=>s.partPath));
			assert.equal(document.activeElement, thumbs[1]);
		} finally { viewer.destroy(); host.remove(); }
	});

	it("moves, duplicates and deletes a disjoint selection in one undo each", () => {
		const ctx = fixture();
		const original = slidePaths(ctx.pkg);
		const [a,b,c,d] = original;
		assert.ok(slides.reorderSlide(ctx,2,4));
		assert.deepEqual(slidePaths(ctx.pkg), [b,d,a,c]);
		ctx.editor.undo();
		assert.deepEqual(slidePaths(ctx.pkg), original);
		moveCurrentSlide(ctx, 1);
		assert.deepEqual(slidePaths(ctx.pkg), [b,a,d,c]);
		ctx.editor.undo();
		assert.deepEqual(slidePaths(ctx.pkg), original);
		duplicateCurrentSlide(ctx);
		assert.deepEqual(rebuildDeck(ctx.pkg,"시험").slides.map(s=>s.notes), ["첫 장","","세 번째","첫 장","세 번째",""]);
		ctx.editor.undo();
		assert.deepEqual(slidePaths(ctx.pkg), original);
		assert.ok(deleteCurrentSlide(ctx));
		assert.deepEqual(slidePaths(ctx.pkg), [b,d]);
		ctx.editor.undo();
		assert.deepEqual(slidePaths(ctx.pkg), original);
		assert.equal(deleteCurrentSlide({...ctx, slidePaths:original}), false);
		assert.equal(duplicateCurrentSlide({...ctx, policy:{...ctx.policy,copy:false}}), -1);
		assert.equal(deleteCurrentSlide({...ctx, policy:{...ctx.policy,edit:false}}), false);
		assert.deepEqual(slidePaths(ctx.pkg), original);
	});
});
