import { assert, describe, it } from "./browserSuite";
import { miniDeckParts, packageOf } from "./miniDeck";
import { parseChartPart } from "../../src/office/pptx/chart";
import { DEFAULT_THEME } from "../../src/office/pptx/color";
import { renderChart } from "../../src/office/render/renderChart";
import type { ChartShape } from "../../src/office/pptx/types";

const cache = (tag: string, points: (string | number | null)[]) =>
	`<${tag}><numLit>${points.map((v,i) => v == null ? "" : `<pt idx="${i}"><v>${v}</v></pt>`).join("")}</numLit></${tag}>`;
function xy(xs: (number | string | null)[], ys: number[], bubble = false) {
	return "<ser>" + cache("xVal", xs) + cache("yVal", ys) + (bubble ? cache("bubbleSize",[1,4]) : "") + "</ser>";
}
function chart(series: string, axes = "", kind = "scatterChart") {
	const path = "ppt/charts/chart1.xml";
	const pkg = packageOf({ ...miniDeckParts([{}]), [path]: `<chartSpace><chart><plotArea><${kind}>${series}
		<axId val="1"/><axId val="2"/></${kind}>${axes}</plotArea></chart></chartSpace>` });
	const model = parseChartPart(pkg, path, {pkg, partPath:path, theme:DEFAULT_THEME});
	return renderChart({chart:model, frame:{w:600,h:400}} as ChartShape);
}
describe("WP-72 E", () => {
	for (const bubble of [false, true]) it("G-42 independent X " + (bubble ? "bubble" : "scatter"), () => {
		const svg = chart(xy([1,2],[7,9],bubble) + xy([1,4],[2,3],bubble), "", bubble ? "bubbleChart" : "scatterChart");
		const points = [...svg.querySelectorAll("circle")];
		const x = points.map(p => Number(p.getAttribute("cx")));
		assert.equal(x.length,4);
		assert.equal(x[0],x[2]);
		assert.ok(x[3] > x[1], JSON.stringify(x));
		assert.ok(Math.abs((x[3]-x[0])/(x[1]-x[0])-3)<1e-6);
		if (bubble) assert.ok(+points[1].getAttribute("r")! > +points[0].getAttribute("r")!);
	});
	it("G-42 gaps and unsupported coordinates", () => {
		const zero = chart(xy([0,0],[1,2]));
		assert.equal(zero.querySelectorAll("circle").length,2);
		assert.doesNotMatch(zero.outerHTML,/NaN|Infinity/);
		assert.equal(chart(xy([1,null,4],[1,2,3])).querySelectorAll("circle").length,2);
		for (const svg of [chart(xy(["x",2],[1,2])), chart(xy([1,2],[1,2]),"<dateAx/>"),
			chart(xy([1,2],[1,2]),'<valAx><scaling><logBase val="10"/></scaling></valAx>')]) {
			assert.equal(svg.querySelectorAll("circle,polyline").length,0);
			assert.match(svg.textContent!,/PowerPoint/);
		}
	});
	it("G-42 explicit scales and labels", () => {
		const svg = chart(xy([1,2],[0.125,0.5]) + '<dLbls><showVal val="1"/><numFmt formatCode="0.0%"/></dLbls>',
			'<valAx><axId val="1"/><scaling><min val="0"/><max val="4"/></scaling><majorUnit val="2"/><numFmt formatCode="0.00"/></valAx>' +
			'<valAx><axId val="2"/><scaling><min val="0"/><max val="1"/></scaling><majorUnit val="0.25"/><numFmt formatCode="0%"/></valAx>');
		const labels = [...svg.querySelectorAll("text")].map(t => t.textContent);
		for (const v of ["4.00","25%","100%","12.5%"]) assert.ok(labels.includes(v),v);
	});
});

import { parseRichText, readHtmlTable } from "../../src/office/clipboard/html";
import { insertRichText, commitTextBody } from "../../src/office/edit/textEdit";
import { renderSlide } from "../../src/office/render/renderSlide";
import { rebuildDeck } from "../../src/office/pptx/parse";
import { blankPresentation } from "../../src/office/source/create";
import { PptxPackage } from "../../src/office/pptx/package";
import { buildTextBox } from "../../src/office/ooxml/insert";
import { spTreeOf } from "../../src/office/ooxml/tree";

const richHtml = '<style>.unit{font-size:19pt;color:#1289de;font-family:Arial}</style><p><b class="unit">m<sup>2</sup></b>' +
	'<script>alert(1)</script><img src="https://invalid.invalid/"><a href="javascript:alert(1)">!</a></p>' +
	'<ul><li><a href="https://example.invalid/"><i><u>링크</u></i></a></li></ul>';
