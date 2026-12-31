import type { RichParagraph, RichRun } from "../clipboard/html";
import type { PptxPackage } from "../pptx/package";
import { PT_TO_PX, type Run, type Paragraph, type TextBody } from "../pptx/types";
import { applyHyperlink, applyParagraphPatch, applyRunPatch, type RunPatch } from "../ooxml/format";
import { ensureRelationship, REL_BASE } from "../ooxml/rels";
import { renderParagraph, renderRun, paragraphRegistry, runRegistry, textBodyRegistry } from "../render/renderSlide";
import type { TextPoint, TextRange } from "./textSelection";
import { child, children } from "../pptx/xml";

const A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main";

interface EditedParagraph {
	model: Paragraph | null;
	runs: { source: Element | null; text: string }[];
}

export const insertedMath = new WeakMap<HTMLElement, Element>();

export interface CommitResult {
	changed: boolean;
	part: string | null;
}

export function commitTextBody(boxEl: HTMLElement): CommitResult {
	const body = textBodyRegistry.get(boxEl);
	if (!body?.source) return { changed: false, part: null };
	const edited = collectParagraphs(boxEl, body);
	const original = body.paragraphs;
	const text = (p: EditedParagraph | Paragraph) => p.runs.map(r => r.text).join("");
	if (edited.length === original.length && edited.every((p, i) => !richSources.has(p.model?.source!) && text(p) === text(original[i]))) {
		return { changed: false, part: null };
	}

	const txBody = body.source;
	const doc = txBody.ownerDocument;
	const originals = children(txBody, "p");
	const next = edited.map(entry => {
		const template = entry.model?.source;
		const para = template ? template.cloneNode(true) as Element : doc.createElementNS(A_NS, "a:p");
		if (entry.model && !richSources.has(template!) && text(entry.model) === text(entry)) return para;
		const end = child(para, "endParaRPr");
		const first = child(para, "r");
		for (const el of [...para.children]) {
			if (["r", "fld", "br"].includes(el.localName) || isMath(el)) el.remove();
		}
		for (const { source, text } of entry.runs) {
			if (source && isMath(source)) {
				para.insertBefore(source.cloneNode(true), end);
			} else if (source?.localName === "fld") {
				// Typed text must not become part of a cache that PowerPoint refreshes.
				const cached = child(source, "t")?.textContent ?? "";
				const at = cached ? text.indexOf(cached) : 0;
				const literal = (value: string) => {
					if (!value) return;
					const run = doc.createElementNS(A_NS, "a:r");
					const props = child(source, "rPr");
					if (props) run.appendChild(props.cloneNode(true));
					setRunText(run, value);
					para.insertBefore(run, end);
				};
				if (at < 0) literal(text);
				else {
					literal(text.slice(0, at));
					para.insertBefore(source.cloneNode(true), end);
					literal(text.slice(at + cached.length));
				}
			} else if (text === "\n") {
				para.insertBefore(source?.localName === "br" ? source.cloneNode(true) : doc.createElementNS(A_NS, "a:br"), end);
			} else {
				const style = source?.localName === "r" ? source : first;
				const run = style ? style.cloneNode(true) as Element : doc.createElementNS(A_NS, "a:r");
				if (!style && end) {
					const props = doc.createElementNS(A_NS, "a:rPr");
					for (const attr of [...end.attributes]) props.setAttributeNS(attr.namespaceURI, attr.name, attr.value);
					for (const node of [...end.childNodes]) props.appendChild(node.cloneNode(true));
					run.appendChild(props);
				}
				const link = source && pasteLinks.get(source);
				if (link) applyHyperlink(run, ensureRelationship(link.pkg, body.sourcePart, REL_BASE + "/hyperlink", link.url, true));
				setRunText(run, text);
				para.insertBefore(run, end);
			}
		}
		return para;
	});

	// Check the actual XML independently of run matching before replacing anything.
	const visible = visibleText(boxEl);
	const written = next.flatMap(p => [...p.children].map(el => {
		if (el.localName === "br") return "\n";
		if (isMath(el)) return "\uFFFC";
		return child(el, "t")?.textContent ?? "";
	})).join("");
	if (written !== visible) {
		next.length = 0;
		for (const line of visible.split("\n")) {
			const para = doc.createElementNS(A_NS, "a:p");
			const run = doc.createElementNS(A_NS, "a:r");
			setRunText(run, line);
			para.appendChild(run);
			next.push(para);
		}
	}
	for (const para of next) txBody.insertBefore(para, originals[0] ?? null);
	for (const para of originals) para.remove();
	return { changed: true, part: body.sourcePart };
}

