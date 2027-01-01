import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { desktop } from './auroraHarness';
import { expect, test } from './harness';

const make = async (p: Page, title: string) => {
  await p.evaluate(() => { void (window.app as any).commands.executeCommandById('mi-planner:new-note'); });
  await p.waitForTimeout(900);
  await p.keyboard.type(title, { delay: 40 });
  await p.keyboard.press('Enter');
};

test('앞 노트의 복구 상자가 떠 있어도 새 노트의 첫 글자가 남는다', async ({}, info) => {
  test.setTimeout(120000);
  await desktop(info, async (p, vault) => {
    const text = (name: string) => readFile(join(vault, 'MI/노트', name + '.md'), 'utf8').catch(() => '');
    for (const [round, all] of [['a', false], ['b', true]] as const) {
      await p.mouse.click(900, 600);
      await make(p, round + '첫');
      await p.keyboard.insertText('first body');
      await p.waitForTimeout(60);
      await p.keyboard.press('Control+w');
      await p.waitForTimeout(2500);
      await p.mouse.click(900, 600);
      await make(p, round + '둘');
      if (all) await p.keyboard.insertText('second body typed by hand');
      else await p.keyboard.type('second body typed by hand', { delay: 50 });
      await p.waitForTimeout(3500);
      expect(await text(round + '둘')).toContain('\nsecond body typed by hand');
      expect(await text(round + '첫')).toContain('\nfirst body');
    }
  }, 'light');
});
