import { isTypedDate } from '../core/dates';
import { bindTopLayerMotion } from '../ui/motion';

// Chromium emits change for each keyboard edit of a date segment.
export function bindDateInputs(host: HTMLElement, selector: string, signal: AbortSignal,
  commit: (input: HTMLInputElement) => void, unfinished?: (input: HTMLInputElement) => void): void {
  let typing: HTMLInputElement | undefined;
  const options = { signal, capture: true };
  host.addEventListener('keydown', event => {
    const input = event.target as HTMLInputElement;
    if (!input.matches(selector) || event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      input.value = input.defaultValue;
      input.blur();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      input.blur();
    } else typing = input;
  }, options);
  host.addEventListener('keyup', () => { typing = undefined; }, options);
  host.addEventListener('pointerdown', () => { typing = undefined; }, options);
  function finish(event: Event) {
    const input = event.target as HTMLInputElement;
    if (!input.matches(selector) || (event.type === 'change' && input === typing)) return;
    typing = undefined;
    if (input.matches(':disabled')) return;
    if (input.validity.badInput || input.value && !isTypedDate(input.value)) {
      // The picker and the typed year both pass through here on their way to a whole date.
      if (event.type === 'blur') unfinished?.(input);
    } else if (input.value !== input.defaultValue) commit(input);
  }
  host.addEventListener('change', finish, options);
  host.addEventListener('blur', finish, options);
}

// Use the browser's top layer so a narrow, scrolling dock cannot clip the choices.
export function bindPanelPopovers(root: HTMLElement, host: HTMLElement, signal: AbortSignal): void {
  const doc = host.ownerDocument;
  const win = doc.defaultView!;
  let current: { button: HTMLButtonElement; pop: HTMLElement } | undefined;

  function close(restore = false) {
    if (!current) return;
    const { button, pop } = current;
    current = undefined;
    button.setAttribute("aria-expanded", "false");
    if (pop.matches(":popover-open")) pop.hidePopover();
    if (restore) button.focus({ preventScroll: true });
  }

  function position() {
    if (!current) return;
    const { button, pop } = current;
    const rect = button.getBoundingClientRect();
    const gap = 6;
    const left = Math.min(button.dataset.panelAlign === "start" ? rect.left : rect.right - pop.offsetWidth, win.innerWidth - pop.offsetWidth - gap);
    const below = rect.bottom + gap;
    const above = below + pop.offsetHeight + gap > win.innerHeight;
    pop.classList.toggle("mi-above", above);
    const top = above ? rect.top - pop.offsetHeight - gap : below;
    pop.style.left = Math.max(gap, left) + "px";
    pop.style.top = Math.max(gap, Math.min(top, win.innerHeight - pop.offsetHeight - gap)) + "px";
  }

  function open(button: HTMLButtonElement) {
    const pop = button.nextElementSibling as HTMLElement;
    close();
    button.scrollIntoView({ block: "nearest", inline: "nearest" });
    current = { button, pop };
    button.setAttribute("aria-expanded", "true");
    bindTopLayerMotion(pop, () => {});
    pop.showPopover();
    position();
    const person = pop.querySelector<HTMLInputElement>('input:is([data-input=assignee],[data-input=requester])');
    if (person) {
      person.focus({preventScroll:true});
      person.select();
      return;
    }
    const first = pop.querySelector<HTMLElement>('[aria-pressed="true"]') ?? pop.querySelector<HTMLElement>("button");
    first?.focus({ preventScroll: true });
  }

  const options = { signal };
  win.addEventListener("resize", position, options);
  host.addEventListener("input", event => {
    if ((event.target as Element).matches(':is([data-input=assignee],[data-input=requester])')) position();
  }, options);
  host.addEventListener("scroll", position, { signal, capture: true });
  signal.addEventListener("abort", () => close(), { once: true });
  doc.addEventListener("pointerdown", event => {
    if (!current) return;
    const target = event.target as Element;
    if (!current.pop.contains(target) && !current.button.contains(target)) close();
    // A chip wins over an unfinished manual value on the same row.
    else if (target.closest("[data-panel-pop] [data-field]")) {
      const input = current.pop.querySelector<HTMLInputElement>('input[type=date]');
      if (input) input.value = input.defaultValue;
      event.preventDefault();
    }
  }, { signal, capture: true });
  doc.addEventListener("focusin", event => {
    if (current && !current.pop.contains(event.target as Node) && event.target !== current.button) close();
  }, options);
  host.addEventListener("click", event => {
    const target = event.target as Element;
    const button = target.closest<HTMLButtonElement>("[data-panel-open]");
    if (button) {
      if (current?.button === button) close(true);
      else open(button);
    } else if (target.closest("[data-panel-pop] [data-field]")) {
      close(true);
    }
  }, options);
  root.addEventListener("keydown", event => {
    const target = event.target as HTMLElement;
    if (event.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey || event.altKey ||
        target.closest("dialog,[data-inspector-memo]")) return;
    if (event.key === "Escape" && current) {
      event.preventDefault();
      event.stopPropagation();
      if (target.tagName === "INPUT") {
        const input = target as HTMLInputElement;
        input.value = input.defaultValue;
      }
      close(true);
      return;
    }
    if (event.key === "Enter" && current && target.matches("[data-panel-pop] input")) {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    if (target.closest("input,select,textarea,[contenteditable]")) return;
    if (current && ["ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp"].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      const choices = Array.from(current.pop.querySelectorAll<HTMLElement>("button,input"));
      const delta = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
      choices[(choices.indexOf(target) + delta + choices.length) % choices.length].focus();
      return;
    }
    const key = (/^Key[DURL]$/.test(event.code) ? event.code.slice(-1) : event.key).toLowerCase();
    const name = key === "d" ? "planned" : key === "u" ? "due" : key === "r" ? "requester" : key === "l" ? "level" : "";
    if (!name) return;
    const button = host.querySelector<HTMLButtonElement>('[data-panel-open="' + name + '"]');
    if (!button || button.matches(":disabled")) return;
    event.preventDefault();
    event.stopPropagation();
    open(button);
  }, options);
}
