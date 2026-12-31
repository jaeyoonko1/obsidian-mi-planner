import { setIcon } from "obsidian";
import { t } from "../i18n";
import type { EditController } from "../edit/EditController";
import type { ShapeEditor } from "../edit/ShapeEditor";
import type { PptxPackage } from "../pptx/package";
import type { Deck } from "../pptx/types";
import { speakerNotes } from "../edit/slideCommands";
import { renderSlide } from "./renderSlide";

export interface DeckViewerOptions {
	deck: Deck;
	pkg: PptxPackage;
	/** Thumbnail rail and speaker notes are hidden in compact (embed) mode. */
	compact: boolean;
	/** Full tabs reserve chrome until the fitted slide has painted. */
	onFirstLayout?: () => void;
	showThumbnails: boolean;
	showNotes: boolean;
	onNotesInput?: () => void;
	onNotesCommit?: (value: string) => boolean;
	fitMode: "page" | "width";
	/** Fixed slide to show, disabling navigation. */
	pinnedSlide?: number;
	/**
	 * "toolbar" puts navigation and zoom in a bar above the slide, which is what
	 * embeds want. "status" puts them in a slim bar underneath, leaving the top of
	 * the pane to the ribbon.
	 */
	chrome: "toolbar" | "status" | "none";
	/** Called when the visible slide changes, before the new one is shown. */
	onSlideChange?: (index: number) => void;
	/** Called after a slide is rendered and mounted. */
	onRendered?: (slideEl: HTMLElement | null) => void;
	/** Dragging a thumbnail onto another position. */
	onReorder?: (from: number, gap: number) => void;
	onThumbnailKey?: (command: "new" | "delete" | "move", delta: number) => void;
	hasShapeSelection?: () => boolean;
	/** Right-clicking a thumbnail. */
	onThumbnailMenu?: (index: number, event: MouseEvent) => void;
	/** Zoom, scroll or resize: anything that moves the slide on screen. */
	onViewportChanged?: () => void;
	/** Show rulers around the slide, which is also how guides are created. */
	showRulers?: boolean;
	/** Reserve a column on the right for the selection pane. */
	sidePane?: boolean;
	/** Its width in pixels, and where a drag on its edge reports the new one. */
	sidePaneWidth?: number;
	onSidePaneWidth?: (width: number) => void;
	/** Dragging out of a ruler, with the slide coordinate the drag started at. */
	onRulerDrag?: (
		orientation: "horz" | "vert",
		position: number,
		event: PointerEvent,
	) => void;
	onExportPng?: (slideIndex: number) => void;
	onSave?: () => void;
	/** Start a slide show from the given slide, counting from zero. */
	onPresent?: (slideIndex: number) => void;
	/** Supplied only where editing is allowed, i.e. the full file view. */
	editor?: EditController;
	shapeEditor?: ShapeEditor;
}

const ZOOM_STEPS = [0.25, 0.35, 0.5, 0.75, 1, 1.25, 1.5, 2, 3];

/** Side pane widths: narrow enough to be a strip, wide enough to read XML in. */
const RAIL_KEY = "mi-office.thumbnailWidth";
const SIDE_DEFAULT = 260;
const SIDE_MIN = 160;
const SIDE_MAX = 720;

const clampSideWidth = (width: number): number =>
	Math.max(SIDE_MIN, Math.min(SIDE_MAX, Math.round(width)));

/**
 * The deck viewer UI. Slides render once at native size and are scaled with a
 * CSS transform, so zooming and resizing never re-parse or re-layout the deck.
 */
export class DeckViewer {
	private readonly root: HTMLElement;
	private readonly options: DeckViewerOptions;
	private readonly slideCache = new Map<number, HTMLElement>();
	private deck: Deck;

	private stageEl!: HTMLElement;
	private canvasEl!: HTMLElement;
	private railEl: HTMLElement | null = null;
	private notesEl: HTMLElement | null = null;
	private notesInput?: HTMLTextAreaElement;
	private counterEl: HTMLElement | null = null;
	private zoomLabelEl: HTMLElement | null = null;
	private saveButtonEl: HTMLElement | null = null;
	private dirtyEl: HTMLElement | null = null;
	private statusEl: HTMLElement | null = null;
	private sidePaneEl: HTMLElement | null = null;
	private sideResizerEl: HTMLElement | null = null;
	private sideDrag: { pointerId: number; startX: number; startWidth: number } | null = null;
	private rulerH: HTMLElement | null = null;
	private rulerV: HTMLElement | null = null;

	private resizeObserver: ResizeObserver | null = null;
	private thumbObserver: IntersectionObserver | null = null;

	private index = 0;
	private anchor = 0;
	private selected = new Set<number>([0]);
	/** null means "fit to the pane"; a number is an explicit zoom factor. */
	private zoom: number | null = null;
	private notesVisible: boolean;

	constructor(containerEl: HTMLElement, options: DeckViewerOptions) {
		this.options = options;
		this.deck = options.deck;
		this.notesVisible = options.showNotes && !options.compact;
		this.root = containerEl.createDiv({ cls: "pptx-viewer" });
		if (options.compact) this.root.addClass("is-compact");
		this.index = Math.max(0, Math.min(this.lastIndex, (options.pinnedSlide ?? 1) - 1));
		this.anchor = this.index;
		this.selected = new Set([this.index]);
		this.build();
	}

	private get lastIndex(): number {
		return Math.max(0, this.deck.slides.length - 1);
	}

