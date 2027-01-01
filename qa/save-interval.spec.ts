import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { launchObsidian } from '../tools/launch-obsidian.mjs';
import { repo } from '../tools/vault-fixtures.mjs';
import { desktop, main, nav, note, openNote, setup } from './auroraHarness';
import { createRequire } from 'node:module';
import { closeTrustSettings, expect, test } from './harness';

const { chromium } = createRequire(import.meta.url)('../plugin/node_modules/@playwright/test/index.js') as typeof import('../plugin/node_modules/@playwright/test/index.js');
const day = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const journal = 'MI/일지/' + day.slice(0, 4) + '/' + day + '.md';
const text = (file: string) => readFile(file, 'utf8').catch(() => '');
const today = (p: Page) => main(p).locator('.jr-day.selected .jr-editor:visible .le').first();

async function typeAt(p: Page, kind: 'note' | 'journal', word: string) {
  if (kind === 'note') {
    await openNote(p);
    await main(p).locator('.mi-note .le .le-t').filter({ hasText: 'DEMO-HBM12 R12A' }).first().click();
  } else await today(p).locator('.le-t').first().click();
  await p.keyboard.press('End');
  await p.keyboard.insertText(word);
}

test('멈추면 2초 뒤, 계속 치면 5초마다, 떠나면 바로 저장한다', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    const file = join(vault, note);
    await typeAt(p, 'note', ' PAUSE');
    const started = Date.now();
    await expect.poll(() => text(file), { intervals: [50], timeout: 6000 }).toContain('PAUSE');
    const paused = Date.now() - started;
    expect(paused).toBeGreaterThan(1700);
    expect(paused).toBeLessThan(3500);

    // A letter typed while that save still runs goes into the file with it.
    await expect(p.locator('.mi-status .dot')).toHaveAttribute('data-saved', 'true');
    let saved = 0;
    const begin = Date.now();
    while (Date.now() - begin < 9000) {
      await p.keyboard.type('q');
      if (!saved && /q/.test((await text(file)).match(/PAUSE(q*)/)?.[1] ?? '')) saved = Date.now() - begin;
      await p.waitForTimeout(200);
    }
    expect(saved).toBeGreaterThan(4000);
    expect(saved).toBeLessThan(6500);

    await p.keyboard.insertText(' LEAVE');
    await nav(p).locator('[data-nav=tasks]').click();
    await expect.poll(() => text(file), { intervals: [50], timeout: 1500 }).toContain('LEAVE');
    console.log(JSON.stringify({ paused, saved }));
  }, 'light');
});

for (const kind of ['note', 'journal'] as const) for (const [end, wait] of [['kill', 700], ['kill', 1500], ['quit', 100]] as const)
  test('저장 전에 끝나도 글이 남는다 · ' + kind + ' ' + end + ' ' + wait, async ({}, info) => {
    test.setTimeout(150000);
    const tmp = join(repo, 'qa/.tmp');
    await mkdir(tmp, { recursive: true });
    const root = await mkdtemp(join(tmp, 'Interval-'));
    const vault = join(root, 'MI-Interval'), profile = join(root, 'profile');
    const file = join(vault, kind === 'note' ? note : journal);
    const word = 'CUT' + wait;
    try {
      await mkdir(profile);
      await setup(vault, 'light', 'compact');
      for (const round of ['before', 'after']) {
        const run = await launchObsidian(vault, profile);
        const browser = await chromium.connectOverCDP(run.endpoint);
        try {
          const context = browser.contexts()[0];
          const p = context.pages().find(page => page.url().startsWith('app://obsidian.md/')) ?? await context.waitForEvent('page');
          p.setDefaultTimeout(15000);
          await p.setViewportSize({ width: 1440, height: 900 });
          if (round === 'before') {
            await p.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ }).click();
            await closeTrustSettings(p);
          }
          else {
            // The app can close before Chromium stores that the vault is trusted.
            const trust = p.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ });
            await expect(trust.or(nav(p).locator('[data-nav=today]')).first()).toBeVisible({ timeout: 30000 });
            if (await trust.isVisible()) { await trust.click(); await closeTrustSettings(p); }
          }
          await expect(nav(p).locator('[data-nav=today]')).toBeVisible({ timeout: 30000 });
          await p.waitForTimeout(1500);
          await p.screenshot({ path: info.outputPath(round + '.png') });
          if (kind === 'journal' || round === 'before') await expect(today(p)).toBeVisible({ timeout: 30000 });
          if (round === 'before') {
            await typeAt(p, kind, word);
            await p.waitForTimeout(wait);
            expect(await text(file)).not.toContain(word);
            if (end === 'quit') {
              const closed = p.waitForEvent('close').catch(() => undefined);
              await p.evaluate(() => { setTimeout(() => window.close(), 0); });
              await closed;
              await expect.poll(() => text(file), { timeout: 3000 }).toContain(word);
            }
          } else {
            if (kind === 'note') await openNote(p);
            await expect(main(p).locator('.le-t').filter({ hasText: word }).first()).toBeVisible();
            await expect.poll(() => text(file), { timeout: 6000 }).toContain(word);
            expect((await text(file)).split(word)).toHaveLength(2);
            await expect(p.locator('.le-conflict:visible')).toHaveCount(0);
          }
        } finally {
          await run.close();
          await browser.close().catch(() => undefined);
        }
      }
    } finally {
      await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
    }
  });
