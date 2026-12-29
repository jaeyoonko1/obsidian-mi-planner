import { motionOff } from '../../ui/spring';
import { miNotice } from '../../ui/notice';
import { setIcon } from "obsidian";
import { t } from "../i18n";
import type { Deck } from "../pptx/types";
import { safeHref } from "./links";
import { REL_NS } from "../ooxml/rels";
import type { PptxPackage } from "../pptx/package";
import { runRegistry, shapeRegistry, renderSlide } from "./renderSlide";
import {
	type PresenterAction,
	type Entrance,
	entranceSteps,
	presentationOrder,
	presenterAction,
	startPosition,
	transitionPlan,
} from "./slideshow";

export interface PresenterOptions {
	canCopy?: boolean;
	pkg?: PptxPackage;
	openWeb?: (url: string) => Promise<void>;
	deck: Deck;
	/** The slide the show starts from, counting from zero. */
	startIndex: number;
	/** The document to present in: the one the deck's leaf lives in. */
	doc: Document;
	/** Skip transitions; defaults to the system's reduced-motion setting. */
	reducedMotion?: boolean;
	/** Told which slide the show ended on, so the view can be left there. */
	onClose?: (slideIndex: number) => void;
}

/** How long the on-screen controls stay up after the pointer last moved. */
const CONTROLS_MS = 2500;

/**
 * A slide show over the whole screen.
 *
 * It asks for fullscreen, and where that is refused or does not exist — most
 * mobile builds — it covers the Obsidian window instead, which is as close as
 * a page can get. Slides are rendered the same way the deck view renders them,
 * scaled to fit, on black. Each slide's own transition is played on the way
 * in; going back shows the earlier slide straight away, as PowerPoint does.
 */
export class Presenter {
	readonly element: HTMLElement;
	private readonly options: PresenterOptions;
	private readonly doc: Document;
	private readonly win: Window;
	private readonly order: number[];
	private readonly frame: HTMLElement;
	private readonly controls: HTMLElement;
	private readonly counter: HTMLElement;
	private readonly reducedMotion: boolean;

	/** Position in `order`; `order.length` is the closing black screen. */
	private position: number;
	private hiddenIndex: number | null = null;
	private digits = "";
	private blank: "black" | "white" | null = null;
	private scale = 1;
	private layer: HTMLElement | null = null;
	private running: { animations: Animation[]; leaving: HTMLElement | null } | null = null;
	private steps: (Entrance & { el: HTMLElement })[][] = [];
	private revealed = 0;
	private effects: Animation[] = [];
	private advanceTimer = 0;
	private controlsTimer = 0;
	private wasFullscreen = false;
	private closed = false;

	/** Open a show, or return null when every slide is hidden and there is nothing to show. */
	static open(options: PresenterOptions): Presenter | null {
		const order = presentationOrder(options.deck);
		const position = startPosition(order, options.startIndex);
		if (position === -1) return null;
		return new Presenter(options, order, position);
	}

	private constructor(options: PresenterOptions, order: number[], position: number) {
		this.options = options;
		this.doc = options.doc;
		this.win = options.doc.defaultView ?? window;
		this.order = order;
		this.position = position;
		this.reducedMotion =
			options.reducedMotion ??
			this.win.matchMedia?.("(prefers-reduced-motion: reduce)").matches ??
			false;

		this.element = this.doc.body.createDiv({ cls: "pptx-presenter is-windowed" });
		if (options.canCopy === false) {
			this.element.addClass("mi-office-no-copy");
			for (const type of ["copy", "cut", "dragstart", "contextmenu"]) this.element.addEventListener(type, event => {
				event.preventDefault();
				event.stopImmediatePropagation();
				miNotice("문서 권한으로 복사할 수 없어요.");
			}, true);
		}
		this.element.tabIndex = -1;
		this.element.setAttribute("role", "dialog");
		this.element.setAttribute("aria-label", options.deck.title);
		this.frame = this.element.createDiv({ cls: "pptx-presenter-frame" });

		this.controls = this.element.createDiv({ cls: "pptx-presenter-controls" });
		this.button("chevron-left", t("present.previous"), () => this.previous());
		this.counter = this.controls.createSpan({ cls: "pptx-presenter-counter" });
		this.button("chevron-right", t("present.next"), () => this.next());
		this.button("x", t("present.exit"), () => this.close());

		// Capturing on the window puts the show ahead of every other listener,
		// so Space or an arrow key cannot also reach an editor behind it.
		this.win.addEventListener("keydown", this.onKeyDown, true);
		this.win.addEventListener("resize", this.onResize);
		this.doc.addEventListener("fullscreenchange", this.onFullscreenChange);
		this.element.addEventListener("click", this.onClick);
		this.element.addEventListener("pointermove", this.onPointerMove);
		this.element.addEventListener("pointerdown", this.onPointerMove);

		this.fit();
		this.show(false);
		// The controls show for a moment at the start, so it is clear they exist.
		this.onPointerMove();
		this.element.focus();
		this.requestFullscreen();
	}

