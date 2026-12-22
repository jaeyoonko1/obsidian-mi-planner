import { resolveFillColor } from "./color";
import { colorContext, fillFromStyleRef, parseFill, readLine, strokeFromStyleRef, type ParseContext } from "./style";
import type { TextDefaults } from "./text";
import type { Fill, Stroke, TableCell } from "./types";
import { attr, boolAttr, child, children } from "./xml";

const MEDIUM_2_ACCENT_1 = "{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}";
let builtin: Element | undefined;

// DrawingML Medium Style 2 - Accent 1, as embedded in the PowerPoint fixtures.
// Keep scheme references unresolved so each slide master supplies its own palette.
function medium2(): Element {
	if (builtin) return builtin;
	const border = (side: string, width: number) =>
		`<${side}><ln w="${width}"><solidFill><schemeClr val="lt1"/></solidFill></ln></${side}>`;
	const fill = (tint?: number) =>
		`<fill><solidFill><schemeClr val="accent1">${tint ? `<tint val="${tint}"/>` : ""}</schemeClr></solidFill></fill>`;
	const edges = ["left", "right", "top", "bottom", "insideH", "insideV"].map(s => border(s, 12700)).join("");
	const header = (name: string, edge?: string) =>
		`<${name}><tcTxStyle b="on"><fontRef idx="minor"/><schemeClr val="lt1"/></tcTxStyle>
		<tcStyle><tcBdr>${edge ? border(edge, 38100) : ""}</tcBdr>${fill()}</tcStyle></${name}>`;
	builtin = new DOMParser().parseFromString(`<tblStyle>
		<wholeTbl><tcTxStyle><fontRef idx="minor"/><schemeClr val="dk1"/></tcTxStyle>
		<tcStyle><tcBdr>${edges}</tcBdr>${fill(20000)}</tcStyle></wholeTbl>
		<band1H><tcStyle>${fill(40000)}</tcStyle></band1H>
		<band1V><tcStyle>${fill(40000)}</tcStyle></band1V>
		${header("lastCol")}${header("firstCol")}${header("lastRow", "top")}${header("firstRow", "bottom")}
	</tblStyle>`, "application/xml").documentElement;
	return builtin;
}

type Side = keyof TableCell["borders"];
interface Region {
	fill: Fill | null;
	text: TextDefaults;
	lines: Partial<Record<Side | "insideH" | "insideV", Stroke | null>>;
}

function region(el: Element, ctx: ParseContext): Region {
	const tx = child(el, "tcTxStyle");
	const style = child(el, "tcStyle");
	const bdr = child(style, "tcBdr");
	const lines: Region["lines"] = {};
	for (const key of ["left", "right", "top", "bottom", "insideH", "insideV"] as const) {
		const side = child(bdr, key);
		if (side) lines[key] = readLine(child(side, "ln"), ctx, strokeFromStyleRef(side, ctx));
	}
	const text: TextDefaults = {};
	const color = resolveFillColor(tx, colorContext(ctx));
	if (color) text.color = color;
	const font = attr(child(tx, "fontRef"), "idx");
	if (font === "major" || font === "minor") text.font = font === "major" ? ctx.theme.majorFont : ctx.theme.minorFont;
	for (const [key, prop] of [["b", "bold"], ["i", "italic"]] as const) {
		const value = attr(tx, key);
		if (value && value !== "def") text[prop] = value === "on" || boolAttr(tx, key) === true;
	}
	return { fill: parseFill(child(style, "fill"), ctx) ?? fillFromStyleRef(style, ctx), lines, text };
}

export function tableStyle(tbl: Element, ctx: ParseContext, rows: number, cols: number) {
	const props = child(tbl, "tblPr");
	const path = ctx.pkg.relByKind("ppt/presentation.xml", "tableStyles")?.target ?? "ppt/tableStyles.xml";
	const root = ctx.pkg.xml(path)?.documentElement;
	const id = (child(props, "tableStyleId")?.textContent?.trim() || attr(root, "def"))?.toUpperCase();
	const style = child(props, "tableStyle") ??
		children(root, "tblStyle").find(s => id && attr(s, "styleId")?.toUpperCase() === id) ??
		(id === MEDIUM_2_ACCENT_1 ? medium2() : null);
	const regions = new Map<string, Region>();
	for (const el of Array.from(style?.children ?? [])) regions.set(el.localName, region(el, ctx));
	const firstRow = !!boolAttr(props, "firstRow"), firstCol = !!boolAttr(props, "firstCol");
	const lastRow = !!boolAttr(props, "lastRow"), lastCol = !!boolAttr(props, "lastCol");
	const bandRow = boolAttr(props, "bandRow"), bandCol = boolAttr(props, "bandCol");

	return (r: number, c: number, rowSpan: number, colSpan: number, tc: Element | null) => {
		const top = r === 0, left = c === 0, bottom = r + rowSpan === rows, right = c + colSpan === cols;
		const edges = { top, left, bottom, right };
		const text: TextDefaults = {};
		const borders: TableCell["borders"] = { left: null, right: null, top: null, bottom: null };
		let fill: Fill | null = null;
		function apply(key: string) {
			const part = regions.get(key);
			if (!part) return;
			fill = part.fill ?? fill;
			Object.assign(text, part.text);
			for (const side of ["left", "right", "top", "bottom"] as const) {
				const edge = edges[side];
				const line = key === "wholeTbl" && !edge ? (side === "left" || side === "right" ? "insideV" : "insideH") : side;
				if (part.lines[line] !== undefined) borders[side] = part.lines[line];
			}
		}
		apply("wholeTbl");
		if (bandRow && !(top && firstRow)) apply((r - Number(firstRow)) % 2 ? "band2H" : "band1H");
		if (bandCol && !(left && firstCol)) apply((c - Number(firstCol)) % 2 ? "band2V" : "band1V");
		if (right && lastCol) apply("lastCol");
		if (left && firstCol) apply("firstCol");
		if (bottom && lastRow) apply("lastRow");
		if (top && firstRow) apply("firstRow");
		if ((top && firstRow || bottom && lastRow) && (left && firstCol || right && lastCol))
			apply((top ? "n" : "s") + (left ? "w" : "e") + "Cell");
		for (const [side, name] of [["left", "lnL"], ["right", "lnR"], ["top", "lnT"], ["bottom", "lnB"]] as const)
			borders[side] = readLine(child(tc, name), ctx, borders[side]);
		return { text, fill: parseFill(tc, ctx) ?? fill, borders };
	};
}
