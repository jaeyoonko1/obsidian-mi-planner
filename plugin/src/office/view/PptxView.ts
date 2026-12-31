import { watchStatusInset } from "../../util/statusInset";
import { command, showOwnedMenu } from '../../ui/menu';
import { miNotice } from '../../ui/notice';
import { inOwnerWindow } from '../../util/keyScope';
import { readClipboard, sameBytes, type PasteData } from "../clipboard/system";
import { paste, pictureOf, type PasteMode } from "../clipboard/paste";
import { SLIDES_FORMAT } from "../clipboard";
import { openEquation } from "../ui/equation";
import { runRegistry } from "../render/renderSlide";
import { FileView, Scope, Menu, type TFile, type WorkspaceLeaf } from "obsidian";
import { loadDeck, createPresentation, exportOffice, imageBytes, type LoadedDeck } from "../source/documents";
import { createUnique, BrokenDocument, ProtectedDocument, UnknownDocument } from "../source";
import {
	applyParagraphFormat, applyTextFormat, clearCopiedFormat, clearTextFormat, copyFormatting,
	hasCopiedFormat, hyperlinkState, pasteFormatting, setHyperlink, textState,
	rotateBy, alignParagraph, stepFontSize, toggleScript,
} from "../edit/formatCommands";
import { parseSlideRef, resolveSlideRef } from "./slideRef";
import { relsPathFor } from "../ooxml/rels";
import { DEFAULT_SETTINGS } from "../settings";
import { formatLength } from "../ui/length";
import type { Deck } from "../pptx/types";
import { DeckEditor } from "../edit/DeckEditor";
import { EditController } from "../edit/EditController";
import { Selection } from "../edit/Selection";
import { CropController } from "../edit/CropController";
import { GuideController } from "../edit/GuideController";
import { ShapeEditor } from "../edit/ShapeEditor";
import {
	type CommandContext,
	changeCase, clearClipboard, pptShortcut, saveAsPath, toggleSlideHidden,
	copySelection,
	cutSelection,
	deleteSelection,
	duplicateSelection,
	groupSelection,
	reorderSelection,
	selectedCells,
	selectedShapes,
	isGroup,
	ungroupSelection,
	writeCellText,
} from "../edit/commands";
import { currentTextSelection, restoreTextRange } from "../edit/textSelection";
import { insertPicture, insertTable, replacePicture } from "../edit/insertCommands";
import {
	TableSelection, deleteTableColumns, deleteTableRows, insertTableColumn, insertTableRow,
	mergeTableCells, splitTableCells,
} from "../edit/tableCommands";
import {
	applyLayout,
	setSpeakerNotes,
	canDeleteSlide,
	deleteCurrentSlide,
	duplicateCurrentSlide,
	listLayouts,
	moveCurrentSlide,
	newSlide,
	reorderSlide,
} from "../edit/slideCommands";
import { rebuildDeck, rebuildSlideAt } from "../pptx/parse";
import { DeckViewer } from "../render/DeckViewer";
import { Presenter } from "../render/Presenter";
import { ContextToolbar } from "../ui/ContextToolbar";
import { Ribbon } from "../ui/Ribbon";
import { InspectorPane } from "../ui/InspectorPane";
import { PaneSplitter } from "../ui/PaneSplitter";
import { SelectionPane } from "../ui/SelectionPane";
import {
	FindReplaceModal,
	ImagePickerModal,
	LayoutPickerModal,
	PromptModal,
	TableSizeModal,
	imageDimensions,
} from "../ui/modals";
import { type RibbonHost, buildTabs } from "../ui/tabs";
import { t } from "../i18n";
import { chooseImage, clipboardImageName } from "../edit/clipboardImage";
import { findMatches, replaceAll } from "../edit/findReplace";
import { slideEmbedLink } from "./slideRef";

export const VIEW_TYPE_PPTX = "mi-office-pptx";

const pasteModes: [PasteMode, string][] = [
	["source", "원본 서식 유지"], ["destination", "대상 테마 사용"], ["picture", "그림"], ["text", "텍스트만"],
];

/** Parts that say nothing about the model's structure, whatever else changed. */
const NEUTRAL = ["ppt/media/", "[Content_Types].xml", "ppt/viewProps.xml"];

/** A presentation, master or layout edit invalidates the whole model. */
function affectedSlides(deck: Deck, parts: string[]): Set<number> | null {
	const indexes = new Set<number>();
	for (const part of parts) {
		if (NEUTRAL.some((prefix) => part.startsWith(prefix))) continue;
		const index = deck.slides.findIndex(
			(slide) => part === slide.partPath || part === relsPathFor(slide.partPath),
		);
		if (index === -1) return null;
		indexes.add(index);
	}
	return indexes;
}

/** The full-tab deck editor: ribbon, slide canvas, selection, save. */
export class PptxView extends FileView {
	private viewer: DeckViewer | null = null;
	private ribbon: Ribbon | null = null;
	private editController: EditController | null = null;
	private shapeEditor: ShapeEditor | null = null;
	private guides: GuideController | null = null;
	private crop: CropController | null = null;
	private showRulers = false;
	private showSelectionPane = false;
	private selectionPane: SelectionPane | null = null;
	private inspectorPane: InspectorPane | null = null;
	private sideSplitter: PaneSplitter | null = null;
	private contextToolbar: ContextToolbar | null = null;
	private uiFrame = 0;
	private deckEditor: DeckEditor | null = null;
	private readonly selection = new Selection();
	private readonly tableSelection = new TableSelection();
	private activeSlideEl: HTMLElement | null = null;
	private loaded: LoadedDeck | null = null;
	private presenter: Presenter | null = null;
	private generation = 0;
	private unwatchStatus?: () => void;
	private saving: Promise<boolean> | null = null;
	private saveRequested = false;
	private closing: Promise<void> | null = null;
	private savedPosition?: symbol;
	private idle = 0;
	private readonly settings = { ...DEFAULT_SETTINGS };
	private showThumbnails = true;

	constructor(leaf: WorkspaceLeaf, private readonly workspaceKey?: (event: KeyboardEvent) => boolean) {
		super(leaf);
		// The host resolves hotkeys before DOM capture. Match physical codes in both paths.
		this.scope = new Scope(this.app.scope);
		this.scope.register(null, null, event => {
			if (this.onKeyDown(event)) return false;
		});
		this.selection.onChange(() => {
			this.tableSelection.retain(this.selection.ids);
			this.scheduleUi();
		});
		this.tableSelection.onChange(() => {
			this.tableSelection.paint(this.activeSlideEl);
			this.scheduleUi();
		});
	}

	getViewType(): string {
		return VIEW_TYPE_PPTX;
	}

	getIcon(): string {
		return "presentation";
	}

	getDisplayText(): string {
		return this.file?.basename ?? t("view.title");
	}

	canAcceptExtension(extension: string): boolean {
		return /^(pptx|potx)$/i.test(extension);
	}

	async onLoadFile(file: TFile): Promise<void> {
		performance.mark("mi-office:open-start");
		if (this.loaded || this.closing) await this.closeDeck();
		else this.teardown();
		if (this.loaded) throw new Error("이전 문서를 저장하지 못했어요. 권한을 확인한 뒤 다시 여세요.");
		const generation = ++this.generation;
		this.contentEl.empty();
		this.contentEl.addClass("pptx-view", "mi-office");
		this.showThumbnails = this.settings.showThumbnails;
		const loading = window.setTimeout(() => {
			if (generation === this.generation && !this.loaded)
				this.contentEl.createDiv({ cls: "pptx-message", text: t("view.loading") });
		}, 150);
		try {
			if (file.extension.toLowerCase() === "potx") {
				const copy = await createPresentation(this.app, file);
				if (generation === this.generation) window.setTimeout(() => {
					if (generation === this.generation) void this.leaf.openFile(copy);
				}, 0);
				return;
			}
			const loaded = await loadDeck(this.app, file, true);
			if (generation !== this.generation) { loaded.pkg.dispose(); return; }
			this.contentEl.empty();
			this.loaded = loaded;
			this.contentEl.toggleClass("mi-office-no-copy", !loaded.policy.copy);
			this.contentEl.addEventListener("contextmenu", this.preventMediaMenu, true);
			this.contentEl.addEventListener("keydown", this.onKeyDown, true);
			this.contentEl.addEventListener("dblclick", this.onContentDoubleClick, true);
			this.contentEl.addEventListener("paste", this.onPaste, true);
			for (const type of ["copy", "cut", "dragstart"]) this.contentEl.addEventListener(type, this.preventCopy, true);
			const warm = (deadline: IdleDeadline) => {
				if (this.loaded !== loaded) return;
				while (next < loaded.deck.slides.length && deadline.timeRemaining() > 3) {
					void loaded.deck.slides[next++].shapes;
				}
				if (next < loaded.deck.slides.length) this.idle = window.requestIdleCallback(warm);
			};
			let next = 1;
			const domStart = performance.now();
			// ResizeObserver runs after layout, before paint. The next frame sees
			// the fitted slide already painted, with the chrome's space reserved.
			const afterLayout = () => {
				const frameStart = performance.now();
				performance.measure("mi-office:layout", {start: domEnd, end: frameStart});
				window.requestAnimationFrame(() => {
					if (this.loaded !== loaded) return;
					performance.mark("mi-office:first-slide");
					performance.measure("mi-office:next-frame", {start: frameStart});
					if (this.leaf === this.app.workspace?.activeLeaf && document.activeElement === document.body)
						this.viewer?.focus();
					const start = performance.now();
					if (loaded.policy.edit) this.buildRibbon();
					performance.measure("mi-office:ribbon", {start});
					this.viewer?.mountChrome();
					if (loaded.policy.edit) this.buildPanes();
					this.guides?.reload();
					this.idle = window.requestIdleCallback(warm);
				});
			};
			if (loaded.policy.edit) this.build(afterLayout);
			else this.buildReader(loaded, afterLayout);
			const domEnd = performance.now();
			performance.measure("mi-office:slide-dom", {start: domStart, end: domEnd});
		} catch (error) {
			if (generation !== this.generation) return;
			this.teardown();
			this.contentEl.empty();
			const box = this.contentEl.createDiv({ cls: "pptx-message pptx-error" });
			box.createDiv({ cls: "pptx-error-title", text: error instanceof ProtectedDocument ? "보호된 문서" : t("view.openFailed") });
			box.createDiv({ text: error instanceof ProtectedDocument ?
				"승인된 문서 소스와 열람 권한을 확인하세요." : error instanceof BrokenDocument || error instanceof UnknownDocument ? error.message : "파일 형식과 읽기 권한을 확인하고 다시 여세요." });
		} finally {
			window.clearTimeout(loading);
		}
	}

