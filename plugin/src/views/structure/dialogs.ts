import { guardFieldHistory, restoreFocus } from '../../contract';
import { placeUndo } from '../../ui/noticeLayout';
import { bindTopLayerMotion } from '../../ui/motion';
import type { Context, Data, Issue, Level } from "../../contract";
import { LEVEL_COLORS, LEVEL_ICONS } from "../../core/structure/definitions";
import { icon } from "../../util/dom";
import { bindIcons, esc, tool } from "./render";

const undoNotices = new WeakMap<Data, () => void>();
export function offerUndo(root: HTMLElement, ctx: Context, message: string): void {
  const { data } = ctx;
  undoNotices.get(data)?.();
  const entry = data.captureUndo?.();
  if (!root.getClientRects().length) return ctx.notify(message);
  const toast = root.ownerDocument.createElement("div");
  toast.className = "toast show";
  toast.setAttribute("role", "status");
  toast.innerHTML = '<span>' + esc(message) + '</span>' + (entry ? tool("undo", "되돌리기", "undo") : "");
  bindIcons(toast);
  // A transformed pane would otherwise become the containing block for position:fixed.
  toast.popover = "manual";
  root.append(toast);
  if (toast.isConnected) toast.showPopover();
  placeUndo(toast);
  const close = () => {
    unsubscribe();
    clearTimeout(timer);
    toast.remove();
    undoNotices.delete(data);
  };
  // The store undoes the latest transaction. Retire stale actions on the next write.
  const unsubscribe = data.subscribe(close);
  const timer = setTimeout(close, 5000);
  undoNotices.set(data, close);
  if (entry) toast.querySelector("button")!.addEventListener("click", () => {
    close();
    if (!root.getClientRects().length) return ctx.notify('작업한 화면을 열고 다시 시도하세요.');
    restoreFocus(root.querySelector<HTMLElement>(".mi-structure .st"));
    void entry.run().then(() => ctx.refresh(), error => notifyError(ctx, error));
  });
}
export function notifyError(ctx: Context, error: unknown): void {
  if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
    ctx.notify('원본 파일을 찾지 못해 저장하지 못했어요. 파일 위치를 확인한 뒤 다시 여세요.');
    return;
  }
  ctx.notify(error instanceof Error ? error.message : "변경을 저장하지 못했어요. 다시 시도하세요.");
}

export function showDialog(host: HTMLElement, title: string, body: string,
  submit: (form: HTMLFormElement, submitter: HTMLElement | null) => Promise<void>, apply = "적용"): HTMLDialogElement {
  const dialog = host.ownerDocument.createElement("dialog");
  dialog.className = "mod mi-structure-dialog";
  dialog.setAttribute("aria-label", title);
  dialog.innerHTML = '<form class="mi-structure-form"><div class="mh"><h2>' + esc(title) +
    '</h2><span class="sp"></span><button class="ib" type="button" data-close aria-label="닫기">' + icon("x") +
    '</button></div><div class="mb">' + body + '<p class="red mi-dialog-error" role="alert" hidden></p></div>' +
    '<div class="mf"><span class="sp"></span><button class="btn" type="button" data-close>취소</button>' +
    '<button class="btn pri" type="submit">' + esc(apply) + '</button></div></form>';
  const form = dialog.querySelector("form")!;
  const button = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
  const message = form.querySelector<HTMLElement>(".mi-dialog-error")!;
  let pending = false;
  dialog.addEventListener("click", event => {
    if ((event.target as HTMLElement).closest("[data-close]") && !pending) dialog.close();
  });
  dialog.addEventListener("cancel", event => { if (pending) event.preventDefault(); });
  bindTopLayerMotion(dialog);
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (pending || (event.submitter ?? button).matches(':disabled')) return;
    pending = true;
    const wasDisabled = button.disabled;
    button.disabled = true;
    message.hidden = true;
    void submit(form,event.submitter).then(() => dialog.close(), (error: unknown) => {
      message.hidden = false;
      message.textContent = error instanceof Error ? error.message : "저장하지 못했어요. 다시 시도하세요.";
      pending = false;
      button.disabled = wasDisabled;
    });
  });
  host.append(dialog);
  bindIcons(dialog);
  guardFieldHistory(dialog);
  dialog.showModal();
  return dialog;
}

