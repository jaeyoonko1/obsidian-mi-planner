/**
 * Hidden slides: kept in the deck, visible to whoever edits it, absent from
 * everything an audience sees.
 *
 * A hidden slide is usually a backup — an appendix, a slide for one client but
 * not another — and the failure that matters is it turning up where it was
 * hidden from: in a PDF sent out, or on paper. The other half is the editor:
 * someone working on the deck has to be able to tell which slides those are
 * without opening each one.
 */
import { assert, describe, it, afterEach } from "./browserSuite";

import { deckToPdf, printedSlides, printDeck } from "../../src/office/export/deckPdf";
import type { PptxPackage } from "../../src/office/pptx/package";
import { DeckViewer } from "../../src/office/render/DeckViewer";
import type { Deck, Slide } from "../../src/office/pptx/types";

function deckOf(hidden: boolean[]): Deck {
	const slides = hidden.map(
		(h, i): Slide => ({
			index: i + 1,
			name: "",
			partPath: `ppt/slides/slide${i + 1}.xml`,
			slideId: 256 + i,
			background: { kind: "solid", color: "#ffffff" },
			shapes: [],
			templateShapes: 0,
			notes: "",
			hidden: h,
			transition: null,
		}),
	);
	return { width: 960, height: 540, slides, title: "Deck" };
}

describe("printed output", () => {
	it("leaves hidden slides out of PDF and print", () => {
		const printed = printedSlides(deckOf([false, true, false, true]));
		assert.deepEqual(
			printed.map((s) => s.index),
			[1, 3],
		);
	});

	it("says so, rather than writing an empty PDF, when every slide is hidden", async () => {
		const pkg = null as unknown as PptxPackage;
		await assert.rejects(deckToPdf(deckOf([true, true]), pkg, 1), /숨/);
		await assert.rejects(printDeck(deckOf([true]), pkg, 1), /숨/);
	});
});

describe("the thumbnail rail", () => {
	it("marks hidden slides, in a way a screen reader hears too", async () => {
		
		const host = document.body.createDiv({cls:"mi-office"});
		host.style.cssText = "position:fixed;inset:0";
		const viewer = new DeckViewer(host, {
			deck: deckOf([false, true, false]),
			pkg: null as unknown as PptxPackage,
			compact: false,
			chrome: "none",
			showThumbnails: true,
			showNotes: false,
			fitMode: "page",
		});
		try {
			viewer.observeThumbnails();
			const until = performance.now() + 2000;
			while (host.querySelectorAll(".pptx-thumb .pptx-slide").length < 3 && performance.now() < until) {
				await new Promise(resolve => requestAnimationFrame(resolve));
			}
			const thumbs = Array.from(host.querySelectorAll<HTMLElement>(".pptx-thumb"));
			assert.equal(thumbs.length, 3);
			assert.deepEqual(
				thumbs.map((el) => el.classList.contains("is-hidden-slide")),
				[false, true, false],
			);
			assert.match(thumbs[1].getAttribute("aria-label") ?? "", /숨/);
			assert.doesNotMatch(thumbs[0].getAttribute("aria-label") ?? "", /숨/);
			assert.ok(thumbs[1].querySelector(".pptx-thumb-hidden"), "no hidden marker beside the number");
		} finally {
			viewer.destroy();
			host.detach();
		}
	});
});