	get currentSlideNumber(): number {
		return this.index + 1;
	}

	private build(): void {
		if (this.options.chrome === "toolbar") this.buildToolbar();

		const body = this.root.createDiv({ cls: "pptx-body" });

		if (this.options.showThumbnails && !this.options.compact && this.deck.slides.length) {
			this.railEl = body.createDiv({ cls: "pptx-rail" });
			this.buildRailResizer(body, this.railEl);
		}

		const area = body.createDiv({ cls: "pptx-canvas-area" });
		this.stageEl = area.createDiv({ cls: "pptx-stage" });
		if (this.options.showRulers && !this.options.compact) this.stageEl.addClass("has-rulers");
		this.canvasEl = this.stageEl.createDiv({ cls: "pptx-canvas" });
		this.options.shapeEditor?.attachBackdrop(this.stageEl);
		this.stageEl.addEventListener("pointerdown", () => {
			if (this.selected.size > 1) {
				this.selected = new Set([this.index]);
				this.anchor = this.index;
				this.highlightThumbnail();
			}
			if (!this.options.editor?.isEditing && this.root.ownerDocument.activeElement !== this.root) this.focus();
		}, true);

		if (this.options.sidePane && !this.options.compact) {
			this.sideResizerEl = body.createDiv({ cls: "pptx-side-resizer" });
			this.sideResizerEl.addEventListener("pointerdown", this.onSideResizeStart);
			// Double-clicking a divider putting it back where it started is the
			// convention everywhere else that has one.
			this.sideResizerEl.addEventListener("dblclick", () => this.setSideWidth(SIDE_DEFAULT));
			this.sidePaneEl = body.createDiv({ cls: "pptx-side" });
			this.sidePaneEl.setCssStyles({
				flexBasis: `${clampSideWidth(this.options.sidePaneWidth ?? SIDE_DEFAULT)}px`,
			});
		}

		if (!this.options.compact) {
			this.notesEl = this.root.createDiv({ cls: "pptx-notes" });
			this.notesEl.toggleClass("is-hidden", !this.notesVisible);
		}
		if (this.options.chrome === "status") {
			const bar = this.root.createDiv({ cls: "pptx-statusbar" });
			if (!this.options.onFirstLayout) this.buildStatusBar(bar);
		}

		this.root.tabIndex = 0;
		if (!this.options.editor) this.root.addEventListener("keydown", this.handleKey);
		this.stageEl.addEventListener("wheel", this.onWheel, { passive: false });
		this.stageEl.addEventListener("scroll", this.onViewportChanged, { passive: true });

		let firstLayout = this.options.onFirstLayout;
		this.resizeObserver = new ResizeObserver(([entry]) => {
			const { width, height } = entry.contentRect;
			if (!width || !height) return;
			this.available = {width, height};
			this.applyScale();
			firstLayout?.();
			firstLayout = undefined;
		});
		this.resizeObserver.observe(this.stageEl);

		this.showSlide(this.index);
	}

	/** A slim bar under the slide: where it is, how big it is, notes on or off. */
	private buildStatusBar(bar: HTMLElement): void {
		const nav = bar.createDiv({ cls: "pptx-toolbar-group" });
		this.iconButton(nav, "chevron-left", t("nav.previous"), () => this.go(this.index - 1));
		this.counterEl = nav.createSpan({ cls: "pptx-counter" });
		this.iconButton(nav, "chevron-right", t("nav.next"), () => this.go(this.index + 1));

		this.statusEl = bar.createSpan({ cls: "pptx-status" });
		if (this.options.editor) {
			this.dirtyEl = bar.createSpan();
			this.dirtyEl.setAttribute("role", "status");
		}

		const right = bar.createDiv({ cls: "pptx-toolbar-group pptx-toolbar-right" });
		if (this.options.onPresent) {
			this.iconButton(right, "presentation", t("cmd.present"), () =>
				this.options.onPresent?.(this.index),
			);
		}
		this.iconButton(right, "sticky-note", t("notes.toggle"), () => this.toggleNotes());
		this.iconButton(right, "zoom-out", t("zoom.out"), () => this.stepZoom(-1));
		const zoom = right.createEl("input", { cls: "pptx-zoom-label" });
		this.zoomLabelEl = zoom;
		zoom.inputMode = "decimal";
		zoom.setAttribute("aria-label", "배율 (%)");
		zoom.addEventListener("focus", () => { zoom.value = String(Math.round(this.lastScale * 100)); zoom.select(); });
		zoom.addEventListener("keydown", event => {
			if (event.isComposing || event.keyCode === 229) return;
			if (event.key === "Escape") zoom.value = "";
			if (event.key === "Enter" || event.key === "Escape") {
				event.preventDefault();
				this.focus();
			}
		});
		zoom.addEventListener("blur", () => {
			const percent = Number(zoom.value.trim().replace(/%$/, ""));
			if (percent >= 5 && percent <= 600 && percent !== Math.round(this.lastScale * 100)) this.setZoom(percent / 100);
			this.updateZoomLabel();
		});
		this.iconButton(right, "zoom-in", t("zoom.in"), () => this.stepZoom(1));
		this.iconButton(right, "maximize", t("zoom.fit"), () => this.setZoom(null));
	}

	private updateZoomLabel(): void {
		const label = this.zoomLabelEl;
		if (!label || label.ownerDocument.activeElement === label) return;
		const text = Math.round(this.lastScale * 100) + "%";
		if (label.tagName === "INPUT") (label as HTMLInputElement).value = text;
		else label.setText(text);
	}

