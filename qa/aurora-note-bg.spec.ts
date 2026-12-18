import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { desktop, main, openNote, tick } from './auroraHarness';
import { expect, test } from './harness';

// WP-44: the Aurora note page reads as a clean sheet, not the gray app backdrop.
const out = join(repo, 'qa/screens/WP-44');
const label = process.env.MI_SHOT_LABEL ?? 'after';

for (const theme of ['light', 'dark']) {
  test('Aurora note background · ' + theme, async ({}, info) => {
    await mkdir(out, { recursive: true });
    await desktop(info, async p => {
      await openNote(p);
      await tick(p);
      const sheet = await main(p).locator('.le').first().evaluate(el => {
        // Nearest ancestor that paints an opaque background.
        for (let n: HTMLElement | null = el as HTMLElement; n; n = n.parentElement) {
          const bg = getComputedStyle(n).backgroundColor;
          const m = bg.match(/[\d.]+/g)!.map(Number);
          if (m.length === 3 || m[3] === 1) return m.slice(0, 3);
        }
        return null;
      });
      await p.screenshot({ path: join(out, `note-${theme}-${label}.png`), animations: 'disabled', scale: 'css' });
      expect(sheet, 'note sheet paints its own background').not.toBeNull();
      if (theme === 'light') expect(Math.min(...sheet!)).toBeGreaterThanOrEqual(252);
    }, theme, 'compact');
  });
}
