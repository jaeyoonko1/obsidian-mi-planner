import { latexToOmml, ommlToLatex, ommlToMathml } from "../math";
import type { CommandContext } from "../edit/commands";
import type { EditController } from "../edit/EditController";
import { defaultFrame, insert } from "../edit/insertCommands";
import { insertedMath } from "../edit/textEdit";
import { buildTextBox } from "../ooxml/insert";
import { A_NS, child } from "../ooxml/tree";
import { runRegistry } from "../render/renderSlide";

const structures = [
	["분수", "\\frac{a}{b}"], ["첨자", "x_i^2"], ["근호", "\\sqrt{x}"],
	["합", "\\sum_{i=1}^n x_i"], ["적분", "\\int_0^1 x dx"],
	["행렬", "\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}"],
	["cases", "\\begin{cases}x&x>0\\\\0&x\\le0\\end{cases}"],
	["괄호", "\\left(x\\right)"], ["그리스 문자", "\\alpha"], ["정렬", "\\begin{aligned}x&=1\\\\y&=2\\end{aligned}"],
];

function equation(doc: Document, xml: string, style?: Element | null): Element {
	const wrapper = doc.createElementNS("http://schemas.microsoft.com/office/drawing/2010/main", "a14:m");
	const root = new DOMParser().parseFromString(xml, "application/xml").documentElement;
	for (const prop of root.getElementsByTagNameNS(A_NS, "rPr")) {
		const size = style?.getAttribute("sz");
		if (size) prop.setAttribute("sz", size);
		const fill = child(style, "solidFill");
		if (fill) prop.prepend(fill.cloneNode(true));
	}
	wrapper.append(doc.importNode(root, true));
	return wrapper;
}

function removeFallback(node: Element): void {
	for (let parent = node.parentElement; parent; parent = parent.parentElement) {
		if (parent.localName === "AlternateContent") child(parent, "Fallback")?.remove();
	}
}

export function openEquation(host: HTMLElement, ctx: CommandContext, controller: EditController,
	focus: () => void, existing?: Element): void {
	if (host.querySelector(".pptx-equation")) return;
	const box = controller.box;
	const selection = host.ownerDocument.getSelection();
	const range = box && selection?.rangeCount && box.contains(selection.getRangeAt(0).commonAncestorContainer)
		? selection.getRangeAt(0).cloneRange() : null;
	const display = existing ? !!child(existing, "oMathPara") : !box;
	const dialog = host.ownerDocument.createElement("dialog");
	dialog.className = "pptx-equation";
	dialog.setAttribute("aria-label", "수식");
	dialog.innerHTML = '<strong>수식</strong><div class="pptx-structures"></div>' +
		'<textarea aria-label="LaTeX" rows="3" spellcheck="false" placeholder="LaTeX 수식을 입력하세요"></textarea>' +
		'<div class="pptx-math-preview" aria-live="polite"></div>' +
		'<footer><button>취소</button><button class="mod-cta" data-confirm>확인</button></footer>';
	const input = dialog.querySelector("textarea")!;
	const preview = dialog.querySelector<HTMLElement>(".pptx-math-preview")!;
	const ok = dialog.querySelector<HTMLButtonElement>("[data-confirm]")!;
	let xml = "";
	function update(): void {
		ok.disabled = true;
		preview.replaceChildren();
		if (!input.value.trim()) return;
		try {
			xml = latexToOmml(input.value, display);
			preview.innerHTML = ommlToMathml(new DOMParser().parseFromString(xml, "application/xml").documentElement);
			ok.disabled = false;
		} catch (error) {
			if (!(error instanceof Error)) throw error;
			preview.textContent = error.message;
		}
	}
	for (const [label, snippet] of structures) {
		const button = dialog.querySelector(".pptx-structures")!.appendChild(document.createElement("button"));
		button.textContent = label;
		button.onclick = () => {
			input.setRangeText(snippet, input.selectionStart, input.selectionEnd, "end");
			input.focus();
			update();
		};
	}
	input.value = existing ? ommlToLatex(existing) : "";
	input.oninput = update;
	dialog.querySelector("footer button")!.addEventListener("click", () => dialog.close());
	dialog.onclose = () => {
		dialog.remove();
		if (!host.isConnected) return;
		if (box && controller.box === box) {
			box.focus();
			if (range) { selection?.removeAllRanges(); selection?.addRange(range); }
		} else focus();
	};
	ok.onclick = () => {
		if (existing) {
			controller.commit();
			ctx.editor.transact("수식 편집", [ctx.slide.partPath], () => {
				const style = existing.getElementsByTagNameNS(A_NS, "rPr")[0];
				removeFallback(existing);
				existing.replaceWith(equation(existing.ownerDocument, xml, style));
				return true;
			});
		} else if (box) {
			const caret = range ?? document.createRange();
			if (!range || caret.startContainer === box) {
				const paragraph = box.lastElementChild ?? box.appendChild(document.createElement("div"));
				caret.selectNodeContents(paragraph.querySelector(".pptx-runs") ?? paragraph);
				caret.collapse(false);
			}
			const node = caret.startContainer;
			const span = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>("[data-run]");
			const style = child(span && runRegistry.get(span)?.source, "rPr");
			const marker = document.createElement("span");
			marker.className = "pptx-math";
			marker.contentEditable = "false";
			insertedMath.set(marker, equation(ctx.pkg.xml(ctx.slide.partPath)!, xml, style));
			caret.deleteContents();
			caret.insertNode(marker);
			controller.commit();
		} else {
			insert(ctx, "수식 삽입", tree => {
				const shape = buildTextBox(tree, defaultFrame(ctx, 0.5, 0.18), "");
				const paragraph = child(child(shape, "txBody"), "p")!;
				const end = child(paragraph, "endParaRPr");
				paragraph.insertBefore(equation(tree.ownerDocument, xml, end), end);
				return shape;
			});
		}
		dialog.close();
	};
	host.append(dialog);
	dialog.showModal();
	input.focus();
	update();
}
