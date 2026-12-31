import { codeBody } from '../../core/markdown/fence';
import { escapeHtml } from '../../core/markdown/sanitize';
import { actions, afterActions, commitJournal } from '../../actions';
import type { Context, Data, Issue, Write } from '../../contract';
import { addDays } from '../../core/dates';
import { appendLines, joinDocument, journalDate, journalPath, newJournal, splitDocument, taskLines } from '../../core/journal/link';
import { inlineToHtml, plainText } from '../../core/markdown/inline';
import { physicalLines } from '../../core/markdown/blocks';
import { physicalIndex, rowSource, writeDocument, type DocumentModel, type EditableRow, type Row } from '../../core/markdown/serialize';
import { issueFromFrontmatter, issueMetadata } from '../../core/model';
import { readIssueHeader } from '../../data/workspace';
import { ring } from '../../ui/ring';
import { foldEnd, type foldPlan } from '../fold';
import { parseImage } from '../images';
import { editable, type EditorSelection } from '../keys';
import { promoteLine } from '../ribbonPromote';
import { renderReadonly } from '../readonlyBlocks';
import { imageBox } from './imageMarkup';
import { adoptTaskLink, buildLine, lineIssue } from '../../core/markdown/lines';
import { completeLink } from '../links';
import { button } from './markup';

const marks = { '': 'none', ' ': 'todo', x: 'done', '*': 'star', '!': 'urgent' };
const check = '<svg class="i xs" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';

function marker(row: EditableRow, journal: boolean): string {
  const mark = row.mark;
  if (mark === ' ' || mark === 'x') return button('done', mark === 'x' ? check : '',
    ' class="mbox' + (mark === 'x' ? ' done' : '') + '" title="' + (journal ? 'Ctrl+1' : 'Ctrl+1 또는 Alt+1') + ' 표시 순환 · Ctrl+Enter 완료" aria-label="' +
    (mark === 'x' ? '완료 해제' : '완료') + '"');
  if (mark === '*' || mark === '!') return button('done', mark === '*' ? '★' : '!',
    ' class="' + (mark === '*' ? 'mstar' : 'murg') + '" aria-label="완료"');
  if (row.kind === 'n') return '<span class="lnum">' + row.number + '.</span>';
  if (row.kind === 'b') return '<span class="bul b' + Math.min(2, row.depth) + '"></span>';
  return '';
}

export function richText(row: EditableRow, ctx: Context): string {
  const autoSlides = ctx.officeEnabled !== false && !row.link && !row.kind.startsWith('h');
  const html = inlineToHtml(row.text, true, autoSlides).replace(/<button /g, '<button contenteditable="false" ');
  // Chromium needs an editable caret position after a trailing non-editable link.
  return /<\/button>(?:<\/(?:b|i|u|s|mark|span)>)*$/.test(html) ? html + '<br>' : html;
}

export function promoteButton(row: EditableRow): string {
  // The issue chip or link in the line already opens the issue.
  return !lineIssue(row) && (row.kind === 'b' || row.mark) && plainText(row.text).trim() ?
    button('promote', '', ' class="le-promote" tabindex="-1" aria-label="할 일로"') : '';
}

export function promotionTargets(rows: Row[], shown: ReturnType<typeof foldPlan>, {start,end}: EditorSelection) {
  const last = end.index > start.index && !end.offset ? end.index - 1 : end.index;
  return rows.slice(start.index,last+1).filter((row,i): row is EditableRow =>
    !shown[start.index+i].hidden && editable(row) && !row.kind.startsWith('h') && !lineIssue(row) && !!plainText(row.text).trim());
}

export function noteTask(row: EditableRow, planned: string): Partial<Issue> {
  return { title:plainText(row.text).trim(), planned,
    mark:row.mark === '*' ? 'star' : row.mark === '!' ? 'urgent' : '', status:row.mark === 'x' ? 'done' : 'todo' };
}

export function withIssueLinks(model: DocumentModel, targets: Row[], ids: string[], range?: {start:number; end:number}) {
  const links = new Map(targets.map((row,i)=>[row,ids[i]]));
  const rows = model.rows.map(row=>{
    const id = links.get(row);
    if (!id || !editable(row)) return row;
    const next = {...row};
    if (range) {
      next.text = completeLink(row.text,range.start,range.end,{target:id,label:id}).text;
    } else {
      const suffix = ' [['+id+']]';
      next.src = rowSource(row)+suffix;
      next.text += suffix;
    }
    adoptTaskLink(next);
    if (!range) next.sig = buildLine(next);
    return next;
  });
  return {...model,rows};
}

