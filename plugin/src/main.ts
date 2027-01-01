import { isDeepStrictEqual } from 'node:util';
import { installTooltips } from './ui/tooltips';
import { miNotice } from './ui/notice';
import { Component, MarkdownRenderChild, MarkdownView, Plugin, type FileSystemAdapter } from 'obsidian';
import { commandHistory } from './core/tocSlash';
import { tocBox, tocLinks } from './editor/noteToc';
import { join } from 'node:path';
import { maintainGuide } from './data/guide';
import { linkQueueWatch } from './data/linkQueue';
import { Store } from './data/store';
import { parseYaml, stringifyYaml } from 'obsidian';
import { createData } from './data/index';
import { renderExcelCodeBlock } from './editor/readonlyBlocks';
import { pasteTableSource } from './editor/paste';
import { ribbonCommands, type RibbonId } from './core/ribbon';
import { refreshRibbons, registerRibbon } from './editor/ribbon';
import { NativeHost } from './host';
import { MiSettingTab, readSettings, type MiSettings } from './settings';
import { installBundledThemes } from './setup/themes';
import { isNewer } from './setup/update';
import { FirstFive, finishTrust } from './setup/wizard';
import { beginGuide } from './core/firstFive';
import { applyMotion } from './ui/spring';
import { watchTheme } from './util/themeClass';
import { insertSample, sampleCount, usedSample } from './setup/sampleFiles';
import examples from 'mi:sample';
import { installExplorer } from './views/explorer';
import { installDragFlag } from './ui/dragFlag';
import { installOffice } from './office/register';
import type { OfficeSource } from './office/source';
import { RecentShelf } from './ui/recentShelf';
import { mountBackup } from './backup/settings';
import { registerRestore } from './backup/window';
import { BackupService } from './backup/service';
import { UpdateBadge } from './ui/updateBadge';

const updatedKey = 'mi-planner-updated';

export default class MiPlannerPlugin extends Plugin {
  registerOfficeSource(source: OfficeSource): () => void {
    const { registerOfficeSource } = require('./office/source') as typeof import('./office/source');
    const remove = registerOfficeSource(source);
    this.register(remove);
    return remove;
  }

  private miPreferences = readSettings(null);
  private host?: NativeHost;
  private dataScope?: Component;
  private refreshExplorer?: () => void;
  private saving = Promise.resolve();
  private preferencesStore!: Store;
  private get preferencesPath() {
    return (this.manifest.dir ?? this.app.vault.configDir + '/plugins/' + this.manifest.id) + '/data.json';
  }
  private unloaded = false;
  private readonly motionDocuments = new Set<Document>();
  private shelf?: RecentShelf;
  private updateTimer?: number;

