import { Modal, PluginSettingTab, Setting, type Plugin } from 'obsidian';
import { readGuide, type GuideState } from './core/firstFive';
import { MI_THEMES } from './core/themes';
import { commandHistory } from './core/tocSlash';
import { shelfSettings, type ShelfFilter } from './ui/recentShelfFlow';
import type { AgentFiles } from './data/agents';
import type { UpdateBadge } from './ui/updateBadge';
import { unopenedInput } from './editor/newNoteFocus';

export type Density = 'compact' | 'normal' | 'cozy';
type LineSpacing = 'compact' | 'normal' | 'cozy';
type Start = 'today' | 'plan';
export interface MiSettings {
  name: string;
  start: Start;
  density: Density;
  lineSpacing: LineSpacing;
  listLine: number;
  journalLine: number;
  appearance?: 'system' | 'dark' | 'light';
  editorShortcuts: boolean;
  linkSelection: boolean;
  quickAddRemember: boolean;
  explorerVaultWide: boolean;
  explorerDrag: boolean;
  explorerAutoCreate: boolean;
  firstRunDone: boolean;
  firstFive?: GuideState;
  advancedMotion?: boolean;
  updateCheck: boolean;
  skipVersion: string;
  tocHidden: boolean;
  officeEnabled: boolean;
  recentShelf: boolean;
  recentShelfCount: number;
  recentShelfFilter: ShelfFilter;
  slashRecent: string[];
}

export const DENSITIES: Record<Density, string> = { compact: '촘촘', normal: '보통', cozy: '여유' };
const LINE_SPACINGS: Record<LineSpacing, string> = { compact: '촘촘', normal: '보통', cozy: '넓게' };
export const STARTS: Record<Start, string> = { today: '일지', plan: '제품 · Step' };

/** Row pitch in px at the normal text size. Density and wide screens scale it. */
export const LINE = { min: 18, max: 48, normal: 24 };
const linePitch = (value: unknown) => typeof value === 'number' && value >= LINE.min && value <= LINE.max ? value : LINE.normal;

export function readSettings(value: unknown): MiSettings {
  const data = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  return {
    ...shelfSettings(data),
    officeEnabled: data.officeEnabled !== false,
    name: typeof data.name === 'string' ? data.name : typeof data.me === 'string' ? data.me : '나',
    start: data.start === 'plan' ? 'plan' : 'today',
    density: data.density === 'normal' || data.density === 'cozy' ? data.density : 'compact',
    lineSpacing: data.lineSpacing === 'normal' || data.lineSpacing === 'cozy' ? data.lineSpacing : 'compact',
    listLine: linePitch(data.listLine),
    journalLine: linePitch(data.journalLine),
    appearance: data.appearance === 'system' || data.appearance === 'light' || data.appearance === 'dark' ? data.appearance : undefined,
    editorShortcuts: data.editorShortcuts !== false,
    linkSelection: data.linkSelection === true,
    quickAddRemember: data.quickAddRemember !== false,
    explorerVaultWide: data.explorerVaultWide === true,
    explorerDrag: data.explorerDrag !== false,
    explorerAutoCreate: data.explorerAutoCreate !== false,
    firstFive: readGuide(data.firstFive),
    firstRunDone: data.firstRunDone === true || data.setupComplete === true,
    advancedMotion: typeof data.advancedMotion === 'boolean' ? data.advancedMotion : undefined,
    updateCheck: data.updateCheck !== false,
    skipVersion: typeof data.skipVersion === 'string' ? data.skipVersion : '',
    tocHidden: data.tocHidden === true,
    slashRecent: commandHistory(data.slashRecent),
  };
}

const warning = '연결한 AI가 읽은 내용은 그 AI의 서버로 갑니다. 회사 노트에는 회사가 허용한 AI만 쓰세요.';
const limits = '이 규칙은 안내문입니다. 파일 접근을 막지는 못합니다.';

