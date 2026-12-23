import { Menu } from 'obsidian';
import type { Context } from '../contract';
import { journalPath, newJournal } from '../core/journal/link';
import { flushEditor, mountEditor } from '../editor/LineEditor';
import { command, showMenu } from '../ui/menu';

export function mountTodayJournal(log: HTMLElement, ctx: Context, signal: AbortSignal, report: (error: unknown) => void) {
  const path = journalPath(ctx.today);
  const host = log.querySelector<HTMLElement>('#jrHost > div')!;
  const source = log.querySelector<HTMLElement>('#jrHost > pre')!;
  const format = log.querySelector<HTMLButtonElement>('[data-a=format]')!;
  const more = log.querySelector<HTMLButtonElement>('[data-a=journal-menu]')!;
  const doc = log.ownerDocument;
  let pinned = ctx.data.state('todayRibbonPinned', false);
  let floating = false;
  let version = 0;
  const update = () => {
    log.dataset.format = pinned ? 'pinned' : floating ? 'floating' : 'closed';
    format.ariaExpanded = String(pinned || floating);
    host.dispatchEvent(new Event('mi-ribbon-change'));
  };
  function pin(value: boolean) {
    pinned = value;
    floating = false;
    update();
    void ctx.data.remember('todayRibbonPinned', pinned).catch(report);
  }
  function close() {
    if (!floating) return;
    floating = false;
    update();
  }
  update();
  const ready = mountEditor(host, ctx, path, ctx, undefined, {
    collapsed: () => !pinned && !floating,
    toggle: () => floating ? close() : pin(!pinned),
    reveal: () => { if (!pinned && !floating) { floating = true; update(); } },
  }).then(cleanup => {
    if (signal.aborted) cleanup();
    else signal.addEventListener('abort', cleanup, {once:true});
  });
  void ready.catch(report);
  async function flush() {
    await ready;
    if (signal.aborted || !await flushEditor(host)) throw new Error('일지 편집을 저장한 뒤 다시 시도하세요.');
  }
  async function readRaw() {
    const current = ++version;
    const text = await ctx.data.read(path);
    if (!signal.aborted && current === version) source.textContent = text ?? newJournal(ctx.today);
  }
  async function toggleRaw() {
    if (source.hidden) {
      await flush();
      await readRaw();
    }
    host.hidden = !host.hidden;
    format.disabled = host.hidden;
    source.hidden = !host.hidden;
  }
  const off = ctx.data.subscribe(changed => {
    if (changed === path && !source.hidden) void readRaw().catch(report);
  });
  signal.addEventListener('abort', off, {once:true});
  format.addEventListener('mousedown', e => e.preventDefault(), {signal});
  format.addEventListener('click', () => {
    if (pinned) pin(false);
    else { floating = !floating; update(); }
  }, {signal});
  doc.addEventListener('pointerdown', e => {
    if (floating && !format.contains(e.target as Node) && !host.querySelector('.mi-ribbon')?.contains(e.target as Node)) close();
  }, {capture:true, signal});
  doc.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !floating || e.isComposing || e.keyCode === 229 || host.querySelector(':popover-open')) return;
    e.preventDefault();
    e.stopPropagation();
    close();
  }, {capture:true, signal});
  more.addEventListener('click', () => {
    const menu = new Menu();
    command(menu, '서식 도구 항상 보기', () => pin(!pinned), { checked: pinned });
    command(menu, source.hidden ? '원본 보기' : '편집으로 돌아가기', () => void toggleRaw().catch(report));
    if (ctx.data.journals.has(ctx.today)) {
      command(menu, '노트 탭으로 열기', () => void flush().then(() => ctx.open('day',ctx.today)).catch(report));
    }
    menu.addSeparator();
    command(menu, '단축키', () => ctx.action('help'));
    showMenu(menu, more);
  }, {signal});
  return flush;
}
