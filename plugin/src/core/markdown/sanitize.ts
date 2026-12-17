export const SIZES: readonly number[] = [11, 13, 15, 18, 22, 28];
export const COLORS = ['#1f2430', '#d93025', '#e8710a', '#188038', '#1a73e8', '#7b1fa2', '#6b7280',
  '#e5484d', '#e8890c', '#2f9e5b', '#3b74e6'];
export const HIGHLIGHTS = ['#fff176', '#a5f3a5', '#a5d8ff', '#ffc9de', '#ffd8a8'];

export const escapeValue = (value: string | number): string => escapeHtml(String(value));

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;',
    '"': '&quot;', "'": '&#39;' }[char]!));
}

export function safeHref(value: string): string {
  return /^(?:https?:|mailto:|onenote:|ftp:)[^\s<>"\u0000-\u001f]+$/i.test(value) ? value : '';
}

export function safeImagePath(value: string): boolean {
  return !!value && !/^[\\/]|[:\\[\]|<>\x00-\x1f]/.test(value) &&
    !value.split('/').some(part => !part || part === '.' || part === '..') &&
    /\.(?:png|jpe?g|gif|webp|bmp|avif|ico)$/i.test(value);
}

export function palette(value: string, colors: readonly string[]): string {
  const canonical = value.trim().toLowerCase();
  return colors.includes(canonical) ? canonical : '';
}
