import { textBodyRegistry } from "../render/renderSlide";
import { CaretPainter } from "./CaretPainter";
import { caretParagraphIndex } from "./textSelection";
import type { DeckEditor } from "./DeckEditor";
import { commitTextBody } from "./textEdit";

export interface EditControllerOptions {
	/** Editing is off in embeds and while the file is read-only. */
	isEnabled: () => boolean;
	/** Text edits are recorded here so undo covers them alongside every other edit. */
	editor: DeckEditor;
	/**
	 * A modified DOM was discarded. Rebuild the element-to-model registries.
	 */
	onCancelled: () => void;
	/** Tab and Shift+Tab, once the pending text has been committed. */
	onListLevel: (delta: number, target: { shapeId: string; paragraph: number }) => void;
	/** Editing started or ended, so the selection can be drawn differently. */
	onModeChange?: (editing: boolean) => void;
	onInput?: () => void;
	/**
	 * The user asked to go back to holding the shape — Escape, or Cmd+Enter. The
	 * canvas takes the keyboard again here; leaving focus on the box that is
	 * about to be re-rendered would strand the arrow keys.
	 */
	onReturnToShape?: () => void;
}

/**
 * Click-to-edit for slide text.
 *
 * A text box becomes `contenteditable` in place, so the caret, selection and IME
 * all behave the way the platform expects — which matters a lot for Japanese
 * input, where a custom caret implementation would break composition.
 */
export class EditController {
	get box(): HTMLElement | null { return this.activeBox; }
	private activeBox: HTMLElement | null = null;
	private mutations: MutationObserver | null = null;
	private changed = false;
	private emptyLine: HTMLElement | null = null;
	private collapsedParagraphs: HTMLElement[] = [];
	private composing = false;
	private readonly caret = new CaretPainter();

	constructor(private readonly options: EditControllerOptions) {}

	get isEditing(): boolean {
		return this.activeBox !== null;
	}

	get hasInput(): boolean {
		return this.changed;
	}

	/** Wire up a freshly rendered slide element. */
	attach(slideEl: HTMLElement): void {
		slideEl.addEventListener("dblclick", this.onDoubleClick);
	}

	detach(slideEl: HTMLElement): void {
		slideEl.removeEventListener("dblclick", this.onDoubleClick);
	}

	private onDoubleClick = (event: MouseEvent): void => {
		if (!this.options.isEnabled()) return;
		const target = event.target;
		if (!isHtmlElement(target)) return;
		const box = target.closest<HTMLElement>('[data-editable="1"]') ??
			target.closest("td[data-cell-row]")?.querySelector<HTMLElement>('[data-editable="1"]');
		// Leave native word and paragraph selection alone in an open editor.
		if (!box || box === this.activeBox) return;
		event.preventDefault();
		event.stopPropagation();
		this.commit();
		this.begin(box, box.contains(target) ? event : null);
		if (!box.contains(target) && box.textContent) this.selectAllText(box, true);
	};

	beginAtPoint(box: HTMLElement, event: PointerEvent): void {
		if (!this.options.isEnabled() || this.activeBox || !box.isConnected) return;
		this.begin(box, event);
	}

	/**
	 * Start editing without a click, for Enter and F2. The caret goes to the end
	 * of the text, which is where someone pressing Enter to "start typing" means.
	 */
	beginAtEnd(box: HTMLElement): void {
		if (!this.options.isEnabled() || box === this.activeBox) return;
		this.commit();
		this.begin(box, null);
		if (box.textContent) this.selectAllText(box, true);
	}

	/**
	 * Start editing by typing over the shape, which replaces what was there.
	 *
	 * Selecting a shape and typing means "this shape says that now" — the same
	 * gesture as in PowerPoint, and the reason typing is not simply ignored while
	 * a shape rather than its text is selected.
	 */
	beginReplacing(box: HTMLElement, initial: string): void {
		if (!this.options.isEnabled() || box === this.activeBox) return;
		this.commit();
		this.begin(box, null);
		const para = box.querySelector<HTMLElement>(".pptx-para") ?? box.createDiv();
		const runs = para.querySelector<HTMLElement>(".pptx-runs") ?? para;
		const span = runs.querySelector<HTMLElement>("[data-run]:not(.pptx-math)") ?? runs.createSpan();
		box.replaceChildren(para);
		runs.replaceChildren(span);
		span.textContent = initial;
		this.selectAllText(span, true);
		this.onInput();
	}

	private selectAllText(box: HTMLElement, collapseToEnd: boolean): void {
		const selection = box.ownerDocument.getSelection();
		if (!selection) return;
		const range = box.ownerDocument.createRange();
		range.selectNodeContents(box);
		if (collapseToEnd) range.collapse(false);
		selection.removeAllRanges();
		selection.addRange(range);
	}