function isMath(el: Element): boolean {
	return el.localName === "m" || (el.localName === "AlternateContent" && el.getElementsByTagNameNS("*", "oMath").length > 0);
}

/** Set a run's text, keeping the whitespace handling OOXML requires. */
export function setRunText(runEl: Element, text: string): void {
	const t = child(runEl, "t");
	if (t) {
		t.textContent = text;
		// Leading and trailing spaces only survive with xml:space="preserve".
		if (/^\s|\s$/.test(text)) t.setAttribute("xml:space", "preserve");
		else t.removeAttribute("xml:space");
		return;
	}
	const created = runEl.ownerDocument.createElementNS(A_NS, "a:t");
	created.textContent = text;
	if (/^\s|\s$/.test(text)) created.setAttribute("xml:space", "preserve");
	runEl.appendChild(created);
}

/** Enter splits the innermost div, often leaving multiple .pptx-runs
 * siblings in one registered paragraph. Wrapper divs add no extra lines. */
function collectParagraphs(box: HTMLElement, body: TextBody): EditedParagraph[] {
	const out: EditedParagraph[] = [];
	let current: EditedParagraph | undefined;
	function visit(node: Node, model: Paragraph | null, source: Element | null): void {
		const el = node.instanceOf(HTMLElement) ? node : null;
		if (el?.classList.contains("pptx-bullet")) return;
		if (el) {
			model = paragraphRegistry.get(el) ?? model;
			if (el.dataset.run !== undefined) {
				const origin = body.paragraphs[Number(el.dataset.paraIndex)] ?? model;
				source = (runRegistry.get(el) ?? origin?.runs[Number(el.dataset.run)])?.source ?? null;
			}
		}
		const block = el && (el.tagName === "DIV" || el.tagName === "P");
		const start = out.length;
		if (block) current = undefined;
		const line = () => {
			if (!current) {
				current = { model: model ?? out[out.length - 1]?.model ?? body.paragraphs[0] ?? null, runs: [] };
				out.push(current);
			}
			return current;
		};
		if (source?.localName === "fld" && !el?.childNodes.length && el?.dataset.run !== undefined && !child(source, "t")?.textContent) {
			line().runs.push({ source, text: "" });
		} else if (el?.classList.contains("pptx-math")) {
			line().runs.push({ source: insertedMath.get(el) ?? source, text: "\uFFFC" });
		} else if (el?.tagName === "BR") {
			// The last BR is Chromium's caret placeholder.
			if (el.nextSibling) line().runs.push({ source: null, text: "\n" });
		} else if (node.nodeType === Node.TEXT_NODE && node.nodeValue) {
			const runs = line().runs;
			if (source?.localName === "br" && node.nodeValue !== "\n") {
				const br = source;
				for (const text of node.nodeValue.split(/(\n)/)) if (text) {
					const run = br.ownerDocument.createElementNS(A_NS, "a:r");
					const props = child(br, "rPr");
					if (props) run.appendChild(props.cloneNode(true));
					runs.push({ source: text === "\n" ? br : run, text });
				}
				return;
			}
			const prior = runs[runs.length - 1];
			if (!source && prior?.source?.localName === "r") source = prior.source;
			if (prior && prior.source === source && prior.text !== "\n" && prior.text !== "\uFFFC") prior.text += node.nodeValue;
			else runs.push({ source, text: node.nodeValue });
		} else {
			for (const kid of node.childNodes) visit(kid, model, source);
		}
		if (block) {
			if (out.length === start) line();
			current = undefined;
		}
	}
	for (const node of box.childNodes) visit(node, null, null);
	if (!out.length) out.push({ model: body.paragraphs[0] ?? null, runs: [] });
	return out;
}