export async function agentSettings(root:HTMLElement, app:Plugin['app'], agents:AgentFiles, notify:(message:string)=>void) {
  const refresh = () => agentSettings(root,app,agents,notify);
  const fail = (error:unknown) => {
    console.warn('MI Planner could not apply AI file settings.',error instanceof Error ? error.name : 'unknown');
    notify(error instanceof Error && error.name==='Conflict' ? '미리보기 뒤 파일이 바뀌었어요. 미리보기를 다시 여세요.' :
      '연결 파일을 읽거나 바꾸지 못했어요. 파일과 쓰기 권한을 확인한 뒤 다시 시도하세요.');
  };
  try {
    const rows = await agents.preview();
    root.empty();
    root.createEl('p',{text:warning+' '+limits});
    root.createEl('p',{text:rows.map(row=>row.name+' · '+row.state).join(' / ')});
    function button(mode:'connect'|'disconnect', title:string) {
      const action = root.createEl('button',{text:title,attr:{type:'button'}});
      action.onclick = ()=>{
        const modal = new Modal(app);
        modal.containerEl.classList.add('mi-overlay');
        modal.setTitle('AI 도구 연결 · '+title);
        const body = modal.contentEl;
        body.createEl('p',{text:warning+' '+limits});
        for (const row of rows) {
          body.createEl('h4',{text:row.name+' · '+row.state});
          const text = mode==='connect' ? row.add : row.remove;
          if (text) {
            body.createEl('p',{text:mode==='connect' ? (row.remove ? '이 내용으로 구역을 바꿉니다.' : '이 내용을 추가합니다.') :
              row.disconnect===null ? '이 파일을 휴지통으로 옮깁니다.' : '이 구역을 지웁니다.'});
            body.createEl('pre',{text,cls:'mi-agent-preview'});
          } else body.createEl('p',{text:'이 파일은 그대로 둡니다.'});
        }
        const footer = body.createDiv({cls:'mf'});
        footer.createEl('button',{text:'취소',attr:{type:'button'}}).onclick=()=>modal.close();
        const apply = footer.createEl('button',{text:'적용',cls:'mod-cta',attr:{type:'button'}});
        apply.onclick = async()=>{
          apply.disabled = true;
          try { await agents.apply(rows,mode); }
          catch (error) { fail(error); }
          finally { modal.close(); await refresh(); }
        };
        modal.open();
      };
    }
    if (rows.some(row=>row.add)) button('connect',rows.some(row=>row.state==='업데이트 있음') ? '업데이트' : '연결하기');
    if (rows.some(row=>row.remove)) button('disconnect','연결 해제');
  } catch (error) {
    fail(error);
    root.empty();
    root.createEl('button',{text:'다시 읽기',attr:{type:'button'}}).onclick=refresh;
  }
}

interface SettingActions {
  backup?(root?:HTMLElement):void;
  agents():AgentFiles|undefined;
  updates: UpdateBadge;
  conflicts(): string[];
  settings(): MiSettings;
  update(change: Partial<MiSettings>): Promise<void>;
  openStructure(): void;
  openLink(url: string): void;
  usedSample(): boolean;
  sampleCount(): Promise<number>;
  removeSample(doc: Document): Promise<void>;
  addSample(): Promise<void>;
  rebuild(): Promise<void>;
  notify(message: string): void;
}

export class MiSettingTab extends PluginSettingTab {
  constructor(private readonly plugin: Plugin, private readonly actions: SettingActions) {
    super(plugin.app, plugin);
  }

  private saveName: () => Promise<void> = async () => undefined;
  private readonly leaving = () => this.saveName();

  hide(): void {
    unopenedInput.delete(this.leaving);
    void this.leaving().catch(() => this.actions.notify('이름을 저장하지 못했어요. 설정을 다시 여세요.'));
    this.saveName = async () => undefined;
    this.actions.backup?.();
    this.actions.updates.onChange = undefined;
  }

