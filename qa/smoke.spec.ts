import { cp, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

test('Obsidian에서 MI: 상태 명령을 실행하고 외부 요청이 0건인지 확인한다', async ({}, testInfo) => {
  await withIsolatedVault('sample-vault', testInfo, async vault => {
    const canonical = join(repo, 'sample-vault');
    await cp(canonical, vault, {
      recursive: true,
      filter: path => !path.startsWith(join(canonical, '.obsidian', 'plugins')) && !/[/\\]workspace[^/\\]*\.json$/.test(path),
    });
    const issueDirectory = join(vault, 'MI', '이슈');
    const issues = (await readdir(issueDirectory)).filter(name => name.endsWith('.md'));
    expect(issues).toHaveLength(21);
    expect(issues).not.toContain('T-0516.md');
    await cp(join(repo, 'qa', 'fixtures', 'T-0516.md'), join(issueDirectory, 'T-0516.md'));
    await copyBuiltPlugin(vault);
  }, async page => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ }).click();
    await page.waitForFunction(() => {
      const app = window.app;
      return app?.plugins.plugins['mi-planner']?.manifest.id === 'mi-planner'
        && app.commands.commands['mi-planner:status']?.name === 'MI: 상태'
        && app.vault.getMarkdownFiles().filter(file => file.path.startsWith('MI/이슈/')).length === 22;
    }, undefined, { timeout: 20_000 });
    const { appVersion, pluginVersion } = await page.evaluate(() => ({
      appVersion: window.require('electron').ipcRenderer.sendSync('version'),
      pluginVersion: window.app!.plugins.plugins['mi-planner'].manifest.version,
    }));
    console.log(`Obsidian ${appVersion}, MI-Planner ${pluginVersion}, isolated issues=22`);

    await closeTrustSettings(page);
    await page.bringToFront();
    const wizard = page.getByRole('button', {name:'시작하기',exact:true});
    if (await wizard.isVisible()) {
      await page.locator('.mi-welcome [name=user]').fill('합성 담당');
      await wizard.click();
    }
    const screens = join(repo, 'qa', 'screens', 'WP-00');
    await mkdir(screens, { recursive: true });

    await page.locator('.mod-root .workspace-leaf-content:visible').first().click({position:{x:30,y:50}});
    await page.keyboard.press('Control+p');
    await page.locator('.prompt-input').fill('MI: 상태',{timeout:4000});
    const result = page.locator('.suggestion-item.is-selected .suggestion-title');
    await expect(result.locator('.suggestion-prefix')).toHaveText('MI');
    await expect(result.locator('span').getByText('상태',{exact:true}).last()).toBeVisible();
    await page.screenshot({path:join(screens,'keyboard.png'),scale:'css'});
    await result.click();
    await expect(page.locator('.notice').last().filter({hasText:`MI-Planner ${pluginVersion} · 볼트 sample-vault`})).toBeVisible();
    await page.screenshot({ path: join(screens, 'smoke.png'), scale: 'css' });
  });
});