  async onload(): Promise<void> {
    this.registerInterval(window.setInterval(linkQueueWatch(this.app),1000));
    performance.mark('mi-planner:onload');
    installDragFlag(this);
    const command = this.addCommand({
      id: 'status',
      name: '상태',
      callback: () => {
        miNotice(`MI-Planner ${this.manifest.version} · 볼트 ${this.app.vault.getName()}`, 10_000);
      },
    });
    command.name = 'MI: 상태';

    this.preferencesStore = new Store(this.app,()=>{}, {parse:parseYaml,stringify:stringifyYaml},message=>miNotice(message));
    const raw = await this.preferencesStore.readPreferences(this.preferencesPath,readSettings);
    this.miPreferences = readSettings(JSON.parse(raw ?? '{}'));
    watchTheme(this);
    const { workspace } = this.app;
    this.registerEvent(workspace.on('editor-paste', pasteTableSource));
    const documents = this.motionDocuments;
    const tooltips = new Map<Document, () => void>();
    const bind = (doc: Document) => {
      if (documents.has(doc)) return;
      documents.add(doc);
      tooltips.set(doc, installTooltips(doc));
      applyMotion(doc, this.miPreferences.advancedMotion);
    };
    bind(workspace.containerEl.ownerDocument);
    workspace.iterateAllLeaves(leaf => { bind(leaf.view.containerEl.ownerDocument); });
    this.registerEvent(workspace.on('window-open', (_, win) => bind(win.document)));
    this.registerEvent(workspace.on('window-close', (_, win) => {
      tooltips.get(win.document)?.();
      tooltips.delete(win.document);
      documents.delete(win.document);
    }));
    this.register(() => {
      documents.forEach(doc => applyMotion(doc, true));
      documents.clear();
      tooltips.forEach(dispose => dispose());
      tooltips.clear();
    });
    const dir = this.manifest.dir ? join((this.app.vault.adapter as FileSystemAdapter).getBasePath(), this.manifest.dir) : '';
    const updates = new UpdateBadge(this, dir, () => this.miPreferences,
      skipVersion => this.update({ skipVersion }), () => this.reloadUpdatedPlugin());
    this.addCommand({ id: 'check-update', name: '업데이트 확인', callback: () => updates.check() }).name = 'MI: 업데이트 확인';
    if (localStorage.getItem(updatedKey) === this.manifest.version) {
      localStorage.removeItem(updatedKey);
      miNotice(`MI-Planner ${this.manifest.version}로 업데이트했습니다.`);
    }
    const host = new NativeHost(this, { settings: () => this.miPreferences, update: change => this.update(change) });
    this.host = host;
    host.register();
    const backup = new BackupService(this, host);
    registerRestore(backup);
    if (this.miPreferences.officeEnabled) installOffice(this, host.context);
    this.shelf = new RecentShelf(host, () => this.app.workspace.getActiveFile()?.path,
      () => this.miPreferences, recentShelfFilter => this.update({ recentShelfFilter }));
    this.addCommand({ id: 'recent-shelf', name: '최근 노트 셸프 열기', callback: () => this.shelf?.open() })
      .name = 'MI: 최근 노트 셸프 열기';
    const runRibbon = registerRibbon(host.context, () => this.miPreferences, change => this.update(change));
    for (const id of Object.keys(ribbonCommands) as RibbonId[]) {
      this.addCommand({ id: 'ribbon-' + id, name: '서식 리본 · ' + ribbonCommands[id][0],
        checkCallback: checking => runRibbon(id,checking) }).name = 'MI: 서식 리본 · ' + ribbonCommands[id][0];
    }
    this.registerMarkdownCodeBlockProcessor('mi-excel-table', (source, element) => renderExcelCodeBlock(source, element));
    this.registerMarkdownCodeBlockProcessor('mi-toc', (source, element, context) => {
      if (source.trim()) { element.textContent = source; return; }
      const child = new MarkdownRenderChild(element);
      context.addChild(child);
      element.classList.add('mi-toc-native');
      element.innerHTML = tocBox();
      const links = element.querySelector<HTMLElement>('[data-toc-links]')!;
      const refresh = () => {
        const headings = this.app.metadataCache.getCache(context.sourcePath)?.headings ?? [];
        links.innerHTML = tocLinks(headings.filter(h => h.level <= 3 && h.heading.trim())
          .map(h => ({id:h.position.start.line,level:h.level,text:h.heading}))) ||
          '<span>제목을 추가하면 여기에 표시돼요.</span>';
      };
      refresh();
      child.registerEvent(this.app.metadataCache.on('changed', file => {
        if (file.path === context.sourcePath) refresh();
      }));
      child.registerDomEvent(links,'click',event => {
        const button = (event.target as Element).closest('[data-toc-id]');
        if (!button) return;
        const view = this.app.workspace.getLeavesOfType('markdown').find(leaf => leaf.view.containerEl.contains(element))?.view;
        if (view instanceof MarkdownView && view.file?.path === context.sourcePath) {
          view.currentMode.applyScroll(Number(button.getAttribute('data-toc-id')));
        } else void this.app.workspace.openLinkText('#' + button.textContent,context.sourcePath);
      });
    });
    const addSample = async () => {
      if (!host.ready) throw Error('Index not ready');
      const count = await insertSample(host.context.data,examples);
      if (count) host.refresh();
      miNotice(count ? `예시 파일 ${count}개를 넣었어요. 설정에서 예시를 치울 수 있어요.` : '이미 모든 예시가 있어요. 파일을 바꾸지 않았어요.');
    };
    const doc = workspace.containerEl.ownerDocument;
    const guide = host.guide = new FirstFive(doc, host.context, () => host.guideLeaf(),
      firstFive => {
        void this.update({firstFive}).catch(() => miNotice('안내 진행을 저장하지 못했어요. 설정 파일 권한을 확인하세요.'));
      }, remove => remove ? host.removeSample(doc) : addSample());
    this.register(() => guide.dispose());
    this.registerEvent(workspace.on('active-leaf-change', () => guide.schedule()));
    this.registerEvent(workspace.on('layout-change', () => guide.schedule()));
    this.addSettingTab(new MiSettingTab(this, {
      updates,
      backup: root => { if (root) mountBackup(root,backup); else backup.changed=undefined; },
      agents: () => host.ready ? host.context.data.agents : undefined,
      conflicts: () => host.conflicts(),
      settings: () => this.miPreferences,
      update: change => this.update(change),
      openStructure: () => host.context.open('structure'),
      openLink: url => host.action('open-link', url),
      usedSample: () => host.ready && usedSample(host.context.data),
      sampleCount: () => host.ready ? sampleCount(host.context.data, examples) : Promise.resolve(0),
      removeSample: doc => host.removeSample(doc),
      addSample,
      rebuild: async () => {
        if (!this.miPreferences.firstRunDone) throw new Error('첫 실행 설정을 먼저 완료하세요.');
        await this.loadIndex();
        void this.prepareGuide();
        miNotice('MI 색인을 다시 만들었어요.');
      },
      notify: message => { miNotice(message); },
    }));
    this.app.workspace.onLayoutReady(() => {
      if (this.unloaded) return;
      performance.mark('mi-planner:layout-ready');
      if (updates.state?.kind !== 'nogit') {
        const check = () => {
          if (this.miPreferences.updateCheck) void updates.check(true);
        };
        this.updateTimer = window.setTimeout(() => {
          check();
          this.registerInterval(window.setInterval(check, 12 * 60 * 60 * 1000));
        }, 60_000);
      }
      void this.start().catch(error => {
        console.error('MI Planner could not initialize the workspace.', error);
        miNotice('MI 화면을 열지 못했어요. 볼트를 다시 열어 주세요.');
      });
    });
  }

