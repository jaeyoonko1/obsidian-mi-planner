export interface Motion { duration: number; easing: string; delay?: number }

/** Bakes a spring into CSS linear(). `response` in seconds, `damping` 1 never overshoots. */
export function spring(response: number, damping: number): Motion {
  const w = 2 * Math.PI / response;
  const at = (t: number) => {
    if (damping >= 1) return 1 - (1 + w * t) * Math.exp(-w * t);
    const d = Math.sqrt(1 - damping * damping);
    return 1 - Math.exp(-damping * w * t) * (Math.cos(w * d * t) + damping / d * Math.sin(w * d * t));
  };
  let end = response;
  while (end < 2 && Math.abs(1 - at(end)) + Math.abs(1 - at(end - .03)) > .003) end += .02;
  const points = Array.from({ length: 41 }, (_, i) => i === 40 ? 1 : +at(end * i / 40).toFixed(4));
  return { duration: Math.round(end * 1000), easing: `linear(${points.join(',')})` };
}

/** Every screen uses these. Do not write another duration or curve next to a new animation. */
export const M = {
  page: spring(.44, 1), zoom: spring(.46, 1), open: spring(.32, .82), move: spring(.38, .9), pop: spring(.3, .55),
  out: { duration: 150, easing: 'cubic-bezier(.4,0,1,1)' }, fade: { duration: 170, easing: 'ease-out' },
  size: { duration: 220, easing: 'cubic-bezier(.22,1,.36,1)' },
} satisfies Record<string, Motion>;

const offClass = 'mi-motion-off';
const active = new WeakSet<Animation>();
export const motionOff = (el: Element) => el.ownerDocument.body.classList.contains(offClass);

export function applyMotion(doc: Document, enabled?: boolean) {
  if (!doc.body?.classList.toggle(offClass, enabled === false)) return;
  for (const animation of doc.getAnimations()) {
    if (active.has(animation) || animation.id === 'mi-slide') animation.finish();
  }
}

export const still = (el: Element) =>
  !!el.ownerDocument.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Plays once and leaves no inline or filled style behind. Reduced motion keeps only opacity. */
export function play(el: Element, frames: Keyframe[], how: Motion, id = ''): Animation {
  // A zero-length, unfilled effect preserves native finish/cancel ordering without painting a frame.
  const off = motionOff(el);
  const quiet = !off && still(el);
  const animation = off ? el.animate([], { duration: 0, id }) :
    el.animate(quiet ? frames.map(({ opacity }) => ({ opacity: opacity ?? 1 })) : frames,
    { ...(quiet ? { duration: 120, easing: 'linear' } : how), fill: 'both', id });
  active.add(animation);
  animation.onfinish = () => animation.cancel();
  return animation;
}

/** An inert picture of `el` for the way out. It never takes focus, input or ids. */
export function picture(el: HTMLElement, home: HTMLElement): HTMLElement {
  const copy = el.cloneNode(true) as HTMLElement;
  copy.classList.add('mi-ghost');
  copy.inert = true;
  copy.setAttribute('aria-hidden', 'true');
  copy.removeAttribute('id');
  for (const node of copy.querySelectorAll('[id]')) node.removeAttribute('id');
  for (const node of copy.querySelectorAll('[contenteditable]')) node.removeAttribute('contenteditable');
  const { scrollTop, scrollLeft } = el;
  home.append(copy);
  if (scrollTop) copy.scrollTop = scrollTop;
  if (scrollLeft) copy.scrollLeft = scrollLeft;
  return copy;
}

/** Plays the way out and removes the element, also when the animation is cancelled. */
export function leave(el: HTMLElement, frames: Keyframe[], how: Motion): void {
  const animation = play(el, frames, how);
  if (animation.playState === 'finished') el.remove();
  else animation.onfinish = animation.oncancel = () => el.remove();
}