	goToSlide(ref: string): void {
		if (!this.loaded) return;
		const number = resolveSlideRef(this.loaded.deck, parseSlideRef(ref));
		if (number === null || (number && number > this.loaded.deck.slides.length)) {
			miNotice("슬라이드가 없어요. 링크를 확인하세요.");
		} else if (number) this.viewer?.go(number - 1);
	}

	private preventMediaMenu = (event: MouseEvent) => {
		const box = this.editController?.box;
		if (box && (box.closest("[data-cell-row]") ?? box).contains(event.target as Node)) {
			event.preventDefault();
			event.stopPropagation();
			this.showContextMenu(event);
			return;
		}
		if ((!this.loaded?.policy.copy || !this.loaded.policy.export) && (event.target as Element).closest("img,canvas")) {
			event.preventDefault();
		}
	};

	private preventCopy = (event: Event) => {
		if (!this.loaded?.policy.copy || (event.type === "cut" && !this.loaded.policy.edit)) {
			miNotice("문서 권한으로 복사하거나 잘라낼 수 없어요.");
			event.preventDefault();
			event.stopImmediatePropagation();
		}
	};

	private buildReader(loaded: LoadedDeck, onFirstLayout: () => void): void {
		this.unwatchStatus = watchStatusInset(this.contentEl);
		const bar = this.contentEl.createDiv({ cls: "pptx-toolbar" });
		bar.createSpan({ text: "읽기 전용" });
		bar.createEl("button", { text: "찾기" }).onclick = () => this.openFindReplace();
		if (loaded.policy.export) {
			bar.createEl("button", { text: "PNG" }).onclick = () => void this.exportCurrentSlide();
			bar.createEl("button", { text: "PDF" }).onclick = () => void exportOffice(this.app, loaded);
		}
		this.viewer = new DeckViewer(this.contentEl, {
			deck: loaded.deck, pkg: loaded.pkg, onFirstLayout, compact: false, chrome: "status",
			showThumbnails: true, showNotes: false, fitMode: "page",
			onPresent: (index) => this.present(index),
		});
	}

	onUnloadFile(_file: TFile): Promise<void> {
		return this.closeDeck();
	}

	onunload(): void {
		void this.closeDeck().catch(() => { /* The registered quit task can retry. */ });
	}

	// --------------------------------------------------------------- build

	private build(onFirstLayout: () => void): void {
		const loaded = this.loaded;
		if (!loaded) return;

		this.unwatchStatus = watchStatusInset(this.contentEl);
		this.deckEditor = new DeckEditor(loaded.pkg, {
			onChanged: (rebuild, parts) => this.afterEdit(rebuild, parts),
		});
		this.savedPosition = this.deckEditor.history.position;

		this.editController = new EditController({
			isEnabled: () => loaded.policy.edit,
			editor: this.deckEditor,
			context: () => this.context(),
			boxOf: id => this.editableBoxOf(id),
			go: index => this.viewer?.go(index),
			onSelection: () => this.ribbon?.updateText(),
			onInput: () => {
				this.viewer?.setDirty(true);
				this.scheduleUi();
			},
			onCancelled: () => {
				this.viewer?.setDirty(this.hasUnsavedChanges);
				this.publishStatus();
				this.viewer?.invalidate();
			},
			onReturnToShape: edited => {
				this.viewer?.focus();
				if (edited !== undefined) {
					this.editHint = edited ? "편집 종료 · Ctrl+Z로 되돌리기" : "편집 종료";
					this.scheduleUi();
				}
			},
			onModeChange: (editing) => {
				if (editing) this.viewer?.setDirty(this.hasUnsavedChanges || !!this.editController?.hasInput);
				this.shapeEditor?.setEditing(editing);
				this.scheduleUi();
			},
		});

		this.guides = new GuideController({
			pkg: loaded.pkg,
			editor: this.deckEditor,
			getScale: () => this.viewer?.currentScale() ?? 1,
			getSlideSize: () => ({ width: loaded.deck.width, height: loaded.deck.height }),
			isEnabled: () => !this.editController?.isEditing,
		});

		this.crop = new CropController({
			getContext: () => this.context(),
			getScale: () => this.viewer?.currentScale() ?? 1,
			onChanged: () => this.scheduleUi(),
		});

		this.shapeEditor = new ShapeEditor({
			selection: this.selection,
			editor: this.deckEditor,
			// Dragging is off while a text box is open, so a stray drag inside the
			// caret's box cannot move the shape out from under the editor.
			isEnabled: () => !this.editController?.isEditing,
			getScale: () => this.viewer?.currentScale() ?? 1,
			getContext: () => this.context(),
			onContextMenu: (event) => this.showContextMenu(event),
			onEditText: (shapeId) => this.editTextOf(shapeId),
			onTextClick: (box, event) => {
				if (this.loaded?.policy.edit && !this.crop?.active) this.editController?.beginAtPoint(box, event);
			},
			onTypeText: (shapeId, text) => this.replaceTextOf(shapeId, text),
			// The border, the handles and the other shapes all belong to the box
			// rather than to its text, so a press on one ends the text edit first.
			onLeaveText: () => {
				this.editController?.commit();
				this.viewer?.focus();
			},
			onCellPointerDown: (shape, row, column, additive) =>
				this.tableSelection.select(shape.id, row, column, additive),
			extraGuides: () => this.guides?.snapTargets() ?? { xs: [], ys: [] },
			// Cropping owns the pointer while it is on, then guides, then shapes.
			claimPointer: (event) =>
				(this.crop?.tryGrab(event) ?? false) || (this.guides?.tryGrab(event) ?? false),
		});

		this.contextToolbar = new ContextToolbar({
			host: this.contentEl,
			getContext: () => this.context(),
			selection: this.selection,
			tableSelection: this.tableSelection,
			run: (fn) => this.run(fn),
			getSlideEl: () => this.activeSlideEl,
			getViewportEl: () => this.viewer?.stageElement ?? null,
			getScale: () => this.viewer?.currentScale() ?? 1,
			isEditing: () => this.editController?.isEditing ?? false,
			rememberTextRange: () => this.rememberTextRange(),
			canCrop: () => this.crop?.canCrop() ?? false,
			cropActive: () => this.crop?.active ?? false,
			toggleCrop: () => this.crop?.toggle(),
		});

		const slot = this.contentEl.createDiv({ cls: "pptx-ribbon-slot" });
		slot.toggleClass("is-collapsed", this.settings.ribbonCollapsed);
		this.createViewer(1, onFirstLayout);
	}

	private buildRibbon(): void {
		const tabs = buildTabs(this.ribbonHost());
		const shapes = tabs.find(tab => tab.id === "insert")?.groups.flatMap(group => group.items)
			.find(item => item.kind === "menu" && item.icon === "shapes");
		if (shapes?.kind === "menu") {
			const build = shapes.build;
			shapes.build = menu => {
				build(menu);
				for (const [style, label] of [["arrow", "직선 화살표"], ["elbow", "꺾은선 연결선"]] as const) {
					menu.addItem(item => item.setTitle(label).onClick(() => this.run(ctx => ctx.beginDraw?.({kind:"line", style}))));
				}
			};
		}
		this.ribbon = new Ribbon(this.contentEl, tabs, {
			collapsed: this.settings.ribbonCollapsed,
			initialTab: this.settings.ribbonTab,
			onStateChange: ({ collapsed, tab }) => {
				if (
					this.settings.ribbonCollapsed === collapsed &&
					this.settings.ribbonTab === tab
				) {
					return;
				}
				this.settings.ribbonCollapsed = collapsed;
				this.settings.ribbonTab = tab;
			},
		});
		this.contentEl.querySelector(".pptx-ribbon-slot")?.remove();
	}

