import type { RecentFile } from '../contract';
import { ISSUE_STATUS_LABELS } from '../core/model';
import type { NativeHost } from '../host';
import type { MiSettings } from '../settings';
import { getStepIndex, rememberFocus } from '../views/palette';
import { esc } from '../util/dom';
import { drawNoteIcons, noteIconChanged, noteIcon, paintNoteIcon, setMiIcon } from './icons';
import { closeWithMotion, openWithMotion } from './motion';
import { coverTransform, shelfPreview, type ShelfFilter } from './recentShelfFlow';

const filters = { all: '전체', note: '노트', journal: '일지', issue: '이슈' };
const blockers = '.menu, .modal-container, .prompt, dialog[open], :popover-open, .mi-peek, .mi-find, ' +
  '.mi-root :is(.pop, .ov, .ftb, .le-link-complete, .le-link-popup):not([hidden])';

function ago(time: number) {
  const minutes = Math.floor((Date.now() - time) / 60000);
  if (minutes < 1) return '방금';
  if (minutes < 60) return minutes + '분 전';
  if (minutes < 1440) return Math.floor(minutes / 60) + '시간 전';
  return Math.floor(minutes / 1440) + '일 전';
}

export class RecentShelf {
  private readonly trigger = document.createElement('div');
  private readonly panel = document.createElement('section');
  private readonly cache = new Map<string, Promise<string>>();
  private readonly lifecycle = new AbortController();
  private readonly observer = new MutationObserver(() => this.sync());
  private readonly visible = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting || !this.panel.contains(entry.target)) continue;
      this.visible.unobserve(entry.target);
      const card = entry.target as HTMLElement;
      void this.preview(card, this.items[Number(card.dataset.index)]);
    }
  });
  private restoreFocus?: () => void;
  private enterTimer?: number;
  private exitTimer?: number;
  private items: RecentFile[] = [];
  private cards: HTMLButtonElement[] = [];
  private index = 0;
  private delta = 0;
  private lastWheel = 0;
  private drag?: { pointer: number; x: number; start: number; position: number };
  private dragged = false;

  constructor(private readonly host: NativeHost, private readonly activePath: () => string | undefined,
              private readonly settings: () => MiSettings,
              private readonly save: (filter: ShelfFilter) => Promise<void>) {
    const { panel, trigger } = this;
    trigger.className = 'mi-root mi-shelf-trigger';
    trigger.setAttribute('aria-hidden', 'true');
    panel.className = 'mi-root mi-shelf';
    panel.setAttribute('aria-label', '최근 노트');
    panel.setAttribute('role', 'dialog');
    panel.innerHTML = `<header><strong>최근 노트</strong><span data-count></span>
      <div class="mi-shelf-filters" role="group" aria-label="종류">${Object.entries(filters)
        .map(([key, name]) => `<button type="button" data-filter="${key}">${name}</button>`).join('')}</div>
      <kbd>Esc</kbd><button type="button" data-close aria-label="닫기"></button></header>
      <div class="mi-shelf-flow"></div><footer aria-live="polite"><strong></strong><span></span></footer>`;
    setMiIcon(panel.querySelector('[data-close]')!, 'x');
    const { signal } = this.lifecycle;
    document.addEventListener(noteIconChanged, () => {
      if (panel.isConnected) drawNoteIcons(panel, host.context.data);
    }, { signal });
    window.addEventListener('resize', () => this.sync(), { signal });
    this.observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    document.addEventListener('pointerdown', e => {
      window.clearTimeout(this.enterTimer);
      if (!panel.contains(e.target as Node)) this.close();
    }, { capture: true, signal });
    document.addEventListener('focusin', e => {
      if (panel.isConnected && !panel.contains(e.target as Node)) this.close();
    }, { signal });
    window.addEventListener('keydown', e => this.key(e), { capture: true, signal });
    trigger.onpointerenter = e => {
      window.clearTimeout(this.exitTimer);
      if (panel.isConnected || e.buttons || this.blocked()) return;
      this.enterTimer = window.setTimeout(() => {
        if (trigger.isConnected && !this.blocked()) this.open();
      }, 200);
    };
    trigger.onpointerleave = () => {
      window.clearTimeout(this.enterTimer);
      this.leave();
    };
    panel.onpointerenter = () => window.clearTimeout(this.exitTimer);
    panel.onpointerleave = () => this.leave();
    panel.onwheel = e => this.wheel(e);
    panel.onclick = e => this.click(e);
    panel.onpointerdown = e => {
      this.dragged = false;
      const card = this.cards[this.index];
      if (!e.isPrimary || e.button || !card?.contains(e.target as Node)) return;
      card.setPointerCapture(e.pointerId);
      this.drag = { pointer: e.pointerId, x: e.clientX, start: this.index, position: this.index };
    };
    panel.onpointermove = e => {
      const drag = this.drag;
      if (!drag || e.pointerId !== drag.pointer || (!this.dragged && Math.abs(e.clientX - drag.x) < 5)) return;
      this.dragged = true;
      panel.classList.add('is-dragging');
      drag.position = this.clamp(drag.start + (drag.x - e.clientX) / 80);
      this.layout(drag.position);
    };
    panel.onlostpointercapture = e => {
      if (!this.drag || this.drag.pointer !== e.pointerId) return;
      const { position } = this.drag;
      this.drag = undefined;
      panel.classList.remove('is-dragging');
      if (this.dragged) this.go(Math.round(position));
    };
    this.sync();
  }

  private blocked() {
    return document.body.matches('.mi-dragging, .mi-resizing, .is-grabbing') ||
      Array.from(document.querySelectorAll(blockers)).some(el => el.getClientRects().length > 0);
  }

  sync() {
    const fullscreen = document.body.classList.contains('is-fullscreen') ||
      (innerHeight >= screen.height - 1 && innerWidth >= screen.width - 1);
    if (this.settings().recentShelf && fullscreen) {
      if (!this.trigger.isConnected) document.body.append(this.trigger);
    } else if (this.trigger.isConnected) {
      window.clearTimeout(this.enterTimer);
      this.trigger.remove();
      this.close();
    }
  }

  dispose() {
    this.lifecycle.abort();
    this.observer.disconnect();
    this.visible.disconnect();
    window.clearTimeout(this.enterTimer);
    window.clearTimeout(this.exitTimer);
    this.trigger.remove();
    this.panel.remove();
    this.cache.clear();
  }

  private leave() {
    if (!this.panel.isConnected || this.drag) return;
    window.clearTimeout(this.exitTimer);
    this.exitTimer = window.setTimeout(() => this.close(true), 300);
  }

  private close(restore = false) {
    if (!this.panel.isConnected || this.panel.inert) return;
    window.clearTimeout(this.exitTimer);
    window.clearTimeout(this.enterTimer);
    this.visible.disconnect();
    this.drag = undefined;
    this.panel.classList.remove('is-dragging');
    closeWithMotion(this.panel);
    if (restore) this.restoreFocus?.();
    this.restoreFocus = undefined;
  }

  open() {
    if (!this.host.ready || (this.panel.isConnected && !this.panel.inert)) return;
    window.clearTimeout(this.exitTimer);
    this.restoreFocus = rememberFocus(document.activeElement as HTMLElement | null);
    document.body.append(this.panel);
    openWithMotion(this.panel);
    this.render(this.settings().recentShelfFilter, true);
  }

  private render(filter: ShelfFilter, initial = false) {
    const { data } = this.host.context;
    const { panel } = this;
    this.visible.disconnect();
    this.delta = 0;
    this.items = data.recentFiles(this.settings().recentShelfCount, filter === 'all' ? undefined : filter);
    const current = this.activePath();
    panel.querySelector('[data-count]')!.textContent = String(this.items.length);
    for (const button of panel.querySelectorAll<HTMLElement>('[data-filter]')) {
      button.setAttribute('aria-pressed', String(button.dataset.filter === filter));
    }
    const flow = panel.querySelector<HTMLElement>('.mi-shelf-flow')!;
    panel.querySelector('footer')!.hidden = !this.items.length;
    flow.innerHTML = this.items.map((item, index) => {
      const { kind, id, path, title } = item;
      const issue = kind === 'issue' && data.issues.get(id);
      const folder = path.split('/').slice(2, -1).pop();
      const meta = issue ? '이슈 · ' + ISSUE_STATUS_LABELS[issue.status]
        : kind === 'note' && folder ? folder + ' · 노트' : filters[kind];
      return `<button type="button" class="mi-shelf-card" data-index="${index}" data-kind="${kind}" tabindex="-1">
        <span class="mi-shelf-icon" aria-hidden="true"></span>
        <strong>${esc(title)}</strong><span class="mi-shelf-preview"></span>
        <span class="mi-shelf-meta"><span>${esc(meta)}</span><span>${path === current ? '지금' : ago(item.recent)}</span></span>
      </button>`;
    }).join('') || '<p>최근에 연 노트가 없어요. Ctrl+K 로 찾아 보세요.</p>';
    this.cards = Array.from(flow.querySelectorAll('button'));
    this.cards.forEach((card, i) => {
      const { kind, id } = this.items[i];
      const page = kind === 'note' && data.notes.get(id)?.page;
      const marker = card.querySelector<HTMLElement>('.mi-shelf-icon')!;
      const glyph = kind === 'journal' ? 'cal' : kind === 'issue' ? 'diamond' : page === 'html' ? 'code' : page === 'table' ? 'table' : 'file';
      if (kind === 'note') {
        marker.dataset.noteIcon = id;
        marker.dataset.fallback = glyph;
      }
      paintNoteIcon(marker, kind === 'note' ? noteIcon(data, id) : null, glyph);
      this.visible.observe(card);
    });
    if (!this.cards.length) panel.querySelector<HTMLButtonElement>('[aria-pressed=true]')!.focus();
    else this.go(initial && this.items[0].path === current ? 1 : 0);
  }

  private async preview(card: HTMLElement, item: RecentFile) {
    const { data } = this.host.context;
    const note = item.kind === 'note' && data.notes.get(item.id);
    const step = note && (note.step || data.issues.get(note.issue)?.step);
    if (step) {
      void getStepIndex(data).then(rows => {
        const ref = rows.find(row => row.step === step);
        const product = ref && data.plans.get(ref.plan)?.productName;
        if (product) card.querySelector('.mi-shelf-meta span')!.textContent = product + ' · 노트';
      }).catch(error => console.warn('MI Planner shelf product lookup failed', error));
    }
    const key = item.path + '\0' + item.mtime;
    let text = this.cache.get(key);
    if (!text) {
      text = data.read(item.path).then(source => shelfPreview(source ?? ''));
      if (this.cache.size >= 60) this.cache.delete(this.cache.keys().next().value!);
      this.cache.set(key, text);
    }
    try {
      card.querySelector('.mi-shelf-preview')!.textContent = await text;
    } catch (error) {
      this.cache.delete(key);
      console.warn('MI Planner shelf preview failed', item.kind, error);
      card.querySelector('.mi-shelf-preview')!.textContent = '본문을 읽지 못했어요. 노트를 다시 열어 보세요.';
    }
  }

  private clamp(index: number) {
    return Math.max(0, Math.min(this.items.length - 1, index));
  }

  private layout(position: number) {
    this.cards.forEach((card, i) => {
      const { transform, order, shade } = coverTransform(i - position);
      card.style.transform = transform;
      card.style.zIndex = String(order);
      card.style.setProperty('--mi-shelf-shade', String(shade));
    });
  }

  private go(index: number) {
    if (!this.items.length) return;
    this.index = this.clamp(index);
    this.layout(this.index);
    this.cards.forEach((card, i) => {
      card.tabIndex = i === this.index ? 0 : -1;
      card.setAttribute('aria-current', String(i === this.index));
    });
    this.panel.querySelector('footer strong')!.textContent = this.items[this.index].title;
    this.panel.querySelector('footer span')!.textContent = (this.index + 1) + ' / ' + this.items.length;
    this.cards[this.index].focus({ preventScroll: true });
  }

  private wheel(e: WheelEvent) {
    e.preventDefault();
    if (this.drag || e.ctrlKey) return;
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (e.timeStamp - this.lastWheel > 180 || d * this.delta < 0) this.delta = 0;
    this.lastWheel = e.timeStamp;
    this.delta += d;
    if (d && (e.deltaMode !== 0 || Math.abs(this.delta) >= 50)) {
      this.go(this.index + Math.sign(this.delta));
      this.delta = 0;
    }
  }

  private click(e: MouseEvent) {
    if (this.dragged && e.detail) return;
    const button = (e.target as Element).closest('button');
    if (!button) return;
    const filter = button.dataset.filter as ShelfFilter | undefined;
    if (filter) {
      this.render(filter);
      void this.save(filter).catch(error => {
        console.error('MI Planner shelf filter save failed', error);
        this.host.context.notify('필터를 저장하지 못했어요. 다시 선택하세요.');
      });
    } else if (button.hasAttribute('data-close')) this.close(true);
    else {
      const index = Number(button.dataset.index);
      if (e.ctrlKey || index === this.index) this.visit(index, e.ctrlKey);
      else this.go(index);
    }
  }

  private key(e: KeyboardEvent) {
    if (!this.panel.contains(e.target as Node) || this.panel.inert || e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') this.close(true);
    else if (this.drag) return;
    else if (e.key === 'Tab') {
      const controls = Array.from(this.panel.querySelectorAll<HTMLButtonElement>('button:not([tabindex="-1"])'));
      const current = controls.indexOf(document.activeElement as HTMLButtonElement);
      controls[(current + (e.shiftKey ? -1 : 1) + controls.length) % controls.length].focus();
    } else if (e.key === 'ArrowLeft') this.go(this.index - 1);
    else if (e.key === 'ArrowRight') this.go(this.index + 1);
    else if (e.key === 'Home') this.go(0);
    else if (e.key === 'End') this.go(this.items.length - 1);
    else if (e.key === 'Enter' && this.cards[this.index] === document.activeElement) this.visit(this.index, e.ctrlKey);
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  private visit(index: number, newTab: boolean) {
    const item = this.items[index];
    this.close();
    void this.host.open(item.kind === 'journal' ? 'day' : 'note', item.id, newTab).catch(error => {
      console.error('MI Planner shelf navigation failed', item.kind, error);
      this.host.context.notify('노트를 열지 못했어요. 파일 위치를 확인하세요.');
    });
  }
}
