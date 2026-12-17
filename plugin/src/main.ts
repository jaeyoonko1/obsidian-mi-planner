import { Component, Notice, Plugin } from 'obsidian';
import { maintainGuide } from './data/guide';
import { createData } from './data/index';
import { renderExcelCodeBlock } from './editor/readonlyBlocks';
import { ribbonCommands, type RibbonId } from './core/ribbon';
import { refreshRibbons, registerRibbon } from './editor/ribbon';
import { NativeHost } from './host';
import { MiSettingTab, readSettings, type MiSettings } from './settings';
import { installBundledThemes } from './setup/themes';
import { insertSample, createWelcome, finishTrust } from './setup/wizard';
import { installExplorer } from './views/explorer';

export default class MiPlannerPlugin extends Plugin {
  private miPreferences = readSettings(null);
  private host?: NativeHost;
  private dataScope?: Component;
  private refreshExplorer?: () => void;
  private saving = Promise.resolve();
  private unloaded = false;

  async onload(): Promise<void> {
    performance.mark('mi-planner:onload');
    const command = this.addCommand({
      id: 'status',
      name: '상태',
      callback: () => {
        new Notice(`MI-Planner ${this.manifest.version} · 볼트 ${this.app.vault.getName()}`, 10_000);
      },
    });
    command.name = 'MI: 상태';

    this.miPreferences = readSettings(await this.loadData());
    const host = new NativeHost(this, { settings: () => this.miPreferences, update: change => this.update(change) });
    this.host = host;
    host.register();
    const runRibbon = registerRibbon(host.context, () => this.miPreferences, change => this.update(change));
    for (const id of Object.keys(ribbonCommands) as RibbonId[]) {
      this.addCommand({ id: 'ribbon-' + id, name: '서식 리본 · ' + ribbonCommands[id][0],
        checkCallback: checking => runRibbon(id,checking) });
    }
    this.registerMarkdownCodeBlockProcessor('mi-excel-table', (source, element) => renderExcelCodeBlock(source, element));
    this.addSettingTab(new MiSettingTab(this, {
      conflicts: () => host.conflicts(),
      settings: () => this.miPreferences,
      update: change => this.update(change),
      openStructure: () => host.context.open('structure'),
      rebuild: async () => {
        if (!this.miPreferences.firstRunDone) throw new Error('첫 실행 설정을 먼저 완료하세요.');
        await this.loadIndex();
        new Notice('MI 색인을 다시 만들었어요.');
      },
      notify: message => { new Notice(message); },
    }));
    this.app.workspace.onLayoutReady(() => {
      if (this.unloaded) return;
      performance.mark('mi-planner:layout-ready');
      void installBundledThemes(this.app.vault, this.manifest.dir);
      if (this.miPreferences.firstRunDone) {
        void this.start().catch(error => {
          console.error('MI Planner could not initialize the workspace.', error);
          new Notice('MI 화면을 열지 못했어요. 볼트를 다시 열어 주세요.');
        });
      } else {
        const hasContent = this.app.vault.getMarkdownFiles().some(file => file.path.startsWith('MI/'));
        const bundled = !hasContent && this.app.vault.getName() === 'MI-Vault'
          && this.app.vault.getFiles().length === 0;
        host.welcome = createWelcome(this.app.workspace.containerEl.ownerDocument, this.miPreferences, hasContent, async (options, sample) => {
          if (sample) await insertSample(host.context.data);
          await this.prepareGuide();
          await this.update(options);
          host.welcome = undefined;
          host.refresh('today');
          await host.showStart(true);
        });
        void this.loadIndex().then(async () => {
          if (this.unloaded) return;
          await host.showStart(true);
          if (bundled) {
            finishTrust(this.app);
            // The detached community tab can finish attaching after the vault layout.
            this.registerInterval(window.setTimeout(() => finishTrust(this.app), 250));
          }
        }).catch(error => {
          console.error('MI Planner setup failed.', error);
          new Notice('MI 준비에 실패했어요. 볼트를 다시 열어 주세요.');
        });
      }
    });
  }

  private async prepareGuide(): Promise<void> {
    if (!this.dataScope || !this.host) return;
    await maintainGuide(this.app, this.host.context.data, this.dataScope, error => {
      console.error('MI Planner guide refresh failed.', error);
      new Notice('MI 설명서와 스키마를 갱신하지 못했어요. 구조 설정과 파일 권한을 확인하세요.');
    });
  }

  private async start(): Promise<void> {
    await this.loadIndex();
    if (!this.unloaded) await this.host?.showStart();
  }

  private async loadIndex(): Promise<void> {
    const scope = this.addChild(new Component());
    // The index owns vault listeners and queued writes. A new scope lets rebuild release them together.
    const owner: Plugin = Object.create(this);
    owner.register = scope.register.bind(scope);
    owner.registerEvent = scope.registerEvent.bind(scope);
    try {
      const start = performance.now();
      const data = await createData(this.app, owner);
      performance.measure('mi-planner:createData', { start });
      if (this.unloaded) return;
      if (this.dataScope) this.removeChild(this.dataScope);
      this.dataScope = scope;
      this.host?.setData(data);
      if (this.host && !this.refreshExplorer) {
        this.refreshExplorer = installExplorer(this, this.host.context, () => this.miPreferences);
      }
      if (this.miPreferences.firstRunDone) void this.prepareGuide();
    } catch (error) {
      this.removeChild(scope);
      throw error;
    }
  }

  private update(change: Partial<MiSettings>): Promise<void> {
    const save = this.saving.then(async () => {
      const prev = this.miPreferences;
      const next = { ...prev, ...change };
      if (this.host?.ready) {
        const data = this.host.context.data;
        if (change.editorShortcuts !== undefined && data.state<boolean>('shortcuts', !next.editorShortcuts) !== next.editorShortcuts) {
          await data.remember('shortcuts', next.editorShortcuts);
        }
        if (change.quickAddRemember !== undefined && data.state<boolean>('quickAddRemember', !next.quickAddRemember) !== next.quickAddRemember) {
          await data.remember('quickAddRemember', next.quickAddRemember);
        }
      }
      await this.saveData(next);
      this.miPreferences = next;
      if (prev.explorerVaultWide !== next.explorerVaultWide || prev.explorerDrag !== next.explorerDrag) {
        this.refreshExplorer?.();
      }
      this.host?.repaintSettings();
      if (this.host) refreshRibbons(this.host.context);
    });
    this.saving = save.catch(() => undefined);
    return save;
  }

  onunload(): void {
    this.unloaded = true;
    this.host?.dispose();
  }
}
