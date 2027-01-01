// 새 노트가 열리기 전에 다른 노트로 가서 계속 친 글. qa/에 넣는다.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { desktop, main, nav, note, openNote } from './auroraHarness';
import { expect, test } from './harness';

/** Every read, write and rename of the vault takes this much longer. */
const slowDisk = (p: Page, ms: number) => p.evaluate(delay => {
  const vault = (window.app as any).vault, wait = () => new Promise(done => setTimeout(done, delay / 2));
  for (const name of ['create', 'process', 'modify', 'rename']) {
    const run = vault[name].bind(vault);
    vault[name] = async (...args: unknown[]) => { await wait(); const result = await run(...args); await wait(); return result; };
  }
}, ms);
const named = async (vault: string, title: string): Promise<string> => {
  for (const file of await readdir(join(vault, 'MI/노트'), { recursive: true }))
    if (file.replace(/\\/g, '/').split('/').pop() === title + '.md') return readFile(join(vault, 'MI/노트', file), 'utf8').catch(() => '');
  return '';
};
const later = 'abcdefghijklmnopqrstuvwxyz';

// pause: 본문을 친 뒤 다른 노트를 누르기까지, gap: 누른 뒤 치기까지
for (const [name, delay, pause, gap] of [
  ['치는 중에 커서를 빼앗지 않는다', 300, 500, 200],
  ['쉬지 않고 눌러도 커서를 빼앗지 않는다', 0, 0, 150],
  ['늦게 열린 새 노트가 앞으로 나와 충돌하지 않는다', 300, 0, 350],
] as const) test('새 노트를 떠나 다른 노트에 이어 쓴다 · ' + name, async ({}, info) => {
  test.setTimeout(120000);
  await desktop(info, async (p, vault) => {
    await openNote(p);
    if (delay) await slowDisk(p, delay);
    const title = '떠난노트' + pause + gap;
    await nav(p).locator('[data-action=newnote]:visible').first().click();
    await expect.poll(() => p.evaluate(() => document.activeElement?.matches('textarea.mi-first-input, [data-note-title]'))).toBe(true);
    await p.keyboard.insertText(title);
    await p.keyboard.press('Enter');
    await p.keyboard.insertText('본문');
    await p.waitForTimeout(pause);
    await nav(p).locator('[data-node="' + note + '"]').first().click();
    await p.waitForTimeout(gap);
    await p.keyboard.type(later, { delay: 90 });
    await p.waitForTimeout(3000 + delay * 4);
    await p.screenshot({ path: info.outputPath('after.png') });
    await expect(p.locator('.le-conflict:visible')).toHaveCount(0);
    await expect(main(p).locator('.mi-note:visible').first()).toContainText(later);
    await expect.poll(async () => (await readFile(join(vault, note), 'utf8')).split(later).length, { timeout: 15000 }).toBe(2);
    expect((await named(vault, title)).replace(/^---\n[\s\S]*?\n---\n/, '').trim()).toBe('본문');
  }, 'light');
});
