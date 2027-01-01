import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { desktop, main, openNote } from './auroraHarness';
import { expect, test } from './harness';

/** A = select the line, D = Backspace, Z/Y = undo/redo, anything else is typed. */
const run = async (p: Page, gap: number, steps: string) => {
  const states: string[] = [];
  const read = () => p.evaluate(() => document.activeElement!.closest('.le')!.querySelector('.le-l:last-child .le-t')!.textContent!.replace(/\u200b/g, ''));
  for (const step of steps.split(' ')) {
    if (step === 'A') await p.keyboard.press('Shift+Home');
    else if (step === 'D') await p.keyboard.press('Backspace');
    else if (step === 'Z') await p.keyboard.press('Control+z');
    else if (step === 'Y') await p.keyboard.press('Control+Shift+z');
    else await p.keyboard.insertText(step);
    await p.waitForTimeout(gap);
    states.push(step + ':' + await read());
  }
  return states;
};

test('한 번 되돌린 뒤 지우고 다시 써도 Ctrl+Z는 한 단계씩 간다', async ({}, info) => {
  await desktop(info, async p => {
    test.setTimeout(240_000);
    await openNote(p);
    await main(p).locator('.mi-note .le .le-t').last().click();
    await p.keyboard.press('Control+End');
    await p.keyboard.press('Enter');
    await p.waitForTimeout(3000);
    for (let n = 0; n < 4; n++)
      expect(await run(p, 900, '처음 둘째 Z A D 가 나 다 Z Z Z')).toEqual(['처음:처음', '둘째:처음둘째', 'Z:처음', 'A:처음', 'D:', '가:가', '나:가나', '다:가나다', 'Z:가나', 'Z:가', 'Z:']);
    for (const gap of [900, 2500]) {
      await p.waitForTimeout(3000);
      expect(await run(p, gap, '가나 다라 Z A D 마바 Z Z Z')).toEqual(['가나:가나', '다라:가나다라', 'Z:가나', 'A:가나', 'D:', '마바:마바', 'Z:', 'Z:가나', 'Z:']);
      expect(await run(p, gap, '하나 A D 둘 Z Z Z')).toEqual(['하나:하나', 'A:하나', 'D:', '둘:둘', 'Z:', 'Z:하나', 'Z:']);
    }
  }, 'light');
});