  private async reloadUpdatedPlugin(): Promise<void> {
    const { id, dir, version } = this.manifest;
    const installed = JSON.parse(await this.app.vault.adapter.read(dir + '/manifest.json'));
    if (installed.id !== id || typeof installed.version !== 'string' || !isNewer(installed.version, version)) {
      throw new Error('설치된 버전을 확인하지 못했습니다.');
    }
    if (this.unloaded) return;
    const { plugins } = this.app as typeof this.app & { plugins: {
      manifests?: Record<string, { version: string }>;
      disablePlugin(id: string): Promise<void>;
      enablePlugin(id: string): Promise<boolean | void>;
    } };
    localStorage.setItem(updatedKey, installed.version);
    try {
      await plugins.disablePlugin(id);
      // Obsidian can reuse the manifest cached before the pull.
      if (plugins.manifests?.[id]) plugins.manifests[id].version = installed.version;
      if (await plugins.enablePlugin(id) === false) throw new Error('플러그인을 다시 켜지 못했습니다.');
    } catch (error) {
      localStorage.removeItem(updatedKey);
      throw error;
    }
  }

  private async prepareGuide(): Promise<void> {
    if (!this.dataScope || !this.host) return;
    await maintainGuide(this.app, this.host.context.data, this.dataScope, error => {
      console.error('MI Planner guide refresh failed.', error);
      miNotice('MI 설명서와 스키마를 갱신하지 못했어요. 구조 설정과 파일 권한을 확인하세요.');
    });
  }

