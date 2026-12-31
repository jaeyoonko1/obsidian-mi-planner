import type { Issue } from "../../contract";
import type { BoardScope } from "./boards";

export interface Placement { parent: string; order: number }
export interface Board {
  name: string;
  placements: Record<string, Placement>;
  scope?: BoardScope;
  issueIds?: string[];
}
export interface Tree {
  nodes: Map<string, Issue>;
  placement: Map<string, Placement>;
  children: Map<string, Issue[]>;
  cycles: string[][];
}

export function buildTree(issues: Iterable<Issue>, board?: Board): Tree {
  const nodes = new Map([...issues].map(issue => [issue.id, issue]));
  const placement = new Map<string, Placement>();
  const children = new Map<string, Issue[]>();
  for (const issue of nodes.values()) {
    const local = board && Object.prototype.hasOwnProperty.call(board.placements, issue.id) ? board.placements[issue.id] : undefined;
    const entry = local ?? (board?.issueIds === undefined ? issue : { parent: "", order: 0 });
    const parent = nodes.has(entry.parent) ? entry.parent : "";
    placement.set(issue.id, { parent, order: entry.order });
  }
  // Project one deterministic root per cycle. Never change an issue or a saved placement.
  const cycles: string[][] = [];
  const roots = new Set<string>();
  const visited = new Set<string>();
  for (const start of nodes.keys()) {
    if (visited.has(start)) continue;
    const path = new Set<string>();
    let id = start;
    while (id && !visited.has(id)) {
      path.add(id);
      visited.add(id);
      id = placement.get(id)!.parent;
    }
    if (path.has(id)) {
      const chain = [...path];
      const cycle = chain.slice(chain.indexOf(id)).sort();
      cycles.push(cycle);
      roots.add(cycle[0]);
    }
  }
  for (const issue of nodes.values()) {
    // Keep the original parent available to detail and editing commands.
    const parent = roots.has(issue.id) ? "" : placement.get(issue.id)!.parent;
    const siblings = children.get(parent) ?? [];
    siblings.push(issue);
    children.set(parent, siblings);
  }
  for (const siblings of children.values()) {
    siblings.sort((a, b) => placement.get(a.id)!.order - placement.get(b.id)!.order || a.id.localeCompare(b.id));
  }
  return { nodes, placement, children, cycles };
}

export function ancestors(tree: Pick<Tree, "nodes" | "placement">, id: string, limit = Infinity): Issue[] {
  const seen = new Set([id]);
  const result: Issue[] = [];
  let parent = tree.placement.get(id)?.parent;
  while (parent && !seen.has(parent) && result.length < limit) {
    const issue = tree.nodes.get(parent);
    if (!issue) break;
    seen.add(parent);
    result.push(issue);
    parent = tree.placement.get(parent)?.parent;
  }
  return result.reverse();
}

export interface Row { issue: Issue; depth: number }
export function visibleRows(tree: Tree, folded: ReadonlySet<string>, branch = ""): Row[] {
  const seen = new Set<string>(branch ? [branch] : []);
  const rows: Row[] = [];
  function append(roots: Issue[]): void {
    const stack = roots.map(issue => ({ issue, depth: 0 })).reverse();
    while (stack.length) {
      const row = stack.pop()!;
      if (seen.has(row.issue.id)) continue;
      seen.add(row.issue.id);
      rows.push(row);
      if (folded.has(row.issue.id)) continue;
      const children = tree.children.get(row.issue.id) ?? [];
      for (let i = children.length - 1; i >= 0; i--) stack.push({ issue: children[i], depth: row.depth + 1 });
    }
  }
  append(tree.children.get(branch) ?? []);
  return rows;
}

export function branchIds(tree: Tree, selected: Iterable<string>): string[] {
  const seen = new Set<string>();
  const stack = [...selected].reverse();
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id) || !tree.nodes.has(id)) continue;
    seen.add(id);
    const children = tree.children.get(id) ?? [];
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i].id);
  }
  return [...seen];
}

export function confirmedBranch(tree: Tree, selected: Iterable<string>, confirmed: readonly string[]): string[] {
  const current = branchIds(tree, selected);
  const expected = new Set(confirmed);
  if (current.length !== expected.size || current.some(id => !expected.has(id))) {
    throw new Error("휴지통 대상이 바뀌었어요. 이슈와 하위 목록을 다시 확인하세요.");
  }
  return current;
}