	private createViewer(slideNumber: number, onFirstLayout?: () => void): void {
		const loaded = this.loaded;
		if (!loaded) return;
		const settings = this.settings;
		this.viewer = new DeckViewer(this.contentEl, {
			onFirstLayout,
			deck: loaded.deck,
			pkg: loaded.pkg,
			compact: false,
			chrome: "status",
			showThumbnails: this.showThumbnails,
			showNotes: settings.showNotes,
			onNotesInput: () => { this.viewer?.setDirty(true); this.scheduleUi(); },
			onNotesCommit: text => {
				const ctx = this.context();
				return !!ctx && setSpeakerNotes(ctx,text);
			},
			fitMode: settings.fitMode,
			editor: this.editController ?? undefined,
			shapeEditor: this.shapeEditor ?? undefined,
			onSlideChange: () => {
				this.pasteOptions?.remove();
				this.selection.clear();
				this.tableSelection.clear();
			},
			showRulers: this.showRulers,
			sidePane: this.showSelectionPane,
			sidePaneWidth: settings.sidePaneWidth,
			onSidePaneWidth: (width) => {
				if (settings.sidePaneWidth === width) return;
				settings.sidePaneWidth = width;
			},
			onRulerDrag: (orientation, position, event) =>
				this.guides?.beginFromRuler(event, orientation, position),
			onViewportChanged: () => this.contextToolbar?.refresh(),
			onRendered: (slideEl) => {
				this.activeSlideEl = slideEl;
				this.tableSelection.paint(slideEl);
				this.guides?.setActive(slideEl);
				this.crop?.setActive(slideEl);
				this.contextToolbar?.refresh();
			},
			onThumbnailMenu: (index, event) => this.showSlideMenu(index, event),
			onPresent: (index) => this.present(index),
			hasShapeSelection: () => !this.selection.isEmpty,
			onReorder: (from, gap) => this.run(ctx => reorderSlide(ctx, from, gap)),
			onThumbnailKey: (command, delta) => {
				if (command === "delete") this.run(deleteCurrentSlide);
				else this.runSlide(ctx => command === "new" ? newSlide(ctx) : moveCurrentSlide(ctx, delta));
			},
		});
		if (slideNumber > 1) this.viewer.go(slideNumber - 1);
		this.viewer.setDirty(this.hasUnsavedChanges);
	}

	private buildPanes(): void {
		const loaded = this.loaded;
		if (!loaded) return;
		const settings = this.settings;
		const host = this.viewer?.sidePane;
		this.selectionPane = host
			? new SelectionPane(host, {
					getContext: () => this.context(),
					selection: this.selection,
					run: (fn) => this.run(fn),
					collapsed: settings.shapeListCollapsed,
					onCollapsed: (collapsed) => {
						settings.shapeListCollapsed = collapsed;
						this.updateSideLayout();
					},
				})
			: null;
		// The divider goes between the two sections, so it is built between them.
		this.sideSplitter =
			host && this.selectionPane
				? new PaneSplitter(host, {
						above: this.selectionPane.element,
						height: settings.shapeListHeight,
						defaultHeight: DEFAULT_SETTINGS.shapeListHeight,
						onHeight: (height) => {
							if (settings.shapeListHeight === height) return;
							settings.shapeListHeight = height;
						},
					})
				: null;
		this.inspectorPane = host
			? new InspectorPane(host, {
					canCopy: loaded.policy.copy,
					getContext: () => this.context(),
					run: (fn) => this.run(fn),
					collapsed: settings.inspectorCollapsed,
					onCollapsed: (collapsed) => {
						settings.inspectorCollapsed = collapsed;
						this.updateSideLayout();
					},
				})
			: null;
		this.updateSideLayout();
	}

	/**
	 * Who gets the space in the side pane.
	 *
	 * With both sections open the divider decides, and the shape list holds the
	 * height it was dragged to. Fold one away and the question stops being a
	 * question: the other takes everything that is left, and the divider goes.
	 */
	private updateSideLayout(): void {
		const settings = this.settings;
		const list = this.selectionPane?.element;
		if (!list) return;
		const bothOpen = !settings.shapeListCollapsed && !settings.inspectorCollapsed;
		list.toggleClass("is-flexible", !bothOpen && !settings.shapeListCollapsed);
		this.sideSplitter?.setEnabled(bothOpen);
		if (bothOpen) this.sideSplitter?.setHeight(settings.shapeListHeight);
		else list.setCssStyles({ height: "" });
	}

	/** Rebuild the model and repaint after an edit. */
	private afterEdit(rebuild: boolean, parts: string[] = []): void {
		this.pasteOptions?.remove();
		const loaded = this.loaded;
		if (!loaded) return;
		if (rebuild) {
			const indexes = affectedSlides(loaded.deck, parts);
			if (indexes && [...indexes].every(index => rebuildSlideAt(loaded.pkg, loaded.deck, index))) {
				for (const index of indexes) this.viewer?.refreshSlide(index);
			} else {
				loaded.deck = rebuildDeck(loaded.pkg, this.file?.basename ?? "프레젠테이션");
				this.viewer?.setDeck(loaded.deck);
			}
			// Shapes can vanish from under a selection: deleted, ungrouped, undone.
			const slide = loaded.deck.slides[this.selection.slideIndex];
			const existing = new Set((slide?.shapes ?? []).filter((s) => s.source).map((s) => s.id));
			this.selection.retain(existing);
			this.tableSelection.retain(this.selection.ids);
			this.shapeEditor?.refresh();
			this.tableSelection.paint(this.activeSlideEl);
			this.guides?.reload();
		}
		this.viewer?.setDirty(this.hasUnsavedChanges);
		this.scheduleUi();
	}

	private lastSaveState = "";
	get saveStatus() {
		if (!this.loaded) return;
		const dirty = this.hasUnsavedChanges || this.editController?.hasInput || this.viewer?.hasNotesInput;
		return {path:this.loaded.path, state:this.saving ? "saving" as const : dirty ? "pending" as const : "saved" as const};
	}

	private publishStatus() {
		const state = this.saveStatus?.state ?? "";
		if (state === this.lastSaveState) return;
		this.lastSaveState = state;
		(this.app.workspace?.containerEl ?? this.contentEl).ownerDocument.dispatchEvent(new Event("mi-deck-status"));
	}

	/** Coalesce ribbon, pane and toolbar refreshes into one frame. */
	private scheduleUi(): void {
		this.publishStatus();
		if (this.uiFrame) return;
		this.uiFrame = window.requestAnimationFrame(() => {
			this.uiFrame = 0;
			this.ribbon?.update();
			this.selectionPane?.refresh();
			this.inspectorPane?.refresh();
			this.contextToolbar?.refresh();
			this.updateStatus();
		});
	}

	/** The editable text box of a shape on the current slide, if it has one. */
	private editableBoxOf(shapeId: string): HTMLElement | null {
		const slideEl = this.activeSlideEl;
		if (!slideEl) return null;
		for (const el of Array.from(slideEl.querySelectorAll<HTMLElement>("[data-shape-id]"))) {
			if (el.dataset.shapeId !== shapeId) continue;
			if (el.classList.contains("pptx-table")) {
				const cells = this.tableSelection.cells;
				if (!cells || this.tableSelection.shapeId !== shapeId) return null;
				return el.querySelector<HTMLElement>(
					`[data-cell-row="${cells.r0}"][data-cell-col="${cells.c0}"] [data-editable="1"]`,
				);
			}
			return el.querySelector<HTMLElement>('[data-editable="1"]');
		}
		return null;
	}

	/** Open the text editor on a shape, for Enter and F2. */
	private editTextOf(shapeId: string): void {
		const box = this.editableBoxOf(shapeId);
		if (box) this.editController?.beginAtEnd(box);
	}

	/**
	 * Typing on a selected shape opens its text and replaces what was there.
	 * Returns false for a shape with no text, leaving the key to its other uses.
	 */
	private replaceTextOf(shapeId: string, text: string): boolean {
		const box = this.editableBoxOf(shapeId);
		if (!box) return false;
		this.editController?.beginReplacing(box, text);
		return true;
	}

	private editHint = "";
	/** A short description of the selection, shown in the status bar. */
	private updateStatus(): void {
		const ctx = this.context();
		if (!ctx || !this.viewer) return;
		const shapes = selectedShapes(ctx);
		if (this.editHint) {
			this.viewer.setStatus(this.editHint);
			this.editHint = "";
			return;
		}
		if (shapes.length === 0) {
			this.viewer.setStatus("");
			return;
		}
		if (shapes.length > 1) {
			this.viewer.setStatus(t("status.multiple", { n: shapes.length }));
			return;
		}
		const shape = shapes[0];
		const f = shape.frame;
		this.viewer.setStatus(
			`${shape.name || shape.kind} · ${formatLength(f.w)} × ${formatLength(f.h)} · ` +
				`${formatLength(f.x)}, ${formatLength(f.y)}`,
		);
	}

	/** Right-clicking a thumbnail. */
	private menuEntry(menu: Menu, label: string, run: () => void, shortcut = "", disabled = false): void {
		const doc = this.contentEl.ownerDocument;
		const title = doc.createDocumentFragment();
		title.append(label);
		if (shortcut) {
			const hint = doc.createElement("kbd");
			hint.textContent = shortcut;
			hint.style.float = "right";
			hint.style.marginInlineStart = "var(--mi-px-12)";
			title.append(hint);
		}
		command(menu, title, run, { disabled });
	}