	private buildToolbar(): void {
		const bar = this.root.createDiv({ cls: "pptx-toolbar" });
		const nav = bar.createDiv({ cls: "pptx-toolbar-group" });

		if (this.options.pinnedSlide === undefined && this.deck.slides.length > 1) {
			this.iconButton(nav, "chevron-left", t("nav.previous"), () => this.go(this.index - 1));
			this.counterEl = nav.createSpan({ cls: "pptx-counter" });
			this.iconButton(nav, "chevron-right", t("nav.next"), () => this.go(this.index + 1));
		} else {
			this.counterEl = nav.createSpan({ cls: "pptx-counter" });
		}

		const zoomGroup = bar.createDiv({ cls: "pptx-toolbar-group" });
		this.iconButton(zoomGroup, "zoom-out", t("zoom.out"), () => this.stepZoom(-1));
		this.zoomLabelEl = zoomGroup.createEl("button", { cls: "pptx-zoom-label" });
		this.zoomLabelEl.addEventListener("click", () => this.setZoom(null));
		this.zoomLabelEl.setAttribute("aria-label", t("zoom.fit"));
		this.iconButton(zoomGroup, "zoom-in", t("zoom.in"), () => this.stepZoom(1));
		this.iconButton(zoomGroup, "maximize", t("zoom.fit"), () => this.setZoom(null));

		const actions = bar.createDiv({ cls: "pptx-toolbar-group pptx-toolbar-right" });
		if (!this.options.compact) {
			this.iconButton(actions, "sticky-note", t("notes.toggle"), () => this.toggleNotes());
		}
		if (this.options.onSave) {
			this.saveButtonEl = this.iconButton(actions, "save", t("cmd.save"), () =>
				this.options.onSave?.(),
			);
			this.saveButtonEl.addClass("pptx-save");
		}
		if (this.options.onExportPng) {
			this.iconButton(actions, "image-down", t("cmd.exportPngTooltip"), () =>
				this.options.onExportPng?.(this.currentSlideNumber),
			);
		}

	}

	private iconButton(
		parent: HTMLElement,
		icon: string,
		label: string,
		onClick: () => void,
	): HTMLElement {
		const btn = parent.createEl("button", { cls: "pptx-btn clickable-icon" });
		setIcon(btn, icon);
		btn.setAttribute("aria-label", label);
		btn.addEventListener("click", (e) => {
			e.preventDefault();
			onClick();
		});
		return btn;
	}

	mountChrome(): void {
		const bar = this.root.querySelector<HTMLElement>(".pptx-statusbar");
		if (bar && !bar.hasChildNodes()) {
			this.buildStatusBar(bar);
			this.counterEl?.setText(`${this.index + 1} / ${this.deck.slides.length}`);
			this.updateZoomLabel();
		}
		if (this.options.showRulers && !this.options.compact && !this.rulerH) {
			this.buildRulers(this.stageEl.parentElement!);
			this.paintRulers();
		}
		this.observeThumbnails();
	}

	private thumbnailsReady = false;

	observeThumbnails(): void {
		this.thumbnailsReady = true;
		if (!this.thumbObserver) this.buildRail();
		this.highlightThumbnail();
	}

	private buildRailResizer(body: HTMLElement, rail: HTMLElement): void {
		const handle = body.createEl("button", {cls:"pptx-side-resizer pptx-rail-resizer"});
		handle.setAttribute("aria-label", "축소판 너비 조절");
		const setWidth = (width: number) => {
			rail.style.flexBasis = Math.min(400, Math.max(96, Math.round(width))) + "px";
		};
		try {
			const saved = Number(window.localStorage.getItem(RAIL_KEY));
			if (saved > 0) setWidth(saved);
		} catch { /* Storage is unavailable in sandboxed previews. */ }
		const remember = () => {
			try { window.localStorage.setItem(RAIL_KEY, String(rail.offsetWidth)); }
			catch { /* Resizing still works for this view without persistent storage. */ }
		};
		handle.addEventListener("pointerdown", event => {
			if (event.button !== 0) return;
			event.preventDefault();
			const origin = event.clientX, start = rail.offsetWidth;
			handle.setPointerCapture(event.pointerId);
			handle.addClass("is-dragging");
			handle.onpointermove = move => setWidth(start + move.clientX - origin);
			handle.onlostpointercapture = () => {
				handle.onpointermove = null;
				handle.removeClass("is-dragging");
				remember();
			};
		});
		handle.addEventListener("keydown", event => {
			if (event.isComposing || event.keyCode === 229 || !["ArrowLeft","ArrowRight"].includes(event.key)) return;
			event.preventDefault();
			event.stopPropagation();
			setWidth(rail.offsetWidth + (event.key === "ArrowLeft" ? -8 : 8));
			remember();
		});
		this.railResize = new ResizeObserver(() => {
			const frames = rail.querySelectorAll<HTMLElement>(".pptx-thumb.is-visible .pptx-thumb-frame");
			const widths = Array.from(frames, frame => frame.clientWidth);
			frames.forEach((frame,i) => {
				const scale = widths[i] / this.deck.width;
				frame.style.height = this.deck.height * scale + "px";
				const slide = frame.firstElementChild as HTMLElement | null;
				if (slide) slide.style.transform = "scale(" + scale + ")";
			});
		});
		this.railResize.observe(rail);
	}

	private railResize?: ResizeObserver;

