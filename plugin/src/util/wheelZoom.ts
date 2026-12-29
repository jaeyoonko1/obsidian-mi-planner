/** One notch of a mouse wheel sends about 100. A touchpad pinch sends many small steps, so they add up first. */
export function wheelSteps() {
  let sum = 0, last = 0;
  return (delta: number, mode: number, at: number): number => {
    const size = mode === 1 ? delta * 33 : mode === 2 ? delta * 100 : delta;
    if (at - last > 300 || Math.sign(size) !== Math.sign(sum)) sum = 0;
    last = at;
    sum += size;
    if (Math.abs(sum) < 60) return 0;
    const step = sum < 0 ? 1 : -1;
    sum = 0;
    return step;
  };
}

/** 60% to 300%. Obsidian's own commands go on without a limit. */
const levels = [-2.5, 6];

type Zoomable = { commands: { executeCommandById(id: string): boolean } };
export function zoomScreen(app: object, level: number, step: number): void {
  if (!step) return;
  const next = level + step / 2;
  if (step > 0 ? next > levels[1] : next < levels[0]) return;
  (app as Zoomable).commands.executeCommandById(step > 0 ? 'window:zoom-in' : 'window:zoom-out');
}

/** Obsidian has a command for the original size but no key for it. */
export function resetKey(event: KeyboardEvent): boolean {
  return event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey && !event.defaultPrevented && !event.isComposing &&
    (event.code === 'Digit0' || event.code === 'Numpad0') && !(event.target as Element | null)?.closest?.(slides);
}

const slides = '.mi-office, .pptx-viewer, .pptx-presenter';

/** Ctrl+wheel over an MI screen zooms the window like Ctrl+= and Ctrl+-. Presentations zoom their own slide. */
export function wheelZoom(zoom: (step: number) => void) {
  const steps = wheelSteps();
  return (event: WheelEvent) => {
    if (!event.ctrlKey || event.altKey || event.shiftKey || event.defaultPrevented) return;
    const target = event.target as Element | null;
    if (!target?.closest?.('.mi-root') || target.closest(slides)) return;
    event.preventDefault();
    zoom(steps(event.deltaY, event.deltaMode, event.timeStamp));
  };
}
