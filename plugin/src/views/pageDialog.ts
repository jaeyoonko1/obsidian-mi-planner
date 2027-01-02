import { createIssuePage, quickFields } from '../actions';
import { taskPreview } from '../core/journal/promote';
import { fieldDraft } from '../data/plans';
import { putFirstBody } from '../editor/newNoteRecovery';
import { bufferFirstInput, focusStart } from '../editor/newNoteFocus';
import type { Context, Issue, Note, RecordFields } from '../contract';
import { addDays } from '../core/dates';
import { nextIssueId } from '../data/stateFiles';
import { assertMove, dirname, logicalPath, nodePath, notesRoot, noteTree, treePath } from '../core/noteTree';
import { DEFINITIONS_PATH, fieldList, type Definitions } from '../core/structure/definitions';
import { ancestors, buildTree } from '../core/structure/tree';
import { ensureFolderNote, expanded, moveEntry } from '../data/folderNotes';
import { issueNotes } from '../data/noteIssue';
import { serializeExcelTable } from '../editor/excel/bridge.js';
import { esc } from '../util/dom';
import { getStepIndex } from './palette';
import { pageFolder, pageName, placement, previewFolders, systemRoot } from './pageModel';
import { showDialog } from './structure';

// MI_Planner f04aa8c web/js/pagedialog.js:16–261 and main.js:396–433.
function findPageHost(doc = document) {
  return doc.activeElement?.closest<HTMLElement>('.mi-root:not(.mi-status)') ||
    [...doc.querySelectorAll<HTMLElement>('.mi-host-content > .mi-root')].find(root => root.getClientRects().length);
}

export function pageHost(doc = document): HTMLElement {
  const root = findPageHost(doc);
  if (!root) throw Error('MI 화면에서 다시 시도하세요.');
  return root;
}

export async function pageNodes(ctx: Context) {
  return noteTree(ctx.data.notes.values(), JSON.parse(await ctx.data.read(treePath) ?? '{}'), ctx.data.tree);
}

export function pageError(ctx: Context, error: unknown) {
  console.error('MI Planner page operation failed.', error);
  ctx.notify(error instanceof Error ? error.message : '페이지를 변경하지 못했어요. 위치와 이름을 확인하세요.');
}

const choice = (name: string, value: string, label: string, selected = false) =>
  '<button type="button" class="chip" data-choice="' + esc(name) + '" value="' + esc(value) +
  '" aria-pressed="' + selected + '">' + esc(label) + '</button>';
const group = (label: string, body: string) => '<div class="mrow"><span>' + esc(label) +
  '</span><div class="page-options" role="group" aria-label="' + esc(label) + '">' + body + '</div></div>';

function tableBody() {
  const table = serializeExcelTable({ version: 1, id: crypto.randomUUID(), columns: ['c1','c2','c3'],
    rows: Array.from({ length: 4 }, (_, index) => ({ id: 'r' + (index + 1), cells: index ? [null, null, null] :
      ['열 1','열 2','열 3'].map(displayText => ({displayText, value: null})) })) }, '\n');
  if (!table) throw Error('표를 만들지 못했어요. 다시 시도하세요.');
  return table + '\n';
}

export async function focusCreatedNote(origin:HTMLElement,ctx:Context,id:string) {
  const doc = origin.ownerDocument;
  await ctx.open('note',id);
  // The leaf can be active before the async column editor is mounted.
  for (let frame=0;frame<180;frame++) {
    await new Promise(resolve=>doc.defaultView!.requestAnimationFrame(resolve));
    const shell = doc.querySelector<HTMLElement>('.mi-note[data-note-id="'+CSS.escape(id)+'"]');
    if (!shell || !shell.getClientRects().length) continue;
    if (doc.querySelector('dialog:modal,.modal-container')) continue;
    if (ctx.activeHtml && !ctx.activeHtml(shell)) return;
    const editor = shell.querySelector<HTMLElement>('.le[contenteditable=true]');
    if (!editor) continue;
    if (editor.contains(doc.activeElement)) return;
    if (focusStart(editor)) return;
    const line = editor.querySelector('.le-t');
    if (!line) {
      const start = editor.querySelector<HTMLButtonElement>('[data-editor=first]');
      if (!start) continue;
      start.click();
      return;
    }
    editor.focus({preventScroll:true});
    doc.getSelection()?.collapse(line,0);
    return;
  }
}

