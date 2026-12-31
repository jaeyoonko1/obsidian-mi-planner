import assert from "node:assert/strict";
import test from "node:test";
import type { Issue } from "../src/contract";
import { boardPath, excludeFromBoard, issuesForBoard, newBoardId, parseBoard, validateBoardName } from "../src/core/structure/boards";
import { planMove } from "../src/core/structure/move";
import { confirmedBranch, buildTree, visibleRows, type Board } from "../src/core/structure/tree";

const issue = (id: string, parent = "", order = 0): Issue => ({
  id, path: "MI/이슈/" + id + ".md", title: id, level: "issue", parent, order, status: "todo",
  priority: "normal", mark: "", planned: "", due: "", requester: "", step: "", fields: {},
});

test("named boards use their own placement and put unplaced members at the root", () => {
  const original = [issue("T-0001"), issue("T-0002", "T-0001", 4)];
  const board: Board = { name: "개인 A", scope: "personal", issueIds: ["T-0001", "T-0002"], placements: {} };
  assert.equal(buildTree(original, board).placement.get("T-0002")?.parent, "");
  assert.equal(buildTree(original).placement.get("T-0002")?.parent, "T-0001");
});

test("two personal boards and a department board keep membership and layout independent", () => {
  const original = [issue("T-0001"), issue("T-0002"), issue("T-0003"), issue("T-0004", "T-0001")];
  const a = parseBoard(JSON.stringify({
    name: "이번 주", scope: "personal", issueIds: ["T-0001", "T-0004"],
    placements: { "T-0004": { parent: "T-0001", order: 0 } },
  }), "personal-a");
  const b = parseBoard(JSON.stringify({
    name: "다음 주", scope: "personal", issueIds: [], placements: {},
  }), "personal-b");
  const c = parseBoard(JSON.stringify({
    name: "공동 검토", scope: "department", issueIds: ["T-0003", "T-0004"],
    placements: { "T-0004": { parent: "T-0003", order: 0 } },
  }), "department-c");
  const before = JSON.stringify({ original, c });
  const tree = (board: Board) => buildTree(issuesForBoard(original.values(), board), board);
  assert.deepEqual([...tree(a).nodes.keys()], ["T-0001", "T-0004"]);
  assert.deepEqual([...tree(b).nodes.keys()], []);
  assert.deepEqual([...tree(c).nodes.keys()], ["T-0003", "T-0004"]);
  assert.equal(tree(a).placement.get("T-0004")?.parent, "T-0001");
  assert.equal(tree(c).placement.get("T-0004")?.parent, "T-0003");
  assert.throws(() => planMove(tree(a), "T-0001", "T-0004", "inside"), /자기 하위/);
  const moved = { ...a, placements: { ...a.placements, ...Object.fromEntries(planMove(tree(a), "T-0004", "T-0001", "before")) } };
  assert.deepEqual(visibleRows(tree(moved), new Set()).map(row => [row.issue.id, row.depth]), [["T-0004", 0], ["T-0001", 0]]);
  assert.equal(JSON.stringify({ original, c }), before);
});

test("a legacy default board round-trips unchanged and automatically includes new originals", () => {
  const legacy = '{"name":"내 보드","placements":{"T-0002":{"parent":"T-0001","order":3}}}';
  const board = parseBoard(legacy, "default");
  assert.equal(JSON.stringify(board), legacy);
  assert.deepEqual(issuesForBoard([issue("T-0001"), issue("T-0002"), issue("T-0003")], board).map(value => value.id),
    ["T-0001", "T-0002", "T-0003"]);
  assert.equal(buildTree([issue("T-0001"), issue("T-0002")], board).placement.get("T-0002")?.parent, "T-0001");
  assert.equal(excludeFromBoard(board, ["T-0002"]), board);
  assert.equal(parseBoard(null, "default").issueIds, undefined);
  assert.throws(() => parseBoard(null, "missing-a"), /보드 파일이 없어요/);
});

