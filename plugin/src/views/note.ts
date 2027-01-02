import { replaceField } from '../editor/selection';
import { IssueEdit } from '../actions';
import { chooseIssueValue } from './issueConflict';
import { bindTopLayerMotion } from '../ui/motion';
import { mountColumnEditor, flushColumnEditor } from '../editor/columnEditor';
import { mountHtml } from './htmlPage';
import type { Context, Render } from '../contract';
import { setIcon } from 'obsidian';
import { drawIcons, icon, noteGlyph } from '../util/dom';
import { MI_ICONS, drawNoteIcons, hasShape, noteIcon, paintNoteIcon, watchNoteIcons } from '../ui/icons';
import { ancestorColor, folderBody, logicalPath, maxSaturation, nodePath, noteIconColors, noteIconGroups, noteIconKey, ownNoteIcon, saturationKey, type NoteIcon } from '../core/noteTree';
import { escapeHtml } from '../core/markdown/sanitize';
import { mountEditor, flushEditor, resumeNote } from '../editor/LineEditor';
import { isFindKey } from '../editor/keys';
import { fieldDraft } from '../data/plans';
import { putFirstBody } from '../editor/newNoteRecovery';
import { adoptTitle, bufferFirstInput, focusStart, keyBlocker, readyForFirstInput, takeEarlyKeys, titleFirst, titleWaiting } from '../editor/newNoteFocus';
import { givenCaret } from '../editor/givenCaret';
import { findShortcut } from '../editor/findBar';
import { undoToast } from '../ui/undoToast';
import { renameEntry, setBranchColor, watchNote } from '../data/folderNotes';
import { pageName, systemRoot } from './pageModel';
import { showIssuePage } from './pageDialog';
import { mountMentions } from './mentions';
import { mountNoteIssue } from './noteIssue';

