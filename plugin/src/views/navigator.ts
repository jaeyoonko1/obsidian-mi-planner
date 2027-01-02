import { frameResize } from '../util/frameResize';
import { emptyAction } from '../ui/empty';
import { isDateKey } from '../core/dates';
import { Menu, setIcon } from 'obsidian';
import { command, showMenu } from '../ui/menu';
import type { Data, Kind, Note, Plan, Render } from '../contract';
import { productTone } from '../ui/ring';
import { dirname, extension, isBranch, noteBranchPaths, nodeKey, nodePath, sameNoteDisplay, noteTree, notesRoot, treePath, zone, type TreeNode as Node, type FolderOrder, type Zone } from '../core/noteTree';
import { boardPath, parseBoard, type BoardScope } from '../core/structure/boards';
import type { Board } from '../core/structure/tree';
import { expanded, moveEntry, pendingChild } from '../data/folderNotes';
import { bodyShortcut } from '../editor/keys';
import { showFileDrop } from './fileDrop';
import { fieldDraft } from '../data/plans';
import { putFirstText } from '../editor/newNoteRecovery';
import { bufferTitle, titleFirst } from '../editor/newNoteFocus';
import { quickNoteTarget } from './pageModel';
import { pageError, showOtherPage } from './pageDialog';
import { showPageMenu, showNewPage } from './pageMenu';
import { drawNoteIcons, fileGlyph, watchNoteIcons, type MiIcon } from '../ui/icons';
import { drawIcons, esc, icon, noteGlyph } from '../util/dom';
import { getStepIndex } from './palette';
import { counts } from './statusbar';
import { todaySummary } from '../core/today';

function indent(depth: number): string { return `style="--mi-depth:${depth}"`; }

export const boardScopeLabels: Record<BoardScope, string> = { personal: '개인', department: '부서' };
export const boardsChanged = 'mi-boards-changed';
export interface BoardSelection {
  lastBoardId?: string;
  scope?: BoardScope;
  lastByScope?: Partial<Record<BoardScope, string>>;
}

export async function readNamedBoards(data: Data): Promise<{ boards: Map<string, Board>; error: string }> {
  const ids = (await data.listBoardIds()).filter(id => id !== 'default');
  const results = await Promise.allSettled(ids.map(async id => parseBoard(await data.read(boardPath(id)), id, "display")));
  const boards = new Map<string, Board>();
  const failed: string[] = [];
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') boards.set(ids[index], result.value);
    else {
      failed.push(ids[index]);
      console.warn('MI Planner could not read a Structure board.', { id: ids[index], error: result.reason });
    }
  });
  return { boards, error: failed.length ? '일부 구조를 열지 못했어요. 구조 파일을 확인하세요.' : '' };
}

type Update = (paths: ReadonlySet<string>) => void;
const updates = new WeakMap<HTMLElement, Update>();

export function updateNavigator(host: HTMLElement, paths: ReadonlySet<string>): void {
  updates.get(host)?.(paths);
}

// Keep focusable buttons in place. Obsidian owns the SVG inside an unchanged icon.
function patchRow(current: HTMLElement, next: HTMLElement): void {
  if (next.hasAttribute('data-note-icon') && current.dataset.noteIcon === next.dataset.noteIcon &&
      current.dataset.fallback === next.dataset.fallback) return;
  for (const attr of Array.from(current.attributes)) {
    if (!next.hasAttribute(attr.name)) current.removeAttribute(attr.name);
  }
  for (const { name, value } of next.attributes) {
    if (current.getAttribute(name) !== value) current.setAttribute(name, value);
  }
  if (next.hasAttribute('data-host-icon')) return;
  if (!next.childElementCount) {
    if (current.textContent !== next.textContent || current.childElementCount) current.textContent = next.textContent;
    return;
  }
  // The read-only lock shares the trailing label with a text node.
  if (next.classList.contains('rt')) {
    if (current.innerHTML !== next.innerHTML) {
      current.innerHTML = next.innerHTML;
      drawIcons(current);
    }
    return;
  }
  for (const [i, child] of Array.from(next.children).entries()) {
    const old = current.children[i] as HTMLElement | undefined;
    if (!old || old.tagName !== child.tagName || old.dataset.hostIcon !== (child as HTMLElement).dataset.hostIcon) {
      const copy = child.cloneNode(true) as HTMLElement;
      if (old) old.replaceWith(copy);
      else current.append(copy);
      drawIcons(current);
    } else patchRow(old, child as HTMLElement);
  }
  while (current.childElementCount > next.childElementCount) current.lastElementChild!.remove();
}

type Row = { key: string; html: string };
function reconcile(slot: HTMLElement, entries: Row[]): void {
  const existing = new Map(Array.from(slot.children, el => [(el as HTMLElement).dataset.treeKey!, el as HTMLElement]));
  const keys = new Set(entries.map(entry => entry.key));
  for (const [key, el] of existing) if (!keys.has(key)) el.remove();
  let cursor = slot.firstElementChild;
  for (const { key, html } of entries) {
    let row = existing.get(key);
    if (!row || markup.get(row) !== html) {
      const template = slot.ownerDocument.createElement('template');
      template.innerHTML = html;
      const next = template.content.firstElementChild as HTMLElement;
      next.dataset.treeKey = key;
      if (row) patchRow(row, next);
      else { row = next; drawIcons(row); }
      markup.set(row, html);
    }
    if (row !== cursor) slot.insertBefore(row, cursor);
    cursor = row.nextElementSibling;
  }
}
const markup = new WeakMap<HTMLElement, string>();