test("missing originals and nonmember parents are projected without editing the saved references", () => {
  const board = parseBoard(JSON.stringify({
    name: "개인", scope: "personal", issueIds: ["T-0002", "T-0999"],
    placements: { "T-0002": { parent: "T-0001", order: 1 }, "T-0999": { parent: "", order: 2 } },
  }), "personal-a");
  const item = issue("T-0002", "T-0001");
  const members = issuesForBoard([issue("T-0001"), item], board);
  assert.deepEqual(members, [item]);
  assert.equal(members[0], item);
  assert.deepEqual(buildTree(members, board).placement.get(item.id), { parent: "", order: 1 });
  assert.deepEqual(board.issueIds, ["T-0002", "T-0999"]);
  assert.equal(board.placements[item.id].parent, "T-0001");
});

test("excluding a member promotes only its children at its position", () => {
  const original = [
    issue("T-0001"), issue("T-0002"), issue("T-0003"), issue("T-0004"), issue("T-0005"), issue("T-0006"), issue("T-0007"),
  ];
  const board: Board = {
    name: "개인", scope: "personal", issueIds: original.map(value => value.id),
    placements: {
      "T-0001": { parent: "", order: 3 }, "T-0002": { parent: "", order: 4 }, "T-0003": { parent: "", order: 5 },
      "T-0004": { parent: "T-0002", order: 9 }, "T-0005": { parent: "T-0002", order: 8 },
      "T-0006": { parent: "T-0005", order: 2 }, "T-0007": { parent: "T-0003", order: 6 },
    },
  };
  const before = JSON.stringify({ board, original });
  const next = excludeFromBoard(board, ["T-0002"]);
  const tree = buildTree(issuesForBoard(original, next), next);
  assert.equal("T-0002" in next.placements, false);
  assert.deepEqual(visibleRows(tree, new Set()).map(row => [row.issue.id, row.depth]),
    [["T-0001", 0], ["T-0005", 0], ["T-0006", 1], ["T-0004", 0], ["T-0003", 0], ["T-0007", 1]]);
  assert.deepEqual(next.placements["T-0007"], { parent: "T-0003", order: 6 });
  assert.equal(JSON.stringify({ board, original }), before);
  const multiple = excludeFromBoard(board, ["T-0002", "T-0005"]);
  assert.equal(multiple.placements["T-0006"].parent, "");
  assert.equal(multiple.issueIds?.includes("T-0005"), false);
});

test("board IDs cannot escape their folder or alias another board on Windows", () => {
  assert.equal(boardPath("default"), "MI/.mi/boards/default.json");
  assert.equal(boardPath("personal-01_a"), "MI/.mi/boards/personal-01_a.json");
  for (const id of ["", "../name", "dir/name", "dir\\name", "C:drive", "Default", "name.json", "name ", "name\n",
    "%2e%2e", "con", "com1", "__proto__", "constructor"]) {
    assert.throws(() => boardPath(id), /보드 ID/);
  }
  const generated = Array.from({ length: 4 }, newBoardId);
  assert.equal(new Set(generated).size, 4);
  for (const id of generated) assert.match(boardPath(id), /^MI\/\.mi\/boards\/[a-f0-9-]+\.json$/);
});

test("named board data rejects duplicate memberships, corrupt placements and cycles", () => {
  const valid = { name: "합성", scope: "personal", issueIds: ["T-0001", "T-0002"], placements: {} };
  for (const issueIds of [["T-0001", "T-0001"], ["T-0001", "t-0001"]]) {
    assert.throws(() => parseBoard(JSON.stringify({ ...valid, issueIds }), "board-a"), /중복/);
  }
  assert.throws(() => parseBoard(JSON.stringify({ ...valid, placements: {
    "T-0001": { parent: "T-0002", order: 0 }, "T-0002": { parent: "T-0001", order: 0 },
  } }), "board-a"), /순환/);
  assert.throws(() => parseBoard(JSON.stringify({ ...valid, placements: { "T-0001": { parent: "", order: null } } }),
    "board-a"), /형식/);
  assert.throws(() => parseBoard(JSON.stringify({ ...valid, issueIds: undefined }), "board-a"), /형식/);
  assert.throws(() => parseBoard(JSON.stringify({ ...valid, scope: "all" }), "board-a"), /형식/);
});