	private showSlideMenu(index: number, event: MouseEvent): void {
		this.editController?.commit();
		this.selection.clear();
		const ctx = this.context();
		if (!ctx) return;
		const menu = new Menu();
		this.menuEntry(menu, t("cmd.copy"), () => this.run(copySelection), "Ctrl+C", !ctx.policy.copy);
		this.menuEntry(menu, t("cmd.cut"), () => this.run(cutSelection), "Ctrl+X", !ctx.policy.copy || !canDeleteSlide(ctx));
		this.menuEntry(menu, t("cmd.paste"), () => this.pasteFromClipboard(), "Ctrl+V");
		menu.addSeparator();
		this.menuEntry(menu, t("cmd.newSlide"), () => this.runSlide(c => newSlide(c)), "Ctrl+M");
		this.menuEntry(menu, t("cmd.duplicateSlide"), () => this.runSlide(duplicateCurrentSlide), "Ctrl+Shift+D", !ctx.policy.copy);
		this.menuEntry(menu, ctx.slide.hidden ? "슬라이드 보이기" : "슬라이드 숨기기", () => this.run(toggleSlideHidden));
		menu.addSeparator();
		this.menuEntry(menu, t("cmd.moveSlideUp"), () => this.runSlide(c => moveCurrentSlide(c, -1)), "Ctrl+↑", index === 0 && ctx.slidePaths?.length === 1);
		this.menuEntry(menu, t("cmd.moveSlideDown"), () => this.runSlide(c => moveCurrentSlide(c, 1)), "Ctrl+↓", index >= ctx.deck.slides.length - 1 && ctx.slidePaths?.length === 1);
		menu.addSeparator();
		this.menuEntry(menu, t("cmd.copyEmbedLink"), () => this.copyEmbedLink(index), "", !ctx.policy.copy);
		this.menuEntry(menu, t("cmd.deleteSlide"), () => this.run(deleteCurrentSlide), "", !canDeleteSlide(ctx));
		showOwnedMenu(this.contentEl.ownerDocument, () => menu.showAtMouseEvent(event), menu);
	}

	/**
	 * Put `![[deck.pptx#id=257]]` on the clipboard. The id stays with the slide
	 * when the deck is reordered, which a slide number does not.
	 */
	private copyEmbedLink(index: number): void {
		if (!this.loaded?.policy.copy) return;
		const file = this.file;
		const slide = this.loaded?.deck.slides[index];
		if (!file || !slide) return;
		const link = slideEmbedLink(this.app.metadataCache.fileToLinktext(file, ""), slide);
		// Where there is no clipboard API the call throws rather than rejecting;
		// starting from a resolved promise sends both to the same notice.
		void Promise.resolve()
			.then(() => navigator.clipboard.writeText(link))
			.then(
				() => miNotice(t("notice.linkCopied", { link })),
				(error: unknown) =>
					miNotice(t("notice.copyFailed", { message: (error as Error)?.message ?? String(error) })),
			);
	}

	// ------------------------------------------------------------ presenting

	/** Start a slide show from a slide, counting from zero. */
	present(fromIndex: number): void {
		const loaded = this.loaded;
		if (!loaded || this.presenter) return;
		// A half-typed edit belongs in the deck being shown.
		this.editController?.commit();
		this.presenter = Presenter.open({
			deck: loaded.deck,
			startIndex: fromIndex,
			pkg: loaded.pkg,
			openWeb: async url => {
				const moduleName = "electron";
				await require(moduleName).shell.openExternal(url);
			},
			canCopy: loaded.policy.copy,
			doc: this.contentEl.ownerDocument,
			onClose: (index) => {
				this.presenter = null;
				// Back in the editor on the slide the show ended on, as PowerPoint does.
				this.viewer?.go(index);
				this.viewer?.focus();
			},
		});
		if (!this.presenter) miNotice(t("notice.allHidden"));
	}

	presentFromStart(): void {
		this.present(0);
	}

	presentFromCurrent(): void {
		this.present((this.viewer?.currentSlideNumber ?? 1) - 1);
	}

	private context(): CommandContext | null {
		const loaded = this.loaded;
		const viewer = this.viewer;
		const editor = this.deckEditor;
		if (!loaded || !viewer || !editor) return null;
		const slide = loaded.deck.slides[viewer.currentSlideNumber - 1];
		if (!slide) return null;
		return {
			editor, policy: loaded.policy, pkg: loaded.pkg, deck: loaded.deck, slide, selection: this.selection,
			beginDraw: tool => this.shapeEditor?.beginDraw(tool) ?? false,
			textEditor: this.editController ?? undefined, tableSelection: this.tableSelection,
			notify: message => miNotice(message),
			slidePaths: this.selection.isEmpty ? viewer.selectedSlidePaths : undefined,
		};
	}

	private run(fn: (ctx: CommandContext) => unknown): void {
		this.viewer?.commitNotes();
		if (!this.loaded?.policy.edit) return;
		if (!this.loaded.policy.copy && (fn === copySelection || fn === cutSelection || fn === duplicateSelection || fn === copyFormatting)) {
			miNotice("문서 권한으로 복사할 수 없어요.");
			return;
		}
		// Typing lives only in the DOM until it is committed, so commit it before a
		// command reads the document, then put the selection and the caret back.
		const box = this.editController?.box ?? null;
		const shapeId = box?.closest<HTMLElement>("[data-shape-id]")?.dataset.shapeId;
		const range = box && this.editController?.savedRange();
		const textPainter = box && (fn === copyFormatting || fn === pasteFormatting);
		if (textPainter && (!range || box.ownerDocument.getSelection()?.isCollapsed)) {
			miNotice("서식을 복사하거나 붙여넣을 글자를 선택하세요.");
			return;
		}
		if (box) this.editController?.commit(true);
		const cell = box?.closest<HTMLElement>("[data-cell-row]")?.dataset;
		const editable = () => shapeId === undefined ? null : !cell ? this.editableBoxOf(shapeId)
			: this.activeSlideEl?.querySelector<HTMLElement>(`[data-shape-id="${CSS.escape(shapeId)}"] [data-cell-row="${cell.cellRow}"][data-cell-col="${cell.cellCol}"] [data-editable="1"]`) ?? null;
		const committed = range ? editable() : null;
		if (box && (!committed || !range)) return;
		if (committed && range) restoreTextRange(committed, range);
		const ctx = this.context();
		if (!ctx) return;
		try {
			if (ctx.textEditor) ctx.textEditor.commandBox = committed;
			// Unmapped text (e.g. a formula) must never fall back to whole-shape formatting.
			if (textPainter && !currentTextSelection(committed)?.runs.some(({ run }) => run.source && !run.equation)) miNotice("서식을 바꿀 수 있는 글자를 선택하세요.");
			else fn(ctx);
		} catch (error) {
			miNotice(t("notice.editFailed", { message: (error as Error).message }), 8000);
		} finally {
			if (ctx.textEditor) ctx.textEditor.commandBox = null;
		}
		const resumed = range && shapeId !== undefined && this.selection.ids.size === 1 && this.selection.has(shapeId)
			? editable() : null;
		if (resumed && range) {
			this.editController?.beginAtEnd(resumed);
			restoreTextRange(resumed, range);
		}
		this.scheduleUi();
	}

	/** Run a slide-level command and navigate to the slide it returns. */
	private runSlide(fn: (ctx: CommandContext) => number): void {
		this.viewer?.commitNotes();
		if (!this.loaded?.policy.edit) return;
		const ctx = this.context();
		if (!ctx) return;
		let target = -1;
		try {
			target = fn(ctx);
		} catch (error) {
			miNotice(t("notice.editFailed", { message: (error as Error).message }), 8000);
			return;
		}
		if (target >= 0) this.viewer?.go(target);
		this.scheduleUi();
	}

	// ---------------------------------------------------------- ribbon host

	private ribbonHost(): RibbonHost {
		return {
			ctx: () => this.context(),
			run: (fn) => this.run(fn),
			runSlide: (fn) => this.runSlide(fn),
			canEdit: () => !!this.loaded?.policy.edit,
			paste: () => this.pasteFromClipboard(),
			insertEquation: () => this.equation(),
			canCopy: () => !!this.loaded?.policy.copy,
			canExport: () => !!this.loaded?.policy.export,
			zoomIn: () => this.viewer?.zoomIn(),
			zoomOut: () => this.viewer?.zoomOut(),
			zoomToFit: () => this.viewer?.zoomToFit(),
			toggleNotes: () => {
				this.viewer?.showNotes(!this.viewer.notesShown);
				this.scheduleUi();
			},
			notesShown: () => this.viewer?.notesShown ?? false,
			toggleThumbnails: () => {
				this.showThumbnails = !this.showThumbnails;
				this.rebuildViewer();
			},
			toggleSelectionPane: () => {
				this.showSelectionPane = !this.showSelectionPane;
				this.rebuildViewer();
			},
			selectionPaneShown: () => this.showSelectionPane,
			toggleRulers: () => {
				this.showRulers = !this.showRulers;
				this.rebuildViewer();
			},
			rulersShown: () => this.showRulers,
			addGuide: (orientation) => this.guides?.addCentre(orientation),
			toggleCrop: () => this.crop?.toggle(),
			cropActive: () => this.crop?.active ?? false,
			canCrop: () => this.crop?.canCrop() ?? false,
			resetCrop: () => this.crop?.reset(),
			clearGuides: () => this.guides?.clearAll(),
			hasGuides: () => (this.guides?.all.length ?? 0) > 0,
			save: () => void this.save(),
			isDirty: () => this.hasUnsavedChanges || !!this.editController?.hasInput || !!this.viewer?.hasNotesInput,
			undo: () => this.undo(),
			redo: () => this.redo(),
			canUndo: () => !!this.editController?.canUndo || !!this.deckEditor?.canUndo,
			canRedo: () => this.editController?.canRedo ?? !!this.deckEditor?.canRedo,
			selectAll: () => {
				this.shapeEditor?.selectAll();
				this.scheduleUi();
			},
			pickImage: replace => this.pickImage(replace),
			pickTable: () => this.pickTable(),
			pickLayout: () => this.pickLayout(),
			pickHyperlink: () => this.pickHyperlink(),
			findReplace: () => this.openFindReplace(),
			tableSelection: this.tableSelection,
			slideBackground: () => {
				const ctx = this.context();
				const background = ctx?.slide.background;
				return background?.kind === "solid" ? background.color : null;
			},
			exportPng: () => void this.exportCurrentSlide(),
			exportPdf: () => {
				this.editController?.commit();
				if (this.loaded) void exportOffice(this.app, this.loaded);
			},
			presentFromStart: () => this.presentFromStart(),
			presentFromCurrent: () => this.presentFromCurrent(),
		};
	}

