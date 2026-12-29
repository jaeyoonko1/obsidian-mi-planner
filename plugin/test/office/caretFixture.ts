import { openZip, writeZip } from '../../src/office/ooxml/zip';

/** Run in the page. Include pointer handling and the first frame with a visible caret. */
export function measureCaretClick(el: Element) {
  performance.clearMarks('wp70a:caret');
  el.addEventListener('pointerdown',event=>{
    const start = event.timeStamp;
    window.addEventListener('pointerup',()=>requestAnimationFrame(()=>setTimeout(()=>{
      if (document.querySelector('.pptx-caret:not(.is-hidden)')?.getBoundingClientRect().width)
        performance.mark('wp70a:caret',{detail:performance.now()-start});
    },0)),{once:true});
  },{once:true});
}

/** Keep the layout's title and empty body, with many small shapes below. */
export function caretFixture(basic: Uint8Array): Uint8Array {
  const zip = openZip(basic);
  const slide = (n: number) => 'ppt/slides/slide' + n + '.xml';
  const xml = (n: number) => new TextDecoder().decode(zip.read(slide(n))!);
  const encode = (text: string) => new TextEncoder().encode(text);
  const shapes = Array.from({length: 500}, (_, i) =>
    `<p:sp><p:nvSpPr><p:cNvPr id="${100+i}" name="sample ${i}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr><a:xfrm><a:off x="${100000+i%100*80000}" y="${6300000+Math.floor(i/100)*50000}"/>` +
    '<a:ext cx="30000" cy="30000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' +
    '<a:solidFill><a:schemeClr val="accent1"/></a:solidFill></p:spPr></p:sp>').join('');
  const first = xml(1).replace('합성 공정 보고', 'Alpha Bravo Charlie')
    .replace(/(<p:ph type="body"[^>]*\/>[\s\S]*?<p:txBody>)[\s\S]*?<\/p:txBody>/,
      '$1<a:bodyPr/><a:lstStyle/><a:p/></p:txBody>')
    .replace('</p:spTree>', shapes + '</p:spTree>');
  return writeZip(zip, new Map([
    [slide(1), encode(first)],
    [slide(4), encode(xml(4).replace('<a:t>1-2</a:t>', '<a:t/>'))],
  ]));
}
