import type { App } from 'obsidian';
import { createIssuePage, noteTitle, putLateText, timesHeld } from '../actions';
import type { Context } from '../contract';
import { separateFrontmatter } from '../core/markdown/serialize';
import { childFolder, renameEntry } from '../data/folderNotes';
import { nodePath } from '../core/noteTree';
import { fieldDraft, orphanDrafts } from '../data/plans';

/** Whole lines only: a short first line can be a part of a longer one. */
function holds(body: string, typed: string) {
  const lines = (text: string) => '\n' + text.replace(/\r/g,'').split('\n').map(line=>line.trimEnd()).join('\n') + '\n';
  return lines(body).includes(lines(typed.replace(/^(?:[ \t]*\r?\n)+|\s+$/g,'')));
}

const noteId = /^N-\d+$/;
function usable(title: string) {
  try { noteTitle(title); return true; }
  catch { return false; }
}

/** Puts the first text of a note into its file. Text that is there already is never replaced. */
export async function putFirstBody(ctx: Context, path: string, text: string, id = '') {
  for (let tries = 0;; tries++) {
    path = ctx.data.notes.get(id)?.path ?? path;
    try {
      const now = await ctx.data.read(path);
      if (now === null) throw Error('노트 파일을 찾을 수 없어요.');
      const {header,body} = separateFrontmatter(now);
      const end = now.includes('\r\n') ? '\r\n' : '\n';
      const typed = text.replace(/\r?\n/g,end);
      if (holds(body,typed)) return;
      if (!body.trim()) {
        await ctx.data.commit('쓰던 본문 넣기',[{path,expected:now,text:header + typed + end}]);
        return;
      }
      const folder = path.slice(0,path.lastIndexOf('/')), title = path.slice(folder.length + 1,-3);
      await createFree(ctx,title,folder,text);
      return;
    } catch (error) {
      // The note may be taking its new name right now.
      if (tries === 4) throw error;
      await new Promise(resolve=>setTimeout(resolve,200));
    }
  }
}

async function createFree(ctx: Context, title: string, folder: string, text: string) {
  // A name no file can have stays as the first line.
  if (!usable(title)) {
    if (title.trim()) text = title.trim() + '\n' + text;
    title = '새 노트';
  }
  let name = title;
  for (let n = 2; await ctx.data.read(folder + '/' + name + '.md') !== null; n++) name = title + ' (' + n + ')';
  await createIssuePage(ctx,name,folder,'',undefined,text + '\n');
}

/** The name and the body typed into a note that opened without the keyboard. */
export async function putFirstText(ctx: Context, id: string, title: string, body: string) {
  const path = () => ctx.data.notes.get(id)?.path ?? '';
  title = title.trim();
  if (title && !usable(title)) { body = title + '\n' + body; title = ''; }
  if (body.trim()) await putFirstBody(ctx,path(),body,id);
  if (!title || title === ctx.data.notes.get(id)?.title) return;
  try { await renameEntry(ctx,nodePath(path()),title,id); }
  catch (error) {
    // The note offers this name again when it opens.
    const draft = fieldDraft(document,ctx,path(),id,'noteTitle',ctx.data.notes.get(id)?.title ?? '');
    draft.update(title);
    draft.retire();
    ctx.notify(error instanceof Error ? error.message : '제목을 바꾸지 못했어요. 다시 시도하세요.');
  }
}

/** Whether the part of the file behind its old size holds this text. */
export function addedSince(now: string | null, size: string | undefined, text: string) {
  return !!size && timesHeld(new TextDecoder().decode(new TextEncoder().encode(now ?? '').slice(Number(size))),text) > 0;
}

/** Text typed while a new note was still opening, when the app closed before the editor took it. */
export async function recoverFirstInput(app: App, ctx: Context) {
  let count = 0;
  for (const draft of orphanDrafts(app,'newNoteText')) {
    if (!draft.text.trim()) { draft.done(); continue; }
    try {
      const [title,...lines] = draft.text.split('\n'), body = lines.join('\n');
      const note = noteId.test(draft.id) ? ctx.data.notes.get(draft.id) :
        [...ctx.data.notes.values()].find(item => item.path === draft.path);
      if (note) await putFirstText(ctx,note.id,title,body);
      else {
        const folder = draft.path.endsWith('.md') ? draft.path.slice(0,draft.path.lastIndexOf('/')) : draft.path;
        await createFree(ctx,title,folder,body);
      }
      draft.done();
      count++;
    } catch (error) { console.warn('MI Planner could not restore the first lines of a note.',error); }
  }
  for (const draft of orphanDrafts(app,'newNoteBody')) {
    if (!draft.text.trim()) { draft.done(); continue; }
    try {
      // The draft names the note itself, or a folder or parent note and the title of a note still to be made.
      const made = draft.path.endsWith('.md') && (ctx.data.notes.has(draft.id) || draft.path.endsWith('/' + draft.id + '.md') || noteId.test(draft.id));
      const parent = draft.path.slice(0,draft.path.lastIndexOf('/'));
      const folder = made ? parent : !draft.path.endsWith('.md') ? draft.path :
        ctx.data.tree?.kind(draft.path) === 'file' ? await childFolder(ctx,draft.path) :
        ctx.data.tree?.kind(draft.path.slice(0,-3)) === 'folder' ? draft.path.slice(0,-3) : parent;
      const title = made ? draft.path.slice(parent.length + 1,-3) : draft.id;
      const path = ctx.data.notes.get(draft.id)?.path ?? folder + '/' + title + '.md';
      // Another note may have taken the name of one that was deleted.
      const gone = made && noteId.test(draft.id) && !ctx.data.notes.has(draft.id);
      if (!gone && await ctx.data.read(path) !== null) await putFirstBody(ctx,path,draft.text);
      else await createFree(ctx,title,folder,draft.text);
      draft.done();
      count++;
    } catch (error) { console.warn('MI Planner could not restore the first lines of a note.',error); }
  }
  let late = 0;
  for (const draft of orphanDrafts(app,'lateText')) {
    if (!draft.text.trim()) { draft.done(); continue; }
    try {
      const path = ctx.data.notes.get('N-' + draft.id.split('-')[0].split('.')[1])?.path ?? draft.path;
      const now = await ctx.data.read(path);
      // Quitting writes the text too. The draft then says how often the file held it before.
      const held = draft.id.split('-')[2];
      if (held !== undefined ? timesHeld(now,draft.text) > Number(held) : addedSince(now,draft.id.split('-')[0].split('.')[2],draft.text)) { draft.done(); continue; }
      const parent = path.slice(0,path.lastIndexOf('/'));
      // The note was deleted meanwhile.
      if (now === null && !path.startsWith('MI/일지/')) await createFree(ctx,path.slice(parent.length + 1,-3),parent,draft.text);
      else await putLateText(ctx,path,draft.text);
      draft.done();
      late++;
    } catch (error) { console.warn('MI Planner could not restore the text typed while a page opened.',error); }
  }
  if (late) ctx.notify('닫기 전에 쓰던 글을 노트나 일지에 넣었어요.');
  if (count) ctx.notify('닫기 전에 쓰던 새 노트 본문을 노트에 넣었어요.');
}
