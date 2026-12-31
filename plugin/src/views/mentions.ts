import type { Context, Mention, MentionText } from '../contract';
import { escapeHtml as esc } from '../core/markdown/sanitize';
import { findBody } from '../core/markdown/bodyFind';
import { mentionDay } from '../core/dates';
import { editorsFor } from '../editor/findDocuments';
import { flash } from '../ui/flash';
import { M, motionOff, play, still } from '../ui/spring';
import { drawIcons, icon } from '../util/dom';
import { notifyError } from './structure/dialogs';

const names = { note: '노트', journal: '일지', issue: '이슈' };
const icons = { note: 'file', journal: 'cal', issue: 'check' } as const;
const step = 10;
/** Notes left open in this session. A rename or refresh mounts the page again. */
const opened = new Set<string>();
/** Long text before the link would push the link itself out of the row. */
const tail = (text: string) => text.length > 32 ? '…' + text.slice(-30) : text;

function title(item: Mention, today: string): string {
  if (item.kind !== 'journal') return item.title;
  const [year, month, day] = item.date.split('-').map(Number);
  return (item.date.slice(0, 4) === today.slice(0, 4) ? '' : year + '년 ') + month + '월 ' + day + '일 일지';
}

async function follow(ctx: Context, doc: Document, item: Mention, text: MentionText | undefined, tab: boolean) {
  const id = ctx.data.documentIdAt?.(item.path);
  if (item.kind === 'journal' && tab) ctx.action('journal-file', item.date);
  else if (item.kind === 'journal') await ctx.open('day', item.date);
  else if (!id) return ctx.openFile(item.path);
  else await ctx.open('note', id);
  if (!text?.find) return;
  const win = doc.defaultView!;
  const frame = () => new Promise(resolve => win.requestAnimationFrame(resolve));
  for (let i = 0; i < 120; i++) {
    const editor = editorsFor(ctx.data, item.path).find(e => e.root.ownerDocument === doc && e.root.getClientRects().length);
    if (editor) {
      const hits = findBody(editor.text(), text.find, true);
      const hit = hits.find(h => h.line === text.line) ?? hits[0];
      if (!hit) return;
      // The page places its own cursor right after it opens.
      await frame(); await frame();
      editor.reveal(hit);
      const range = editor.range(hit, true);
      if (range) flash(range, true);
      return;
    }
    if (item.kind === 'issue') {
      const row = [...doc.querySelectorAll<HTMLElement>('.workspace-leaf.mod-active .mi-note .le-t')]
        .find(el => el.textContent?.includes(text.find));
      if (row) { row.scrollIntoView({ block: 'center' }); return; }
    }
    await frame();
  }
}

