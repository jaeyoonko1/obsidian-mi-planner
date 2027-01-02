// The returned element owns the preview, including its temporary line beside a block.
export type MountPreview = (node:HTMLElement) => HTMLElement | undefined;

export function inputPreview(field:HTMLTextAreaElement, attached:()=>void, lost:()=>void) {
  const doc = field.ownerDocument;
  const node = doc.createElement('span');
  node.className = 'mi-input-preview';
  node.contentEditable = 'false';
  node.setAttribute('aria-hidden','true');
  const syllable = doc.createElement('span'), caret = doc.createElement('span');
  caret.className = 'mi-input-caret';
  node.append(syllable,caret);
  let part = '', owner:HTMLElement | undefined;
  let watch:MutationObserver | undefined, frame = 0;
  field.addEventListener('compositionupdate',event=>{ part = event.data; });
  field.addEventListener('compositionend',()=>{ part = ''; syllable.removeAttribute('data-composing'); });
  field.addEventListener('blur',clear);

  /** The page may still be settling, so the field keeps following the caret until the text is handed over. */
  function follow() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(follow);
    // A parent with a transform moves the origin of a fixed field, so only the distance counts.
    const to = caret.getBoundingClientRect(), from = field.getBoundingClientRect();
    if (to.left !== from.left) field.style.left = (parseFloat(field.style.left) || 0) + to.left - from.left + 'px';
    if (to.top !== from.top) field.style.top = (parseFloat(field.style.top) || 0) + to.top - from.top + 'px';
  }
  function clear() {
    if (!owner) return;
    watch?.disconnect();
    cancelAnimationFrame(frame);
    const parent = node.parentNode;
    owner.closest('.le')?.classList.remove('mi-previewing');
    owner.remove();
    // Range.insertNode splits the text at an interior caret.
    if (owner === node) parent?.normalize();
    owner = undefined;
    field.style.removeProperty('left');
    field.style.removeProperty('top');
  }
  function show(mount:MountPreview, editor?:HTMLElement) {
    if (!field.value || doc.activeElement !== field) return clear();
    const tail = part && field.value.endsWith(part) ? part : '';
    node.dataset.text = field.value.slice(0,field.value.length-tail.length);
    syllable.dataset.text = tail;
    syllable.toggleAttribute('data-composing',!!tail);
    if (!owner || !node.isConnected || editor && !editor.contains(node)) {
      const replacing = !!owner;
      clear();
      owner = mount(node);
      if (!owner) {
        if (replacing) lost();
        return;
      }
      attached();
      field.className = 'mi-first-input mi-root';
      field.removeAttribute('style');
      node.dispatchEvent(new Event('mi-resumed',{bubbles:true}));
      watch = new MutationObserver(()=>{
        if (!field.isConnected || doc.activeElement !== field) return clear();
        if (node.isConnected && !node.closest('[inert], [hidden], .mi-ghost') && node.getClientRects().length) return;
        clear();
        show(mount);
        if (!owner) lost();
      });
      const root = node.closest('.le')!;
      root.classList.add('mi-previewing');
      watch.observe(root,{childList:true,subtree:true,attributeFilter:['inert','hidden']});
      for (let el = root.parentElement; el; el = el.parentElement)
        watch.observe(el,{childList:true,attributeFilter:['hidden','inert','class','style']});
    }
    caret.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
    follow();
  }
  return {show,clear};
}
