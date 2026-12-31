import type { Row } from '../../core/markdown/serialize';
import { manualNumbers, preserveListStart, renumber } from '../keys';
import { childEnd } from '../fold';

export function bindBulletDrag(root: HTMLElement, signal: AbortSignal, rows: () => Row[],
  enabled: () => boolean, moved: (from: number, to: number) => void,
  allow: (from: number, to: number) => boolean) {
  const doc = root.ownerDocument;
  root.addEventListener('pointerdown', event => {
    const grip = (event.target as Element).closest<HTMLElement>('.le-m:has(> .bul, > .lnum)');
    if (!grip || event.button !== 0 || !event.isPrimary || !enabled() || (event.target as Element).closest('button')) return;
    const list = rows();
    const index = (el: Element) => list.findIndex(row=>row.id === Number(el.closest<HTMLElement>('[data-row]')?.dataset.row));
    const from = index(grip), parent = list[from];
    if (parent?.type !== 'line') return;
    const depth = parent.depth;
    const end = childEnd(list,from);
    const drag = new AbortController();
    const options = {signal:drag.signal};
    let marker: HTMLElement | undefined;
    function stop() {
      marker?.removeAttribute('data-line-drop');
      drag.abort();
      signal.removeEventListener('abort',stop);
    }
    function destination(e: PointerEvent) {
      marker?.removeAttribute('data-line-drop');
      const hit = doc.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>('.le-l');
      if (!hit || hit.closest('.le') !== root || rows() !== list || list[from] !== parent || !enabled()) return;
      let target = index(hit);
      while (target >= 0) {
        const row = list[target];
        if (row.type !== 'line' || row.depth < depth) return;
        if (row.depth === depth) break;
        target--;
      }
      if (target < 0 || target === from) return;
      const box = hit.getBoundingClientRect();
      const after = target !== index(hit) || e.clientY >= box.top+box.height/2;
      const to = after ? childEnd(list,target) : target;
      if (to >= from && to <= end) return;
      marker = hit;
      if (after) {
        for (let i = to-1; i >= target; i--) {
          const visible = root.querySelector<HTMLElement>('[data-row="'+list[i].id+'"]');
          if (visible) { marker = visible; break; }
        }
      }
      marker.dataset.lineDrop = after ? 'after' : 'before';
      return to;
    }
    event.preventDefault();
    grip.setPointerCapture(event.pointerId);
    signal.addEventListener('abort',stop,{once:true});
    grip.addEventListener('pointermove',destination,options);
    grip.addEventListener('pointercancel',stop,options);
    grip.addEventListener('lostpointercapture',stop,options);
    grip.addEventListener('pointerup',e=>{
      const to = destination(e);
      stop();
      if (to === undefined || childEnd(list,from) !== end || !allow(from,to)) return;
      const restore = manualNumbers(list,from);
      const endings = list.map(row=>row.eol);
      const first = Math.min(from,to);
      const prior = list[first];
      const branch = list.splice(from,end-from);
      const at = to > from ? to-branch.length : to;
      list.splice(at,0,...branch);
      preserveListStart(prior,list[first]);
      list.forEach((row,i)=>{row.eol = endings[i];});
      renumber(list,at);
      restore();
      moved(from,at);
    },options);
  },{signal});
}
