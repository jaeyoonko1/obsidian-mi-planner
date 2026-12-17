import { setMiIcon, type MiIcon } from '../ui/icons';
import { escapeValue as esc } from '../core/markdown/sanitize';

export { esc };

export const noteGlyph = (id: string, fallback: MiIcon = 'file') =>
  '<span data-note-icon="' + esc(id) + '" data-fallback="' + fallback + '" aria-hidden="true"></span>';

export const icon = (name: MiIcon, size = 's') => `<span data-host-icon="${name}" data-size="${size}" aria-hidden="true"></span>`;

export function drawIcons(root: HTMLElement): void {
  for (const el of root.querySelectorAll<HTMLElement>('[data-host-icon]')) {
    setMiIcon(el, el.dataset.hostIcon as MiIcon, el.dataset.size === 'xs' ? 'xs' : 's');
  }
}
