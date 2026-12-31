import { canLaunch } from '../core/markdown/fileLink';
import { bindTopLayerMotion, closeWithMotion, openWithMotion } from '../ui/motion';
import { openNoteIconPicker } from './note';
import type { Context } from '../contract';
import { basename, folderBody, logicalPath, notesRoot, type TreeNode } from '../core/noteTree';
import { DEFINITIONS_PATH, type Definitions } from '../core/structure/definitions';
import { ensureFolderNote, moveEntry, newChild, renameEntry, trashEntry } from '../data/folderNotes';
import type { MiIcon } from '../ui/icons';
import { drawIcons, esc, icon } from '../util/dom';
import { pageError, pageHost, pageNodes, showIssuePage, showNewPage } from './pageDialog';
import { openIssuePicker } from './issuePicker';
import { parentId } from '../core/noteIssue';
import { pageFamily, pageName, systemRoot } from './pageModel';
import { offerUndo, showDialog } from './structure';

export { showIssuePage, showNewPage };

// MI_Planner f04aa8c web/js/tree.js:145–232, main.js:99–183.
function editTitle(ctx: Context, row: HTMLElement, path: string) {
  const label = row.querySelector<HTMLElement>('.lb');
  if (!label) return;
  const system = systemRoot(path);
  const note = [...ctx.data.notes.values()].find(item => item.path === path || item.path === folderBody(path));
  const checkTarget = () => {
    if (note && ctx.data.notes.get(note.id)?.path !== note.path ||
        !system && (!ctx.data.tree?.kind(path) || row.dataset.node !== path)) {
      throw Error('페이지가 바뀌었어요. 트리에서 다시 선택하세요.');
    }
  };
  const input = row.ownerDocument.createElement('input');
  input.className = 'mi-page-rename';
  input.setAttribute('aria-label', system ? '표시 이름' : '페이지 이름');
  input.value = label.textContent ?? '';
  const initial = input.value;
  const host = pageHost(row.ownerDocument);
  const rect = label.getBoundingClientRect();
  input.setAttribute('popover','manual');
  input.style.left = rect.left + 'px';
  const bounds = row.getBoundingClientRect();
  input.style.top = bounds.top + 'px';
  input.style.height = bounds.height + 'px';
  input.style.width = Math.max(rect.width, bounds.right - rect.left) + 'px';
  let done = false;
  async function save() {
    const title = input.value.trim();
    if (!title || title === initial) return;
    if (system) {
      const titles = ctx.data.state<Record<string,string>>('pageRootTitles', {});
      await ctx.data.remember('pageRootTitles', { ...titles, [path]: title });
      ctx.refresh();
    } else {
      pageName(title);
      const config: Definitions = JSON.parse(await ctx.data.read(DEFINITIONS_PATH) ?? '{}');
      checkTarget();
      const rules = config.locations?.filter(rule => {
        const rulePath = rule.path.startsWith(notesRoot + '/') ? rule.path : notesRoot + '/' + rule.path;
        return rulePath === path || rulePath.startsWith(path + '/');
      });
      if (rules?.length) {
        showDialog(pageHost(row.ownerDocument), '위치 규칙 확인', '<p>위치 규칙 ' + rules.length +
          '개가 이전 이름을 사용해요. 규칙은 그대로 유지돼요.</p>', async () => {
            checkTarget();
            await renameEntry(ctx, path, title);
          }, '이름 바꾸기');
      } else await renameEntry(ctx, path, title);
    }
  }
  function finish(commit: boolean) {
    if (done) return;
    done = true;
    closeWithMotion(input);
    row.focus({ preventScroll: true });
    if (commit) void save().catch(error => pageError(ctx, error));
  }
  input.addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.isComposing || event.keyCode === 229 || !['Escape','Enter'].includes(event.key)) return;
    event.preventDefault();
    const title = input.value.trim();
    if (event.key === 'Enter' && !system && title && title !== initial) {
      // Keep the typed name open so one wrong character does not cost the whole name.
      try { pageName(title); }
      catch (error) { pageError(ctx, error); return; }
    }
    finish(event.key === 'Enter');
  });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('click', event => event.stopPropagation());
  host.append(input);
  openWithMotion(input);
  input.showPopover();
  input.focus();
  input.select();
}

