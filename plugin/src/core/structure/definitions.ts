import type { Issue, Level, RecordFields } from "../../contract";
import { ISSUE_PRIORITY_LABELS, ISSUE_STATUS_LABELS } from "../model";

interface FieldDefinition {
  key: string;
  name: string;
  type: string;
  options?: string[];
  list?: boolean;
  filter?: boolean;
}
interface LocationRule { when: Record<string, string>; path: string; priority: number }
export interface Definitions extends RecordFields {
  levels?: Level[];
  fields?: FieldDefinition[];
  groupBy?: string[];
  locations?: LocationRule[];
}
export const DEFINITIONS_PATH = "MI/.mi/structure.json";
export const LEVEL_ICONS = ["layers", "flag", "user", "diamond", "box", "folder", "star"];
export const LEVEL_COLORS = ["violet", "mint", "peach", "accent", "red", "orange", "green"];
const keyPattern = /^[a-z][a-z0-9_]*$/;

export function levelList(input: Level[] | undefined, fallback: Level[]): Level[] {
  const levels = (Array.isArray(input) ? input : fallback).filter(level =>
    level && typeof level.key === "string" && keyPattern.test(level.key) &&
    typeof level.name === "string" && typeof level.icon === "string" &&
    typeof level.color === "string" && Number.isFinite(level.rank));
  return [...new Map(levels.map(level => [level.key, level])).values()].sort((a, b) => a.rank - b.rank);
}

export function fieldList(input: FieldDefinition[] | undefined): FieldDefinition[] {
  if (!Array.isArray(input)) return [];
  return input.filter(field => field && /^f_[a-z0-9_-]+$/i.test(field.key) &&
    typeof field.name === "string" && typeof field.type === "string").map(field => ({
    ...field, options: Array.isArray(field.options) ? field.options.filter(value => typeof value === "string") : undefined,
  }));
}

// ancestors() returns root first, so a nearer occurrence wins even in an inverted tree.
export function ancestorLevels(levels: readonly Level[], issue: Issue, parents: readonly Issue[]): Map<string, Issue> {
  const rank = levels.find(level => level.key === issue.level)?.rank;
  const result = new Map<string, Issue>();
  if (rank === undefined) return result;
  const byKey = new Map(parents.map(parent => [parent.level, parent]));
  for (const level of levels) {
    const parent = byKey.get(level.key);
    if (level.rank < rank && parent) result.set(level.name, parent);
  }
  return result;
}

export function childLevel(levels: readonly Level[], parent?: Issue): string {
  if (!parent) return levels[levels.length - 1]?.key ?? "issue";
  const index = levels.findIndex(level => level.key === parent.level);
  return levels[index + 1]?.key ?? levels[levels.length - 1]?.key ?? parent.level;
}

type StepLinks = ReadonlyMap<string, { plan: { productId: string; productName: string } }>;

export function bucket(issue: Issue, key: string, links?: StepLinks): string {
  if (key === "product") return links?.get(issue.step)?.plan.productId ?? "";
  if (key === "assignee" || key === "due") return issue[key] ?? "";
  if (key === "status" || key === "priority" || key === "level" || key === "requester") return issue[key];
  const value = issue.fields[key];
  return Array.isArray(value) ? String(value[0] ?? "") : String(value ?? "");
}

export function groupOptions(key: string, levels: Level[], fields: FieldDefinition[], issues: Issue[], links?: StepLinks): [string,string][] {
  const options = key === "status" ? Object.entries(ISSUE_STATUS_LABELS)
    : key === "priority" ? Object.entries(ISSUE_PRIORITY_LABELS)
    : key === "level" ? levels.map(level => [level.key, level.name] as [string,string])
    : (fields.find(field => field.key === key)?.options ?? []).map(value => [value, value] as [string,string]);
  const choices = new Map(options);
  for (const issue of issues) {
    const value = bucket(issue, key, links);
    if (choices.has(value)) continue;
    if (key === "product") choices.set(value, links?.get(issue.step)?.plan.productName || value || "미연결");
    else choices.set(value, value || "미지정");
  }
  if (key === "due" || key === "product") return [...choices].sort(([a, name], [b, other]) =>
    Number(!a) - Number(!b) || name.localeCompare(other));
  return [...choices];
}

export function groupPatch(issue: Issue, key: string, value: string, fields: FieldDefinition[], levels: Level[]): Partial<Issue> {
  if (key === "status" && Object.prototype.hasOwnProperty.call(ISSUE_STATUS_LABELS, value)) return { status: value as Issue["status"] };
  if (key === "priority" && Object.prototype.hasOwnProperty.call(ISSUE_PRIORITY_LABELS, value)) return { priority: value as Issue["priority"] };
  if (key === "level" && levels.some(level => level.key === value)) return { level: value };
  if (key === "requester" || key === "assignee" || key === "due") return { [key]: value };
  const field = fields.find(item => item.key === key);
  if (!field) throw new Error("분류 필드를 찾을 수 없어요. 묶기 기준을 확인하세요.");
  const current = issue.fields[key];
  const next = field.list && Array.isArray(current) && value
    ? [value, ...current.slice(1).filter(item => item !== value)] : fieldValue(field, value);
  return { fields: { [key]: next } };
}

export function fieldValue(field: FieldDefinition, value: string): unknown {
  if (!value) return field.list ? [] : null;
  if (field.list) return value.split(",").map(part => part.trim()).filter(Boolean);
  if (field.type === "number") {
    const number = Number(value);
    if (!Number.isFinite(number)) throw new Error("숫자 값을 확인하세요.");
    return number;
  }
  if (field.type === "boolean" || field.type === "checkbox") return value === "true";
  return value;
}

export function noteFolder(rules: unknown, values: Record<string, string>): string {
  const candidates = Array.isArray(rules) ? rules as LocationRule[] : [];
  for (const rule of candidates.filter(rule => rule && typeof rule.path === "string")
    .sort((a, b) => (b.priority || 0) - (a.priority || 0))) {
    if (!rule.when || typeof rule.when !== "object" || Array.isArray(rule.when) ||
        !Object.entries(rule.when).every(([key, value]) => Object.prototype.hasOwnProperty.call(values, key) && values[key] === value)) continue;
    const expanded = rule.path.replace(/\{([a-z_0-9]+)\}/gi, (_, key: string) =>
      (Object.prototype.hasOwnProperty.call(values, key) ? values[key] : "").replace(/[<>:"/\\|?*\[\]\u0000-\u001f]/g, "_"));
    const path = expanded.startsWith("MI/노트") ? expanded : "MI/노트/" + expanded;
    if ((path === "MI/노트" || path.startsWith("MI/노트/")) &&
        path.split("/").every(part => part && !/^[. ]+$|[<>:"\\|?*{}\[\]\u0000-\u001f]/.test(part))) return path;
  }
  return "MI/노트";
}


export const DEFAULT_LEVELS: Level[] = [
  { key: 'epic', name: '에픽', icon: 'layers', color: 'violet', rank: 0 },
  { key: 'type', name: '유형', icon: 'flag', color: 'mint', rank: 1 },
  { key: 'project', name: '프로젝트', icon: 'user', color: 'peach', rank: 2 },
  { key: 'issue', name: '이슈', icon: 'diamond', color: 'accent', rank: 3 },
];