	/** Rebuild only the viewer, e.g. after toggling the thumbnail rail. */
	private rebuildViewer(): void {
		this.viewer?.commitNotes();
		const current = this.viewer?.currentSlideNumber ?? 1;
		this.selectionPane?.destroy();
		this.selectionPane = null;
		this.sideSplitter?.destroy();
		this.sideSplitter = null;
		this.inspectorPane?.destroy();
		this.inspectorPane = null;
		this.viewer?.destroy();
		this.createViewer(current);
		this.viewer?.mountChrome();
		this.buildPanes();
		this.scheduleUi();
	}

	// -------------------------------------------------------------- insert

	private pickImage(replace = false): void {
		const original = replace ? this.context() : null;
		const target = original && [...original.selection.ids][0];
		if (replace && (!target || !this.crop?.canCrop())) return;
		new ImagePickerModal(this.app, (file) => {
			void (async () => {
				try {
					const bytes = new Uint8Array(await imageBytes(this.app, file));
					const size = await imageDimensions(bytes, `image/${file.extension}`);
					this.run((ctx) => {
						const image = {bytes, extension: file.extension, name: file.name, width: size?.width, height: size?.height};
						if (!replace) return insertPicture(ctx, image);
						if (!target || original?.slide !== ctx.slide || !ctx.selection.has(target) || !replacePicture(ctx, image)) {
							miNotice("그림이나 선택이 바뀌었어요. 그림을 다시 선택하세요.");
						}
					});
				} catch (error) {
					miNotice(t("notice.imageFailed", { message: (error as Error).message }), 8000);
				}
			})();
		}).open();
	}

	/**
	 * Find and replace over the whole deck.
	 *
	 * The search reads every slide's XML, not just the one on screen, so a hit
	 * on slide 30 is found without rendering slides 2 to 29.
	 */
	private openFindReplace(): void {
		const loaded = this.loaded;
		if (!loaded) return;
		new FindReplaceModal(this.app, {
			readOnly: !loaded.policy.edit,
			canCopy: loaded.policy.copy,
			search: (query, matchCase) => findMatches(loaded.deck, query, { matchCase }),
			replaceAll: (query, replacement, matchCase) => {
				const ctx = this.context();
				if (!ctx) return 0;
				if (this.loaded !== loaded || !loaded.policy.edit) return 0;
				const count = replaceAll(ctx, query, replacement, { matchCase }, t("modal.replaceAll"));
				if (count > 0) this.scheduleUi();
				return count;
			},
			reveal: (match) => {
				this.viewer?.go(match.slideIndex);
				this.selection.set(match.slideIndex, [match.shapeId]);
				this.viewer?.focus();
				this.scheduleUi();
			},
		}).open();
	}

	private pickHyperlink(): void {
		const ctx = this.context();
		if (!ctx) return;
		const restore = this.rememberTextRange();
		const editing = !!ctx.textEditor?.formatBox;
		const selected = currentTextSelection(ctx.textEditor?.formatBox ?? null, true);
		if (editing && (!restore || !selected?.runs.some(({ run }) => run.source && !run.equation))) {
			miNotice("링크를 적용할 글자를 선택하세요.");
			return;
		}
		const current = (selected ? selected.runs[0]?.run.link : hyperlinkState(ctx)) ?? "";
		inOwnerWindow(this.contentEl, () => new PromptModal(this.app, t("modal.hyperlink"), current, value => {
			if (this.loaded?.pkg !== ctx.pkg || this.viewer?.currentSlideNumber !== ctx.slide.index) return;
			restore?.();
			if (editing && !this.editController?.isEditing) return;
			this.run(c => setHyperlink(c, value === "" ? null : value));
		}, "https://", restore).open());
	}

	private pickTable(): void {
		new TableSizeModal(this.app, (rows, columns) => {
			this.run((ctx) => insertTable(ctx, rows, columns));
		}).open();
	}

	private pickLayout(): void {
		const ctx = this.context();
		if (!ctx) return;
		const layouts = listLayouts(ctx);
		if (layouts.length === 0) {
			miNotice(t("notice.noLayouts"));
			return;
		}
		new LayoutPickerModal(this.app, layouts, (layout, apply) => {
			if (apply) return this.run(c => applyLayout(c,layout.path));
			this.runSlide((c) => newSlide(c, layout.path));
		}).open();
	}

	// -------------------------------------------------------- context menu

	/** A native menu or modal may blur and commit the original element. */
	private rememberTextRange(): (() => void) | undefined {
		const box = this.editController?.box;
		const id = box?.closest<HTMLElement>("[data-shape-id]")?.dataset.shapeId;
		const range = box && this.editController?.savedRange();
		const loaded = this.loaded, slide = this.viewer?.currentSlideNumber;
		if (!id || !range) return;
		return () => {
			if (loaded !== this.loaded || slide !== this.viewer?.currentSlideNumber || !this.selection.has(id)) return;
			const current = this.editableBoxOf(id);
			if (!current) return;
			this.editController?.beginAtEnd(current);
			current.focus({ preventScroll: true });
			restoreTextRange(current, range);
		};
	}

	private showContextMenu(event: MouseEvent): void {
		const target = event.target as Element;
		const shape = target.closest<HTMLElement>("[data-shape-id]");
		const cell = target.closest<HTMLElement>("[data-cell-row]");
		const ctx = this.context();
		if (!ctx) return;
		if (!shape) { this.showSlideMenu(ctx.slide.index - 1, event); return; }
		const shapes = selectedShapes(ctx);
		if (!shapes.length) return;
		const menu = new Menu();
		const sel = this.tableSelection;
		const id = shape.dataset.shapeId!;
		if (cell) {
			if (this.selection.size !== 1) this.selection.set(ctx.slide.index - 1, [id]);
			const r = Number(cell.dataset.cellRow), c = Number(cell.dataset.cellCol);
			const range = sel.cells;
			if (id !== sel.shapeId || !range || r < range.r0 || r > range.r1 || c < range.c0 || c > range.c1)
				sel.select(id, r, c, false);
		}
		const editing = !!this.editController?.box;
		const restore = this.rememberTextRange();
		const doc = this.contentEl.ownerDocument;
		let chosen = false;
		const add = (label: string, run: () => void, key = "", disabled = false) =>
			this.menuEntry(menu, label, () => {
				chosen = true;
				if (this.loaded?.pkg !== ctx.pkg || this.viewer?.currentSlideNumber !== ctx.slide.index) return;
				restore?.();
				run();
			}, key, disabled);

		if (editing || cell) {
			const clipboard = (action: "cut" | "copy" | "paste" | "text") => {
				if (!editing) { void this.cellClipboard(action); return; }
				if (action === "paste") this.pasteFromClipboard();
				else if (action === "text") {
					const text = readClipboard(true).text;
					if (text) doc.execCommand("insertText", false, text);
					else miNotice("붙여넣을 글자가 없어요. 텍스트를 복사하세요.");
				} else if (ctx.policy.copy) doc.execCommand(action);
			};
			add(t("cmd.cut"), () => clipboard("cut"), "Ctrl+X", !ctx.policy.copy);
			add(t("cmd.copy"), () => clipboard("copy"), "Ctrl+C", !ctx.policy.copy);
			add(t("cmd.paste"), () => clipboard("paste"), "Ctrl+V");
			add("텍스트만 붙여넣기", () => clipboard("text"));
			menu.addSeparator();
			add(t("cmd.bold"), () => this.toggleTextStyle("bold"), "Ctrl+B");
			add(t("cmd.italic"), () => this.toggleTextStyle("italic"), "Ctrl+I");
			add(t("cmd.underline"), () => this.toggleTextStyle("underline"), "Ctrl+U");
			menu.addSeparator();
			add(t("cmd.bulletList"), () => this.run(c => applyParagraphFormat(c, { bullet: "char" }, "Bullets")));
			add(t("cmd.numberedList"), () => this.run(c => applyParagraphFormat(c, { bullet: "number" }, "Numbering")));
			add(t("cmd.hyperlink"), () => this.pickHyperlink(), "Ctrl+K");
			if (cell) {
				const structural = (fn: (c: CommandContext) => boolean) => {
					this.editController?.commit();
					this.run(fn);
					this.viewer?.focus();
				};
				menu.addSeparator();
				add(t("cmd.rowAboveTooltip"), () => structural(c => insertTableRow(c, sel, "above")));
				add(t("cmd.rowBelowTooltip"), () => structural(c => insertTableRow(c, sel, "below")));
				add(t("cmd.columnLeftTooltip"), () => structural(c => insertTableColumn(c, sel, "left")));
				add(t("cmd.columnRightTooltip"), () => structural(c => insertTableColumn(c, sel, "right")));
				menu.addSeparator();
				add(t("cmd.deleteRows"), () => structural(c => deleteTableRows(c, sel)));
				add(t("cmd.deleteColumns"), () => structural(c => deleteTableColumns(c, sel)));
				add("표 삭제", () => structural(c => { c.selection.set(c.slide.index - 1, [id]); return deleteSelection(c); }));
				menu.addSeparator();
				add(t("cmd.mergeTooltip"), () => structural(c => mergeTableCells(c, sel)));
				add(t("cmd.splitTooltip"), () => structural(c => splitTableCells(c, sel)));
			}
		} else {
			if (shape.dataset.officeFrame) {
				add(this.frameHint(shape), () => miNotice(this.frameHint(shape)));
				menu.addSeparator();
			}
			add(t("cmd.cut"), () => this.run(cutSelection), "Ctrl+X", !ctx.policy.copy);
			add(t("cmd.copy"), () => this.run(copySelection), "Ctrl+C", !ctx.policy.copy);
			add(t("cmd.paste"), () => this.pasteFromClipboard(), "Ctrl+V");
			add(t("cmd.duplicate"), () => this.run(duplicateSelection), "Ctrl+D", !ctx.policy.copy);
			menu.addSeparator();
			if (shapes.length === 1 && this.editableBoxOf(id)) add("글자 편집", () => this.editTextOf(id), "F2");
			if (this.crop?.canCrop() || this.crop?.active) {
				add(t("cmd.crop"), () => this.crop?.toggle());
				add("그림 바꾸기", () => this.pickImage(true), "", !!this.crop?.active);
			}
			add(t("cmd.copyFormat"), () => this.run(copyFormatting), "Ctrl+Shift+C", !ctx.policy.copy);
			add(t("cmd.pasteFormat"), () => this.run(pasteFormatting), "Ctrl+Shift+V", !hasCopiedFormat());
			menu.addSeparator();
			add(t("cmd.bringToFront"), () => this.run(c => reorderSelection(c, "front")));
			add(t("cmd.bringForward"), () => this.run(c => reorderSelection(c, "forward")), "Ctrl+Shift+]");
			add(t("cmd.sendBackward"), () => this.run(c => reorderSelection(c, "backward")), "Ctrl+Shift+[");
			add(t("cmd.sendToBack"), () => this.run(c => reorderSelection(c, "back")));
			menu.addSeparator();
			add(t("cmd.group"), () => this.run(groupSelection), "Ctrl+G", shapes.length < 2);
			add(t("cmd.ungroup"), () => this.run(ungroupSelection), "Ctrl+Shift+G", !shapes.some(isGroup));
			menu.addSeparator();
			add(t("cmd.delete"), () => this.run(deleteSelection), "Del");
		}
		showOwnedMenu(doc, () => menu.showAtMouseEvent(event), menu,
			() => queueMicrotask(() => { if (!chosen) restore?.(); }));
	}

