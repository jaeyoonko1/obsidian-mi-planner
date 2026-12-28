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
    <label>고급 애니메이션 <select name="advancedMotion"><option value="true">사용</option><option value="false">끄기</option></select></label>
    <button type="submit" class="btn pri">시작하기</button>
    <button type="submit" class="btn" name="demo">예시로 둘러보기</button>
    <button type="button" class="btn ghost" aria-expanded="false">더 보기</button>
    <div class="mi-options" hidden><label>시작 화면 <select name="start"></select></label>
    <label>밀도 <select name="density"></select></label></div>
    <span role="status"></span>`;
  const field = (name:string) => form.elements.namedItem(name) as HTMLInputElement;
  field('advancedMotion').value = String(settings.advancedMotion !== false);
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
        density:field('density').value,advancedMotion:field('advancedMotion').value === 'true',firstRunDone:true});
      await complete(options, event.submitter === demo);
      form.remove();
    } catch(error) {
      form.querySelector('[role=status]')!.textContent=error instanceof Error ? error.message : '설정을 저장하지 못했어요. 다시 시도하세요.';
      submit.forEach(button => button.disabled = false);
    }
  });
  return form;
}

export function motionQuestion(doc: Document, settings: MiSettings, save: (enabled: boolean) => Promise<void>) {
  if (!settings.firstRunDone || settings.advancedMotion !== undefined) return;
  const bar = doc.createElement('div');
  bar.className = 'mi-welcome mi-motion-question';
  bar.innerHTML = `<span>고급 애니메이션을 쓸까요? 화면이 부드럽게 움직입니다. 느리면 끄세요. 설정에서 언제든 바꿀 수 있어요.</span>
    <button type="button" class="btn pri" value="true">사용</button>
    <button type="button" class="btn" value="false">끄기</button><span role="status"></span>`;
  const buttons = bar.querySelectorAll('button');
  for (const button of buttons) button.onclick = async () => {
    buttons.forEach(el => el.disabled = true);
    try {
      await save(button.value === 'true');
      bar.remove();
    } catch (error) {
      console.error('MI Planner could not save motion settings.', error);
      bar.querySelector('[role=status]')!.textContent = '설정을 저장하지 못했어요. 다시 시도하세요.';
      buttons.forEach(el => el.disabled = false);
    }
  };
  return bar;
}
