import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { desktop, main } from './auroraHarness';
import { expect, openJournal, test } from './harness';

const file = 'MI/일지/2026/2026-12-15.md';

// The issue is still being saved when the line is cleared and written again.
for (const way of ['select', 'backspace']) for (const gap of [0, 40, 150, 400, 900]) test('할 일로 만든 줄을 바로 지우고 새로 쓴 글이 남는다 · ' + way + ' ' + gap + 'ms', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    const path = join(vault, file);
    await writeFile(path, (await readFile(path, 'utf8')).trimEnd() + '\n' + Array.from({ length: 5 }, (_, i) => '- old ' + i).join('\n') + '\n');
    await openJournal(p, 'day');
    const day = main(p).locator('.jr-day.selected .le:visible');
    for (let i = 0; i < 5; i++) {
      await day.locator('.le-l').filter({ hasText: 'old ' + i }).locator('.le-t').click();
      await p.keyboard.press('End');
      await p.keyboard.press('Control+Shift+Enter');
      if (gap) await p.waitForTimeout(gap);
      if (way === 'select') {
        await p.keyboard.press('Shift+Home');
        await p.keyboard.press('Delete');
      } else for (let n = 0; n < 5; n++) await p.keyboard.press('Backspace');
      await p.keyboard.type('new' + i + 'words', { delay: 20 });
      await expect.poll(() => readFile(path, 'utf8')).toMatch(new RegExp('^- \\[ \\] new' + i + 'words \\[\\[T-\\d+\\]\\]', 'm'));
      expect(await readFile(path, 'utf8')).not.toContain('old ' + i);
      await expect(main(p).locator('.le-conflict:visible')).toHaveCount(0);
    }
  }, 'light');
});

test('이슈를 저장하는 동안의 우클릭 메뉴에는 할 일 풀기가 있다', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    const path = join(vault, file);
    await writeFile(path, (await readFile(path, 'utf8')).trimEnd() + '\n- saving line\n');
    await openJournal(p, 'day');
    await p.evaluate(() => {
      const adapter = window.app!.vault.adapter as any;
      for (const name of ['write', 'process']) {
        const run = adapter[name].bind(adapter);
        adapter[name] = async (...args: unknown[]) => { await new Promise(done => setTimeout(done, 700)); return run(...args); };
      }
    });
    const line = main(p).locator('.jr-day.selected .le:visible .le-l').filter({ hasText: 'saving line' }).locator('.le-t');
    await line.click();
    await p.keyboard.press('Control+Shift+Enter');
    await line.click({ button: 'right' });
    const menu = p.locator('.menu:visible').first();
    await expect(menu.getByText('할 일 풀기', { exact: true })).toBeVisible();
    await expect(menu.getByText('할 일로 만들기')).toHaveCount(0);
    await menu.getByText('할 일 풀기', { exact: true }).click();
    await expect.poll(() => readFile(path, 'utf8'), { timeout: 15000 }).toMatch(/^- saving line$/m);
  }, 'light');
});
