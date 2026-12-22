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
  form.innerHTML = `<label>내 이름 <input name="user" placeholder="이름을 입력하세요" autocomplete="off" maxlength="80" size="16"></label>
    <button type="submit" class="btn pri">시작하기</button>
    <button type="submit" class="btn" name="demo">예시로 둘러보기</button>
    <button type="button" class="btn ghost" aria-expanded="false">더 보기</button>
    <div class="mi-options" hidden><label>시작 화면 <select name="start"></select></label>
    <label>밀도 <select name="density"></select></label></div>
    <span role="status"></span>`;
  const field = (name:string) => form.elements.namedItem(name) as HTMLInputElement;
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
    const name = field('user').value.trim();
    if (!name) {
      form.querySelector('[role=status]')!.textContent = '이름을 입력하세요.';
      field('user').focus();
      return;
    }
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
