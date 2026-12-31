import type { PdfText } from "./pdf";
import type { PptxPackage } from "../pptx/package";
import { renderSlide } from "../render/renderSlide";
import type { Deck, Slide } from "../pptx/types";

/**
 * Rasterise a slide to PNG.
 *
 * The slide is already plain DOM with inline styles, so it can be dropped into
 * an SVG <foreignObject> and drawn to a canvas. Object URLs do not survive that
 * trip, so every image is re-inlined as a data URL first.
 */
export async function rasteriseSlide(
	deck: Deck,
	slide: Slide,
	pkg: PptxPackage,
	scale: number,
	text?: PdfText[],
): Promise<HTMLCanvasElement> {
	const node = renderSlide(deck, slide);
	inlineMedia(node, pkg);
	if (text) for (const run of measureText(node)) text.push(run);

	node.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
	const html = new XMLSerializer().serializeToString(node);
	const svg =
		`<svg xmlns="http://www.w3.org/2000/svg" width="${deck.width}" height="${deck.height}">` +
		`<foreignObject x="0" y="0" width="${deck.width}" height="${deck.height}">${html}</foreignObject>` +
		`</svg>`;

	const image = await loadImage(
		`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
	);

	const canvas = createEl("canvas");
	canvas.width = Math.round(deck.width * scale);
	canvas.height = Math.round(deck.height * scale);
	const ctx = canvas.getContext("2d");
	if (!ctx) throw new Error("Could not get a 2D canvas context.");
	// Slides are opaque; without this a deck with no background would come out
	// transparent, which reads as black almost everywhere it is opened.
	ctx.fillStyle = "#ffffff";
	ctx.fillRect(0, 0, canvas.width, canvas.height);
	ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
	return canvas;
}

export async function renderSlideToPng(
	deck: Deck,
	slide: Slide,
	pkg: PptxPackage,
	scale: number,
): Promise<ArrayBuffer> {
	if (slide.readError) throw new Error("슬라이드를 읽지 못했어요. 원본을 확인하세요.");
	const canvas = await rasteriseSlide(deck, slide, pkg, scale);
	const blob = await new Promise<Blob | null>((resolve) =>
		canvas.toBlob((b) => resolve(b), "image/png"),
	);
	if (!blob) throw new Error("Could not encode the slide as PNG.");
	return blob.arrayBuffer();
}

/** Swap every object URL for a base64 data URL, which survives serialisation. */
function inlineMedia(root: HTMLElement, pkg: PptxPackage): void {
	for (const el of Array.from(root.querySelectorAll<HTMLElement>("[data-media-path]"))) {
		const path = el.dataset.mediaPath;
		if (!path) continue;
		const dataUrl = pkg.mediaDataUrl(path);
		if (!dataUrl) continue;
		if (el.instanceOf(HTMLImageElement)) {
			el.src = dataUrl;
		} else {
			el.setCssStyles({ backgroundImage: `url("${dataUrl}")` });
		}
	}
}

// Measure the same DOM that feeds the SVG. A shadow root isolates the slide
// from host styles, just as the standalone foreignObject does.
function measureText(slide: HTMLElement): PdfText[] {
	const doc = slide.ownerDocument;
	const host = doc.createElement("div");
	host.style.cssText = "position:fixed;inset:0;opacity:0;pointer-events:none;contain:strict";
	host.inert = true;
	host.attachShadow({mode:"closed"}).append(slide);
	doc.body.append(host);
	try {
		const bounds = slide.getBoundingClientRect();
		const walker = doc.createTreeWalker(slide, NodeFilter.SHOW_TEXT);
		const range = doc.createRange();
		const runs: PdfText[] = [];
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const parent = node.parentElement;
			if (!parent || !node.nodeValue || parent.closest("defs,style,title,desc")) continue;
			const style = getComputedStyle(parent);
			if (style.visibility !== "visible" || style.opacity === "0") continue;
			const height = parseFloat(style.fontSize);
			let offset = 0;
			let run: PdfText | undefined;
			let right = 0;
			for (const char of node.nodeValue) {
				range.setStart(node, offset);
				offset += char.length;
				range.setEnd(node, offset);
				const rect = range.getBoundingClientRect();
				if (!rect.width || !rect.height || rect.right <= bounds.left || rect.left >= bounds.right ||
					rect.bottom <= bounds.top || rect.top >= bounds.bottom || /[\r\n]/.test(char)) continue;
				const y = rect.top - bounds.top + rect.height / 2 + height * .3;
				if (!run || Math.abs(run.y - y) > 1 || Math.abs(rect.left - right) > 1) {
					run = { x:rect.left - bounds.left, y, height, widths:[], text:"" };
					runs.push(run);
				}
				run.text += char;
				run.widths.push(rect.width);
				right = rect.right;
			}
		}
		return runs;
	} finally {
		slide.remove();
		host.remove();
	}
}

function loadImage(src: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const img = new Image();
		img.onload = () => resolve(img);
		img.onerror = () =>
			reject(new Error("The slide could not be rasterised (unsupported content?)."));
		img.src = src;
	});
}

/** A filename-safe stem for an exported slide, e.g. "deck-slide-03". */
export function pngFileName(deckName: string, slideIndex: number): string {
	const stem = deckName
		.replace(/\.pptx$/i, "")
		.replace(/[\\/:*?"<>|#^[\]]/g, "-")
		.trim();
	return `${stem || "slide"}-slide-${String(slideIndex).padStart(2, "0")}.png`;
}
