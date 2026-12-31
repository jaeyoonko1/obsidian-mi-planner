import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { desktop, journal, main, note, openNote } from './auroraHarness';
import { expect, openJournal, test } from './harness';

// Keys typed while an undo is still being applied keep their order, on screen and on disk.
for (const place of ['노트','일지']) for (const gap of [0,15,40,90])
  test('되돌리기 직후 이어 친 글 · ' + place + ' · ' + gap + 'ms', async ({}, info) => {
    test.setTimeout(240_000);
    await desktop(info, async (p, vault) => {
      if (place === '노트') await openNote(p); else await openJournal(p,'day');
      const editor = main(p).locator(place === '노트' ? '.mi-note .le:visible' : '.jr-day.selected .le:visible').first();
      const file = join(vault, place === '노트' ? note : 'MI/일지/2026/2026-12-15.md');
      for (let round = 0; round < 16; round++) {
        await editor.locator('.le-t').last().click();
        await p.keyboard.press('Control+End');
        for (let i = 0; i < 4; i++) {
          await p.keyboard.press('Enter');
          if ((i + round) % 3 === 1) await p.keyboard.press('Control+Alt+1');
          await p.keyboard.type('줄' + i + ' abc', {delay:5});
          if ((i + round) % 2) await p.waitForTimeout(round % 4 * 250);
        }
        for (let i = 0; i < 1 + round % 6; i++) {
          await p.keyboard.press('Control+z');
          if (gap) await p.waitForTimeout(gap);
        }
        const word = 'Q' + String.fromCharCode(65 + round) + 'WERTYUIOP';
        await p.keyboard.type(word, {delay:round % 4 * 20});
        await expect(editor).toContainText(word);
        await expect.poll(() => readFile(file,'utf8')).toContain(word);
      }
    }, 'light');
  });
