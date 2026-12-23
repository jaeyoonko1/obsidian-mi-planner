import { makeRow, type DocumentModel } from '../core/markdown/serialize';
import type { Data } from '../contract';
import { safeImagePath } from '../core/markdown/sanitize';

type ImageWidth = number | 'orig' | null;
export interface EditorImage { path: string; alt: string; width: ImageWidth }

const clamp = (width: number): number => Math.max(60, Math.min(2400, Math.round(width)));

export function parseImage(text: string): EditorImage | null {
  const wiki = /^!\[\[([^|\]]+)(?:\|(\d{1,4}|orig))?\]\]\s*$/.exec(text);
  const md = /^!\[([^\]]*)\]\((?:<([^>]+)>|([^)\s]+))\)(?:\{(?:width=(\d{1,4})|size=(small|orig))\})?\s*$/.exec(text);
  if (!wiki && !md) return null;
  let path = wiki ? wiki[1] : (md![3] || md![2]);
  try { path = decodeURIComponent(path); } catch { /* Keep literal '%' in local paths. */ }
  if (!safeImagePath(path)) return null;
  const width = wiki ? wiki[2] : md![4] || md![5];
  return { path, alt: md?.[1] || path.split('/').pop()!, width: width === 'orig' ? 'orig' :
    width === 'small' ? 240 : width ? clamp(Number(width)) : null };
}

export function removeImageRow(doc: DocumentModel, rowId: number): boolean {
  const index = doc.rows.findIndex(row => row.id === rowId);
  const row = doc.rows[index];
  if (row?.type !== 'line' || !parseImage(row.text)) return false;
  const next = doc.rows[index + 1];
  if (row.kind !== 'p' || row.mark || row.link || (next?.type === 'line' && next.depth > row.depth)) {
    row.text = '';
  } else doc.rows.splice(index, 1);
  return true;
}

// The gap is measured in the original document, before removing the source.
export function moveImageRow(doc: DocumentModel, rowId: number, gap: number): boolean {
  const { rows } = doc;
  const from = rows.findIndex(row => row.id === rowId);
  const row = rows[from];
  if (row?.type !== 'line' || !Number.isInteger(gap) || gap < 0 || gap > rows.length ||
      gap === from || gap === from + 1) return false;
  const text = row.text;
  const last = rows[rows.length - 1];
  if (!removeImageRow(doc, rowId)) return false;
  const retained = rows[from] === row;
  const moved = retained ? makeRow({ text }, doc.eol) : row;
  const to = gap > from && !retained ? gap - 1 : gap;
  rows.splice(to, 0, moved);
  // The final newline belongs to the document, even when the last row changes.
  const end = rows[rows.length - 1];
  if (last !== end) [last.eol, end.eol] = [end.eol || doc.eol, last.eol];
  return true;
}

export async function writeImageClipboard(doc: Document, text: string, img: HTMLImageElement | null): Promise<void> {
  const view = doc.defaultView!;
  const clipboard = view.navigator.clipboard;
  if (img?.naturalWidth && view.ClipboardItem && clipboard?.write) {
    try {
      const canvas = doc.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const context = canvas.getContext('2d');
      if (context) {
        context.drawImage(img, 0, 0);
        const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
        if (png) {
          await clipboard.write([new view.ClipboardItem({ 'text/plain': new Blob([text], { type: 'text/plain' }), 'image/png': png })]);
          return;
        }
      }
    } catch { /* Local resources or the clipboard may disallow PNG. Keep the embed usable. */ }
  }
  await clipboard.writeText(text);
}

export function imageMarkdown(path: string, width: ImageWidth = null): string {
  if (!safeImagePath(path)) throw new Error('이미지 경로를 확인하세요.');
  const size = typeof width === 'number' && Number.isFinite(width) ? String(clamp(width)) :
    width === 'orig' ? 'orig' : '';
  return '![[' + path + (size ? '|' + size : '') + ']]';
}

const extensions: Record<string, string> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp',
  'image/bmp': 'bmp', 'image/avif': 'avif', 'image/x-icon': 'ico',
};

export async function attachClipboardImage(data: Pick<Data,'attach'>, file: File): Promise<string> {
  const extension = extensions[file.type];
  if (!extension) throw new Error('지원하는 이미지 형식으로 다시 붙여넣으세요.');
  const base = (file.name || '붙여넣은 이미지').replace(/\.[^.]+$/, '').replace(/^[. ]+|[. ]+$/g, '') || '이미지';
  const path = await data.attach(file, base + '.' + extension);
  return imageMarkdown(path);
}

export const imagePresets = [['auto', '자동'], ['240', '240'], ['480', '480'], ['720', '720'], ['orig', '원본']] as const;
