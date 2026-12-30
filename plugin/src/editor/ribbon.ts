import { bindTopLayerMotion } from '../ui/motion';
import { M, play } from '../ui/spring';
import type { Context } from '../contract';
import type { MiSettings } from '../settings';
import { quickColors, tableCommands, type RibbonBindings, type RibbonId } from '../core/ribbon';
import { COLORS, HIGHLIGHTS, SIZES } from '../core/markdown/sanitize';
import type { Style } from '../core/markdown/inline';
import type { Grid } from './excel/bridge.js';
import type { JournalBar } from '../views/journalContract';
import { barMarkup, barMenus, ribbonMarkup, styleButtons, taskButtons } from './ribbonMarkup';

interface Actions {
  enabled(): boolean;
  style(): { style: Style; pressed: Record<string,boolean>; linked?: boolean };
  format(op:string | Partial<Style>): void;
  structural(op:'bullet'|'done'|'outdent'|'indent'|'h1'|'h2'|'h3'|'p'|'star'|'urgent'): void;
  clipboard(op:'paste'|'cut'|'copy'): Promise<void>;
  history(undo:boolean): void;
  shortcuts(value:boolean): void;
  strip(): void;
  fold(): void;
  insert(op:'date'|'time'|'link'|'table'|'plain'|'image'|'code'): void;
  chart(grid?:Grid): void;
  promote(): Promise<void>;
  child(html:boolean): Promise<void>;
  step(): Promise<void>;
  columns(): void;
}
interface Mounted {
  el:HTMLElement;
  active(id:RibbonId):boolean;
  run(id:RibbonId):void;
  refresh():void;
}
interface Host {
  settings():MiSettings;
  update(change:Partial<MiSettings>):Promise<void>;
  mounted:Set<Mounted>;
  current?:Mounted;
  painter?:Style;
  journalFormat?:boolean;
}
const hosts = new WeakMap<Context,Host>();
export function editorPreferences(ctx:Context): Pick<Host,'settings'|'update'> | undefined {
  return hosts.get(ctx);
}
export function registerRibbon(ctx:Context, settings:Host['settings'], update:Host['update']) {
  const host:Host = { settings, update, mounted:new Set() };
  hosts.set(ctx,host);
  return (id:RibbonId, checking:boolean) => {
    const current = host.current;
    const active = current?.active(id) && (!current.el.closest('.workspace-leaf') || current.el.closest('.workspace-leaf.mod-active')) ?
      current : [...host.mounted].find(r => r.el.closest('.workspace-leaf.mod-active') && r.active(id));
    if (!active) return false;
    if (!checking) active.run(id);
    return true;
  };
}
export function refreshRibbons(ctx:Context) {
  hosts.get(ctx)?.mounted.forEach(r => r.refresh());
}
const chip = (value:string, label:string, swatch=false) =>
  '<button type="button" data-value="'+value+'" title="'+label+'" aria-label="'+label+'"'+
    (swatch?' class="rb sw" style="--mi-swatch:'+value+'"></button>':'>'+label+'</button>');