export function editLevels(host: HTMLElement, levels: Level[], issues: Iterable<Issue>, save: (levels: Level[], replacements: Map<string, string>) => Promise<void>): void {
  const draft = levels.map(level => ({ ...level }));
  const removed = new Map<string, Level>();
  const replacements = new Map<string, string>();
  const counts = new Map<string, number>();
  for (const issue of issues) counts.set(issue.level, (counts.get(issue.level) ?? 0) + 1);
  const dialog = showDialog(host, "계층 편집", '<div data-level-list></div><div data-level-replacements></div>' + tool("level-add", "수준 추가", "plus"), async () => {
    if (!draft.length || draft.some(level => !level.name.trim())) throw new Error("수준을 하나 이상 두고 각 이름을 입력하세요.");
    for (const key of removed.keys()) {
      if (!draft.some(level => level.key === replacements.get(key))) {
        throw new Error("삭제할 수준을 사용하는 이슈의 대체 수준을 고르세요.");
      }
    }
    await save(draft.map((level, rank) => ({ ...level, rank, name: level.name.trim() })), replacements);
  });
  const list = dialog.querySelector<HTMLElement>("[data-level-list]")!;
  const replacementList = dialog.querySelector<HTMLElement>("[data-level-replacements]")!;
  const options = (values: string[], current: string, labels: string[]) =>
    [...new Set([...values, current])].map(value => '<option value="' + esc(value) + '"' +
      (value === current ? " selected" : "") + '>' + esc(labels[values.indexOf(value)] ?? value) + '</option>').join("");
  const draw = () => {
    list.innerHTML = draft.map((level, index) => {
      const count = counts.get(level.key) ?? 0;
      return '<div class="mi-level-editor-row" draggable="true" data-level-index="' + index + '">' +
        '<input data-level-field="name" aria-label="수준 이름" value="' + esc(level.name) + '">' +
        '<select aria-label="수준 모양" data-level-field="icon">' + options(LEVEL_ICONS, level.icon,
          ["겹층", "깃발", "사람", "마름모", "상자", "폴더", "별"]) + '</select>' +
        '<select aria-label="수준 색" data-level-field="color">' + options(LEVEL_COLORS, level.color,
          ["보라", "민트", "살구", "파랑", "빨강", "주황", "초록"]) + '</select>' +
        '<span class="meta">' + count + '개 사용</span>' +
        '<button class="ib" type="button" data-level-shift="-1" aria-label="위로"' + (index === 0 ? " disabled" : "") + '>↑</button>' +
        '<button class="ib" type="button" data-level-shift="1" aria-label="아래로"' + (index === draft.length - 1 ? " disabled" : "") + '>↓</button>' +
        '<button class="ib" type="button" data-level-remove aria-label="수준 삭제"' + (draft.length === 1 ? " disabled" : "") + '>×</button></div>';
    }).join("");
    replacementList.innerHTML = [...removed.values()].map(level =>
      '<label class="mi-dialog-label">' + esc(level.name) + ' · ' + (counts.get(level.key) ?? 0) +
      '개 이슈의 대체 수준<select required data-replace-level="' + esc(level.key) + '">' +
      '<option value="">수준을 고르세요</option>' + draft.map(item =>
        '<option value="' + esc(item.key) + '"' + (item.key === replacements.get(level.key) ? ' selected' : '') +
        '>' + esc(item.name || item.key) + '</option>').join("") + '</select></label>').join("");
  };
  const indexOf = (element: HTMLElement) => Number(element.closest<HTMLElement>("[data-level-index]")?.dataset.levelIndex ?? -1);
  const reorder = (from: number, to: number) => {
    if (from < 0 || to < 0 || from === to || to >= draft.length) return;
    draft.splice(to, 0, draft.splice(from, 1)[0]);
    draw();
  };
  dialog.addEventListener("input", event => {
    const input = event.target as HTMLInputElement;
    if (input.dataset.replaceLevel) {
      replacements.set(input.dataset.replaceLevel, input.value);
      return;
    }
    const level = draft[indexOf(input)];
    const field = input.dataset.levelField;
    if (level && (field === "name" || field === "color" || field === "icon")) level[field] = input.value;
  });
  dialog.addEventListener("click", event => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!button) return;
    const index = indexOf(button);
    if (button.hasAttribute("data-level-remove") && draft[index] && draft.length > 1) {
      const [deleted] = draft.splice(index, 1);
      if (counts.get(deleted.key)) removed.set(deleted.key, deleted);
      draw();
    } else if (button.dataset.levelShift) reorder(index, index + Number(button.dataset.levelShift));
    else if (button.dataset.action === "level-add") {
      let id = 1;
      while (draft.some(level => level.key === "level_" + id) || counts.has("level_" + id)) id++;
      draft.push({ key: "level_" + id, name: "", rank: draft.length, icon: "diamond", color: "accent" });
      draw();
      list.querySelector<HTMLInputElement>('[data-level-index="' + (draft.length - 1) + '"] input')?.focus();
    }
  });
  let drag = -1;
  list.addEventListener("dragstart", event => { drag = indexOf(event.target as HTMLElement); event.dataTransfer?.setData("text/plain", String(drag)); });
  list.addEventListener("dragover", event => { if (drag >= 0 && indexOf(event.target as HTMLElement) >= 0) event.preventDefault(); });
  list.addEventListener("drop", event => { event.preventDefault(); reorder(drag, indexOf(event.target as HTMLElement)); drag = -1; });
  list.addEventListener("dragend", () => { drag = -1; });
  draw();
}