export function promoteRows(ctx: Context, path: string | undefined, rows: Row[], targets: EditableRow[], original: string) {
  return afterActions(ctx.data,async () => {
    // Each promotion sees earlier links and IDs, but the Store gets one guarded write per file.
    const pending = new Map<string,Extract<Write,{text:string}>>();
    const issues = path && targets.length === 1 ? ctx.data.issues : new Map(ctx.data.issues);
    let label = '';
    const data: Data = {
      ...ctx.data, issues,
      read: async file => pending.get(file)?.text ?? ctx.data.read(file),
      commit: async (name,writes) => {
        label = name;
        for (const write of writes) {
          if (!('text' in write)) throw Error('할 일 저장 형식이 바뀌었어요. 다시 확인하세요.');
          const prior = pending.get(write.path);
          pending.set(write.path,prior ? {...prior,text:write.text} : write);
          if (!path || targets.length === 1 || !write.path.startsWith('MI/이슈/')) continue;
          const fields = readIssueHeader(ctx.data,write.text);
          const issue = issueFromFrontmatter(fields);
          if (!issue) throw Error('할 일 속성을 확인한 뒤 다시 선택하세요.');
          issues.set(issue.mi_id,{ ...issue, ...issueMetadata(fields), id:issue.mi_id, path:write.path, fields,
            parent:issue.parent ?? '', order:issue.mi_order ?? 0, priority:issue.priority ?? 'normal',
            mark:issue.mark ?? '', planned:issue.planned ?? '', due:issue.due ?? '', requester:issue.requester ?? '', step:issue.step ?? '' });
        }
      },
    };
    const staged = {...ctx,data};
    if (path) {
      if (await ctx.data.read(path) !== original) throw Error('일지가 바뀌었어요. 올릴 줄을 다시 선택하세요.');
      pending.set(path,{path,text:original,expected:original});
      let bytes = original;
      for (const row of targets) {
        await promoteLine(staged,path,physicalIndex(rows,rows.indexOf(row)),bytes,row);
        const next = pending.get(path)?.text;
        if (!next || next === bytes) throw Error('할 일로 올릴 줄을 다시 확인하세요.');
        bytes = next;
      }
    } else {
      // The temporary note actions don't own a live view or a level-change listener.
      const {createIssue} = actions({...staged,refresh:() => {},data:{...data,subscribe:() => () => {}}});
      for (const row of targets) {
        const issue = await createIssue(noteTask(row,staged.today));
        issues.set(issue.id,issue);
      }
    }
    await ctx.data.commit(targets.length === 1 ? label : targets.length + '개 할 일로 만들기',[...pending.values()],
      path ? {listAction:'할 일로 만들기'} : undefined);
  });
}

export type JournalRowAction = 'move' | 'duplicate' | 'delete';