  private async start(): Promise<void> {
    await this.loadIndex();
    if (this.unloaded || !this.host) return;
    const { firstRunDone, firstFive } = this.miPreferences;
    const files = firstRunDone ? [] : this.app.vault.getFiles();
    const bundled = !firstRunDone && !files.length && this.app.vault.getName() === 'MI-Vault';
    const state = beginGuide(firstRunDone, firstFive, files.map(file => file.path));
    await this.host.showStart(!firstRunDone);
    if (this.unloaded) return;
    // Guide/schema maintenance and bundled theme checks don't supply editor data.
    const scope = this.dataScope;
    const win = this.app.workspace.containerEl.ownerDocument.defaultView!;
    let frame = win.requestAnimationFrame(() => {
      frame = win.requestAnimationFrame(() => {
        if (this.unloaded) return;
        void installBundledThemes(this.app.vault, this.manifest.dir);
        if (scope === this.dataScope) void this.prepareGuide();
      });
    });
    this.register(() => win.cancelAnimationFrame(frame));
    if (bundled) {
      finishTrust(this.app);
      // The detached community tab can finish attaching after the vault layout.
      this.registerInterval(window.setTimeout(() => finishTrust(this.app), 250));
    }
    if (!firstRunDone) {
      void this.update({firstRunDone:true, firstFive:state ?? firstFive}).catch(() =>
        miNotice('첫 실행 설정을 저장하지 못했어요. 설정 파일 권한을 확인하세요.'));
    }
    const saved = state ?? firstFive;
    if (saved) this.host.guide?.show(saved);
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
    } catch (error) {
      this.removeChild(scope);
      throw error;
    }
  }

  onExternalSettingsChange(): Promise<void> {
    return this.update({},true).catch(() => {
      miNotice('data.json을 읽지 못했어요. 파일과 권한을 확인하세요.');
    });
  }

  private update(change: Partial<MiSettings>, external = false): Promise<void> {
    const save = this.saving.then(async () => {
      const prev = this.miPreferences;
      const raw = await this.preferencesStore.readPreferences(this.preferencesPath,readSettings);
      const latest = readSettings(JSON.parse(raw ?? '{}'));
      const next = { ...latest, ...change };
      if (external && isDeepStrictEqual(prev,next)) return;
      if (change.slashRecent?.length) next.slashRecent = commandHistory([change.slashRecent[0], ...latest.slashRecent]);
      if (this.host?.ready) {
        const data = this.host.context.data;
        if (change.editorShortcuts !== undefined && data.state<boolean>('shortcuts', !next.editorShortcuts) !== next.editorShortcuts) {
          await data.remember('shortcuts', next.editorShortcuts);
        }
        if (change.quickAddRemember !== undefined && data.state<boolean>('quickAddRemember', !next.quickAddRemember) !== next.quickAddRemember) {
          await data.remember('quickAddRemember', next.quickAddRemember);
        }
      }
      if (!external) await this.preferencesStore.savePreferences(this.preferencesPath,raw,next);
      this.miPreferences = next;
      if (prev.advancedMotion !== next.advancedMotion) {
        this.motionDocuments.forEach(doc => applyMotion(doc, next.advancedMotion));
      }
      if (prev.recentShelf !== next.recentShelf) this.shelf?.sync();
      if (isDeepStrictEqual(prev,latest) && Object.keys(change).every(key => key === 'firstFive' || key === 'firstRunDone' || key === 'advancedMotion' || key === 'slashRecent' || key === 'tocHidden' || key.startsWith('recentShelf'))) return;
      if (prev.explorerVaultWide !== next.explorerVaultWide || prev.explorerDrag !== next.explorerDrag) {
        this.refreshExplorer?.();
      }
      this.host?.repaintSettings(prev.name !== next.name);
      if (this.host) refreshRibbons(this.host.context);
    });
    this.saving = save.catch(() => undefined);
    return save;
  }

  onunload(): void {
    this.unloaded = true;
    window.clearTimeout(this.updateTimer);
    this.shelf?.dispose();
    this.host?.dispose();
  }
}
