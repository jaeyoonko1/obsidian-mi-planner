import { formatLength, parseLength } from './length';
import { showOwnedMenu } from '../../ui/menu';
import { Menu, setIcon, setTooltip } from "obsidian";
import { t } from "../i18n";

export type LayoutChoice = ReturnType<typeof import("../edit/slideCommands").listLayouts>[number];

export function renderLayoutChoice(layout: LayoutChoice, el: HTMLElement, choose: (apply: boolean) => void): void {
	const row = el.createDiv({cls:"mi-office pptx-layout-choice"});
	const preview = row.createDiv({cls:"pptx-layout-preview"});
	preview.style.aspectRatio = String(layout.ratio);
	for (const box of layout.boxes) {
		preview.createSpan().setCssStyles({left:box.left*100+"%",top:box.top*100+"%",
			width:box.width*100+"%",height:box.height*100+"%"});
	}
	row.createSpan({text:layout.name});
	for (const apply of [false,true]) {
		const button = row.createEl("button",{text:t(apply ? "cmd.applyLayout" : "cmd.newSlide")});
		button.addEventListener("click", event => {
			event.stopPropagation();
			choose(apply);
		});
	}
}

export interface RibbonButton {
	kind: "button";
	icon?: string;
	label?: string;
	tooltip: string;
	onClick: () => void;
	isEnabled?: () => boolean;
	isActive?: () => boolean;
}

export interface RibbonMenu {
	kind: "menu";
	icon?: string;
	label?: string;
	tooltip: string;
	build: (menu: Menu) => void;
	isEnabled?: () => boolean;
}

interface RibbonCombo {
	kind: "combo";
	tooltip: string;
	width: string;
	numeric?: boolean;
	options: () => string[] | Promise<string[]>;
	value: () => string;
	onChange: (value: string) => void;
	isEnabled: () => boolean;
}

export interface RibbonSelect {
	kind: "select";
	tooltip: string;
	width?: string;
	options: () => { value: string; label: string }[];
	value: () => string;
	onChange: (value: string) => void;
	isEnabled?: () => boolean;
}

export interface RibbonColor {
	kind: "color";
	tooltip: string;
	icon: string;
	value: () => string | null;
	onChange: (value: string | null) => void;
	/** Offer a "no fill" / "no outline" entry. */
	allowNone?: boolean;
	isEnabled?: () => boolean;
}

export interface RibbonNumber {
	kind: "number";
	length?: boolean;
	tooltip: string;
	label?: string;
	step?: number;
	width?: string;
	/** null when the selection has no single value. */
	value: () => number | null;
	onChange: (value: number) => void;
	isEnabled?: () => boolean;
}

export interface RibbonSeparator {
	kind: "separator";
}

export type RibbonItem =
	| RibbonButton
	| RibbonMenu
	| RibbonCombo
	| RibbonSelect
	| RibbonColor
	| RibbonNumber
	| RibbonSeparator;

export interface RibbonGroup {
	text?: boolean;
	title: string;
	items: RibbonItem[];
}

export interface RibbonTab {
	id: string;
	title: string;
	groups: RibbonGroup[];
	/** Contextual tabs (Table) only appear while they apply to the selection. */
	visible?: () => boolean;
}

/**
 * A tabbed ribbon in the PowerPoint idiom.
 *
 * Controls are declared as data and re-evaluated on every `update()`, so a
 * command that becomes unavailable — align with nothing selected, ungroup on a
 * plain shape — greys itself out without any per-control bookkeeping.
 */
export interface RibbonOptions {
	/** Start collapsed, and report the state back so it can be remembered. */
	collapsed?: boolean;
	initialTab?: string;
	onStateChange?: (state: { collapsed: boolean; tab: string }) => void;
}