function visibleText(node: Node): string {
	if (node.nodeType === Node.TEXT_NODE) return node.nodeValue ?? "";
	if (node.instanceOf(HTMLElement)) {
		if (node.classList.contains("pptx-bullet")) return "";
		if (node.classList.contains("pptx-math")) return "\uFFFC";
		if (node.tagName === "BR") return node.nextSibling ? "\n" : "";
	}
	return Array.from(node.childNodes, visibleText).join("");
}

/** Split at a model character boundary without flattening fields, breaks or equations. */
function boundary(para: Element, offset: number): Element | null {
	for (const run of [...para.children]) {
		if (run.localName === "endParaRPr") return run;
		if (run.localName === "br" || isMath(run)) {
			if (!offset) return run;
			offset--;
			continue;
		}
		if (!["r", "fld"].includes(run.localName)) continue;
		const text = child(run, "t")?.textContent ?? "";
		if (offset <= 0) return run;
		if (offset < text.length) {
			if (run.localName === "fld") return run.nextElementSibling;
			const tail = run.cloneNode(true) as Element;
			setRunText(tail, text.slice(offset));
			setRunText(run, text.slice(0, offset));
			para.insertBefore(tail, run.nextSibling);
			return tail;
		}
		offset -= text.length;
	}
	return null;
}

function copyProps(source: Element, name: string): Element {
	const props = source.ownerDocument.createElementNS(A_NS, "a:" + name);
	for (const attr of source.attributes) props.setAttributeNS(attr.namespaceURI, attr.name, attr.value);
	for (const node of source.childNodes) props.appendChild(node.cloneNode(true));
	return props;
}

/** Replace a selection with a paragraph boundary, soft break, tab, or nothing. */
export function replaceText(body: TextBody, [a, b]: TextRange, insert: "paragraph" | "break" | "tab" | ""): TextPoint {
	const first = body.paragraphs[a.paragraph].source!;
	const last = body.paragraphs[b.paragraph].source!;
	const doc = first.ownerDocument;
	// boundary() snaps an insertion inside a generated field to its trailing edge.
	if (first === last && a.offset === b.offset) {
		let offset = 0;
		for (const run of body.paragraphs[a.paragraph].runs) {
			const end = offset + run.text.length;
			if (run.source?.localName === "fld" && a.offset > offset && a.offset < end) {
				a = b = { ...a, offset: end };
				break;
			}
			offset = end;
		}
	}
	const tail = boundary(last, b.offset);
	let start = boundary(first, a.offset);
	const previous = start ? start.previousElementSibling : first.lastElementChild;
	const preceding = body.paragraphs[a.paragraph - 1];
	const empty = body.paragraphs[a.paragraph].runs.every(run => !run.text);
	const priorRun = preceding?.runs[preceding.runs.length - 1];
	const props = child(previous, "rPr") ?? child(start, "rPr") ?? child(first, "endParaRPr")
		?? (empty ? child(priorRun?.source ?? null, "rPr") ?? child(preceding?.source ?? null, "endParaRPr") : null);
	while (start && start !== tail && start.localName !== "endParaRPr") {
		const next = start.nextElementSibling;
		start.remove();
		start = next;
	}
	if (last !== first) {
		child(first, "endParaRPr")?.remove();
		for (let node = tail; node;) {
			const next = node.nextElementSibling;
			first.appendChild(node);
			node = next;
		}
		for (let i = a.paragraph + 1; i <= b.paragraph; i++) body.paragraphs[i].source?.remove();
	}
	if (!insert) return a;
	if (insert === "paragraph") {
		const para = doc.createElementNS(A_NS, "a:p");
		const pPr = child(first, "pPr") ?? (empty ? child(preceding?.source ?? null, "pPr") : null);
		if (pPr) para.appendChild(pPr.cloneNode(true));
		for (let node = tail; node;) {
			const next = node.nextElementSibling;
			para.appendChild(node);
			node = next;
		}
		if (props) {
			first.appendChild(copyProps(props, "endParaRPr"));
			if (!child(para, "r") && !child(para, "fld")) {
				child(para, "endParaRPr")?.remove();
				para.appendChild(copyProps(props, "endParaRPr"));
			}
		}
		first.parentNode!.insertBefore(para, first.nextSibling);
		return { paragraph: a.paragraph + 1, offset: 0 };
	}
	const run = doc.createElementNS(A_NS, insert === "break" ? "a:br" : "a:r");
	if (props) run.appendChild(copyProps(props, "rPr"));
	if (insert === "tab") setRunText(run, "\t");
	first.insertBefore(run, tail);
	return { ...a, offset: a.offset + 1 };
}

