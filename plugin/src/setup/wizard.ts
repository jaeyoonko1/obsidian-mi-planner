import type { App } from 'obsidian';
import type { Context } from '../contract';
import { completeStep, reopenGuide, steps, type GuideState, type Step } from '../core/firstFive';
import { ring } from '../ui/ring';
import { M, motionOff, play, still } from '../ui/spring';
import { drawIcons, icon } from '../util/dom';

// Only the bundled fresh layout, on the trust transition. Never close arbitrary settings or user windows.
export function finishTrust(app: App): void {
  const settings = (app as App & { setting?: {activeTab?: {id:string;containerEl:HTMLElement}; close?():void} }).setting;
  const tab = settings?.activeTab;
  if (tab?.id === 'community-plugins' && tab.containerEl?.isConnected &&
      tab.containerEl.ownerDocument !== app.workspace.containerEl.ownerDocument) settings?.close?.();
}

type Screen = 'day' | 'note' | 'kanban' | 'other';
type Action = 'day' | 'note' | 'kanban';
const buttons = { day:'일지 열기', note:'새 노트', kanban:'칸반 열기' };

function directions(screen: Screen, any: boolean): [string, string, Action | undefined, string[], string?][] {
  const day = screen !== 'day' ? 'day' : undefined;
  const note = screen !== 'note' ? 'note' : undefined;
  const board = any ? screen !== 'kanban' ? 'kanban' : undefined : day;
  return [
    ['오늘 일지에 한 줄 쓰기', '커서가 있는 줄에 오늘 한 일이나 할 일을 적고 Enter를 누르세요.', day, ['Enter']],
    ['그 줄을 할 일로 만들기', '↑를 눌러 적은 줄로 돌아간 뒤 누르세요. 할 일이 곧 이슈라 칸반과 구조에도 나타나요.', day, ['Ctrl','Shift','Enter'], '또는 위쪽 체크 단추'],
    ['노트를 쓰고 이슈와 연결하기', !any ? '노트를 쓴 뒤 그 제목으로 새 이슈를 만들어 이을 수 있어요.' :
      note ? '자세한 내용은 노트에 적고 방금 만든 할 일과 이으세요.' : '방금 만든 할 일을 고르면 노트와 이슈가 서로 이어져요.', note, ['Alt','I']],
    ['칸반에서 진행으로 옮기기', any ? '카드를 ‘진행’ 열로 끌어 놓으세요. 일지의 표시도 같이 바뀌어요.' :
      '옮길 할 일이 아직 없어요. 일지에서 하나 만들어 보세요.', board, []],
    ['Ctrl+K로 다시 찾기', '제목 몇 글자만 치면 일지, 노트, 이슈가 한꺼번에 나와요.', undefined, ['Ctrl','K'], '또는 왼쪽 위 찾기'],
  ];
}

function content(state: GuideState, screen: Screen, any: boolean, samples: boolean) {
  const count = `<span role="status">${state.done.length} / 5</span>`;
  if (state.done.length === steps.length) return `<div class="guide-finish">
    <header>${ring('done',0)}<h2>다 해 보셨어요</h2></header>
    <p>일지에 적은 한 줄이 할 일이 되고, 노트와 칸반까지 이어졌어요. 이 안내는 왼쪽 아래 도움말에서 다시 볼 수 있어요.</p>
    <footer><button type="button" class="btn ghost" data-guide="help">단축키 모두 보기</button>
    <button type="button" class="btn pri" data-guide="close">닫기</button></footer></div>`;
  if (state.folded) return `<button type="button" data-guide="expand" aria-label="처음 5분 안내 펼치기">
    <span aria-hidden="true" style="--mi-guide-angle:${state.done.length*72}deg"></span>처음 5분 ${count}</button>`;
  const rows = directions(screen, any);
  return `<header><h2>처음 5분</h2>${count}<span class="sp"></span>
    <button type="button" class="ib" data-guide="fold" aria-label="안내 접기" title="접기">−</button>
    <button type="button" class="ib" data-guide="close" aria-label="안내 닫기" title="닫기">${icon('x')}</button></header>
    <ol>${steps.map(n => {
      const [title, text, go, keys, hint] = rows[n-1];
      const open = state.active === n;
      const done = state.done.includes(n);
      const action = go ? `<button type="button" class="btn pri" data-go="${go}">${buttons[go]}</button>` :
        keys.map(key => `<kbd>${key}</kbd>`).join('') + (hint ? `<span>${hint}</span>` : '');
      return `<li><button type="button" data-step="${n}" aria-expanded="${open}">
        ${ring(done ? 'done' : 'todo',0)}${title}</button>${open ?
          `<div class="guide-detail">${text}${action ? `<div>${action}</div>` : ''}</div>` : ''}</li>`;
    }).join('')}</ol>
    <footer><button type="button" class="btn ghost" data-guide="sample">${samples ? '예시 데이터 지우기' : '예시 데이터로 둘러보기'}</button></footer>`;
}

