import { type App } from 'obsidian';
import type { Data, Write } from '../contract';
import { DENSITIES, STARTS, readSettings, type MiSettings } from '../settings';
import sample from 'mi:sample';

const chart = 'MI/첨부/w03-edge-compare.png';

export async function insertSample(data: Data): Promise<void> {
  if (!data.resource(chart)) {
    const bytes = Uint8Array.from(atob(sample.image), char => char.charCodeAt(0));
    await data.attach(new Blob([bytes], { type: 'image/png' }), 'w03-edge-compare.png');
  }
  const pending = await Promise.all(Object.entries(sample.files).map(async ([path, text]): Promise<Write | null> =>
    await data.read(path) === null ? { path, text, expected: null } : null));
  const writes = pending.filter((entry): entry is Write => entry !== null);
  if (writes.length) await data.commit('합성 샘플 추가', writes);
}

// Only the bundled fresh layout, on the trust transition. Never close arbitrary settings or user windows.
export function finishTrust(app: App): void {
  const settings = (app as App & { setting?: {activeTab?: {id:string;containerEl:HTMLElement}; close?():void} }).setting;
  const tab = settings?.activeTab;
  if (tab?.id === 'community-plugins' && tab.containerEl?.isConnected &&
      tab.containerEl.ownerDocument !== app.workspace.containerEl.ownerDocument) settings?.close?.();
}

export function createWelcome(doc: Document, settings: MiSettings, hasContent: boolean,
  complete: (options: MiSettings, addSample: boolean) => Promise<void>): HTMLElement {
  const form = doc.createElement('form');
  form.className = 'mi-welcome';
  form.innerHTML = `<label>내 이름 <input name="user" autocomplete="off" maxlength="80" size="12"></label>
    <button type="submit" class="btn pri">시작하기</button>
    <button type="button" class="btn ghost" aria-expanded="false">더 보기</button>
    <div class="mi-options" hidden><label>시작 화면 <select name="start"></select></label>
    <label>밀도 <select name="density"></select></label>
    <label><input type="checkbox" name="sample"> 합성 샘플 넣기</label></div>
    <span role="status"></span>`;
  const field = (name:string) => form.elements.namedItem(name) as HTMLInputElement;
  field('user').value = settings.name;
  field('sample').checked = !hasContent;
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
  const submit = form.querySelector<HTMLButtonElement>('[type=submit]')!;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled=true;
    try {
      const options=readSettings({...settings,name:field('user').value.trim()||'나',start:field('start').value,
        density:field('density').value,firstRunDone:true});
      await complete(options,field('sample').checked);
      form.remove();
    } catch(error) {
      form.querySelector('[role=status]')!.textContent=error instanceof Error ? error.message : '설정을 저장하지 못했어요. 다시 시도하세요.';
      submit.disabled=false;
    }
  });
  return form;
}
