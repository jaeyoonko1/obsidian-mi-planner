import { rasteriseSlide } from "../export/png";
import type { Slide } from "../pptx/types";
import { buildTable, buildTextBox } from "../ooxml/insert";
import { a, child } from "../ooxml/tree";
import { mergeCells, rowCells, tableOf, tableRows } from "../ooxml/table";
import { applyRunPatch } from "../ooxml/format";
import type { CommandContext } from "../edit/commands";
import { defaultFrame, insert, insertPicture } from "../edit/insertCommands";
import { SLIDES_FORMAT } from "./index";
import { importShapes } from "./importShapes";
import { importSlides } from "./importSlides";
import type { PasteData } from "./system";

type Table = NonNullable<PasteData["table"]>;
function pasteTable(ctx: CommandContext, { rows }: Table): boolean {
	const occupied: number[] = [];
	const cells = rows.flatMap((row, r) => {
		let c = 0;
		return row.map(cell => {
			while (occupied[c] > r) c++;
			const start = c;
			if (c + cell.colSpan > 10000 || (c + cell.colSpan) * rows.length > 100000)
				throw Error("표가 너무 커요. 셀 범위를 줄이세요.");
			for (let i = 0; i < cell.colSpan; i++) occupied[c++] = r + cell.rowSpan;
			return { r, c: start, cell };
		});
	});
	const frame = defaultFrame(ctx, 0.7, Math.min(0.75, 0.09 * rows.length));
	return insert(ctx, "표 붙여넣기", tree => {
		const shape = buildTable(tree, frame, rows.length, occupied.length);
		const table = tableOf(shape)!;
		const grid = tableRows(table).map(rowCells);
		const doc = tree.ownerDocument;
		for (const { r, c, cell } of cells) {
			const tc = grid[r][c];
			const props = child(tc, "tcPr")!;
			const para = child(child(tc, "txBody"), "p")!;
			const fill = a(doc, "solidFill"), color = a(doc, cell.fill ? "srgbClr" : "schemeClr");
			color.setAttribute("val", cell.fill?.slice(1).toUpperCase() ?? "lt1");
			fill.append(color);
			child(props, "solidFill")!.replaceWith(fill);
			child(para, "pPr")!.setAttribute("algn", cell.align === "center" ? "ctr" : cell.align === "right" ? "r" : "l");
			const run = a(doc, "r"), text = a(doc, "t");
			text.textContent = cell.text;
			run.append(text);
			applyRunPatch(run, { bold: cell.bold, color: cell.color, size: 14 });
			para.insertBefore(run, child(para, "endParaRPr"));
			if (cell.rowSpan > 1 || cell.colSpan > 1) mergeCells(table, {
				r0: r, c0: c, r1: Math.min(rows.length, r + cell.rowSpan) - 1, c1: c + cell.colSpan - 1,
			});
		}
		return shape;
	});
}

export type PasteMode = "source" | "destination" | "picture" | "text";
export function paste(ctx: CommandContext, data: PasteData, mode: PasteMode, offset: number, go: (index: number) => void): boolean {
	if (!ctx.policy?.edit) return false;
	if (mode === "source" || mode === "destination") {
		if (data.office?.format === SLIDES_FORMAT) {
			const index = importSlides(ctx, data.office.bytes, mode === "destination");
			if (index < 0) return false;
			go(index);
			return true;
		}
		if (data.office) return importShapes(ctx, data.office.bytes, mode === "destination", offset, !data.office.fromSlide);
		if (data.table) return pasteTable(ctx, data.table);
	}
	if (data.image && mode !== "text") return insertPicture(ctx, { ...data.image, extension: "png", name: "붙여넣은 그림" });
	if (data.text && mode !== "picture") return insert(ctx, "텍스트 붙여넣기", tree =>
		buildTextBox(tree, defaultFrame(ctx, 0.5, 0.2), data.text!));
	return false;
}

// A slides package may contain several pages even when the system offers only
// one bitmap. Render every page, bounding the temporary canvas dimensions.
export async function pictureOf(ctx: CommandContext, pages: Slide[]): Promise<PasteData["image"]> {
	const { deck, pkg } = ctx;
	const scale = Math.min(1, 8192 / deck.width, 8192 / (deck.height * pages.length));
	const width = Math.floor(deck.width * scale), height = Math.floor(deck.height * scale);
	if (!width || !height) throw Error("슬라이드 수를 줄이세요.");
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height * pages.length;
	const painter = canvas.getContext("2d");
	if (!painter) throw Error("그림을 만들지 못했어요.");
	for (const [i, page] of pages.entries()) {
		const raster = await rasteriseSlide(deck, page, pkg, scale);
		painter.drawImage(raster, 0, i * height, width, height);
	}
	const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
	if (!blob) throw Error("그림을 만들지 못했어요.");
	return { bytes: new Uint8Array(await blob.arrayBuffer()), width, height: canvas.height };
}
