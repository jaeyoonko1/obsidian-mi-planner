import { execFileSync } from 'node:child_process';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { expect, test, withIsolatedVault } from './harness';

test('Git 설치 시 새 테마와 구버전 테마를 복사하고 선택을 유지한다', async ({}, info) => {
  let config: string;
  await withIsolatedVault('Git-Dist', info, async vault => {
    config = join(vault, '.obsidian');
    const plugin = join(config, 'plugins/mi-planner');
    execFileSync(process.execPath, [join(repo, 'tools/release/dist-tree.mjs'), '--out', plugin]);
    await writeFile(join(config, 'community-plugins.json'), '["mi-planner"]');
    const graphite = join(config, 'themes/MI Graphite');
    await mkdir(graphite, { recursive: true });
    await writeFile(join(graphite, 'theme.css'), '/* old */');
    await writeFile(join(graphite, 'manifest.json'), '{"name":"MI Graphite","version":"0.0.1"}');
    await writeFile(join(config, 'appearance.json'), '{"cssTheme":"MI Graphite"}');
  }, async page => {
    await page.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ }).click();
    for (const name of ['MI Aurora', 'MI Graphite']) {
      for (const file of ['manifest.json', 'theme.css']) {
        const expected = await readFile(join(repo, 'theme', name, file), 'utf8');
        await expect.poll(async () => {
          const text = await readFile(join(config, 'themes', name, file), 'utf8').catch(error => {
            if (error.code !== 'ENOENT') throw error;
            return null;
          });
          return text === expected;
        }, { message: name + '/' + file, timeout: 15_000 }).toBe(true);
      }
    }
    const archive = join(config, '../MI/.mi/archive');
    const backup = (await readdir(archive, { recursive: true })).find(path => path.endsWith('theme.css'));
    expect(await readFile(join(archive, backup!), 'utf8')).toBe('/* old */');

    // Graphite is processed last. Its new version marks the end of the second pass.
    const aurora = join(config, 'themes/MI Aurora/theme.css');
    await writeFile(aurora, '/* customized */');
    const next = '{"name":"MI Graphite","version":"9.0.0"}';
    await writeFile(join(config, 'plugins/mi-planner/themes/MI Graphite/manifest.json'), next);
    await page.evaluate(async () => {
      const plugins = window.app!.plugins as unknown as {
        disablePlugin(id: string): Promise<void>;
        enablePlugin(id: string): Promise<void>;
      };
      await plugins.disablePlugin('mi-planner');
      await plugins.enablePlugin('mi-planner');
    });
    await expect.poll(() => readFile(join(config, 'themes/MI Graphite/manifest.json'), 'utf8')).toBe(next);
    expect(await readFile(aurora, 'utf8')).toBe('/* customized */');
    expect(JSON.parse(await readFile(join(config, 'appearance.json'), 'utf8')).cssTheme).toBe('MI Graphite');
  });
});
