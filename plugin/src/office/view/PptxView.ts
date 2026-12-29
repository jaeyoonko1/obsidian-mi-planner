import { showOwnedMenu } from '../../ui/menu';
import { miNotice } from '../../ui/notice';
import { readClipboard, sameBytes, type PasteData } from "../clipboard/system";
import { paste, pictureOf, type PasteMode } from "../clipboard/paste";
import { SLIDES_FORMAT } from "../clipboard";
import { openEquation } from "../ui/equation";
import { runRegistry } from "../render/renderSlide";
import { FileView, Scope, Menu, type TFile, type WorkspaceLeaf } from "obsidian";
import { loadDeck, createPresentation, exportOffice, imageBytes, type LoadedDeck } from "../source/documents";
import { createUnique, ProtectedDocument } from "../source";
import { clearClipboard } from "../edit/commands";
import { clearCopiedFormat, copyFormatting } from "../edit/formatCommands";
import { parseSlideRef, resolveSlideRef } from "./slideRef";
import { relsPathFor } from "../ooxml/rels";
import { DEFAULT_SETTINGS } from "../settings";
import type { Deck } from "../pptx/types";
import { DeckEditor } from "../edit/DeckEditor";
import { EditController } from "../edit/EditController";
import { Selection } from "../edit/Selection";
import { CropController } from "../edit/CropController";
import { GuideController } from "../edit/GuideController";
import { ShapeEditor } from "../edit/ShapeEditor";
import {
	type CommandContext,
	copySelection,
	cutSelection,
	deleteSelection,
	duplicateSelection,
	groupSelection,
	reorderSelection,
	selectedShapes,
	ungroupSelection,
} from "../edit/commands";
import { restoreTextRange, saveTextRange } from "../edit/textSelection";
import { applyParagraphFormatAt, applyTextFormat, hyperlinkState, setHyperlink, textState } from "../edit/formatCommands";
import { insertPicture, insertTable } from "../edit/insertCommands";
import { TableSelection } from "../edit/tableCommands";
import {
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
	private saving: Promise<boolean> | null = null;
	private closing: Promise<void> | null = null;
	private savedPosition?: symbol;
	private idle = 0;
	private readonly settings = { ...DEFAULT_SETTINGS };
	private showThumbnails = true;

	constructor(leaf: WorkspaceLeaf) {
		super(leaf);
		// Obsidian handles Mod+S before the DOM keydown reaches the editing box.
		this.scope = new Scope(this.app.scope);
		this.scope.register([], "F2", event => {
			if (event.isComposing || event.keyCode === 229 || this.editController?.isEditing) return;
			if (event.target !== this.contentEl.querySelector(".pptx-viewer")) return;
			if (this.shapeEditor?.handleKey(event)) return false;
		});
		this.scope.register(["Mod"], "s", (event) => {
			if (!this.loaded) return;
			if (!event.isComposing && event.keyCode !== 229) void this.save();
			return false;
		});
		// Obsidian's own Mod+D/F/B/I hotkeys also run first and swallow the key.
		for (const key of ["d", "f", "b", "i", "u"]) this.scope.register(["Mod"], key, (event) => {
			this.onKeyDown(event);
			if (event.defaultPrevented) return false;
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
		const generation = this.generation;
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
			this.contentEl.addEventListener("dblclick", this.editEquation, true);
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
				"승인된 문서 소스와 열람 권한을 확인하세요." : "파일 형식과 읽기 권한을 확인하고 다시 여세요." });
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
		void this.closeDeck();
	}

	// --------------------------------------------------------------- build

	private build(onFirstLayout: () => void): void {
		const loaded = this.loaded;
		if (!loaded) return;

		this.deckEditor = new DeckEditor(loaded.pkg, {
			onChanged: (rebuild, parts) => this.afterEdit(rebuild, parts),
		});
		this.savedPosition = this.deckEditor.history.position;

		this.editController = new EditController({
			isEnabled: () => true,
			editor: this.deckEditor,
			onInput: () => {
				this.viewer?.setDirty(true);
				this.scheduleUi();
			},
			onCancelled: () => {
				this.viewer?.setDirty(this.hasUnsavedChanges);
				this.viewer?.invalidate();
			},
			onReturnToShape: () => this.viewer?.focus(),
			onModeChange: (editing) => {
				this.shapeEditor?.setEditing(editing);
				this.scheduleUi();
			},
			onListLevel: (delta, target) =>
				this.run((ctx) =>
					applyParagraphFormatAt(
						ctx,
						target.shapeId,
						target.paragraph,
						{ levelDelta: delta },
						delta > 0 ? "Indent" : "Outdent",
					),
				),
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
			canCrop: () => this.crop?.canCrop() ?? false,
			cropActive: () => this.crop?.active ?? false,
			toggleCrop: () => this.crop?.toggle(),
		});

		const slot = this.contentEl.createDiv({ cls: "pptx-ribbon-slot" });
		slot.toggleClass("is-collapsed", this.settings.ribbonCollapsed);
		this.createViewer(1, onFirstLayout);
	}

	private buildRibbon(): void {
		this.ribbon = new Ribbon(this.contentEl, buildTabs(this.ribbonHost()), {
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
			onReorder: (from, to) => {
				this.run((ctx) => reorderSlide(ctx, from, to));
				this.viewer?.go(to);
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

	/**
	 * Coalesce the chrome refresh into one frame.
	 *
	 * A single edit can otherwise ask the ribbon, the selection pane, the
	 * floating toolbar and the status bar to re-evaluate several times over,
	 * which is exactly the sort of work that turns a keystroke into a stutter.
	 */
	private scheduleUi(): void {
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

	/** A short description of the selection, shown in the status bar. */
	private updateStatus(): void {
		const ctx = this.context();
		if (!ctx || !this.viewer) return;
		const shapes = selectedShapes(ctx);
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
			`${shape.name || shape.kind} · ${Math.round(f.w)} × ${Math.round(f.h)} · ` +
				`${Math.round(f.x)}, ${Math.round(f.y)}`,
		);
	}

	/** Right-clicking a thumbnail. */
	private showSlideMenu(index: number, event: MouseEvent): void {
		const ctx = this.context();
		if (!ctx) return;
		const menu = new Menu();
		this.selection.clear();
		menu.addItem(item => item.setTitle(t("cmd.copy")).setDisabled(!ctx.policy?.copy).onClick(() => this.run(copySelection)));
		menu.addItem(item => item.setTitle(t("cmd.cut")).setDisabled(!ctx.policy?.copy || !canDeleteSlide(ctx)).onClick(() => this.run(cutSelection)));
		menu.addItem(item => item.setTitle(t("cmd.paste")).onClick(() => this.pasteFromClipboard()));
		menu.addSeparator();
		menu.addItem((item) =>
			item
				.setTitle(t("cmd.newSlide"))
				.setIcon("file-plus")
				.onClick(() => this.runSlide((c) => newSlide(c))),
		);
		menu.addItem((item) =>
			item
				.setTitle(t("cmd.duplicateSlide"))
				.setIcon("files")
				.onClick(() => this.runSlide(duplicateCurrentSlide)),
		);
		menu.addSeparator();
		menu.addItem((item) =>
			item
				.setTitle(t("cmd.moveSlideUp"))
				.setIcon("arrow-up")
				.setDisabled(index === 0)
				.onClick(() => this.runSlide((c) => moveCurrentSlide(c, -1))),
		);
		menu.addItem((item) =>
			item
				.setTitle(t("cmd.moveSlideDown"))
				.setIcon("arrow-down")
				.setDisabled(index >= ctx.deck.slides.length - 1)
				.onClick(() => this.runSlide((c) => moveCurrentSlide(c, 1))),
		);
		menu.addSeparator();
		menu.addItem((item) =>
			item
				.setTitle(t("cmd.copyEmbedLink"))
				.setDisabled(!this.loaded?.policy.copy)
				.setIcon("link")
				.onClick(() => this.copyEmbedLink(index)),
		);
		menu.addSeparator();
		menu.addItem((item) =>
			item
				.setTitle(t("cmd.deleteSlide"))
				.setIcon("trash-2")
				.setDisabled(!canDeleteSlide(ctx))
				.onClick(() => this.run(deleteCurrentSlide)),
		);
		showOwnedMenu(this.contentEl.ownerDocument, () => menu.showAtMouseEvent(event));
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
		return { editor, notify: message => miNotice(message), policy: loaded.policy, pkg: loaded.pkg, deck: loaded.deck, slide, selection: this.selection };
	}

	private run(fn: (ctx: CommandContext) => unknown): void {
		if (!this.loaded?.policy.edit) return;
		if (!this.loaded.policy.copy && (fn === copySelection || fn === cutSelection || fn === duplicateSelection || fn === copyFormatting)) {
			miNotice("문서 권한으로 복사할 수 없어요.");
			return;
		}
		// Typing lives only in the DOM until it is committed, so commit it before a
		// command reads the document, then put the selection and the caret back.
		const box = this.editController?.box ?? null;
		const shapeId = box?.closest<HTMLElement>("[data-shape-id]")?.dataset.shapeId;
		const range = box && saveTextRange(box);
		if (box) this.editController?.commit();
		const cell = box?.closest<HTMLElement>("[data-cell-row]")?.dataset;
		const editable = () => shapeId === undefined ? null : !cell ? this.editableBoxOf(shapeId)
			: this.activeSlideEl?.querySelector<HTMLElement>(`[data-shape-id="${CSS.escape(shapeId)}"] [data-cell-row="${cell.cellRow}"][data-cell-col="${cell.cellCol}"] [data-editable="1"]`) ?? null;
		const committed = range ? editable() : null;
		if (committed && range) restoreTextRange(committed, range);
		const ctx = this.context();
		if (!ctx) return;
		try {
			fn(ctx);
		} catch (error) {
			miNotice(t("notice.editFailed", { message: (error as Error).message }), 8000);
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
			isDirty: () => this.hasUnsavedChanges || !!this.editController?.hasInput,
			undo: () => this.undo(),
			redo: () => this.redo(),
			canUndo: () => this.deckEditor?.canUndo ?? false,
			canRedo: () => this.deckEditor?.canRedo ?? false,
			selectAll: () => {
				this.shapeEditor?.selectAll();
				this.scheduleUi();
			},
			pickImage: () => this.pickImage(),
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

	private pickImage(): void {
		new ImagePickerModal(this.app, (file) => {
			void (async () => {
				try {
					const bytes = new Uint8Array(await imageBytes(this.app, file));
					const size = await imageDimensions(bytes, `image/${file.extension}`);
					this.run((ctx) =>
						insertPicture(ctx, {
							bytes,
							extension: file.extension,
							name: file.name,
							width: size?.width,
							height: size?.height,
						}),
					);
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
		const current = hyperlinkState(ctx) ?? "";
		new PromptModal(this.app, t("modal.hyperlink"), current, (value) => {
			this.run((c) => setHyperlink(c, value === "" ? null : value));
		}).open();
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
		new LayoutPickerModal(this.app, layouts, (layout) => {
			this.runSlide((c) => newSlide(c, layout.path));
		}).open();
	}

	// -------------------------------------------------------- context menu

	private showContextMenu(event: MouseEvent): void {
		const ctx = this.context();
		if (!ctx) return;
		const menu = new Menu();
		const shapes = selectedShapes(ctx);
		const hasGroup = shapes.some((s) => s.kind === "group");

		if (shapes.length > 0) {
			menu.addItem((item) =>
				item.setTitle(t("cmd.cut")).setDisabled(!this.loaded?.policy.copy).setIcon("scissors").onClick(() => this.run(cutSelection)),
			);
			menu.addItem((item) =>
				item.setTitle(t("cmd.copy")).setDisabled(!this.loaded?.policy.copy).setIcon("copy").onClick(() => this.run(copySelection)),
			);
			menu.addItem((item) =>
				item
					.setTitle(t("cmd.duplicate"))
					.setIcon("copy-plus")
					.onClick(() => this.run(duplicateSelection)),
			);
			menu.addItem((item) =>
				item.setTitle(t("cmd.delete")).setIcon("trash").onClick(() => this.run(deleteSelection)),
			);
			menu.addSeparator();
			menu.addItem((item) =>
				item
					.setTitle(t("cmd.bringToFront"))
					.setIcon("bring-to-front")
					.onClick(() => this.run((c) => reorderSelection(c, "front"))),
			);
			menu.addItem((item) =>
				item
					.setTitle(t("cmd.sendToBack"))
					.setIcon("send-to-back")
					.onClick(() => this.run((c) => reorderSelection(c, "back"))),
			);
			if (shapes.length > 1 || hasGroup) menu.addSeparator();
			if (shapes.length > 1) {
				menu.addItem((item) =>
					item.setTitle(t("cmd.group")).setIcon("group").onClick(() => this.run(groupSelection)),
				);
			}
			if (hasGroup) {
				menu.addItem((item) =>
					item
						.setTitle(t("cmd.ungroup"))
						.setIcon("ungroup")
						.onClick(() => this.run(ungroupSelection)),
				);
			}
		} else {
			menu.addItem((item) =>
				item
					.setTitle(t("cmd.paste"))
					.setIcon("clipboard-paste")
					.onClick(() => this.pasteFromClipboard()),
			);
			menu.addItem((item) =>
				item
					.setTitle(t("cmd.newSlide"))
					.setIcon("file-plus")
					.onClick(() => this.runSlide((c) => newSlide(c))),
			);
			menu.addItem((item) =>
				item
					.setTitle(t("cmd.deleteSlide"))
					.setIcon("trash-2")
					.setDisabled(!canDeleteSlide(ctx))
					.onClick(() => this.run(deleteCurrentSlide)),
			);
		}
		showOwnedMenu(this.contentEl.ownerDocument, () => menu.showAtMouseEvent(event));
	}

	// ----------------------------------------------------------- shortcuts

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
				this.contentEl.ownerDocument.execCommand("insertText", false, data.text);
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
		const modes: [PasteMode,string][] = [["source","원본 서식 유지"],["destination","대상 테마 사용"],["picture","그림"],["text","텍스트만"]];
		const current = () => this.loaded?.pkg === ctx.pkg && version === ctx.pkg.version && wrap.isConnected;
		for (const [mode, label] of modes) {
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

	private editEquation = (event: MouseEvent): void => {
		const span = (event.target as Element).closest<HTMLElement>(".pptx-math");
		if (!span || !this.activeSlideEl?.contains(span) || !span.closest('[data-editable="1"]')) return;
		const existing = runRegistry.get(span)?.equation;
		if (!existing) return;
		event.preventDefault();
		event.stopPropagation();
		this.equation(existing);
	};

	private onKeyDown = (event: KeyboardEvent): void => {
		if (event.isComposing || event.keyCode === 229) return;
		if (event.altKey && (event.code === "Equal" || event.key === "=")) {
			event.preventDefault();
			event.stopPropagation();
			this.equation();
			return;
		}
		if (!(event.metaKey || event.ctrlKey)) return;
		const key = event.key.toLowerCase();
		if (!this.loaded?.policy.copy && (key === "x" || key === "c")) {
			this.preventCopy(event);
			return;
		}
		if ((event.target as Element).closest(".pptx-equation")) return;
		if (key === "v" && !this.loaded?.policy.edit) {
			event.preventDefault();
			event.stopPropagation();
			miNotice("읽기 전용 문서에는 붙여넣을 수 없어요.");
			return;
		}
		if ((event.target as Element).closest("input,textarea")) return;
		if (key === "v") {
			if (this.pasteFromClipboard()) { event.preventDefault(); event.stopPropagation(); }
			return;
		}
		if (!this.loaded?.policy.edit && key === "c" && this.loaded?.policy.copy && this.viewer) {
			if (!this.contentEl.ownerDocument.getSelection()?.isCollapsed) return;
			event.preventDefault();
			event.stopPropagation();
			const { pkg, policy, deck } = this.loaded;
			const slide = deck.slides[this.viewer.currentSlideNumber - 1];
			try {
				copySelection({ pkg, policy, slide, selection: new Selection() });
			} catch {
				miNotice("슬라이드를 복사할 수 없어요. 연결된 파일을 확인하세요.");
			}
			return;
		}
		if (!this.loaded?.policy.edit && key !== "f" && key !== "s") return;

		// Saving works even mid-edit; everything else would fight the caret.
		if (key === "s" && event.shiftKey && !this.loaded?.policy.export) {
			event.preventDefault();
			event.stopImmediatePropagation();
			miNotice("문서 권한으로 다른 이름으로 저장할 수 없어요.");
			return;
		}
		if (key === "s" && !event.defaultPrevented && !event.altKey && !event.shiftKey) {
			event.preventDefault();
			event.stopPropagation();
			void this.save();
			return;
		}
		const style = ({ b: "bold", i: "italic", u: "underline" } as const)[key];
		if (style && !event.shiftKey && !event.altKey) {
			event.preventDefault();
			event.stopPropagation();
			this.run((ctx) => applyTextFormat(ctx, { [style]: !(textState(ctx)?.[style] ?? false) }, t(`cmd.${style}`)));
			return;
		}
		if (this.editController?.isEditing) return;

		const handlers: Record<string, () => void> = {
			z: () => (event.shiftKey ? this.redo() : this.undo()),
			y: () => this.redo(),
			c: () => this.run(copySelection),
			x: () => this.run(cutSelection),
			d: () => this.selection.isEmpty ? this.runSlide(duplicateCurrentSlide) : this.run(duplicateSelection),
			a: () => {
				this.shapeEditor?.selectAll();
				this.scheduleUi();
			},
			f: () => this.openFindReplace(),
		};
		const handler = handlers[key];
		if (!handler) return;
		event.preventDefault();
		event.stopPropagation();
		handler();
	};

	undo(): void {
		this.editController?.commit();
		this.deckEditor?.undo();
	}

	redo(): void {
		this.editController?.commit();
		this.deckEditor?.redo();
	}

	// ---------------------------------------------------------------- save

	async flushForMove(): Promise<boolean> {
		if (this.closing) return false;
		this.editController?.commit();
		if (this.saving && !await this.saving) return false;
		if (this.hasUnsavedChanges) await this.save();
		return !this.closing && !this.hasUnsavedChanges && !this.editController?.isEditing;
	}

	async save(): Promise<void> {
		if (!this.loaded?.policy.edit || this.closing) return;
		this.editController?.commit();
		if (this.saving) { await this.saving; return; }
		if (!this.hasUnsavedChanges) { miNotice(t("notice.noChanges")); return; }
		this.saving = this.writeDeck(this.loaded, false).finally(() => { this.saving = null; });
		await this.saving;
	}

	/** FileView, plugin unload and quit may all request the same close. */
	closeDeck(): Promise<void> {
		if (!this.closing) {
			this.closing = this.finishClose().finally(() => { this.closing = null; });
		}
		return this.closing;
	}

	private async finishClose(): Promise<void> {
		this.editController?.commit();
		const loaded = this.loaded;
		// A rejected in-flight write already saved the latest edit as a conflict copy.
		const canContinue = !this.saving || await this.saving;
		if (canContinue && loaded && this.hasUnsavedChanges) await this.writeDeck(loaded, true);
		this.teardown();
		this.contentEl.empty();
	}

	private async writeDeck(loaded: LoadedDeck, closing: boolean): Promise<boolean> {
		const position = this.deckEditor?.history.position;
		const version = loaded.pkg.version;
		let bytes: Uint8Array | undefined;
		try {
			bytes = loaded.pkg.toZip();
			const undo = await loaded.save(bytes);
			this.savedPosition = position;
			if (version === loaded.pkg.version) loaded.pkg.clearDirty();
			this.viewer?.setDirty(this.hasUnsavedChanges || !!this.editController?.hasInput);
			this.scheduleUi();
			if (closing && undo) this.notifySaved(undo);
			else miNotice(t("notice.saved"));
			return true;
		} catch (error) {
			if (closing || this.closing) {
				if (!loaded.protected && loaded.policy.export && loaded.policy.edit && bytes) {
					try {
						const now = new Date();
						const pad = (n: number) => String(n).padStart(2, "0");
						const stamp = now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate())
							+ " " + pad(now.getHours()) + pad(now.getMinutes());
						const path = loaded.path.replace(/\.pptx$/i, " (수정본 " + stamp + ").pptx");
						const copy = await createUnique(this.app.vault, path, version === loaded.pkg.version ? bytes : loaded.pkg.toZip());
						miNotice(copy.name + " 파일로 저장했어요.", 10000);
						return false;
					} catch {
						miNotice("수정본을 저장하지 못했어요. 폴더 권한과 공간을 확인하세요.", 10000);
						return false;
					}
				}
				miNotice("저장하지 못했어요. 문서 권한과 원본을 확인하세요.", 10000);
				return false;
			}
			const message = !loaded.protected && error instanceof Error && error.message.includes("변경되었어요")
				? error.message : "권한과 원본 변경 여부를 확인한 뒤 다시 시도하세요.";
			miNotice(t("notice.saveFailed", { message }), 8000);
			return false;
		}
	}

	private notifySaved(undo: () => Promise<void>): void {
		const message = document.createDocumentFragment();
		const button = document.createElement("button");
		button.textContent = "되돌리기";
		message.append("닫으면서 저장했어요. ", button);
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
		this.contentEl.removeEventListener("dblclick", this.editEquation, true);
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
		if (this.uiFrame) window.cancelAnimationFrame(this.uiFrame);
		this.uiFrame = 0;
	}
}
