import { Menu, type MenuItem } from 'obsidian';

export function command(menu: Menu, title: string | DocumentFragment, run: () => void, state: { checked?: boolean; disabled?: boolean } = {}): void {
  if (typeof title !== 'string') title.querySelector('kbd')?.classList.add('mi-menu-shortcut');
  menu.addItem(item => {
    item.setTitle(title).setDisabled(!!state.disabled).onClick(run);
    if (state.checked !== undefined) item.setChecked(state.checked);
  });
}

/** Native OS menus have no DOM surface. Only mark menus inserted by this call. */
export function showOwnedMenu(doc: Document, show: () => void, menu?: Menu, onHide?: () => void) {
  if (menu) swallowEscape(menu, doc, onHide);
  const existing = new Set(doc.querySelectorAll('.menu'));
  show();
  for (const el of doc.querySelectorAll<HTMLElement>('.menu')) if (!existing.has(el)) {
    el.classList.add('mi-overlay');
    // Obsidian routes menu arrows, but leaves ordinary input and editor shortcuts
    // at the old caret. Give the menu focus until its hide callback restores it.
    if (doc.activeElement?.closest('.mi-jr, .mi-root:has(#tl2), .le')) {
      el.tabIndex = -1;
      el.focus({preventScroll:true});
    }
  }
}

// Obsidian lets Escape through to the page, and misses it when a menu reopens right after a choice.
// A menu keeps one hide callback, so the caller's runs from here.
function swallowEscape(menu: Menu, doc: Document, onHide?: () => void): void {
  let open = true;
  const view = doc.defaultView!;
  const swallow = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    if (open) menu.hide();
  };
  view.addEventListener('keydown', swallow, true);
  menu.onHide(() => {
    open = false;
    setTimeout(() => view.removeEventListener('keydown', swallow, true));
    onHide?.();
  });
}

export function showMenu(menu: Menu, anchor: HTMLElement, event?: MouseEvent, restoreSelection?: () => void): void {
  const doc = anchor.ownerDocument;
  const rect = anchor.getBoundingClientRect();
  const focused = doc.activeElement as HTMLElement | null;
  anchor.setAttribute('aria-expanded', 'true');
  swallowEscape(menu, doc, () => {
    anchor.removeAttribute('aria-expanded');
    if (doc.activeElement === doc.body) {
      if (focused?.isConnected && focused !== doc.body) focused.focus({ preventScroll: true });
      else if (anchor.isConnected) anchor.focus({ preventScroll: true });
    }
    restoreSelection?.();
  });
  showOwnedMenu(doc, () => {
    if (event?.button === 2) menu.showAtMouseEvent(event);
    else menu.showAtPosition({ x: rect.left, y: rect.bottom }, doc);
  });
}

export function submenu(menu: Menu, title: string, anchor: HTMLElement, fill: (sub: Menu) => void, disabled = false): void {
  menu.addItem(item => {
    item.setTitle(title).setDisabled(disabled);
    // Some desktop builds expose this method without declaring it in the public types.
    const native = (item as MenuItem & { setSubmenu?(): Menu }).setSubmenu?.();
    const sub = native ?? new Menu();
    if (!native) item.setIcon('chevron-right').onClick(() => showMenu(sub, anchor));
    fill(sub);
  });
}
