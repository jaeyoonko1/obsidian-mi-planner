import { runRegistry, textBodyRegistry } from "../render/renderSlide";
import type { Run, TextBody } from "../pptx/types";

export type TextPoint = { paragraph: number; offset: number };
export type TextRange = [TextPoint, TextPoint];

export interface SelectedRun {
	run: Run;
	start: number;
	end: number;
}

export interface TextSelection {
	box: HTMLElement;
	body: TextBody;
	range: TextRange;
	runs: SelectedRun[];
	paragraphs: Element[];
	caretRun?: Run;
	collapsed: boolean;
}

export function samePoint(a: TextPoint, b: TextPoint): boolean {
	return a.paragraph === b.paragraph && a.offset === b.offset;
}

// Offsets count a formula as one object and exclude generated list labels.
function lengthOf(node: Node): number {
	if (node.nodeType === Node.TEXT_NODE) return node.nodeValue?.length ?? 0;
	if (node.instanceOf(HTMLElement)) {
		if (node.classList.contains("pptx-bullet")) return 0;
		if (node.classList.contains("pptx-math")) return 1;
	}
	let length = 0;
	for (const child of node.childNodes) length += lengthOf(child);
	return length;
}

function offsetWithin(root: Node, node: Node, offset: number): number {
	let result = node.nodeType === Node.TEXT_NODE ? offset : 0;
	if (node.nodeType !== Node.TEXT_NODE) {
		for (let i = 0; i < offset; i++) result += lengthOf(node.childNodes[i]);
	}
	for (let n: Node | null = node; n && n !== root; n = n.parentNode) {
		for (let prev = n.previousSibling; prev; prev = prev.previousSibling) result += lengthOf(prev);
	}
	return result;
}

export function saveTextRange(box: HTMLElement): TextRange | null {
	const selection = box.ownerDocument.getSelection();
	if (!selection?.rangeCount) return null;
	const range = selection.getRangeAt(0);
	if (!box.contains(range.startContainer) || !box.contains(range.endContainer)) return null;
	const paras = Array.from(box.querySelectorAll<HTMLElement>(".pptx-para"));
	if (!paras.length) return null;
	const point = (node: Node, offset: number): TextPoint => {
		const at = paras.findIndex(para => para.contains(node));
		if (at >= 0) return { paragraph: at, offset: offsetWithin(paras[at], node, offset) };
		const paragraph = Math.min(offset, paras.length - 1);
		return { paragraph, offset: offset >= paras.length ? lengthOf(paras[paragraph]) : 0 };
	};
	return [point(range.startContainer, range.startOffset), point(range.endContainer, range.endOffset)];
}

export function caretParagraphIndex(box: HTMLElement): number | null {
	return saveTextRange(box)?.[0].paragraph ?? null;
}

export function restoreTextRange(box: HTMLElement, saved: TextRange): void {
	const paras = box.querySelectorAll<HTMLElement>(".pptx-para");
	if (!paras.length) return;
	const range = box.ownerDocument.createRange();
	const place = ({ paragraph, offset }: TextPoint, end: boolean): void => {
		const para = paras[Math.min(paragraph, paras.length - 1)];
		const root = para.querySelector(".pptx-runs") ?? para;
		const set = (node: Node, at: number) => end ? range.setEnd(node, at) : range.setStart(node, at);
		const walker = box.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
			acceptNode: n => {
				if (n.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
				return (n as Element).classList.contains("pptx-math") ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
			},
		});
		let last: Node | null = null;
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			if (node.nodeType !== Node.TEXT_NODE) {
				if (offset <= 1) return set(node.parentNode!, Array.from(node.parentNode!.childNodes).indexOf(node as ChildNode) + offset);
				offset--;
				continue;
			}
			if (node.parentElement?.closest(".pptx-math")) continue;
			const size = lengthOf(node);
			if (offset <= size) return set(node, offset);
			offset -= size;
			last = node;
		}
		if (last?.nodeType === Node.TEXT_NODE) set(last, lengthOf(last));
		else set(root, 0);
	};
	place(saved[0], false);
	place(saved[1], true);
	const selection = box.ownerDocument.getSelection();
	selection?.removeAllRanges();
	selection?.addRange(range);
}

/** A caret strictly inside a word expands only for character commands. */
export function currentTextSelection(box: HTMLElement | null, expandWord = false): TextSelection | null {
	if (!box) return null;
	const body = textBodyRegistry.get(box);
	const range = saveTextRange(box);
	if (!body || !range) return null;
	const [a, b] = range;
	const collapsed = samePoint(a, b);
	const runs: TextSelection["runs"] = [];
	const paragraphs: Element[] = [];
	let caretRun: Run | undefined;
	const paras = box.querySelectorAll<HTMLElement>(".pptx-para");
	for (let i = a.paragraph; i <= b.paragraph; i++) {
		const para = body.paragraphs[i];
		if (!para) continue;
		if (para.source) paragraphs.push(para.source);
		let from = i === a.paragraph ? a.offset : 0;
		let to = i === b.paragraph ? b.offset : Infinity;
		if (collapsed && expandWord) {
			const text = para.runs.map(r => r.text).join("");
			const left = text.slice(0, from).match(/[\p{L}\p{M}\p{N}_]+$/u)?.[0];
			const right = text.slice(from).match(/^[\p{L}\p{M}\p{N}_]+/u)?.[0];
			if (left && right) { from -= left.length; to += right.length; }
		}
		let pos = 0;
		for (const span of paras[i].querySelectorAll<HTMLElement>("[data-run]")) {
			const run = runRegistry.get(span) ?? para.runs[Number(span.dataset.run)];
			const size = lengthOf(span);
			if (run) {
				if (!caretRun && i === a.paragraph && pos + size >= a.offset) caretRun = run;
				const start = Math.max(0, from - pos), end = Math.min(size, to - pos);
				if (end > start) runs.push({ run, start, end });
			}
			pos += size;
		}
		caretRun ??= para.runs[0];
	}
	return { box, body, range, runs, paragraphs, caretRun, collapsed };
}
