import { stringifyYaml } from "obsidian";
import type { Data, Issue, Plan, Step, Write } from "../../contract";
import { nextIssueId } from "../../data/stateFiles";
import { joinDocument, splitDocument as splitJournal, taskLines, unlinkText } from "../../core/journal/link";
import { issueFromFrontmatter, issueToFrontmatter } from "../../core/model";
import { DEFINITIONS_PATH, type Definitions } from "../../core/structure/definitions";
import { ancestors, branchIds, confirmedBranch, buildTree } from "../../core/structure/tree";
import { splitDocument } from "../../data/markdown";

export function jsonObject<T extends object>(text: string | null, fallback: T): T {
  if (text === null) return fallback;
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("설정 파일 형식을 확인하세요.");
  return value as T;
}
export async function readDefinitions(data: Data): Promise<{ value: Definitions; text: string | null }> {
  const text = await data.read(DEFINITIONS_PATH);
  return { value: jsonObject(text, data.state<Definitions>("structure", {})), text };
}
export async function stepRefs(data: Data, planId?: string): Promise<Map<string, { plan: Plan; step: Step; group?: Step }>> {
  const result = new Map<string, { plan: Plan; step: Step; group?: Step }>();
  const plans = [...data.plans.values()].filter(plan => !planId || plan.id === planId);
  const lists = await Promise.all(plans.map(async plan => {
    try { return await data.steps(plan.id); }
    catch (error) {
      console.warn("MI Planner could not read the Plan for a Structure link.", { plan: plan.id, error });
      return [];
    }
  }));
  lists.forEach((rows, index) => {
    let group: Step | undefined;
    for (const step of rows) {
      if (step.kind === "proc") group = step;
      else result.set(step.id, { plan: plans[index], step, group });
    }
  });
  return result;
}

export async function snapshotIssue(data: Data, issue: Issue) {
  const text = await data.read(issue.path);
  const document = text === null ? null : splitDocument(text);
  if (text === null || !document || document.fields.mi_type !== "issue" || document.fields.mi_id !== issue.id) {
    throw new Error("이슈 파일이 바뀌었어요. 구조를 새로 열고 다시 시도하세요.");
  }
  return { text, ...document };
}
export async function copyIssues(data: Data, selected: Set<string>, tree: ReturnType<typeof buildTree>,
  commit: (copies: Map<string, string>, writes: Write[]) => Promise<void>): Promise<string[]> {
  const ids = branchIds(tree, selected);
  const idsPath = "MI/.mi/ids.json";
  const previous = await data.read(idsPath);
  const sequences = jsonObject<{ T?: number }>(previous, {});
  let sequence = sequences.T ?? 0;
  const copies = new Map<string,string>();
  for (const id of ids) {
    const next = await nextIssueId(data,sequence,copies.size ? [] : data.issues.keys());
    copies.set(id,next.id);
    sequence = next.sequence;
  }
  const writes: Write[] = await Promise.all(ids.map(async id => {
    const issue = tree.nodes.get(id)!;
    const source = await snapshotIssue(data, issue);
    const original = issueFromFrontmatter(source.fields);
    if (!original) throw new Error("이슈 속성을 확인한 다음 다시 복사하세요.");
    const parent = original.parent ? original.parent.replace(/^\[\[|\]\]$/g, "").split(/[|#]/)[0].split("/").pop()?.replace(/\.md$/i, "") || "" : "";
    const newId = copies.get(id)!;
    const title = selected.has(id) && !ancestors(tree, id).some(node => selected.has(node.id))
      ? original.title + " (복사)" : original.title;
    const fields = issueToFrontmatter({
      ...original, mi_id: newId, title,
      parent: copies.has(parent) ? "[[" + copies.get(parent) + "]]" : original.parent ?? "",
      mi_order: (original.mi_order ?? 0) + .1,
      planned: "", created: new Date().toISOString(), updated: new Date().toISOString(),
    });
    return { path: "MI/이슈/" + newId + ".md", text: "---\n" + stringifyYaml(fields).trimEnd() + "\n---\n" + source.body, expected: null };
  }));
  if (writes.length) await commit(copies, [{ path: idsPath, text: JSON.stringify({ ...sequences, T: sequence }), expected: previous }, ...writes]);
  return [...copies.values()];
}
export async function trashBranch(data: Data, selected: string[], confirmed: readonly string[], snapshots?: readonly {id:string;path:string;text:string}[]): Promise<number> {
  const tree = buildTree(data.issues.values());
  const ids = new Set(confirmedBranch(tree, selected, confirmed));
  if (!ids.size) return 0;
  const expected = new Map(snapshots?.map(target => [target.id, target]));
  const writes: Write[] = await Promise.all([...ids].map(async id => {
    const issue = tree.nodes.get(id)!;
    const target = expected.get(id);
    if (snapshots && (!target || target.path !== issue.path)) throw new Error("이슈가 옮겨졌어요. 목록을 다시 확인하세요.");
    const latest = await snapshotIssue(data, issue);
    const parent = String(latest.fields.parent ?? "").replace(/^\[\[|\]\]$/g, "").split(/[|#]/)[0].split("/").pop()?.replace(/\.md$/i, "");
    if (parent !== issue.parent) throw new Error(id + " 상위 이슈가 바뀌었어요. 목록을 다시 확인하세요.");
    if (target && target.text !== latest.text) throw new Error(id + " 원본이 바뀌었어요. 목록을 다시 확인하세요.");
    return { path: issue.path, trash: true as const, expected: latest.text };
  }));
  for (const path of new Set(data.journals.values())) {
    const text = await data.read(path);
    if (text === null) continue;
    const journal = splitJournal(text);
    for (const [index, task] of taskLines(journal.lines)) {
      if (ids.has(task.id)) journal.lines[index].text = unlinkText(journal.lines[index].text);
    }
    const updated = joinDocument(journal);
    if (text !== updated) writes.push({ path, text: updated, expected: text });
  }
  confirmedBranch(buildTree(data.issues.values()), selected, confirmed);
  await data.commit("이슈와 하위 이슈 휴지통", writes, {listAction:"이슈와 하위 이슈 삭제"});
  return ids.size;
}