	/** The slide on screen, counting from zero, or null on the closing black screen. */
	get slideIndex(): number | null {
		return this.hiddenIndex ?? this.order[this.position] ?? null;
	}

	next(): void {
		if (this.blank) { this.blankScreen(null); return; }
		if (this.revealed < this.steps.length) {
			this.reveal();
			return;
		}
		if (this.hiddenIndex !== null) {
			this.hiddenIndex = null;
			this.show(true);
			return;
		}
		if (this.position >= this.order.length) {
			this.close();
			return;
		}
		this.position += 1;
		this.show(true);
	}

	previous(): void {
		if (this.blank) { this.blankScreen(null); return; }
		if (this.revealed > 0) {
			this.stopEffects();
			for (const { el } of this.steps[--this.revealed]) el.style.visibility = "hidden";
			return;
		}
		if (this.position === 0 && this.hiddenIndex !== null) { this.first(); return; }
		this.hiddenIndex = null;
		if (this.position === 0) return;
		this.position -= 1;
		this.show(false, true);
	}

	first(): void {
		this.hiddenIndex = null;
		this.position = 0;
		this.show(false);
	}

	last(): void {
		this.hiddenIndex = null;
		this.position = this.order.length - 1;
		this.show(false);
	}

	close(): void {
		if (this.closed) return;
		this.closed = true;
		this.stopEffects();
		this.win.clearTimeout(this.advanceTimer);
		this.win.clearTimeout(this.controlsTimer);
		this.settle();
		this.win.removeEventListener("keydown", this.onKeyDown, true);
		this.win.removeEventListener("resize", this.onResize);
		this.doc.removeEventListener("fullscreenchange", this.onFullscreenChange);
		if (this.doc.fullscreenElement === this.element) void this.doc.exitFullscreen?.().catch(() => undefined);
		this.element.detach();
		// The closing black screen is not a slide; the last one shown is.
		const index = this.slideIndex ?? this.order[Math.min(this.position, this.order.length - 1)];
		this.options.onClose?.(index);
	}

	// --------------------------------------------------------------- slides