  display(): void {
    const actions = this.actions;
    const current = actions.settings();
    const { containerEl } = this;
    const failed = (error: unknown) => {
      console.error('MI Planner could not save settings.', error);
      actions.notify('설정을 저장하지 못했어요. 다시 시도하세요.');
    };
    const update = (change: Partial<MiSettings>) => void actions.update(change).catch(failed);
    containerEl.empty();
    containerEl.classList.add('mi-settings');
    const section = (name:string) => {
      const group = containerEl.createDiv({cls:'setting-group'});
      new Setting(group).setName(name).setHeading();
      return group.createDiv({cls:'setting-items'});
    };
    let items = section('시작');
    new Setting(items).setName('내 이름').setDesc('내 담당 이슈와 Step을 찾을 때 씁니다.').addText(text => {
      text.setValue(current.name);
      // Obsidian draws this page again after a save, which would take the keyboard away in the middle of a name.
      this.saveName = async () => { if (text.getValue() !== actions.settings().name) await actions.update({ name: text.getValue() }); };
      text.inputEl.addEventListener('blur', () => { void this.saveName().catch(failed); });
    });
    unopenedInput.add(this.leaving);
    const segment = <T extends string>(name:string, desc:string, choices:Record<T,string>, selected:string, save:(value:T)=>Promise<void>) => {
      const group = new Setting(items).setName(name).setDesc(desc).controlEl.createDiv({cls:'mi-setting-segment'});
      group.setAttribute('role','group');
      group.setAttribute('aria-label',name);
      const buttons = (Object.keys(choices) as T[]).map(key => {
        const button = group.createEl('button',{text:choices[key],attr:{type:'button','aria-pressed':String(key === selected)}});
        button.onclick = async () => {
          buttons.forEach(el => el.disabled = true);
          try {
            await save(key);
            buttons.forEach(el => el.setAttribute('aria-pressed',String(el === button)));
          } catch (error) {
            console.error('MI Planner setting change failed',name,error);
            actions.notify(name+' 변경에 실패했어요. 설치 및 설정을 확인하세요.');
          } finally { buttons.forEach(el => el.disabled = false); }
        };
        return button;
      });
    };
    segment('시작 화면','볼트를 열 때 처음 볼 화면을 고르세요.',STARTS,current.start,start => actions.update({start}));
    const samples = new Setting(items).setName('예시 데이터').setDesc('이미 있는 파일은 그대로 두고 빠진 예시를 추가합니다.');
    const add = samples.controlEl.createEl('button',{attr:{type:'button'}});
    const clear = samples.controlEl.createEl('button',{text:'예시 치우기',attr:{type:'button'}});
    const refreshSamples = async (operation?: () => Promise<void>) => {
      add.disabled = clear.disabled = true;
      try {
        try { if (operation) await operation(); }
        finally { clear.disabled = !await actions.sampleCount(); }
      } catch (error) {
        console.error('MI Planner sample operation failed.', error);
        actions.notify('예시 파일을 확인하지 못했어요. 색인과 쓰기 권한을 확인한 뒤 다시 시도하세요.');
      } finally {
        add.textContent = actions.usedSample() ? '예시 다시 넣기' : '예시 넣기';
        add.disabled = false;
      }
    };
    add.onclick = () => void refreshSamples(actions.addSample);
    clear.onclick = () => void refreshSamples(() => actions.removeSample(containerEl.ownerDocument));
    void refreshSamples();
    items = section('화면');
    const css = (this.app as unknown as {customCss?:{theme:string; setTheme?(name:string):void}}).customCss;
    if (typeof css?.setTheme === 'function') {
      segment('테마','볼트에 설치된 MI 테마를 적용합니다.',MI_THEMES,css.theme,async name => {
        if (!await this.app.vault.adapter.exists(this.app.vault.configDir+'/themes/'+name+'/theme.css')) {
          throw new Error('Missing installed theme '+name);
        }
        css.setTheme!(name);
      });
    } else new Setting(items).setName('테마').setDesc('Obsidian 설정 → 모양 → 테마에서 변경하세요.');
    segment('모양','밝기를 직접 고르거나 시스템을 따릅니다.',{system:'시스템',light:'라이트',dark:'다크'},current.appearance ?? 'system',appearance => actions.update({appearance}));
    segment('밀도','글자와 버튼, 줄 높이의 전체 크기를 바꿉니다.',DENSITIES,current.density,density => actions.update({density}));
    segment('줄 간격','노트 목록과 일지를 제외한 화면의 행 간격입니다.',LINE_SPACINGS,current.lineSpacing,lineSpacing => actions.update({lineSpacing}));
    const pitch = (name: string, key: 'listLine' | 'journalLine') => new Setting(items).setName(name)
      .setDesc(`${LINE.min}~${LINE.max} px · 보통 밀도 기준이며 기본값은 ${LINE.normal}px입니다.`)
      .addText(text => {
        const input = text.inputEl;
        Object.assign(input, { type: 'number', min: String(LINE.min), max: String(LINE.max), step: '1' });
        input.setAttribute('aria-label', name);
        text.setValue(String(current[key])).onChange(value => {
          // A half-typed number is out of range. Keep the last good one on screen until it is complete.
          if (value !== '' && linePitch(+value) === +value) update({ [key]: +value });
        });
        input.addEventListener('blur', () => {
          const value = input.value === '' ? LINE.normal : Math.min(LINE.max, Math.max(LINE.min, +input.value));
          text.setValue(String(value));
          if (value !== actions.settings()[key]) update({ [key]: value });
        });
      });
    pitch('노트 목록 줄 높이', 'listLine');
    pitch('일지 줄 높이', 'journalLine');
    new Setting(items).setName('고급 애니메이션')
      .setDesc('화면과 창이 부드럽게 움직이고 배경이 흐려집니다. 끄면 바로 바뀝니다.')
      .addToggle(toggle => toggle.setValue(current.advancedMotion !== false).onChange(advancedMotion => update({ advancedMotion })));
    new Setting(items).setName('전체화면 최근 노트').setDesc('화면 아래에 포인터를 두면 최근 노트를 표시합니다.')
      .addToggle(toggle => toggle.setValue(current.recentShelf).onChange(recentShelf => update({ recentShelf })));
    const count = new Setting(items).setName('최근 노트 카드 수').setDesc(current.recentShelfCount + '장');
    count.addSlider(slider => slider.setLimits(5, 15, 1).setValue(current.recentShelfCount).setDynamicTooltip()
      .onChange(recentShelfCount => {
        count.setDesc(recentShelfCount + '장');
        update({ recentShelfCount });
      }));
    items = section('편집');
    new Setting(items).setName('프레젠테이션 편집기').setDesc('PPTX와 POTX 파일을 엽니다. 플러그인을 다시 켜면 적용됩니다.')
      .addToggle(toggle => toggle.setValue(current.officeEnabled).onChange(officeEnabled => update({ officeEnabled })));
    new Setting(items).setName('줄 편집 단축키').setDesc('Ctrl·Alt 단축키를 사용합니다.').addToggle(toggle => toggle
      .setValue(current.editorShortcuts).onChange(editorShortcuts => update({ editorShortcuts })));
    new Setting(items).setName('글을 고르고 Ctrl+K를 누르면 링크 넣기')
      .setDesc('노트와 일지에서 글을 고르지 않으면 찾기를 열어요.')
      .addToggle(toggle => toggle.setValue(current.linkSelection).onChange(linkSelection => update({ linkSelection })));
    const conflicts = actions.conflicts();
    if (conflicts.length) new Setting(items).setName('Obsidian과 겹치는 단축키').setDesc(conflicts.join(' · '));
    new Setting(items).setName('볼트 전체에 적용').setDesc('기본 범위는 MI/노트 아래입니다. 켜면 다른 폴더에도 이름 동기화와 자동 생성 설정이 적용됩니다.')
      .addToggle(toggle => toggle.setValue(current.explorerVaultWide).onChange(explorerVaultWide => update({ explorerVaultWide })));
    new Setting(items).setName('노트 위로 끌어 넣기').setDesc('대상 노트를 폴더 노트로 바꾸고 끌어온 노트를 그 아래에 넣습니다.')
      .addToggle(toggle => toggle.setValue(current.explorerDrag).onChange(explorerDrag => update({ explorerDrag })));
    new Setting(items).setName('새 폴더에 폴더 노트 자동 생성').setDesc('새 폴더에 이름이 같은 노트를 만듭니다.')
      .addToggle(toggle => toggle.setValue(current.explorerAutoCreate).onChange(explorerAutoCreate => update({ explorerAutoCreate })));
    items = section('이슈와 일지');
    new Setting(items).setName('최근 제품 기억').setDesc('이슈와 노트를 함께 만들 때 마지막 제품을 표시합니다.').addToggle(toggle => toggle
      .setValue(current.quickAddRemember).onChange(quickAddRemember => update({ quickAddRemember })));
    new Setting(items).setName('수준·필드·위치 규칙').setDesc('구조에서 이슈의 계층과 분류를 정합니다.').addButton(button => button.setButtonText('구조 열기').onClick(actions.openStructure));
    actions.backup?.(section('백업'));
    items = section('자료와 업데이트');
    new Setting(items).setName('색인').setDesc('목록이나 검색에서 빠진 파일을 다시 읽습니다.').addButton(button => button.setButtonText('색인 다시 만들기').onClick(async () => {
      button.setDisabled(true);
      try { await actions.rebuild(); }
      catch (error) {
        console.error('MI Planner could not rebuild its index.', error);
        actions.notify('색인을 다시 만들지 못했어요. 볼트 상태를 확인하세요.');
      } finally { button.setDisabled(false); }
    }));
    new Setting(items).setName('AI 도구 연결').setDesc('볼트의 안내 파일을 미리 보고 연결하거나 해제합니다.');
    const agents = actions.agents();
    if (agents) void agentSettings(items.createDiv({cls:'mi-agent-settings'}),this.app,agents,actions.notify);
    else items.createEl('p',{text:'색인을 만든 뒤 설정을 다시 여세요.'});
    const { updates } = actions;
    const version = new Setting(items).setName('버전');
    version.addButton(button => {
      updates.onChange = () => {
        const { state, checking, updating } = updates;
        const detail = state?.kind === 'nogit' ? 'Git으로 설치하지 않아 자동 업데이트를 쓸 수 없습니다'
          : state?.kind === 'available' ? state.latest + ' 사용 가능'
          : state?.kind === 'current' ? '최신 버전입니다'
          : state?.kind === 'error' ? '확인하지 못했습니다' : '';
        version.setDesc(this.plugin.manifest.version + (detail ? ' · ' + detail : ''));
        button.setDisabled(checking || updating).setButtonText(checking ? '확인 중…' : updating ? '업데이트 중…'
          : state?.kind === 'nogit' ? '릴리스 페이지' : state?.kind === 'available' ? '업데이트' : '지금 확인');
      };
      updates.onChange();
      button.onClick(() => {
        if (updates.state?.kind === 'nogit') actions.openLink('https://github.com/jaeyoonko1/obsidian-mi-planner/releases/latest');
        else if (updates.state?.kind === 'available') void updates.install();
        else void updates.check();
      });
    });
    if (updates.state?.kind !== 'nogit') new Setting(items).setName('새 버전 자동 확인')
      .setDesc('12시간마다 Git으로 확인합니다. 새 버전이 있으면 상태 표시줄에 작게 표시합니다.')
      .addToggle(toggle => toggle.setValue(current.updateCheck).onChange(updateCheck => update({ updateCheck })));
    const adapter = this.app.vault.adapter;
    const path = 'getBasePath' in adapter && typeof adapter.getBasePath === 'function' ? String(adapter.getBasePath()) : this.app.vault.getName();
    new Setting(items).setName('볼트 경로').setDesc(path);
    const guide = new Setting(items).setName('MI_Planner에서 가져오기')
      .setDesc('원본과 Obsidian을 닫은 후 새 설치 폴더에서 미리보기를 실행하세요. ');
    const command = 'python ".\\tools\\migrate\\mi_planner_to_obsidian.py" --src "원본 폴더" --vault "' + path.replace(/"/g,'') + '"';
    const link = guide.descEl.createEl('a', { text:'README 열기', href:'#mi-migrate' });
    link.onclick = event => {
      event.preventDefault();
      const modal = new Modal(this.app);
      modal.containerEl.classList.add('mi-overlay');
      modal.setTitle('README · MI_Planner에서 옮기기');
      const body = modal.contentEl;
      body.createEl('p', {text:'1. 원본을 백업하고 MI_Planner와 Obsidian을 종료하세요.'});
      body.createEl('p', {text:'2. 새 ZIP을 푼 폴더에서 명령 프롬프트를 열고 원본 폴더를 실제 위치로 바꿔 실행하세요. Python 3.9 이상이 필요합니다.'});
      body.createEl('code', {text:command});
      body.createEl('p', {text:'3. 미리보기 건수를 확인하고 명령 끝에 --apply를 붙이세요. 변경된 파일은 건너뜁니다. 보관 폴더에 원본 DB 사본이 생기므로 외부 공유하지 마세요.'});
      body.createEl('p', {text:'4. 볼트를 다시 열어 구조, 일지, 노트를 확인하세요. 자세한 절차는 설치 폴더의 tools/migrate/README.md에 있습니다.'});
      modal.open();
    };
    guide.addButton(button => button.setButtonText('명령줄 복사').onClick(async () => {
      try {
        await navigator.clipboard.writeText(command);
        actions.notify('미리보기 명령을 복사했어요. 원본 폴더를 바꿔 실행하세요.');
      } catch (error) {
        console.warn('Cannot copy migration command', error);
        actions.notify('복사할 수 없어요. README에서 명령을 직접 선택하세요.');
      }
    }));

  }
}
