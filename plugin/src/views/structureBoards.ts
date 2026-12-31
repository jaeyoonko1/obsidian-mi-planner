import type { Data, Issue } from "../contract";
import type { BoardScope } from "../core/structure/boards";
import { ancestors, buildTree, type Board, type Tree, type Row } from "../core/structure/tree";
import { planMove, type DropZone } from "../core/structure/move";

export type Mode = "tree" | "class";
export const columns = ["계층 / 이슈", "수준", "상태 · 완료", "상위 경로", "제품 · Step", "요청자", "납기", "중요도", "코드"];
export const widths = [220, 50, 96, 130, 116, 54, 72, 64, 64];
export const allIssueColumns = [0, 1, 2, 3, 4, 5, 6];
export const boardColumns = [...allIssueColumns, 7];
export interface BoardView {
  mode: Mode;
  folded: Record<Mode, string[]>;
  cursor: string;
  selected: string[];
  focus: string;
  branchFolds: string[];
  scroll: number;
  left: number;
  query: string;
  incomplete: boolean;
  columns: number[];
  widths: number[];
  fixed: number[];
  flatRoots: boolean;
  otherFolded?: boolean;
  sort: "" | "title" | "due" | "priority";
  descending: boolean;
}
interface BoardState {
  lastBoardId: string;
  scope: BoardScope;
  lastByScope: Record<BoardScope, string>;
  byBoard: Record<string, BoardView>;
}

const sessions = new WeakMap<Data, BoardState>();
export function boardState(data: Data, refresh = false, liveIssue?: string): BoardState {
  const cached = sessions.get(data);
  if (cached && !refresh) return cached;
  const saved = data.state<Partial<BoardState>>("structureBoards", {});
  const state: BoardState = {
    lastBoardId: saved?.lastBoardId || "default",
    scope: saved?.scope === "department" ? "department" : "personal",
    lastByScope: { personal: "", department: "", ...saved?.lastByScope },
    byBoard: { ...saved?.byBoard },
  };
  for (const [id, view] of Object.entries(state.byBoard)) {
    if (view?.mode && view.mode !== "tree" && view.mode !== "class") state.byBoard[id] = boardView(view, id === "default");
  }
  if (!state.byBoard.default) {
    // 0.3 kept the cursor in the shared selection, separate from folds and mode.
    const view = boardView(data.state("structureView", {}), true);
    // Keyboard navigation can be ahead of queued lastSelection writes.
    const prior = liveIssue ?? data.state<{ issue?: string }>("lastSelection", {})?.issue;
    if (!view.cursor && prior && data.issues.has(prior)) {
      view.cursor = prior;
      view.selected = [prior];
    }
    state.byBoard.default = view;
  }
  if (cached) return Object.assign(cached, state);
  sessions.set(data, state);
  return state;
}

export function boardView(saved: Partial<BoardView> = {}, all = false): BoardView {
  const ids = (values?: string[]) => Array.isArray(values) ? values.filter(id => typeof id === "string") : [];
  const offset = (value?: number) => Number.isFinite(value) && value! > 0 ? value! : 0;
  const order = Array.isArray(saved.columns) ? saved.columns.filter(n => Number.isInteger(n) && n > 0 && n < columns.length)
    : all ? allIssueColumns : boardColumns;
  return {
    mode: saved.mode === "class" ? "class" : "tree",
    folded: { tree: ids(saved.folded?.tree), class: ids(saved.folded?.class) },
    cursor: saved.cursor || "", selected: ids(saved.selected), focus: saved.focus || "", branchFolds: ids(saved.branchFolds),
    scroll: offset(saved.scroll), left: offset(saved.left), query: typeof saved.query === "string" ? saved.query : "",
    incomplete: !!saved.incomplete, columns: [...new Set([0, ...order])],
    fixed: Array.isArray(saved.fixed) ? saved.fixed.filter(i => Number.isInteger(i) && i >= 0 && i < widths.length)
      : widths.flatMap((w,i) => saved.widths?.[i] && saved.widths[i] !== w ? [i] : []),
    flatRoots: saved.flatRoots === true,
    otherFolded: typeof saved.otherFolded === 'boolean' ? saved.otherFolded : undefined,
    widths: widths.map((width, i) => {
      const n = saved.widths?.[i];
      return n && Number.isInteger(n) && n >= 48 && n <= 800 ? n : width;
    }),
    sort: saved.sort === "title" || saved.sort === "due" || saved.sort === "priority" ? saved.sort : "",
    descending: !!saved.descending,
  };
}

export function attachMembers(board: Board, ids: string[]): Board {
  const members = new Set(board.issueIds);
  const placements = { ...board.placements };
  let order = 0;
  for (const entry of Object.values(placements)) if (!entry.parent) order = Math.max(order, entry.order + 1);
  for (const id of ids) {
    if (members.has(id)) continue;
    members.add(id);
    placements[id] = { parent: "", order: order++ };
  }
  return { ...board, issueIds: [...members], placements };
}

export function moveBoard(board: Board, issues: ReadonlyMap<string, Issue>, ids: string[], target: string, zone: DropZone): Board {
  const nodes = board.issueIds?.flatMap(id => issues.get(id) ?? []) ?? [...issues.values()];
  let tree = buildTree(nodes, board);
  const selection = new Set(ids);
  if (!tree.nodes.has(target) || ids.some(id => !tree.nodes.has(id))) throw new Error("이슈가 바뀌었어요. 이동 대상을 다시 고르세요.");
  if (selection.has(target) || ancestors(tree, target).some(issue => selection.has(issue.id))) {
    throw new Error("선택한 이슈나 자기 하위로 옮길 수 없어요. 다른 위치를 고르세요.");
  }
  const roots = ids.filter(id => !ancestors(tree, id).some(issue => selection.has(issue.id)));
  const placements = { ...Object.fromEntries(tree.placement), ...board.placements };
  for (const id of zone === "after" ? roots.reverse() : roots) {
    for (const [key, placement] of planMove(tree, id, target, zone)) placements[key] = placement;
    if (roots.length > 1) tree = buildTree(nodes, { ...board, placements });
  }
  return { ...board, placements };
}

// Keep subtrees together even if the filter hides their root. Never edit placements.
export function splitRoots(rows: Row[], tree: Tree, itemLevel: string | undefined) {
  const regular: Row[] = [], other: Row[] = [];
  let count = 0, grouped = false;
  for (const row of rows) {
    if (!row.depth) {
      grouped = row.issue.level === itemLevel && !tree.placement.get(row.issue.id)?.parent;
      if (grouped) count++;
    }
    (grouped ? other : regular).push(row);
  }
  return {regular, other, count};
}