let nextComboId = 0;
const shortcuts = new Map<string, string>([
	[t("cmd.undo"), "Ctrl+Z"], [t("cmd.redo"), "Ctrl+Y"], [t("cmd.save"), "Ctrl+S · 다른 이름으로 저장 Ctrl+Shift+S"],
	[t("cmd.copy"), "Ctrl+C"], [t("cmd.cut"), "Ctrl+X"], [t("cmd.paste"), "Ctrl+V"],
	[t("cmd.selectAll"), "Ctrl+A"], [t("cmd.duplicate"), "Ctrl+D"], [t("cmd.delete"), "Delete"],
	[t("cmd.bold"), "Ctrl+B"], [t("cmd.italic"), "Ctrl+I"], [t("cmd.underline"), "Ctrl+U"],
	[t("cmd.copyFormat"), "Ctrl+Shift+C"], [t("cmd.pasteFormat"), "Ctrl+Shift+V"],
	[t("cmd.alignLeft"), "Ctrl+L"], [t("cmd.alignCentre"), "Ctrl+E"], [t("cmd.alignRight"), "Ctrl+R"],
	[t("cmd.justify"), "Ctrl+J"], [t("cmd.hyperlink"), "Ctrl+K"], [t("cmd.newSlide"), "Ctrl+M"],
	[t("cmd.duplicateSlide"), "Ctrl+Shift+D"], [t("cmd.group"), "Ctrl+G"], [t("cmd.ungroup"), "Ctrl+Shift+G"],
	[t("cmd.presentFromStartTooltip"), "F5"], [t("cmd.presentFromCurrentTooltip"), "Shift+F5"],
	[t("cmd.selectionPaneTooltip"), "Alt+F10"], [t("cmd.guidesTooltip"), "Alt+F9"],
	[t("cmd.find"), "Ctrl+H"], [t("cmd.superscript"), "Ctrl+Shift+="], [t("cmd.subscript"), "Ctrl+="],
	[t("cmd.fontSize"), "Ctrl+] / Ctrl+["], [t("cmd.arrangeTooltip"), "Ctrl+Shift+] / Ctrl+Shift+["],
	[t("cmd.moveSlideUp"), "Ctrl+↑"], [t("cmd.moveSlideDown"), "Ctrl+↓"],
]);

function ribbonTip(label: string): string {
	const shortcut = shortcuts.get(label);
	return shortcut ? label + " (" + shortcut + ")" : label;
}

export class Ribbon {
	private readonly root: HTMLElement;
	private readonly tabsEl: HTMLElement;
	private readonly bodyEl: HTMLElement;
	private readonly folds = new Map<HTMLElement, HTMLButtonElement>();
	private expanded: HTMLButtonElement | null = null;
	private readonly overflow: HTMLElement;
	private groups: HTMLElement[] = [];
	private readonly events = new AbortController();
	private readonly textRefreshers: (() => void)[] = [];
	private readonly refreshers: (() => void)[] = [];
	private activeTab: string;
	private collapsed: boolean;
	/** The tab to return to once a contextual tab stops applying. */
	private tabBeforeContext: string | null = null;
	private visibleContextual = new Set<string>();
	private resizeObserver: ResizeObserver | null = null;

	constructor(
		containerEl: HTMLElement,
		private readonly tabs: RibbonTab[],
		private readonly options: RibbonOptions = {},
	) {
		this.root = containerEl.createDiv({ cls: "pptx-ribbon" });
		containerEl.prepend(this.root);
		this.tabsEl = this.root.createDiv({ cls: "pptx-ribbon-tabs" });
		this.bodyEl = this.root.createDiv({ cls: "pptx-ribbon-body" });
		this.overflow = this.root.createDiv({ cls: "pptx-ribbon-overflow" });
		this.setOverflow(false);
		const { signal } = this.events;
		this.root.ownerDocument.addEventListener("pointerdown", event => {
			const target = event.target as Element;
			if (!this.overflow.hidden && !this.overflow.contains(target) && !target.closest(".pptx-ribbon-fold, .pptx-combo-list"))
				this.setOverflow(false);
		}, {capture: true, signal});
		this.root.ownerDocument.addEventListener("keydown", event => {
			if (event.key !== "Escape" || this.overflow.hidden || event.isComposing || event.keyCode === 229 ||
				(event.target as Element).closest(".pptx-combo")) return;
			this.setOverflow(false);
			this.expanded?.focus();
			event.stopPropagation();
		}, {capture: true, signal});
		this.collapsed = options.collapsed ?? false;
		const wanted = options.initialTab;
		this.activeTab = tabs.some((tab) => tab.id === wanted && !tab.visible)
			? (wanted as string)
			: (tabs[0]?.id ?? "");
		this.buildTabs();
		this.showTab(this.activeTab);
		this.applyCollapsed();

		this.resizeObserver = new ResizeObserver(() => this.fitGroups());
		this.resizeObserver.observe(this.bodyEl);
	}

