import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { desktop, nav } from './auroraHarness';
import { expect, journal, test } from './harness';
import { repo } from '../tools/vault-fixtures.mjs';

async function toggle(page: Page, enabled: boolean) {
  const popup = page.context().waitForEvent('page');
  await nav(page).locator('[data-action=settings]').click();
  const settings = await popup;
  const row = settings.locator('.setting-item').filter({ hasText: '고급 애니메이션' });
  await row.locator('.checkbox-container').click();
  await expect.poll(() => page.evaluate(() => document.body.classList.contains('mi-motion-off'))).toBe(!enabled);
  await settings.close();
  await page.bringToFront();
}

test('WP65 settings stop MI motion immediately and restore it without restart', async ({}, info) => {
  await desktop(info, async page => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await toggle(page, false);
    // Sample throughout each interaction, not just after Playwright has waited for a stable box.
    const monitor = await page.evaluateHandle(() => {
      const seen = new Set<string>();
      let frame = 0;
      function sample() {
        for (const animation of document.getAnimations()) {
          if (animation.playState !== 'running') continue;
          const el = (animation.effect as KeyframeEffect)?.target;
          if (el?.closest('.mi-root, .mi-palette, .mi-motion, .mi-overlay, .mi-peek-scrim, .mi-office')) {
            seen.add(el.tagName + '.' + el.getAttribute('class'));
          }
        }
      }
      const observer = new MutationObserver(sample);
      observer.observe(document.body, { childList: true, subtree: true, attributes: true });
      function tick() { sample(); frame = requestAnimationFrame(tick); }
      tick();
      return { stop() { observer.disconnect(); cancelAnimationFrame(frame); sample(); return [...seen]; } };
    });
    for (const view of ['week', 'month', 'day']) {
      await journal(page).locator('[data-jr-view=' + view + ']').click();
      await expect(journal(page)).toHaveAttribute('data-view', view);
      await expect(journal(page).locator('[data-jr-view=' + view + ']')).toHaveAttribute('aria-pressed', 'true');
      await expect(journal(page).locator(view === 'month' ? '.jr-month' : '.jr-days')).toBeVisible();
      await expect(page.locator('.mi-ghost, .jr-leaving')).toHaveCount(0);
    }
    const editor = journal(page).locator('.jr-day.selected .le').first();
    for (const [key, selector] of [['Control+k', '.mi-palette'], ['Control+f', '.mi-find']]) {
      await editor.focus();
      await page.keyboard.press(key);
      await expect(page.locator(selector).getByLabel('찾기', { exact: true })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(page.locator(selector + ', .mi-ghost')).toHaveCount(0);
      await expect(editor).toBeFocused();
    }
    await page.evaluate(() => window.app!.commands.executeCommandById('mi-planner:recent-shelf'));
    const shelf = page.locator('.mi-shelf');
    await expect(shelf).toBeVisible();
    await expect(shelf).toHaveCSS('backdrop-filter', 'none');
    await page.keyboard.press('Escape');
    await expect(shelf).toHaveCount(0);
    await expect(editor).toBeFocused();
    expect(await monitor.evaluate(m => m.stop())).toEqual([]);
    await toggle(page, true);
    await editor.focus();
    const opened = page.evaluate(() => new Promise<boolean>(resolve => {
      const observer = new MutationObserver(() => {
        const panel = document.querySelector('.mi-palette-panel');
        if (!panel) return;
        observer.disconnect();
        resolve(panel.getAnimations().some(a => a.playState === 'running'));
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }));
    await page.keyboard.press('Control+k');
    await expect(page.locator('.mi-palette input')).toBeFocused();
    expect(await opened).toBe(true);
    await page.keyboard.press('Escape');
  });
});

for (const theme of ['dark', 'light']) test('WP65 completed setup asks once · ' + theme, async ({}, info) => {
  await desktop(info, async (page, vault) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const file = join(vault, '.obsidian/plugins/mi-planner/data.json');
    const plugin = (enabled: boolean) => page.evaluate(async on => {
      const plugins = window.app!.plugins as any;
      if (on) await plugins.enablePlugin('mi-planner');
      else await plugins.disablePlugin('mi-planner');
    }, enabled);
    await plugin(false);
    const prefs = JSON.parse(await readFile(file, 'utf8'));
    delete prefs.advancedMotion;
    await writeFile(file, JSON.stringify(prefs));
    await plugin(true);
    const question = page.locator('.mi-motion-question');
    await expect(question).toBeVisible();
    await expect(page.locator('form.mi-welcome')).toHaveCount(0);
    await journal(page).locator('.jr-day.selected .le').first().focus();
    await page.screenshot({ path: join(repo, 'qa/screens/WP-65', 'motion-' + theme + '.png'), scale: 'css' });
    const enabled = theme === 'light';
    await question.getByRole('button', { name: enabled ? '사용' : '끄기' }).click();
    await expect(question).toHaveCount(0);
    expect(JSON.parse(await readFile(file, 'utf8')).advancedMotion).toBe(enabled);
    await plugin(false);
    await expect(page.locator('body')).not.toHaveClass(/mi-motion-off/);
    await plugin(true);
    await expect(journal(page).locator('.jr-day.selected .le').first()).toBeVisible();
    await expect(question).toHaveCount(0);
    expect(await page.evaluate(() => document.body.classList.contains('mi-motion-off'))).toBe(!enabled);
  }, theme);
});