it("G-30 safe HTML and Office styles", () => {
	const p = parseRichText(richHtml);
	assert.equal(p.length,2);
	assert.deepEqual(p[0].runs.map(r=>r.text),["m","2","!"]);
	assert.equal(p[0].runs[1].baseline,30000);
	assert.equal(p[0].runs[1].size,19);
	assert.equal(p[0].runs[1].bold,true);
	assert.ok(!p[0].runs[2].link);
	assert.equal(p[1].bullet,"char");
	assert.equal(p[1].runs[0].link,"https://example.invalid/");
});
it("G-30 replace selection and switch paste mode without duplicating text", () => {
	const pkg = PptxPackage.open(blankPresentation());
	const path = "ppt/slides/slide1.xml";
	const tree = spTreeOf(pkg,path)!;
	tree.append(buildTextBox(tree,{x:0,y:0,w:400,h:200},"ABC"));
	const deck = rebuildDeck(pkg,"합성");
	const slide = renderSlide(deck,deck.slides[0]);
	document.body.append(slide);
	try {
		const box = slide.querySelector<HTMLElement>(".pptx-text")!;
		const t = box.querySelector("[data-run]")!.firstChild!;
		document.getSelection()!.setBaseAndExtent(t,1,t,2);
		const change = insertRichText(box,parseRichText(richHtml),pkg)!;
		assert.ok(!box.querySelector('[data-run]')!.nextElementSibling?.getAttribute("style")?.includes("25.333"));
		change("source");
		assert.ok(commitTextBody(box).changed);
		const xml = new XMLSerializer().serializeToString(tree);
		assert.match(xml,/sz="1900"/);
		assert.match(xml,/baseline="30000"/);
		assert.match(xml,/buChar/);
		assert.match(xml,/hlinkClick/);
		assert.equal([...tree.querySelectorAll("t")].map(t=>t.textContent).join(""),"Am2!링크C");
	} finally { slide.remove(); }
});

import { paste } from "../../src/office/clipboard/paste";
import { DeckEditor } from "../../src/office/edit/DeckEditor";
import { Selection } from "../../src/office/edit/Selection";
function context(pkg: PptxPackage) {
	const deck = rebuildDeck(pkg, "합성");
	return { pkg, deck, slide: deck.slides[0], editor: new DeckEditor(pkg, { onChanged() {} }),
		selection: new Selection(), policy: {edit:true,copy:true,export:true,cache:false} };
}
it("G-39 Excel dimensions, border, display text, merge and undo", () => {
	const ctx = context(PptxPackage.open(blankPresentation()));
	const table = readHtmlTable('<table><col width="80"><col style="width:90pt"><tr height="32">' +
		'<td x:num="0.5" style="font-family:Arial;font-size:11pt;border:1.5pt solid #123456;text-align:right;background-color:#abcdef">50.00%</td>' +
		'<td>단위</td></tr><tr height="22"><td colspan="2">합계</td></tr></table>')!;
	assert.ok(paste(ctx,{table},"source",0,()=>{}));
	const xml = () => ctx.pkg.xml(ctx.slide.partPath)!;
	assert.deepEqual([...xml().querySelectorAll("gridCol")].map(c=>+c.getAttribute("w")!),[80*9525,120*9525]);
	assert.equal(xml().querySelector("tr")?.getAttribute("h"),String(32*9525));
	assert.ok(xml().querySelector('tc[gridSpan="2"]'));
	assert.equal(xml().querySelector("tc t")?.textContent,"50.00%");
	assert.ok(xml().querySelector('lnT[w="19050"] srgbClr[val="123456"]'));
	assert.ok(xml().querySelector('rPr[sz="1100"] latin[typeface="Arial"]'));
	assert.ok(ctx.editor.undo());
	assert.ok(!xml().querySelector("tbl"));
});