	private setOverflow(open: boolean): void {
		this.overflow.hidden = !open;
		this.expanded?.setAttribute("aria-expanded", String(open));
	}

	private fitGroups(): void {
		if (this.collapsed) return;
		this.setOverflow(false);
		const style = getComputedStyle(this.bodyEl);
		const available = this.bodyEl.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
		if (!available) return;
		// Measure both representations together before moving any controls.
		for (const [group, button] of this.folds) {
			group.hidden = button.hidden = false;
			button.removeClass("pptx-ribbon-more");
			if (group.parentElement !== this.bodyEl) this.bodyEl.insertBefore(group, button);
		}
		const widths = this.groups.map(group => group.getBoundingClientRect().width);
		const buttons = this.groups.map(group => this.folds.get(group)!.getBoundingClientRect().width);
		const priority = [t("group.drawing"), t("group.editing"), t("group.clipboard"), t("group.slides"),
			t("group.undo"), t("group.paragraph"), t("group.font")];
		const rank = (i: number) => this.activeTab === "home" ? priority.indexOf(this.folds.get(this.groups[i])!.textContent!) : -i;
		let width = widths.reduce((a,b) => a+b, 0);
		const folded = new Set<number>();
		for (const i of this.groups.map((_, i) => i).sort((a,b) => rank(a)-rank(b))) {
			if (width <= available) break;
			if (widths[i] <= buttons[i]) continue;
			folded.add(i);
			width -= widths[i] - buttons[i];
		}
		this.groups.forEach((group, i) => {
			const button = this.folds.get(group)!;
			button.hidden = !folded.has(i);
			if (button.hidden) return;
			if (!this.overflow.childElementCount) button.addClass("pptx-ribbon-more");
			group.hidden = true;
			this.overflow.append(group);
		});
	}

	private buildTabs(): void {
		for (const tab of this.tabs) {
			const el = this.tabsEl.createEl("button", { cls: "pptx-ribbon-tab", text: tab.title });
			el.dataset.tab = tab.id;
			if (tab.visible) el.addClass("is-contextual");
			el.addEventListener("mousedown", (event) => event.preventDefault());
			el.addEventListener("click", () => {
				// Choosing a tab by hand cancels the automatic return.
				this.tabBeforeContext = null;
				if (this.collapsed) this.setCollapsed(false);
				this.showTab(tab.id);
			});
		}
		const toggle = this.tabsEl.createEl("button", { cls: "pptx-ribbon-collapse clickable-icon" });
		toggle.addEventListener("mousedown", (event) => event.preventDefault());
		toggle.addEventListener("click", () => this.setCollapsed(!this.collapsed));
		this.collapseButton = toggle;
	}

	private collapseButton: HTMLElement | null = null;

	setCollapsed(collapsed: boolean): void {
		this.collapsed = collapsed;
		this.applyCollapsed();
		this.options.onStateChange?.({ collapsed, tab: this.activeTab });
	}

	private applyCollapsed(): void {
		this.root.toggleClass("is-collapsed", this.collapsed);
		this.setOverflow(false);
		if (this.collapseButton) {
			setIcon(this.collapseButton, this.collapsed ? "chevron-down" : "chevron-up");
			this.collapseButton.setAttribute("aria-label", this.collapsed ? t("ribbon.expand") : t("ribbon.collapse"));
			setTooltip(this.collapseButton, this.collapsed ? t("ribbon.expand") : t("ribbon.collapse"));
		}
	}