	/** Put the current position on screen, playing its transition when `forward`. */
	private show(forward: boolean, complete = false): void {
		this.stopEffects();
		this.steps = [];
		this.revealed = 0;
		this.digits = "";
		this.blankScreen(null);
		this.win.clearTimeout(this.advanceTimer);
		// A press during a transition finishes it rather than stacking another.
		this.settle();

		const index = this.slideIndex;
		const incoming = this.frame.createDiv({ cls: "pptx-presenter-layer" });
		if (index === null) {
			incoming.addClass("pptx-presenter-end");
			incoming.createDiv({ cls: "pptx-presenter-end-text", text: t("present.end") });
		} else {
			// Delegate navigation to the presenter so links never navigate the host window.
			const slideEl = renderSlide(this.options.deck, this.options.deck.slides[index], { links: false });
			slideEl.setCssStyles({ transform: `scale(${this.scale})` });
			incoming.appendChild(slideEl);
			const root = this.options.pkg?.xml(this.options.deck.slides[index].partPath)?.documentElement;
			if (root?.querySelector("timing")) {
				const shapes = new Map([...slideEl.querySelectorAll<HTMLElement>("[data-shape-id]")]
					.map(el => [el.dataset.shapeId, el]));
				this.steps = entranceSteps(root).map(group => group.flatMap(entry => {
					const el = shapes.get(entry.shapeId);
					if (!el) return [];
					if (!complete) el.style.visibility = "hidden";
					return [{ ...entry, el }];
				})).filter(group => group.length);
				if (complete) this.revealed = this.steps.length;
			}
		}
		this.counter.setText(
			index === null ? "" : `${index + 1} / ${this.options.deck.slides.length}`,
		);

		const leaving = this.layer;
		this.layer = incoming;
		const transition = index === null ? null : this.options.deck.slides[index].transition;
		const plan = forward && leaving && !motionOff(this.element) ? transitionPlan(transition, { reducedMotion: this.reducedMotion }) : null;

		if (!plan || !leaving || typeof incoming.animate !== "function") {
			leaving?.detach();
		} else {
			if (plan.outgoingOnTop) this.frame.insertBefore(incoming, leaving);
			const timing: KeyframeAnimationOptions = { id: "mi-slide", duration: plan.duration, easing: plan.easing, fill: "both" };
			const animations: Animation[] = [];
			if (plan.incoming.length > 0) animations.push(incoming.animate(plan.incoming, timing));
			if (plan.outgoing) animations.push(leaving.animate(plan.outgoing, timing));
			const running = { animations, leaving };
			this.running = running;
			void Promise.all(animations.map((a) => a.finished))
				.catch(() => undefined)
				.then(() => {
					if (this.running === running) this.settle();
				});
		}

		const after = transition?.advanceAfter;
		if (index !== null && after !== null && after !== undefined) {
			this.advanceTimer = this.win.setTimeout(() => this.next(), (plan?.duration ?? 0) + after);
		}
	}

	private stopEffects(): void {
		for (const animation of this.effects) animation.cancel();
		this.effects = [];
	}

	private reveal(): void {
		this.stopEffects();
		for (const { el, effect, delay, duration } of this.steps[this.revealed++]) {
			el.style.removeProperty("visibility");
			if (this.reducedMotion || motionOff(this.element) || !el.animate || !(duration || delay)) continue;
			const frames: Keyframe[] = effect === "wipe"
				? [{ clipPath: "inset(100% 0 0 0)" }, { clipPath: "inset(0)" }]
				: effect === "flyIn"
					? [{ translate: `0 ${this.options.deck.height}px` }, { translate: "0 0" }]
					: [{ opacity: 0 }, { opacity: 1 }];
			this.effects.push(el.animate(frames, { id: "mi-slide", delay, duration, fill: "backwards", easing: "ease-out" }));
		}
	}

	/** End any transition in progress: the old slide goes, the new one stands as it is. */
	private settle(): void {
		const running = this.running;
		if (!running) return;
		this.running = null;
		for (const animation of running.animations) {
			// Fill "both" holds the end state; cancelling hands the layer back to its
			// own styles, which are that same end state.
			animation.cancel();
		}
		running.leaving?.detach();
	}

	/** Scale the slide to the largest size that fits the screen. */
	private fit(): void {
		const { width, height } = this.options.deck;
		const availableWidth = this.element.clientWidth || this.win.innerWidth || width;
		const availableHeight = this.element.clientHeight || this.win.innerHeight || height;
		this.scale = Math.max(0.05, Math.min(availableWidth / width, availableHeight / height));
		this.frame.setCssStyles({
			width: `${width * this.scale}px`,
			height: `${height * this.scale}px`,
		});
		for (const slideEl of Array.from(this.frame.querySelectorAll<HTMLElement>(".pptx-slide"))) {
			slideEl.setCssStyles({ transform: `scale(${this.scale})` });
		}
	}

	// --------------------------------------------------------------- chrome

	private button(icon: string, label: string, onClick: () => void): void {
		const btn = this.controls.createEl("button", { cls: "pptx-presenter-btn clickable-icon" });
		setIcon(btn, icon);
		btn.setAttribute("aria-label", label);
		btn.addEventListener("click", (event) => {
			event.stopPropagation();
			onClick();
		});
	}

	/** Ask for fullscreen; the window-covering fallback is already showing if it is refused. */
	private requestFullscreen(): void {
		if (typeof this.element.requestFullscreen !== "function") return;
		try {
			void this.element
				.requestFullscreen()
				.then(() => this.enteredFullscreen())
				.catch(() => undefined);
		} catch {
			// Some builds throw rather than reject; the fallback stands either way.
		}
	}

