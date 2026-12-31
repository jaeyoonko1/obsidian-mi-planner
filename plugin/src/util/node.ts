// A view can live in a pop-out window, whose elements are not instances of this window's classes.
export const isNode = (value: unknown): value is Node => !!value && typeof (value as Node).nodeType === 'number';
export const isElement = (value: unknown): value is HTMLElement => isNode(value) && value.nodeType === 1;
export const isTag = <K extends keyof HTMLElementTagNameMap>(value: unknown, tag: K): value is HTMLElementTagNameMap[K] =>
  isElement(value) && value.localName === tag;