	showTab(id: string): void {
		this.activeTab = id;
		for (const el of Array.from(this.tabsEl.children)) {
			const tabEl = el as HTMLElement;
			tabEl.toggleClass("is-active", tabEl.dataset.tab === id);
		}
		this.root.querySelectorAll(".pptx-combo-list").forEach(el => el.remove());
		this.bodyEl.empty();
		this.overflow.empty();
		this.groups = [];
		this.folds.clear();
		this.expanded = null;
		this.setOverflow(false);
		this.textRefreshers.length = 0;
		this.refreshers.length = 0;
		const tab = this.tabs.find((entry) => entry.id === id);
		if (!tab) return;
		// Contextual tabs are not worth remembering: they only apply while
		// something specific is selected, which will not be true next time.
		if (!tab.visible) this.options.onStateChange?.({ collapsed: this.collapsed, tab: id });
		for (const group of tab.groups) this.buildGroup(group);
		this.update();
		if (this.resizeObserver) this.fitGroups();
	}

	get currentTab(): string {
		return this.activeTab;
	}

	private buildGroup(group: RibbonGroup): void {
		const el = this.bodyEl.createDiv({ cls: "pptx-ribbon-group" });
		this.groups.push(el);
		const fold = this.bodyEl.createEl("button", {cls:"pptx-ribbon-fold", text:group.title});
		fold.hidden = true;
		fold.setAttribute("aria-expanded", "false");
		fold.addEventListener("mousedown", event => event.preventDefault());
		fold.addEventListener("click", () => {
			const open = this.overflow.hidden || fold !== this.expanded;
			this.setOverflow(false);
			this.expanded = fold;
			for (const child of Array.from(this.overflow.children)) (child as HTMLElement).hidden = child !== el;
			this.setOverflow(open);
			if (open) {
				const left = fold.getBoundingClientRect().left - this.root.getBoundingClientRect().left;
				this.overflow.style.left = Math.max(0, Math.min(left, this.root.clientWidth - this.overflow.offsetWidth)) + "px";
			}
		});
		this.folds.set(el, fold);
		const split = group.title === t("group.font") ? 2 : group.title === t("group.paragraph") ? 4 : 0;
		el.setAttribute("role", "group");
		el.setAttribute("aria-label", group.title);
		if (group.title === t("group.undo")) el.addClass("pptx-quick-actions");
		const row = el.createDiv({ cls: "pptx-ribbon-row" });
		const start = this.refreshers.length;
		if (split) {
			el.addClass("pptx-ribbon-double");
			const bottom = el.createDiv({ cls: "pptx-ribbon-row" });
			group.items.forEach((item, i) => {
				if (item.kind !== "separator") this.buildItem(i < split ? row : bottom, item);
			});
		} else {
			for (const item of group.items) this.buildItem(row, item);
			el.createDiv({ cls: "pptx-ribbon-group-title", text: group.title });
		}
		if (group.text) this.textRefreshers.push(...this.refreshers.slice(start));
	}