	// ----------------------------------------------------------- shortcuts

	private async cellClipboard(action: "cut" | "copy" | "paste" | "text"): Promise<void> {
		const ctx = this.context();
		if (!ctx?.policy.edit) return;
		try {
			if (action === "paste" || action === "text") {
				const text = readClipboard(true).text;
				if (!text || !writeCellText(ctx, text)) miNotice("붙여넣을 글자와 선택한 셀 범위를 확인하세요.");
				return;
			}
			if (!ctx.policy.copy) return;
			const cells = selectedCells(ctx);
			if (!cells.length) return;
			const version = ctx.pkg.version;
			const text = cells.map(row => row.map(cell => cell.merged ? "" :
				cell.text?.paragraphs.map(p => p.runs.map(run => run.text).join("")).join("\n") ?? "").join("\t")).join("\n");
			await this.contentEl.ownerDocument.defaultView!.navigator.clipboard.writeText(text);
			if (action !== "cut") return;
			const current = this.context();
			if (current?.pkg !== ctx.pkg || ctx.pkg.version !== version || current.slide !== ctx.slide) return;
			const before = cells.flat(), after = selectedCells(current).flat();
			if (before.length !== after.length || !before.every((cell, i) => after[i] === cell)) return;
			writeCellText(current, "");
		} catch {
			miNotice("셀 내용을 옮기지 못했어요. 클립보드 권한과 선택 범위를 확인하세요.");
		}
	}

