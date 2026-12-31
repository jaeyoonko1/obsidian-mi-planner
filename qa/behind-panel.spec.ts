import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { desktop, main, note, openNote } from './auroraHarness';
import { expect, test } from './harness';

async function compose(p: Page, words: string[]) {
  const ime = await p.context().newCDPSession(p);
  for (const text of words) {
    await ime.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
    await p.waitForTimeout(30);
    await ime.send('Input.insertText', { text });
    await p.waitForTimeout(30);
  }
}

for (const kind of ['journal', 'note'] as const) test('열린 상세 뒤의 줄에 한글이 들어가지 않는다 · ' + kind, async ({}, info) => {
  test.setTimeout(120000);
  await desktop(info, async (p, vault) => {
    const file = join(vault, kind === 'note' ? note : 'MI/일지/2026/2026-12-15.md');
    if (kind === 'note') await openNote(p);
    const line = main(p).locator(kind === 'note' ? '.mi-note .le .le-l:has(.tchip)' : '.jr-day.selected .le:visible .le-l:has(.tchip)').first();
    const before = await readFile(file, 'utf8');
    const shown = await line.locator('.le-t').innerText();
    for (const wait of [0, 100, 400, 1000]) {
      await line.locator('.le-t').click();
      await p.keyboard.press('Home');
      await p.keyboard.press('ArrowRight');
      await p.keyboard.press('Control+Shift+Enter');
      await p.waitForTimeout(wait);
      await compose(p, ['가', '운데', '새글']);
      await expect(p.locator('.mi-peek')).toBeVisible();
      expect(await line.locator('.le-t').innerText()).toBe(shown);
      await p.keyboard.press('Escape');
      await expect(p.locator('.mi-peek')).toHaveCount(0);
      // Back in the line, the caret is where it was.
      await p.keyboard.insertText('Q');
      expect((await line.locator('.le-t').innerText()).trim()).toBe((shown[0] + 'Q' + shown.slice(1)).trim());
      await p.keyboard.press('Backspace');
    }
    await p.waitForTimeout(3000);
    expect(await readFile(file, 'utf8')).toBe(before);
  }, 'light');
});

test('체크해도 아래 글자 수가 그대로다. 치는 중에는 곧 저장이라고 알린다', async ({}, info) => {
  await desktop(info, async p => {
    const line = main(p).locator('.jr-day.selected .le:visible .le-l:has(.tchip)').first();
    const words = p.locator('.mi-status [data-words]'), dot = p.locator('.mi-status .dot');
    await line.locator('.le-t').click();
    await p.keyboard.press('End');
    await p.keyboard.insertText('x');
    await p.keyboard.press('Backspace');
    await expect(words).toContainText('문자');
    await p.waitForTimeout(3000);
    const count = await words.innerText();
    const texts = () => main(p).locator('.jr-day.selected .le:visible .le-t').evaluateAll(all => all.map(el => JSON.stringify(el.textContent)));
    const first = await texts();
    for (let i = 0; i < 2; i++) {
      await line.locator('[data-editor=done]').click();
      await p.waitForTimeout(3500);
      expect(await texts()).toEqual(first);
      expect(await words.innerText()).toBe(count);
    }
    await p.keyboard.insertText('x');
    await expect(dot).toHaveAttribute('data-saved', 'soon');
    await expect(p.locator('.mi-status')).toContainText('곧 저장');
    await p.screenshot({ path: info.outputPath('soon.png') });
    await expect(dot).toHaveAttribute('data-saved', 'true');
  }, 'light');
});