	private buildItem(parent: HTMLElement, item: RibbonItem): void {
		switch (item.kind) {
			case "separator":
				parent.createDiv({ cls: "pptx-ribbon-sep" });
				return;

			case "button": {
				const el = parent.createEl("button", { cls: "pptx-ribbon-btn" });
				// Keeping focus on the canvas is what lets the arrow keys keep working
				// after a click up here; a focused button would swallow them.
				el.addEventListener("mousedown", (event) => event.preventDefault());
				if (item.icon) setIcon(el.createSpan({ cls: "pptx-ribbon-icon" }), item.icon);
				if (item.label) el.createSpan({ cls: "pptx-ribbon-label", text: item.label });
				el.setAttribute("aria-label", item.tooltip);
				setTooltip(el, ribbonTip(item.tooltip));
				el.title = ribbonTip(item.tooltip);
				el.addEventListener("click", (event) => {
					event.preventDefault();
					if (el.hasClass("is-disabled")) return;
					item.onClick();
				});
				this.refreshers.push(() => {
					el.disabled = item.isEnabled ? !item.isEnabled() : false;
					el.toggleClass("is-disabled", el.disabled);
					el.toggleClass("is-active", item.isActive ? item.isActive() : false);
				});
				return;
			}

			case "menu": {
				const el = parent.createEl("button", { cls: "pptx-ribbon-btn has-menu" });
				el.addEventListener("mousedown", (event) => event.preventDefault());
				if (item.icon) setIcon(el.createSpan({ cls: "pptx-ribbon-icon" }), item.icon);
				if (item.label) el.createSpan({ cls: "pptx-ribbon-label", text: item.label });
				setIcon(el.createSpan({ cls: "pptx-ribbon-caret" }), "chevron-down");
				el.setAttribute("aria-label", item.tooltip);
				setTooltip(el, ribbonTip(item.tooltip));
				el.title = ribbonTip(item.tooltip);
				el.addEventListener("click", (event) => {
					event.preventDefault();
					if (el.hasClass("is-disabled")) return;
					const menu = new Menu();
					item.build(menu);
					const rect = el.getBoundingClientRect();
					showOwnedMenu(el.ownerDocument, () => menu.showAtPosition({ x: rect.left, y: rect.bottom }), menu);
				});
				this.refreshers.push(() => {
					el.disabled = item.isEnabled ? !item.isEnabled() : false;
					el.toggleClass("is-disabled", el.disabled);
				});
				return;
			}

			case "combo":
				this.buildCombo(parent, item);
				return;

			case "select": {
				const el = parent.createEl("select", { cls: "pptx-ribbon-select dropdown" });
				if (item.width) el.style.width = item.width;
				el.setAttribute("aria-label", item.tooltip);
				setTooltip(el, item.tooltip);
				let signature = "";
				el.addEventListener("change", () => item.onChange(el.value));
				this.refreshers.push(() => {
					const options = item.options();
					const next = options.map((o) => o.value).join("\0");
					if (next !== signature) {
						signature = next;
						el.empty();
						for (const option of options) {
							el.createEl("option", { value: option.value, text: option.label });
						}
					}
					// A mixed selection has no single value; leave the control blank
					// rather than claiming the first shape's value applies to all.
					const value = item.value();
					el.value = value;
					if (el.value !== value) el.selectedIndex = -1;
					el.disabled = item.isEnabled ? !item.isEnabled() : false;
				});
				return;
			}

			case "number": {
				const wrap = parent.createDiv({ cls: "pptx-ribbon-number" });
				if (item.label) wrap.createSpan({ cls: "pptx-ribbon-number-label", text: item.label });
				const el = wrap.createEl("input", { type: item.length ? "text" : "number" });
				if (item.length) el.inputMode = "decimal";
				else el.step = String(item.step ?? 1);
				if (item.width) el.style.width = item.width;
				el.setAttribute("aria-label", item.tooltip);
				if (item.length) el.setAttribute("aria-description", "기본 단위 cm · 120px처럼 입력할 수도 있어요.");
				const refresh = () => {
					const value = item.value();
					el.value = value === null ? "" : item.length ? formatLength(value) : String(Math.round(value * 10) / 10);
				};
				if (item.length) el.addEventListener("focus", () => el.select());
				el.addEventListener("change", () => {
					const value = item.length ? parseLength(el.value) : el.valueAsNumber;
					if (value !== null && Number.isFinite(value)) item.onChange(value);
					refresh();
				});
				el.addEventListener("keydown", (event) => {
					if (event.isComposing || event.keyCode === 229) return;
					event.stopPropagation();
					if (event.key === "Enter") { event.preventDefault(); el.blur(); }
					if (event.key === "Escape") { event.preventDefault(); refresh(); el.blur(); }
					if (item.length && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
						event.preventDefault();
						const current = item.value();
						const px = current !== null && el.value === formatLength(current) ? current : parseLength(el.value);
						if (px !== null) {
							item.onChange(px + (event.key === "ArrowUp" ? 1 : -1));
							refresh();
						}
					}
				});
				this.refreshers.push(() => {
					// Never fight the user's typing: only write while unfocused.
					if (el.ownerDocument.activeElement !== el) refresh();
					el.disabled = item.isEnabled ? !item.isEnabled() : false;
				});
				return;
			}

			case "color": {
				const el = parent.createEl("button", { cls: "pptx-ribbon-btn pptx-ribbon-color" });
				el.addEventListener("mousedown", (event) => event.preventDefault());
				setIcon(el.createSpan({ cls: "pptx-ribbon-icon" }), item.icon);
				const swatch = el.createDiv({ cls: "pptx-ribbon-swatch" });
				el.setAttribute("aria-label", item.tooltip);
				setTooltip(el, item.tooltip);
				el.addEventListener("click", (event) => {
					event.preventDefault();
					if (el.hasClass("is-disabled")) return;
					openColorPopup(el, item);
				});
				this.refreshers.push(() => {
					const value = item.value();
					swatch.setCssStyles({ background: value ?? "transparent" });
					swatch.toggleClass("is-none", value === null);
					el.disabled = item.isEnabled ? !item.isEnabled() : false;
					el.toggleClass("is-disabled", el.disabled);
				});
				return;
			}
		}
	}

