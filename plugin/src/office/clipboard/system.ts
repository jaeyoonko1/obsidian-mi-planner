import { parseXml, child, children, boolAttr, numAttr, attr } from "../pptx/xml";
import { safeHref } from "../render/links";
import { GVML_FORMAT, readGvml, resolveThemeColors, SLIDES_FORMAT, TABLE_FORMAT, readHtmlTable } from "./index";

import { parseRichText, type RichParagraph } from "./html";

export interface OfficeBytes {
	format: typeof GVML_FORMAT | typeof SLIDES_FORMAT | typeof TABLE_FORMAT;
	bytes: Uint8Array;
	fromSlide?: boolean;
}
export interface PasteData {
	office?: OfficeBytes;
	table?: NonNullable<ReturnType<typeof readHtmlTable>>;
	image?: { bytes: Uint8Array; width: number; height: number };
	text?: string;
	rich?: RichParagraph[];
}

interface Clipboard {
	has(format: string): boolean;
	readBuffer(format: string): Uint8Array;
	writeBuffer(format: string, bytes: Uint8Array): void;
	readHTML(): string;
	readText(): string;
	readImage(): { isEmpty(): boolean; toPNG(): Uint8Array; getSize(): { width: number; height: number } };
}

function native(): Clipboard | undefined {
	// Resolve Electron at runtime only, including hosts without the desktop bridge.
	const moduleName = "electron";
	return require(moduleName).clipboard;
}

let last: OfficeBytes | undefined;
let internal = false;
export function clearClipboard(): void { last = undefined; internal = false; }

export function writeClipboard(data: OfficeBytes): boolean {
	last = data;
	internal = true;
	try {
		const clipboard = native();
		if (clipboard) {
			clipboard.writeBuffer(data.format, Buffer.from(data.bytes));
			internal = false;
		}
	} catch {
		// The host may deny native access. Keep the same bytes for in-app paste.
	}
	return !internal;
}

export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
	return a === b || (a.length === b.length && a.every((byte, i) => byte === b[i]));
}

// A standalone Office drawing can accompany plain text even when HTML is absent.
function officeText(office: OfficeBytes, text: string): RichParagraph[] {
	if (office.format !== GVML_FORMAT || office.bytes[0] !== 80 || office.bytes[1] !== 75) return [];
	const clip = resolveThemeColors(readGvml(office.bytes));
	const links = new Map(clip.rels.filter(rel => rel.external && rel.type.endsWith("/hyperlink")).map(rel => [rel.id, rel.target]));
	const result: RichParagraph[] = [];
	for (const shape of clip.shapes) {
		const xml = parseXml(new TextEncoder().encode(shape));
		for (const para of xml.querySelectorAll("txBody > p")) {
			const props = child(para,"pPr");
			const line: RichParagraph = { runs: [], bullet: child(props,"buChar") ? "char" : child(props,"buAutoNum") ? "number" : undefined };
			for (const run of children(para,"r")) {
				const style = child(run,"rPr");
				const rgb = attr(child(child(style,"solidFill"),"srgbClr"),"val");
				const font = attr(child(style,"latin"),"typeface");
				const size = numAttr(style,"sz");
				const id = attr(child(style,"hlinkClick"),"id");
				line.runs.push({text:child(run,"t")?.textContent ?? "",
					bold:boolAttr(style,"b") ?? undefined, italic:boolAttr(style,"i") ?? undefined,
					underline:style?.hasAttribute("u") ? attr(style,"u") !== "none" : undefined,
					color:rgb && /^[0-9a-f]{6}$/i.test(rgb) ? "#" + rgb : undefined,
					baseline:numAttr(style,"baseline") ?? undefined, size:size ? size / 100 : undefined,
					font:font && !font.startsWith("+") ? font : undefined, link:safeHref(links.get(id ?? "") ?? null) ?? undefined });
			}
			result.push(line);
		}
	}
	// Never paste unselected content that happens to share a clipboard package.
	const plain = result.map(p => p.runs.map(r => r.text).join("")).join("\n");
	return plain && plain === text.replace(/\r\n?/g,"\n").replace(/\n$/, "") ? result : [];
}

export function readClipboard(editing: boolean, event?: ClipboardEvent): PasteData {
	let office: OfficeBytes | undefined;
	let text = event?.clipboardData?.getData("text/plain") ?? "";
	let html = event?.clipboardData?.getData("text/html") ?? "";
	let fullHtml = "";
	let image: PasteData["image"];
	try {
		const clipboard = native();
		if (!clipboard || internal) office = last;
		else {
			text ||= clipboard.readText();
			const buffers = new Map<string, Uint8Array>();
			const get = (format: string) => {
				if (!buffers.has(format)) buffers.set(format, clipboard.has(format) ? clipboard.readBuffer(format) : new Uint8Array());
				return buffers.get(format)!;
			};
			// A separate marker format would be erased by writeBuffer.
			if (last && sameBytes(get(last.format), last.bytes)) office = last;
			else {
				clearClipboard();
				for (const format of [SLIDES_FORMAT, GVML_FORMAT, TABLE_FORMAT] as const) {
					const bytes = get(format);
					if (bytes.length) { office = { format, bytes }; break; }
				}
			}
			if (!office || editing) {
				// Excel's fragment may start inside the table, after all class definitions.
				try {
					fullHtml = new TextDecoder().decode(clipboard.readBuffer("HTML Format"));
				} catch {
					// Some hosts expose HTML only through readHTML or the paste event.
				}
				if (!/<table\b/i.test(fullHtml)) html ||= clipboard.readHTML();
			}
			const bitmap = editing && (html || text || fullHtml) ? undefined : clipboard.readImage();
			if (bitmap && !bitmap.isEmpty()) image = { bytes: bitmap.toPNG(), ...bitmap.getSize() };
		}
	} catch {
		// Browser paste data and the local copy remain usable without Electron.
		office ??= last;
	}
	if (editing && (fullHtml || html || text)) {
		let rich = parseRichText(fullHtml || html);
		if (!rich.length && text && office) {
			try { rich = officeText(office, text); }
			catch { /* The plain selection remains usable when Office data is malformed. */ }
		}
		if (rich.length) return { rich, text: text || rich.map(p => p.runs.map(r => r.text).join("")).join("\n") };
		if (text) return { text };
	}
	let table: PasteData["table"];
	if (!office && fullHtml) table = readHtmlTable(fullHtml) ?? undefined;
	if (!office && !table && html) table = readHtmlTable(html) ?? undefined;
	return { office, table, image, text };
}