export const renderNote: Render = async (host, ctx, ref) => {
  const issue = ctx.data.issues.get(ref);
  const note = ctx.data.notes.get(ref);
  const record = note || issue;
  if (!record) {
    host.textContent = '노트를 찾지 못했어요. 탐색기에서 다시 여세요.';
    return;
  }
  const path = record.path;
  if (note?.page === 'html') {
    host.classList.add('mi-note');
    const wrapper = host.ownerDocument.createElement('div');
    host.replaceChildren(wrapper);
    return mountHtml(wrapper,ctx,path,note.id);
  }
  function breadcrumb(path:string) {
    const folders = logicalPath(path).split('/').slice(1, -1);
    return folders.map((name, i) => i === folders.length - 1 ? '<b>' + escapeHtml(name) + '</b>' : escapeHtml(name)).join(' › ');
  }
  const title = escapeHtml(record.title);
  const step = record.step && '<button type="button" class="chip" data-note-step="' + escapeHtml(record.step) + '">' +
    escapeHtml(record.step) + '</button>';
  host.innerHTML = '<div class="view mi-note"><div class="vh"><div class="mi-note-info' + (note ? ' mi-note-links' : '') + '"><div class="crumb">' + breadcrumb(path) + '</div>' +
    (note ? '<div class="mi-note-heading"><button type="button" class="ib" data-choose-icon aria-label="노트 아이콘 변경" title="노트 아이콘 변경" aria-haspopup="dialog">' +
      noteGlyph(note.id, note.page === 'table' ? 'table' : 'file') + '</button>' : '') +
    '<input class="ititle" data-note-title aria-label="' + (note ? '노트 제목' : '이슈 제목') + '" value="' + title +
    '">' + (note ? '</div>' : '') + '<div class="tb">' + (step || '') +
    (note ? '<div class="mi-note-issue" role="group" aria-label="이슈 연결"></div>' : '') +
    (issue ? '<button type="button" class="chip" data-expand-issue>페이지로 확장</button>' : '') +
    '<span class="meta" data-note-meta></span>' +
    '<span class="meta"><kbd>Ctrl</kbd>+클릭으로 링크 열기</span>' + '</div></div>' +
    '<div class="seg" role="group" aria-label="보기"><button type="button" data-editor="edit" class="on" aria-pressed="true">MI 편집</button>' +
    '<button type="button" data-editor="raw" aria-pressed="false">원문</button></div></div>' +
    '<div class="pscroll" data-editor-host></div></div>';
  const shell = host.firstElementChild as HTMLElement;
  shell.dataset.noteId = ref;
  const editor = shell.querySelector<HTMLElement>('[data-editor-host]')!;
  const abort = new AbortController();
  const pane = shell.closest<HTMLElement>('.mi-root');
  const pending = note ? takeEarlyKeys(shell.ownerDocument,ref) : [];
  let ready = false;
  // Until the first writing/navigation key the tree still owns F2 and Delete.
  // Obsidian can consume Ctrl+H before the event reaches the view element.
  shell.ownerDocument.defaultView?.addEventListener('keydown',event=>{
    const doc = shell.ownerDocument;
    const activeBody = event.target === doc.body && shell.closest('.workspace-leaf.mod-active');
    if (!note || (event.target!==pane && !activeBody) || !shell.isConnected || !shell.getClientRects().length || editor.inert ||
        event.isComposing || event.keyCode===229 || (event.defaultPrevented && !isFindKey(event)) || event.altKey ||
        !(isFindKey(event) || event.ctrlKey && ['Home','End'].includes(event.key) || (!event.metaKey && !event.ctrlKey &&
          (event.key.length===1 || ['Enter','Home','End'].includes(event.key) || event.key.startsWith('Arrow')))) ||
        shell.querySelector('[data-editor=raw][aria-pressed=true]') ||
        shell.ownerDocument.querySelector(keyBlocker)) return;
    if (!ready) {
      pending.push(event);
      event.preventDefault();
      event.stopPropagation();
    } else if (!isFindKey(event) && resumeNote(editor,savedPath,event)) event.stopPropagation();
  }, {capture:true,signal:abort.signal});
  const input = shell.querySelector<HTMLInputElement>('[data-note-title]')!;
  if (note) {
    const button = shell.querySelector<HTMLButtonElement>('[data-choose-icon]')!;
    drawNoteIcons(button, ctx.data);
    abort.signal.addEventListener('abort', watchNoteIcons(button, ctx.data));
    button.addEventListener('click', () => openNoteIconPicker(ctx, note.id, button), { signal: abort.signal });
  }
  input.readOnly = systemRoot(nodePath(path));
  if (input.readOnly) input.addEventListener('click', () =>
    ctx.notify('고정 페이지라 여기서는 이름을 바꿀 수 없어요. 왼쪽 트리에서 우클릭해 표시 이름을 바꾸세요.'), { signal: abort.signal });
  shell.querySelector('[data-expand-issue]')?.addEventListener('click', () => showIssuePage(ctx, issue, false, host.ownerDocument), { signal: abort.signal });
  const quick = !!note && titleFirst.get(shell.ownerDocument) === ref;
  if (quick) titleFirst.delete(shell.ownerDocument);
  let titleDraft = note && !input.readOnly ? fieldDraft(shell.ownerDocument,ctx,path,ref,'noteTitle',record.title) : undefined;
  if (titleDraft) {
    abort.signal.addEventListener('abort',() => titleDraft?.retire());
    input.addEventListener('input',() => titleDraft?.update(input.value),{signal:abort.signal});
    if (titleDraft.prior && titleDraft.prior.text !== record.title) {
      input.value = titleDraft.prior.text;
      ctx.notify('저장하지 못한 제목을 불러왔어요. 확인한 뒤 Enter를 누르세요.');
    }
  }
  input.disabled = !quick;
  if (quick && !titleDraft?.prior) {
    input.placeholder = record.title;
    input.value = '';
    if (!titleWaiting(shell.ownerDocument)) input.focus({preventScroll:true});
    input.addEventListener('blur',() => { if (!input.value) input.value = savedTitle; },{signal:abort.signal});
  }
  let cleanup = () => {};
  const flush = () => note ? flushColumnEditor(editor) : flushEditor(editor);
  async function mount(current:string) {
    if (!note) return mountEditor(editor, ctx, current);
    const close = await mountColumnEditor(editor, ctx, current, ref);
    // The editor replaces everything in its host.
    if (!abort.signal.aborted) { editor.append(mentions!.root); mentions!.refresh(); }
    return close;
  }
  let enterBody = false;
  let mounting: Promise<() => void>;
  input.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter') {
      // Keep the typed name open so one wrong character does not cost the whole name.
      const title = input.value.trim();
      if (note && title && title !== savedTitle) {
        try { pageName(title); }
        catch (error) { event.preventDefault(); ctx.notify((error as Error).message); return; }
      }
      if (note && (quick || titleDraft?.prior)) {
        event.preventDefault();
        event.stopPropagation();
        if (!title || title === savedTitle) {
          input.value = savedTitle;
          titleDraft?.update();
          if (ready) focusStart(editor);
          else void mounting.then(() => { if (shell.isConnected && input === shell.ownerDocument.activeElement) focusStart(editor); });
          return;
        }
        enterBody = true;
        input.dispatchEvent(new Event('change'));
      } else input.blur();
    }
    if (event.key === 'Escape') { titleDraft?.update(); input.value = savedTitle; input.blur(); }
  }, { signal: abort.signal });
  let savedTitle = record.title;
  let savedPath = path;
  if (note) mountNoteIssue(ctx,shell.querySelector<HTMLElement>('.mi-note-issue')!,note.id,() => savedPath,abort.signal);
  const mentions = note && mountMentions(ctx, host.ownerDocument, note.id, () => savedPath);
  const meta = shell.querySelector<HTMLElement>('[data-note-meta]')!;
  const status = host.ownerDocument.querySelector('.mi-status');
  const modified = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric' });
  const updateMeta = () => {
    const data = ctx.data as typeof ctx.data & { modifiedAt?(path: string): number | undefined };
    const time = data.modifiedAt?.(savedPath);
    const saving = status?.querySelector('.dot + span')?.textContent;
    meta.textContent = [time !== undefined && Number.isFinite(time) ? modified.format(time) + ' 수정' : '', saving].filter(Boolean).join(' · ');
    meta.title = '볼트 저장 상태';
  };
  input.addEventListener('change', async () => {
    if (input.disabled) return;
    const value = input.value.trim();
    if (!value || value === savedTitle) { titleDraft?.update(); input.value = savedTitle; return; }
    const bodyRequested = enterBody;
    enterBody = false;
    input.disabled = true;
    const buffer = bodyRequested ? bufferFirstInput(input,message=>ctx.notify(message),
      fieldDraft(shell.ownerDocument,ctx,savedPath,ref,'newNoteBody',''),(path,text)=>putFirstBody(ctx,path,text,ref)) : undefined;
    editor.inert = true;
    try {
      if (note) pageName(value);
      if (!ready) await mounting;
      if (!await flush()) throw new Error('편집 내용을 저장한 뒤 제목을 바꾸세요.');
      if (issue) {
        const edit = new IssueEdit(ctx,{...issue,title:savedTitle});
        if (!await edit.save({title:value},(mine,outside)=>chooseIssueValue(host,mine,outside))) {
          input.value = savedTitle = ctx.data.issues.get(issue.id)?.title ?? savedTitle;
          return;
        }
      }
      else {
        const source = nodePath(savedPath);
        const destination = await renameEntry(ctx, source, value, ref);
        savedPath = source === savedPath ? destination : folderBody(destination);
        titleDraft?.drop();
        buffer?.open(savedPath);
        // A file move can mount the replacement leaf before the rename promise resolves.
        if (abort.signal.aborted || !shell.isConnected) {
          const next = shell.ownerDocument.querySelector<HTMLElement>('.mi-note[data-note-id="' + CSS.escape(ref) + '"] [data-editor-host]');
          if (buffer && next) readyForFirstInput(next,savedPath);
          // Otherwise the replacement will signal readiness after it mounts.
          return;
        }
        titleDraft = fieldDraft(shell.ownerDocument,ctx,savedPath,ref,'noteTitle',value);
        cleanup();
        editor.inert = false;
        const next = await mount(savedPath);
        if (abort.signal.aborted) next(); else cleanup = next;
      }
      savedTitle = value;
      updateMeta();
    } catch (error) {
      buffer?.failed();
      if (!note) input.value = savedTitle;
      else titleDraft?.update(input.value);
      ctx.notify(error instanceof Error ? error.message : '제목을 바꾸지 못했어요. 다시 시도하세요.');
    } finally { input.disabled = false; editor.inert = false; }
  }, { signal: abort.signal });
  shell.querySelector('[data-note-step]')?.addEventListener('click', () => ctx.open('inspector', record.step), { signal: abort.signal });
  mounting = mount(savedPath);
  if (quick) adoptTitle(input);
  cleanup = await mounting;
  ready = true;
  let finding = false;
  for (const event of pending.splice(0)) {
    const doc = shell.ownerDocument;
    const field = doc.activeElement as HTMLInputElement | null;
    if (finding && field?.matches('.mi-find input') && event.key.length===1 && !event.ctrlKey && !event.metaKey) {
      replaceField(field,event.key);
      field.dispatchEvent(new InputEvent('input',{bubbles:true}));
      continue;
    }
    // The row that opened this note may still hold the focus.
    if (doc.activeElement === event.target) pane?.focus({preventScroll:true});
    if (!shell.isConnected || (doc.activeElement!==pane && !(doc.activeElement===doc.body && shell.closest('.workspace-leaf.mod-active')) && !editor.contains(doc.activeElement))) {
      ctx.notify('노트가 열리기 전에 위치가 바뀌었어요. 입력한 글을 확인하세요.');
      break;
    }
    if (isFindKey(event)) finding = findShortcut(doc,event);
    else resumeNote(editor,savedPath,event);
  }
  if (!quick) input.disabled = false;
  if (note && pane) {
    const give = givenCaret(shell,abort.signal);
    // Escape leaves the text on purpose, and a press on the page is already looking for its own place.
    // The editor also parks the focus on the page while it rebuilds, so only a focus from elsewhere counts as coming back.
    let away = false, pressed = false, inside = false;
    const enter = () => {
      if (away || pressed || editor.inert || !shell.isConnected || !shell.getClientRects().length || shell.ownerDocument.activeElement !== pane ||
          shell.querySelector('[data-editor=raw][aria-pressed=true]') || shell.ownerDocument.querySelector(keyBlocker)) return;
      const scroll = shell.querySelector<HTMLElement>('.pscroll')!;
      const {scrollTop,scrollLeft} = scroll;
      if (!resumeNote(editor,savedPath) || !editor.contains(shell.ownerDocument.activeElement)) return;
      // Opening a note shows where it was being read, not where its caret is.
      scroll.scrollTop = scrollTop;
      scroll.scrollLeft = scrollLeft;
      give();
      // An editor that begins beside a table or picture shows its caret a frame later.
      shell.ownerDocument.defaultView!.requestAnimationFrame(() => {
        if (!('givenCaret' in shell.dataset)) return;
        scroll.scrollTop = scrollTop;
        scroll.scrollLeft = scrollLeft;
      });
    };
    const win = shell.ownerDocument.defaultView!;
    win.addEventListener('keydown',event => {
      if (!editor.contains(event.target as Node)) return;
      if (event.key === 'Escape') away = true;
      // Paging reads on from what is on screen, not from a caret nobody placed.
      if (!['PageUp','PageDown'].includes(event.key) || !('givenCaret' in shell.dataset) || event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return;
      event.preventDefault();
      event.stopPropagation();
      const scroll = shell.querySelector<HTMLElement>('.pscroll')!;
      scroll.scrollBy({top:(event.key === 'PageDown' ? .9 : -.9) * scroll.clientHeight});
    },{capture:true,signal:abort.signal});
    pane.addEventListener('pointerdown',() => { pressed = true; win.setTimeout(() => { pressed = false; },0); },{capture:true,signal:abort.signal});
    pane.addEventListener('click',() => { away = pressed = false; enter(); },{signal:abort.signal});
    win.addEventListener('blur',event => { if (event.target === win) inside = false; },{signal:abort.signal});
    win.addEventListener('focusin',event => {
      const target = event.target as Node;
      if (target === pane) { if (!inside) enter(); }
      else if (!(inside = pane.contains(target))) away = false;
    },{capture:true,signal:abort.signal});
    enter();
  }
  const observer = new MutationObserver(updateMeta);
  if (status) observer.observe(status, { childList: true });
  const follow = (changed:string) => {
    const current = note && ctx.data.notes.get(ref);
    if (current && current.path !== savedPath && !input.disabled) {
      savedPath = current.path;
      shell.querySelector('.crumb')!.innerHTML = breadcrumb(savedPath);
      if (input.value === savedTitle && input.ownerDocument.activeElement !== input)
        input.value = savedTitle = current.title;
      input.readOnly = systemRoot(nodePath(savedPath));
    }
    if (changed === savedPath && meta.isConnected) updateMeta();
  };
  const unsubscribe = ctx.data.subscribe(follow);
  follow('');
  updateMeta();
  const unwatch = note && watchNote(ctx.data, {path:()=>ctx.data.notes.get(ref)?.path ?? savedPath, flush:()=>flush()});
  return () => { unsubscribe(); observer.disconnect(); unwatch?.(); mentions?.close(); abort.abort(); cleanup(); };
};