export function showNewPage(ctx: Context, folder = '', doc = document): void {
  void openSheet(ctx, { folder },doc).catch(error => pageError(ctx, error));
}

export function showOtherPage(ctx: Context, doc: Document): void {
  void openSheet(ctx,{other:true},doc).catch(error => pageError(ctx,error));
}

export function showPresentationPage(ctx: Context, template?: {path:string; basename:string}): boolean {
  if (!findPageHost()) return false;
  void openSheet(ctx, { ppt:true, template }).catch(error => pageError(ctx,error));
  return true;
}

export function chooseIssueNote(ctx: Context, issue: Issue, doc: Document): boolean {
  const notes = issueNotes(ctx.data,issue.id);
  if (notes.length < 2) return false;
  const rows = notes.map(note => '<button type="submit" value="' + esc(note.id) + '">' +
    esc(note.title) + '<span class="meta">' + esc(note.path) + '</span></button>').join('');
  const dialog = showDialog(pageHost(doc),'어느 노트를 열까요?','<div class="page-folders">' + rows + '</div>',
    async (_,button) => {
      const id = button?.getAttribute('value');
      if (!id || !issueNotes(ctx.data,issue.id).some(note => note.id === id)) throw Error('연결이 바뀌었어요. 다시 선택하세요.');
      await ctx.open('note',id);
    });
  dialog.querySelector('.mf [type=submit]')!.remove();
  dialog.querySelector<HTMLButtonElement>('.page-folders button')!.focus();
  return true;
}

export function showIssuePage(ctx: Context, issue?: Issue, relocate = false, doc = document, note?: Note): void {
  const notes = issue ? issueNotes(ctx.data,issue.id) : [];
  if (issue && !relocate && notes.length > 1) { chooseIssueNote(ctx,issue,doc); return; }
  const existing = relocate && note ? note : notes[0];
  if (relocate && !note && notes.length > 1) { ctx.notify('옮길 노트를 다시 선택하세요.'); return; }
  if (existing && !relocate) { ctx.open('note', existing.id); return; }
  void openSheet(ctx, { issue, existing, task: true },doc).catch(error => pageError(ctx, error));
}

interface Options { other?: boolean; issue?: Issue; existing?: Note; task?: boolean; folder?: string;
  ppt?: boolean; template?: {path:string; basename:string} }