	private buildRail(): void {
		const rail = this.railEl;
		if (!rail) return;
		this.thumbObserver = new IntersectionObserver(
			(entries) => {
				const widths = entries.map(entry => entry.isIntersecting
					? entry.target.querySelector<HTMLElement>(".pptx-thumb-frame")?.clientWidth : undefined);
				for (const [i, entry] of entries.entries()) {
					const el = entry.target as HTMLElement;
					el.toggleClass("is-fully-visible", entry.intersectionRatio >= 1);
					el.toggleClass("is-visible", entry.isIntersecting);
					if (!entry.isIntersecting) {
						el.querySelector(".pptx-thumb-frame")?.replaceChildren();
						continue;
					}
					this.fillThumbnail(el, widths[i]);
				}
			},
			{ root: rail, threshold: [0, 1] },
		);

		this.deck.slides.forEach((slide, i) => {
			const item = rail.createEl("button", { cls: "pptx-thumb", attr: { type: "button" } });
			item.dataset.index = String(i);
			item.setAttribute(
				"aria-label",
				t("view.slideLabel", { n: slide.index }),
			);
			const label = item.createDiv({ cls: "pptx-thumb-label" });
			label.createSpan({ cls: "pptx-thumb-number", text: String(slide.index) });
			item.createDiv({ cls: "pptx-thumb-frame" });
			item.addEventListener("focus", () => this.options.shapeEditor?.clearSelection());
			item.addEventListener("click", event => this.selectThumbnail(i, event.shiftKey, event.ctrlKey || event.metaKey));
			item.addEventListener("contextmenu", (event) => {
				event.preventDefault();
				if (!this.selected.has(i)) this.selectThumbnail(i);
				else {
					this.options.shapeEditor?.clearSelection();
					this.go(i,true);
					item.focus({preventScroll:true});
				}
				this.options.onThumbnailMenu?.(i, event);
			});
			if (this.options.onReorder) this.makeThumbDraggable(item);
			if (this.thumbnailsReady) this.thumbObserver?.observe(item);
		});
	}

	get selectedSlidePaths(): string[] {
		return [...this.selected].sort((a,b) => a-b).map(i => this.deck.slides[i].partPath);
	}

	private focusThumbnail(): void {
		(this.railEl?.children[this.index] as HTMLElement | undefined)?.focus({preventScroll:true});
	}

	private selectThumbnail(index: number, extend = false, toggle = false): void {
		this.options.shapeEditor?.clearSelection();
		index = Math.max(0, Math.min(this.lastIndex, index));
		if (extend) {
			if (!toggle) this.selected.clear();
			for (let i = Math.min(index, this.anchor); i <= Math.max(index, this.anchor); i++) this.selected.add(i);
		} else {
			if (toggle && this.selected.has(index) && this.selected.size > 1) {
				this.selected.delete(index);
				index = this.selected.has(this.index) ? this.index : [...this.selected].pop()!;
			} else {
				if (!toggle) this.selected.clear();
				this.selected.add(index);
			}
			this.anchor = index;
		}
		this.go(index, true);
		this.focusThumbnail();
	}

	selectAllThumbnails(): void {
		this.selected = new Set(this.deck.slides.map((_, i) => i));
		this.highlightThumbnail();
	}

	/**
	 * Rulers along the top and left edge.
	 *
	 * They double as the place guides come from: dragging out of a ruler is the
	 * gesture people already know, so no separate "add guide" step is needed.
	 */
	private buildRulers(area: HTMLElement): void {
		this.rulerH = area.createDiv({ cls: "pptx-ruler pptx-ruler-h" });
		this.rulerV = area.createDiv({ cls: "pptx-ruler pptx-ruler-v" });
		for (const [el, orientation] of [
			[this.rulerH, "vert"],
			[this.rulerV, "horz"],
		] as const) {
			el.addEventListener("pointerdown", (event) => {
				const position = this.rulerCoordinate(orientation, event);
				if (position !== null) this.options.onRulerDrag?.(orientation, position, event);
			});
		}
	}

	/** Where in slide coordinates a ruler was pressed. */
	private rulerCoordinate(orientation: "horz" | "vert", event: PointerEvent): number | null {
		const slide = this.canvasEl.firstElementChild as HTMLElement | null;
		if (!slide) return null;
		const rect = this.canvasEl.getBoundingClientRect();
		const scale = Math.max(this.lastScale, 0.05);
		return orientation === "vert"
			? (event.clientX - rect.left) / scale
			: (event.clientY - rect.top) / scale;
	}

	/** Redraw ruler ticks for the current zoom and slide position. */
	private paintRulers(): void {
		const slide = this.canvasEl.firstElementChild as HTMLElement | null;
		if (!slide || !this.rulerH || !this.rulerV) return;
		const scale = Math.max(this.lastScale, 0.05);
		const slideRect = this.canvasEl.getBoundingClientRect();

		// Choose a spacing that keeps major ticks at least 60 screen pixels apart.
		const pxPerCm = 96 / 2.54;
		const step = [1, 2, 5, 10, 20, 50].find(cm => cm * pxPerCm * scale >= 60) ?? 50;

		for (const [el, horizontal, size, rect] of [
			[this.rulerH, true, this.deck.width, this.rulerH.getBoundingClientRect()],
			[this.rulerV, false, this.deck.height, this.rulerV.getBoundingClientRect()],
		] as const) {
			const origin = horizontal ? slideRect.left - rect.left : slideRect.top - rect.top;
			el.empty();
			for (let value = 0; value * pxPerCm <= size + 0.5; value += step) {
				const at = origin + value * pxPerCm * scale;
				if (at < -20 || at > (horizontal ? rect.width : rect.height) + 20) continue;
				const tick = el.createDiv({ cls: "pptx-ruler-tick" });
				tick.style[horizontal ? "left" : "top"] = `${at}px`;
				tick.createSpan({ cls: "pptx-ruler-label", text: value ? String(value) : "cm" });
			}
		}
	}

