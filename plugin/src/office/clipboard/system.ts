import { GVML_FORMAT, SLIDES_FORMAT, TABLE_FORMAT, readHtmlTable } from "./index";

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
			if (editing && text) return { text };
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
			if (!office) {
				// Excel's fragment may start inside the table, after all class definitions.
				try {
					fullHtml = new TextDecoder().decode(clipboard.readBuffer("HTML Format"));
				} catch {
					// Some hosts expose HTML only through readHTML or the paste event.
				}
				if (!/<table\b/i.test(fullHtml)) html ||= clipboard.readHTML();
			}
			const bitmap = clipboard.readImage();
			if (!bitmap.isEmpty()) image = { bytes: bitmap.toPNG(), ...bitmap.getSize() };
		}
	} catch {
		// Browser paste data and the local copy remain usable without Electron.
		office ??= last;
	}
	if (editing && text) return { text };
	let table: PasteData["table"];
	if (!office && fullHtml) table = readHtmlTable(fullHtml) ?? undefined;
	if (!office && !table && html) table = readHtmlTable(html) ?? undefined;
	return { office, table, image, text };
}