	updateText(): void {
		for (const refresh of this.textRefreshers) refresh();
	}

	private buildCombo(parent: HTMLElement, item: RibbonCombo): void {
		const input = parent.createEl("input", {cls:"pptx-ribbon-select pptx-combo"});
		input.style.width = item.width;
		input.setAttribute("aria-label", item.tooltip);
		input.title = ribbonTip(item.tooltip);
		input.setAttribute("role", "combobox");
		input.setAttribute("aria-expanded", "false");
		input.autocomplete = "off";
		if (item.numeric) input.inputMode = "decimal";
		const popup = this.root.createDiv({cls:"pptx-combo-list"});
		popup.id = "pptx-list-" + ++nextComboId;
		input.setAttribute("aria-controls", popup.id);
		popup.hidden = true;
		popup.setAttribute("role", "listbox");
		let options: string[] = [];
		let dirty = false;
		let active = -1;
		const finish = (value: string) => {
			dirty = false;
			value = value.trim();
			if (!value || (item.numeric && (!/^\d+(\.\d{1,2})?$/.test(value) || +value < 1 || +value > 4000))) {
				input.value = item.value();
				return;
			}
			input.value = value;
			item.onChange(value);
		};
		const show = () => {
			const query = dirty ? input.value.toLocaleLowerCase() : "";
			popup.empty();
			input.removeAttribute("aria-activedescendant");
			active = -1;
			for (const name of options) {
				if (!name.toLocaleLowerCase().includes(query)) continue;
				const choice = popup.createEl("button", {text:name});
				choice.setAttribute("role", "option");
				choice.tabIndex = -1;
				choice.id = popup.id + "-" + popup.childElementCount;
				choice.addEventListener("mousedown", e => e.preventDefault());
				choice.addEventListener("click", () => { finish(name); input.blur(); });
			}
			popup.hidden = !popup.childElementCount;
			input.setAttribute("aria-expanded", String(!popup.hidden));
		};
		input.addEventListener("focus", async () => {
			input.select();
			const rect = input.getBoundingClientRect(), root = this.root.getBoundingClientRect();
			popup.style.left = "min(" + Math.max(0,rect.left-root.left) + "px, max(0px, 100% - 11 * var(--mi-px-20)))";
			popup.style.top = rect.bottom-root.top + "px";
			options = await item.options();
			if (input.ownerDocument.activeElement === input) show();
		});
		input.addEventListener("input", () => { dirty = true; show(); });
		input.addEventListener("blur", () => {
			popup.hidden = true;
			input.setAttribute("aria-expanded", "false");
			if (dirty) finish(input.value);
		});
		input.addEventListener("keydown", event => {
			if (event.isComposing || event.keyCode === 229) return;
			event.stopPropagation();
			if (event.key === "Escape") {
				dirty = false;
				input.value = item.value();
				input.blur();
			} else if (event.key === "Enter") {
				event.preventDefault();
				const option = popup.children[active];
				finish(option?.textContent ?? input.value);
				input.blur();
			} else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
				event.preventDefault();
				popup.children[active]?.removeClass("is-active");
				active = Math.min(popup.childElementCount-1, Math.max(0, active + (event.key === "ArrowUp" ? -1 : 1)));
				if (active >= 0) input.setAttribute("aria-activedescendant", popup.children[active].id);
				popup.children[active]?.addClass("is-active");
				popup.children[active]?.scrollIntoView({block:"nearest"});
			}
		});
		this.refreshers.push(() => {
			if (input.ownerDocument.activeElement !== input) input.value = item.value();
			input.disabled = !item.isEnabled();
		});
	}

	/** Re-evaluate every control's enabled state and displayed value. */
	update(): void {
		let activeStillVisible = true;
		const nowVisible = new Set<string>();

		for (const el of Array.from(this.tabsEl.children)) {
			const tabEl = el as HTMLElement;
			const id = tabEl.dataset.tab;
			if (!id) continue;
			const tab = this.tabs.find((entry) => entry.id === id);
			const contextual = Boolean(tab?.visible);
			const visible = tab?.visible ? tab.visible() : true;
			tabEl.toggleClass("is-hidden", !visible);
			if (contextual && visible) nowVisible.add(id);
			if (!visible && id === this.activeTab) activeStillVisible = false;
		}

		// A contextual tab appearing means the selection just became something it
		// applies to, so switch to it — and switch back when it goes away.
		for (const id of nowVisible) {
			if (!this.visibleContextual.has(id) && this.activeTab !== id) {
				this.tabBeforeContext = this.activeTab;
				this.showTab(id);
				break;
			}
		}
		if (!activeStillVisible || (this.tabBeforeContext && !nowVisible.has(this.activeTab))) {
			const fallback =
				this.tabBeforeContext ?? this.tabs.find((entry) => !entry.visible)?.id ?? null;
			this.tabBeforeContext = null;
			if (fallback && fallback !== this.activeTab) {
				this.showTab(fallback);
				this.visibleContextual = nowVisible;
				return;
			}
		}
		this.visibleContextual = nowVisible;

		for (const refresh of this.refreshers) refresh();
	}

	destroy(): void {
		this.events.abort();
		this.resizeObserver?.disconnect();
		this.root.detach();
	}
}

