import type { Context } from '../../contract';
import { escapeHtml } from '../../core/markdown/sanitize';
import { imagePaths, parseImage } from '../../core/markdown/image';
import { inlineToHtml } from '../../core/markdown/inline';
import { imagePresets, type EditorImage } from '../images';
import { button } from './markup';

function resource(ctx:Context, image:EditorImage, note:string, raw:string): string {
  for (const candidate of imagePaths(image.path,note,raw.startsWith('![['))) {
    try {
      const url = ctx.data.resource(candidate);
      if (url && !/^(?:https?:|\/\/)/i.test(url)) return url;
    } catch { /* Invalid or unavailable vault resource. Try the next local spelling. */ }
  }
  return '';
}

const missing = '이미지를 찾을 수 없어요. 첨부 파일 경로를 확인하세요.';

function picture(url:string,image:EditorImage,inline:boolean) {
  if (url) return '<img draggable="false" src="' + escapeHtml(url) + '" alt="' + escapeHtml(image.alt) +
    '"' + (typeof image.width === 'number' ? ' width="' + image.width + '"' : '') + '>';
  return inline ? '<span class="le-image-missing" data-label="'+missing+'"></span>' :
    '<span class="le-image-missing">'+missing+'</span>';
}

export function tablePictures(ctx:Context,note:string,text:string) {
  return inlineToHtml(text,false,false,raw=>{
    const image = parseImage(raw)!;
    return picture(resource(ctx,image,note,raw),image,false);
  });
}

export function imageBox(ctx:Context,image:EditorImage,note:string,raw:string,index?:number):string {
  const inline = index !== undefined;
  const url = resource(ctx,image,note,raw);
  const filename = escapeHtml(image.path.split('/').pop()!);
  const size = typeof image.width === 'number' ? image.width + 'px' : image.width === 'orig' ? '원본' : '자동';
  // Inline controls contribute exactly one object character to the editable range.
  const tool = (action:string,label:string,attrs:string) => button(action,inline ? '' : label,
    attrs + (inline ? ' data-label="'+label+'"' + (action === 'width' ? ' aria-label="'+label+'"' : '') : ''));
  const widths = imagePresets.map(([value,label])=>tool('width',label,' data-width="'+value+'" aria-pressed="' +
    (String(image.width ?? 'auto') === value) + '"')).join('');
  const control = button('select-image',picture(url,image,inline),
    ' aria-label="'+(url ? '이미지 선택 · ' + filename : missing)+'" aria-pressed="false"');
  const handle = url ? tool('resize','↘',' class="le-image-handle" aria-label="이미지 크기 조절"') : '';
  if (inline) return '<span class="le-image le-inline-image" contenteditable="false" data-picture="'+index+'">' +
    '<span hidden>\ufffc</span>'+control+'<span class="blkcap">'+widths+'</span>'+handle+'</span>';
  return '<div class="blkbox le-image"><div class="blkcap"><span class="le-image-name" title="' +
    filename + '">' + filename + '</span><span>· ' + size + '</span><span class="sp"></span>' +
    widths + '</div><div class="le-image-frame">' + control + handle + '</div></div>';
}
