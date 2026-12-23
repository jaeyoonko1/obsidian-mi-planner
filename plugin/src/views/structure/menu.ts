import { Menu } from "obsidian";
import type { DropZone } from "../../core/structure/move";
import { branchIds, type Tree } from "../../core/structure/tree";
import { command, showMenu, submenu } from "../../ui/menu";
import type { Mode } from "../structureBoards";

export type AddPosition = "before" | "after" | "child" | "root";

interface RowMenu {
  ids: string[];
  tree: Tree;
  mode: Mode;
  board: boolean;
  sorted: boolean;
  folded: boolean;
  focused: boolean;
  undo?: { label: string; run(): Promise<void> };
  valid(target?: string): boolean;
  detail(): void;
  fold(): void;
  branch(): void;
  edit(): void;
  add(where: AddPosition): void;
  copy(): void;
  move(target: string, zone: DropZone): void;
  requestMove(): void;
  history(run: () => Promise<void>): void;
  exclude(): void;
  remove(): void;
}

export function rowMenu(anchor: HTMLElement, event: MouseEvent, actions: RowMenu): void {
  const menu = new Menu();
  const { tree, ids, mode, board, sorted, undo } = actions;
  const id = ids[0];
  const many = ids.length > 1;
  const prefix = many ? ids.length + "건 " : "";
  const noDestination = branchIds(tree, ids).length === tree.nodes.size;
  const item = (title: string, run: () => void, disabled = false) =>
    command(menu, title, () => { if (actions.valid()) run(); }, { disabled });
  if (!many) {
    item("상세 열기", actions.detail);
    if (mode !== "class" && tree.children.get(id)?.length) item(actions.folded ? "펼치기" : "접기", actions.fold);
    item(actions.focused ? "하위 이슈 필터 해제" : "하위 이슈만 보기", actions.branch);
    item("이름 바꾸기", actions.edit);
    menu.addSeparator();
    item("같은 위치에 추가", () => actions.add("after"));
    item("하위 이슈 추가", () => actions.add("child"));
    if (board || mode === "free") item("위에 추가", () => actions.add("before"));
    menu.addSeparator();
  }
  item(prefix + "복사", actions.copy);
  if (many) item(prefix + "이동…", actions.requestMove, noDestination);
  else submenu(menu, "이동", anchor, sub => {
    const parent = tree.placement.get(id)?.parent ?? "";
    const siblings = tree.children.get(parent) ?? [];
    const index = siblings.findIndex(issue => issue.id === id);
    const previous = siblings[index - 1]?.id;
    const next = siblings[index + 1]?.id;
    const move = (title: string, target: string | undefined, zone: DropZone, disabled = false) => {
      command(sub, title, () => {
        if (target && actions.valid(target)) actions.move(target, zone);
      }, { disabled: disabled || mode === "class" || !target || index < 0 });
    };
    move("위로", previous, "before", sorted);
    move("아래로", next, "after", sorted);
    move("앞 이슈 안으로", previous, "inside");
    move("한 단계 바깥으로", parent, "after");
    sub.addSeparator();
    command(sub, "다른 위치로…", () => { if (actions.valid()) actions.requestMove(); }, { disabled: noDestination });
  });
  menu.addSeparator();
  if (undo) item("‘" + undo.label + "’ 되돌리기", () => actions.history(undo.run));
  if (board) item(prefix + "이 보드에서 제외", actions.exclude);
  item(prefix + "휴지통으로 옮기기…", actions.remove);
  showMenu(menu, anchor, event);
}

export function groupMenu(anchor: HTMLElement, event: MouseEvent, folded: boolean, select: (add: boolean) => void): void {
  const menu = new Menu();
  command(menu, folded ? "펼치기" : "접기", () => select(false));
  command(menu, "이 묶음에 이슈 추가", () => select(true));
  showMenu(menu, anchor, event);
}
