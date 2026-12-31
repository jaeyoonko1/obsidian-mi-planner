import { cp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

const note = 'MI/노트/MI 공정업무/설비사 평가/TSV Reveal 설비사 간 검출력 비교.md';
const url = 'https://example.com/a?b=1';

test('WP-50 웹 뷰어가 켜져 있어도 웹 링크를 탭 추가 없이 외부에서 연다', async ({}, info) => {
  await withIsolatedVault('MI-WebLink', info, async vault => {
    await cp(join(repo, 'sample-vault'), vault, { recursive: true });
    await copyBuiltPlugin(vault);
    const config = join(vault, '.obsidian');
    await writeFile(join(config, 'core-plugins.json'), JSON.stringify({ webviewer: true }));
    await writeFile(join(config, 'plugins/mi-planner/data.json'), JSON.stringify({
      firstRunDone: true, updateCheck: false,
    }));
    const file = join(vault, note);
    const header = (await readFile(file, 'utf8')).match(/^---\r?\n[\s\S]*?\r?\n---\r?\n/)![0];
    await writeFile(file, header + '[예시](' + url + ')\n');
  }, async page => {
    await page.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ }).click();
    await expect(page.locator('[data-type=mi-nav]:visible [data-nav=today]')).toBeAttached({ timeout: 30_000 });
    await closeTrustSettings(page);
    await page.evaluate(async path => {
      const ws = window.app!.workspace;
      const leaf = ws.getLeaf('tab');
      await leaf.setViewState({ type: 'mi-note', active: true, state: { file: path, ref: 'N-0001' } });
      await ws.revealLeaf(leaf);
    }, note);
    const link = page.locator('.mod-root [data-type=mi-note]:visible .wl.md-link').filter({ hasText: '예시' });
    await expect(link).toBeVisible();
    const probe = await page.evaluateHandle(() => {
      const app = window.app! as typeof window.app & { internalPlugins: { plugins: { webviewer?: { enabled: boolean } } } };
      if (!app.internalPlugins.plugins.webviewer?.enabled) throw new Error('Web viewer is disabled');
      const { shell } = (window as Window & { require(id: string): { shell: { openExternal(url: string): Promise<void> } } }).require('electron');
      const original = shell.openExternal;
      const calls: string[] = [];
      const record = async (url: string) => { calls.push(url); };
      shell.openExternal = record;
      if (shell.openExternal !== record) throw new Error('Could not intercept external links');
      return {
        calls,
        leaves() {
          let count = 0;
          app.workspace.iterateAllLeaves(() => { count++; });
          return count;
        },
        restore() { shell.openExternal = original; },
      };
    });
    try {
      const before = await probe.evaluate(p => p.leaves());
      await link.click({ modifiers: ['Control'] });
      expect(await probe.evaluate(p => p.calls)).toEqual([url]);
      expect(await probe.evaluate(p => p.leaves())).toBe(before);
      // The page menu needs a caret in the note.
      await page.locator('.mod-root [data-type=mi-note]:visible .le-t').first().click();
      await page.keyboard.press('End');
      await link.click({ button: 'right' });
      await page.locator('.menu:visible').getByText('링크 열기', { exact: true }).click({ timeout: 5000 });
      expect(await probe.evaluate(p => p.calls)).toEqual([url, url]);
      expect(await probe.evaluate(p => p.leaves())).toBe(before);
    } finally {
      await probe.evaluate(p => p.restore());
      await probe.dispose();
    }
  });
});