async function openSheet(ctx: Context, { issue, existing, task, folder = '', ppt, template, other }: Options, doc = document) {
  const { data, today } = ctx;
  if (folder && !folder.startsWith(notesRoot + '/')) throw Error('노트 트리에서 상위 페이지를 선택하세요.');
  const host = pageHost(doc);
  const create = task && !issue;
  const active = doc.querySelector<HTMLDialogElement>('dialog.mi-page-dialog[open]');
  if (active) {
    (active.querySelector<HTMLElement>('[name=title]') ?? active).focus();
    return;
  }
  const initial = template?.basename ?? existing?.title ?? issue?.title.replace(/[<>:"/\\|?*#^[\]\x00-\x1f]/g, '_').replace(/[. ]+$/, '') ?? '';
  const titleLabel = create ? '이슈 제목' : '페이지 제목';
  const title = '<label class="mi-dialog-label">' + titleLabel + '<input name="title" required aria-label="' + titleLabel +
    '" value="' + esc(initial) + '"' + (existing ? ' readonly' : '') + '></label>';
  // Alt+N must own the very next keystroke, even while the vault tree is loading.
  const pending = create ? showDialog(host,'이슈와 노트 만들기',title,submit,'이슈와 노트 만들기') : undefined;
  if (pending) {
    pending.classList.add('mi-page-dialog');
    pending.querySelector<HTMLButtonElement>('[type=submit]')!.disabled = true;
    pending.querySelector<HTMLInputElement>('[name=title]')!.focus();
  }
  const [nodes, definitions, ids, steps] = await Promise.all([
    pageNodes(ctx), data.read(DEFINITIONS_PATH), create ? data.read('MI/.mi/ids.json') : null,
    issue?.step ? getStepIndex(data) : [],
  ]);
  // Two requests may have been waiting for the same tree read.
  if (!host.isConnected || (pending ? !pending.open : doc.querySelector('dialog.mi-page-dialog[open]'))) return;
  const config: Definitions = JSON.parse(definitions ?? '{}');
  const automatic = new Set(data.state<string[]>('autoPageFolders', []));
  const draftId = create ? (await nextIssueId(data, JSON.parse(ids ?? '{}').T ?? 0)).id : '';
  const type = issue && ancestors(buildTree(data.issues.values()), issue.id).find(parent => parent.level === 'type')?.title;
  const plan = data.plans.get(steps.find(item => item.step === issue?.step)?.plan ?? '');
  const fields = create ? fieldList(config.fields).filter(f => f.options?.length) : [];
  const props: RecordFields = {};
  const defaults = data.state('quickAddRemember', true) ? data.state<RecordFields>('quickAddDefaults', {}) : {};
  const state: Record<string, string> = { kind: ppt ? 'ppt' : other ? 'html' : 'note', mode: folder ? 'folder' : 'auto', planned: today };
  const heading = existing ? '페이지 위치 변경' : create ? '이슈와 노트 만들기' : issue ? '페이지로 확장' :
    folder ? '하위 페이지 추가' : '새 페이지';
  const apply = existing ? '여기로 이동' : create ? '이슈와 노트 만들기' : issue ? '페이지 만들기' : '만들기';
  const kinds = group('종류', (other ? '' : choice('kind','note','노트',!ppt)) + choice('kind','html','HTML',!!other) +
    choice('kind','table','표') + (ctx.office && ctx.officeEnabled !== false && !task ? choice('kind','ppt','PPT',!!ppt) : ''));
  const values = group('할 날', choice('planned','','없음') + choice('planned',today,'오늘',true) +
    choice('planned',addDays(today,1),'내일')) + fields.map(field => {
      const value = defaults[field.key] ?? (field.key === 'f_product' ? defaults.product : undefined);
      const selected = field.options!.filter(option => Array.isArray(value) ? value.includes(option) : option === value);
      if (selected.length) props[field.key] = field.list ? selected : selected[0];
      return group(field.name, (field.list ? '' : choice(field.key,'','없음',!selected.length)) +
        field.options!.map(option => choice(field.key,option,option,selected.includes(option))).join(''));
    }).join('');
  const modes = group('페이지 위치', choice('mode','auto','규칙에 따라 자동',!folder) +
    choice('mode','journal','일지 아래') + choice('mode','folder','폴더 지정',!!folder));
  const folders = '<div data-folders><label class="mi-dialog-label">폴더 경로<input name="folder" aria-label="폴더 경로" value="' +
    esc(logicalPath(folder)) + '" placeholder="없는 폴더는 새로 만들어요"></label><div class="page-folders" role="group" aria-label="폴더 고르기"></div></div>';
  const taskAction = !task && !folder ? '<button type="button" class="btn ghost" data-new-task>이슈와 노트 만들기 <kbd>Alt+N</kbd></button>' : '';
  const body = (create ? '<div class="meta" role="status" data-quick-preview></div>' + values : '') + (!existing && !task ? kinds : '') +
    modes + folders + '<div class="page-preview" aria-live="polite"></div>' +
    (existing ? '<p class="meta">지금 위치 · ' + esc(existing.path) + '</p>' :
      '<p class="meta">분류를 바꿔도 페이지는 자동으로 이동하지 않아요. 위치 변경으로 옮기세요.</p>') + taskAction;
  const dialog = pending ?? showDialog(host, heading, title + body, submit, apply);
  if (pending) pending.querySelector('.mi-dialog-label')!.insertAdjacentHTML('afterend',body);
  dialog.classList.add('mi-page-dialog');
  dialog.querySelector('[data-new-task]')?.addEventListener('click', () => {
    dialog.close();
    showIssuePage(ctx,undefined,false,doc);
  });
  const input = dialog.querySelector<HTMLInputElement>('[name=title]')!;
  const path = dialog.querySelector<HTMLInputElement>('[name=folder]')!;
  const list = dialog.querySelector<HTMLElement>('.page-folders')!;
  const picker = dialog.querySelector<HTMLElement>('[data-folders]')!;
  const preview = dialog.querySelector<HTMLElement>('.page-preview')!;
  const ok = dialog.querySelector<HTMLButtonElement>('[type=submit]')!;
  let submitting = false;
  let selectedPath = folder;
  // The shared dialog treats a disabled submit button as an in-flight write.
  // An incomplete preview must still allow Cancel and Escape.
  dialog.addEventListener('cancel', () => { if (!submitting && ok.disabled) dialog.close(); });
  dialog.addEventListener('click', event => {
    if (!submitting && ok.disabled && (event.target as Element).closest('[data-close]')) dialog.close();
  });
  function draft(): Partial<Issue> {
    if (issue) return issue;
    const quick = create ? quickFields(ctx,input.value) : {title:input.value.trim()};
    return { id:draftId, ...quick, planned:state.planned, fields:{...props,...quick.fields} };
  }
  function destination() {
    const target = placement(state.mode, path.value, today, draft(), config, type, plan);
    if (existing && dirname(nodePath(existing.path)) !== target.folder) {
      assertMove(nodePath(existing.path), target.folder);
      if (existing.path === target.folder + '.md') throw Error('자기 자신을 상위로 지정할 수 없어요.');
    }
    return target;
  }
  function refresh() {
    picker.hidden = state.mode !== 'folder';
    ok.disabled = true;
    try {
      if (create) dialog.querySelector('[data-quick-preview]')!.textContent = taskPreview(input.value,today);
      const target = destination();
      const title = create ? draft().title ?? '' : input.value.trim();
      const name = title ? pageName(title) : '제목';
      const missing = previewFolders(target.folder, nodes);
      const next = target.folder + '/' + (existing && existing.path !== nodePath(existing.path) ? name + '/' : '') + name + (state.kind === 'ppt' ? '.pptx' : '.md');
      preview.innerHTML = '<span class="meta">' + target.by + '</span><strong>' + esc(next) + '</strong>' +
        (missing.length ? '<span>새 폴더 ' + missing.length + '개 · ' + esc(missing.join(' › ')) + '</span>' : '');
      ok.disabled = submitting || !title;
    } catch (error) {
      preview.textContent = error instanceof Error ? error.message : '폴더 경로를 확인하세요.';
    }
  }
  function renderFolders() {
    const items: string[] = [];
    function visit(parent: string) {
      for (const child of nodes.get(parent)?.children ?? []) {
        if (child.file === child.path) continue;
        if (existing && child.path === nodePath(existing.path)) continue;
        const depth = child.path.split('/').length - 3;
        items.push('<button type="button" data-folder="' + esc(child.path) + '" aria-pressed="' +
          (child.path === selectedPath) + '" style="--mi-depth:' + depth + '" title="' + esc(logicalPath(child.path)) +
          '">' + esc(child.name) + (automatic.has(child.path) ? '<span class="meta">자동</span>' : '') + '</button>');
        visit(child.path);
      }
    }
    visit(notesRoot);
    list.innerHTML = items.join('') || '<p class="meta">폴더 경로를 입력하면 새로 만들어요.</p>';
  }
  dialog.addEventListener('input', event => {
    if (event.target === path) {
      selectedPath = '';
      list.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');
    }
    refresh();
  });
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      event.preventDefault();
      if (!event.isComposing && event.keyCode !== 229 && !submitting) dialog.close();
      return;
    }
    if (event.key === 'Enter' && (event.isComposing || event.keyCode === 229)) event.preventDefault();
  });
  dialog.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('[data-choice],[data-folder]');
    if (!button || submitting) return;
    const key = button.dataset.choice;
    const field = fields.find(f => f.key === key);
    const multi = field?.list;
    const pressed = button.getAttribute('aria-pressed') === 'true';
    if (!multi) button.parentElement?.querySelectorAll('[aria-pressed=true]').forEach(b => b.setAttribute('aria-pressed','false'));
    button.setAttribute('aria-pressed', String(!multi || !pressed));
    if (key && field) {
      props[key] = multi ? [...button.parentElement!.querySelectorAll<HTMLButtonElement>('[aria-pressed=true]')].map(b => b.value) :
        button.value || null;
    } else if (key) state[key] = button.value;
    else { selectedPath = button.dataset.folder!; path.value = logicalPath(selectedPath); }
    if (key === 'mode' && state.mode === 'folder' && !list.childElementCount) renderFolders();
    refresh();
    if (key === 'mode' && !picker.hidden) path.focus();
  });
  if (folder) renderFolders();
  refresh();
  if (!pending) {
    (existing ? ok : input).focus();
    if (!existing) input.select();
  }

  async function submit() {
    submitting = true;
    let buffer: ReturnType<typeof bufferFirstInput> | undefined;
    try {
      const title = pageName(create ? draft().title ?? '' : input.value);
      const presentation = !task && state.kind === 'ppt';
      if (presentation && (!ctx.office || ctx.officeEnabled === false)) throw Error('프레젠테이션 편집기를 켠 뒤 다시 시도하세요.');
      let target = pageFolder(destination().folder);
      const selected = state.mode === 'folder' && selectedPath ? selectedPath :
        !data.tree?.kind(target) && nodes.has(target + '.md') ? target + '.md' : target;
      if (issue && !data.issues.has(issue.id)) throw Error('이슈가 사라졌어요. 구조에서 다시 확인하세요.');
      const linked = issue ? issueNotes(data,issue.id) : [];
      if (issue && !existing && linked.length) { showIssuePage(ctx,issue,false,doc); return; }
      if (existing && linked.find(n => n.id === existing.id)?.path !== existing.path) throw Error('페이지가 이동하거나 연결이 바뀌었어요. 다시 선택하세요.');
      if (!presentation && !existing && selected === target + '.md' && selected.endsWith('/' + title + '.md')) {
        throw Error('상위 노트와 다른 제목을 입력하세요.');
      }
      if (presentation && data.tree?.kind(target + '/' + title + '.pptx')) throw Error('같은 이름의 PPT가 있어요. 제목을 바꾸세요.');
      if (!presentation && !existing && data.tree?.kind(target + '/' + title + '.md')) throw Error('같은 이름의 노트가 있어요. 제목을 바꾸세요.');
      if (selectedPath && state.mode === 'folder' && nodes.has(selectedPath) && !systemRoot(selectedPath) && !data.tree?.kind(selectedPath)) {
        throw Error('상위 항목을 찾을 수 없어요. 폴더 경로를 다시 확인하세요.');
      }
      const generated: string[] = [];
      if (state.mode === 'auto') {
        for (let dir = target; dir.startsWith(notesRoot + '/') && !data.tree?.kind(dir) && !nodes.has(dir + '.md'); dir = dirname(dir)) {
          generated.push(dir);
        }
      }
      // Closing it later would take the focus out of the syllable being typed.
      if (!existing && state.kind === 'note') {
        dialog.close();
        buffer = bufferFirstInput(input,message=>ctx.notify(message),
          fieldDraft(doc,ctx,target,title,'newNoteBody',''),(path,text)=>putFirstBody(ctx,path,text));
      }
      if (data.tree?.kind(selected) === 'file') target = await ensureFolderNote(ctx, selected);
      let note: Note | undefined;
      if (presentation) {
        await ctx.office!.create(target,title,template?.path);
      } else if (existing) {
        const source = nodePath(existing.path);
        if (dirname(source) !== target) {
          if (target !== notesRoot && !data.tree?.kind(target)) await ensureFolderNote(ctx, target);
          await moveEntry(ctx, source, target, 'in');
        } else ctx.notify('이미 그 위치예요.');
        note = existing;
      } else {
        note = await createIssuePage(ctx, title, target, issue?.id ?? (create ? draft() : ''),
          state.kind === 'html' ? 'html' : undefined, state.kind === 'table' ? tableBody() : '');
      }
      if (buffer && note) {
        if (buffer.open(note.path)) void Promise.resolve(ctx.open('note', note.id)).then(()=>buffer?.settled()).catch(error=>{ buffer?.failed(); pageError(ctx,error); });
      }
      if (generated.length) {
        const folders = new Set([...data.state<string[]>('autoPageFolders',[]), ...generated]);
        await data.remember('autoPageFolders',[...folders]).catch(error => pageError(ctx,error));
      }
      const open = expanded.get(data);
      for (let dir = target; open && dir.startsWith(notesRoot + '/'); dir = dirname(dir)) open.add(dir);
      if (open) await data.remember('navigationOpen', [...open]).catch(error => pageError(ctx, error));
      ctx.refresh();
      if (!note) return;
      if (!buffer) {
        if (existing || note.page === 'html') ctx.open('note',note.id);
        else void focusCreatedNote(host,ctx,note.id).catch(error=>pageError(ctx,error));
      }
      if (!existing) ctx.notify((note.issue ? note.issue + ' · ' : '') + '페이지를 만들었어요.');
    } catch (error) {
      if (buffer) {
        host.append(dialog);
        dialog.showModal();
        buffer.failed();
      }
      throw error;
    } finally { submitting = false; }
  }
}