test("board names are trimmed and unique within their scope", () => {
  const existing: Board[] = [{ name: " 검토 A ", scope: "personal", issueIds: [], placements: {} }];
  assert.throws(() => validateBoardName("  ", "personal", existing), /입력/);
  assert.throws(() => validateBoardName("검토 a", "personal", existing), /같은 이름/);
  assert.equal(validateBoardName(" 검토 A ", "department", existing), "검토 A");
});


import { boardState, boardView, columns, widths } from "../src/views/structureBoards";
import type { Data } from "../src/contract";

test("boards and all issues keep their default columns without the issue code", () => {
  assert.deepEqual(boardView({}).columns, [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(boardView({}, true).columns, [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(boardView({ columns: [0, 7, 1] }).columns, [0, 7, 1]);
});

test("the optional issue code column defaults to 64 pixels", () => {
  assert.equal(columns[8], "코드");
  assert.equal(widths[8], 64);
});

test("saved views keep the issue code in its chosen position without priority", () => {
  assert.deepEqual(boardView({ columns: [3, 8, 1] }).columns, [0, 3, 8, 1]);
});

test("0.3.0 selection is imported only for a missing default view", () => {
  const state = (extra: Record<string, unknown>) => {
    const fields: Record<string, unknown> = { lastSelection: { issue: "T-0001" }, structureView: { mode: "free" }, ...extra };
    return boardState({
      state: (key: string, fallback: unknown) => fields[key] ?? fallback,
      issues: new Map([["T-0001", issue("T-0001")]]),
    } as unknown as Data).byBoard.default;
  };
  assert.equal(state({}).mode, "tree");
  assert.equal(state({structureBoards: {byBoard: {default: {mode: "free"}}}}).mode, "tree");
  assert.equal(state({}).cursor, "T-0001");
  assert.deepEqual(state({}).selected, ["T-0001"]);
  assert.equal(state({lastSelection: {issue: "T-0099"}}).cursor, "");
  assert.equal(state({structureBoards: {byBoard: {default: {cursor: "", selected: []}}}}).cursor, "");
});

test("a new default board prefers the live cursor while lastSelection is still queued", () => {
  const data = {
    state: (key: string, fallback: unknown) => key === "lastSelection" ? {issue:"T-1012"} : fallback,
    issues: new Map(["T-1012","T-1028"].map(id => [id,issue(id)])),
  } as unknown as Data;
  const view = boardState(data, false, "T-1028").byBoard.default;
  assert.equal(view.cursor, "T-1028");
  assert.deepEqual(view.selected, ["T-1028"]);
});

test("trash rejects a new child or a swapped child after confirmation", () => {
  const tree = buildTree([issue("a"),issue("b","a")]);
  assert.throws(() => confirmedBranch(tree,["a"],["a"]), /바뀌/);
  assert.throws(() => confirmedBranch(tree,["a"],["a","c"]), /바뀌/);
  assert.deepEqual(confirmedBranch(tree,["a"],["a","b"]),["a","b"]);
});
test("cyclic issue parents stay visible without rewriting the originals",()=>{
  const items=[issue("C","B"),issue("B","A"),issue("A","B"),issue("D","D")];
  const tree=buildTree(items);
  assert.deepEqual(tree.cycles,[["A","B"],["D"]]);
  assert.deepEqual(tree.children.get("")?.map(i=>i.id),["A","D"]);
  assert.deepEqual(tree.children.get("B")?.map(i=>i.id),["C"]);
  assert.deepEqual(items.map(i=>i.parent),["B","A","B","D"]);
});
