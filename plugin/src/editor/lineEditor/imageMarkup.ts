import type { Context } from '../../contract';
import { escapeHtml } from '../../core/markdown/sanitize';
import { imagePresets, type EditorImage } from '../images';
import { button } from './markup';

function resource(ctx: Context, path: string): string {
  const candidate = path.startsWith('MI/') ? path : 'MI/첨부/' + (path.startsWith('files/') ? path.slice(6) : path);
  try {
    const url = ctx.data.resource(candidate);
    return /^(?:https?:|\/\/)/i.test(url) ? '' : url;
  } catch { return ''; }
}

export function imageBox(ctx: Context, image: EditorImage): string {
  const url = resource(ctx, image.path);
  const filename = escapeHtml(image.path.split('/').pop()!);
  const size = typeof image.width === 'number' ? image.width + 'px' : image.width === 'orig' ? '원본' : '자동';
  return '<div class="blkbox le-image"><div class="blkcap"><span class="le-image-name" title="' +
    filename + '">' + filename + '</span><span>· ' + size + '</span><span class="sp"></span>' +
    imagePresets.map(([value, label]) => button('width', label, ' data-width="' + value + '" aria-pressed="' +
      (String(image.width ?? 'auto') === value) + '"')).join('') + '</div>' +
    '<div class="le-image-frame">' + button('select-image', url ?
      '<img draggable="false" src="' + escapeHtml(url) + '" alt="' + escapeHtml(image.alt) +
        '"' + (typeof image.width === 'number' ? ' width="' + image.width + '"' : '') + '>' :
      '<span class="le-image-missing">이미지를 찾을 수 없어요. 첨부 파일 경로를 확인하세요.</span>',
      ' aria-label="이미지 선택 · ' + filename + '" aria-pressed="false"') +
    (url ? button('resize', '↘', ' class="le-image-handle" aria-label="이미지 크기 조절"') : '') + '</div></div>';
}