type Item = { shortcut?: 'F2' | 'Delete'; title: string; glyph: MiIcon; run?: () => unknown; items?: Item[]; disabled?: string; hint?: string };

export function showPageMenu(ctx: Context, path: string, event: MouseEvent | KeyboardEvent, selected?: HTMLElement): void {
  event.preventDefault();
  event.stopPropagation();
  const origin = selected ?? (event.target as Element).closest<HTMLElement>('[data-node],[data-root],[data-date]');
  if (!origin) return;
  // F2 must focus the input before the next key, without waiting for tree.json.
  if ('key' in event && event.key === 'F2' && origin.dataset.node === path &&
      (path.startsWith(notesRoot + '/') || !ctx.data.tree?.duplicates?.has(path))) {
    editTitle(ctx, origin, path);
    return;
  }
  const root = origin.closest<HTMLElement>('.mi-root')!;
  const rect = origin.getBoundingClientRect();
  const attr = origin.dataset.node ? 'node' : origin.dataset.root ? 'root' : 'date';
  const selector = '[data-' + attr + '="' + CSS.escape(path) + '"]';
  // Index updates can repaint the navigator while tree.json loads or the menu is open.
  const current = () => origin.isConnected ? origin : root.querySelector<HTMLElement>(selector);
  async function liveRow() {
    const row = current();
    if (row) return row;
    // A dock refresh replaces #side before the new async tree has been rendered.
    return new Promise<HTMLElement>((resolve, reject) => {
      const observer = new MutationObserver(() => {
        const next = current();
        if (!next) return;
        observer.disconnect();
        clearTimeout(timer);
        resolve(next);
      });
      observer.observe(root, { childList: true, subtree: true });
      const timer = setTimeout(() => {
        observer.disconnect();
        reject(Error('트리가 바뀌었어요. 페이지를 다시 선택하세요.'));
      }, 1500);
    });
  }
  void pageNodes(ctx).then(async nodes => {
    const row = await liveRow();
    const doc = row.ownerDocument;
    const win = doc.defaultView!;
    const journal = row.dataset.date;
    const system = systemRoot(path);
    if (journal) path = notesRoot + '/일지/' + journal.slice(0, 4) + '/' + journal.slice(0, 7) + '/' + journal;
    if (!nodes.has(path) && system) {
      const placeholder: TreeNode = { path, name: basename(path), children: [], order: 0 };
      nodes.set(path, placeholder);
      nodes.get(notesRoot)!.children.unshift(placeholder);
    }
    const detached = !path.startsWith(notesRoot+'/') && ctx.data.tree?.duplicates?.has(path);
    const family = journal || detached ? undefined : pageFamily(nodes, path);
    const note = family?.node.note;
    const file = family?.node.file;
    const leaf = file === path;
    const toggle = async () => (await liveRow()).querySelector<HTMLElement>('.tw')?.click();
    const opened = row.getAttribute('aria-expanded') === 'true';
    const moves: Item[] = family ? [
      { title: '위로', glyph: 'move', disabled: !family.prev ? '맨 위예요.' : '',
        run: () => moveEntry(ctx, path, family.prev.path, 'b') },
      { title: '아래로', glyph: 'move', disabled: !family.next ? '맨 아래예요.' : '',
        run: () => moveEntry(ctx, path, family.next.path, 'a') },
    ] : [];
    if (family && (!family.root || leaf)) moves.push(
      { title: '한 단계 바깥으로', glyph: 'back', disabled: family.outdent ? '' : '상위 트리 안에서만 옮겨요.',
        run: () => moveEntry(ctx, path, family.parent.path, 'a') },
      { title: '앞 페이지 안으로', glyph: 'sub', disabled: !family.prev ? '앞에 페이지가 없어요.' : family.prev.file === family.prev.path ? '파일에는 하위 페이지를 넣을 수 없어요.' : '',
        run: () => moveEntry(ctx, path, family.prev.path, 'in') });
    const items: Item[] = [
      { title: '열기', glyph: 'file', hint: 'Enter', run: async () => (await liveRow()).click() },
    ];
    const html = note?.page==='html' ? note.path : file && /\.html?$/i.test(file) ? file : undefined;
    const historyPath = journal ? ctx.data.journals.get(journal) : note?.path ?? (file?.endsWith('.md') ? file : undefined);
    if (historyPath) items.push({title:'이전 글 보기',glyph:'undo',run:()=>ctx.action('history',historyPath)});
    if (html) items.push(
      {title:'수정',glyph:'pen',run:()=>ctx.htmlAction(html,'edit')},
      {title:'새로고침',glyph:'undo',run:()=>ctx.htmlAction(html,'reload')});
    if (file && ctx.data.canConvert?.(file)) items.push({title:'MI 노트로 바꾸기',glyph:'file',run:()=>ctx.assignNumber(file)});
    if (file && canLaunch(file)) items.push({ title: '기본 앱으로 열기', glyph: 'open', run: () => ctx.openFile(file,true) });
    // The note file when there is one, otherwise the folder. A journal day that was never written has neither.
    const onDisk = file ?? note?.path ?? (journal ? ctx.data.journals.get(journal) : ctx.data.tree?.kind(path) && path);
    if (onDisk) items.push({ title: 'Windows 탐색기에서 열기', glyph: 'folder', run: () => ctx.showInFolder(onDisk) });
    if (!leaf && !detached) items.push(
      { title: '새 하위 노트', glyph: 'plus', run: () => newChild(ctx, path) },
      { title: '다른 형식으로 만들기…', glyph: 'sub', run: () => showNewPage(ctx, path, doc) },
    );
    if (note) items.push({ title: '노트 아이콘 변경', glyph: 'star',
      run: async () => openNoteIconPicker(ctx, note.id, await liveRow()) });
    if (!detached && !file && !journal && !note && !row.dataset.toggle) items.push({ title: '폴더 노트 만들기', glyph: 'folder', run: async () => {
      const folder = await ensureFolderNote(ctx, path);
      const body = [...ctx.data.notes.values()].find(n => n.path === folderBody(folder));
      if (body) ctx.open('note', body.id);
    } });
    if (row.hasAttribute('aria-expanded')) items.push({ title: opened ? '접기' : '펼치기',
      glyph: opened ? 'collapse' : 'expand', hint: opened ? '←' : '→', run: toggle });
    if (detached) items.push({title:'새 번호 주기',glyph:'file',run:()=>ctx.assignNumber(path,ctx.data.tree?.duplicates?.get(path))});
    else items.push({ shortcut: 'F2', title: system ? '표시 이름 바꾸기' : '이름 바꾸기', glyph: 'pen',
      disabled: journal ? '일지 페이지의 이름은 날짜로 정해져요.' : '',
      run: async () => editTitle(ctx, await liveRow(), path) });
    if (moves.length) items.push({ title: '이동', glyph: 'move', items: moves });
    if (note) items.push({title:note.issue ? '다른 이슈로 바꾸기' : '이슈 연결',glyph:'link',
      run:async () => openIssuePicker(ctx,note.id,await liveRow())});
    const issue = note?.issue && ctx.data.issues.get(parentId(note.issue));
    if (issue) items.push({ title: '페이지 위치 변경', glyph: 'folder', run: () => showIssuePage(ctx, issue, true, doc, note) });
    items.push({ title: '경로 복사', glyph: 'copy', run: async () => {
      await win.navigator.clipboard.writeText(journal ? ctx.data.journals.get(journal) ?? path : path);
      ctx.notify('페이지 경로를 복사했어요.');
    } });
    if (!detached) items.push({ shortcut: 'Delete', title: '휴지통으로 옮기기', glyph: 'trash', disabled: family?.blocked ?? '일지 페이지는 지울 수 없어요.',
      run: () => showDialog(root, '휴지통으로 옮기기', '<p>‘' + esc(family!.node.name) + '’ 페이지' +
        (family!.count ? '와 하위 ' + family!.count + '개' : '') + '를 휴지통으로 옮겨요.</p>' +
        (family!.linked ? '<p>연결된 이슈는 그대로 남아요.</p>' : '') +
        (family!.files.length ? '<p>파일 ' + family!.files.length + '개가 포함돼요. 복구하려면 휴지통에서 꺼내세요.</p>' : ''), async () => {
        const fresh = pageFamily(await pageNodes(ctx), path);
        if (fresh.blocked) throw Error(fresh.blocked);
        if (fresh.count !== family!.count || fresh.linked !== family!.linked || fresh.node.note?.id !== note?.id) throw Error('페이지가 바뀌었어요. 트리에서 다시 확인하세요.');
        if (await trashEntry(ctx, path, family!.files, family!.notes)) offerUndo(root, ctx, '페이지를 휴지통으로 옮겼어요.');
        else ctx.notify('휴지통으로 옮겼어요. 복구하려면 휴지통에서 꺼내세요.');
      }, '휴지통으로 옮기기') });
    if ('key' in event) {
      const item = items.find(item => item.shortcut === event.key);
      if (item?.disabled) ctx.notify(item.disabled);
      else await item?.run?.();
      return;
    }
    const {clientX,clientY} = event;
    doc.querySelector('.mi-page-menu.mi-closing')?.remove();
    const menu = doc.createElement('div');
    menu.className = 'pop mi-page-menu';
    menu.setAttribute('popover', 'auto');
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', logicalPath(path));
    root.append(menu);
    bindTopLayerMotion(menu);
    const title = row.querySelector('.lb')?.textContent || note?.title || basename(path);
    const heading = '<div class="meta" style="padding:var(--mi-px-8);overflow-wrap:anywhere">'+esc(title)+'</div>';
    // Virtualization may replace the button while the popover stays open.
    function markTarget() {
      const target = current();
      if (!target || target.dataset.menuTarget) return;
      target.dataset.menuTarget = 'true';
      target.style.outline = 'var(--mi-px-2) solid var(--mi-link-fg)';
      target.style.outlineOffset = 'calc(-1 * var(--mi-px-2))';
    }
    const observer = new MutationObserver(markTarget);
    menu.addEventListener('beforetoggle',event=>{
      if ((event as ToggleEvent).newState==='open') {
        markTarget();
        observer.observe(root,{childList:true,subtree:true,attributes:true,attributeFilter:['data-menu-target']});
      } else {
        observer.disconnect();
        const target = current();
        if (!target) return;
        delete target.dataset.menuTarget;
        target.style.removeProperty('outline');
        target.style.removeProperty('outline-offset');
      }
    });
    let choices = items;
    function paint(group: Item[]) {
      choices = group;
      menu.innerHTML = heading + group.map((item, index) => '<button type="button" role="menuitem" data-command="' + index +
        '" aria-label="' + esc(item.title) + '"' + (item.items ? ' aria-haspopup="menu"' : '') +
        (item.disabled ? ' disabled title="' + esc(item.disabled) + '"' : '') +
        (item.glyph === 'trash' ? ' class="red"' : '') + '>' + icon(item.glyph) + esc(item.title) +
        '<span class="sp"></span>' + (item.items ? icon('chev') : item.hint ? '<kbd>' + esc(item.hint) + '</kbd>' : '') +
        '</button>').join('');
      drawIcons(menu);
      if (!menu.matches(':popover-open')) menu.showPopover();
      menu.style.left = Math.max(0, Math.min(clientX || rect.left, win.innerWidth - menu.offsetWidth)) + 'px';
      menu.style.top = Math.max(0, Math.min(clientY || rect.bottom, win.innerHeight - menu.offsetHeight)) + 'px';
      menu.querySelector<HTMLButtonElement>('button:enabled')?.focus();
    }
    menu.addEventListener('click', e => {
      const button = (e.target as Element).closest<HTMLButtonElement>('button');
      if (!button) return;
      const command = choices[Number(button.dataset.command)];
      if (command.items) { paint([{ title: '뒤로', glyph: 'back', items }, ...command.items]); return; }
      menu.hidePopover();
      void Promise.resolve().then(command.run).catch(error => pageError(ctx, error));
    });
    menu.addEventListener('keydown', e => {
      if (e.isComposing || e.keyCode === 229) return;
      const buttons = [...menu.querySelectorAll<HTMLButtonElement>('button:enabled')];
      const index = buttons.indexOf(doc.activeElement as HTMLButtonElement);
      if (e.key === 'ArrowRight' && buttons[index]?.hasAttribute('aria-haspopup')) buttons[index].click();
      else if (e.key === 'ArrowLeft' && choices !== items) paint(items);
      else if (e.key === 'Escape') { menu.hidePopover(); current()?.focus(); }
      else if (e.key === 'Home' || e.key === 'End') buttons[e.key === 'Home' ? 0 : buttons.length - 1].focus();
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') buttons[(index + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length].focus();
      else return;
      e.preventDefault();
      e.stopPropagation();
    });
    paint(items);
  }).catch(error => pageError(ctx, error));
}