	/**
	 * Drag a thumbnail to reorder the deck. The drop position is the gap the
	 * pointer is nearest, which is what the insertion line drawn during the drag
	 * is showing.
	 */
	private makeThumbDraggable(item: HTMLElement): void {
		item.draggable = true;
		item.addEventListener("dragstart", (event) => {
			if (!this.selected.has(Number(item.dataset.index))) this.selectThumbnail(Number(item.dataset.index));
			event.dataTransfer?.setData("text/plain", item.dataset.index ?? "");
			if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
			item.addClass("is-dragging");
		});
		item.addEventListener("dragend", () => {
			item.removeClass("is-dragging");
			this.clearDropMarkers();
		});
		item.addEventListener("dragover", (event) => {
			event.preventDefault();
			if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
			const rect = item.getBoundingClientRect();
			const after = event.clientY > rect.top + rect.height / 2;
			this.clearDropMarkers();
			item.addClass(after ? "is-drop-after" : "is-drop-before");
		});
		item.addEventListener("dragleave", event => {
			if (event.relatedTarget instanceof Node && item.contains(event.relatedTarget)) return;
			item.removeClass("is-drop-before");
			item.removeClass("is-drop-after");
		});
		item.addEventListener("drop", (event) => {
			event.preventDefault();
			const from = Number(this.railEl?.querySelector<HTMLElement>(".pptx-thumb.is-dragging")?.dataset.index);
			const target = Number(item.dataset.index);
			const rect = item.getBoundingClientRect();
			const after = event.clientY > rect.top + rect.height / 2;
			this.clearDropMarkers();
			if (!Number.isFinite(from) || !Number.isFinite(target)) return;
			this.options.onReorder?.(from, after ? target + 1 : target);
		});
	}

	private clearDropMarkers(): void {
		if (!this.railEl) return;
		for (const el of Array.from(this.railEl.children)) {
			(el as HTMLElement).removeClass("is-drop-before");
			(el as HTMLElement).removeClass("is-drop-after");
		}
	}

	/** Thumbnails render only once they scroll into view; big decks stay responsive. */
	private fillThumbnail(item: HTMLElement, measuredWidth?: number): void {
		const index = Number(item.dataset.index);
		const frame = item.querySelector<HTMLElement>(".pptx-thumb-frame");
		if (!frame || frame.hasChildNodes()) return;
		if (!frame.isConnected) return;
		const slide = this.deck.slides[index];
		if (!slide) return;

		item.toggleClass("is-hidden-slide", slide.hidden);
		item.setAttribute("aria-label", t(slide.hidden ? "view.hiddenSlideLabel" : "view.slideLabel", { n: slide.index }));
		const label = item.querySelector<HTMLElement>(".pptx-thumb-label");
		if (!slide.hidden) label?.querySelector(".pptx-thumb-hidden")?.remove();
		if (slide.hidden && label && !label.querySelector(".pptx-thumb-hidden")) {
			setIcon(label.createSpan({ cls: "pptx-thumb-hidden" }), "eye-off");
		}
		const width = measuredWidth || frame.clientWidth || 160;
		const scale = width / this.deck.width;
		frame.setCssStyles({ height: `${this.deck.height * scale}px` });

		const el = renderSlide(this.deck, slide);
		el.setCssStyles({ transform: `scale(${scale})` });
		frame.appendChild(el);
	}

	private slideElement(index: number): HTMLElement | null {
		const slide = this.deck.slides[index];
		if (!slide) return null;
		const cached = this.slideCache.get(index);
		if (cached) return cached;
		const el = renderSlide(this.deck, slide, { border: true });
		this.options.editor?.attach(el);
		this.options.shapeEditor?.attach(el);
		this.slideCache.set(index, el);
		return el;
	}

	private highlightThumbnail(): void {
		if (!this.railEl) return;
		for (const [i, thumb] of Array.from(this.railEl.children).entries()) {
			thumb.toggleClass("is-selected", this.selected.has(i));
			thumb.setAttribute("aria-pressed", String(this.selected.has(i)));
			thumb.toggleClass("is-active", i === this.index);
			if (i === this.index) thumb.setAttribute("aria-current", "page");
			else thumb.removeAttribute("aria-current");
		}
		const item = this.railEl.children[this.index];
		if (item && !item.classList.contains("is-fully-visible") && (this.index || this.railEl.scrollTop))
			item.scrollIntoView({block: "nearest"});
	}

