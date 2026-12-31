import { createIssuePage } from '../actions';
import type { Context } from '../contract';
import { separateFrontmatter } from '../core/markdown/serialize';
import { compareLines } from '../data/backup';
import { readIssueHeader } from '../data/document';
import { flushColumnEditor } from '../editor/columnEditor';
import { flushEditor } from '../editor/LineEditor';
import { esc } from '../util/dom';
import { focusCreatedNote } from './pageDialog';
import { offerUndo, showDialog } from './structure/dialogs';

export async function showHistory(host:HTMLElement, ctx:Context, path:string) {
  const {data} = ctx;
  const id = data.documentIdAt?.(path);
  if (id) {
    const selector = '.mi-note[data-note-id="' + CSS.escape(id) + '"] [data-editor-host]';
    for (const editor of host.ownerDocument.querySelectorAll<HTMLElement>(selector)) {
      if (!await (data.notes.has(id) ? flushColumnEditor(editor) : flushEditor(editor)))
        throw Error('편집 내용을 저장한 뒤 이전 글을 다시 여세요.');
    }
  }
  const current = await data.read(path);
  const identity = current && readIssueHeader(data,current).mi_id;
  const versions = await data.archives?.(path,typeof identity==='string' ? identity : '') ?? [];
  if (current === null || !versions.length) {
    ctx.notify('아직 보관된 글이 없어요. 글을 고치면 이전 글이 남아요.');
    return;
  }
  const title = path.split('/').pop()!.replace(/\.md$/i,'');
  const size = new TextEncoder().encode(current).length;
  const choices = versions.map(({date,size: bytes},i) => {
    const diff = size-bytes;
    return `<button type="button" data-version="${i}">${esc(date)}
      <small>${diff>0?'지금보다 짧은 글':diff<0?'지금보다 긴 글':'지금과 같은 길이'}</small></button>`;
  }).join('');
  let selected:string|null = null;
  const dialog = showDialog(host,'이전 글 보기',`<div class="mi-versions">
    <div class="mi-versions-list" role="group" aria-label="보관된 글">${choices}</div>
    <div class="mi-diff"><div class="mi-diff-head"><b>이전 글</b><b>현재 글</b></div>
    <div class="mi-diff-lines" tabindex="0"></div></div></div>`,async (_,submitter)=>{
    if (selected === null) throw Error('이전 글을 선택하세요.');
    if (submitter?.hasAttribute('data-copy')) {
      const base = title + ' 이전 글';
      let name = base;
      for (let n=2;await data.read('MI/노트/'+name+'.md') !== null;n++) name = base + ' (' + n + ')';
      const note = await createIssuePage(ctx,name,'','',undefined,separateFrontmatter(selected).body);
      dialog.close();
      await focusCreatedNote(host,ctx,note.id);
      return;
    }
    const original = readIssueHeader(data,current), archive = readIssueHeader(data,selected);
    if (original.mi_id !== archive.mi_id || original.mi_type !== archive.mi_type)
      throw Error('문서 번호가 달라요. 새 노트로 열어 내용을 확인하세요.');
    await data.commit('이전 글 복원',[{path,expected:current,text:selected}]);
    offerUndo(host,ctx,'이전 글로 되돌렸어요.');
  },'이 글로 되돌리기');
  dialog.classList.add('mi-history');
  dialog.addEventListener('keydown',event=>{
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    event.preventDefault();
    if (!event.isComposing && event.keyCode !== 229) dialog.requestClose();
  });
  dialog.querySelector('h2')!.textContent += ' · ' + title;
  const restore = dialog.querySelector<HTMLButtonElement>('[type=submit]')!;
  restore.insertAdjacentHTML('beforebegin','<button class="btn" type="submit" data-copy>새 노트로 열기</button>');
  const copy = dialog.querySelector<HTMLButtonElement>('[data-copy]')!;
  const lines = dialog.querySelector<HTMLElement>('.mi-diff-lines')!;
  let request = 0;
  const choose = async (button:HTMLButtonElement) => {
    const token = ++request;
    dialog.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');
    button.setAttribute('aria-pressed','true');
    selected = null;
    restore.disabled = copy.disabled = true;
    lines.textContent = '읽는 중…';
    const archive = versions[Number(button.dataset.version)].path;
    // An open list may outlive the background rename.
    const text = await data.read(archive) ?? (archive.endsWith('.bak') ? null : await data.read(archive+'.bak'));
    if (token !== request || !dialog.open) return;
    if (text === null) throw Error('보관 파일이 없어요. 다른 글을 선택하세요.');
    const cell = (line:string|null) => '<span>' + esc(line ?? '') + '</span>';
    const [before,after] = [separateFrontmatter(text),separateFrontmatter(current)];
    // File headers mean nothing to a reader: show only the header lines that changed.
    const headers = compareLines(before.header,after.header).filter(([left,right]) => left !== right);
    lines.innerHTML = [...headers,...compareLines(before.body,after.body)].map(([left,right]) =>
      '<div' + (left!==right?' class="mi-changed"':'') + '>' + cell(left) + cell(right) + '</div>').join('');
    const count = lines.querySelectorAll('.mi-changed').length;
    button.querySelector('small')!.textContent = count ? '달라진 줄 ' + count + '개' : '현재 글과 같음';
    const change = lines.querySelector<HTMLElement>('.mi-changed');
    lines.scrollTop = change ? change.offsetTop - lines.clientHeight/3 : 0;
    selected = text;
    copy.disabled = false;
    restore.disabled = text === current;
  };
  const select = (button:HTMLButtonElement) => void choose(button).catch(error=>{
    lines.textContent = error instanceof Error ? error.message : '보관 파일을 읽지 못했어요. 다른 글을 선택하세요.';
  });
  dialog.addEventListener('click',event=>{
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-version]');
    if (button) select(button);
  });
  const first = dialog.querySelector<HTMLButtonElement>('[data-version]')!;
  first.focus();
  select(first);
}
