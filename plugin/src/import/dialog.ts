
import { isElement } from '../util/node';
import { setMiIcon, type MiIcon } from '../ui/icons';
import { bindTopLayerMotion } from '../ui/motion';
import { escapeValue as escapeHtml } from '../core/markdown/sanitize';

export { escapeHtml };
export const message = (error: unknown): string => error instanceof Error ? error.message : String(error);
export const icon = (name: MiIcon, size: 'xs' | 's' | 'lg' = 's') =>
  '<span data-mi-product-icon="' + name + '" data-size="' + size + '" aria-hidden="true"></span>';

export function hydrateIcons(root: ParentNode): void {
  for (const node of Array.from(root.querySelectorAll<HTMLElement>('[data-mi-product-icon]'))) {
    setMiIcon(node, node.dataset.miProductIcon as MiIcon, node.dataset.size as 'xs' | 's' | 'lg');
  }
}

export function dialog(title: string, glyph: MiIcon, subtitle = '') {
  const active = document.activeElement;
  const doc = active?.ownerDocument ?? document;
  const original = isElement(active) ? active : null;
  const overlay = doc.createElement('dialog');
  overlay.className = 'mi-root mi-product-dialog';
  overlay.setAttribute('aria-label', title);
  overlay.dataset.density = original?.closest<HTMLElement>('.mi-root')?.dataset.density ?? 'compact';
  overlay.innerHTML = '<div class="mod"><header class="mh">' + icon(glyph) + '<h2>' + escapeHtml(title) + '</h2>'
    + '<span class="meta">' + escapeHtml(subtitle) + '</span><span class="sp"></span>'
    + '<button type="button" class="ib" aria-label="닫기" data-close>' + icon('x') + '</button></header>'
    + '<div class="mb"></div><footer class="mf"></footer></div>';
  const content = overlay.querySelector<HTMLElement>('.mb')!;
  const footer = overlay.querySelector<HTMLElement>('.mf')!;
  const closeButton = overlay.querySelector<HTMLButtonElement>('[data-close]')!;
  let busy = false;
  const close = () => {
    if (!busy && overlay.open) overlay.close();
  };
  overlay.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  bindTopLayerMotion(overlay);
  overlay.addEventListener('close', () => {
    if (original?.isConnected) original.focus();
  }, { once: true });
  overlay.addEventListener('click', event => {
    const target = event.target as HTMLElement;
    if (target === overlay || target.closest('[data-close]')) close();
  });
  doc.body.append(overlay);
  hydrateIcons(overlay);
  overlay.showModal();
  return { content, footer, overlay, close, busy(value: boolean) { busy = value; closeButton.disabled = value; } };
}
