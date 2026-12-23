import type { Context } from '../../contract';
import { inlineToHtml } from '../../core/markdown/inline';
import type { DocumentModel, EditableRow } from '../../core/markdown/serialize';
import type { foldPlan } from '../fold';
import { parseImage } from '../images';
import { renderReadonly } from '../readonlyBlocks';
import { imageBox } from './imageMarkup';
import { button } from './markup';

const marks = { '': 'none', ' ': 'todo', x: 'done', '*': 'star', '!': 'urgent' };
const check = '<svg class="i xs" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';

function marker(row: EditableRow): string {
  const mark = row.mark;
  if (mark === ' ' || mark === 'x') return button('done', mark === 'x' ? check : '',
    ' class="mbox' + (mark === 'x' ? ' done' : '') + '" title="Ctrl+1 표시 순환 · Ctrl+Enter 완료" aria-label="' +
    (mark === 'x' ? '완료 해제' : '완료') + '"');
  if (mark === '*' || mark === '!') return button('done', mark === '*' ? '★' : '!',
    ' class="' + (mark === '*' ? 'mstar' : 'murg') + '" aria-label="완료"');
  if (row.kind === 'n') return '<span class="lnum">' + row.number + '.</span>';
  if (row.kind === 'b') return '<span class="bul b' + Math.min(2, row.depth) + '"></span>';
  return '';
}

export function richText(row: EditableRow, ctx: Context): string {
  const autoSlides = ctx.officeEnabled !== false && !row.link && !row.kind.startsWith('h');
  const html = inlineToHtml(row.text, true, autoSlides).replace(/<button /g, '<button contenteditable="false" ');
  // Chromium needs an editable caret position after a trailing non-editable link.
  return /<\/button>(?:<\/(?:b|i|u|s|mark|span)>)*$/.test(html) ? html + '<br>' : html;
}

export function renderEditorRows(ctx: Context, model: DocumentModel, shown: ReturnType<typeof foldPlan>, withToc = false): string {
  return model.rows.map((row, index) => {
    if (shown[index].hidden) return '';
    if (row.type === 'raw') return '<div contenteditable="false">' + renderReadonly(row, true, withToc) + '</div>';
    const image = parseImage(row.text);
    const attrs = ' data-row="' + row.id + '" style="--mi-d:' + row.depth + '"';
    const fold = shown[index];
    const foldButton = fold.count ? button('fold', '▸', ' class="le-f' + (fold.closed ? ' closed' : '') +
      '" aria-expanded="' + !fold.closed + '" aria-label="' + (fold.closed ? '하위 줄 펴기' : '하위 줄 접기') + '"') : '';
    if (image) return '<div class="le-l blk" contenteditable="false"' + attrs + '>' + foldButton + imageBox(ctx, image) + '</div>';
    const chip = row.link ? button('issue', row.link, ' class="tchip" draggable="true" data-issue="' + row.link +
      '" title="연결된 이슈 · 상세 열기" aria-label="' + row.link + ' 상세"') : '';
    return '<div class="le-l k-' + row.kind + ' m-' + marks[row.mark] + '"' + attrs + '>' + foldButton +
      '<span class="le-m" contenteditable="false">' + marker(row) + '</span><div class="le-t">' +
      (richText(row,ctx) || '<br>') + '</div>' + chip +
      (fold.closed ? '<span class="fcnt" contenteditable="false">+' + fold.count + '</span>' : '') + '</div>';
  }).join('');
}
