import type { Data } from '../contract';
import { type App } from 'obsidian';
import { DENSITIES, STARTS, readSettings, type MiSettings } from '../settings';

// Only the bundled fresh layout, on the trust transition. Never close arbitrary settings or user windows.
export function finishTrust(app: App): void {
  const settings = (app as App & { setting?: {activeTab?: {id:string;containerEl:HTMLElement}; close?():void} }).setting;
  const tab = settings?.activeTab;
  if (tab?.id === 'community-plugins' && tab.containerEl?.isConnected &&
      tab.containerEl.ownerDocument !== app.workspace.containerEl.ownerDocument) settings?.close?.();
}

export function createWelcome(doc: Document, settings: MiSettings,
  complete: (options: MiSettings, addSample: boolean) => Promise<void>): HTMLElement {
  const form = doc.createElement('form');
  form.className = 'mi-welcome';
  form.innerHTML = `<button type="submit" class="btn ghost">시작하기</button>
    <button type="submit" class="btn" name="demo">예시로 둘러보기</button>
    <button type="button" class="btn ghost" aria-expanded="false">더 보기</button>
    <div class="mi-options" hidden><label>내 이름 <input name="user" autocomplete="off" maxlength="80" size="16"></label>
    <label>시작 화면 <select name="start"></select></label>
    <label>밀도 <select name="density"></select></label></div>
    <span role="status"></span>`;
  const field = (name:string) => form.elements.namedItem(name) as HTMLInputElement;
  field('user').value = settings.name;
  for (const [name,labels] of [['start', STARTS], ['density', DENSITIES]] as const) {
    const sel=form.elements.namedItem(name) as HTMLSelectElement;
    for(const [value,text] of Object.entries(labels)) sel.createEl('option',{value,text});
    sel.value=settings[name];
  }
  const more = form.querySelector<HTMLButtonElement>('button[type=button]')!;
  const extras = form.querySelector<HTMLElement>('.mi-options')!;
  more.onclick = () => {
    extras.hidden = !extras.hidden;
    more.setAttribute('aria-expanded', String(!extras.hidden));
    more.textContent = extras.hidden ? '더 보기' : '접기';
  };
  const submit = form.querySelectorAll<HTMLButtonElement>('[type=submit]');
  const demo = form.querySelector<HTMLButtonElement>('button[name=demo]')!;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit[0].disabled) return;
    const name = field('user').value.trim() || settings.name || '나';
    submit.forEach(button => button.disabled = true);
    try {
      const options=readSettings({...settings,name,start:field('start').value,
        density:field('density').value,firstRunDone:true});
      await complete(options, event.submitter === demo);
      form.remove();
    } catch(error) {
      form.querySelector('[role=status]')!.textContent=error instanceof Error ? error.message : '설정을 저장하지 못했어요. 다시 시도하세요.';
      submit.forEach(button => button.disabled = false);
    }
  });
  return form;
}

export function startHint(doc: Document, data: Data, close: () => void) {
  const steps = [
    ['첫 줄 쓰기', '일지의 빈 줄에 오늘 할 일을 적으세요.'],
    ['할 일 만들기', '방금 쓴 줄에서 Ctrl+Shift+Enter를 누르세요.'],
    ['Ctrl+K', '찾기를 열어 방금 만든 할 일을 찾아보세요.'],
  ];
  const hint = doc.createElement('div');
  hint.className = 'mi-start-hint';
  const label = hint.createSpan({attr:{role:'status'}});
  const next = hint.createEl('button',{cls:'btn',attr:{type:'button'}});
  const dismiss = hint.createEl('button',{cls:'btn ghost',text:'닫기',attr:{type:'button','aria-label':'시작 안내 닫기'}});
  let index = 0;
  const ids = new Set(data.issues.keys());
  function show() {
    label.textContent = (index+1) + '/3 · ' + steps[index].join('　');
    next.textContent = index === 2 ? '완료' : '다음';
  }
  function advance() {
    if (++index === steps.length) finish();
    else show();
  }
  function typed(event: Event) {
    const editor = (event.target as Element).closest('.mi-jr .le');
    if (event.type === 'beforeinput' && !(event as InputEvent).inputType.startsWith('insert')) return;
    if (index || !editor || !hint.parentElement?.contains(editor) || (event as InputEvent).isComposing) return;
    // The editor consumes beforeinput and writes its own DOM. A native input
    // event only follows browser-managed edits such as IME composition.
    queueMicrotask(() => { if (!index && hint.isConnected && editor.textContent?.trim()) advance(); });
  }
  const unsubscribe = data.subscribe(path => {
    if (index === 1 && path.startsWith('MI/이슈/') && [...data.issues.keys()].some(id => !ids.has(id))) advance();
  });
  let finished = false;
  function finish() {
    if (finished) return;
    finished = true;
    unsubscribe();
    doc.removeEventListener('beforeinput', typed, true);
    doc.removeEventListener('compositionend', typed, true);
    hint.remove();
    close();
  }
  hint.addEventListener('mi-palette-open', () => { if (index === 2) finish(); });
  doc.addEventListener('beforeinput', typed, true);
  doc.addEventListener('compositionend', typed, true);
  next.onclick = advance;
  dismiss.onclick = finish;
  show();
  return { hint, finish };
}
