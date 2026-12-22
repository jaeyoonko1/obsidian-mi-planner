Element.prototype.instanceOf = function(type) { return this instanceof type; };
const g = globalThis as unknown as Record<string, unknown>;
g.createEl = (tag: string) => document.createElement(tag);
g.createSvg = (tag: string) => document.createElementNS("http://www.w3.org/2000/svg", tag);
g.createDiv = () => document.createElement("div");
g.createSpan = () => document.createElement("span");

// Obsidian adds these to elements; the renderer uses them freely.
const proto = (window as unknown as { Element: { prototype: Element } }).Element
	.prototype as Element & Record<string, unknown>;
// Obsidian takes a space-separated string as readily as separate arguments;
// classList does not, and throws on the space. Splitting here keeps the shim
// honest about what the real API accepts.
const tokens = (classes: string[]): string[] =>
	classes.flatMap((cls) => cls.split(/\s+/).filter(Boolean));
proto.addClass = function (this: Element, ...classes: string[]) {
	this.classList.add(...tokens(classes));
	return this;
};
proto.removeClass = function (this: Element, ...classes: string[]) {
	this.classList.remove(...tokens(classes));
	return this;
};
proto.hasClass = function (this: Element, cls: string) {
	return this.classList.contains(cls);
};
proto.toggleClass = function (this: Element, cls: string, value: boolean) {
	this.classList.toggle(cls, value);
	return this;
};
proto.setText = function (this: Element, text: string) {
	this.textContent = text;
};
proto.empty = function (this: Element) {
	while (this.firstChild) this.removeChild(this.firstChild);
};
proto.detach = function (this: Element) {
	this.parentNode?.removeChild(this);
};
proto.setCssStyles = function (this: HTMLElement | SVGElement, styles: Record<string, string>) {
	Object.assign(this.style, styles);
};

// Obsidian declares createEl as a generic that narrows the return type to the
// element the tag names. The shim answers with a plain HTMLElement, which is
// all the renderer asks of it, so the installation goes through the prototype
// as a bag of slots rather than pretending to satisfy that signature.
const htmlProto = (window as unknown as { HTMLElement: { prototype: HTMLElement } })
	.HTMLElement.prototype;
const htmlSlots = htmlProto as unknown as Record<string, unknown>;
htmlSlots.createEl = function (
	this: HTMLElement,
	tag: string,
	options?: { cls?: string; text?: string },
) {
	const child = document.createElement(tag);
	if (options?.cls) child.addClass(options.cls);
	if (options?.text !== undefined) child.setText(options.text);
	this.appendChild(child);
	return child;
};
htmlSlots.createDiv = function (this: HTMLElement, options?: { cls?: string; text?: string }) {
	return this.createEl("div", options);
};
htmlSlots.createSpan = function (this: HTMLElement, options?: { cls?: string; text?: string }) {
	return this.createEl("span", options);
};