const menus = {
  ...barMenus,
  size:SIZES.map(n => chip(String(n),String(n))).join('')+chip('0','기본'),
  color:chip('','기본')+COLORS.map(c => chip(c,c,true)).join(''),
  highlight:chip('','없음')+HIGHLIGHTS.map(c => chip(c,c,true)).join(''),
  styles:styleButtons, more:taskButtons, tools:'',
  delete:chip('row','행 삭제')+chip('column','열 삭제')+chip('table','표 삭제'),
  sort:chip('asc','오름차순')+chip('desc','내림차순'),
};
type Menu = keyof typeof menus;
interface CommandActions extends Actions {
  table(id:RibbonId,value?:string):void;
  popup(id:Menu):void;
  update:Host['update'];
  paint():void;
  collapse():Promise<void>;
  toggleShortcuts():Promise<void>;
  wide():void;
}
export function bindRibbon(actions:CommandActions):RibbonBindings {
  const {table,popup,update,history,paint} = actions;
  const color = (id:keyof typeof quickColors) => actions.format({color:quickColors[id]});
  return {
    tools:() => popup('tools'),
    collapse:actions.collapse,
    shortcuts:actions.toggleShortcuts,
    paste:() => actions.clipboard('paste'), cut:() => actions.clipboard('cut'), copy:() => actions.clipboard('copy'),
    undo:() => history(true), redo:() => history(false), paint,
    size:v => v === undefined ? popup('size') : actions.format({size:Number(v)}),
    smaller:() => actions.format('smaller'), larger:() => actions.format('larger'),
    color:v => v === undefined ? popup('color') : actions.format({color:v}),
    highlight:v => v === undefined ? popup('highlight') : actions.format({highlight:v}),
    clear:() => actions.format('clear'), bold:() => actions.format('bold'), italic:() => actions.format('italic'),
    underline:() => actions.format('underline'), strike:() => actions.format('strike'),
    default:() => color('default'), red:() => color('red'), orange:() => color('orange'),
    green:() => color('green'), blue:() => color('blue'), purple:() => color('purple'),
    bullet:() => actions.structural('bullet'), check:() => actions.structural('done'),
    outdent:() => actions.structural('outdent'), indent:() => actions.structural('indent'), fold:actions.fold,
    date:() => actions.insert('date'), time:() => actions.insert('time'), link:() => actions.insert('link'),
    h1:() => actions.structural('h1'), h2:() => actions.structural('h2'), h3:() => actions.structural('h3'),
    body:() => actions.structural('p'), styles:() => popup('styles'), promote:actions.promote,
    star:() => actions.structural('star'), urgent:() => actions.structural('urgent'),
    table:v => actions.insert(v === 'plain' ? 'plain' : 'table'), chart:() => actions.chart(), columns:actions.columns,
    image:() => actions.insert('image'), code:() => actions.insert('code'), html:() => actions.child(true), child:() => actions.child(false), step:actions.step,
    'row-above':() => table('row-above'), 'row-below':() => table('row-below'),
    'col-left':() => table('col-left'), 'col-right':() => table('col-right'),
    delete:v => v ? table('delete',v) : popup('delete'), sort:v => v ? table('sort',v) : popup('sort'),
    left:() => table('left'), center:() => table('center'), right:() => table('right'),
    merge:() => table('merge'), wrap:() => table('wrap'), fit:() => table('fit'), header:() => table('header'),
    sum:() => table('sum'), graph:() => table('graph'),
    compact:() => update({density:'compact'}), normal:() => update({density:'normal'}), cozy:() => update({density:'cozy'}),
    system:() => update({appearance:'system'}), light:() => update({appearance:'light'}), dark:() => update({appearance:'dark'}),
    wide:actions.wide,
  };
}

export type JournalRibbon = JournalBar | {
  collapsed(): boolean;
  toggle(): void;
  reveal(): void;
};

