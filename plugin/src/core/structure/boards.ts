import { randomUUID } from "node:crypto";
import type { Issue } from "../../contract";
import type { Board, Placement } from "./tree";

export type BoardScope = "personal" | "department";

export function boardPath(id: string): string {
  if (!id || /[^a-z0-9_-]/.test(id) || id === "__proto__" || id === "constructor" || id === "prototype" ||
      /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/.test(id)) {
    throw new Error("보드 ID가 올바르지 않아요. 보드 파일 이름을 확인하세요.");
  }
  return "MI/.mi/boards/" + id + ".json";
}

export function newBoardId(): string {
  return randomUUID();
}

export function validateBoardName(name: string, scope: BoardScope, existing: Board[]): string {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("보드 이름을 입력하세요.");
  const key = trimmed.normalize("NFC").toLowerCase();
  if (existing.some(board => board.scope === scope && board.name.trim().normalize("NFC").toLowerCase() === key)) {
    throw new Error("같은 범위에 같은 이름의 보드가 있어요. 다른 이름을 입력하세요.");
  }
  return trimmed;
}

export function issuesForBoard(issues: Iterable<Issue>, board: Board): Issue[] {
  if (board.issueIds === undefined) return Array.from(issues);
  const members = new Set(board.issueIds);
  const visible: Issue[] = [];
  for (const issue of issues) if (members.has(issue.id)) visible.push(issue);
  return visible;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function checkCycles(placements: Record<string, Placement>, members: Set<string> | undefined): void {
  const visited = new Set<string>();
  for (const start of members ?? Object.keys(placements)) {
    const path = new Set<string>();
    let id = start;
    while (id && (!members || members.has(id)) && !visited.has(id)) {
      if (path.has(id)) throw new Error("보드 배치가 순환해요. 보드 파일의 상위 이슈를 확인하세요.");
      path.add(id);
      id = Object.prototype.hasOwnProperty.call(placements, id) ? placements[id].parent : "";
    }
    for (const id of path) visited.add(id);
  }
}

export function parseBoard(text: string | null, id: string, mode: "validate" | "display" = "validate"): Board {
  boardPath(id);
  if (text === null) {
    if (id === "default") return { name: "전체 이슈", placements: {} };
    throw new Error("보드 파일이 없어요. 보드 목록을 다시 확인하세요.");
  }
  const invalid = () => new Error("보드 파일 형식이 올바르지 않아요. 이름·멤버십·배치를 확인하세요.");
  let value: unknown;
  try { value = JSON.parse(text.replace(/^\uFEFF/, "")); }
  catch { throw invalid(); }
  if (!record(value) || typeof value.name !== "string" || !record(value.placements)) throw invalid();
  const entries: [string, Placement][] = [];
  for (const [key, raw] of Object.entries(value.placements)) {
    if (!key.trim() || !record(raw) || typeof raw.parent !== "string" ||
        typeof raw.order !== "number" || !Number.isFinite(raw.order)) throw invalid();
    entries.push([key, { ...raw, parent: raw.parent, order: raw.order }]);
  }
  const placements = Object.fromEntries(entries);
  if (id === "default") {
    if (value.issueIds !== undefined || value.scope !== undefined) throw invalid();
    if (mode === "validate") checkCycles(placements, undefined);
    return { ...value, name: value.name, placements };
  }
  const { scope, issueIds } = value;
  if (!value.name.trim() || scope !== "personal" && scope !== "department" || !Array.isArray(issueIds) ||
      issueIds.some(member => typeof member !== "string" || !member.trim() || member !== member.trim())) throw invalid();
  if (new Set(issueIds.map(member => member.toLowerCase())).size !== issueIds.length) {
    throw new Error("보드에 중복된 이슈 ID가 있어요. 멤버 목록을 확인하세요.");
  }
  if (mode === "validate") checkCycles(placements, new Set(issueIds));
  return { ...value, name: value.name, scope, issueIds, placements };
}

export function excludeFromBoard(board: Board, ids: string[]): Board {
  if (board.issueIds === undefined) return board;
  const members = new Set(board.issueIds);
  const excluded = new Set(ids.filter(id => members.has(id)));
  if (!excluded.size) return board;

  const projected = new Map<string, Placement>();
  const children = new Map<string, string[]>();
  for (const id of members) {
    const saved = Object.prototype.hasOwnProperty.call(board.placements, id) ? board.placements[id] : undefined;
    const parent = saved && members.has(saved.parent) ? saved.parent : "";
    projected.set(id, { parent, order: saved?.order ?? 0 });
    const siblings = children.get(parent) ?? [];
    siblings.push(id);
    children.set(parent, siblings);
  }

  const placements = new Map(Object.entries(board.placements));
  const affected = new Set<string>();
  for (const id of excluded) {
    placements.delete(id);
    const parent = projected.get(id)!.parent;
    if (!excluded.has(parent)) affected.add(parent);
  }
  for (const parent of affected) {
    const sorted = (key: string) => (children.get(key) ?? []).sort((a, b) =>
      projected.get(a)!.order - projected.get(b)!.order || a.localeCompare(b));
    const pending = sorted(parent).slice().reverse();
    const seen = new Set<string>();
    let order = 0;
    while (pending.length) {
      const id = pending.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      if (excluded.has(id)) {
        const branch = sorted(id);
        for (let i = branch.length - 1; i >= 0; i--) pending.push(branch[i]);
      } else {
        const previous = projected.get(id)!;
        if (previous.parent !== parent || previous.order !== order) {
          placements.set(id, { parent: previous.parent === parent ? placements.get(id)?.parent ?? parent : parent, order });
        }
        order++;
      }
    }
  }
  return { ...board, placements: Object.fromEntries(placements), issueIds: board.issueIds.filter(id => !excluded.has(id)) };
}
