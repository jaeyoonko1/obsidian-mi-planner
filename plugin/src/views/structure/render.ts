import { setIcon } from "obsidian";
import type { Issue, Level } from "../../contract";
import { issueDueDays } from "../../core/today";
import type { BoardScope } from "../../core/structure/boards";
import { LEVEL_COLORS } from "../../core/structure/definitions";
import type { MiIcon } from "../../ui/icons";
import { drawIcons, esc as escapeText, icon } from "../../util/dom";
import { columns, type BoardView } from "../structureBoards";
import { addRow } from "../issueInline";

export function esc(value: unknown): string {
  return escapeText(String(value ?? ""));
}
export function tool(action: string, label: string, glyph: MiIcon, classes = ""): string {
  return '<button type="button" class="btn ' + classes + '" data-action="' + action + '">' + icon(glyph) + esc(label) + '</button>';
}
export function bindIcons(root: HTMLElement): void {
  drawIcons(root);
  for (const target of Array.from(root.querySelectorAll<HTMLElement>("[data-mi-level-icon]"))) {
    const key = target.dataset.miLevelIcon || "diamond";
    setIcon(target, key.startsWith("lucide-") ? key : "lucide-" + key);
    const svg = target.querySelector("svg");
    svg?.classList.add("i", "s");
    svg?.setAttribute("aria-hidden", "true");
  }
}
export function levelIcon(level?: Level): string {
  const color = level?.color.replace(/^var\(--mi-(\w+)\)$/, "$1");
  const token = color && LEVEL_COLORS.includes(color) ? color : "accent";
  return '<span class="lvi mi-level-' + token + '" aria-hidden="true" data-mi-level-icon="' + esc(level?.icon || "diamond") + '"></span>';
}
export function statusRing(status: Issue["status"]): string {
  return '<span aria-hidden="true" class="mi-status-ring mi-status-' + status + '">' + (status === "done" ? "✓" : status === "hold" ? "Ⅱ" : "") + '</span>';
}
export function mark(issue: Issue): string {
  return issue.mark === "star" ? '<span class="mk star" aria-label="중요">★</span>'
    : issue.mark === "urgent" ? '<span class="mk urgent" aria-label="긴급">!</span>' : "";
}
export function dueLabel(issue: Issue, today: string): string {
  const date = issue.due;
  if (!date) return '<span class="meta">—</span>';
  const days = issueDueDays(issue, today);
  const tone = days === null ? "" : days < 0 ? " over" : days <= 1 ? " today" : "";
  const label = days === null ? date.slice(5).replace("-", "/") : days < 0 ? -days + "일 지남" : days === 0 ? "오늘" : days === 1 ? "내일" :
    date.slice(5).replace("-", "/") + " · D-" + days;
  return '<span class="due' + tone + '" title="' + esc(date) + '">' + esc(label) + '</span>';
}

export const structureMarkup = '<div class="tb mi-board-bar"></div><div data-structure-toolbar></div><div class="st" tabindex="0" role="region" aria-label="구조 표"><div class="sth">' +
  '<div>계층 / 이슈</div><div class="clv">수준</div><div>상태 · 완료</div><div class="cpath">상위 경로</div>' +
  '<div>제품 · Step</div><div>요청자</div><div class="mi-structure-due">납기</div></div><div data-structure-rows></div></div>' +
  '<div data-structure-inline><div class="mi-structure-inline-context"><span class="meta" data-inline-context>최상위</span>' +
  '<button type="button" class="btn ghost" data-inline-child aria-pressed="false">선택한 이슈 아래</button>' +
  '<span class="sp"></span><button type="button" class="ib" data-structure-help aria-label="구조 단축키" aria-expanded="false">?</button></div>' +
  addRow("이슈 추가") + '</div>' +
  '<div class="hint"><span><kbd>↑↓</kbd> 이동(상세가 따라옴)</span><span><kbd>Enter</kbd> 제목</span><span><kbd>Ctrl</kbd>+<kbd>Enter</kbd> 같은 위치 추가</span>' +
  '<span><kbd>Shift</kbd>+<kbd>Enter</kbd> 하위 추가</span><span><kbd>Alt</kbd>+<kbd>←→</kbd> 안으로·밖으로</span>' +
  '<span>끌어서 가운데=하위 · 가장자리=같은 수준</span><span><kbd>Del</kbd> 휴지통</span><span><kbd>Ctrl</kbd>+<kbd>Z</kbd> 되돌리기</span></div>';

export function syncBoardHeaders(header: HTMLElement, visible: number[]): void {
  for (const [key, name] of [[7, "mi-board-rank"], [8, "mi-board-code"]] as const) {
    const cell = header.querySelector("." + name);
    if (!visible.includes(key)) cell?.remove();
    else if (!cell) header.insertAdjacentHTML("beforeend", '<div class="' + name + '">' + columns[key] + '</div>');
  }
}

export function boardBarHtml(all: boolean, scope: BoardScope, view: Pick<BoardView, "query" | "incomplete">): string {
  return '<button type="button" class="btn" data-action="all" aria-pressed="' + all + '">전체 이슈</button>' +
    '<div class="seg" aria-label="구조 범위">' +
    (["personal", "department"] as const).map(key => '<button type="button" data-board-scope="' + key +
      '" class="' + (key === scope ? "on" : "") + '" aria-pressed="' + (key === scope) + '">' +
      (key === "personal" ? "개인" : "부서") + '</button>').join("") + '</div>' +
    '<button type="button" class="btn ghost" data-board-new="' + scope + '">+ 구조 추가</button>' +
    (all ? "" : '<button type="button" class="btn ghost" data-action="rename">이름 변경</button>' +
      '<button type="button" class="btn" data-board-import data-action="import">이슈 불러오기</button>') +
    '<span class="sp"></span><input type="search" data-board-search aria-label="보드에서 검색" placeholder="번호 · 제목 검색" value="' +
    esc(view.query) + '"><button type="button" class="btn" data-action="incomplete" aria-pressed="' + view.incomplete + '">미완료</button>' +
    '<button type="button" class="btn" data-action="columns">열 · 정렬</button>';
}

// Changing the child list of a mounted row invalidates styles throughout the
// workspace. Keep equal subtrees (including SVGs) and patch text in place.
export function patchRow(current: Element, next: Element): void {
  if (current.isEqualNode(next)) return;
  for (const name of current.getAttributeNames()) {
    if (!next.hasAttribute(name)) current.removeAttribute(name);
  }
  for (const name of next.getAttributeNames()) {
    const value = next.getAttribute(name)!;
    if (current.getAttribute(name) !== value) current.setAttribute(name, value);
  }
  if (current.childNodes.length !== next.childNodes.length) {
    current.replaceChildren(...next.childNodes);
    return;
  }
  for (let i = 0; i < current.childNodes.length; i++) {
    const from = current.childNodes[i], to = next.childNodes[i];
    if (from.nodeName !== to.nodeName) from.replaceWith(to.cloneNode(true));
    else if (from.nodeType === Node.TEXT_NODE) {
      if (from.nodeValue !== to.nodeValue) from.nodeValue = to.nodeValue;
    } else patchRow(from as Element, to as Element);
  }
}
