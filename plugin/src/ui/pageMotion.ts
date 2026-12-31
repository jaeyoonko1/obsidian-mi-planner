import type { Kind } from '../contract';
import { leave, M, motionOff, picture, play } from './spring';

const order: Kind[] = ['today', 'tasks', 'issues', 'kanban', 'structure', 'note'];
const entrance = 'mi-page-in';
const entering = new WeakMap<Element, Animation[]>();

// A leaf can disappear during revealLeaf. Keep the visible content and the space
// occupied by clipped rows, without mounting another editor or embedded document.
function snapshot(view: HTMLElement) {
  // Large views already have a live incoming animation. Avoid laying out a second
  // copy of a table or editor in the destination leaf during its first paint.
  if (view.getElementsByTagName('*').length >= 500) return;
  const bounds = view.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const offsets: [number, number][] = [];
  function visible(el: HTMLElement, clip: DOMRect): HTMLElement {
    const copy = el.cloneNode(false) as HTMLElement;
    if (el.scrollTop || el.scrollLeft) {
      copy.dataset.miScroll = String(offsets.length);
      offsets.push([el.scrollLeft, el.scrollTop]);
    }
    for (const node of el.childNodes) {
      if (node.nodeType !== 1) { copy.append(node.cloneNode()); continue; }
      const child = node as HTMLElement;
      if (child.matches('.mi-ghost, [hidden], iframe, embed, object, script')) continue;
      const r = child.getBoundingClientRect();
      if (!r.width && !r.height) {
        if (getComputedStyle(child).display === 'contents') copy.append(visible(child, clip));
        continue;
      }
      const left = Math.max(clip.left, r.left), top = Math.max(clip.top, r.top);
      const width = Math.min(clip.right, r.right) - left, height = Math.min(clip.bottom, r.bottom) - top;
      if (width <= 0 || height <= 0) {
        const space = el.ownerDocument.createElement('div');
        space.style.cssText = `flex:none;width:${r.width}px;height:${r.height}px`;
        copy.append(space);
      } else if (child.localName === 'svg') copy.append(child.cloneNode(true));
      else copy.append(visible(child, new DOMRect(left, top, width, height)));
    }
    return copy;
  }
  const frame = visible(view, bounds);
  const { transform, opacity } = getComputedStyle(view);
  return (home: HTMLElement) => {
    const ghost = picture(frame, home);
    ghost.classList.add('mi-page-out');
    ghost.style.transform = transform;
    for (const el of [ghost, ...ghost.querySelectorAll<HTMLElement>('[data-mi-scroll]')]) {
      const scroll = offsets[Number(el.dataset.miScroll)];
      if (scroll) el.scrollTo(...scroll);
    }
    leave(ghost, [{ opacity }, { opacity: 0, offset: .5 }, { opacity: 0 }], M.fade);
  };
}

export function pageMotion(source: HTMLElement | null, from: Kind | '', to: Kind) {
  if (!source || !from || from === to || !order.includes(from) || !order.includes(to) || motionOff(source)) return;
  const direction = Math.sign(order.indexOf(to) - order.indexOf(from));
  const fade = snapshot(source);
  return (target: HTMLElement | null) => {
    if (!target?.parentElement || !target.isConnected) return;
    for (const view of [source, target]) {
      view.parentElement?.querySelector(':scope > .mi-page-out')?.remove();
      for (const a of entering.get(view) ?? []) a.cancel();
      entering.delete(view);
    }
    if (source.ownerDocument === target.ownerDocument) fade?.(target.parentElement);
    // Avoid animating the query container of a large table. Updating its
    // transform can invalidate styles on every descendant on each frame.
    const layer = !fade && target.parentElement.id === 'host' ? target.parentElement : target;
    entering.set(target, [
      play(layer, [{ transform: `translateY(${direction * 24}px)` }, { transform: 'none' }], M.page, entrance),
      play(layer, [{ opacity: 0 }, { opacity: fade ? 0 : .5 }, { opacity: 1 }], M.fade, entrance),
    ]);
  };
}
