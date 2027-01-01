import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.mjs';
import { desktop, main, nav, openNote } from './auroraHarness';
import { expect, test } from './harness';

// 't' goes to today and 'n' adds a task when the day opens without a caret.
const text = 'qwertyuiopn';
const day = '2026-12-11', file = '2026/' + day + '.md';
const routes: Record<string, (p: Page) => Promise<void>> = {
  async search(p) {
    await p.keyboard.press('Control+k');
    await p.locator('.mi-palette input[type=search]').fill(day);
    await expect(p.locator('.mi-palette .pi').filter({ hasText: day }).first()).toBeVisible();
    await p.waitForTimeout(500);
    await p.keyboard.press('Enter');
  },
  async tree(p) { await nav(p).locator('[data-date="' + day + '"]').click(); },
};
async function journals(vault: string) {
  const root = join(vault, 'MI/일지'), found: Record<string, string> = {};
  for (const name of await readdir(root, { recursive: true })) if (name.endsWith('.md')) found[name.replaceAll('\\', '/')] = await readFile(join(root, name), 'utf8');
  return found;
}
for (const [name, route] of Object.entries(routes)) for (const from of ['note', 'journal'] as const)
  test('지난 날짜의 일지를 열고 바로 친 글이 그 날짜에 남는다 · ' + name + ' · ' + from, async ({}, info) => {
    test.setTimeout(120000);
    await desktop(info, async (p, vault) => {
      await mkdir(join(vault, 'MI/일지/2026'), { recursive: true });
      if (!(file in await journals(vault))) await writeFile(join(vault, 'MI/일지', file), '---\nmi_type: "journal"\nmi_id: "jr/' + day + '"\n---\n- 지난 글\n');
      await expect(nav(p).locator('[data-date="' + day + '"]')).toBeVisible();
      if (from === 'note') await openNote(p);
      else {
        await p.evaluate(() => (window.app as any).commands.executeCommandById('mi-planner:today'));
        await expect(main(p).locator('.jr-day.selected .le:visible').first()).toBeFocused();
      }
      const before = await journals(vault);
      await route(p);
      await expect(main(p).locator('.jr-day.selected[data-day="' + day + '"] .le:visible')).toBeVisible();
      await p.waitForTimeout(600);
      await p.keyboard.type(text, { delay: 60 });
      await p.screenshot({ path: info.outputPath('typed.png') });
      await expect.poll(async () => (await journals(vault))[file], { timeout: 9000 }).toContain(text);
      const after = await journals(vault);
      for (const other of Object.keys(after)) if (other !== file) expect(after[other], other).toBe(before[other]);
      // Escape leaves the text, and then the single keys work as before.
      await p.keyboard.press('Escape');
      await p.keyboard.press('t');
      await expect(main(p).locator('.jr-day.selected[data-day="2026-12-15"]')).toBeVisible();
    });
  });
