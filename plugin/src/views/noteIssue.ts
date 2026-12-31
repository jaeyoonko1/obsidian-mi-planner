import { Menu } from 'obsidian';
import { IssueEdit, noteContext } from '../actions';
import type { Context, Issue } from '../contract';
import { ISSUE_STATUS_LABELS } from '../core/model';
import { parentId } from '../core/noteIssue';
import { issueNotes, linkNoteIssue } from '../data/noteIssue';
import { command, showMenu } from '../ui/menu';
import { ring } from '../ui/ring';
import { issueTone } from '../ui/tones';
import { drawIcons, esc, icon } from '../util/dom';
import { chooseIssueValue } from './issueConflict';
import { issueSaved, issueWhen, openIssuePicker } from './issuePicker';
import { chooseIssueNote, pageError } from './pageDialog';

export function openLinkedNote(ctx: Context, issue: Issue, doc: Document): boolean {
  const notes = issueNotes(ctx.data,issue.id);
  if (notes.length > 1) return chooseIssueNote(ctx,issue,doc);
  if (!notes.length) return false;
  ctx.open('note',notes[0].id);
  return true;
}

export function mountNoteIssue(ctx: Context, host: HTMLElement, noteId: string, path: () => string, signal: AbortSignal): void {
  const {data} = ctx;
  const doc = host.ownerDocument;
  let id = '';
  let issue: Issue | undefined;
  function paint() {
    const note = data.notes.get(noteId);
    if (!note) return;
    const focus = host.contains(doc.activeElement) && (doc.activeElement as HTMLElement).dataset.noteAction;
    id = parentId(note.issue);
    issue = data.issues.get(id);
    const more = '<button type="button" data-note-action="more" aria-haspopup="menu" aria-label="이슈 연결 메뉴">' + icon('more','xs') + '</button>';
    if (!id) {
      host.innerHTML = '<button type="button" data-note-action="link" aria-haspopup="dialog" aria-keyshortcuts="Alt+I">' +
        icon('plus','xs') + '이슈 연결<span class="mi-issue-meta">Alt I</span></button>';
    } else if (!issue) {
      host.innerHTML = '<button type="button" data-note-action="link" aria-haspopup="dialog">없어진 이슈 ' + esc(id) + '</button>' + more;
    } else {
      const title = issue.title === note.title ? '' : '<span class="mi-issue-title">' + esc(issue.title) + '</span>';
      const when = issueWhen(issue,ctx.today);
      host.innerHTML = '<button type="button" data-note-action="status" aria-haspopup="menu" title="상태 바꾸기">' +
        ring(issue.status,issueTone(data,issue)) + ISSUE_STATUS_LABELS[issue.status] + '</button>' +
        '<button type="button" data-note-action="detail" title="이슈 상세">' +
        '<span class="mi-issue-id">' + esc(id) + '</span>' + title +
        (when ? '<span class="mi-issue-meta">' + esc(when) + '</span>' : '') + '</button>' + more;
    }
    drawIcons(host);
    if (focus) (host.querySelector<HTMLButtonElement>('[data-note-action="' + focus + '"]') ?? host.querySelector('button'))?.focus({preventScroll:true});
  }
  async function statusChange(target: Issue, status: Issue['status']) {
    if (target.status === status) return;
    const edit = new IssueEdit(noteContext(ctx,path()),target);
    if (await edit.save({status},(mine,outside) => chooseIssueValue(host,mine,outside)))
      issueSaved(ctx,target.id+' 수정',target.id+' 상태를 바꿨어요.');
  }
  host.addEventListener('mousedown',event => {
    if ((event.target as Element).closest('[data-note-action=link]')) event.preventDefault();
  },{signal});
  host.addEventListener('click',event => {
    const button = (event.target as Element).closest('button');
    if (!button) return;
    const action = button.dataset.noteAction;
    const seen = id;
    const target = issue;
    const pick = () => openIssuePicker(ctx,noteId,host);
    const detail = () => ctx.open('inspector',seen);
    if (action === 'link') return pick();
    if (action === 'detail') return detail();
    const menu = new Menu();
    if (action === 'status' && target) {
      for (const status of Object.keys(ISSUE_STATUS_LABELS) as Issue['status'][]) {
        const label = doc.createDocumentFragment();
        const item = doc.createElement('span');
        item.className = 'mi-issue-status';
        item.innerHTML = ring(status,issueTone(data,target)) + ISSUE_STATUS_LABELS[status];
        label.append(item);
        command(menu,label,() => void statusChange(target,status).catch(error => pageError(ctx,error)),{checked:target.status === status});
      }
    } else {
      if (target) command(menu,'이슈 상세 열기',detail);
      const label = doc.createDocumentFragment();
      const hint = doc.createElement('kbd');
      hint.textContent = 'Alt I';
      label.append('다른 이슈로 바꾸기',hint);
      command(menu,label,pick);
      command(menu,'연결 해제',() => void linkNoteIssue(ctx,noteId,'',seen)
        .then(() => issueSaved(ctx,seen+' 연결 해제',seen+' 연결을 해제했어요.')).catch(error => pageError(ctx,error)));
    }
    showMenu(menu,button);
  },{signal});
  paint();
  signal.addEventListener('abort',data.subscribe(changed => {
    if (changed === path() || changed === issue?.path || (id && changed === data.issues.get(id)?.path)) paint();
  }),{once:true});
}
