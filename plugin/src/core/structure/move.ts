import { ancestors, type Placement, type Tree } from "./tree";

export type DropZone = "before" | "inside" | "after";

export function dropZone(fraction: number): DropZone {
  return fraction < .28 ? "before" : fraction > .72 ? "after" : "inside";
}

export function planMove(tree: Tree, id: string, target: string, zone: DropZone): Map<string, Placement> {
  const source = tree.placement.get(id);
  const destination = tree.placement.get(target);
  if (!source || !destination || id === target) return new Map();
  const parent = zone === "inside" ? target : destination.parent;
  if (parent === id || ancestors(tree, parent).some(issue => issue.id === id)) {
    throw new Error("자기 하위로 옮길 수 없어요. 다른 위치를 고르세요.");
  }
  const orders = (tree.children.get(parent) ?? []).filter(issue => issue.id !== id).map(issue => issue.id);
  const index = zone === "inside" ? orders.length : orders.indexOf(target) + Number(zone === "after");
  return insertAt(tree, id, parent, orders, index);
}

function insertAt(tree: Tree, id: string, parent: string, siblings: string[], index: number): Map<string, Placement> {
  const left = tree.placement.get(siblings[index - 1])?.order;
  const right = tree.placement.get(siblings[index])?.order;
  const order = left === undefined ? (right === undefined ? 0 : right - 1)
    : right === undefined ? left + 1 : left / 2 + right / 2;
  const changes = new Map<string, Placement>();
  const record = (key: string, value: number) => {
    const before = tree.placement.get(key);
    if (before?.parent !== parent || before.order !== value) changes.set(key, { parent, order: value });
  };
  if (Number.isFinite(order) && (left === undefined || order - left >= 1e-6) &&
      (right === undefined || right - order >= 1e-6)) record(id, order);
  else {
    const ordered = siblings.slice();
    ordered.splice(index, 0, id);
    ordered.forEach((key, rank) => record(key, rank));
  }
  return changes;
}