	private choosePasteMode(): void {
		const ctx = this.context();
		if (!ctx?.policy.edit) return;
		const menu = new Menu();
		const data = readClipboard(false);
		for (const [mode, label] of pasteModes) {
			this.menuEntry(menu, label, () => {
				if (this.context()?.slide !== ctx.slide) return;
				try {
					if (!paste(ctx, data, mode, 0, index => this.viewer?.go(index)))
						miNotice("이 방식으로 붙여넣을 수 없어요. 다른 방식을 선택하세요.");
				} catch {
					miNotice("붙여넣지 못했어요. 원본에서 다시 복사하세요.");
				}
			}, "", (mode === "picture" && !data.image) || (mode === "text" && !data.text));
		}
		const rect = this.contentEl.getBoundingClientRect();
		const doc = this.contentEl.ownerDocument;
		showOwnedMenu(doc, () => menu.showAtPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }, doc), menu);
	}

	private previousPaste?: { bytes: Uint8Array; path: string; offset: number };
	private pasteOptions?: HTMLElement;

	private onPaste = (event: ClipboardEvent): void => {
		if (!this.loaded?.policy.edit) {
			event.preventDefault();
			event.stopImmediatePropagation();
			miNotice("읽기 전용 문서에는 붙여넣을 수 없어요.");
			return;
		}
		if ((event.target as Element).closest("input,textarea")) return;
		this.pasteFromClipboard(event);
	};

	private pasteFromClipboard(event?: ClipboardEvent): boolean {
		if (!this.loaded?.policy.edit) return false;
		try {
			const data = readClipboard(!!this.editController?.isEditing, event);
			if (this.editController?.isEditing && data.text) {
				event?.preventDefault();
				event?.stopPropagation();
				const box = this.editController.box;
				const change = box && data.rich && this.editController.pasteRich(data.rich);
				if (box && change) {
					this.pasteOptions?.remove();
					const wrap = this.pasteOptions = this.contentEl.createDiv({ cls: "pptx-paste-options" });
					wrap.onmousedown = e => e.preventDefault();
					const toggle = wrap.createEl("button", { text: "붙여넣기 옵션 ▾" });
					const list = wrap.createDiv();
					list.hidden = true;
					toggle.onclick = () => { list.hidden = !list.hidden; };
					for (const [mode, text] of [["source","원본 서식 유지"],["destination","대상 서식에 맞춤"],["text","텍스트만"]] as const) {
						list.createEl("button", { text }).onclick = () => {
							if (this.loaded?.policy.edit && this.editController?.box === box && wrap.isConnected) change(mode);
							wrap.remove();
						};
					}
					box.addEventListener("input", () => wrap.remove(), { once: true });
					box.addEventListener("focusout", () => wrap.remove(), { once: true });
				} else this.contentEl.ownerDocument.execCommand("insertText", false, data.text);
				return true;
			}
			if (!data.office && !data.image && !data.table && !data.text) {
				const chosen = chooseImage(Array.from(event?.clipboardData?.files ?? []));
				if (!chosen) return false;
				event?.preventDefault();
				event?.stopPropagation();
				void this.insertClipboardImage(chosen.file, chosen.extension);
				return true;
			}
			event?.preventDefault();
			event?.stopPropagation();
			this.editController?.commit();
			const ctx = this.context();
			if (!ctx) return false;
			const before = ctx.deck.slides.length;
			const bytes = data.office?.bytes, path = ctx.slide.partPath;
			const prev = this.previousPaste;
			const offset = bytes && prev?.path === path && sameBytes(prev.bytes, bytes) ? prev.offset + 12 : 0;
			if (!paste(ctx, data, "source", offset, index => this.viewer?.go(index))) return false;
			this.previousPaste = bytes ? { bytes, path, offset } : undefined;
			this.showPasteOptions(data, ctx.slide.index - 1, offset, before);
			this.scheduleUi();
		} catch {
			miNotice("붙여넣지 못했어요. 원본에서 다시 복사하세요.");
		}
		return true;
	}

	private showPasteOptions(data: PasteData, origin: number, offset: number, before: number): void {
		this.pasteOptions?.remove();
		const ctx = this.context();
		if (!ctx) return;
		const version = ctx.pkg.version;
		const whole = data.office?.format === SLIDES_FORMAT;
		const pages = whole ? ctx.deck.slides.slice(origin + 1, origin + 1 + ctx.deck.slides.length - before)
			: [{ ...ctx.slide, background: null, templateShapes: 0, shapes: selectedShapes(ctx) }];
		const wrap = this.pasteOptions = this.contentEl.createDiv({ cls: "pptx-paste-options" });
		const toggle = wrap.createEl("button", { text: "붙여넣기 옵션 ▾" });
		const list = wrap.createDiv();
		list.hidden = true;
		toggle.onclick = () => { list.hidden = !list.hidden; };
		const current = () => this.loaded?.pkg === ctx.pkg && version === ctx.pkg.version && wrap.isConnected;
		for (const [mode, label] of pasteModes) {
			const button = list.createEl("button", { text: label });
			button.onclick = async () => {
				if (!current() || mode === "source") { wrap.remove(); return; }
				let undone = false;
				try {
					if (mode === "text" && (!data.text || pages.length > 1)) {
						const shapes = pages.flatMap(slide => slide.shapes.slice(slide.templateShapes));
						data.text = shapes.map(shape => shape.source && [...shape.source.querySelectorAll("t")]
							.map(t => t.textContent).join("")).filter(Boolean).join("\n");
						if (!data.text) { miNotice("복사한 내용에 텍스트가 없어요."); return; }
					}
					if (mode === "picture" && (!data.image || pages.length > 1)) {
						data.image = await pictureOf(ctx, pages);
						if (!current()) return;
					}
					undone = ctx.editor.undo();
					if (!undone) return;
					this.viewer?.go(origin);
					const target = this.context();
					if (!target || !paste(target, data, mode, offset, index => this.viewer?.go(index))) ctx.editor.redo();
				} catch {
					if (undone && ctx.editor.canRedo) ctx.editor.redo();
					miNotice("붙여넣기 방식을 바꾸지 못했어요. 원본을 확인하세요.");
				}
				wrap.remove();
				this.viewer?.focus();
			};
		}
	}

	private async insertClipboardImage(file: File, extension: string): Promise<void> {
		const loaded = this.loaded;
		try {
			const bytes = new Uint8Array(await file.arrayBuffer());
			const size = await imageDimensions(bytes, file.type);
			if (loaded !== this.loaded) return;
			this.run((ctx) =>
				insertPicture(ctx, {
					bytes,
					extension,
					name: clipboardImageName(file.name, extension),
					width: size?.width,
					height: size?.height,
				}),
			);
		} catch (error) {
			miNotice(t("notice.imageFailed", { message: (error as Error).message }), 8000);
		}
	}

	private equation(existing?: Element): void {
		const ctx = this.context();
		if (!ctx || !this.loaded?.policy.edit || !this.editController) return;
		openEquation(this.contentEl, ctx, this.editController, () => this.viewer?.focus(), existing);
	}

	private frameHint(shape: HTMLElement): string {
		return shape.dataset.officeFrame === "chart"
			? "차트 값은 PowerPoint에서 고칠 수 있어요. 여기서는 옮기기, 크기, 지우기가 됩니다."
			: "개체 내용은 PowerPoint에서 고칠 수 있어요. 여기서는 옮기기, 크기, 지우기가 됩니다.";
	}

	private onContentDoubleClick = (event: MouseEvent): void => {
		const frame = (event.target as Element).closest<HTMLElement>("[data-office-frame]");
		if (frame && this.activeSlideEl?.contains(frame) && this.loaded?.policy.edit) {
			event.preventDefault();
			event.stopPropagation();
			miNotice(this.frameHint(frame));
			return;
		}
		const span = (event.target as Element).closest<HTMLElement>(".pptx-math");
		if (!span || !this.activeSlideEl?.contains(span) || !span.closest('[data-editable="1"]')) return;
		const existing = runRegistry.get(span)?.equation;
		if (!existing) return;
		event.preventDefault();
		event.stopPropagation();
		this.equation(existing);
	};

	private onKeyDown = (event: KeyboardEvent): boolean => {
		const loaded = this.loaded;
		if (!loaded || this.presenter || event.defaultPrevented || this.editController?.isComposing || event.isComposing || event.keyCode === 229) return false;
		const target = event.target as HTMLElement | null;
		const doc = this.contentEl.ownerDocument;
		const activeBody = target === doc.body && this.app.workspace?.activeLeaf === this.leaf &&
			!doc.querySelector(".modal-container,dialog[open],.menu");
		if (!target?.closest || (!this.contentEl.contains(target) && !activeBody)) return false;
		if (!this.editController?.isEditing && (!this.selection.size || event.code === "KeyK" || event.key.toLowerCase() === "k")
			&& this.workspaceKey?.(event)) return true;
		if (target.matches("textarea.pptx-notes-body") && pptShortcut(event, false, false) === "save") {
			event.preventDefault();
			event.stopPropagation();
			void this.save();
			return true;
		}
		if (target.closest("input,textarea,select,dialog,[role=dialog],.modal,.pptx-equation")) return false;
		const editing = !!this.editController?.isEditing;
		if (target.isContentEditable && !this.editController?.box?.contains(target)) return false;
		const ctx = event.code === "Equal" && !editing ? this.context() : null;
		const action = pptShortcut(event, editing, editing || !!(ctx && textState(ctx)));
		if (!action) {
			if (editing && this.editController?.box?.contains(target)) this.editController.handleKey(event);
			else if (target.closest(".pptx-viewer")) this.viewer?.handleKey(event);
			return event.defaultPrevented;
		}
		if (action === "editText" && !target.matches(".pptx-viewer")) return false;
		if (!loaded.policy.edit && action === "copy" && loaded.policy.copy &&
			!this.contentEl.ownerDocument.getSelection()?.isCollapsed) return false;
		const cellKeys = !editing && !this.tableSelection.isEmpty && this.selection.size === 1;
		if (action === "paste" && loaded.policy.edit && !cellKeys && !this.pasteFromClipboard()) return false;
		event.preventDefault();
		event.stopPropagation();
		switch (action) {
			case "present": this.presentFromStart(); return true;
			case "presentCurrent": this.presentFromCurrent(); return true;
			case "fit": this.viewer?.zoomToFit(); return true;
			case "zoomIn": this.viewer?.zoomIn(); return true;
			case "zoomOut": this.viewer?.zoomOut(); return true;
			case "find": case "replace":
				this.editController?.commit();
				this.openFindReplace();
				return true;
			case "saveAs": this.promptSaveAs(); return true;
			case "save": void this.save(); return true;
		}
		if (!loaded.policy.copy && (action === "copy" || action === "cut" || action === "copyFormat")) {
			this.preventCopy(event);
			return true;
		}
		if (!loaded.policy.edit) {
			if (action === "copy" && this.viewer) {
				const { pkg, policy, deck } = loaded;
				const slide = deck.slides[this.viewer.currentSlideNumber - 1];
				try {
					copySelection({ pkg, policy, slide, selection: new Selection(), slidePaths: this.viewer.selectedSlidePaths });
				} catch {
					miNotice("슬라이드를 복사할 수 없어요. 연결된 파일을 확인하세요.");
				}
			} else if (action === "paste" || action === "pasteSpecial") miNotice("읽기 전용 문서에는 붙여넣을 수 없어요.");
			return true;
		}
		if (cellKeys && (action === "copy" || action === "cut" || action === "paste")) {
			void this.cellClipboard(action);
			return true;
		}
		switch (action) {
			case "editText": this.shapeEditor?.handleKey(event); break;
			case "equation": this.equation(); break;
			case "undo": this.undo(); break;
			case "redo": this.redo(); break;
			case "copy": this.run(copySelection); break;
			case "cut": this.run(cutSelection); break;
			case "paste": break;
			case "pasteSpecial": this.choosePasteMode(); break;
			case "selectAll":
				if (target.closest(".pptx-thumb")) this.viewer?.selectAllThumbnails();
				else this.shapeEditor?.selectAll();
				this.scheduleUi();
				break;
			case "duplicate":
				if (this.selection.isEmpty) this.runSlide(duplicateCurrentSlide);
				else this.run(duplicateSelection);
				break;
			case "newSlide":
				this.editController?.commit();
				this.runSlide(c => newSlide(c));
				this.viewer?.focus();
				break;
			case "duplicateSlide": this.runSlide(duplicateCurrentSlide); break;
			case "group": this.run(groupSelection); break;
			case "ungroup": this.run(ungroupSelection); break;
			case "forward": case "backward": this.run(c => reorderSelection(c, action)); break;
			case "rotateLeft": case "rotateRight": this.run(c => rotateBy(c, action === "rotateLeft" ? -15 : 15)); break;
			case "selectionPane": this.ribbonHost().toggleSelectionPane(); this.viewer?.focus(); break;
			case "guides":
				if (this.guides) {
					this.guides.visible = !this.guides.visible;
					this.guides.paint();
				}
				break;
			case "link": this.pickHyperlink(); break;
			case "left": case "center": case "right": case "justify":
				this.run(c => alignParagraph(c, ({ left: "l", center: "ctr", right: "r", justify: "just" } as const)[action]));
				break;
			case "bold": case "italic": case "underline": this.toggleTextStyle(action); break;
			case "copyFormat": this.run(copyFormatting); break;
			case "pasteFormat": this.run(pasteFormatting); break;
			case "grow": case "shrink": this.run(c => stepFontSize(c, action === "grow" ? 1 : -1)); break;
			case "clearFormat": this.run(clearTextFormat); break;
			case "case": this.run(changeCase); break;
			case "subscript": case "superscript":
				this.run(c => toggleScript(c, action, t(`cmd.${action}`)));
				break;
		}
		return true;
	};

	private toggleTextStyle(style: "bold" | "italic" | "underline"): void {
		this.run(c => applyTextFormat(c, { [style]: !textState(c)?.[style] }, t(`cmd.${style}`)));
	}

	private promptSaveAs(): void {
		const loaded = this.loaded;
		if (!loaded?.policy.edit || !loaded.policy.copy || !loaded.policy.export || loaded.protected) {
			miNotice("문서 권한으로 다른 이름으로 저장할 수 없어요.");
			return;
		}
		this.editController?.commit();
		new PromptModal(this.app, "다른 이름으로 저장", this.file?.basename ?? "", name => {
			if (this.loaded !== loaded || this.closing) return;
			const path = saveAsPath(loaded.path, name);
			if (!path) { miNotice("같은 폴더에 저장할 새 파일 이름을 입력하세요."); return; }
			void this.saveAs(loaded, path);
		}, "새 파일 이름").open();
	}

	private async saveAs(loaded: LoadedDeck, path: string): Promise<void> {
		if (this.saving && !await this.saving) return;
		if (this.loaded !== loaded || this.closing) return;
		this.viewer?.commitNotes();
		if (this.viewer?.hasNotesInput) {
			miNotice("발표자 노트를 반영하지 못했어요. 내용을 복사해 두고 원본을 확인하세요.");
			return;
		}
		const position = this.deckEditor?.history.position;
		const version = loaded.pkg.version;
		try {
			const copy = await createUnique(this.app.vault, path, loaded.pkg.toZip(), true);
			if (this.loaded !== loaded || this.closing || version !== loaded.pkg.version || this.editController?.hasInput || this.viewer?.hasNotesInput) {
				miNotice("새 파일을 저장했어요. 이후 편집 내용은 현재 탭에서 확인하세요.");
				return;
			}
			// FileView saves on unload. The snapshot belongs only to the new file.
			const previous = this.savedPosition;
			this.savedPosition = position;
			try {
				await this.leaf.openFile(copy, { active: true });
			} catch {
				if (this.loaded === loaded) this.savedPosition = previous;
				miNotice("새 파일을 저장했지만 열지 못했어요. 파일 목록에서 다시 여세요.");
			}
		} catch {
			miNotice("저장하지 못했어요. 같은 이름의 파일과 폴더 권한을 확인하세요.");
		}
	}

	undo(): void {
		this.pasteOptions?.remove();
		this.viewer?.commitNotes();
		if (this.editController?.history("undo")) return;
		this.deckEditor?.undo();
	}

	redo(): void {
		this.viewer?.commitNotes();
		if (this.editController?.history("redo")) return;
		this.deckEditor?.redo();
	}

	// ---------------------------------------------------------------- save

	async flushForMove(): Promise<boolean> {
		this.viewer?.commitNotes();
		if (this.closing) return false;
		this.editController?.commit();
		if (this.saving && !await this.saving) return false;
		if (this.hasUnsavedChanges) await this.save();
		return !this.closing && !this.hasUnsavedChanges && !this.editController?.isEditing && !this.viewer?.hasNotesInput;
	}

	async save(): Promise<void> {
		this.viewer?.commitNotes();
		if (!this.loaded?.policy.edit || this.closing) return;
		this.editController?.commit();
		if (this.saving) {
			this.saveRequested = true;
			await this.saving;
			return;
		}
		if (!this.hasUnsavedChanges) { miNotice(t("notice.noChanges")); return; }
		this.saving = this.savePending(this.loaded).finally(() => { this.saving = null; this.publishStatus(); });
		this.publishStatus();
		await this.saving;
	}

	private async savePending(loaded: LoadedDeck): Promise<boolean> {
		// A second Ctrl+S can commit another edit while the first snapshot is on disk I/O.
		do {
			this.saveRequested = false;
			if (!await this.writeDeck(loaded, false)) return false;
		} while (this.saveRequested && this.hasUnsavedChanges && !this.closing);
		if (!this.closing) miNotice(this.hasUnsavedChanges ||
			this.editController?.hasInput || this.viewer?.hasNotesInput
			? "이전 편집을 저장했어요. 새 변경은 다시 저장하세요." : t("notice.saved"));
		return true;
	}

	/** FileView, plugin unload and quit may all request the same close. */
	closeDeck(): Promise<void> {
		if (!this.closing) {
			this.closing = this.finishClose().finally(() => { this.closing = null; });
		}
		return this.closing;
	}

	private async finishClose(): Promise<void> {
		const loaded = this.loaded;
		let canWrite = true;
		while (loaded) {
			this.viewer?.commitNotes();
			this.editController?.commit();
			if (this.saving) {
				canWrite = await this.saving;
				continue;
			}
			if (this.viewer?.hasNotesInput) {
				const message = "발표자 노트를 반영하지 못했어요. 내용을 복사해 두고 원본을 확인하세요.";
				miNotice(message, 10000);
				throw new Error(message);
			}
			if (!this.hasUnsavedChanges) break;
			if (canWrite && await this.writeDeck(loaded, true)) continue;
			canWrite = false;
			if (loaded.protected || !loaded.policy.export || !loaded.policy.edit) {
				miNotice("저장하지 못했어요. 문서 권한과 원본을 확인하세요.", 10000);
				return;
			}
			const version = loaded.pkg.version;
			try {
				const now = new Date();
				const pad = (n: number) => String(n).padStart(2, "0");
				const stamp = now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate())
					+ " " + pad(now.getHours()) + pad(now.getMinutes());
				const path = loaded.path.replace(/\.pptx$/i, "") + " (수정본 " + stamp + ").pptx";
				const copy = await createUnique(this.app.vault, path, loaded.pkg.toZip());
				miNotice(copy.name + " 파일로 저장했어요.", 10000);
			} catch (error) {
				miNotice("수정본을 저장하지 못했어요. 폴더 권한과 공간을 확인하세요.", 10000);
				throw error;
			}
			if (version === loaded.pkg.version && !this.editController?.hasInput && !this.viewer?.hasNotesInput) break;
		}
		this.teardown();
		this.contentEl.empty();
	}

	private async writeDeck(loaded: LoadedDeck, closing: boolean): Promise<boolean> {
		const position = this.deckEditor?.history.position;
		const version = loaded.pkg.version;
		try {
			const bytes = loaded.pkg.toZip();
			const undo = await loaded.save(bytes);
			this.savedPosition = position;
			if (version === loaded.pkg.version) loaded.pkg.clearDirty();
			this.viewer?.setDirty(this.hasUnsavedChanges || !!this.editController?.hasInput);
			this.scheduleUi();
			if (closing && undo) this.notifySaved(loaded.path, undo);
			else if (closing) miNotice(t("notice.saved"));
			return true;
		} catch (error) {
			if (closing || this.closing) return false;
			const message = !loaded.protected && error instanceof Error && error.message.includes("변경되었어요")
				? error.message : "권한과 원본 변경 여부를 확인한 뒤 다시 시도하세요.";
			miNotice(t("notice.saveFailed", { message }), 8000);
			return false;
		}
	}

	private notifySaved(path: string, undo: () => Promise<void>): void {
		const message = document.createDocumentFragment();
		const button = document.createElement("button");
		button.textContent = "되돌리기";
		message.append("닫으면서 저장했어요. " + path.split("/").pop() + " ", button);
		const notice = miNotice(message, 10000);
		button.onclick = async () => {
			button.disabled = true;
			try {
				await undo();
				miNotice("닫기 전 파일로 되돌렸어요.");
			} catch {
				miNotice("되돌리지 못했어요. 원본 변경 여부와 권한을 확인하세요.", 8000);
			} finally {
				notice.hide();
			}
		};
	}

	async exportCurrentSlide(): Promise<void> {
		if (!this.loaded || !this.viewer) return;
		this.editController?.commit();
		await exportOffice(this.app, this.loaded, this.viewer.currentSlideNumber - 1);
	}

	get hasUnsavedChanges(): boolean {
		return !!this.loaded?.pkg.isDirty && this.deckEditor?.history.position !== this.savedPosition;
	}

	private teardown(): void {
		this.unwatchStatus?.();
		this.unwatchStatus = undefined;
		this.generation++;
		this.previousPaste = undefined;
		this.pasteOptions?.remove();
		this.pasteOptions = undefined;
		this.savedPosition = undefined;
		if (this.idle) window.cancelIdleCallback(this.idle);
		for (const type of ["copy", "cut", "dragstart"]) this.contentEl.removeEventListener(type, this.preventCopy, true);
		if (this.loaded && !this.loaded.policy.cache) {
			clearClipboard();
			clearCopiedFormat();
		}
		this.deckEditor?.history.clear();
		this.loaded?.pkg.dispose();
		this.presenter?.close();
		this.presenter = null;
		this.contentEl.removeEventListener("contextmenu", this.preventMediaMenu, true);
		this.contentEl.removeEventListener("keydown", this.onKeyDown, { capture: true });
		this.contentEl.removeEventListener("dblclick", this.onContentDoubleClick, true);
		this.contentEl.removeEventListener("paste", this.onPaste, { capture: true });
		this.selectionPane?.destroy();
		this.selectionPane = null;
		this.sideSplitter?.destroy();
		this.sideSplitter = null;
		this.inspectorPane?.destroy();
		this.inspectorPane = null;
		this.contextToolbar?.destroy();
		this.contextToolbar = null;
		this.viewer?.destroy();
		this.ribbon?.destroy();
		this.viewer = null;
		this.ribbon = null;
		this.editController = null;
		this.shapeEditor = null;
		this.guides = null;
		this.crop = null;
		this.deckEditor = null;
		this.selection.clear();
		this.tableSelection.clear();
		this.activeSlideEl = null;
		this.loaded = null;
		this.publishStatus();
		if (this.uiFrame) window.cancelAnimationFrame(this.uiFrame);
		this.uiFrame = 0;
	}
}