export async function changeJournalRows(ctx: Context, path: string, model: DocumentModel, start: number, last: number,
  action: JournalRowAction) {
  const original = writeDocument(model);
  const rows = model.rows.slice();
  if (!editable(rows[start]) || !editable(rows[last])) throw Error('본문이 바뀌었어요. 다시 선택하세요.');
  let end = start;
  while (end <= last) end = foldEnd(rows,end);
  const block = rows.slice(start,end);
  if (action === 'duplicate') {
    // A copy is independent of the original issue, including any linked descendants.
    rows.splice(end,0,...block.map(row => editable(row) && row.link ? {...row,link:'',mark:'' as const} : row));
  } else rows.splice(start,end-start);
  const text = writeDocument({...model,rows});
  if (action !== 'move') return commitJournal(ctx,path,original,text);

  const planned = addDays(journalDate(path),1);
  const destination = journalPath(planned);
  const {data} = ctx;
  await afterActions(data,async () => {
    if (await data.read(path) !== original) throw Error('일지가 바뀌었어요. 옮길 줄을 다시 선택하세요.');
    const before = await data.read(destination);
    const dest = splitDocument(before ?? newJournal(planned,model.eol));
    const lines = physicalLines(writeDocument({...model,header:'',rows:block}));
    // A nested branch must not become a child of the destination's last entry.
    if (!lines.length) throw Error('옮길 내용이 없어요. 글이 있는 줄을 선택하세요.');
    const prefix = /^[ \t]*/.exec(lines[0].src)![0];
    const indent = lines.every(line=>!line.src || line.src.startsWith(prefix)) ? prefix : '';
    const linked = new Set([...taskLines(dest.lines).values()].map(row=>row.id));
    const writes: Write[] = [{path,text,expected:original}];
    for (const row of block) {
      if (!editable(row) || !row.link) continue;
      if (linked.has(row.link)) throw Error('같은 할 일이 중복돼요. 두 일지의 연결을 확인하세요.');
      linked.add(row.link);
      const issue = data.issues.get(row.link);
      if (!issue) throw Error('연결된 할 일이 없어요. 일지의 연결을 확인하세요.');
      if (issue.planned !== journalDate(path)) continue;
      const expected = await data.read(issue.path);
      const fields = expected && readIssueHeader(data,expected);
      if (!expected || !fields || fields.mi_id !== issue.id || fields.mi_type !== 'issue' ||
          (fields.planned ?? '') !== issue.planned) throw Error('할 일이 바뀌었어요. 할 날을 다시 확인하세요.');
      if (issue.planned !== planned) writes.push({path:issue.path,expected,fields:{planned,updated:new Date().toISOString()}});
    }
    appendLines(dest,lines.map(({src,eol})=>({text:src.startsWith(indent) ? src.slice(indent.length) : src,end:eol})));
    writes.push({path:destination,text:joinDocument(dest),expected:before});
    await data.commit('다음 날로 옮기기',writes);
  });
}

export function taskMarker(issue: Issue, tone: number) {
  return button('done',ring(issue.status,tone),' class="jr-check" data-tooltip-position="left" aria-label="'+
    (issue.status === 'done' ? '완료 해제' : '완료')+'"');
}

export function renderEditorRows(ctx: Context, model: DocumentModel, shown: ReturnType<typeof foldPlan>, withToc = false,
  journal = false, tone: (data: Data, issue: Issue) => number = () => 0): string {
  return model.rows.map((row, index) => {
    if (shown[index].hidden) return '';
    const code = codeBody(row);
    if (code) return '<div class="le-l le-code" data-row="'+row.id+'"><div class="le-t" spellcheck="false" aria-label="코드 블록">'+
      escapeHtml(code.text)+'<br></div></div>';
    if (row.type === 'raw') return '<div contenteditable="false">' + renderReadonly(row, true, withToc) + '</div>';
    const image = parseImage(row.text);
    const attrs = ' data-row="' + row.id + '" style="--mi-d:' + row.depth + '"';
    const fold = shown[index];
    const foldButton = fold.count ? button('fold', '▸', ' class="le-f' + (fold.closed ? ' closed' : '') +
      '" aria-expanded="' + !fold.closed + '" aria-label="' + (fold.closed ? '하위 줄 펴기' : '하위 줄 접기') + '"') : '';
    if (image) return '<div class="le-l blk" contenteditable="false"' + attrs + '>' + foldButton + imageBox(ctx, image) + '</div>';
    // The hover card names it. A title or label would add Obsidian's own tooltip on top.
    const chip = row.link ? button('issue', row.link, ' class="tchip" draggable="true" data-issue="' + row.link +
      '"') : '';
    const issue = journal && row.link && ctx.data.issues.get(row.link);
    const mark = issue ? taskMarker(issue,tone(ctx.data,issue)) : marker(row, journal);
    // A separate non-editable sibling after the text adds two Chromium caret stops.
    return '<div class="le-l k-' + row.kind + (row.callout && row.kind === 'quote' ? ' le-callout' : '') + ' m-' + marks[row.mark] + '"' + attrs + '>' + foldButton +
      '<span class="le-m" contenteditable="false">' + mark + (journal ? promoteButton(row) : '') +
      '</span><div class="le-t">' +
      (richText(row,ctx) || '<br>') + '</div>' + chip +
      (fold.closed ? '<span class="fcnt" contenteditable="false">+' + fold.count + '</span>' : '') + '</div>';
  }).join('');
}
