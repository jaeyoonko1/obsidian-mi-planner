import assert from "node:assert/strict";
import test from "node:test";
import type { Issue, Level } from "../src/contract";
import { ancestorLevels, DEFAULT_LEVELS, bucket, childLevel, fieldValue, groupOptions, groupPatch, noteFolder } from "../src/core/structure/definitions";
import { dropZone, planMove } from "../src/core/structure/move";
import { ancestors, branchIds, buildTree, visibleRows } from "../src/core/structure/tree";

const issue = (id: string, parent = "", order = 0, fields: Partial<Issue> = {}): Issue => ({
  id, path: "MI/이슈/" + id + ".md", title: id, level: "issue", parent, order, status: "todo",
  priority: "normal", mark: "", planned: "", due: "", requester: "", step: "", fields: {}, ...fields,
});
const ids = (values: { issue: Issue }[]) => values.map(value => value.issue.id);

test("folding, focused branches, ancestors and descendant completion preserve original view state", () => {
  const tree = buildTree([
    issue("T-0001"), issue("T-0002", "T-0001"), issue("T-0003", "T-0002", 0, { status: "done" }),
    issue("T-0004", "", 1), issue("T-0005", "missing"),
  ]);
  const folds = new Set(["T-0001"]);
  assert.deepEqual(ids(visibleRows(tree, folds)), ["T-0001", "T-0005", "T-0004"]);
  assert.deepEqual(ids(visibleRows(tree, new Set(), "T-0001")), ["T-0002", "T-0003"]);
  assert.deepEqual([...folds], ["T-0001"]);
  assert.deepEqual(ancestors(tree, "T-0003").map(item => item.id), ["T-0001", "T-0002"]);
  assert.deepEqual(branchIds(tree, ["T-0001", "T-0003"]), ["T-0001", "T-0002", "T-0003"]);
});

test("detail uses the nearest higher level by vault name even in a reversed, broken or cyclic chain", () => {
  const levels = DEFAULT_LEVELS.map(level => level.key === "epic" ? { ...level, key: "area", name: "영역" } : level);
  const child = issue("leaf", "near", 0, { fields: { f_area: "직접 입력" } });
  const near = issue("near", "gap", 0, { level: "area" });
  const middle = issue("gap", "type");
  const type = issue("type", "far", 0, { level: "type" });
  const far = issue("far", "leaf", 0, { level: "area" });
  const resolve = () => ancestorLevels(levels, child, ancestors(buildTree([child, near, middle, type, far]), child.id));
  assert.deepEqual([...resolve()], [["영역", near], ["유형", type]]);
  near.title = "바꾼 제목";
  assert.equal(resolve().get("영역")?.title, near.title);
  near.level = "issue";
  assert.equal(resolve().get("영역")?.id, far.id);
  child.parent = type.id;
  child.level = "type";
  assert.deepEqual([...resolve()], [["영역", far]]);
  child.parent = "missing";
  assert.equal(resolve().size, 0);
  assert.deepEqual(child.fields, { f_area: "직접 입력" });
});

test("rootless data stays reachable and walks terminate", () => {
  const tree = buildTree([issue("T-0001", "T-0002"), issue("T-0002", "T-0001"), issue("T-0003", "T-0001")]);
  assert.deepEqual(ids(visibleRows(tree, new Set())), ["T-0001", "T-0002", "T-0003"]);
  assert.deepEqual(ids(visibleRows(tree, new Set(), "T-0001")), ["T-0002", "T-0003"]);
  assert.deepEqual(ancestors(tree, "T-0001").map(item => item.id), ["T-0002"]);
});

test("drop edges resolve positions and inside drops cannot create a cycle", () => {
  const tree = buildTree([issue("T-0001"), issue("T-0002", "", 4), issue("T-0003", "", 7), issue("T-0004", "T-0001")]);
  assert.deepEqual([.1, .28, .5, .72, .9].map(dropZone), ["before", "inside", "inside", "inside", "after"]);
  assert.deepEqual([...planMove(tree, "T-0003", "T-0002", "before")], [["T-0003", { parent: "", order: 2 }]]);
  assert.deepEqual([...planMove(tree, "T-0001", "T-0002", "after")], [["T-0001", { parent: "", order: 5.5 }]]);
  assert.deepEqual([...planMove(tree, "T-0003", "T-0001", "inside")], [["T-0003", { parent: "T-0001", order: 1 }]]);
  assert.throws(() => planMove(tree, "T-0001", "T-0004", "inside"), /자기 하위/);
  assert.throws(() => planMove(tree, "T-0001", "T-0004", "before"), /자기 하위/);
});