export function moveParagraphs(body: TextBody, [a, b]: TextRange, delta: number): boolean {
	const neighbor = body.paragraphs[delta < 0 ? a.paragraph - 1 : b.paragraph + 1]?.source;
	if (!neighbor) return false;
	const before = delta < 0 ? body.paragraphs[b.paragraph].source!.nextSibling : body.paragraphs[a.paragraph].source;
	body.source!.insertBefore(neighbor, before);
	return true;
}

/** Keep a styled typing burst in the DOM until the same commit as ordinary input. */
export function styleInsertion(box: HTMLElement, a: TextPoint, b: TextPoint, patch: RunPatch): boolean {
	const body = textBodyRegistry.get(box);
	const para = body?.paragraphs[a.paragraph];
	const selection = box.ownerDocument.getSelection();
	const node = selection?.focusNode;
	if (!body || !para?.source || !selection || !node?.instanceOf(Text) || a.paragraph !== b.paragraph) return false;
	const end = selection.focusOffset, start = end - (b.offset - a.offset);
	if (start < 0 || start >= end) return false;
	const span = node.parentElement?.closest<HTMLElement>("[data-run]");
	const run = (span && runRegistry.get(span)) ?? para.runs[0];
	if (!run || run.equation || (span && (span.childNodes.length !== 1 || node.parentNode !== span))) return false;
	const source = para.source.ownerDocument.createElementNS(A_NS, "a:r");
	const props = child(run.source, "rPr") ?? (!run.source && child(para.source, "endParaRPr"));
	if (props) source.appendChild(copyProps(props, "rPr"));
	const text = node.data.slice(start, end);
	setRunText(source, text);
	applyRunPatch(source, patch);
	const styled = renderRun({
		...run, source, text,
		bold: patch.bold ?? (!patch.clear && run.bold),
		italic: patch.italic ?? (!patch.clear && run.italic),
		underline: patch.underline ?? (!patch.clear && run.underline),
		strike: patch.strike ?? (!patch.clear && run.strike),
		size: patch.size ? patch.size * PT_TO_PX : run.size,
		baseline: patch.baseline === undefined ? (patch.clear ? 0 : run.baseline) : patch.baseline / 1000,
		font: patch.font ?? run.font,
		color: patch.color ?? run.color,
	}, body.fontScale, -1);
	const parent = span ?? node;
	const fragment = box.ownerDocument.createDocumentFragment();
	const keep = (value: string) => {
		if (!value) return;
		const original = span ? span.cloneNode(false) as HTMLElement : box.ownerDocument.createTextNode(value);
		original.textContent = value;
		if (original.instanceOf(HTMLElement)) runRegistry.set(original, run);
		fragment.appendChild(original);
	};
	keep(node.data.slice(0, start));
	fragment.appendChild(styled);
	keep(node.data.slice(end));
	parent.replaceWith(fragment);
	selection.collapse(styled.firstChild!, text.length);
	return true;
}

const richSources = new WeakSet<Element>();
const pasteLinks = new WeakMap<Element, { pkg: PptxPackage; url: string }>();
export const hasPastedLink = new WeakSet<HTMLElement>();