	private begin(box: HTMLElement, event: MouseEvent | null): void {
		this.activeBox = box;
		box.contentEditable = "true";
		box.spellcheck = false;
		box.addClass("is-editing");
		// Chromium copies attributes, but not WeakMap entries, when it splits a run.
		box.querySelectorAll(".pptx-para").forEach((para, index) => {
			for (const span of para.querySelectorAll<HTMLElement>("[data-run]")) span.dataset.paraIndex = String(index);
			if (para.instanceOf(HTMLElement) && parseFloat(para.style.lineHeight) === 0) {
				this.collapsedParagraphs.push(para);
				para.style.removeProperty("line-height");
			}
		});

		box.addEventListener("input", this.onInput);
		box.addEventListener("keydown", this.onKeyDown);
		box.addEventListener("focusout", this.onFocusOut);
		this.options.onModeChange?.(true);
		box.addEventListener("compositionstart", this.onCompositionStart);
		box.addEventListener("compositionend", this.onCompositionEnd);

		const empty = !box.textContent && !box.querySelector(".pptx-math");
		const line = box.querySelector<HTMLElement>(".pptx-runs") ?? box;
		if (empty) this.emptyLine = line.appendChild(box.ownerDocument.createElement("br"));
		// Equation insertion and other programmatic edits need not fire input.
		// Observe only content, after installing the temporary empty-line marker.
		this.mutations = new MutationObserver(this.onInput);
		this.mutations.observe(box, { childList: true, characterData: true, subtree: true });
		box.focus({ preventScroll: true });
		if (empty) box.ownerDocument.getSelection()?.collapse(line, 0);
		else if (event) this.placeCaret(event);
		this.caret.start(box);
	}

	private onInput = (): void => {
		if (this.changed) return;
		this.changed = true;
		this.mutations?.disconnect();
		this.options.onInput?.();
	};

	/** A click on cell padding may resolve outside its editable text. */
	private placeCaret(event: MouseEvent): void {
		const box = this.activeBox!;
		const doc = box.ownerDocument as Document & {
			caretPositionFromPoint?: (x: number, y: number) => BrowserCaretPosition | null;
		};
		const position = doc.caretPositionFromPoint?.(event.clientX, event.clientY);
		if (position && box.contains(position.offsetNode)) {
			doc.getSelection()?.collapse(position.offsetNode, position.offset);
		} else this.selectAllText(box, true);
	}

	private onCompositionStart = (): void => {
		this.composing = true;
	};

	private onCompositionEnd = (): void => {
		this.composing = false;
	};

	private onKeyDown = (event: KeyboardEvent): void => {
		if (event.isComposing || event.keyCode === 229) return;
		// Never let slide navigation or zoom shortcuts fire while typing.
		event.stopPropagation();
		if (this.composing) return;
		if (event.key === "Escape") {
			// PowerPoint's Escape leaves text editing and keeps the shape selected;
			// it does not throw the typing away, which is what a revert here would do.
			event.preventDefault();
			this.commit();
			this.options.onReturnToShape?.();
			return;
		}
		if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			this.commit();
			this.options.onReturnToShape?.();
			return;
		}
		if (event.key === "Tab") {
			event.preventDefault();
			const box = this.activeBox;
			if (!box) return;
			const paragraph = caretParagraphIndex(box);
			const shapeId = ownerShapeId(box);
			this.commit();
			if (paragraph !== null && shapeId !== null) {
				this.options.onListLevel(event.shiftKey ? -1 : 1, { shapeId, paragraph });
			}
		}
	};

	private onFocusOut = (event: FocusEvent): void => {
		const next = event.relatedTarget;
		if (this.activeBox?.closest(".pptx-view")?.querySelector(".pptx-equation[open]")) return;
		if (next instanceof Node && this.activeBox?.contains(next)) return;
		this.commit();
	};

	/** Write the active editor back to XML. Returns true if anything changed. */
	commit(): boolean {
		const box = this.activeBox;
		if (!box) return false;
		const changed = this.changed || !!this.mutations?.takeRecords().length;
		if (!changed) {
			this.emptyLine?.remove();
			for (const para of this.collapsedParagraphs) para.style.lineHeight = "0";
		}
		this.teardown(box);
		if (!changed) return false;
		// Only the DOM has changed so far. Snapshot the XML just before writing it.
		const part = textBodyRegistry.get(box)?.sourcePart;
		const before = part ? this.options.editor.capture([part]) : null;
		const result = commitTextBody(box);
		if (result.changed && result.part && before) {
			this.options.editor.recordApplied("Edit text", before, true);
		} else {
			this.options.onCancelled();
		}
		return result.changed;
	}

	/** Abandon the active edit, restoring what was on screen before it started. */
	cancel(): void {
		const box = this.activeBox;
		if (!box) return;
		this.teardown(box);
		this.options.onCancelled();
	}

	private teardown(box: HTMLElement): void {
		this.mutations?.disconnect();
		this.mutations = null;
		this.changed = false;
		this.emptyLine = null;
		this.collapsedParagraphs = [];
		this.caret.stop();
		box.contentEditable = "false";
		box.removeClass("is-editing");
		const selection = box.ownerDocument.getSelection();
		if (selection && box.contains(selection.anchorNode)) selection.removeAllRanges();
		box.removeEventListener("input", this.onInput);
		box.removeEventListener("keydown", this.onKeyDown);
		box.removeEventListener("focusout", this.onFocusOut);
		box.removeEventListener("compositionstart", this.onCompositionStart);
		box.removeEventListener("compositionend", this.onCompositionEnd);
		this.options.onModeChange?.(false);
		this.activeBox = null;
		this.composing = false;
	}
}

type BrowserCaretPosition = {
	offsetNode: Node;
	offset: number;
};

/** The id of the shape a text box belongs to, read from its p:cNvPr. */
function ownerShapeId(box: HTMLElement): string | null {
	const sp = textBodyRegistry.get(box)?.source?.parentNode;
	if (!sp?.instanceOf(Element)) return null;
	for (const node of Array.from(sp.getElementsByTagName("*"))) {
		if (node.localName === "cNvPr") return node.getAttribute("id");
	}
	return null;
}

function isHtmlElement(value: EventTarget | null): value is HTMLElement {
	return (value as Node | null)?.instanceOf(HTMLElement) === true;
}