/** "이 노트를 언급한 곳" under a note. Returns nothing to show until another file links here. */
export function mountMentions(ctx: Context, doc: Document, id: string, path: () => string): { root: HTMLElement; refresh(): void; close(): void } {
  const root = doc.createElement('section');
  root.className = 'mi-mentions';
  root.hidden = true;
  root.innerHTML = '<button type="button" class="mn-head" aria-expanded="false">' + icon('chev', 'xs') +
    '<span>이 노트를 언급한 곳</span><b></b><small></small></button><div class="mn-list" hidden></div>';
  drawIcons(root);
  const source = ctx.data.mentions;
  if (!source) return { root, refresh() {}, close() {} };
  const head = root.querySelector<HTMLButtonElement>('.mn-head')!;
  const list = root.querySelector<HTMLElement>('.mn-list')!;
  let items: Mention[] = [], texts = new Map<string, MentionText | undefined>();
  list.hidden = !opened.has(id);
  head.setAttribute('aria-expanded', String(!list.hidden));
  let limit = step, drawn = 0, timer: ReturnType<typeof setTimeout> | undefined, closed = false, signature = '';

  async function draw(enter = false): Promise<void> {
    const turn = ++drawn;
    const shown = items.slice(0, limit), target = path();
    const found = await Promise.all(shown.map(item => source!.text(item.path, target).catch(() => undefined)));
    if (closed || turn !== drawn || list.hidden) return;
    const focused = list.contains(doc.activeElement) ? (doc.activeElement as HTMLElement).dataset.path : undefined;
    texts = new Map(shown.map((item, i) => [item.path, found[i]]));
    list.innerHTML = shown.map((item, i) => {
      const text = found[i];
      return '<button type="button" class="mn-row" data-path="' + esc(item.path) + '" title="' + esc(item.path) + '">' +
        icon(icons[item.kind]) + '<span class="mn-title">' + esc(title(item, ctx.today)) + '</span><span class="mn-text"><span>' +
        (text ? esc(tail(text.before)) + '<em>' + esc(text.label) + '</em>' + esc(text.after) : '속성에서 연결했어요.') + '</span>' +
        (text && text.lines > 1 ? '<small>외 ' + (text.lines - 1) + '줄</small>' : '') + '</span><time datetime="' + item.date + '">' +
        mentionDay(item.date, ctx.today) + '</time></button>';
    }).join('') + (items.length > limit ? '<button type="button" class="mn-more">' + (items.length - limit) + '곳 더 보기</button>' : '');
    drawIcons(list);
    if (focused) [...list.querySelectorAll<HTMLElement>('[data-path]')].find(el => el.dataset.path === focused)?.focus({ preventScroll: true });
    if (!enter) return;
    play(list, [{ transform: 'translateY(-6px)', opacity: 0 }, { transform: 'none', opacity: 1 }], M.fade);
    root.scrollIntoView({ block: 'nearest', behavior: motionOff(root) || still(root) ? 'auto' : 'smooth' });
  }

  function refresh(): void {
    if (closed) return;
    items = source!.find(path());
    root.hidden = !items.length;
    const next = JSON.stringify([path(), items]);
    if (next === signature) return;
    signature = next;
    root.querySelector('.mn-head b')!.textContent = String(items.length);
    root.querySelector('.mn-head small')!.textContent = (Object.keys(names) as Array<keyof typeof names>)
      .map(kind => [names[kind], items.filter(item => item.kind === kind).length] as const)
      .filter(([, count]) => count).map(([name, count]) => name + ' ' + count).join(' · ');
    if (!list.hidden) void draw();
  }

  root.addEventListener('click', event => {
    const button = (event.target as Element).closest('button');
    if (!button) return;
    if (button === head) {
      const open = list.hidden;
      list.hidden = !open;
      head.setAttribute('aria-expanded', String(open));
      opened[open ? 'add' : 'delete'](id);
      if (open) void draw(true);
      else { drawn++; limit = step; list.replaceChildren(); }
    } else if (button.classList.contains('mn-more')) {
      const first = limit;
      limit += 50;
      void draw().then(() => list.querySelectorAll<HTMLElement>('.mn-row')[first]?.focus({ preventScroll: true }));
    } else {
      const item = items.find(entry => entry.path === button.dataset.path);
      if (item) void follow(ctx, doc, item, texts.get(item.path), event.ctrlKey || event.metaKey)
        .catch(error => notifyError(ctx, error));
    }
  });
  const unwatch = source.watch(() => {
    clearTimeout(timer);
    // A closed pop-out window has no view, and its own timers fail.
    if (doc.defaultView) timer = setTimeout(refresh, 200);
    else unwatch();
  });
  const win = doc.defaultView!;
  let frame = 0;
  function schedule() {
    if (closed || frame) return;
    frame = win.requestAnimationFrame(()=>{
      frame = win.requestAnimationFrame(()=>{ frame = 0; refresh(); });
    });
  }
  schedule();
  return { root, refresh:schedule, close() {
    closed = true;
    win.cancelAnimationFrame(frame);
    clearTimeout(timer);
    unwatch();
    root.remove();
  } };
}
