import { renderParagraph, textBodyRegistry } from "../render/renderSlide";
import { CaretPainter } from "./CaretPainter";
import { restoreTextRange, samePoint, saveTextRange, type TextPoint, type TextRange } from "./textSelection";
import type { DeckEditor } from "./DeckEditor";
import type { CommandContext } from "./commands";
import { insertTableRow } from "./tableCommands";
import { newSlide } from "./slideCommands";
import { applyParagraphPatch, type ParagraphPatch, type RunPatch } from "../ooxml/format";
import { child } from "../pptx/xml";
import type { TextBody } from "../pptx/types";
import { commitTextBody, hasPastedLink, insertRichText, moveParagraphs, replaceText, styleInsertion } from "./textEdit";
import { relsPathFor } from "../ooxml/rels";
import { fitSavedTextBox, textDrafts } from "./insertCommands";

export interface EditControllerOptions {
	/** Editing is off in embeds and while the file is read-only. */
	isEnabled: () => boolean;
	/** Text edits are recorded here so undo covers them alongside every other edit. */
	editor: DeckEditor;
	/**
	 * A modified DOM was discarded. Rebuild the element-to-model registries.
	 */
	onCancelled: () => void;
	context: () => CommandContext | null;
	boxOf: (shapeId: string) => HTMLElement | null;
	go: (index: number) => void;
	onSelection: () => void;
	/** Editing started or ended, so the selection can be drawn differently. */
	onModeChange?: (editing: boolean) => void;
	onInput?: () => void;
	/**
	 * Escape returns to the shape. The
	 * canvas takes the keyboard again here; leaving focus on the box that is
	 * about to be re-rendered would strand the arrow keys.
	 */
	onReturnToShape?: (edited?: boolean) => void;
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
	commandBox: HTMLElement | null = null;
	get formatBox(): HTMLElement | null { return this.commandBox ?? this.activeBox; }
	private typingAt?: TextPoint;
	private pendingPaste?: { undo: () => void; redo: () => void; undone: boolean };
	private readonly typingSteps: RunPatch[] = [];
	private typingIndex = 0;
	get typing(): RunPatch | undefined { return this.typingSteps[this.typingIndex - 1]; }
	get isComposing(): boolean { return this.composing; }
	private lastRange: TextRange | null = null;
	private activeBox: HTMLElement | null = null;
	private mutations: MutationObserver | null = null;
	private changed = false;
	private previews: [HTMLElement, Element][] = [];
	private emptyLines: HTMLElement[] = [];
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
		const body = textBodyRegistry.get(box);
		box.querySelectorAll(".pptx-para").forEach((para, index) => {
			const model = body?.paragraphs[index];
			if (body && model?.editingBullet) {
				const preview = renderParagraph({ ...model, bullet: model.editingBullet }, body);
				this.previews.push([preview, para]);
				para.replaceWith(preview);
				para = preview;
			}
			for (const span of para.querySelectorAll<HTMLElement>("[data-run]")) span.dataset.paraIndex = String(index);
			if (para.instanceOf(HTMLElement) && parseFloat(para.style.lineHeight) === 0) {
				this.collapsedParagraphs.push(para);
				para.style.removeProperty("line-height");
			}
		});

		box.ownerDocument.addEventListener("selectionchange", this.selectionChanged);
		box.addEventListener("input", this.input);
		box.addEventListener("beforeinput", this.beforeInput);
		box.addEventListener("focusout", this.onFocusOut);
		this.options.onModeChange?.(true);
		box.addEventListener("compositionstart", this.onCompositionStart);
		box.addEventListener("compositionend", this.onCompositionEnd);