	private showSlide(index: number): void {
		// Repainting the current slide after an edit is not a slide change.
		// Reporting it as one is what used to drop the selection every time a
		// ribbon command ran — press "centre", lose the shape you centred. The
		// slide's own part path is the identity, so deleting or reordering
		// slides still counts as a change even when the index stays put.
		const identity = this.deck.slides[index]?.partPath ?? null;
		if (identity !== this.notifiedSlide) {
			this.notifiedSlide = identity;
			this.options.onSlideChange?.(index);
		}
		const el = this.slideElement(index);
		this.canvasEl.empty();
		if (el) this.canvasEl.appendChild(el);
		this.canvasEl.removeClass("is-enter-forward");
		this.canvasEl.removeClass("is-enter-back");
		if (this.navigationDirection && el) {
			const cls = this.navigationDirection === "forward" ? "is-enter-forward" : "is-enter-back";
			this.canvasEl.addClass(cls);
		}
		this.options.shapeEditor?.setActive(el);
		this.options.onRendered?.(el);

		if (this.counterEl) {
			this.counterEl.setText(
				this.deck.slides.length ? `${index + 1} / ${this.deck.slides.length}` : "0 / 0",
			);
		}
		this.highlightThumbnail();
		if (this.notesEl && this.notesVisible) {
			this.notesEl.empty();
			this.notesEl.createDiv({cls:"pptx-notes-title", text:t("view.notesTitle")});
			if (this.options.onNotesCommit) {
				const {text,other} = speakerNotes(this.options.pkg,this.deck.slides[index].partPath);
				const input = this.notesInput = this.notesEl.createEl("textarea",{cls:"pptx-notes-body"});
				input.setAttribute("aria-label", t("view.notesTitle"));
				input.placeholder = "발표자 노트를 입력하세요.";
				input.defaultValue = input.value = text;
				input.addEventListener("input", () => this.options.onNotesInput?.());
				input.addEventListener("blur", () => this.commitNotes());
				if (other) this.notesEl.createDiv({cls:"pptx-notes-body",text:other});
			} else {
				const notes = this.deck.slides[index]?.notes ?? "";
				this.notesEl.createDiv({cls:"pptx-notes-body",text:notes || t("view.noNotes")});
				this.notesEl.toggleClass("is-empty", !notes);
			}
		}
		this.applyScale();
	}

	private available?: {width: number; height: number};

	private applyScale(): void {
		const el = this.canvasEl.firstElementChild as HTMLElement | null;
		if (!el) return;
		if (!this.available) return;
		const {width: availableWidth, height: availableHeight} = this.available;

		let scale: number;
		if (this.zoom !== null) {
			scale = this.zoom;
		} else if (this.options.fitMode === "width") {
			scale = availableWidth / this.deck.width;
		} else {
			scale = Math.min(availableWidth / this.deck.width, availableHeight / this.deck.height);
		}
		scale = Math.max(0.05, scale);

		el.setCssStyles({ transform: `scale(${scale})` });
		this.canvasEl.setCssStyles({
			width: `${this.deck.width * scale}px`,
			height: `${this.deck.height * scale}px`,
		});
		this.lastScale = scale;
		this.updateZoomLabel();
		this.options.shapeEditor?.refresh();
		this.paintRulers();
		this.options.onViewportChanged?.();
	}

	/** The factor the slide element is currently scaled by. */
	currentScale(): number {
		return this.lastScale;
	}

	private lastScale = 1;

	private onViewportChanged = (): void => {
		this.paintRulers();
		this.options.onViewportChanged?.();
	};

	/** The scrolling box the slide sits in, for positioning floating UI. */
	get stageElement(): HTMLElement | null {
		return this.stageEl ?? null;
	}

	/** A short line about the selection, shown next to the slide counter. */
	setStatus(text: string): void {
		this.statusEl?.setText(text);
	}

	/** Where the selection pane mounts, when one was asked for. */
	get sidePane(): HTMLElement | null {
		return this.sidePaneEl;
	}

	/** Set the side pane's width and re-fit the slide into what is left. */
	private setSideWidth(width: number): void {
		if (!this.sidePaneEl) return;
		const clamped = clampSideWidth(width);
		this.sidePaneEl.setCssStyles({ flexBasis: `${clamped}px` });
		this.applyScale();
		this.options.onViewportChanged?.();
	}

	private onSideResizeStart = (event: PointerEvent): void => {
		if (event.button !== 0 || !this.sidePaneEl) return;
		event.preventDefault();
		this.sideDrag = {
			pointerId: event.pointerId,
			startX: event.clientX,
			startWidth: this.sidePaneEl.getBoundingClientRect().width,
		};
		this.sideResizerEl?.addClass("is-dragging");
		window.addEventListener("pointermove", this.onSideResizeMove);
		window.addEventListener("pointerup", this.onSideResizeEnd);
		window.addEventListener("pointercancel", this.onSideResizeEnd);
	};

	private onSideResizeMove = (event: PointerEvent): void => {
		const drag = this.sideDrag;
		if (!drag || event.pointerId !== drag.pointerId) return;
		// The pane is on the right, so pulling the divider left widens it.
		this.setSideWidth(drag.startWidth - (event.clientX - drag.startX));
	};

	private onSideResizeEnd = (event: PointerEvent): void => {
		const drag = this.sideDrag;
		if (!drag || event.pointerId !== drag.pointerId) return;
		this.sideDrag = null;
		this.sideResizerEl?.removeClass("is-dragging");
		window.removeEventListener("pointermove", this.onSideResizeMove);
		window.removeEventListener("pointerup", this.onSideResizeEnd);
		window.removeEventListener("pointercancel", this.onSideResizeEnd);
		const width = this.sidePaneEl?.getBoundingClientRect().width;
		if (width) this.options.onSidePaneWidth?.(Math.round(width));
	};

	/** Slide count, for callers driving navigation from outside. */
	get slideCount(): number {
		return this.deck.slides.length;
	}

	next(): void {
		this.go(this.index + 1);
	}

	previous(): void {
		this.go(this.index - 1);
	}