import { importSlides } from "../../src/office/clipboard/importSlides";
import { importShapes } from "../../src/office/clipboard/importShapes";
import { writeGvml } from "../../src/office/clipboard/gvml";
import { ensureRelationship, REL_BASE } from "../../src/office/ooxml/rels";
import { layoutOf } from "../../src/office/ooxml/slideOps";
it("G-50 destination layout by name and type, scaled source master reuse", () => {
	const ctx = context(PptxPackage.open(blankPresentation()));
	const other = PptxPackage.open(blankPresentation());
	const layout = layoutOf(ctx.pkg,ctx.slide.partPath)!;
	const master = ctx.pkg.relByKind(layout,"slideMaster")!.target;
	const match = "ppt/slideLayouts/slideLayout2.xml";
	ctx.pkg.addPart(match,ctx.pkg.bytes(layout)!);
	ensureRelationship(ctx.pkg,master,REL_BASE+"/slideLayout",match);
	ensureRelationship(ctx.pkg,match,REL_BASE+"/slideMaster",master);
	ctx.pkg.xml(layout)!.querySelector("cSld")!.setAttribute("name","다른 화면");
	const pres = "ppt/presentation.xml";
	other.xml(pres)!.querySelector("sldSz")!.setAttribute("cx","9144000");
	other.markDirty(pres);
	const tree = spTreeOf(other,ctx.slide.partPath)!;
	tree.append(buildTextBox(tree,{x:30,y:40,w:300,h:90},"합성"));
	other.markDirty(ctx.slide.partPath);
	const bytes = other.toZip();
	assert.equal(importSlides(ctx,bytes,true),1);
	const pasted = rebuildDeck(ctx.pkg,"대상").slides[1];
	assert.equal(layoutOf(ctx.pkg,pasted.partPath),match);
	assert.equal(pasted.shapes[0].frame.w,400);
	assert.equal(pasted.shapes[0].frame.h,90);
	assert.ok(ctx.editor.undo());
	const count = () => ctx.pkg.xml(pres)!.querySelectorAll("sldMasterId").length;
	assert.equal(importSlides(ctx,bytes),1);
	const first = count();
	assert.equal(importSlides(ctx,bytes),1);
	assert.equal(count(),first);
	assert.ok(ctx.editor.undo());
	assert.equal(count(),first);
});
it("G-50 GVML preserves source theme fonts and keeps theme references for destination", () => {
	const ctx = context(PptxPackage.open(blankPresentation()));
	const themeXml = new TextDecoder().decode(ctx.pkg.bytes("ppt/theme/theme1.xml")!).replaceAll("Arial","Synthetic");
	const tree = spTreeOf(ctx.pkg,ctx.slide.partPath)!;
	const shape = buildTextBox(tree,{x:10,y:10,w:200,h:90},"합성");
	shape.querySelector("rPr")!.appendChild(shape.ownerDocument.createElementNS("http://schemas.openxmlformats.org/drawingml/2006/main","a:latin")).setAttribute("typeface","+mn-lt");
	const bytes = writeGvml({shapes:[new XMLSerializer().serializeToString(shape)],themeXml,rels:[],parts:[],width:100,height:100});
	assert.ok(importShapes(ctx,bytes,false));
	assert.ok(tree.querySelector('rPr latin[typeface="Synthetic"]'));
	assert.ok(importShapes(ctx,bytes,true));
	assert.ok(tree.querySelector('rPr latin[typeface="+mn-lt"]'));
});

import { Presenter } from "../../src/office/render/Presenter";
import { applyHyperlink } from "../../src/office/ooxml/format";
const key = (key: string, options = {}) => window.dispatchEvent(new KeyboardEvent("keydown", { key, cancelable:true, ...options }));
it("G-53 direct jump, hidden slide, blanking, IME, link and return", () => {
	const pkg = packageOf(miniDeckParts([{}, {attrs:'show="0"'}, {}]));
	const path = "ppt/slides/slide1.xml";
	const run = pkg.xml(path)!.querySelector("r")!;
	applyHyperlink(run,ensureRelationship(pkg,path,REL_BASE+"/slide","ppt/slides/slide2.xml"));
	let returned = -1;
	const show = Presenter.open({deck:rebuildDeck(pkg,"발표"),pkg,startIndex:0,doc:document,onClose:i=>returned=i})!;
	try {
		key("3",{isComposing:true}); key("2",{keyCode:229});
		show.element.querySelector<HTMLElement>("[data-run]")!.click();
		assert.equal(show.slideIndex,1);
		key("ArrowRight");
		assert.equal(show.slideIndex,2);
		key("1"); key("Enter");
		assert.equal(show.slideIndex,0);
		key("b"); assert.equal(show.element.style.background,"var(--mi-shelf-ink)");
		key("W"); assert.equal(show.element.style.background,"var(--mi-html-paper)");
		key("w"); assert.equal(show.element.style.background,"");
		key("3"); key("Enter"); key("Escape");
		assert.equal(returned,2);
	} finally { show.close(); }
});

