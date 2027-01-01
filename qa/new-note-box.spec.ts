import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { desktop, openNote } from './auroraHarness';
import { expect, test } from './harness';

const named = async (vault: string, title: string): Promise<string> => {
  for (const file of await readdir(join(vault, 'MI/노트'), { recursive: true }))
    if (file.replace(/\\/g, '/').split('/').pop() === title + '.md')
      return (await readFile(join(vault, 'MI/노트', file), 'utf8').catch(() => '')).replace(/^---\n[\s\S]*?\n---\n/, '').trim();
  return '';
};
const create = async (p: Page, title: string) => {
  await p.evaluate(() => (window.app as any).commands.executeCommandById('mi-planner:new-note'));
  await expect(p.locator('.modal-container input').first()).toBeFocused();
  await p.keyboard.insertText(title);
  await p.keyboard.press('Enter');
};
for (const way of ['한 글자씩', '한 번에']) test('본문 상자가 남은 채 만든 다음 새 노트의 글이 남는다 · ' + way, async ({}, info) => {
  test.setTimeout(120000);
  await desktop(info, async (p, vault) => {
    const box = p.locator('textarea.mi-note-start');
    await openNote(p);
    // The tab must close while the note is opening, so reading it takes a while.
    await p.evaluate(() => {
      const vault = (window.app as any).vault;
      for (const name of ['read', 'cachedRead']) {
        const run = vault[name];
        vault[name] = async (file: { path: string }) => {
          if (file.path.includes('첫째')) await new Promise(done => setTimeout(done, 600));
          return run.call(vault, file);
        };
      }
    });
    const first = '첫째';
    await create(p, first);
    await p.keyboard.insertText('본문');
    await expect(p.locator('textarea.mi-note-opening')).toHaveCount(1);
    await p.waitForTimeout(150);
    await p.keyboard.press('Control+w');
    await p.waitForTimeout(700);
    expect(await box.count()).toBe(1);
    await p.screenshot({ path: info.outputPath('box.png') });
    await create(p, '둘째');
    const text = 'qwertyuiopasdf';
    if (way === '한 번에') await p.keyboard.insertText(text);
    else await p.keyboard.type(text, { delay: 60 });
    await p.waitForTimeout(3500);
    await p.screenshot({ path: info.outputPath('after.png') });
    await expect.poll(() => named(vault, '둘째'), { timeout: 10000 }).toBe(text);
    expect(await named(vault, first)).toBe('본문');
    await expect(p.locator('textarea.mi-first-recovery, textarea.mi-note-start')).toHaveCount(0);
  }, 'light');
});