export class FirstFive {
  private readonly panel: HTMLElement;
  private readonly mark: HTMLElement;
  private readonly win: Window;
  private state?: GuideState;
  private leaf?: HTMLElement;
  private target?: HTMLElement;
  private frame = 0;
  private timer = 0;
  private busy = false;
  private abort?: AbortController;
  private readonly changes = new MutationObserver(() => this.schedule());
  private readonly sizes = new ResizeObserver(() => this.schedule());
  private last = '';

  constructor(private doc: Document, private ctx: Context, private current: () => HTMLElement | null | undefined,
    private save: (state: GuideState) => void, private sample: (remove: boolean) => Promise<void>) {
    this.win = doc.defaultView!;
    this.panel = doc.createElement('aside');
    this.panel.className = 'mi-root mi-guide';
    this.panel.setAttribute('aria-label','처음 5분 안내');
    this.mark = doc.createElement('div');
    this.mark.className = 'mi-root mi-guide-mark';
    this.mark.setAttribute('aria-hidden','true');
  }

  show(state: GuideState) {
    this.state = state;
    if (state.closed) return;
    if (!this.abort) {
      this.abort = new AbortController();
      const { signal } = this.abort;
      this.doc.addEventListener('compositionstart', () => {
        this.cancelLine();
        this.schedule();
      }, {capture:true, signal});
      this.doc.addEventListener('compositionend', () => this.schedule(), {capture:true, signal});
      this.win.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', event => {
        if (event.matches) this.stopPulse();
      }, {signal});
      this.doc.addEventListener('scroll', () => this.schedule(), {capture:true, signal});
      this.win.addEventListener('resize', () => this.schedule(), {signal});
      this.panel.addEventListener('mousedown', e => e.preventDefault(), {signal});
      this.panel.addEventListener('click', e => this.click(e), {signal});
    }
    this.sync();
  }

  reopen() {
    const state = reopenGuide(this.state);
    this.show(state);
    this.save(state);
  }

  private cancelLine() {
    this.win.clearTimeout(this.timer);
    this.timer = 0;
  }

  line(editor: HTMLElement, hasText: () => boolean, enter: boolean) {
    if (!this.abort || this.state?.done.includes(1) || editor.ownerDocument !== this.doc) return;
    this.cancelLine();
    const check = () => {
      if (editor.isConnected && this.current()?.contains(editor) && !editor.classList.contains('le-composing') && hasText()) this.complete(1);
    };
    if (enter) check();
    else this.timer = this.win.setTimeout(check, 1500);
  }

  complete(step: Step) {
    if (!this.abort || !this.state) return;
    const next = completeStep(this.state, step);
    if (this.state === next) return;
    this.state = next;
    this.save(next);
    // Never re-enter a view while its editor or store is applying a change.
    queueMicrotask(() => {
      if (!this.abort) return;
      this.sync();
      const check = this.panel.querySelector(`[data-step="${step}"] .mi-ring, .guide-finish .mi-ring`);
      if (check) play(check,[{transform:'scale(.4)'},{transform:'none'}],M.pop);
    });
  }

  private click(event: MouseEvent) {
    const button = (event.target as Element).closest('button');
    if (!button || !this.state) return;
    const { guide, step, go } = button.dataset;
    if (go) return this.go(go as Action);
    if (guide === 'sample') return void this.toggleSample();
    if (guide === 'help') return this.ctx.action('help');
    const state = { ...this.state };
    if (step) state.active = state.active === Number(step) ? null : Number(step) as Step;
    if (guide === 'fold' || guide === 'expand') state.folded = guide === 'fold';
    if (guide === 'close') {
      state.closed = true;
      this.dispose();
      if (state.done.length < steps.length) this.ctx.notify('안내를 닫았어요. 왼쪽 아래 도움말에서 다시 열 수 있어요.');
    }
    this.state = state;
    this.save(state);
    this.sync();
  }

  private go(to: Action) {
    if (to !== 'note') return void this.ctx.open(to, to === 'day' ? this.ctx.today : undefined);
    const button = this.doc.querySelector<HTMLButtonElement>('#side [data-action=newnote]');
    if (button) button.click();
    else this.ctx.notify('새 노트 단추가 없어요. 왼쪽에서 MI 메뉴를 여세요.');
  }

  private hasSamples() {
    return Object.keys(this.ctx.data.state('sampleFiles', {}) ?? {}).length > 0;
  }

  private async toggleSample() {
    if (this.busy) return;
    this.busy = true;
    this.sync();
    try { await this.sample(this.hasSamples()); }
    catch { this.ctx.notify('예시 파일을 바꾸지 못했어요. 파일과 쓰기 권한을 확인하세요.'); }
    finally {
      this.busy = false;
      this.sync();
    }
  }

  schedule() {
    if (!this.abort || this.frame) return;
    this.frame = this.win.requestAnimationFrame(() => { this.frame = 0; this.sync(); });
  }

  sync() {
    if (!this.abort || !this.state) return;
    const leaf = this.current();
    if (!leaf || leaf.ownerDocument !== this.doc || !leaf.dataset.type?.startsWith('mi-') || !leaf.isConnected) {
      this.detach();
      return;
    }
    if (leaf !== this.leaf) {
      this.changes.disconnect();
      this.sizes.disconnect();
      this.leaf = leaf;
      this.changes.observe(leaf,{childList:true, subtree:true, attributes:true,
        attributeFilter:['data-type','data-ref','hidden','data-layout']});
      this.sizes.observe(leaf);
    }
    const today = leaf.querySelector<HTMLElement>(`.jr-day:not(.mi-ghost *):not(.first-past)[data-day="${this.ctx.today}"]`);
    const day = today?.getClientRects().length && !today.closest('[data-layout=week]') &&
      (!today.closest('.mi-jr') || today.closest('.mi-jr')?.getAttribute('data-ref') === 'day:'+this.ctx.today);
    const screen = day ? 'day' : leaf.querySelector('.mi-note-issue') ? 'note' :
      leaf.dataset.type === 'mi-kanban' ? 'kanban' : 'other';
    const any = this.ctx.data.issues.size > 0;
    const samples = this.hasSamples();
    const key = JSON.stringify([this.state, screen, any, samples]);
    const open = !this.panel.isConnected;
    if (open) this.doc.body.append(this.panel);
    if (key !== this.last) {
      this.last = key;
      const focus = this.panel.contains(this.doc.activeElement) ? (this.doc.activeElement as HTMLElement).dataset : undefined;
      this.panel.innerHTML = content(this.state, screen, any, samples);
      drawIcons(this.panel);
      if (focus) {
        const same = [...this.panel.querySelectorAll('button')].find(b =>
          b.dataset.step === focus.step && b.dataset.guide === focus.guide && b.dataset.go === focus.go);
        (same ?? this.panel.querySelector('button'))?.focus({preventScroll:true});
      }
      const detail = this.panel.querySelector('.guide-detail');
      if (detail && !open) play(detail,[{transform:'translateY(calc(-1 * var(--mi-px-6)))',opacity:0},{transform:'none',opacity:1}],M.size);
    }
    const sample = this.panel.querySelector<HTMLButtonElement>('[data-guide=sample]');
    if (sample) sample.disabled = this.busy;
    if (open) play(this.panel,[{opacity:0,transform:'scale(.94) translateY(var(--mi-px-8))'},{opacity:1,transform:'none'}],M.open);
    const step = this.state.folded || this.state.done.length === steps.length ? null : this.state.active;
    const visible = (root: Element, selector: string) => [...root.querySelectorAll<HTMLElement>(selector)].find(el => el.getClientRects().length);
    const target = step === 1 && day ? visible(today!,'.le-t') :
      step === 2 && day ? visible(leaf,'.jr-tools [data-cmd=promote], .jr-tools [aria-label="할 일로 만들기"]') :
      step === 3 ? visible(leaf,'[data-note-action=link]') :
      step === 4 && any ? visible(leaf,'[data-kb-doing] .kb-list') :
      step === 5 ? visible(this.doc.body,'#side [data-action=palette]') : undefined;
    this.highlight(target, step);
  }

  private stopPulse() {
    for (const animation of this.mark.getAnimations()) animation.cancel();
  }

  private highlight(target: HTMLElement | undefined, step: Step | null) {
    this.panel.classList.remove('guide-left','guide-top');
    if (target !== this.target) this.stopPulse();
    if (!target || !step || step === 1 && (target.textContent?.trim() || target.closest('.le-composing'))) {
      this.target = undefined;
      this.mark.remove();
      return;
    }
    const r = target.getBoundingClientRect();
    const column = step === 4;
    const line = step === 1;
    const repeat = this.target !== target;
    this.target = target;
    this.mark.dataset.point = String(step);
    const label = line ? '오늘 한 일이나 할 일을 적어 보세요' :
      column && !target.querySelector('[data-kb-card]') ? '카드를 여기로 끌어 놓으세요' : '';
    if (this.mark.textContent !== label) this.mark.textContent = label;
    if (!this.mark.isConnected) this.doc.body.append(this.mark);
    Object.assign(this.mark.style, {left:r.left+'px', top:r.top+'px', width:r.width+'px', height:r.height+'px'});
    const overlaps = () => {
      const panel = this.panel.getBoundingClientRect();
      return r.right > panel.left && r.left < panel.right && r.top + this.mark.offsetHeight > panel.top && r.top < panel.bottom;
    };
    if (overlaps()) {
      this.panel.classList.add('guide-left');
      if (overlaps()) this.panel.classList.add('guide-top');
    }
    if (repeat && !line && !motionOff(target) && !still(target)) {
      const pulse = play(this.mark,[{transform:'scale(1.25)',opacity:0},{transform:'none',opacity:1}],M.pop);
      pulse.effect?.updateTiming({iterations:2});
    }
  }

  private detach() {
    this.changes.disconnect();
    this.sizes.disconnect();
    this.stopPulse();
    for (const animation of this.panel.getAnimations({subtree:true})) animation.cancel();
    this.leaf = this.target = undefined;
    this.mark.remove();
    this.panel.remove();
    this.last = '';
  }

  dispose() {
    this.abort?.abort();
    this.abort = undefined;
    this.cancelLine();
    this.win.cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.detach();
  }
}