import { addAnimation } from "../../src/office/ooxml/animation";
it("G-52 click groups, appear, unknown effects and reverse", () => {
	const pkg = PptxPackage.open(blankPresentation());
	const path = "ppt/slides/slide1.xml";
	const tree = spTreeOf(pkg,path)!;
	const root = pkg.xml(path)!.documentElement;
	for (let i=0;i<5;i++) {
		const el = buildTextBox(tree,{x:i*50,y:10,w:50,h:60},String(i));
		tree.append(el);
		addAnimation(root,el.querySelector("cNvPr")!.getAttribute("id")!,i===0?"fade":i===1?"wipe":"flyIn",i===1?"withPrev":"click");
	}
	const effects = root.querySelectorAll("cTn[presetID]");
	effects[3].setAttribute("presetID","1");
	effects[4].setAttribute("presetID","999");
	const show = Presenter.open({deck:rebuildDeck(pkg,"발표"),pkg,startIndex:0,doc:document,reducedMotion:true})!;
	try {
		const visible = () => [...show.element.querySelectorAll<HTMLElement>("[data-shape-id]")].filter(el=>el.style.visibility!=="hidden").map(s=>s.textContent).join("");
		assert.equal(visible(),"4");
		key(" "); assert.equal(visible(),"014");
		key("PageDown"); assert.equal(visible(),"0124");
		key("Backspace"); assert.equal(visible(),"014");
		key("ArrowRight"); key("Enter"); assert.equal(visible(),"01234");
		key(" "); assert.equal(show.slideIndex,null);
	} finally { show.close(); }
});

import { readClipboard } from "../../src/office/clipboard/system";
import { GVML_FORMAT } from "../../src/office/clipboard";
it("G-30 native Office text when HTML is absent", () => {
	const pkg = PptxPackage.open(blankPresentation());
	const tree = spTreeOf(pkg,"ppt/slides/slide1.xml")!;
	const shape = buildTextBox(tree,{x:0,y:0,w:400,h:100},"단위");
	shape.querySelector("rPr")!.setAttribute("baseline","30000");
	const bytes = writeGvml({shapes:[new XMLSerializer().serializeToString(shape)],themeXml:null,rels:[],parts:[],width:100,height:100});
	const native = window.require;
	try {
		window.require = () => ({clipboard:{readText:()=>"단위", readHTML:()=>"", has:f=>f===GVML_FORMAT,
			readBuffer:f=>f===GVML_FORMAT?bytes:new Uint8Array()}});
		assert.equal(readClipboard(true).rich?.[0].runs[0].baseline,30000);
	} finally { window.require = native; }
});
it("G-42 date number mask fallback and scientific units", () => {
	const svg = chart(xy([1,2],[0.00001,0.00002]),'<valAx><axId val="1"/><numFmt formatCode="m/d/yyyy"/></valAx>');
	assert.match(svg.textContent!,/PowerPoint/);
	const labels = chart(xy([1,2],[0.00001,0.00002]) + '<dLbls><showVal val="1"/><numFmt formatCode="0.00E+00"/></dLbls>');
	assert.match(labels.textContent!,/1\.00E-05/);
	const units = chart(xy([1,2],[1,2]) + '<dLbls><showVal val="1"/><numFmt formatCode="0.00&quot; nm&quot;"/></dLbls>');
	assert.match(units.textContent!,/1\.00 nm/);
});

import { rasteriseSlide, renderSlideToPng } from "../../src/office/export/png";
import { rgbFromRgba } from "../../src/office/export/pdf";


export async function scatterPixels(parts: [string, string][], base64: (bytes: Uint8Array) => string) {
	const pkg = packageOf(Object.fromEntries(parts));
	const deck = rebuildDeck(pkg, "XY");
	const slide = deck.slides[0];
	const markers = [...renderSlide(deck, slide).querySelectorAll(".pptx-chart circle")];
	assert.equal(markers.length, 4);
	const image = await createImageBitmap(new Blob([await renderSlideToPng(deck, slide, pkg, 1)]));
	const canvas = await rasteriseSlide(deck, slide, pkg, 1);
	const ctx = canvas.getContext("2d")!;
	const pixels = () => rgbFromRgba(ctx.getImageData(0,0,canvas.width,canvas.height).data);
	const rgb = pixels();
	ctx.drawImage(image,0,0);
	image.close();
	const png = pixels();
	assert.ok(rgb.every((v,i) => v === png[i]), "PNG differs from the PDF raster");
	const xs = markers.map(m=>Number(m.getAttribute("cx")));
	assert.ok(Math.abs((xs[3]-xs[0])/(xs[1]-xs[0])-3)<1e-6);
	for (const marker of markers) {
		const x = Math.round(Number(marker.getAttribute("cx"))), y = Math.round(Number(marker.getAttribute("cy")));
		const offset = (y * canvas.width + x) * 3;
		const expected = marker.getAttribute("fill")!.slice(1).toLowerCase();
		assert.equal([...rgb.slice(offset,offset+3)].map(v=>v.toString(16).padStart(2,"0")).join(""),expected);
	}
	return { width:canvas.width, height:canvas.height, data:base64(rgb) };
}
