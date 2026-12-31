import type { Data } from '../../contract';
import { sha256 } from '../../core/hash';
import { rowSource, type EditableRow, type Row } from '../../core/markdown/serialize';

type Receipt = { index:number; hash:string; id:string; created?:string };
const key = (path:string) => 'journalDetached:'+path;

// Live edits follow the row object. On reopening, never infer identity from
// a task title alone, or store a copy of the user's text in view state.
export function restoreDetached(data:Data,path:string,rows:Row[]) {
  const links = new Map<EditableRow,string>();
  const saved = data.state<Receipt[]>(key(path),[]);
  if (!Array.isArray(saved)) return links;
  for (const entry of saved) {
    const row = rows[entry?.index];
    if (row?.type !== 'line' || row.link || row.mark || sha256(rowSource(row)) !== entry.hash) continue;
    const issue = data.issues.get(entry.id);
    if (issue && issue.created === entry.created) links.set(row,issue.id);
  }
  return links;
}

export async function rememberDetached(data:Data,path:string,rows:Row[],links:Map<EditableRow,string>) {
  const saved:Receipt[] = [];
  for (const [row,id] of links) {
    const index = rows.indexOf(row);
    const issue = data.issues.get(id);
    if (index >= 0 && issue && !row.link && !row.mark)
      saved.push({index,id,created:issue.created,hash:sha256(rowSource(row))});
  }
  await data.remember(key(path),saved);
}
