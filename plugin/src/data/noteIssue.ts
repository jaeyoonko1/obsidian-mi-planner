import { afterActions, issueWithJournal } from '../actions';
import type { Context, Data, Issue, Note, Write } from '../contract';
import { sha256 } from '../core/hash';
import { parentId, setNoteIssue } from '../core/noteIssue';
import { childLevel } from '../core/structure/definitions';
import { splitDocument, workspaceParser, workspaceYaml } from './document';
import { saveOpenNotes } from './folderNotes';

export function issueNotes(data: Data, issueId: string): Note[] {
  const id = parentId(issueId);
  return [...data.notes.values()].filter(note => parentId(note.issue) === id)
    .sort((a,b) => a.order - b.order || a.id.localeCompare(b.id));
}

async function saveLink(ctx: Context, noteId: string, target: string | Partial<Issue>, seen: string) {
  const { data } = ctx;
  const path = data.notes.get(noteId)?.path;
  const missing = () => Error('노트가 이동하거나 없어졌어요. 다시 열어 확인하세요.');
  if (!path) throw missing();
  await saveOpenNotes(data,path);
  return afterActions(data,async () => {
    const text = await data.read(path);
    if (text === null || data.notes.get(noteId)?.path !== path) throw missing();
    const yaml = workspaceParser(data);
    const { fields } = splitDocument(text,yaml);
    if (fields.mi_type !== 'note' || fields.mi_id !== noteId) throw missing();
    const current = parentId(String(fields.mi_issue ?? ''));
    if (current !== parentId(seen)) throw Error('다른 곳에서 연결이 바뀌었어요. 다시 확인하세요.');
    const prepared = typeof target === 'string' ? undefined : await issueWithJournal(ctx,target);
    const id = typeof target === 'string' ? parentId(target) : prepared!.issue.id;
    if (!prepared && id) {
      const issue = data.issues.get(id);
      const source = issue && await data.read(issue.path);
      const header = source ? splitDocument(source,yaml).fields : undefined;
      if (header?.mi_type !== 'issue' || header.mi_id !== id) throw Error('이슈가 없어졌어요. 다시 고르세요.');
    }
    const next = setNoteIssue(text,id);
    if ((splitDocument(next,yaml).fields.mi_issue ?? '') !== id) throw Error('노트 속성을 확인한 뒤 다시 연결하세요.');
    const label = prepared ? id+' 만들고 연결' : id ? id+' 연결' : current+' 연결 해제';
    await data.commit(label,[...(prepared?.writes ?? []),{path,text:next,expected:sha256(text)}],{note:path});
    if (id && id !== current) ctx.guideStep?.(3);
    return prepared?.issue;
  });
}

export async function linkNoteIssue(ctx: Context, noteId: string, issueId: string, seen: string): Promise<void> {
  await saveLink(ctx,noteId,issueId,seen);
}

export async function createNoteIssue(ctx: Context, noteId: string, fields: Partial<Issue>, seen: string): Promise<Issue> {
  return (await saveLink(ctx,noteId,fields,seen))!;
}

export async function prepareChildIssues(ctx: Context, path: string, items: Partial<Issue>[]): Promise<{ issues: Issue[]; writes: Write[] }> {
  const { data } = ctx;
  const note = data.noteIdAt ? data.notes.get(data.noteIdAt(path) ?? '') : [...data.notes.values()].find(n => n.path === path);
  const parent = note && data.issues.get(parentId(note.issue));
  const pending = new Map<string,Extract<Write,{text:string}>>();
  const staged = {...ctx,data:{...data,issues:new Map(data.issues),
    read:async (file:string) => pending.get(file)?.text ?? data.read(file)}};
  const yaml = workspaceYaml.get(data.issues);
  if (yaml) workspaceYaml.set(staged.data.issues,yaml);
  const issues: Issue[] = [];
  for (const fields of items) {
    const {issue,writes} = await issueWithJournal(staged,parent ?
      {...fields,parent:parent.id,level:childLevel(ctx.levels(),parent)} : fields);
    issues.push(issue);
    staged.data.issues.set(issue.id,issue);
    for (const write of writes) {
      if (!('text' in write)) throw Error('할 일 저장 형식이 바뀌었어요. 다시 확인하세요.');
      const prior = pending.get(write.path);
      pending.set(write.path,prior ? {...prior,text:write.text} : write);
    }
  }
  return {issues,writes:[...pending.values()]};
}