function availableGroups() {
  const supported = noteIconGroups.map(({group, items}) => ({group, items: items.filter(item => hasShape(item.shape))}));
  const spare = supported.pop()!.items;
  for (const {items} of supported) items.push(...spare.splice(0, 8 - items.length));
  return supported;
}

export function openNoteIconPicker(ctx: Context, noteId: string, anchor: HTMLElement): void {
  const {data} = ctx;
  const note = data.notes.get(noteId);
  const root = anchor.closest<HTMLElement>('.mi-root');
  if (!note || !root || !anchor.isConnected) return;
  const doc = anchor.ownerDocument;
  const win = doc.defaultView!;
  const key = noteIconKey(noteId);
  const satKey = saturationKey(noteId);
  let original = data.state<unknown>(key, null);
  let originalSaturation = data.state<unknown>(satKey, null);
  let choice = ownNoteIcon(data,noteId);
  let picked = false;
  let staged = false;
  const inherited = ancestorColor(data,note.path);
  const fallback = note.page === 'html' ? 'code' : note.page === 'table' ? 'table' : 'file';
  const dialog = doc.createElement('div');
  dialog.className = 'mi-icon-picker';
  dialog.popover = 'auto';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-label', '노트 아이콘 변경');
  dialog.innerHTML = '<label class="mi-icon-search">' + icon('search') +
    '<input type="search" aria-label="아이콘 검색" placeholder="아이콘 검색" autocomplete="off"></label>' +
    '<div data-shapes></div><div class="mi-icon-colors" role="group" aria-label="아이콘 색">' +
    Object.entries(noteIconColors).map(([color, label]) =>
      '<button type="button" data-color="' + color + '" aria-label="' + label + '" title="' + label +
      '" style="--mi-swatch:var(--mi-note-icon-' + color + ')">' + icon('ok','xs') + '</button>').join('') +
    '</div><div class="mi-icon-saturation"><label>채도<input class="slider" type="range" min="0" max="' + maxSaturation +
    '" step="1" aria-label="채도"></label><span data-value aria-hidden="true"></span><button type="button" class="btn ghost" data-default>기본</button></div>' +
    '<div class="mi-icon-save-hint">놓으면 아이콘과 하위 노트 색이 저장돼요.</div>' +
    '<div data-preview aria-label="미리보기"><span aria-hidden="true"></span><strong>' + escapeHtml(note.title) +
    '</strong></div><div role="alert" hidden></div><div class="mi-icon-actions">' +
    '<button type="button" class="btn ghost" data-reset>기본값</button><span class="sp"></span>' +
    '<button type="button" class="btn" data-cancel>취소</button><button type="button" class="btn pri" data-apply>적용</button></div>';
  root.append(dialog);
  const input = dialog.querySelector('input')!;
  const slider = dialog.querySelector<HTMLInputElement>('input[type=range]')!;
  const output = dialog.querySelector('[data-value]')!;
  const shapes = dialog.querySelector<HTMLElement>('[data-shapes]')!;
  const preview = dialog.querySelector<HTMLElement>('[data-preview] span')!;
  const alert = dialog.querySelector<HTMLElement>('[role=alert]')!;
  const groups = availableGroups();
  const normalize = (s: string) => s.replace(/\s/g, '').toLowerCase();
  const buttons = (selector: string) => [...dialog.querySelectorAll<HTMLButtonElement>(selector)];
  const effective = () => choice ?? (inherited ? {shape:MI_ICONS[fallback],...inherited} : null);
  const rowSelector = '.tr [data-note-icon="' + CSS.escape(noteId) + '"]';
  function paintRow(icon:NoteIcon|null) {
    for (const el of doc.querySelectorAll<HTMLElement>(rowSelector)) paintNoteIcon(el,icon,fallback);
  }
  function showValue(value:number) {
    output.textContent = value + '%';
    slider.setAttribute('aria-valuetext',output.textContent);
  }
  function select() {
    for (const button of buttons('button[data-shape], button[data-color]')) {
      const selected = button.dataset.shape ? button.dataset.shape === choice?.shape : button.dataset.color === choice?.color;
      button.setAttribute('aria-pressed', String(selected));
    }
    const current = effective();
    slider.valueAsNumber = current?.saturation ?? 100;
    showValue(slider.valueAsNumber);
    paintNoteIcon(preview, current, fallback);
  }
  function filter() {
    const query = normalize(input.value);
    shapes.innerHTML = groups.map(({group, items}) => {
      const matches = items.filter(({shape,label}) => normalize(group + label + shape).includes(query));
      if (!matches.length) return '';
      return '<div class="mi-icon-group" role="group" aria-label="' + group + '"><b>' + group + '</b>' +
        matches.map(({shape,label}) => '<button class="ib" type="button" data-shape="' + shape +
          '" aria-label="' + label + '" title="' + label + ' · ' + shape + '"><span></span>' + icon('ok','xs') + '</button>').join('') + '</div>';
    }).join('') || '<div role="status">일치하는 아이콘이 없어요. 검색어를 줄여 보세요.</div>';
    for (const button of buttons('button[data-shape]')) {
      setIcon(button.firstElementChild as HTMLElement, 'lucide-' + button.dataset.shape);
    }
    drawIcons(shapes);
    select();
  }
  function close() {
    dialog.hidePopover();
    anchor.focus({preventScroll:true});
  }
  // A second key release can arrive before the first disk write finishes.
  let pending = Promise.resolve();
  let failed = false;
  function save(automatic=false) {
    const next = choice, cascade = picked;
    if (!automatic) dialog.inert = true;
    failed = false;
    alert.hidden = true;
    pending = pending.then(async () => {
      if (failed) { dialog.inert = false; return; }
      await persist(next,cascade,automatic);
    });
  }
  async function persist(next:NoteIcon|null, cascade:boolean, automatic:boolean) {
    try {
      const replaced = await setBranchColor(data,noteId,next,original,originalSaturation,cascade);
      original = data.state(key,null);
      originalSaturation = data.state(satKey,null);
      const undo = (replaced || automatic) && data.captureUndo?.();
      if (undo) undoToast(ctx, replaced ? '하위 노트 ' + replaced + '개의 색도 바꿨어요.' : '채도를 저장했어요.', undo.run);
    } catch (error) {
      failed = true;
      try { await data.reviewNoteIcons?.(); }
      catch (readError) {
        console.warn('MI Planner could not reload note icons.',noteId,readError instanceof Error ? readError.name : 'unknown');
      }
      ctx.action('note-icon-changed', noteId);
      paintRow(noteIcon(data,noteId));
      if (automatic) {
        draft = null;
        choice = ownNoteIcon(data,noteId);
        picked = false;
        select();
      }
      dialog.inert = false;
      alert.hidden = false;
      alert.textContent = error instanceof Error && /[가-힣]/.test(error.message) ? error.message :
        error instanceof SyntaxError ? '보기 설정 파일이 손상됐어요. 원본을 확인한 뒤 다시 시도하세요.' :
          '아이콘을 저장하지 못했어요. 볼트 쓰기 권한을 확인하고 다시 시도하세요.';
      console.warn('MI Planner could not save a note icon.', noteId, error instanceof Error ? error.name : 'unknown');
      if (dialog.matches(':popover-open')) (automatic ? slider : input).focus();
      else ctx.notify(alert.textContent);
      return;
    }
    if (!automatic && dialog.matches(':popover-open')) close();
    ctx.action('note-icon-changed', noteId);
    if (draft) paintRow(draft);
  }
  bindTopLayerMotion(dialog);
  let draft:NoteIcon|null = null;
  let adjustingKey = false;
  function previewSaturation() {
    const saturation = slider.valueAsNumber;
    draft = {...(effective() ?? {shape:MI_ICONS[fallback],color:'blue'}),saturation};
    showValue(saturation);
    paintNoteIcon(preview,draft,fallback);
    paintRow(draft);
  }
  function finishSaturation() {
    adjustingKey = false;
    if (!draft || !dialog.matches(':popover-open')) return;
    const next = draft;
    draft = null;
    if (next.saturation === (effective()?.saturation ?? 100)) {
      paintRow(noteIcon(data,noteId));
      select();
      return;
    }
    choice = next;
    picked = true;
    select();
    save(true);
    staged = false;
    picked = false;
  }
  function cancelPreview() {
    adjustingKey = false;
    if (!draft) return;
    draft = null;
    paintRow(noteIcon(data,noteId));
    select();
  }
  slider.addEventListener('input',previewSaturation);
  slider.addEventListener('change',()=>{ if (!adjustingKey) finishSaturation(); });
  slider.addEventListener('keydown',event=>{
    if (!event.isComposing && event.keyCode !== 229 && /^(Arrow|Page|Home|End)/.test(event.key)) adjustingKey = true;
  });
  slider.addEventListener('keyup',()=>{ if (adjustingKey) finishSaturation(); });
  slider.addEventListener('blur',()=>{ if (adjustingKey) finishSaturation(); });
  slider.addEventListener('pointercancel',cancelPreview);
  dialog.addEventListener('beforetoggle',event=>{ if (event.newState === 'closed') cancelPreview(); });
  input.addEventListener('input', filter);
  dialog.addEventListener('click', event => {
    const button = (event.target as Element).closest('button');
    if (!button) return;
    const d = button.dataset;
    if (d.cancel !== undefined) return close();
    if (d.apply !== undefined) {
      if (staged) save();
      else close();
      return;
    }
    if (d.default !== undefined) {
      slider.valueAsNumber = 100;
      previewSaturation();
      finishSaturation();
      return;
    }
    staged = true;
    if (d.reset !== undefined) { choice = null; picked = false; }
    if (d.shape) choice = {...(effective() ?? {color:'blue'}),shape:d.shape};
    if (d.color) { choice = {...effective(),shape:choice?.shape ?? MI_ICONS[fallback], color:d.color as NoteIcon['color']}; picked = true; }
    select();
  });
  dialog.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) return;
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); close(); return; }
    if (event.key === 'Tab') {
      const controls = [...dialog.querySelectorAll<HTMLElement>('input,button:enabled')];
      const index = controls.indexOf(doc.activeElement as HTMLElement);
      event.preventDefault();
      controls[(index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length].focus();
      return;
    }
    const target = event.target as HTMLElement;
    const colors = target.hasAttribute('data-color');
    const list = buttons(colors ? 'button[data-color]' : 'button[data-shape]');
    const i = list.indexOf(target as HTMLButtonElement);
    const step = colors ? 12 : 8;
    const delta = {ArrowDown:step, ArrowUp:-step, ArrowLeft:-1, ArrowRight:1}[event.key];
    if (!delta || (i < 0 && !(target === input && event.key === 'ArrowDown'))) return;
    event.preventDefault();
    const next = i < 0 ? 0 : i + delta;
    if (next < 0 && !colors) input.focus();
    else list[(next + list.length) % list.length]?.focus();
  });
  drawIcons(dialog);
  filter();
  doc.querySelector('.mi-icon-picker.mi-closing')?.remove();
  dialog.showPopover();
  const rect = anchor.getBoundingClientRect();
  dialog.style.left = Math.max(0, Math.min(rect.left, win.innerWidth - dialog.offsetWidth)) + 'px';
  dialog.style.top = Math.max(0, Math.min(rect.bottom, win.innerHeight - dialog.offsetHeight)) + 'px';
  input.focus();
}
