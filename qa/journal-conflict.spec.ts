import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.mjs';
import { desktop, main } from './auroraHarness';
import { expect, openJournal, test } from './harness';
import { isolatedBoards, restartBoards } from './wp24-boardHelpers';

const file = 'MI/일지/2026/2026-12-15.md';
// The other pane saves our own text within the five minutes that share one archive copy.
const elsewhere = (p: Page, text: string) => p.evaluate(async ([path, text]) => {
  const { data } = (window.app!.plugins.plugins['mi-planner'] as any).host.context;
  const before = await data.read(path);
  await data.commit('일지 편집', [{ path, expected: before, text: before.trimEnd() + '\n' + text + '\n' }]);
}, [file, text]);

for (const choice of ['mine', 'outside'] as const) test('두 곳에서 고친 일지 · 버린 글은 이전 글에 남는다 · ' + choice, async ({}, info) => {
  await desktop(info, async (p, vault) => {
    await openJournal(p, 'day');
    const editor = main(p).locator('.jr-day.selected .le:visible');
    const disk = () => readFile(join(vault, file), 'utf8');
    const archived = async () => {
      const root = join(vault, 'MI/.mi/archive');
      const names = (await readdir(root, { recursive: true }).catch(() => [])).filter(name => name.includes('2026-12-15.md'));
      return (await Promise.all(names.map(name => readFile(join(root, name), 'utf8').catch(() => '')))).join('\n');
    };
    await elsewhere(p, '첫 창 글 하나');
    await expect(editor).toContainText('첫 창 글 하나');
    await editor.locator('.le-t').last().click();
    await p.keyboard.press('Control+End');
    await p.keyboard.insertText(' 둘째 창 글');
    await elsewhere(p, '첫 창 글 둘');
    const button = main(p).locator('[data-editor=' + choice + ']:visible');
    await expect(button).toBeVisible();
    // Newer text from the other pane is shown before it can be replaced.
    await elsewhere(p, '첫 창 글 셋');
    await button.click();
    await expect(p.locator('.notice').filter({ hasText: '바깥 글이 다시 바뀌었어요' })).toBeVisible();
    await expect(main(p).locator('.le-compare:visible')).toContainText('첫 창 글 셋');
    expect(await disk()).toContain('첫 창 글 셋');
    await button.click();
    await expect(button).toBeHidden();
    const kept = choice === 'mine' ? '둘째 창 글' : '첫 창 글 셋', dropped = choice === 'mine' ? '첫 창 글 셋' : '둘째 창 글';
    await expect.poll(disk).toContain(kept);
    expect(await disk()).not.toContain(dropped);
    await expect.poll(archived).toContain(dropped);
  }, 'light');
});

test('일지를 두 창에서 번갈아 고침 · 덮은 글을 다시 켠 뒤 이전 글 보기에서 본다', async ({}, info) => {
  await isolatedBoards(info, async (p, vault) => {
    await openJournal(p, 'day');
    await p.evaluate(async () => {
      const app = window.app!, w = app.workspace, view = w.activeLeaf!.getViewState();
      await w.getLeaf('split', 'vertical').setViewState(view);
      // A slow disk, so the two panes overlap.
      const adapter = app.vault.adapter as any;
      for (const name of ['write', 'process', 'writeBinary']) {
        const run = adapter[name].bind(adapter);
        adapter[name] = async (...args: unknown[]) => { await new Promise(done => setTimeout(done, 600)); return run(...args); };
      }
    });
    const panes = p.locator('.mod-root .jr-day.selected .le:visible');
    await expect(panes).toHaveCount(2);
    const type = async (pane: number, text: string) => {
      await panes.nth(pane).locator('.le-t').last().click();
      await p.keyboard.press('Control+End');
      await p.keyboard.insertText(text);
    };
    const mine = p.locator('.mod-root [data-editor=mine]:visible');
    let last = '';
    for (let n = 0; n < 30 && !await mine.count(); n++) {
      if (n % 2) await type(1, ' 둘째' + n);
      else await type(0, last = ' 첫째' + n);
      await p.waitForTimeout(300);
    }
    await expect(mine).toHaveCount(1);
    // Either pane may be the one that has to choose. The other one keeps typing.
    const loser = await panes.nth(0).locator('xpath=ancestor::*[contains(@class,"workspace-leaf")][1]').locator('[data-editor=mine]:visible').count() ? 0 : 1;
    await type(1 - loser, last = ' 마지막에 친 글');
    const disk = () => readFile(join(vault, file), 'utf8');
    await expect.poll(disk, { timeout: 15000 }).toContain(last);
    // The first press may be refused to show the newer text.
    for (let i = 0; i < 3 && await mine.count(); i++) { await mine.click(); await p.waitForTimeout(2500); }
    await expect(mine).toHaveCount(0);
    await expect.poll(disk).not.toContain(last);
    await restartBoards(p, vault, info, async again => {
      await again.evaluate(path => (window.app!.plugins.plugins['mi-planner'] as any).host.context.action('history', path), file);
      const dialog = again.locator('dialog.mi-history[open]');
      await expect(dialog).toBeVisible();
      const versions = dialog.locator('[data-version]');
      let found = false;
      for (let i = 0; i < await versions.count() && !found; i++) {
        await versions.nth(i).click();
        await again.waitForTimeout(300);
        found = (await dialog.locator('.mi-diff-lines').innerText()).includes(last.trim());
      }
      expect(found).toBe(true);
      await again.screenshot({ path: info.outputPath('history.png') });
    });
  });
});
