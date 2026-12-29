import { rasteriseSlide } from "../export/png";
import { EMU_PER_PX, type Slide } from "../pptx/types";
import { cssColor } from "./html";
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
function borders(props: Element, styles: Record<string, string>): void {
	const doc = props.ownerDocument;
	for (const [edge, name] of [["left","lnL"],["right","lnR"],["top","lnT"],["bottom","lnB"]]) {
		const line = child(props, name)!;
		const border = styles["border-" + edge] ?? styles.border ?? "none";
		const [width, pattern, ...ink] = border.split(/\s+/);
		const px = width === "thin" ? 1 : width === "medium" ? 3 : width === "thick" ? 5
			: parseFloat(width) * (/pt$/i.test(width) ? 4 / 3 : 1);
		if (!(px > 0) || !Number.isFinite(px) || !pattern || /^(none|hidden)$/i.test(pattern)) {
			line.replaceChildren(a(doc, "noFill"));
			continue;
		}
		line.setAttribute("w", String(Math.min(20116800, Math.round(px * EMU_PER_PX))));
		const color = cssColor(ink.join(" "));
		const fill = a(doc, "solidFill"), clr = a(doc, color ? "srgbClr" : "schemeClr");
		clr.setAttribute("val", color ? color.slice(1).toUpperCase() : "tx1");
		fill.append(clr);
		line.replaceChildren(fill);
		if (pattern === "double") line.setAttribute("cmpd", "dbl");
		if (pattern === "dotted" || pattern.includes("dash")) {
			const dash = a(doc, "prstDash");
			dash.setAttribute("val", pattern === "dotted" ? "dot" : pattern === "dashed" ? "dash" : "dashDot");
			line.append(dash);
		}
	}
}

function pasteTable(ctx: CommandContext, { rows, widths, heights, styles }: Table): boolean {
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
	const dimensions = (values: (number | null)[], count: number, fallback: number) =>
		Array.from({ length: count }, (_, i) => Math.round(Math.min(values[i] ?? fallback / count, 100000) * EMU_PER_PX));
	const cols = dimensions(widths, occupied.length, frame.w);
	const lines = dimensions(heights, rows.length, frame.h);
	frame.w = cols.reduce((a,b) => a + b, 0) / EMU_PER_PX;
	frame.h = lines.reduce((a,b) => a + b, 0) / EMU_PER_PX;
	frame.x = (ctx.deck.width - frame.w) / 2;
	frame.y = (ctx.deck.height - frame.h) / 2;
	return insert(ctx, "표 붙여넣기", tree => {
		const shape = buildTable(tree, frame, rows.length, occupied.length);
		const table = tableOf(shape)!;
		table.querySelectorAll("gridCol").forEach((col,i) => col.setAttribute("w", String(cols[i])));
		const grid = tableRows(table).map((tr,i) => {
			tr.setAttribute("h", String(lines[i]));
			return rowCells(tr);
		});
		const doc = tree.ownerDocument;
		for (const { r, c, cell } of cells) {
			const tc = grid[r][c];
			const props = child(tc, "tcPr")!;
			const style = styles[r][c] ?? {};
			const vertical = style["vertical-align"];
			props.setAttribute("anchor", vertical === "top" ? "t" : vertical === "bottom" ? "b" : "ctr");
			borders(props, style);
			const para = child(child(tc, "txBody"), "p")!;
			const fill = a(doc, "solidFill"), color = a(doc, cell.fill ? "srgbClr" : "schemeClr");
			color.setAttribute("val", cell.fill?.slice(1).toUpperCase() ?? "lt1");
			fill.append(color);
			child(props, "solidFill")!.replaceWith(fill);
			child(para, "pPr")!.setAttribute("algn", cell.align === "center" ? "ctr" : cell.align === "right" ? "r" : cell.align === "justify" ? "just" : "l");
			const run = a(doc, "r"), text = a(doc, "t");
			text.textContent = cell.text;
			run.append(text);
			const size = style["font-size"];
			const pt = parseFloat(size) * (/px$/i.test(size) ? 0.75 : 1);
			applyRunPatch(run, { bold: cell.bold, color: cell.color, size: pt > 0 ? Math.min(4000, pt) : 14,
				font: style["font-family"]?.split(",")[0].trim().replace(/^["']|["']$/g, ""),
				italic: /italic|oblique/i.test(style["font-style"]),
				underline: /underline/i.test(style["text-decoration"] ?? style["text-decoration-line"]),
			});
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
