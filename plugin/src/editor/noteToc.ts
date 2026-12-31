import type { Context } from '../contract';
import { escapeHtml } from '../core/markdown/sanitize';
import type { Heading } from '../core/tocSlash';
import { editorPreferences } from './ribbon';

export function tocLinks(headings: readonly Heading[]): string {
  return headings.map(({id,level,text}) => '<button type="button" data-toc-id="' + id +
    '" data-level="' + level + '" title="' + escapeHtml(text) + '">' + escapeHtml(text) + '</button>').join('');
}

export function tocBox(editable = false): string {
  const title = editable ? '<button type="button" data-toc-select aria-label="목차 블록 선택" title="목차 선택 · Delete로 삭제">목차</button>' : '목차';
  return '<nav class="mi-toc-block" aria-label="목차"><div class="mi-toc-cap">' + title +
    '<span>제목이 바뀌면 자동으로 갱신돼요</span></div><div data-toc-links></div></nav>';
}

interface Section { heads: Heading[]; jump(id:number): void }

export function createNoteToc(stack: HTMLElement, ctx: Context, signal: AbortSignal) {
  const doc = stack.ownerDocument;
  const win = doc.defaultView!;
  const scroller = stack.closest<HTMLElement>('.pscroll') ?? stack.parentElement!;
  const layout = doc.createElement('div');
  layout.className = 'mi-toc-layout';
  stack.before(layout);
  const rail = doc.createElement('aside');
  rail.className = 'mi-toc-rail';
  rail.setAttribute('aria-label','이 노트의 목차');
  rail.hidden = true;
  layout.append(stack,rail);
  const prefs = editorPreferences(ctx);
  let collapsed = prefs?.settings().tocHidden ?? false;
  const sections = new WeakMap<HTMLElement,Section>();
  let heads: Heading[] = [];
  let links = '';
  let targets: HTMLElement[] = [];
  let current: HTMLElement | null = null;
  let frame = 0;
  let jumped: {id:number; top:number} | undefined;

  function highlight(id?: number) {
    if (current && current.dataset.tocId === String(id)) return;
    current?.removeAttribute('aria-current');
    current = rail.querySelector('[data-toc-id="' + id + '"]');
    current?.setAttribute('aria-current','location');
    if (current && (current.offsetTop < rail.scrollTop ||
        current.offsetTop + current.offsetHeight > rail.scrollTop + rail.clientHeight)) {
      rail.scrollTop = current.offsetTop - rail.clientHeight / 2;
    }
  }
  function track() {
    if (frame || signal.aborted) return;
    frame = win.requestAnimationFrame(() => {
      frame = 0;
      const ribbon = layout.parentElement?.querySelector<HTMLElement>(':scope > .mi-ribbon');
      const inset = (ribbon?.offsetHeight ?? 0) + 12;
      const height = scroller.clientHeight;
      if (!height) return;
      layout.style.setProperty('--mi-toc-top',inset + 'px');
      layout.style.setProperty('--mi-toc-height',Math.max(0,height - inset - 12) + 'px');
      if (rail.hidden || collapsed || !rail.offsetWidth) return;
      // Following the caret below the ribbon may still move the page a little after a jump.
      if (jumped && Math.abs(jumped.top - scroller.scrollTop) <= inset) return highlight(jumped.id);
      jumped = undefined;
      const top = scroller.getBoundingClientRect().top + inset;
      let target = targets[0];
      for (const node of targets) {
        if (node.getBoundingClientRect().top <= top) target = node;
      }
      if (scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1)
        target = targets[targets.length-1];
      highlight(Number(target?.dataset.row));
    });
  }
  function renderRail() {
    current = null;
    rail.hidden = heads.length < 3;
    rail.classList.toggle('is-collapsed',collapsed);
    rail.innerHTML = rail.hidden ? '' : collapsed ? '<button type="button" data-toc-toggle>목차</button>' :
      '<div class="mi-toc-cap">이 노트<button type="button" data-toc-toggle aria-label="목차 숨기기" title="목차 숨기기">⟩</button></div>' + links;
    track();
  }
  function refresh() {
    const ordered = [...stack.querySelectorAll<HTMLElement>('.le')];
    if (stack.matches('.le')) ordered.unshift(stack);
    const next = ordered.flatMap(el => sections.get(el)?.heads ?? []);
    const changed = next.length !== heads.length || next.some((h,i) =>
      h.id !== heads[i].id || h.level !== heads[i].level || h.text !== heads[i].text);
    if (changed) {
      heads = next;
      links = tocLinks(heads);
      jumped = undefined;
      renderRail();
    }
    for (const el of stack.querySelectorAll<HTMLElement>('[data-toc-links]')) {
      if (changed || !el.hasChildNodes()) el.innerHTML = links || '<span>제목을 추가하면 여기에 표시돼요.</span>';
    }
    const ids = new Set(heads.map(h => h.id));
    targets = [...stack.querySelectorAll<HTMLElement>('.le-l:is(.k-h1,.k-h2,.k-h3)')]
      .filter(el => ids.has(Number(el.dataset.row)));
    if (jumped && !targets.some(el => Number(el.dataset.row) === jumped?.id)) jumped = undefined;
    track();
  }

  layout.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLElement>('[data-toc-toggle],[data-toc-id]');
    if (!button) return;
    if (button.hasAttribute('data-toc-toggle')) {
      collapsed = !collapsed;
      renderRail();
      void prefs?.update({tocHidden:collapsed}).catch(() => ctx.notify('목차 설정을 저장하지 못했어요. 다시 선택하세요.'));
      return;
    }
    const id = Number(button.dataset.tocId);
    for (const el of layout.querySelectorAll<HTMLElement>('.le')) {
      const section = sections.get(el);
      if (!section?.heads.some(h => h.id === id)) continue;
      section.jump(id);
      const target = el.querySelector<HTMLElement>('[data-row="' + id + '"]');
      if (target) {
        target.scrollIntoView({block:'start',inline:'nearest'});
        jumped = {id,top:scroller.scrollTop};
        highlight(id);
      }
      break;
    }
  },{signal});
  const resize = new win.ResizeObserver(track);
  resize.observe(scroller);
  resize.observe(stack);
  scroller.addEventListener('scroll',track,{signal,passive:true});
  signal.addEventListener('abort',() => { resize.disconnect(); win.cancelAnimationFrame(frame); },{once:true});
  return {
    refresh,
    update(el:HTMLElement, heads:Heading[], jump:Section['jump']) {
      sections.set(el,{heads,jump});
      if (layout.contains(el)) refresh();
    },
  };
}
