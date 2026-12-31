import { t } from "../i18n";
import type { PptxPackage } from "../pptx/package";
import type { Deck, Slide } from "../pptx/types";
import { rasteriseSlide } from "./png";
import { buildPdf, pointSize, rgbFromRgba, type PdfPage, type PdfText } from "./pdf";

/**
 * The slides that become pages. A hidden slide is one the author kept out of
 * the show, and a PDF or a printout is the show handed over on paper, so it is
 * kept out of those too.
 */
export function printedSlides(deck: Deck): Slide[] {
	if (deck.missingSlides || deck.slides.some(slide => slide.readError)) {
		throw new Error("읽지 못한 슬라이드가 있어요. 원본을 확인하세요.");
	}
	return deck.slides.filter((slide) => !slide.hidden);
}

/** The printed slides, or a readable error rather than an empty document. */
function requirePrinted(deck: Deck): Slide[] {
	const slides = printedSlides(deck);
	if (slides.length === 0) throw new Error(t("notice.allHidden"));
	return slides;
}

/** Rasterise every printed slide, reporting progress so a long deck can say so. */
async function pages(
	deck: Deck,
	pkg: PptxPackage,
	scale: number,
	onProgress?: (done: number, total: number) => void,
): Promise<PdfPage[]> {
	const out: PdfPage[] = [];
	const size = pointSize(deck.width, deck.height);
	const slides = requirePrinted(deck);
	for (const [index, slide] of slides.entries()) {
		const text: PdfText[] = [];
		const canvas = await rasteriseSlide(deck, slide, pkg, scale, text);
		const context = canvas.getContext("2d");
		if (!context) throw new Error("Could not get a 2D canvas context.");
		const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
		out.push({
			width: canvas.width,
			height: canvas.height,
			pointWidth: size.width,
			pointHeight: size.height,
			rgb: rgbFromRgba(pixels.data),
			text,
		});
		onProgress?.(index + 1, slides.length);
	}
	return out;
}

export async function deckToPdf(
	deck: Deck,
	pkg: PptxPackage,
	scale: number,
	onProgress?: (done: number, total: number) => void,
): Promise<Uint8Array> {
	return buildPdf(await pages(deck, pkg, scale, onProgress));
}