export function mountRibbon(shell:HTMLElement, root:HTMLElement, ctx:Context, actions:Actions, signal:AbortSignal, journal?:JournalRibbon) {
  const doc = root.ownerDocument;
  const win = doc.defaultView!;
  const host = hosts.get(ctx);
  const bar = journal && 'host' in journal ? journal : undefined;
  const legacy = journal && 'collapsed' in journal ? journal : undefined;
  const mini = !bar && !!shell.closest('.dbody,[data-ribbon-mini]');
  const el = doc.createElement('div');
  el.className = 'mi-ribbon ribbon'+(mini?' mi-ribbon-mini':'');
  el.innerHTML = bar ? barMarkup() : ribbonMarkup(mini);
  if (bar) {
    el.classList.add('jr-ribbon');
    el.hidden = !!bar.host.querySelector('.jr-ribbon:not([hidden])');
    bar.host.append(el);
  } else if (legacy) {
    const slot = doc.createElement('div');
    slot.className = 'today-tools';
    slot.append(el);
    shell.prepend(slot);
  } else if (mini) shell.append(el); else shell.prepend(el);
  const pop = el.querySelector<HTMLElement>('.mi-ribbon-pop')!;
  const body = el.querySelector<HTMLElement>('.rbody');
  const gridButton = el.querySelector<HTMLButtonElement>('[data-menu=tables]');
  const formatButton = el.querySelector<HTMLButtonElement>('[data-jr-format]');
  const formatRow = el.querySelector<HTMLElement>('.jr-fmt');
  const tabs = [...el.querySelectorAll<HTMLButtonElement>('.rtab')];
  const panes = [...el.querySelectorAll<HTMLElement>('.rpane')];
  const buttons = [...el.querySelectorAll<HTMLButtonElement>('[data-cmd]')];
  const controls = new Map(buttons.map(button => [button.dataset.cmd,button]));
  const find = (id:RibbonId) => controls.get(id);
  let currentMenu:Menu | undefined;
  let grid:Grid | undefined;
  let pane = 'home';
  const collapsed = () => legacy?.collapsed() ?? (!bar && !mini && ctx.data.state('ribbon-collapsed',false));
  const container = () => shell.closest<HTMLElement>('.col-root') ?? shell;
  const bind = {signal};
  function hide() {
    if (pop.matches(':popover-open')) pop.hidePopover();
    currentMenu = undefined;
  }
  function popup(menu:Menu) {
    legacy?.reveal();
    if (currentMenu === menu && pop.matches(':popover-open')) return hide();
    hide();
    const target = bar && (menu === 'grid' || menu === 'delete' || menu === 'sort') ? gridButton :
      controls.get(menu === 'tables' ? 'table' : menu) ?? el.querySelector<HTMLElement>('[data-more]');
    const rect = (target?.offsetWidth && !collapsed() ? target : el).getBoundingClientRect();
    currentMenu = menu;
    pop.innerHTML = menus[menu];
    if (menu === 'all') {
      for (const item of pop.querySelectorAll<HTMLElement>('[data-cmd]')) {
        if (controls.get(item.dataset.cmd)?.offsetWidth) item.remove();
      }
      for (const group of pop.querySelectorAll('.jr-tool-group')) if (!group.querySelector('button')) group.remove();
    }
    if (menu === 'tools' || menu === 'grid' && bar && grid) {
      const column = shell.closest('.col-root');
      const controls = menu === 'grid' ? grid!.querySelectorAll<HTMLButtonElement>(
        '.note-table-tools button.chip, .note-table-tools button[aria-expanded]') :
        [...column?.querySelectorAll<HTMLButtonElement>('.col-bar button:not([hidden])') ?? [],
        ...shell.closest('.col-cell')?.querySelectorAll<HTMLButtonElement>('.col-head button') ?? [],
        ...shell.querySelectorAll<HTMLButtonElement>('.excel-add button:not([hidden])')];
      for (const source of controls) {
        const proxy = doc.createElement('button');
        proxy.type = 'button';
        proxy.textContent = source.ariaLabel || source.textContent;
        proxy.title = source.title || proxy.textContent || '';
        proxy.disabled = source.disabled;
        if (source.ariaPressed !== null) proxy.ariaPressed = source.ariaPressed;
        if (source.ariaExpanded !== null) proxy.ariaExpanded = source.ariaExpanded;
        proxy.onclick = () => { hide(); if (source.isConnected) source.click(); };
        pop.append(proxy);
      }
    }
    pop.showPopover();
    pop.style.left = Math.max(0,Math.min(rect.left,win.innerWidth-pop.offsetWidth-6))+'px';
    const nav = bar && menu === 'tables' ? el.closest('.mi-jr')?.querySelector('.jr-nav') : null;
    const bottom = Math.max(rect.bottom, nav?.getBoundingClientRect().bottom ?? 0);
    const above = bottom+pop.offsetHeight+6 >= win.innerHeight && (!bar || rect.top > win.innerHeight-bottom);
    pop.classList.toggle('mi-above', above);
    if (bar) pop.style.maxHeight = Math.max(0,(above ? rect.top : win.innerHeight-bottom)-8)+'px';
    pop.style.top = Math.max(0,!above ?
      bottom+4 : rect.top-pop.offsetHeight-4)+'px';
    refresh();
  }
  function showPane(next:string) {
    pane = next;
    for (const tab of tabs) {
      const active = tab.dataset.rp === pane;
      tab.classList.toggle('on',active);
      tab.setAttribute('aria-selected',String(active));
      if (tab.dataset.rp === 'table') tab.hidden = !grid;
    }
    for (const panel of panes) panel.classList.toggle('on',panel.dataset.rp === pane);
  }
  function refresh() {
    if (grid && !root.contains(grid)) { grid = undefined; showPane('home'); }
    const min = collapsed();
    el.classList.toggle('min',min);
    if (body && body.inert !== min) body.inert = min;
    if (gridButton && gridButton.ariaPressed !== String(!!grid)) {
      gridButton.ariaPressed = String(!!grid);
      gridButton.dataset.menu = grid ? 'grid' : 'tables';
      gridButton.title = gridButton.ariaLabel = grid ? '표 도구' : '표 넣기';
    }
    if (formatRow && formatButton) {
      const open = host?.journalFormat ?? ctx.data.state('journalFormat',false);
      if (formatRow.hidden === open) {
        formatRow.hidden = !open;
        formatButton.ariaExpanded = String(open);
        formatButton.title = formatButton.ariaLabel = open ? '서식 접기' : '서식 펼치기';
        if (open) play(formatRow,
          [{transform:'translateX(calc(var(--jr-u) * 8))',opacity:0},{transform:'none',opacity:1}],M.fade);
      }
    }
    const shortcuts = ctx.data.state('shortcuts',true);
    actions.shortcuts(shortcuts);
    const toggle = find('shortcuts') ?? pop.querySelector('[data-cmd=shortcuts]');
    if (toggle && toggle.getAttribute('aria-checked') !== String(shortcuts)) toggle.setAttribute('aria-checked',String(shortcuts));
    const {style,pressed,linked} = actions.style();
    const settings = host?.settings();
    const mode = settings?.appearance ?? (doc.body.classList.contains('theme-dark')?'dark':'light');
    const density = settings?.density ?? shell.closest<HTMLElement>('[data-density]')?.dataset.density;
    const wide = container().classList.contains('mi-wide');
    Object.assign(pressed,{collapse:min, paint:!!host?.painter, wide,
      color:!!style.color,highlight:!!style.highlight, bold:style.bold, italic:style.italic,
      underline:style.underline,strike:style.strike},grid?._ribbonState?.());
    for (const id of ['system','light','dark']) pressed[id] = id === mode;
    for (const id of ['compact','normal','cozy']) pressed[id] = id === density;
    for (const [id,value] of Object.entries(quickColors)) pressed[id] = style.color === value;
    const visibleButtons = currentMenu ? [...buttons,...pop.querySelectorAll<HTMLButtonElement>('[data-cmd]')] : buttons;
    for (const control of visibleButtons) {
      const id = control.dataset.cmd!;
      if (id === 'promote') {
        const label = linked ? '할 일 열기' : '할 일로 만들기';
        if (control.ariaLabel !== label) {
          control.ariaLabel = label;
          control.title = label + ' Ctrl+Shift+Enter';
          const caption = control.querySelector('.lbl');
          if (caption) caption.textContent = linked ? '열기' : '할 일로';
          else if (!control.children.length) control.textContent = label;
        }
      }
      if (id in pressed && control.getAttribute('aria-pressed') !== String(pressed[id])) control.setAttribute('aria-pressed',String(pressed[id]));
    }
    const size = (bar ? '글자 크기 ' : '') + (style.size || 14);
    const sizeButton = find('size') ?? pop.querySelector('[data-cmd=size]');
    if (sizeButton && sizeButton.textContent !== size) sizeButton.textContent = size;
    for (const id of ['color','highlight'] as const) {
      const swatch = style[id] || (id === 'color' ? 'var(--mi-red)' : 'var(--mi-hl)');
      const control = find(id)!;
      if (control.style.getPropertyValue('--mi-swatch') !== swatch) control.style.setProperty('--mi-swatch',swatch);
    }
    if (currentMenu === 'color' || currentMenu === 'highlight' || currentMenu === 'size') {
      const value = String(style[currentMenu]);
      pop.querySelectorAll<HTMLElement>('[data-value]').forEach(b => b.setAttribute('aria-pressed',String(b.dataset.value === value)));
    }
  }
  bindTopLayerMotion(pop, () => pop.replaceChildren());
  pop.addEventListener('toggle',() => {
    if (!pop.matches(':popover-open')) {
      currentMenu = undefined;
    }
  },bind);
  function context(event:Event) {
    if (bar && event.type !== 'click') bar.activate(el);
    if (host) host.current = instance;
    const target = event.target as Element;
    // Switching tabs can move a cell between pointerdown and mouseup. Chromium
    // then retargets the click to the slot, even though focus stayed on the cell.
    if (event.type === 'click' && !target.closest('.le-t')) {
      if (grid) refresh();
      return;
    }
    const next = target.closest<Grid>('[data-excel-id],.note-table') ?? undefined;
    if (grid !== next || next && pane !== 'table') {
      grid = next;
      showPane(grid && !mini ? 'table':'home');
    }
    refresh();
  }
  const update = async (change:Partial<MiSettings>) => {
    if (!host) throw Error('설정을 변경할 수 없어요. MI 화면을 다시 여세요.');
    await host.update(change);
  };
  async function minimize(value:boolean) {
    if (bar) return popup('all');
    if (legacy) return legacy.toggle();
    await ctx.data.remember('ribbon-collapsed',value);
    refreshRibbons(ctx);
    actions.strip();
  }
  async function toggleFormat() {
    if (!formatRow || !formatButton) return;
    if (win.getComputedStyle(formatButton).getPropertyValue('--jr-menu-only')) return popup('all');
    const open = formatRow.hidden;
    if (host) {
      host.journalFormat = open;
      refreshRibbons(ctx);
    }
    try { await ctx.data.remember('journalFormat',open); }
    catch {
      if (host && host.journalFormat === open) host.journalFormat = undefined;
      ctx.notify('서식 줄 설정을 저장하지 못했어요. 다시 눌러 주세요.');
    }
    if (!host) refresh();
    else refreshRibbons(ctx);
  }
  function table(id:RibbonId,value?:string) {
    if (!grid || !root.contains(grid)) throw Error('표 안의 셀을 먼저 선택하세요.');
    if (id === 'delete' && value === 'table') {
      const remove = grid.parentElement?.querySelector<HTMLButtonElement>('[data-xl=remove]');
      if (remove) return remove.click();
    }
    if (id === 'graph' && grid.dataset.excelId) return actions.chart(grid);
    if (!grid._ribbon) throw Error('표가 준비되면 셀을 다시 선택하세요.');
    grid._ribbon(id,value);
  }
  function history(undo:boolean) {
    const local = grid?._tableHistory;
    if (local && (undo ? local.canUndo() : local.canRedo())) {
      if (undo) local.undo(); else local.redo();
    } else actions.history(undo);
  }
  function pasteStyle() {
    if (!host?.painter) return;
    const style = host.painter;
    host.painter = undefined;
    actions.format(style);
    refreshRibbons(ctx);
  }
  function paint() {
    if (!host) return;
    if (host.painter) return pasteStyle();
    host.painter = { ...actions.style().style };
    ctx.notify('서식을 복사했어요. 적용할 줄을 누르거나 글자를 선택하세요.');
    refreshRibbons(ctx);
  }
  const bindings = bindRibbon({
    ...actions, table, popup, update, history, paint, chart:() => actions.chart(grid),
    collapse:() => minimize(!collapsed()),
    toggleShortcuts:() => update({editorShortcuts:!ctx.data.state('shortcuts',true)}),
    wide:() => { container().classList.toggle('mi-wide'); },
  });
  async function run(id:RibbonId,value?:string) {
    if (!actions.enabled()) return;
    if (host) host.current = instance;
    try { await bindings[id](value); }
    catch (error) { ctx.notify(error instanceof Error ? error.message : '리본 명령을 실행하지 못했어요. 선택 영역을 확인하세요.'); }
    if (!signal.aborted) refresh();
  }
  const instance:Mounted = {el, refresh, run, active:id => actions.enabled() && el.isConnected && !!(legacy ? root : el).getClientRects().length &&
    (!tableCommands.has(id) || !!grid && grid.isConnected)};
  host?.mounted.add(instance);
  signal.addEventListener('abort',() => {
    host?.mounted.delete(instance);
    if (host?.current === instance) host.current = undefined;
    el.remove();
  },{once:true});
  el.addEventListener('mousedown',e => {
    e.preventDefault();
    if (!root.contains(doc.activeElement) && !el.contains(doc.activeElement)) {
      (e.target as HTMLElement).closest('button')?.focus({preventScroll:true});
    }
  },bind);
  el.addEventListener('click',e => {
    const button = (e.target as Element).closest('button');
    if (!button || !actions.enabled()) return;
    e.stopPropagation();
    const menu = currentMenu;
    if (button === formatButton) return void toggleFormat();
    if (button.hasAttribute('data-more')) return popup(bar ? 'all' : 'more');
    if (button.dataset.menu) return popup(button.dataset.menu as Menu);
    if (button.dataset.rp) {
      hide();
      showPane(button.dataset.rp);
      if (collapsed()) void run('collapse');
      return;
    }
    if (pop.contains(button) && !(bar && button.dataset.cmd === 'collapse')) hide();
    if (button.hasAttribute('data-plain-table')) void run('table','plain');
    else if (button.dataset.cmd) void run(button.dataset.cmd as RibbonId,button.dataset.value);
    else if (menu && menu !== 'more' && menu !== 'all' && menu !== 'grid' && menu !== 'tables' &&
      button.hasAttribute('data-value')) void run(menu,button.dataset.value);
  },bind);
  root.addEventListener('focusin',context,{capture:true,signal});
  root.addEventListener('pointerdown',context,{capture:true,signal});
  root.addEventListener('click',context,{capture:true,signal});
  root.addEventListener('mouseup',() => { if (!grid && actions.enabled()) pasteStyle(); },bind);
  win.addEventListener('keydown',e => {
    if (e.isComposing || e.keyCode === 229 || !actions.enabled() || !(e.target instanceof win.Node)) return;
    const own = root.contains(e.target) || el.contains(e.target);
    if (!own && !(e.key === 'F1' && !mini && el.isConnected && !el.hidden &&
      e.target === shell.closest('.mi-root') && !shell.closest('.mi-inspector-memo'))) return;
    if (e.key === 'Escape' && (pop.matches(':popover-open') || host?.painter)) {
      hide();
      if (host) host.painter = undefined;
      refreshRibbons(ctx);
    } else if (!mini && (e.ctrlKey || e.metaKey) && e.altKey && e.code === 'Slash') {
      if (!e.repeat) {
        void run('tools');
        if (pop.matches(':popover-open')) pop.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
      }
    } else if (!mini && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key === 'F1') {
      if (!e.repeat) void run('collapse');
    } else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  },{capture:true,signal});
  if (legacy) shell.parentElement?.addEventListener('mi-ribbon-change', () => {
    if (collapsed()) hide();
    refresh();
    actions.strip();
  }, bind);
  showPane('home');
  refresh();
  // A compact journal bar has no visible formatting commands for the current selection.
  return { el, refresh, collapsed: () => bar ? !formatRow?.offsetWidth : collapsed(), run };
}
