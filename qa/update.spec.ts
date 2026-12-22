import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { gitRunner } from '../plugin/src/setup/update';
import { repo } from '../tools/vault-fixtures.mjs';
import { tick } from './auroraHarness';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

async function checkNow(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ }).click();
  await page.waitForFunction(() => window.app?.commands.commands['mi-planner:check-update']);
  await closeTrustSettings(page);
  await expect(page.locator('.mi-update')).toBeAttached();
  await expect(page.locator('.mi-update')).toBeHidden();
  await page.evaluate(async () => {
    const command = window.app!.commands.commands['mi-planner:check-update'] as { name: string; callback(): Promise<void> };
    await command.callback();
  });
  await expect(page.locator('.notice').filter({ hasText: /업데이트|0\.6\.(?:10|11)/ })).toHaveCount(0);
}

test('Git 새 버전을 조용히 표시하고 메뉴에서 업데이트한 뒤 다시 불러온다', async ({}, info) => {
  const root = await mkdtemp(join(tmpdir(), 'mi-update-qa-'));
  try {
    await withIsolatedVault('MI-Update', info, async vault => {
      const source = join(root, 'source');
      const config = join(vault, '.obsidian');
      const plugin = join(config, 'plugins/mi-planner');
      execFileSync(process.execPath, [join(repo, 'tools/release/dist-tree.mjs'), '--out', source]);
      const git = gitRunner(root);
      const publish = gitRunner(source);
      const commit = async (version: string) => {
        await publish(['add', '.']);
        await publish(['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-m', version]);
        await publish(['push', 'origin', 'dist']);
      };
      await git(['init', '--bare', 'remote.git']);
      await publish(['init', '-b', 'dist']);
      await publish(['remote', 'add', 'origin', join(root, 'remote.git')]);
      const path = join(source, 'manifest.json');
      const manifest = JSON.parse(await readFile(path, 'utf8'));
      expect(manifest.version).toBe('0.6.10');
      await commit('0.6.10');
      await git(['clone', '-b', 'dist', '--separate-git-dir', join(root, 'clone.git'), 'remote.git', plugin]);
      await writeFile(join(config, 'community-plugins.json'), '["mi-planner"]');
      await writeFile(join(plugin, 'data.json'), '{"firstRunDone":true,"updateCheck":false}');
      await writeFile(path, JSON.stringify({ ...manifest, version: '0.6.11' }, null, 2) + '\n');
      await commit('0.6.11');
    }, async page => {
      await checkNow(page);
      const button = page.getByRole('button', { name: 'MI-Planner 0.6.11 업데이트' });
      await expect(button).toHaveText('0.6.11 업데이트');
      for (const theme of ['light', 'dark']) {
        await page.evaluate(mode => {
          document.body.classList.toggle('theme-light', mode === 'light');
          document.body.classList.toggle('theme-dark', mode === 'dark');
        }, theme);
        await tick(page);
        await expect(page.locator('.mi-update')).toHaveCSS('opacity', '1');
        await page.screenshot({ path: join(repo, 'qa/screens/update-' + theme + '.png'), scale: 'css' });
      }
      await button.click();
      await expect(page.getByText('이 버전 건너뛰기', { exact: true })).toBeVisible();
      await page.getByText('지금 업데이트', { exact: true }).click();
      await expect(page.locator('.notice').filter({ hasText: 'MI-Planner 0.6.11로 업데이트했습니다.' }))
        .toHaveCount(1, { timeout: 35_000 });
      await expect.poll(() => page.evaluate(() => window.app!.plugins.plugins['mi-planner']?.manifest.version)).toBe('0.6.11');
      await expect(page.locator('.mi-update')).toBeHidden();
    });
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  }
});

test('ZIP 설치는 업데이트 확인 명령을 실행해도 상태 표시줄에 표시하지 않는다', async ({}, info) => {
  await withIsolatedVault('MI-Update-Zip', info, async vault => {
    await copyBuiltPlugin(vault);
    await writeFile(join(vault, '.obsidian/community-plugins.json'), '["mi-planner"]');
  }, async page => {
    await checkNow(page);
    await expect(page.locator('.mi-update')).toBeHidden();
  });
});
