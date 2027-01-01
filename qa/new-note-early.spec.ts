import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { desktop, nav, note, openNote } from './auroraHarness';
import { expect, test } from './harness';

/** Every read, write and rename of the vault takes this much longer. */
const slowDisk = (p: Page, ms: number) => p.evaluate(delay => {
  const adapter = (window.app as any).vault.adapter;
  for (const name of ['read', 'readBinary', 'write', 'rename', 'process', 'append']) {
    const run = adapter[name]?.bind(adapter);
    if (run) adapter[name] = async (...args: unknown[]) => { await new Promise(done => setTimeout(done, delay)); return run(...args); };
  }
}, ms);
const named = async (vault: string, title: string): Promise<string> => {
  for (const file of await readdir(join(vault, 'MI/노트'), { recursive: true }))
    if (file.replace(/\\/g, '/').split('/').pop() === title + '.md') return readFile(join(vault, 'MI/노트', file), 'utf8').catch(() => '');
  return '';
};
const start = async (p: Page) => {
  await nav(p).locator('[data-action=newnote]:visible').first().click();
  await expect.poll(() => p.evaluate(() => document.activeElement?.matches('textarea.mi-first-input, [data-note-title]'))).toBe(true);
};

for (const delay of [0, 300, 1000]) {
  test('새 노트가 열리기 전에 다른 노트를 눌러도 본문이 남는다 · ' + delay, async ({}, info) => {
    test.setTimeout(150000 + delay * 400);
    await desktop(info, async (p, vault) => {
      await openNote(p);
      if (delay) await slowDisk(p, delay);
      const other = nav(p).locator('[data-node="' + note + '"]').first();
      for (const wait of [0, 150]) {
        const title = '눌러도' + delay + '첫' + wait;
        await start(p);
        await p.keyboard.insertText(title);
        await p.keyboard.press('Enter');
        await p.keyboard.insertText('안녕회의내용');
        await p.waitForTimeout(wait);
        await other.click();
        await expect.poll(() => named(vault, title), { timeout: 20000 + delay * 50 }).toContain('안녕회의내용');
        await p.waitForTimeout(2500 + delay * 3);
        expect((await named(vault, title)).split('안녕회의내용').length).toBe(2);
        await expect(p.locator('textarea.mi-first-input, textarea.mi-first-recovery')).toHaveCount(0);
        await p.screenshot({ path: info.outputPath('click' + wait + '.png') });
      }
    }, 'light');
  });

  test('새 노트가 열리는 동안 조합하던 한글이 남는다 · ' + delay, async ({}, info) => {
    test.setTimeout(150000 + delay * 400);
    await desktop(info, async (p, vault) => {
      await openNote(p);
      if (delay) await slowDisk(p, delay);
      const cdp = await p.context().newCDPSession(p);
      for (let i = 0; i < 4; i++) {
        const title = '조합' + delay + '번' + i;
        await start(p);
        await p.keyboard.insertText(title);
        await p.keyboard.press('Enter');
        for (const letters of ['ㅎ 호 회', 'ㅇ 으 의', 'ㄱ 기 기', 'ㄹ 로 록', 'ㄴ 내 내', 'ㅇ 요 용', 'ㅈ 저 정', 'ㄹ 리 리']) {
          const steps = letters.split(' ');
          for (const text of steps) {
            await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
            await p.waitForTimeout(55);
          }
          await cdp.send('Input.insertText', { text: steps[2] });
        }
        await expect.poll(() => named(vault, title), { timeout: 20000 + delay * 50 }).toContain('회의기록내용정리');
        // The caret is in the note, so the next letters follow.
        await p.keyboard.insertText('뒤');
        await expect.poll(() => named(vault, title), { timeout: 20000 + delay * 50 }).toContain('회의기록내용정리뒤');
      }
      await p.screenshot({ path: info.outputPath('ime.png') });
    }, 'light');
  });
}
