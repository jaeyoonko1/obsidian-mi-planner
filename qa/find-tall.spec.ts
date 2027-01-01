import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { desktop, main, note, openNote } from './auroraHarness';
import { expect, test } from './harness';

/** Where the n-th word of the long paragraph is on the screen. */
const top = (p: Page, word: string, last: boolean) => p.evaluate(([word, last]) => {
  const line = [...document.querySelectorAll('.mi-note .le .le-t')].find(el => el.textContent!.startsWith('긴문단 '))!;
  const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT), tops: number[] = [];
  for (let node; (node = walker.nextNode() as Text | null);) for (const m of node.data.matchAll(new RegExp(word as string, 'g'))) {
    const range = document.createRange();
    range.setStart(node, m.index); range.setEnd(node, m.index + (word as string).length);
    tops.push(range.getBoundingClientRect().top);
  }
  return Math.round(tops.at(last ? -1 : 0)!);
}, [word, last] as const);

test('한 문단이 화면보다 길어도 찾은 글이 보이는 곳으로 간다', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    const file = join(vault, note);
    await writeFile(file, (await readFile(file, 'utf8')).trimEnd() + '\n\n긴문단 ' + Array.from({ length: 450 }, (_, i) => 'RW' + (i + 1) + ' 정밀측정 값을 적는다.').join(' ') + '\n');
    await openNote(p);
    await main(p).locator('.mi-note .le .le-t').first().click();
    await p.keyboard.press('Control+f');
    await p.locator('.mi-find input').first().fill('정밀측정');
    const seen = async (word: string, last: boolean) => expect.poll(async () => { const y = await top(p, word, last); return y > 240 && y < 860 ? 'seen' : y; }).toBe('seen');
    await seen('정밀측정', false);
    await p.keyboard.press('Shift+Enter');
    await expect(p.locator('.mi-find')).toContainText('450/450');
    await seen('정밀측정', true);
    await p.screenshot({ path: info.outputPath('last.png'), scale: 'css' });
    await p.keyboard.press('Escape');
    await p.keyboard.press('Control+Home');
    await p.keyboard.press('Control+k');
    await p.keyboard.insertText('RW225 정밀측정');
    await p.waitForTimeout(800);
    await p.keyboard.press('Enter');
    await seen('RW225', false);
  }, 'light');
});