		const empty = !box.querySelector(".pptx-runs")?.textContent && !box.querySelector(".pptx-math") && box.querySelectorAll(".pptx-para").length === 1;
		const line = box.querySelector<HTMLElement>(".pptx-runs") ?? box;
		for (const runs of box.querySelectorAll<HTMLElement>(".pptx-runs")) {
			if (!runs.textContent && !runs.querySelector(".pptx-math")) {
				this.emptyLines.push(runs.appendChild(box.ownerDocument.createElement("br")));
				// Chromium types beside the empty run, where the app's own font and colour would show.
				const style = runs.querySelector<HTMLElement>("[data-run]")?.style;
				if (style) runs.setCssStyles({
					color: style.color, fontFamily: style.fontFamily, fontSize: style.fontSize,
					fontWeight: style.fontWeight, fontStyle: style.fontStyle,
				});
			}
		}
		// Equation insertion and other programmatic edits need not fire input.
		// Observe only content, after installing the temporary empty-line marker.
		this.mutations = new MutationObserver(this.onInput);
		this.mutations.observe(box, { childList: true, characterData: true, subtree: true });
		box.focus({ preventScroll: true });
		if (empty) box.ownerDocument.getSelection()?.collapse(line, 0);
		else if (event) this.placeCaret(event);
		this.caret.start(box);
		this.lastRange = saveTextRange(box);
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
		this.finishTyping();
	};

	handleKey(event: KeyboardEvent): void {
		if (this.composing || event.isComposing || event.keyCode === 229) return;
		// Never let slide navigation or zoom shortcuts fire while typing.
		event.stopPropagation();
		if (event.key === "Escape") {
			// PowerPoint's Escape leaves text editing and keeps the shape selected;
			// it does not throw the typing away, which is what a revert here would do.
			event.preventDefault();
			const edited = this.hasInput;
			this.commit();
			this.options.onReturnToShape?.(edited);
			return;
		}
		this.handleTextKey(event);
	}

	savedRange(): TextRange | null {
		return this.activeBox ? saveTextRange(this.activeBox) ?? this.lastRange : null;
	}

	setTyping(patch: RunPatch, at: TextPoint): void {
		if (this.typingAt && !samePoint(this.typingAt, at)) this.clearTyping();
		this.typingSteps.length = this.typingIndex;
		this.typingSteps.push(patch.clear ? patch : { ...this.typing, ...patch });
		this.typingIndex++;
		this.typingAt = at;
	}

	private clearTyping(): void {
		this.typingSteps.length = this.typingIndex = 0;
		this.typingAt = undefined;
	}

	private selectionChanged = (): void => {
		const range = this.activeBox && saveTextRange(this.activeBox);
		if (!range || this.composing) return;
		if (this.typingAt && (!samePoint(this.typingAt, range[0]) || !samePoint(range[0], range[1]))) this.clearTyping();
		this.lastRange = range;
		this.options.onSelection();
	};

	private beforeInput = (event: InputEvent): void => {
		if (this.composing || event.isComposing) return;
		if (this.typingAt) {
			const range = this.savedRange();
			if (!range || !samePoint(this.typingAt, range[0]) || !samePoint(...range)) this.clearTyping();
		}
		if (event.inputType === "historyUndo" || event.inputType === "historyRedo") {
			event.preventDefault();
			this.history(event.inputType === "historyUndo" ? "undo" : "redo");
		} else if (!event.inputType.startsWith("insert")) this.clearTyping();
	};

	private input = (event: Event): void => {
		this.pendingPaste = undefined;
		this.onInput();
		if (this.composing || (event as InputEvent).isComposing) return;
		this.finishTyping();
		if ((event as InputEvent).data?.endsWith(" ")) this.autoList();
	};

	private finishTyping(): void {
		const box = this.activeBox;
		const range = box && saveTextRange(box);
		if (!box || !range || !this.typing || !this.typingAt || samePoint(this.typingAt, range[0])) return;
		if (styleInsertion(box, this.typingAt, range[0], this.typing)) this.clearTyping();
	}

	/** Until commit, a paste and its option changes share one undo step in the active box. */
	pasteRich(paragraphs: Parameters<typeof insertRichText>[1]) {
		const box = this.activeBox;
		const ctx = this.options.context();
		const range = this.savedRange();
		if (!box || !ctx?.policy.edit || !range || this.composing) return;
		const before = Array.from(box.childNodes);
		const changed = this.changed;
		const linked = hasPastedLink.has(box);
		const replace = insertRichText(box, paragraphs, ctx.pkg);
		if (!replace) return;
		this.clearTyping();
		this.onInput();
		let mode: Parameters<typeof replace>[0] = "destination";
		this.pendingPaste = {
			undone: false,
			undo: () => {
				box.replaceChildren(...before);
				if (linked) hasPastedLink.add(box);
				else hasPastedLink.delete(box);
				restoreTextRange(box, range);
				this.changed = changed;
				if (!changed) this.mutations?.observe(box, { childList: true, characterData: true, subtree: true });
			},
			redo: () => { replace(mode); this.onInput(); },
		};
		return (next: typeof mode) => { mode = next; replace(mode); };
	}

	get canUndo(): boolean { return this.changed || !!this.typing; }
	get canRedo(): boolean { return !!this.pendingPaste?.undone || this.typingIndex < this.typingSteps.length || (!this.typing && !this.changed && this.options.editor.canRedo); }

	history(direction: "undo" | "redo"): boolean {
		const box = this.activeBox;
		if (!box) return false;
		if (this.composing || !this.options.isEnabled()) return true;
		if (direction === "undo" ? this.typingIndex > 0 : this.typingIndex < this.typingSteps.length) {
			this.typingIndex += direction === "undo" ? -1 : 1;
			this.options.onModeChange?.(true);
			return true;
		}
		if (this.pendingPaste && this.pendingPaste.undone === (direction === "redo")) {
			this.pendingPaste[direction]();
			this.pendingPaste.undone = direction === "undo";
			this.options.onModeChange?.(true);
			return true;
		}
		if (direction === "redo" && !this.canRedo) return true;
		const range = this.savedRange();
		const id = ownerShapeId(box);
		const slide = this.options.context()?.slide.partPath;
		this.commit();
		this.options.editor[direction]();
		if (id && range && slide === this.options.context()?.slide.partPath) this.resume(id, range);
		return true;
	}

	private resume(id: string, range?: TextRange): void {
		const box = this.options.boxOf(id);
		if (!box) return this.options.onReturnToShape?.();
		this.beginAtEnd(box);
		if (range) restoreTextRange(box, range);
		else this.selectAllText(box, false);
		this.lastRange = saveTextRange(box);
	}

	/** A commit may replace the slide. Resolve the same box before touching its XML. */
	private editParagraphs(label: string, edit: (body: TextBody, range: TextRange) => TextRange | null): void {
		const id = this.activeBox && ownerShapeId(this.activeBox);
		const range = this.savedRange();
		if (!id || !range || !this.options.isEnabled()) return;
		this.commit();
		const box = this.options.boxOf(id);
		const body = box && textBodyRegistry.get(box);
		if (!body?.source) return;
		let next = range;
		this.options.editor.transact(label, [body.sourcePart], () => {
			const result = edit(body, range);
			if (!result) return false;
			next = result;
			return true;
		});
		this.resume(id, next);
	}

	private paragraph(patch: ParagraphPatch): void {
		this.editParagraphs("단락 서식", (body, range) => {
			for (let i = range[0].paragraph; i <= range[1].paragraph; i++) {
				const source = body.paragraphs[i]?.source;
				if (source) applyParagraphPatch(source, patch);
			}
			return range;
		});
	}

	private insert(kind: "paragraph" | "break" | "tab"): void {
		this.editParagraphs("텍스트 입력", (body, range) => {
			const point = replaceText(body, range, kind);
			return [point, point];
		});
	}

	private autoList(): void {
		const range = this.savedRange();
		if (!range || !samePoint(...range) || range[0].offset > 3) return;
		const para = this.activeBox?.querySelectorAll(".pptx-para")[range[0].paragraph];
		const text = para?.querySelector(".pptx-runs")?.textContent?.slice(0, range[0].offset);
		if (!text || !/^(?:[*\->]|1[.)]|a\.)[ \u00a0]$/.test(text)) return;
		const patch: ParagraphPatch = text.length === 2
			? { bullet: "char", bulletChar: text[0] === "*" ? "•" : text[0] === ">" ? "➢" : "–" }
			: { bullet: "number", numberType: text[0] === "a" ? "alphaLcPeriod" : text[1] === ")" ? "arabicParenR" : "arabicPeriod" };
		this.editParagraphs("자동 목록", (body, [end]) => {
			const start = { ...end, offset: 0 };
			replaceText(body, [start, end], "");
			applyParagraphPatch(body.paragraphs[start.paragraph].source!, patch);
			return [start, start];
		});
	}

	private handleTextKey(event: KeyboardEvent): void {
		const box = this.activeBox;
		if (!box || !this.options.isEnabled()) return;
		const { key, shiftKey, altKey } = event;
		const mod = event.metaKey || event.ctrlKey;
		const cell = box.closest<HTMLTableCellElement>("td[data-cell-row]");
		if (mod && key === "Enter") {
			event.preventDefault();
			this.nextPlaceholder();
			return;
		}
		if (altKey && shiftKey && !mod && key.startsWith("Arrow")) {
			event.preventDefault();
			const delta = key === "ArrowUp" || key === "ArrowLeft" ? -1 : 1;
			if (key === "ArrowLeft" || key === "ArrowRight") this.paragraph({ levelDelta: delta });
			else this.editParagraphs("단락 이동", (body, range) => {
				if (!moveParagraphs(body, range, delta)) return null;
				const move = (p: TextPoint) => ({ ...p, paragraph: p.paragraph + delta });
				return [move(range[0]), move(range[1])];
			});
			return;
		}
		if (altKey) return;
		if (!mod && (key === "Home" || key === "End")) {
			// Chromium can treat both edges of an uneditable formula as the
			// beginning of the line. Use the actual run boundary, never a spacer
			// character that could be committed to the presentation.
			const selection = box.ownerDocument.getSelection();
			const node = selection?.focusNode;
			const runs = (node?.instanceOf(Element) ? node : node?.parentElement)?.closest(".pptx-runs");
			const last = key === "End";
			const edge = last ? runs?.lastChild : runs?.firstChild;
			if (selection && runs && box.contains(runs) && edge?.instanceOf(HTMLElement) && edge.classList.contains("pptx-math")) {
				const range = box.ownerDocument.createRange();
				range.selectNodeContents(runs);
				const math = edge.getBoundingClientRect();
				if (Array.from(range.getClientRects()).every(r => r.bottom > math.top && r.top < math.bottom)) {
					event.preventDefault();
					const offset = last ? runs.childNodes.length : 0;
					if (shiftKey) selection.extend(runs, offset);
					else selection.collapse(runs, offset);
					return;
				}
			}
		}
		if (cell && !mod && !shiftKey && (key === "ArrowUp" || key === "ArrowDown")) {
			const delta = key === "ArrowUp" ? -1 : 1;
			if (this.atEdge(box, delta) && this.moveCell(cell, delta, true)) event.preventDefault();
			return;
		}
		if (key !== "Tab" && key !== "Enter" && key !== "Backspace") return;
		const range = this.savedRange();
		if (!range) return;
		const [point, end] = range;
		if (key === "Tab") {
			event.preventDefault();
			if (cell && !mod) this.moveCell(cell, shiftKey ? -1 : 1, false);
			else if (!mod && (point.offset === 0 || point.paragraph !== end.paragraph)) this.paragraph({ levelDelta: shiftKey ? -1 : 1 });
			else this.insert("tab");
			return;
		}
		const para = textBodyRegistry.get(box)?.paragraphs[point.paragraph];
		const props = child(para?.source ?? null, "pPr");
		const list = para?.bullet || para?.editingBullet || child(props, "buChar") || child(props, "buAutoNum");
		if (list && !mod && !shiftKey && samePoint(point, end) && point.offset === 0 &&
			(key === "Backspace" || !box.querySelectorAll(".pptx-runs")[point.paragraph]?.textContent)) {
			event.preventDefault();
			this.paragraph({ bullet: "none" });
		} else if (key === "Enter") {
			event.preventDefault();
			this.insert(shiftKey ? "break" : "paragraph");
		}
	}

	private atEdge(box: HTMLElement, delta: number): boolean {
		const selection = box.ownerDocument.getSelection();
		if (!selection?.rangeCount) return false;
		const selected = selection.getRangeAt(0).cloneRange();
		selected.collapse(delta < 0);
		const current = selected.getBoundingClientRect();
		if (!current.height) return true;
		const range = box.ownerDocument.createRange();
		for (const runs of box.querySelectorAll(".pptx-runs")) {
			range.selectNodeContents(runs);
			for (const rect of range.getClientRects()) {
				if (rect.height && (delta < 0 ? rect.bottom <= current.top : rect.top >= current.bottom)) return false;
			}
		}
		return true;
	}

	private moveCell(cell: HTMLTableCellElement, delta: number, vertical: boolean): boolean {
		const table = cell.closest("table");
		const id = this.activeBox && ownerShapeId(this.activeBox);
		if (!table || !id) return false;
		const cells = Array.from(table.querySelectorAll<HTMLTableCellElement>("td[data-cell-row]"));
		const row = Number(cell.dataset.cellRow), col = Number(cell.dataset.cellCol);
		const r = delta < 0 ? row - 1 : row + cell.rowSpan;
		const next = vertical ? cells.find(td => {
			const y = Number(td.dataset.cellRow), x = Number(td.dataset.cellCol);
			return y <= r && y + td.rowSpan > r && x <= col && x + td.colSpan > col;
		}) : cells[cells.indexOf(cell) + delta];
		if (!next && (vertical || delta < 0)) return false;
		const count = table.rows.length;
		this.commit();
		const ctx = this.options.context();
		const sel = ctx?.tableSelection;
		if (!ctx?.policy.edit || !sel) return false;
		if (!next) {
			sel.select(id, count - 1, 0, false);
			if (!insertTableRow(ctx, sel, "below")) return false;
		}
		sel.select(id, next ? Number(next.dataset.cellRow) : count, next ? Number(next.dataset.cellCol) : 0, false);
		this.resume(id);
		return true;
	}

	private nextPlaceholder(): void {
		const id = this.activeBox && ownerShapeId(this.activeBox);
		this.commit();
		let ctx = this.options.context();
		if (!ctx?.policy.edit) return;
		const placeholders = (ctx: CommandContext) => ctx.slide.shapes.slice(ctx.slide.templateShapes)
			.filter(s => s.kind === "shape" && s.text?.source && s.placeholder && ["title", "ctrTitle", "subTitle", "body", "obj"].includes(s.placeholder));
		const fields = placeholders(ctx);
		let next = fields[fields.findIndex(s => s.id === id) + 1];
		if (!next && fields.length) {
			const index = newSlide(ctx);
			if (index < 0) return;
			this.options.go(index);
			ctx = this.options.context();
			if (!ctx) return;
			next = placeholders(ctx)[0];
		}
		if (!next) return this.options.onReturnToShape?.();
		ctx.selection.set(ctx.slide.index - 1, [next.id]);
		this.resume(next.id);
	}

	private onFocusOut = (event: FocusEvent): void => {
		const next = event.relatedTarget;
		if (this.activeBox?.closest(".pptx-view")?.querySelector(".pptx-equation[open]")) return;
		if (next instanceof Element && next.closest(".pptx-ribbon-select, .pptx-color-popup")) {
			this.lastRange = this.savedRange();
			return;
		}
		if (next instanceof Node && this.activeBox?.contains(next)) return;
		this.commit();
	};

	/** Write the active editor back to XML. Returns true if anything changed. */
	commit(keepTyping = false): boolean {
		const box = this.activeBox;
		if (!box) return false;
		if (this.typing && this.changed) this.finishTyping();
		if (!keepTyping) this.clearTyping();
		const changed = this.changed || !!this.mutations?.takeRecords().length;
		if (!changed) {
			for (const line of this.emptyLines) line.remove();
			for (const [preview, original] of this.previews) preview.replaceWith(original);
			for (const para of this.collapsedParagraphs) para.style.lineHeight = "0";
		}
		this.teardown(box);
		const draft = textDrafts.get(box);
		if (draft) {
			const saved = draft();
			if (!saved && changed) this.options.onCancelled();
			return saved;
		}
		if (!changed) return false;
		// Only the DOM has changed so far. Snapshot the XML just before writing it.
		const part = textBodyRegistry.get(box)?.sourcePart;
		const before = part ? this.options.editor.capture(hasPastedLink.has(box) ? [part, relsPathFor(part)] : [part]) : null;
		const result = commitTextBody(box);
		if (result.changed && result.part && before) {
			fitSavedTextBox(box, true);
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
		this.clearTyping();
		this.teardown(box);
		this.options.onCancelled();
	}

	private teardown(box: HTMLElement): void {
		this.pendingPaste = undefined;
		this.mutations?.disconnect();
		this.mutations = null;
		this.changed = false;
		this.emptyLines = [];
		this.previews = [];
		this.collapsedParagraphs = [];
		this.caret.stop();
		// Disabling contenteditable fires focusout synchronously in Chromium.
		box.removeEventListener("focusout", this.onFocusOut);
		box.contentEditable = "false";
		box.removeClass("is-editing");
		const selection = box.ownerDocument.getSelection();
		if (selection && box.contains(selection.anchorNode)) selection.removeAllRanges();
		box.ownerDocument.removeEventListener("selectionchange", this.selectionChanged);
		box.removeEventListener("input", this.input);
		box.removeEventListener("beforeinput", this.beforeInput);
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

function ownerShapeId(box: HTMLElement): string | undefined {
	return box.closest<HTMLElement>("[data-shape-id]")?.dataset.shapeId;
}

function isHtmlElement(value: EventTarget | null): value is HTMLElement {
	return (value as Node | null)?.instanceOf(HTMLElement) === true;
}
