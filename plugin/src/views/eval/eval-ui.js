import { setIcon } from "obsidian";
const icons = { alert: "triangle-alert", hier: "network", x: "x", chev: "chevron-right", board: "layout-dashboard", refresh: "refresh-cw", paste: "clipboard-paste", step: "arrow-right", todo: "square-check", up: "chevron-up", down: "chevron-down", del: "trash-2", edit: "pencil", ok: "check" };
export function svg(id, cls = "i") {
  const holder = el("span", cls);
  holder.setAttribute("aria-hidden", "true");
  setIcon(holder, icons[id] || id);
  return holder;
}
export function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function emptyState({ title, desc, action, icon: ic = "todo" }) {
  const box = el("div", "estate");
  const mark = el("span", "empty-mark");
  mark.append(svg(ic));
  box.append(mark, el("b", "", title));
  if (desc) box.append(el("span", "empty-desc", desc));
  if (action) {
    const b = el("button", "btn sm", action.label);
    b.type = "button";
    b.addEventListener("click", action.run);
    box.append(b);
  }
  return box;
}

export function errorState(message, retry) {
  const box = el("div", "estate error-state");
  box.setAttribute("role", "alert");
  const mark = el("span", "empty-mark");
  mark.append(svg("alert"));
  box.append(mark, el("b", "", "불러오지 못했어요"), el("span", "empty-desc", message || "알 수 없는 오류"));
  if (retry) {
    const b = el("button", "btn sm", "다시 시도");
    b.type = "button";
    b.addEventListener("click", retry);
    box.append(b);
  }
  return box;
}

export function skeleton(rows = 4) {
  const box = el("div", "skel");
  box.setAttribute("aria-busy", "true");
  box.setAttribute("aria-label", "불러오는 중");
  for (let i = 0; i < rows; i++) box.append(el("i", ""));
  return box;
}

// Single-choice chip row (D-12). items: [value, label]; `pressed` is compared with ===.
export function chipRow(items, current, onPick, cls = "") {
  const wrap = el("div", "chips " + cls);
  wrap.setAttribute("role", "group");
  for (const [value, label, extra] of items) {
    const b = el("button", "chip", label);
    b.type = "button";
    b.dataset.value = String(value);
    b.setAttribute("aria-pressed", String(value === current));
    if (extra) b.title = extra;
    b.addEventListener("click", () => onPick(value));
    wrap.append(b);
  }
  return wrap;
}
