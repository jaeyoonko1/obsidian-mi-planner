import type { App, TFile } from 'obsidian';
import { loadDeck } from '../source/documents';
import { rasteriseSlide } from '../export/png';
import { parseSlideRef, resolveSlideRef } from './slideRef';

export async function preview(app:App,file:TFile,ref = '') {
  const {deck,pkg,policy} = await loadDeck(app,file);
  try {
    const number = resolveSlideRef(deck,parseSlideRef(ref));
    const slide = number === null ? undefined : deck.slides[(number ?? 1)-1];
    if (!slide) throw new Error('슬라이드 번호를 확인하세요.');
    const canvas = await rasteriseSlide(deck,slide,pkg,Math.min(1,720/deck.width,480/deck.height));
    canvas.dataset.slideIndex = String(slide.index);
    canvas.setAttribute('aria-hidden','true');
    if (!policy.copy || !policy.export) {
      canvas.addEventListener('contextmenu',event=>event.preventDefault());
      canvas.addEventListener('dragstart',event=>event.preventDefault());
    }
    return canvas;
  } finally { pkg.dispose(); }
}
