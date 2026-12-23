import { paragraphRegistry, runRegistry, textBodyRegistry } from "../render/renderSlide";
import type { Paragraph, TextBody } from "../pptx/types";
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
	if (edited.length === original.length && edited.every((p, i) => text(p) === text(original[i]))) {
		return { changed: false, part: null };
	}

	const txBody = body.source;
	const doc = txBody.ownerDocument;
	const originals = children(txBody, "p");
	const next = edited.map(entry => {
		const template = entry.model?.source;
		const para = template ? template.cloneNode(true) as Element : doc.createElementNS(A_NS, "a:p");
		if (entry.model && text(entry.model) === text(entry)) return para;
		const end = child(para, "endParaRPr");
		const first = child(para, "r");
		for (const el of [...para.children]) {
			if (["r", "fld", "br"].includes(el.localName) || isMath(el)) el.remove();
		}
		for (const { source, text } of entry.runs) {
			if (source && isMath(source)) {
				para.insertBefore(source.cloneNode(true), end);
			} else if (text === "\n") {
				para.insertBefore(source?.localName === "br" ? source.cloneNode(true) : doc.createElementNS(A_NS, "a:br"), end);
			} else {
				const style = source && ["r", "fld"].includes(source.localName) ? source : first;
				const run = style ? style.cloneNode(true) as Element : doc.createElementNS(A_NS, "a:r");
				if (!style && end) {
					const props = doc.createElementNS(A_NS, "a:rPr");
					for (const attr of [...end.attributes]) props.setAttributeNS(attr.namespaceURI, attr.name, attr.value);
					for (const node of [...end.childNodes]) props.appendChild(node.cloneNode(true));
					run.appendChild(props);
				}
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
		if (el?.classList.contains("pptx-math")) {
			line().runs.push({ source: insertedMath.get(el) ?? source, text: "\uFFFC" });
		} else if (el?.tagName === "BR") {
			// The last BR is Chromium's caret placeholder.
			if (el.nextSibling) line().runs.push({ source: null, text: "\n" });
		} else if (node.nodeType === Node.TEXT_NODE && node.nodeValue) {
			const runs = line().runs;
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