/** Reuse the same range for paste options until the next edit. XML is written only at commit. */
export function insertRichText(box: HTMLElement, paragraphs: RichParagraph[], pkg: PptxPackage) {
	const body = textBodyRegistry.get(box);
	const selection = box.ownerDocument.getSelection();
	if (!body?.source || !selection?.rangeCount || !paragraphs.length) return;
	const range = selection.getRangeAt(0);
	if (!box.contains(range.commonAncestorContainer)) return;
	const element = (n: Node) => n.nodeType === 1 ? n as HTMLElement : n.parentElement;
	const start = element(range.startContainer)?.closest<HTMLElement>(".pptx-para") ?? box.querySelector<HTMLElement>(".pptx-para");
	const end = element(range.endContainer)?.closest<HTMLElement>(".pptx-para") ?? box.querySelector<HTMLElement>(".pptx-para:last-child");
	if (!start || !end || start.parentNode !== box || end.parentNode !== box) return;
	const model = paragraphRegistry.get(start) ?? body.paragraphs[0];
	const at = element(range.startContainer)?.closest<HTMLElement>("[data-run]");
	const base = (at && runRegistry.get(at)) || model?.runs[0];
	if (!model || !base) return;
	const doc = body.source.ownerDocument;
	const piece = (para: HTMLElement, before: boolean) => {
		const host = para.querySelector(".pptx-runs") ?? para;
		const r = box.ownerDocument.createRange();
		r.selectNodeContents(host);
		if (before) r.setEnd(range.startContainer, range.startOffset);
		else r.setStart(range.endContainer, range.endOffset);
		const originals = Array.from(host.querySelectorAll<HTMLElement>("[data-run]")).filter(el => r.intersectsNode(el));
		const fragment = r.cloneContents();
		fragment.querySelectorAll(".pptx-bullet").forEach(n => n.remove());
		return () => {
			const copy = fragment.cloneNode(true) as DocumentFragment;
			copy.querySelectorAll<HTMLElement>("[data-run]").forEach((el,i) => {
				const run = runRegistry.get(originals[i]);
				if (run) runRegistry.set(el, run);
			});
			return copy;
		};
	};
	const prefix = piece(start, true), suffix = piece(end, false);
	const after = end.nextSibling;
	const original = Array.from(box.childNodes);
	const replaced = original.slice(original.indexOf(start), original.indexOf(end) + 1);
	let current = replaced;
	const replace = (mode: "source" | "destination" | "text") => {
		const nodes = paragraphs.map((para, index) => {
			const p = model.source?.cloneNode(false) as Element ?? doc.createElementNS(A_NS, "a:p");
			for (const prop of model.source?.children ?? []) {
				if (["pPr", "endParaRPr", "extLst"].includes(prop.localName)) p.append(prop.cloneNode(true));
			}
			richSources.add(p);
			const bullet = mode === "text" ? undefined : para.bullet;
			if (bullet) applyParagraphPatch(p, { bullet, level: para.level });
			const runs: Run[] = para.runs.map(item => {
				const style: Partial<RichRun> = mode === "text" ? {} : item;
				const source = doc.createElementNS(A_NS, "a:r");
				const props = child(base.source, "rPr");
				if (props) source.append(props.cloneNode(true));
				applyHyperlink(source, null);
				const font = mode === "source" ? item.font : undefined;
				const size = mode === "source" ? item.size : undefined;
				applyRunPatch(source, { bold: style.bold, italic: style.italic, underline: style.underline, color: style.color, font, size, baseline: style.baseline });
				if (style.link) pasteLinks.set(source, { pkg, url: style.link });
				setRunText(source, item.text);
				return { ...base, ...style, text: item.text, source, equation: undefined, link: null,
					baseline: style.baseline == null ? base.baseline : style.baseline / 1000,
					font: font ?? base.font, size: size ? size * PT_TO_PX : base.size };
			});
			const el = renderParagraph({ ...model, source: p, runs,
				bullet: bullet ? { kind: bullet, text: bullet === "char" ? "•" : (index + 1) + ".",
					color: null, font: null, scale: 1 } : model.bullet }, body);
			const host = el.querySelector<HTMLElement>(".pptx-runs")!;
			if (!runs.length) host.append(box.ownerDocument.createElement("br"));
			if (!index) host.prepend(prefix());
			return el;
		});
		const last = nodes[nodes.length - 1].querySelector<HTMLElement>(".pptx-runs")!;
		const caret = last.childNodes.length;
		last.append(suffix());
		for (const node of current[0]?.parentNode === box ? current : replaced) node.remove();
		for (const node of nodes) box.insertBefore(node, after);
		current = nodes;
		if (Array.from(box.querySelectorAll<HTMLElement>("[data-run]"))
			.some(el => pasteLinks.has(runRegistry.get(el)?.source!))) hasPastedLink.add(box);
		else hasPastedLink.delete(box);
		selection.collapse(last, caret);
	};
	replace("destination");
	return replace;
}
