/**
 * The text caret, drawn in screen space.
 *
 * A slide is scaled to fit its pane, and the browser's own caret is scaled with
 * it: at a two-thirds fit the caret is a sub-pixel hairline that is genuinely
 * hard to see against slide artwork. This one is painted outside the slide's
 * transform at a fixed width, so it stays the same weight at any zoom, with a
 * pale halo so it shows up on a dark background as readily as on a light one.
 *
 * The native caret is hidden with `caret-color` while this is up. Nothing else
 * about the editing changes — the selection, the caret's position and IME
 * composition all still belong to the platform; this only draws.
 */
export class CaretPainter {
	private el: HTMLElement | null = null;
	private box: HTMLElement | null = null;
	private frame = 0;

	start(box: HTMLElement): void {
		this.stop();
		this.box = box;
		box.addClass("pptx-caret-host");

		const el = box.ownerDocument.createElement("div");
		el.className = "pptx-caret";
		box.ownerDocument.body.appendChild(el);
		this.el = el;

		box.ownerDocument.addEventListener("visibilitychange", this.visibility);
		this.visibility();
		box.ownerDocument.addEventListener("selectionchange", this.schedule);
		// Capture, because the pane the slide sits in is what actually scrolls.
		box.ownerDocument.defaultView!.addEventListener("scroll", this.schedule, true);
		box.ownerDocument.defaultView!.addEventListener("resize", this.schedule);
		box.addEventListener("input", this.schedule);
		this.update();
	}

	stop(): void {
		if (this.frame) this.box?.ownerDocument.defaultView?.cancelAnimationFrame(this.frame);
		this.frame = 0;
		this.box?.ownerDocument.removeEventListener("visibilitychange", this.visibility);
		this.box?.ownerDocument.removeEventListener("selectionchange", this.schedule);
		this.box?.ownerDocument.defaultView?.removeEventListener("scroll", this.schedule, true);
		this.box?.ownerDocument.defaultView?.removeEventListener("resize", this.schedule);
		this.box?.removeEventListener("input", this.schedule);
		this.box?.removeClass("pptx-caret-host");
		this.box = null;
		this.el?.remove();
		this.el = null;
	}

	private visibility = (): void => {
		if (this.el) this.el.style.animationPlayState = this.el.ownerDocument.hidden ? "paused" : "running";
	};

	private schedule = (): void => {
		if (this.frame || !this.box) return;
		this.frame = this.box.ownerDocument.defaultView!.requestAnimationFrame(() => {
			this.frame = 0;
			this.update();
		});
	};

	private update(): void {
		const el = this.el;
		const box = this.box;
		if (!el || !box) return;
		const rect = this.caretRect(box);
		if (!rect) {
			el.addClass("is-hidden");
			return;
		}
		const blink = el.getAnimations()[0];
		el.removeClass("is-hidden");
		el.setCssStyles({
			left: `${rect.left}px`,
			top: `${rect.top}px`,
			height: `${rect.height}px`,
		});
		// Restart the blink, so the caret is solid the instant it moves rather
		// than invisible for the rest of the off half of the cycle.
		if (blink) blink.currentTime = 0;
	}

	private caretRect(box: HTMLElement): { left: number; top: number; height: number } | null {
		const selection = box.ownerDocument.getSelection();
		if (!selection || selection.rangeCount === 0) return null;
		const range = selection.getRangeAt(0);
		// A highlighted range draws itself; a caret on top of it says nothing.
		if (!range.collapsed) return null;
		if (!box.contains(range.startContainer)) return null;

		const parent = range.startContainer;
		const before = parent.childNodes[range.startOffset - 1];
		const after = parent.childNodes[range.startOffset];
		const math = (node?: Node) => node?.instanceOf(HTMLElement) && node.classList.contains("pptx-math");
		if (math(before) || math(after)) {
			const trailing = math(before);
			const rect = ((trailing ? before : after) as HTMLElement).getBoundingClientRect();
			return { left: trailing ? rect.right : rect.left, top: rect.top, height: rect.height };
		}
		const rects = range.getClientRects();
		const rect = rects.length > 0 ? rects[rects.length - 1] : null;
		if (rect && rect.height > 0) return { left: rect.left, top: rect.top, height: rect.height };

		// An empty paragraph has no rect of its own, so the caret goes where the
		// first character would land: the line's own box, read the way it aligns.
		const node = range.startContainer;
		const host = node.instanceOf(Element) ? node : node.parentElement;
		const line = host?.getBoundingClientRect();
		if (!host || !line || line.height === 0) return null;
		const align = box.ownerDocument.defaultView!.getComputedStyle(host).textAlign;
		const left =
			align === "center"
				? line.left + line.width / 2
				: align === "right" || align === "end"
					? line.right
					: line.left;
		return { left, top: line.top, height: line.height };
	}
}
