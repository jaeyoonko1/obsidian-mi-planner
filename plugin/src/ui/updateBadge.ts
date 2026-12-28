import { showOwnedMenu } from './menu';
import { miNotice } from './notice';
import { Menu, type Plugin } from 'obsidian';
import { applyUpdate, checkUpdate, gitRunner, isGitInstall, type UpdateState } from '../setup/update';
import type { MiSettings } from '../settings';

export class UpdateBadge {
  state?: UpdateState;
  checking = false;
  updating = false;
  onChange?: () => void;
  private disposed = false;
  private readonly root: HTMLElement;
  private readonly button: HTMLButtonElement;

  constructor(private readonly plugin: Plugin, private readonly dir: string,
              private readonly settings: () => MiSettings, private readonly skip: (version: string) => Promise<void>,
              private readonly reload: () => Promise<void>) {
    if (!isGitInstall(dir)) this.state = { kind: 'nogit' };
    this.root = plugin.addStatusBarItem();
    this.root.classList.add('mi-root', 'mi-update');
    this.button = this.root.createEl('button', { cls: 'mi-update-btn', attr: { type: 'button' } });
    this.button.onclick = () => this.menu();
    plugin.register(() => { this.disposed = true; });
    this.render();
  }

  async check(automatic = false): Promise<void> {
    if (this.disposed || this.checking || this.updating) return;
    this.checking = true;
    this.render();
    const result = await checkUpdate(this.dir, this.plugin.manifest.version);
    this.checking = false;
    if (automatic && result.kind === 'error') console.debug('MI Planner update check failed.');
    else this.state = result;
    this.render();
  }

  async install(): Promise<void> {
    if (this.disposed || this.checking || this.updating || this.state?.kind !== 'available') return;
    this.updating = true;
    this.render();
    try {
      if (!isGitInstall(this.dir)) throw new Error('Git 설치 폴더를 찾지 못했습니다.');
      await applyUpdate(gitRunner(this.dir));
      if (!this.disposed) await this.reload();
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      miNotice('업데이트하지 못했습니다. 플러그인 폴더의 update.cmd를 실행해 보세요.\n' + reason);
    } finally {
      this.updating = false;
      this.render();
    }
  }

  private menu(): void {
    if (this.checking || this.updating || this.state?.kind !== 'available') return;
    const { latest } = this.state;
    const menu = new Menu();
    menu.addItem(item => item.setTitle('지금 업데이트').setIcon('download').onClick(() => this.install()));
    menu.addItem(item => item.setTitle('이 버전 건너뛰기').setIcon('eye-off').onClick(async () => {
      if (this.disposed || this.updating) return;
      try {
        await this.skip(latest);
        this.render();
      } catch (error) {
        console.error('MI Planner could not save the skipped version.', error);
        miNotice('설정을 저장하지 못했어요. 다시 시도하세요.');
      }
    }));
    const rect = this.button.getBoundingClientRect();
    showOwnedMenu(this.button.ownerDocument, () => menu.showAtPosition({ x: rect.left, y: rect.top }, this.button.ownerDocument));
  }

  private render(): void {
    if (this.disposed) return;
    const latest = this.state?.kind === 'available' ? this.state.latest : undefined;
    this.root.hidden = !latest || latest === this.settings().skipVersion;
    if (latest) {
      const label = this.updating ? '업데이트 중…' : latest + ' 업데이트';
      this.button.textContent = label;
      this.button.setAttribute('aria-label', 'MI-Planner ' + label);
      this.button.setAttribute('aria-busy', String(this.updating));
    }
    this.onChange?.();
  }
}
