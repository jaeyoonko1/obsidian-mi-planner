import { isoWeek } from '../core/dates';
import type { JournalPlace } from '../core/journal/view';
import { leave, M, motionOff, picture, play, still } from '../ui/spring';

type Kind = 'slide' | number;

export function transition(from: JournalPlace, to: JournalPlace): [Kind, number] | undefined {
  const level = { month: 0, week: 1, day: 2 };
  const dir = level[to.view] - level[from.view];
  if (dir) return [Math.abs(dir) === 2 ? 2.4 : from.view === 'month' || to.view === 'month' ? 1.6 : 1.35, Math.sign(dir)];
  const period = (date: string) => from.view === 'month' ? date.slice(0, 7) : from.view === 'week' ? isoWeek(date).monday : date;
  if (period(from.date) !== period(to.date)) return ['slide', to.date > from.date ? 1 : -1];
}

function cancel(el: HTMLElement) {
  for (const animation of el.getAnimations()) animation.cancel();
}

export function slideThumb(thumb: HTMLElement, transform: string) {
  if (thumb.style.transform === transform) return;
  thumb.style.transform = transform;
}

/** Swap widths in one layout pass. Translate neighbours only, never scale the text. */
export function selectWeekColumn(host: HTMLElement, date: string) {
  const columns = [...host.querySelectorAll<HTMLElement>(':scope > .jr-day:not([hidden])')];
  const move = !motionOff(host) && !still(host);
  const before = move ? columns.map(col => col.getBoundingClientRect().left) : [];
  if (move) columns.flatMap(col => col.getAnimations()).forEach(animation => animation.cancel());
  for (const col of columns) col.classList.toggle('selected', col.dataset.day === date);
  if (!move) return;
  const after = columns.map(col => col.getBoundingClientRect().left);
  columns.forEach((col, i) => {
    const x = before[i] - after[i];
    if (x && col.dataset.day !== date) play(col, [{ transform: `translateX(${x}px)` }, { transform: 'none' }], M.move);
  });
}

export function journalMotion(main: HTMLElement) {
  const title = main.querySelector('h1')!;
  const sheet = () => main.querySelector<HTMLElement>(':scope > .jr-sheet:not(.mi-ghost, [hidden])');
  const ghosts = () => [...main.querySelectorAll<HTMLElement>(':scope > .jr-sheet.mi-ghost')];
  function box(page: HTMLElement, date: string) {
    if (page.dataset.layout === 'day') return;
    const cell = page.querySelector<HTMLElement>(`[data-day="${date}"]:not([hidden])`);
    if (!cell || !cell.offsetWidth) return;
    const a = cell.getBoundingClientRect(), v = main.getBoundingClientRect();
    const scale = v.width / main.offsetWidth;
    return `${(a.left + a.width / 2 - v.left) / scale}px ${(a.top + a.height / 2 - v.top) / scale - page.offsetTop}px`;
  }

  function stay(page: HTMLElement) {
    page.classList.remove('jr-leaving');
    page.inert = false;
  }

  function before(kind: Kind, dir: number, { date, view }: JournalPlace) {
    const page = sheet();
    if (!page || motionOff(page)) return;
    const { transform, opacity, transformOrigin } = getComputedStyle(page);
    const at = kind === 'slide' ? undefined : box(page, date);
    const live = page.classList.contains('jr-month') !== (view === 'month');
    const scroll = live ? [] : [...page.querySelectorAll('.jr-day-body')].map(col => col.scrollTop);
    // Query running effects together before inserting the picture or changing
    // the grid. getAnimations() synchronously resolves pending style changes.
    const targets: Element[] = [page, title];
    if (live) targets.push(...main.querySelectorAll(':scope > .jr-sheet[hidden]'));
    const animations = targets.flatMap(el => el.getAnimations());
    for (const animation of animations) animation.cancel();
    const old = ghosts();
    for (const ghost of old) {
      if (kind !== 'slide' || ghost.dataset.slide !== String(dir) || ghost !== old[old.length - 1]) ghost.remove();
    }
    // Month and days are two live sheets. Only a sheet that shows both sides needs a picture.
    const ghost = live ? page : picture(page, main);
    if (!live) {
      ghost.style.transformOrigin = transformOrigin;
      const columns = ghost.querySelectorAll('.jr-day-body');
      scroll.forEach((top, i) => { if (top) columns[i].scrollTop = top; });
      if (kind === 'slide') ghost.dataset.slide = String(dir);
    }
    return function after() {
      const next = sheet();
      if (!next) { if (!live) ghost.remove(); return; }
      stay(next);
      if (live) {
        page.classList.add('jr-leaving');
        page.inert = true;
      }
      const quiet = still(next);
      const incoming = [{ opacity: 0 }, { opacity: .8 }, { opacity: 1 }];
      const exit = { ...M.fade, duration: M.size.duration };
      const outgoing = [{ opacity: Math.max(.6, Number(opacity)) }, { opacity: .6 }, { opacity: 0 }];
      if (kind === 'slide') {
        const width = next.offsetWidth;
        const x = transform === 'none' ? 0 : new DOMMatrix(transform).m41;
        play(next, [{ transform: `translateX(${x + dir * width}px)`, opacity: quiet ? 0 : 1 },
          { transform: 'translateX(0)', opacity: 1 }], M.page);
        leave(ghost, [{ transform, opacity }, { transform: `translateX(${-dir * width}px)`, opacity: quiet ? 0 : 1 }], M.page);
      } else {
        const origin = at ?? box(next, date) ?? '50% calc(var(--jr-u) * 200)';
        ghost.style.transformOrigin = next.style.transformOrigin = origin;
        const [a, b] = dir > 0 ? [1 / kind, kind] : [kind, 1 / kind];
        play(next, [{ transform: `scale(${a})` }, { transform: 'scale(1)' }], M.zoom);
        play(next, incoming, M.fade);
        play(ghost, [{ transform }, { transform: `scale(${b})` }], M.zoom);
        if (live) {
          const fade = play(page, outgoing, exit);
          fade.onfinish = () => { stay(page); cancel(page); };
        } else leave(ghost, outgoing, exit);
      }
      const start = kind === 'slide' ? `translateX(calc(var(--jr-u) * ${dir * 18}))` :
        `scale(${dir > 0 ? .9 : 1.1})`;
      play(title, [{ transform: start }, { transform: 'none' }], kind === 'slide' ? M.page : M.zoom);
      play(title, incoming, M.fade);
    };
  }

  return { before, clear() {
    ghosts().forEach(ghost => ghost.remove());
    main.querySelectorAll<HTMLElement>(':scope > .jr-leaving').forEach(page => { stay(page); cancel(page); });
  } };
}