/** Theme-neutral palette offered by every colour control. */
const SWATCHES = [
	"#000000",
	"#404040",
	"#808080",
	"#bfbfbf",
	"#ffffff",
	"#c92a2a",
	"#e8590c",
	"#f59f00",
	"#2f9e44",
	"#12b886",
	"#1971c2",
	"#2f6fed",
	"#7048e8",
	"#c2255c",
	"#e64980",
];

/** The colour picker, shared with the floating selection toolbar. */
export function openColorPopup(anchor: HTMLElement, item: RibbonColor): void {
	const viewer = anchor.closest(".pptx-view")?.querySelector<HTMLElement>(".pptx-viewer");
	const rect = anchor.getBoundingClientRect();
	const popup = document.body.createDiv({ cls: "pptx-color-popup" });
	Object.assign(popup.style, {
		position: "fixed",
		left: `${rect.left}px`,
		top: `${rect.bottom + 4}px`,
	});

	const close = (selected = false): void => {
		document.removeEventListener("mousedown", onOutside, true);
		popup.remove();
		if (selected && !viewer?.querySelector(".is-editing")) viewer?.focus({ preventScroll: true });
	};
	const onOutside = (event: MouseEvent): void => {
		if (!popup.contains(event.target as Node)) close();
	};

	const grid = popup.createDiv({ cls: "pptx-color-grid" });
	popup.addEventListener("mousedown", event => {
		if ((event.target as Element).closest("button")) event.preventDefault();
	});
	for (const color of SWATCHES) {
		const cell = grid.createEl("button", { cls: "pptx-color-cell" });
		cell.style.background = color;
		cell.setAttribute("aria-label", color);
		setTooltip(cell, color);
		cell.addEventListener("click", () => {
			item.onChange(color);
			close(true);
		});
	}

	if (item.allowNone) {
		const none = popup.createEl("button", { cls: "pptx-color-option" });
		none.setText(t("common.none"));
		none.addEventListener("click", () => {
			item.onChange(null);
			close(true);
		});
	}

	const custom = popup.createDiv({ cls: "pptx-color-option" });
	const input = custom.createEl("input", { type: "color" });
	input.value = item.value() ?? "#000000";
	custom.createSpan({ text: t("common.custom") });
	input.addEventListener("change", () => {
		item.onChange(input.value);
		close(true);
	});

	window.setTimeout(() => document.addEventListener("mousedown", onOutside, true), 0);
}