	private enteredFullscreen(): void {
		if (this.closed) return;
		this.wasFullscreen = true;
		this.element.removeClass("is-windowed");
		this.fit();
	}

	// --------------------------------------------------------------- events

	private jump(index: number): void {
		if (index < 0 || index >= this.options.deck.slides.length) return;
		const pos = this.order.findIndex(i => i >= index);
		this.position = pos < 0 ? this.order.length : pos;
		this.hiddenIndex = this.order[this.position] === index ? null : index;
		this.show(false);
	}

	private blankScreen(color: "black" | "white" | null): void {
		this.blank = this.blank === color ? null : color;
		this.element.style.background = this.blank ? (this.blank === "black" ? "var(--mi-shelf-ink)" : "var(--mi-html-paper)") : "";
		this.frame.style.visibility = this.controls.style.visibility = this.blank ? "hidden" : "";
	}

	private followLink(target: Element): boolean {
		const run = target.closest<HTMLElement>("[data-run]");
		const shape = target.closest<HTMLElement>("[data-shape-id]");
		const model = shape && shapeRegistry.get(shape);
		const action = model?.source?.querySelector("cNvPr > hlinkClick");
		const id = action?.getAttributeNS(REL_NS, "id");
		const link = (run && runRegistry.get(run)?.link) ||
			(id && model && this.options.pkg?.rels(model.sourcePart).get(id)?.target);
		if (!link) return false;
		const index = this.options.deck.slides.findIndex(slide => slide.partPath === link.split("#")[0]);
		if (index >= 0) this.jump(index);
		else {
			const href = safeHref(link);
			if (href && /^https?:/i.test(href) && this.options.openWeb) {
				void this.options.openWeb(href).catch(() => miNotice("웹 링크를 열지 못했어요. 기본 브라우저를 확인하세요."));
			}
		}
		return true;
	}

	private onKeyDown = (event: KeyboardEvent): void => {
		if (event.isComposing || event.keyCode === 229) return;
		if (event.altKey || event.metaKey || event.ctrlKey) return;
		if (/^\d$/.test(event.key) || (event.key === "Enter" && this.digits)) {
			event.preventDefault();
			event.stopPropagation();
			if (event.key === "Enter") {
				const index = Number(this.digits) - 1;
				this.digits = "";
				this.jump(index);
			} else if (this.digits.length < 9) this.digits += event.key;
			return;
		}
		this.digits = "";
		const action = presenterAction(event);
		if (!action) return;
		event.preventDefault();
		event.stopPropagation();
		this.perform(action);
	};

	private perform(action: PresenterAction): void {
		switch (action) {
			case "white":
			case "black":
				this.blankScreen(action);
				break;
			case "next":
				this.next();
				break;
			case "previous":
				this.previous();
				break;
			case "first":
				this.first();
				break;
			case "last":
				this.last();
				break;
			case "exit":
				this.close();
				break;
		}
	}

	/**
	 * A click advances, as it does in PowerPoint. On a touch screen there are no
	 * keys to go back with, so a tap on the left third of the screen does that.
	 */
	private onClick = (event: MouseEvent): void => {
		if (this.controls.contains(event.target as Node)) return;
		event.preventDefault();
		if (this.blank) { this.blankScreen(null); return; }
		if (this.followLink(event.target as Element)) return;
		const touch = (event as PointerEvent).pointerType === "touch";
		const width = this.element.clientWidth;
		if (touch && width > 0 && event.clientX < width / 3) this.previous();
		else this.next();
	};

	private onPointerMove = (): void => {
		this.element.addClass("is-showing-controls");
		this.win.clearTimeout(this.controlsTimer);
		this.controlsTimer = this.win.setTimeout(
			() => this.element.removeClass("is-showing-controls"),
			CONTROLS_MS,
		);
	};

	private onResize = (): void => this.fit();

	/**
	 * Escape in fullscreen is the browser's: it leaves fullscreen, and the page
	 * only hears about it afterwards. Leaving fullscreen by any route ends the
	 * show, rather than stranding it in a window-sized overlay.
	 */
	private onFullscreenChange = (): void => {
		if (this.doc.fullscreenElement === this.element) {
			this.enteredFullscreen();
			return;
		}
		if (this.wasFullscreen) this.close();
	};
}
