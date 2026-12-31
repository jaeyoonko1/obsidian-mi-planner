import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { desktop, main } from './auroraHarness';
import { expect, openJournal, test } from './harness';

const file = 'MI/일지/2026/2026-12-15.md';

// The issue is still being saved when the line is cleared and written again.
for (const gap of [0, 40]) test('할 일로 만든 줄을 바로 지우고 새로 쓴 글이 남는다 · ' + gap + 'ms', async ({}, info) => {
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
      await p.keyboard.press('Shift+Home');
      await p.keyboard.press('Delete');
      await p.keyboard.type('new' + i + 'words', { delay: 20 });
      await expect.poll(() => readFile(path, 'utf8')).toMatch(new RegExp('^- \\[ \\] new' + i + 'words \\[\\[T-\\d+\\]\\]', 'm'));
      expect(await readFile(path, 'utf8')).not.toContain('old ' + i);
    }
  }, 'light');
});