export const renderNavigator: Render = async (host, ctx, ref) => {
  const { data } = ctx;
  const pending = new Set<string>();
  const enqueue: Update = paths => { for (const path of paths) pending.add(path); };
  updates.set(host, enqueue);
  const orderText = await data.read(treePath);
  if (!host.isConnected || updates.get(host) !== enqueue || data !== ctx.data) return;
  let order = orderText ? JSON.parse(orderText) as FolderOrder : {};
  let nodes = noteTree(data.notes.values(), order, data.tree);
  const display = new Map<string, Note>();
  function snapshot() {
    display.clear();
    for (const note of data.notes.values()) display.set(note.path, { ...note });
  }
  snapshot();
  let automatic = new Set(data.state<string[]>('autoPageFolders', []));
  let titles = data.state<Record<string,string>>('pageRootTitles',{});
  const journalRoot = notesRoot + '/일지', workRoot = notesRoot + '/MI 공정업무';
  let focusPath = '';
  const findRow = (path:string) => host.querySelector<HTMLElement>('[data-node="' + CSS.escape(path) + '"]');
  let focusAt: (key:string, path:string)=>void;
  const products = new Map<string, Plan[]>();
  function groupProducts() {
    products.clear();
    for (const plan of [...data.plans.values()].sort((a,b)=>Number(b.owner===ctx.me)-Number(a.owner===ctx.me)||a.productName.localeCompare(b.productName)||a.plan.localeCompare(b.plan))) {
      const group = products.get(plan.productId) ?? [];
      group.push(plan);
      products.set(plan.productId, group);
    }
  }
  groupProducts();
  let opened = expanded.get(data);
  if (!opened) {
    opened = new Set(data.state('navigationOpen', ['journals', ...noteBranchPaths(nodes), ...(products.size ? [products.keys().next().value!] : [])]));
    expanded.set(data, opened);
  }
  const open = opened;
  // Following a tab must not leak into the next user-initiated navigationOpen write.
  const revealed = new Set<string>();
  const isOpen = (path:string) => open.has(path) || revealed.has(path);
  let current = '';
  let marked = '';
  let pendingReveal = '';
  let c = counts(ctx);
  const planCounts = new Map<string, { count: number; ready: number }>();
  let active = true;
  let dragging: Node | undefined;
  let dropped = '';
  let expandTimer: ReturnType<typeof setTimeout> | undefined;
  let highlighted: {row: HTMLElement; zone: Zone} | undefined;
  const remembered = data.state<BoardSelection>('structureBoards', {});
  let boardScope: BoardScope = remembered.scope === 'department' ? 'department' : 'personal';
  let currentBoard = remembered.lastBoardId ?? 'default';
  let boards = new Map<string, Board>();
  let boardError = '';
  let boardRequest = 0;
  let boardMarkup = '';
  let markedStructure = false;

  function paintBoards(): void {
    const slot = host.querySelector<HTMLElement>('.mi-board-nav');
    if (!slot) return;
    const showingStructure = host.dataset.screen === 'structure';
    markedStructure = showingStructure;
    const row = (id: string, name: string, count: number) =>
      `<button type="button" class="nv${showingStructure && id === currentBoard ? ' mi-board-current' : ''}" data-board-id="${esc(id)}"${
        showingStructure && id === currentBoard ? ' aria-current="true"' : ''}>${icon('tree', 'xs')}<span class="mi-board-nav-name">${esc(name)}</span><span class="ct">${count}</span></button>`;
    const scopes = (['personal', 'department'] as const).map(scope =>
      `<button type="button" data-board-nav-scope="${scope}" aria-pressed="${scope === boardScope}">${boardScopeLabels[scope]}</button>`).join('');
    const rows = [...boards].filter(([, board]) => board.scope === boardScope).map(([id, board]) =>
      row(id, board.name, board.issueIds?.reduce((count, member) => count + Number(data.issues.has(member)), 0) ?? 0));
    const label = boardScopeLabels[boardScope] + ' 구조 추가';
    const html = row('default', '전체 이슈', data.issues.size) +
      `<div class="mi-board-nav-tools"><div class="mi-board-nav-scopes" role="group" aria-label="구조 범위">${scopes}</div>
        <button type="button" class="ib mi-board-nav-add" data-board-nav-new="${boardScope}" aria-label="${label}" title="${label}">${icon('plus', 'xs')}</button></div>` +
      rows.join('') + (boardScope === 'department' ? '<div class="meta mi-board-nav-hint">부서는 로컬 구분입니다.</div>' : '') +
      (boardError ? `<div class="meta mi-board-nav-hint" role="status">${esc(boardError)}</div>` : '');
    if (boardMarkup === html) return;
    const focus = host.ownerDocument.activeElement;
    const key = focus && slot.contains(focus) ? Array.from(focus.attributes).find(attribute =>
      ['data-board-id', 'data-board-nav-scope', 'data-board-nav-new'].includes(attribute.name)) : undefined;
    slot.innerHTML = html;
    boardMarkup = html;
    drawIcons(slot);
    if (key) (slot.querySelector<HTMLElement>(`[${key.name}="${CSS.escape(key.value)}"]`) ??
      slot.querySelector<HTMLElement>(`[data-board-nav-scope="${boardScope}"]`))?.focus({ preventScroll: true });
  }

  async function loadBoards(): Promise<void> {
    const request = ++boardRequest;
    try {
      const loaded = await readNamedBoards(data);
      if (!active || request !== boardRequest) return;
      boards = loaded.boards;
      boardError = loaded.error;
    } catch (error) {
      if (!active || request !== boardRequest) return;
      console.warn('MI Planner could not list Structure boards.', error);
      boardError = '구조 목록을 읽지 못했어요. 구조 파일 이름을 확인하세요.';
    }
    paintBoards();
  }

  function boardChanged(event: Event): void {
    const detail = (event as CustomEvent<{ id: string; scope: BoardScope }>).detail;
    if (!detail) return;
    currentBoard = detail.id;
    if (detail.scope === 'personal' || detail.scope === 'department') boardScope = detail.scope;
    paintBoards();
    void loadBoards();
  }

  const taskCount = () => (c.overdue ? `<span class="warn">지남 ${c.overdue}</span> · ` : '') + c.tasks;
  const nav = (kind: Kind, glyph: string, label: string, count?: string | number) =>
    `<button type="button" class="nv${ref === kind ? ' on' : ''}" data-nav="${kind}"${ref === kind ? ' aria-current="page"' : ''}${kind === 'today' ? ` aria-label="일지 · ${todaySummary(c)}"` : ''}>
      <span data-nav-icon="${glyph}" aria-hidden="true"></span><span class="lb">${label}</span>${count === undefined ? '' : `<span class="ct">${count}</span>`}</button>`;
  const treeRow = (depth: number, glyph: MiIcon | { tone: number; percent: number }, label: string, attrs: string,
    group = false, expanded = false, count = '', noteId?: string) => {
    const leading = typeof glyph === 'string' ? (noteId ? noteGlyph(noteId, glyph) : icon(glyph)) :
      `<i class="mi-pie" data-tone="${glyph.tone}" style="--mi-progress:${glyph.percent}%" aria-hidden="true"></i>`;
    return `<button type="button" class="tr" ${indent(depth)} ${attrs}${group ? ` aria-expanded="${expanded}"` : ''}>
      <span class="tw${expanded ? ' open' : ''}">${group ? icon('chev', 'xs') : ''}</span>${leading}<span class="lb">${esc(label)}</span>${count ? `<span class="rt">${count}</span>` : ''}</button>`;
  };
  const childTool = (path:string) => `<button type="button" class="ib mi-tree-add" data-add-page="${esc(path)}" aria-label="다른 형식으로 만들기…" title="다른 형식으로 만들기…">${icon('plus','xs')}</button>`;
  const tool = (action: string, glyph: MiIcon, label: string) => `<button type="button" data-action="${action}" class="ib" aria-label="${label}" title="${label}">${icon(glyph, 'xs')}</button>`;
  const section = (name:string,label:string) => {
    const expanded = !data.state<boolean>('navigationFolded.'+name,false);
    return `<button type="button" data-section="${name}" aria-expanded="${expanded}"
      style="display:flex;align-items:center;gap:var(--mi-px-4);font:inherit;color:inherit;padding:0;background:none;border:0;box-shadow:none">
      <span style="transform:rotate(${expanded?90:0}deg)">${icon('chev','xs')}</span>${label}</button>`;
  };
  host.innerHTML = `<div id="lbody">
    <div class="mi-nav-main">
    <button type="button" class="find" data-action="palette" title="찾기 · 이동 · 명령">${icon('search')}<span>찾기</span><kbd>Ctrl K</kbd></button>
    ${nav('today', 'notebook-pen', '일지', todaySummary(c))}${nav('tasks', 'circle-check', '할 일', taskCount())}
    <div class="sec" id="mi-issue-nav-label">이슈</div>
    <div class="mi-issue-nav" role="group" aria-labelledby="mi-issue-nav-label">
      ${nav('issues', 'list-filter', '검색')}${nav('kanban', 'columns-3', '칸반')}${nav('structure', 'list-tree', '구조', data.issues.size)}
      ${nav('evaluation', 'table', '평가 현황판')}
    </div>
    </div>
    <div class="sec" id="mi-saved-structure-label">${section('boards','구조')}</div>
    <div class="mi-board-nav" role="group" aria-labelledby="mi-saved-structure-label"></div>
    <div class="sec">${section('products','제품')}<span class="sp"></span>${tool('import', 'imp', '엑셀 가져오기')}${tool('packin', 'pack', '제품 팩 가져오기')}</div>
    <div class="mi-products"></div>
    <div class="sec"><span>노트</span><span class="sp"></span>${tool('toggle-note-branches','collapse','전체 접기')}${tool('newnote', 'plus', '새 노트')}${tool('newpage','chevd','다른 페이지 만들기')}</div>
    <div class="mi-journals"></div><div class="mi-work-root"></div><div class="mi-note-rows"></div>
    <div data-empty-notes hidden>${emptyAction('첫 노트를 작성해 보세요.','노트 만들기','data-empty-note')}</div>
  </div><div class="mi-nav-footer"><button type="button" class="nv sfoot" data-action="settings" title="볼트 설정 · 로컬">${icon('gear')}<span>설정</span></button><button type="button" class="ib" data-action="guide-help" aria-label="도움말" aria-haspopup="menu">${icon('help')}</button></div>`;
  boardMarkup = '';
  drawIcons(host);
  for (const el of host.querySelectorAll<HTMLElement>('[data-nav-icon]')) setIcon(el, 'lucide-' + el.dataset.navIcon);
  paintBoards();
  const body=host.querySelector<HTMLElement>('#lbody')!;
  function setSection(button:HTMLButtonElement, expanded:boolean) {
    const slot = button.closest('.sec')!.nextElementSibling as HTMLElement;
    slot.hidden = !expanded;
    button.setAttribute('aria-expanded',String(expanded));
    button.querySelector('span')!.style.transform = expanded ? 'rotate(90deg)' : '';
  }
  for (const button of body.querySelectorAll<HTMLButtonElement>('[data-section]'))
    setSection(button,button.getAttribute('aria-expanded')==='true');

  async function toggleSection(button:HTMLButtonElement) {
    if (button.hasAttribute('aria-busy')) return;
    const folded = button.getAttribute('aria-expanded')==='true';
    button.setAttribute('aria-busy','true');
    preservePosition(()=>setSection(button,!folded));
    try { await data.remember('navigationFolded.'+button.dataset.section,folded); }
    catch (error) {
      if (active) preservePosition(()=>setSection(button,folded));
      pageError(ctx,error);
    } finally { button.removeAttribute('aria-busy'); }
  }
  const pinned = body.querySelector<HTMLElement>('.mi-nav-main')!;
  const rows=body.querySelector<HTMLElement>('.mi-note-rows')!;

  const branchButton = body.querySelector<HTMLButtonElement>('[data-action="toggle-note-branches"]')!;
  let branches = noteBranchPaths(nodes);
  let savingBranches = false;
  let saveAfterBranches = false;
  function updateBranchButton() {
    const collapse = branches.some(isOpen);
    const label = collapse ? '전체 접기' : '전체 펼치기';
    branchButton.disabled = !branches.length;
    if (branchButton.title === label) return;
    branchButton.title = label;
    branchButton.setAttribute('aria-label', label);
    branchButton.innerHTML = icon(collapse ? 'collapse' : 'expand', 'xs');
    drawIcons(branchButton);
  }

  async function toggleBranches() {
    if (savingBranches || !branches.length) return;
    savingBranches = true;
    branchButton.setAttribute('aria-busy', 'true');
    const collapse = branches.some(isOpen);
    pendingReveal = '';
    const transient = [...revealed];
    revealed.clear();
    const changed = branches.filter(path => open.has(path) === collapse);
    for (const path of changed) collapse ? open.delete(path) : open.add(path);
    preservePosition(layoutNotes);
    try {
      await data.remember('navigationOpen', [...open]);
    } catch (error) {
      for (const path of transient) revealed.add(path);
      for (const path of changed) {
        if (nodes.has(path)) collapse ? open.add(path) : open.delete(path);
      }
      if (active) preservePosition(layoutNotes);
      console.error('MI Planner could not save note branch visibility.', error);
      ctx.notify('노트 펼침 상태를 저장하지 못했어요. 볼트 쓰기 권한을 확인하고 다시 시도하세요.');
    } finally {
      savingBranches = false;
      branchButton.removeAttribute('aria-busy');
      if (saveAfterBranches) {
        saveAfterBranches = false;
        saveOpen();
      }
    }
  }

  const productSlot = body.querySelector<HTMLElement>('.mi-products')!;
  const journalSlot = body.querySelector<HTMLElement>('.mi-journals')!;
  const workSlot = body.querySelector<HTMLElement>('.mi-work-root')!;
  let visible: {node: Node; depth: number}[] = [];
  let height = 0;
  let virtual = false;
  let previous = -1;
  let paintedNote: string | undefined;
  let dates = new Map<string, string>();
  let stepRequest = 0;
  let treeRequest = 0;

  function paintProducts() {
    const ids = [...products.keys()].sort();
    const groups = [...products].flatMap(([id, plans]) => {
      const [first] = plans;
      const stats = plans.map(plan => planCounts.get(plan.id) ?? { count: 0, ready: 0 });
      const count = stats.reduce((sum, stat) => sum + stat.count, 0);
      const ready = stats.reduce((sum, stat) => sum + stat.ready, 0);
      const percent = count ? Math.round(ready / count * 100) : 0;
      const readonly = first.owner && first.owner !== ctx.me ? icon('lock', 'xs') : '';
      const pie = { tone: productTone(ids, id), percent };
      return [{ key: 'product:' + id, html: treeRow(0, pie, first.productName, `data-toggle="${esc(id)}"`, true, open.has(id), readonly + percent + '%') }]
        .concat(open.has(id) ? plans.map(plan => ({ key: 'plan:' + plan.id, html: treeRow(1, 'box', plan.plan, `data-plan="${esc(plan.id)}"`, false, false,
          planCounts.has(plan.id) ? `${planCounts.get(plan.id)!.count} Step` : '') })) : []);
    });
    reconcile(productSlot, groups);
    markPlan();
  }

  let markedPlan: string | undefined;
  function markPlan() {
    const id = host.dataset.activePlan;
    markedPlan = id;
    const plan = id ? data.plans.get(id) : undefined;
    const product = plan?.productId;
    const excel = body.querySelector<HTMLButtonElement>('[data-action=import]')!;
    excel.disabled = !!plan && (!ctx.me?.trim() || plan.owner !== ctx.me);
    excel.title = excel.disabled ? '읽기 전용 Plan이에요. 팩 가져오기를 사용하세요.' : '엑셀 가져오기';
    body.querySelector('[data-action=packin]')!.classList.toggle('on',excel.disabled);
    for (const item of productSlot.querySelectorAll<HTMLElement>('[data-plan], [data-toggle]')) {
      const selected = !!id && (item.dataset.plan === id || !!product && item.dataset.toggle === product && !open.has(product));
      item.classList.toggle('on',selected);
      if (selected) item.setAttribute('aria-current','page');
      else item.removeAttribute('aria-current');
    }
  }

  const monthFolds = data.state<Record<string,boolean>>('journalMonths',{});
  const fullMonths = new Set<string>();
  const monthOpen = (month:string) => monthFolds[month] ?? month === ctx.today?.slice(0,7);
  function paintJournals() {
    dates = new Map(data.journals);
    const entries = [{ key: journalRoot, html: '<div class="mi-tree-line">' +
      treeRow(0, 'cal', titles[journalRoot] || '일지', 'data-toggle="journals" data-root="' + journalRoot + '"',
        true, open.has('journals'), dates.size + '일') + childTool(journalRoot) + '</div>' }];
    const months = new Map<string,string[]>();
    const daysToShow = [...dates.keys()];
    if (isDateKey(current) && !dates.has(current)) daysToShow.push(current);
    if (open.has('journals')) for (const date of daysToShow.sort().reverse()) {
      const month = date.slice(0,7);
      if (!months.has(month)) months.set(month,[]);
      months.get(month)!.push(date);
    }
    for (const [month,days] of months) {
      const shown = monthOpen(month);
      entries.push({key:month,html:treeRow(1,'cal',month,'data-month="'+esc(month)+'"',true,shown,String(days.length))});
      const short = month === ctx.today?.slice(0,7) && !fullMonths.has(month) && days.length > 7;
      const visible = !shown ? [] : short ? days.slice(0,7) : days;
      if (days.includes(current) && !visible.includes(current)) {
        if (short && shown) visible.pop();
        visible.push(current);
      }
      for (const date of visible) entries.push({key:date,html:treeRow(2,'cal',date === ctx.today ? date+' · 오늘' : date,
        'data-date="'+esc(date)+'"'+(date===current?' aria-current="page"':''))});
      if (short && shown) entries.push({key:'more:'+month,html:treeRow(2,'plus','더 보기','data-more-month="'+esc(month)+'"')});
    }
    reconcile(journalSlot, entries);
  }

  function layoutNotes() {
    updateBranchButton();
    const focusKey = visible.find(item => item.node.path === focusPath)?.node;
    visible = [];
    function flatten(parent: Node, depth:number) {
      for (const node of parent.children) {
        visible.push({node,depth});
        if (isBranch(node) && isOpen(node.path)) flatten(node,depth+1);
      }
    }
    flatten(nodes.get(notesRoot)!,0);
    body.querySelector<HTMLElement>('[data-empty-notes]')!.hidden = visible.length>0;

    if (focusKey) focusPath = visible.find(item => nodeKey(item.node) === nodeKey(focusKey))?.node.path ?? focusPath;
    while (focusPath && !visible.some(x => x.node.path === focusPath)) focusPath = dirname(focusPath);
    if (!focusPath) focusPath = visible[0]?.node.path ?? '';
    measureRow();
    reconcile(workSlot, nodes.has(workRoot) ? [] : [{ key: workRoot, html:
      treeRow(0,'folder',titles[workRoot] || 'MI 공정업무','data-root="' + workRoot + '"',false,false,'만들기') }]);
  }
  const renderRow = ({node,depth}:typeof visible[number]) => {
    const folder = isBranch(node);
    const page = node.note?.page;
    const ext = node.file ? extension(node.file).slice(1).toUpperCase() : '';
    const type = ext === 'MD' ? '' : ext === 'PPTX' ? 'PPT' : ext === 'HTM' ? 'HTML' : ext;
    const tag = [type || node.note?.issue, page === 'html' ? 'HTML' : page === 'table' ? '표' : '',
      automatic.has(node.path) ? '자동' : ''].filter(Boolean).join(' · ');
    const fileIcon = node.file && fileGlyph(node.file);
    const glyph = fileIcon || (page === 'html' ? 'code' : page === 'table' ? 'table' :
      /^(PNG|JPE?G|GIF|WEBP|BMP|SVG|AVIF|ICO)$/.test(type) ? 'img' : node.note || !folder ? 'file' : 'folder');
    const row = treeRow(depth, glyph,
      titles[node.path] || node.name, `data-node="${esc(node.path)}"${marked === node.path ? ' aria-current="page"' : ''}${folder && (node.note || node.file) ? ' data-folder-note' : ''} draggable="true" tabindex="${node.path === focusPath ? 0 : -1}" aria-level="${depth+1}"`,
      folder, isOpen(node.path), esc(tag), node.note?.id ?? (fileIcon ? node.path : undefined));
    const selected = ctx.activeTreeItem ? current === node.path : dropped ? dropped === node.path : node.note && ctx.selection.note === node.note.id;
    return '<div class="mi-tree-line">' + (selected ? row.replace('class="tr"', 'class="tr on"') : row) + (node.file === node.path ? '' : childTool(node.path)) + '</div>';
  };

  function paintNotes() {
    const start = virtual ? Math.max(0, Math.min(visible.length - 1, Math.floor((body.scrollTop-rows.offsetTop)/height)-14)) : 0;
    if (start === previous) return;
    previous = start;
    paintedNote = ctx.selection.note;
    marked = nodes.has(current) ? current : '';
    for (let dir = dirname(marked); dir && dir !== notesRoot; dir = dirname(dir)) {
      if (!isOpen(dir)) marked = dir;
    }
    const end = virtual ? Math.min(visible.length,start+Math.ceil(body.clientHeight/height)+40) : visible.length;
    rows.style.paddingTop = virtual ? start*height+'px' : '';
    rows.style.paddingBottom = virtual ? (visible.length-end)*height+'px' : '';
    reconcile(rows, visible.slice(start,end).map(item => ({key: nodeKey(item.node), html: renderRow(item)})));
    drawNoteIcons(rows, data);
  }

  function preservePosition(change: () => void) {
    const focused = host.ownerDocument.activeElement as HTMLElement | null;
    const restore = focused && body.contains(focused);
    const top = body.scrollTop;
    const index = Math.floor((top - rows.offsetTop) / height);
    const anchor = visible[index]?.node;
    const offset = top - rows.offsetTop - index * height;
    change();
    const position = anchor ? visible.findIndex(item => nodeKey(item.node) === nodeKey(anchor)) : -1;
    paintNotes();
    body.scrollTop = position < 0 ? top : rows.offsetTop + position * height + offset;
    paintNotes();
    // A new row height can drop the focused row from the first paint and rebuild it in the second.
    const target = restore && (focused.isConnected ? focused : focused.dataset.node ? findRow(focusPath) : null);
    if (target && host.ownerDocument.activeElement !== target) target.focus({preventScroll:true});
  }

  focusAt = (key,path) => {
    const index = visible.findIndex(item=>item.node.path===path);
    if (index < 0) return;
    const target = visible[index].node;
    const folder = isBranch(target);
    if ((key === 'ArrowRight' && folder && !isOpen(path)) || (key === 'ArrowLeft' && folder && isOpen(path))) {
      toggle(path);
      findRow(path)?.focus();
      return;
    }
    const pos = key === 'Home' ? 0 : key === 'End' ? visible.length - 1 : key === 'ArrowLeft'
      ? visible.findIndex(item=>item.node.path===dirname(path)) : key === 'ArrowUp' ? index-1 :
      key === 'ArrowDown' || (key === 'ArrowRight' && folder && target.children.length) ? index+1 : index;
    if (!visible[pos]) return;
    focusPath = visible[pos].node.path;
    if (virtual && !findRow(focusPath)) {
      body.scrollTop = rows.offsetTop + pos*height;
      paintNotes();
    }
    findRow(focusPath)?.focus();
  };

  // This row shares --mi-nav with the notes and stays mounted while the list is virtual.
  const sample = body.querySelector<HTMLElement>('.nv')!;
  function measureRow() {
    height = sample.getBoundingClientRect().height || parseFloat(getComputedStyle(sample).height);
    virtual = visible.length > 240 && height > 0;
    previous = -1;
  }
  function revealCurrent() {
    if (!active || !pendingReveal || !body.clientWidth || !body.clientHeight || !height) return;
    const index = visible.findIndex(item => item.node.path === pendingReveal);
    const date = pendingReveal === current ? journalSlot.querySelector<HTMLElement>('[aria-current="page"]') : null;
    if (index < 0 && !date) return;
    const bounds = body.getBoundingClientRect();
    const top = (date?.getBoundingClientRect().top ?? rows.getBoundingClientRect().top + index * height) - bounds.top;
    const inset = pinned.getBoundingClientRect().bottom - bounds.top;
    const delta = top < inset ? Math.floor(top - inset) : Math.max(0,Math.ceil(top + height - body.clientHeight));
    pendingReveal = '';
    if (delta) {
      body.scrollTo({top:body.scrollTop + delta,behavior:'instant'});
      paintNotes();
    }
  }

  function follow() {
    const item = nodePath(ctx.activeTreeItem?.() ?? '');
    const child = pendingChild.get(data);
    if (item !== current) {
      const journal = isDateKey(current) || isDateKey(item);
      if (marked || nodes.has(item) || dropped) previous = -1;
      current = item;
      pendingReveal = item.startsWith(notesRoot + '/') || open.has('journals') ? item : '';
      dropped = '';
      if (journal) paintJournals();
    } else if (!pendingReveal && !child) return;
    if (child) {
      pendingChild.delete(data);
      pendingReveal = child;
    }
    let changed = false;
    if (nodes.has(pendingReveal)) {
      for (let dir = dirname(pendingReveal); dir && dir !== notesRoot; dir = dirname(dir)) {
        if (!isOpen(dir)) { revealed.add(dir); changed = true; }
      }
    }
    if (changed) preservePosition(layoutNotes);
    else paintNotes();
    if (pendingReveal) requestAnimationFrame(revealCurrent);
  }

  const resize = frameResize(body, () => {
    if (!active || !body.clientHeight) return;
    preservePosition(measureRow);
    revealCurrent();
  });
  resize.observe(body);
  resize.observe(sample);
  body.addEventListener('scroll',paintNotes,{passive:true});

  function toggle(id: string) {
    if (savingBranches && nodes.has(id)) return;
    if (isOpen(id)) {
      if (pendingReveal.startsWith(id + '/') || id === 'journals' && dates.has(pendingReveal)) pendingReveal = '';
      open.delete(id);
      revealed.delete(id);
    } else open.add(id);
    preservePosition(id === 'journals' ? paintJournals : products.has(id) ? paintProducts : layoutNotes);
    saveOpen();
  }

  function saveOpen() {
    // Journal and product toggles must not persist an optimistic branch change that may roll back.
    if (savingBranches) { saveAfterBranches = true; return; }
    void data.remember('navigationOpen', [...open]).catch(error => {
      console.error('MI Planner could not save navigator state.', error);
      ctx.notify('사이드바 상태를 저장하지 못했어요.');
    });
  }

  // Start mounting in the click task. A deferred open can steal focus from the next key.
  function choose(button: HTMLElement, group: string, open: () => void) {
    for (const row of body.querySelectorAll(group + '.on')) row.classList.remove('on');
    button.classList.add('on');
    open();
  }

  function click(event: MouseEvent) {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!button || button.disabled) return;
    const d = button.dataset;
    if (d.section) { void toggleSection(button); return; }
    if (d.action === 'toggle-note-branches') { void toggleBranches(); return; }
    if (d.boardId) { ctx.open('structure', 'board:' + d.boardId); return; }
    if (d.boardNavNew) { ctx.open('structure', 'board-new:' + d.boardNavNew); return; }
    if (d.boardNavScope === 'personal' || d.boardNavScope === 'department') {
      boardScope = d.boardNavScope;
      const ids = [...boards].filter(([, board]) => board.scope === boardScope).map(([id]) => id);
      const last = data.state<BoardSelection>('structureBoards', {}).lastByScope?.[boardScope];
      const id = last && ids.includes(last) ? last : ids[0];
      paintBoards();
      if (id && id !== currentBoard) ctx.open('structure', 'board:' + id);
      return;
    }
    if (d.addPage) { showNewPage(ctx,d.addPage,button.ownerDocument); return; }
    if (button.hasAttribute('data-empty-note') || d.action === 'newnote') {
      if (button.hasAttribute('aria-busy')) return;
      const doc = button.ownerDocument;
      const selected = ctx.activeTreeItem ? current : nodePath(data.notes.get(ctx.selection.note ?? '')?.path ?? '');
      const {folder,title} = quickNoteTarget(selected,path => !!data.tree?.kind(path) || nodes.has(path));
      button.setAttribute('aria-busy','true');
      const created = ctx.newNote(title,undefined,folder);
      const typed = bufferTitle(doc,message=>ctx.notify(message),
        fieldDraft(doc,ctx,folder || notesRoot,String(Date.now()),'newNoteText',''),
        async (name,body) => putFirstText(ctx,(await created).id,name,body));
      void created.then(async note => {
        if (!typed.made(note.path,note.id)) return;
        titleFirst.set(doc,note.id);
        await ctx.open('note',note.id);
        typed.opened();
      }).catch(error => { typed.failed(); ctx.notify(error instanceof Error ? error.message : '새 노트를 열지 못했어요. 트리를 확인하세요.'); })
        .finally(() => button.removeAttribute('aria-busy'));
      return;
    }
    if (d.action === 'guide-help') {
      const menu = new Menu();
      command(menu, '처음 5분 다시 보기', () => ctx.action('first-five'));
      command(menu, '단축키 모두 보기', () => ctx.action('help'));
      showMenu(menu,button);
      return;
    }
    if (d.action === 'newpage') { showOtherPage(ctx,button.ownerDocument); return; }
    if (d.root === workRoot) { showNewPage(ctx,workRoot,button.ownerDocument); return; }
    if (d.action) ctx.action(d.action);
    if (d.nav) choose(button, '.nv[data-nav]', () => ctx.open(d.nav as Kind));
    if (d.plan) ctx.open('plan', d.plan);
    if (d.month || d.moreMonth) {
      if (d.month) {
        monthFolds[d.month] = !monthOpen(d.month);
        fullMonths.delete(d.month);
        void data.remember('journalMonths',{...monthFolds}).catch(error=>pageError(ctx,error));
      } else fullMonths.add(d.moreMonth!);
      preservePosition(paintJournals);
      return;
    }
    if (d.date) ctx.open('day', d.date);
    if (d.toggle) toggle(d.toggle);
    if (d.node) {
      if (dropped) { dropped = ''; previous = -1; paintNotes(); }
      openedFromTree = d.node;
      const node = nodes.get(d.node);
      if (node && isBranch(node) && (event.target as Element).closest('.tw')) toggle(d.node);
      else if (node?.file) ctx.openFile(node.file);
      else if (node?.note) {
        if (event.ctrlKey || event.metaKey) ctx.action('note-tab',node.note!.id);
        else ctx.open('note',node.note!.id);
      }
      else toggle(d.node);
    }
  }
  function menu(event: MouseEvent) {
    const row = (event.target as HTMLElement).closest<HTMLElement>('[data-node],[data-root],[data-date]');
    if (!row) return;
    event.preventDefault();
    event.stopPropagation();
    showPageMenu(ctx, (row.dataset.node ?? row.dataset.root ?? row.dataset.date)!, event);
  }
  function focus(event:FocusEvent) {
    const row = event.target as HTMLElement;
    if (!row.dataset.node) return;
    const old = findRow(focusPath);
    if (old) old.tabIndex = -1;
    focusPath = row.dataset.node;
    row.tabIndex = 0;
  }
  // Opening a note focuses its view root. Keep the tree shortcut until the user moves on.
  let openedFromTree = '';
  function trackPointer(event: PointerEvent) {
    // Answering a dialog does not leave the note it asked about.
    if ((event.target as Element).closest('dialog[open],.modal-container')) return;
    const row = (event.target as Element).closest<HTMLElement>('[data-node]');
    openedFromTree = row && host.contains(row) ? row.dataset.node! : '';
  }
  function treeShortcut(event: KeyboardEvent) {
    if (!['F2','Delete'].includes(event.key) || event.defaultPrevented || event.repeat ||
        event.isComposing || event.keyCode === 229 || event.altKey || event.shiftKey || event.ctrlKey || event.metaKey) return;
    const target = event.target as HTMLElement;
    const path = host.contains(target) ? target.dataset.node :
      target.matches('.mi-root') && target.querySelector('.mi-note') &&
      nodes.get(openedFromTree)?.note?.id === ctx.selection.note ? openedFromTree : '';
    const row = path && findRow(path);
    if (row) showPageMenu(ctx,path,event,row);
  }
  function key(event: KeyboardEvent) {
    const row = event.target as HTMLElement;
    if (!row.dataset.node || event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.altKey) return;
    // A drop can leave the row focused before Obsidian reactivates the dock's key scope.
    const action = bodyShortcut(event);
    if (action === 'undo' || action === 'redo') ctx.action(action);
    else if (event.ctrlKey || event.metaKey) return;
    else if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End'].includes(event.key)) focusAt(event.key,row.dataset.node);
    else if (event.key === 'Enter' || event.key === ' ') row.click();
    else return;
    event.preventDefault();
    event.stopPropagation();
  }
  const detached = (path:string) => !path.startsWith(notesRoot+'/') && data.tree?.duplicates?.has(path);
  function start(event: DragEvent) {
    const row = (event.target as HTMLElement).closest<HTMLElement>('[data-node]');
    dragging = row && nodes.get(row.dataset.node!) || undefined;
    if (dragging && detached(dragging.path)) { dragging = undefined; event.preventDefault(); return; }
    if (dragging && event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', dragging.path);
    }
  }
  function clear() {
    clearTimeout(expandTimer);
    if (!highlighted) return;
    highlighted.row.classList.remove(`drop-${highlighted.zone}`);
    highlighted = undefined;
  }
  const external = (event:DragEvent) => !dragging && event.dataTransfer?.types.includes('Files');
  function leave(event:DragEvent) {
    if (!highlighted?.row.contains(event.relatedTarget as HTMLElement | null)) clear();
  }
  function focusDrop(path:string) {
    if (!active) return;
    rebuild();
    if (path===notesRoot || !nodes.has(path)) {
      (rows.querySelector<HTMLElement>('[data-node]') ?? body.querySelector<HTMLElement>('[data-action=newnote]'))?.focus();
      return;
    }
    const note = nodes.get(path)?.note;
    if (note) ctx.select({note:note.id});
    dropped = note ? '' : path;
    previous = -1;
    paintNotes();
    focusAt('',path);
  }
  function hit(event:DragEvent, row:HTMLElement) {
    const rect = row.getBoundingClientRect();
    const hit = zone((event.clientY - rect.top) / rect.height);
    return hit === 'in' && nodes.get(row.dataset.node!)?.file === row.dataset.node ? 'a' : hit;
  }
  function emptyNotes(event:DragEvent) {
    const el = event.target as Element;
    if (el===body) return event.clientY>=journalSlot.getBoundingClientRect().top;
    return el===rows || (rows.contains(el) && el.matches('.mi-tree-line')) ||
      (el.matches('[data-empty-notes], [data-empty-notes] *') && !el.closest('button'));
  }
  function over(event: DragEvent) {
    const row = (event.target as HTMLElement).closest<HTMLElement>('[data-node]');
    const target = row && nodes.get(row.dataset.node!);
    if (external(event) && (!row || !target || detached(target.path))) {
      clear();
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer!.dropEffect = emptyNotes(event) ? 'copy' : 'none';
      return;
    }
    if (!row || !target || detached(target.path) || target === dragging || (!dragging && !external(event))) return clear();
    event.preventDefault();
    if (external(event)) {
      event.stopPropagation();
      event.dataTransfer!.dropEffect = 'copy';
    }
    // Scrolling can move the row by a full height before the drop event arrives.
    const zone = hit(event, row);
    const bounds = body.getBoundingClientRect();
    if (event.clientY < pinned.getBoundingClientRect().bottom + height) body.scrollTop -= height;
    else if (event.clientY > bounds.bottom - height) body.scrollTop += height;
    if (highlighted?.row === row && highlighted.zone === zone) return;
    clear();
    row.classList.add(`drop-${zone}`);
    highlighted = {row, zone};
    if (zone === 'in' && isBranch(target) && !isOpen(target.path)) {
      expandTimer = setTimeout(()=>{ if (!isOpen(target.path)) toggle(target.path); },600);
    }
  }
  function drop(event: DragEvent) {
    const preview = highlighted;
    clear();
    const row = (event.target as HTMLElement).closest<HTMLElement>('[data-node]');
    const target = row && nodes.get(row.dataset.node!);
    if (!row || !target || detached(target.path)) {
      if (external(event)) {
        event.preventDefault();
        event.stopPropagation();
        if (emptyNotes(event)) void showFileDrop(host,ctx,event.dataTransfer!,notesRoot,'in',
          '노트 최상위에 넣어요.',focusDrop);
      }
      return;
    }
    const place = preview?.row === row ? preview.zone : hit(event,row);
    if (external(event)) {
      event.preventDefault();
      event.stopPropagation();
      const siblings = nodes.get(dirname(target.path))!.children;
      const prior = place === 'b' ? siblings[siblings.indexOf(target)-1] : undefined;
      const label = prior ?? target;
      const where = place === 'in' ? ' 아래에' : place === 'b' && !prior ? ' 앞에' : ' 다음에';
      row.focus({preventScroll:true});
      const notePath = target.note?.path ?? (target.file && /\.md$/i.test(target.file) ? target.file : undefined);
      void showFileDrop(host,ctx,event.dataTransfer!,target.path,place,
        '‹'+(titles[label.path] || label.name)+'›'+where+' 넣어요.',focusDrop,notePath);
      return;
    }
    if (!dragging) return;
    const source = dragging;
    dragging = undefined;
    event.preventDefault();
    const root = host.closest<HTMLElement>('.mi-root');
    root?.focus({preventScroll:true});
    void moveEntry(ctx,source.path,target.path,place).then(path => {
      requestAnimationFrame(() => {
        // The user may already be working elsewhere by the time the move lands.
        if (root?.contains(host.ownerDocument.activeElement))
          root.querySelector<HTMLElement>('[data-node="' + CSS.escape(path) + '"]')?.focus({preventScroll:true});
      });
    }).catch(error => {
      console.error('MI Planner could not move a navigator entry.', error);
      ctx.notify(error instanceof Error ? error.message : '노트를 옮기지 못했어요. 대상 폴더를 확인하세요.');
    });
  }
  function end() { dragging = undefined; clear(); }
  function loadSteps() {
    const request = ++stepRequest;
    void getStepIndex(data).then(steps => {
      if (!active || request !== stepRequest) return;
      planCounts.clear();
      for (const step of steps) {
        const stat = planCounts.get(step.plan) ?? { count: 0, ready: 0 };
        stat.count++;
        if (Number(step.stage) >= 5) stat.ready++;
        planCounts.set(step.plan, stat);
      }
      preservePosition(paintProducts);
    }).catch(error => console.warn('MI Planner could not update Plan counts.', error));
  }

  function updateCounts() {
    c = counts(ctx);
    const badge = (kind: string, value: string) => {
      const el = body.querySelector<HTMLElement>(`[data-nav="${kind}"] .ct`)!;
      if (el.textContent !== value) el.textContent = value;
      return el;
    };
    badge('today', todaySummary(c)).parentElement!.setAttribute('aria-label', `일지 · ${todaySummary(c)}`);
    const tasks = body.querySelector<HTMLElement>('[data-nav="tasks"] .ct')!;
    if (tasks.innerHTML !== taskCount()) tasks.innerHTML = taskCount();
    badge('structure', String(data.issues.size));
    paintBoards();
  }

  function rebuild() {
    nodes = noteTree(data.notes.values(), order, data.tree);
    branches = noteBranchPaths(nodes);
    snapshot();
    automatic = new Set(data.state<string[]>('autoPageFolders', []));
    titles = data.state<Record<string,string>>('pageRootTitles',{});
    preservePosition(layoutNotes);
    follow();
  }

  function update(paths: ReadonlySet<string>) {
    if (!paths.size) {
      if (markedStructure !== (host.dataset.screen === 'structure')) paintBoards();
      if (markedPlan !== host.dataset.activePlan) markPlan();
      if (!ctx.activeTreeItem && paintedNote !== ctx.selection.note) previous = -1;
      follow();
      if (previous === -1) paintNotes();
      return;
    }
    const force = paths.has('');
    let notes = force || paths.has(treePath) || paths.has(notesRoot);
    let journals = force || dates.size !== data.journals.size;
    let issues = force, plans = force, boardList = force;
    for (const path of paths) {
      if (!path.startsWith(notesRoot + '/') && (data.tree?.duplicates?.has(path) || nodes.get(path)?.file)) notes = true;
      if (path.startsWith(notesRoot + '/')) {
        const old = display.get(path);
        if (!old || !sameNoteDisplay(old, data.notes.get(old.id))) notes = true;
      } else if (path.startsWith('MI/일지/')) {
        const date = path.slice(-13, -3);
        if (dates.get(date) !== data.journals.get(date)) journals = true;
      } else if (path.startsWith('MI/이슈/')) issues = true;
      else if (path.startsWith('MI/제품/') || path.endsWith('.steps.tsv')) plans = true;
      else if (path.startsWith('MI/.mi/boards/')) boardList = true;
    }
    if (issues) updateCounts();
    if (boardList) void loadBoards();
    if (plans) { groupProducts(); preservePosition(paintProducts); loadSteps(); }
    if (journals) {
      titles = data.state<Record<string,string>>('pageRootTitles',{});
      preservePosition(paintJournals);
      follow();
    }
    if (force || paths.has(treePath)) {
      const request = ++treeRequest;
      void data.read(treePath).then(text => {
        if (!active || request !== treeRequest) return;
        order = text ? JSON.parse(text) as FolderOrder : {};
        rebuild();
      }).catch(error => {
        console.warn('MI Planner could not refresh note order.', error);
        if (active && request === treeRequest) ctx.notify('노트 순서를 읽지 못했어요. 트리 파일을 확인하세요.');
      });
    } else if (notes) rebuild();
  }

  paintProducts();
  paintJournals();
  layoutNotes();
  paintNotes();
  follow();
  loadSteps();
  const stopIcons = watchNoteIcons(rows, data);
  updates.set(host, update);
  if (pending.size) update(pending);
  host.ownerDocument.addEventListener(boardsChanged, boardChanged);
  void loadBoards();
  host.addEventListener('click', click);
  host.addEventListener('dragstart', start);
  host.addEventListener('focusin', focus);
  host.ownerDocument.addEventListener('pointerdown', trackPointer, true);
  host.ownerDocument.defaultView?.addEventListener('keydown', treeShortcut, true);
  host.addEventListener('keydown', key);
  host.addEventListener('contextmenu', menu);
  host.addEventListener('dragover', over);
  host.addEventListener('dragleave', leave);
  host.addEventListener('drop', drop);
  host.addEventListener('dragend', end);
  return () => {
    resize.disconnect();
    stopIcons();
    active = false;
    if (updates.get(host) === update) updates.delete(host);
    body.removeEventListener('scroll', paintNotes);
    host.ownerDocument.removeEventListener(boardsChanged, boardChanged);
    host.removeEventListener('click', click);
    host.removeEventListener('dragstart', start);
    host.removeEventListener('focusin', focus);
    host.ownerDocument.removeEventListener('pointerdown', trackPointer, true);
    host.ownerDocument.defaultView?.removeEventListener('keydown', treeShortcut, true);
    host.removeEventListener('keydown', key);
    host.removeEventListener('contextmenu', menu);
    host.removeEventListener('dragover', over);
    host.removeEventListener('dragleave', leave);
    clear();
    host.removeEventListener('drop', drop);
    host.removeEventListener('dragend', end);
  };
};