	zoomIn(): void {
		this.stepZoom(1);
	}

	zoomOut(): void {
		this.stepZoom(-1);
	}

	zoomToFit(): void {
		this.setZoom(null);
	}

	showNotes(visible: boolean): void {
		if (this.notesVisible === visible) return;
		this.toggleNotes();
	}

	get notesShown(): boolean {
		return this.notesVisible;
	}

	private stepZoom(direction: number): void {
		const current = this.currentScale();
		const next =
			direction > 0
				? (ZOOM_STEPS.find((z) => z > current + 0.001) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1])
				: ([...ZOOM_STEPS].reverse().find((z) => z < current - 0.001) ?? ZOOM_STEPS[0]);
		this.setZoom(next);
	}

	private setZoom(value: number | null): void {
		this.canvasEl.style.margin = "";
		this.zoom = value;
		this.stageEl.toggleClass("is-zoomed", value !== null);
		this.applyScale();
	}

	get hasNotesInput(): boolean {
		return !!this.notesInput && this.notesInput.value !== this.notesInput.defaultValue;
	}

	commitNotes(): void {
		const input = this.notesInput;
		if (!input || !this.hasNotesInput) return;
		// A commit that had nothing to change is not a failure.
		if (this.options.onNotesCommit?.(input.value) ||
			speakerNotes(this.options.pkg, this.deck.slides[this.index].partPath).text === input.value) input.defaultValue = input.value;
	}

	private toggleNotes(): void {
		this.commitNotes();
		this.notesVisible = !this.notesVisible;
		this.notesEl?.toggleClass("is-hidden", !this.notesVisible);
		if (this.notesVisible) this.showSlide(this.index);
		this.applyScale();
	}

	go(index: number, preserveSelection = false): void {
		if (this.options.pinnedSlide !== undefined) return;
		this.commitNotes();
		const clamped = Math.max(0, Math.min(this.lastIndex, index));
		if (!preserveSelection && clamped !== this.index) {
			this.anchor = clamped;
			this.selected = new Set([clamped]);
		}
		if (clamped === this.index && this.canvasEl.hasChildNodes()) {
			this.highlightThumbnail();
			return;
		}
		// Only navigation animates. An edit re-rendering the same slide must not
		// replay the transition, or typing would strobe.
		this.navigationDirection = clamped > this.index ? "forward" : "back";
		this.index = clamped;
		this.showSlide(clamped);
		this.navigationDirection = null;
	}

	private navigationDirection: "forward" | "back" | null = null;
	/** The slide `onSlideChange` last reported, by part path. */
	private notifiedSlide: string | null = null;

	handleKey = (event: KeyboardEvent): void => {
		if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || this.options.editor?.isEditing) return;
		const target = event.target as HTMLElement;
		if (target.closest("input, textarea, select, dialog, [role=dialog], [contenteditable=true], [role=textbox]")) return;
		const thumb = target.closest(".pptx-thumb");
		const mod = event.ctrlKey || event.metaKey;
		if (thumb && !event.altKey) {
			const vertical = event.key === "ArrowUp" || event.key === "ArrowDown";
			const step = event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 1;
			if (!mod && event.key === "Tab" && this.options.shapeEditor?.handleKey(event)) {
				this.selected = new Set([this.index]);
				this.anchor = this.index;
				this.highlightThumbnail();
				this.focus();
			}
			else if (mod && vertical) this.options.onThumbnailKey?.("move", step * (event.shiftKey ? this.slideCount : 1));
			else if (!mod && (vertical || event.key === "ArrowLeft" || event.key === "ArrowRight"))
				this.selectThumbnail(this.index + step, event.shiftKey);
			else if (!mod && !event.shiftKey && (event.key === "Enter" || event.key === "Delete"))
				this.options.onThumbnailKey?.(event.key === "Enter" ? "new" : "delete", 0);
			else return this.navigate(event, true);
			event.preventDefault();
			event.stopPropagation();
			return;
		}
		// A selected shape claims the arrow keys for nudging before paging sees them.
		if (target === this.root && this.options.shapeEditor?.handleKey(event)) {
			event.preventDefault();
			event.stopPropagation();
			return;
		}
		this.navigate(event, false);
	};

	private navigate(event: KeyboardEvent, thumb: boolean): void {
		if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
		if (event.key.startsWith("Arrow") && !thumb &&
			((event.target !== this.root && event.target !== this.stageEl) || this.options.hasShapeSelection?.())) return;
		switch (event.key) {
			// Slides are stacked vertically in the rail, so they are paged the way
			// they are stacked: down is the next one.
			case "ArrowDown":
			case "ArrowRight":
			case "PageDown":
			case "j":
				this.go(this.index + 1);
				break;
			case "ArrowUp":
			case "ArrowLeft":
			case "PageUp":
			case "k":
				this.go(this.index - 1);
				break;
			case "Home":
				this.go(0);
				break;
			case "End":
				this.go(this.lastIndex);
				break;
			case "+":
			case "=":
				this.stepZoom(1);
				break;
			case "-":
				this.stepZoom(-1);
				break;
			case "0":
				this.setZoom(null);
				break;
			case "n":
				if (!this.options.compact) this.toggleNotes();
				break;
			default:
				return;
		}
		if (thumb) this.focusThumbnail();
		event.preventDefault();
		event.stopPropagation();
	}

	/** Ctrl/Cmd + wheel zooms; a plain wheel keeps the pane's normal scrolling. */
	private onWheel = (event: WheelEvent): void => {
		if (!event.ctrlKey && !event.metaKey) return;
		event.preventDefault();
		const current = this.currentScale();
		const before = this.canvasEl.getBoundingClientRect();
		const next = Math.max(0.05, Math.min(6, current * (event.deltaY < 0 ? 1.1 : 1 / 1.1)));
		const left = event.clientX - (event.clientX - before.left) * next / current;
		const top = event.clientY - (event.clientY - before.top) * next / current;
		this.setZoom(next);
		// Supply just enough space to retain the anchor even while the slide fits.
		const stage = this.stageEl;
		const bounds = stage.getBoundingClientRect(), style = getComputedStyle(stage);
		const x = left - bounds.left - parseFloat(style.paddingLeft);
		const y = top - bounds.top - parseFloat(style.paddingTop);
		const right = stage.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - x - this.deck.width * next;
		const bottom = stage.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) - y - this.deck.height * next;
		this.canvasEl.style.margin = [Math.max(0,y), Math.max(0,right), Math.max(0,bottom), Math.max(0,x)]
			.map(n => n + "px").join(" ");
		stage.scrollLeft = Math.max(0,-x);
		stage.scrollTop = Math.max(0,-y);
		this.onViewportChanged();
	};

	focus(): void {
		this.root.focus({preventScroll: true});
	}

	/**
	 * Swap in a rebuilt deck after an edit and redraw. Cached slide elements are
	 * dropped because they hold registry entries pointing at the previous model.
	 */
	setDeck(deck: Deck): void {
		const focused = this.railEl?.contains(this.root.ownerDocument.activeElement);
		const paths = new Set(this.selectedSlidePaths);
		const previous = new Set(this.deck.slides.map(s => s.partPath));
		const current = this.deck.slides[this.index]?.partPath;
		const inserted: number[] = [];
		this.selected.clear();
		deck.slides.forEach((slide, i) => {
			if (!previous.has(slide.partPath)) inserted.push(i);
			if (paths.has(slide.partPath)) this.selected.add(i);
			if (slide.partPath === current) this.index = i;
		});
		this.deck = deck;
		if (inserted.length) {
			this.selected = new Set(inserted);
			this.index = inserted[0];
		}
		this.index = Math.min(this.index, this.lastIndex);
		if (!this.selected.size) this.selected.add(this.index);
		this.anchor = this.index;
		this.rebuildRail();
		// A slide that just appeared is worth pointing at; the rest of the rail
		// redrawing is not, so only the new one animates.
		if (inserted.length) this.markNewThumbnail(this.index);
		this.invalidate();
		if (focused) this.focusThumbnail();
	}

	/**
	 * Refresh one slide after an edit that only touched it.
	 *
	 * The alternative — dropping every cached slide and re-rendering — is what
	 * made a keystroke feel like a page load on a long deck.
	 */
	refreshSlide(index: number): void {
		const cached = this.slideCache.get(index);
		if (cached) {
			this.options.editor?.detach(cached);
			this.options.shapeEditor?.detach(cached);
			this.slideCache.delete(index);
		}
		this.refreshThumbnail(index);
		if (index === this.index) this.showSlide(index);
	}

	private markNewThumbnail(index: number): void {
		const item = this.railEl?.children[index] as HTMLElement | undefined;
		if (!item) return;
		item.addClass("is-new");
		window.setTimeout(() => item.removeClass("is-new"), 600);
	}

	/** Re-render one thumbnail, leaving the rest of the rail alone. */
	private refreshThumbnail(index: number): void {
		const item = this.railEl?.children[index] as HTMLElement | undefined;
		const frame = item?.querySelector<HTMLElement>(".pptx-thumb-frame");
		if (!frame) return;
		frame.empty();
		if (item?.classList.contains("is-visible")) this.fillThumbnail(item);
	}

	/** Rebuild the whole rail, for when slides were added, removed or reordered. */
	private rebuildRail(): void {
		if (!this.railEl) return;
		this.thumbObserver?.disconnect();
		this.thumbObserver = null;
		this.railEl.empty();
		if (this.thumbnailsReady) this.buildRail();
	}

	/** Re-render from the current model, discarding cached slide elements. */
	invalidate(): void {
		for (const el of this.slideCache.values()) {
			this.options.editor?.detach(el);
			this.options.shapeEditor?.detach(el);
		}
		this.slideCache.clear();
		this.showSlide(this.index);
	}

	setDirty(dirty: boolean): void {
		this.saveButtonEl?.toggleClass("is-dirty", dirty);
		this.dirtyEl?.setText(dirty ? "저장하지 않은 변경이 있어요." : "");
	}

	destroy(): void {
		for (const el of this.slideCache.values()) {
			this.options.editor?.detach(el);
			this.options.shapeEditor?.detach(el);
		}
		this.railResize?.disconnect();
		this.resizeObserver?.disconnect();
		this.thumbObserver?.disconnect();
		this.root.removeEventListener("keydown", this.handleKey);
		window.removeEventListener("pointermove", this.onSideResizeMove);
		window.removeEventListener("pointerup", this.onSideResizeEnd);
		window.removeEventListener("pointercancel", this.onSideResizeEnd);
		if (this.stageEl) this.options.shapeEditor?.detachBackdrop(this.stageEl);
		this.stageEl?.removeEventListener("wheel", this.onWheel);
		this.stageEl?.removeEventListener("scroll", this.onViewportChanged);
		this.slideCache.clear();
		this.root.detach();
	}
}