test("near-equal orders renumber destination siblings and board placement is isolated", () => {
  const source = [issue("T-0001"), issue("T-0002", "", 0.0000001), issue("T-0003", "", 1)];
  const tree = buildTree(source);
  const changed = planMove(tree, "T-0003", "T-0002", "before");
  assert.deepEqual([...changed], [["T-0002", { parent: "", order: 2 }]]);
  const board = buildTree(source, { name: "합성 보드", placements: { "T-0003": { parent: "T-0001", order: 0 } } });
  assert.equal(board.placement.get("T-0003")?.parent, "T-0001");
  assert.equal(tree.placement.get("T-0003")?.parent, "");
  assert.equal(source[2].parent, "");
});

test("classification validates built-ins and updates the grouping value of a custom field", () => {
  const sample = issue("T-0001", "", 0, { fields: { f_group: ["A", "B"], f_extra: "keep" } });
  const fields = [{ key: "f_group", name: "분류", type: "select", options: ["A", "B", "C"], list: true }];
  assert.equal(bucket(sample, "f_group"), "A");
  assert.deepEqual(groupOptions("f_group", [], fields, [sample]), [["A","A"], ["B","B"], ["C","C"]]);
  assert.deepEqual(groupPatch(sample, "f_group", "C", fields, []), { fields: { f_group: ["C", "B"] } });
  assert.deepEqual(groupPatch(sample, "status", "done", fields, []), { status: "done" });
  assert.throws(() => groupPatch(sample, "status", "__proto__", fields, []));
  assert.equal(fieldValue({ key: "f_n", name: "수량", type: "number" }, "2"), 2);
  assert.throws(() => fieldValue({ key: "f_n", name: "수량", type: "number" }, "oops"));
});

test("location preview prefers a matching safe rule and level insertion respects ranks", () => {
  const rules = [
    { when: { type: "합성" }, path: "../외부", priority: 90 },
    { when: { type: "합성" }, path: "업무/{product}", priority: 20 },
    { when: {}, path: "기타", priority: 0 },
  ];
  assert.equal(noteFolder(rules, { type: "합성", product: "샘플/장비" }), "MI/노트/업무/샘플_장비");
  assert.equal(noteFolder(rules, { type: "다름", product: "샘플" }), "MI/노트/기타");
  assert.equal(noteFolder([{ when: {}, path: "MI/노트/다음/..", priority: 0 }], {}), "MI/노트");
  const levels: Level[] = [{ key: "epic", name: "상위", icon: "layers", color: "violet", rank: 0 },
    { key: "issue", name: "이슈", icon: "flag", color: "accent", rank: 1 }];
  assert.equal(childLevel(levels, issue("T-0001", "", 0, { level: "epic" })), "issue");
  assert.equal(childLevel(levels, issue("T-0001", "", 0, { level: "issue" })), "issue");
});

test("a 1,000-row index and projection compute without a depth limit", () => {
  const entries = Array.from({ length: 1000 }, (_, index) => issue("T-" + (1000 + index),
    index > 0 ? "T-" + (999 + index) : ""));
  const start = performance.now();
  const tree = buildTree(entries);
  const rows = visibleRows(tree, new Set());
  const time = performance.now() - start;
  assert.equal(rows.length, 1000);
  assert.equal(rows[999].depth, 999);
  assert.ok(time < 150, "1,000-row projection took " + time + " ms");
});

test("classification uses issue fields and the linked product, including missing values", () => {
  const a = issue("T-0001", "", 0, { assignee: "동료", due: "2027-01-02", step: "S-1" });
  const b = issue("T-0002");
  const links = new Map([["S-1", { plan: { productId: "P-1", productName: "합성 제품" } }]]);
  assert.equal(bucket(b, "assignee"), "");
  assert.equal(bucket(a, "assignee"), "동료");
  assert.deepEqual(groupOptions("product", [], [], [a,b], links), [["P-1","합성 제품"], ["","미연결"]]);
  assert.deepEqual(groupOptions("due", [], [], [b,a]), [["2027-01-02","2027-01-02"], ["","미지정"]]);
  assert.deepEqual(groupPatch(a, "assignee", "", [], []), { assignee: "" });
  assert.deepEqual(groupPatch(b, "due", a.due, [], []), { due: a.due });
});
