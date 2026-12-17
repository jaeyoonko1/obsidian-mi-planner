import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { desktop, main, nav } from './auroraHarness';
import { expect, test } from './harness';

test('WP38 new surfaces · filter motion and immediate reopen', async ({}, info) => {
  await desktop(info, async p => {
    for (const view of ['issues', 'kanban']) {
      await nav(p).locator(`[data-nav=${view}]`).click();
      for (const reducedMotion of ['no-preference', 'reduce'] as const) {
        await p.emulateMedia({ reducedMotion });
        const toggle = main(p).locator('[data-filter-facet=status]');
        const state = await toggle.evaluate(button => {
          const pop = document.getElementById(button.getAttribute('aria-controls')!)!;
          button.click();
          const opening = getComputedStyle(pop).animationName;
          pop.hidePopover();
          const closing = [pop.inert, getComputedStyle(pop).animationName];
          pop.showPopover();
          return { opening, closing, reopened: !pop.inert && pop.matches(':popover-open') };
        });
        expect(state.reopened).toBe(true);
        if (reducedMotion === 'reduce') expect(state.closing[0]).toBe(false);
        else {
          expect(state.opening).toContain('mi-surface-in');
          expect(state.closing).toEqual([true, 'mi-surface-out']);
        }
        await p.keyboard.press('Escape');
        await expect(main(p).locator('.mi-filter-pop:popover-open')).toHaveCount(0);
      }
    }
  });
});

for (const theme of ['dark', 'light']) {
  test('WP34 palette motion ' + theme, async ({}, info) => {
    await desktop(info, async p => {
      const editor = main(p).locator('#jrHost .le').first();
      const palette = p.locator('.modal:has(.pal)');
      for (const reducedMotion of ['no-preference', 'reduce'] as const) {
        await p.emulateMedia({ reducedMotion });
        // Sample on insertion, before a CDP round trip can miss the first frame.
        const samples = await p.evaluateHandle(() => {
          const states: {start?: [number, string]; exit?: [boolean, string, string, string]} = {};
          const observer = new MutationObserver(() => {
            const el = document.querySelector<HTMLElement>('.modal:has(.pal)');
            if (!el) {
              if (states.start) observer.disconnect();
              return;
            }
            const style = getComputedStyle(el);
            states.start ??= [Number(style.opacity), style.transform];
            if (el.inert) {
              const bg = getComputedStyle(el.parentElement!.querySelector('.modal-bg')!);
              states.exit = [el.inert, style.animationName, bg.animationName, bg.transform];
            }
          });
          observer.observe(document.body, { childList: true, subtree: true });
          return states;
        });
        await editor.focus();
        await p.keyboard.press('Control+Space');
        await expect(palette.locator('input')).toBeFocused();
        const { start } = await samples.jsonValue();
        if (reducedMotion === 'reduce') {
          expect(start).toEqual([1, 'none']);
        } else {
          expect(start?.[0]).toBeLessThan(1);
          expect(start?.[1]).toMatch(/^matrix\(0\.98/);
          await p.waitForTimeout(200);
          expect(await palette.evaluate(el => [getComputedStyle(el).opacity, getComputedStyle(el).transform])).toEqual(['1', 'none']);
          await p.screenshot({path: join(repo, 'qa/screens/WP-34', 'palette-' + theme + '.png'), scale: 'css'});
        }
        await p.keyboard.press('Escape');
        expect(await editor.evaluate(el => el === document.activeElement)).toBe(true);
        if (reducedMotion === 'reduce') {
          expect(await palette.count()).toBe(0);
        } else {
          const { exit } = await samples.jsonValue();
          expect(exit).toEqual([true, 'mi-surface-out', 'mi-backdrop-out', 'none']);
        }
        await palette.waitFor({state: 'detached', timeout: 250});
        await samples.dispose();
      }
    }, theme);
  });
}

test('WP34 immediate reopen and Enter', async ({}, info) => {
  await desktop(info, async p => {
    await p.emulateMedia({reducedMotion: 'no-preference'});
    await main(p).locator('#jrHost .le').first().focus();
    await p.keyboard.press('Control+Space');
    await p.keyboard.press('Escape');
    await p.keyboard.press('Control+k');
    const input = p.locator('.pal input');
    await expect(input).toBeFocused();
    await p.waitForTimeout(200);
    await expect(input).toBeFocused();
    await p.keyboard.press('ArrowDown');
    await p.keyboard.press('Enter');
    await expect(p.locator('.mod-root .workspace-leaf-content[data-type=mi-tasks]:visible')).toHaveCount(1);
    await expect(input).toHaveCount(0);
  });
});

test('WP34 menu close fallback and reopen', async ({}, info) => {
  await desktop(info, async p => {
    await p.emulateMedia({reducedMotion: 'no-preference'});
    await main(p).locator('#jrHost .le').first().focus();
    await p.keyboard.press('Control+Alt+Slash');
    const menu = p.locator('.mi-ribbon-pop:popover-open');
    await expect(menu).toBeVisible();
    await p.waitForTimeout(200);
    // Suppress completion events so both cycles exercise the 150 ms fallback.
    const result = await menu.evaluate(async (el: HTMLElement) => {
      const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
      el.hidePopover();
      const exit = el.getAnimations().find(a => a instanceof CSSAnimation && a.animationName === 'mi-surface-out');
      const closing = [el.inert, el.offsetWidth > 0, el.childElementCount > 0, !!exit];
      exit?.cancel();
      el.showPopover();
      await wait(200);
      const reopened = [!el.inert, el.matches(':popover-open'), el.childElementCount > 0];
      el.hidePopover();
      el.getAnimations().forEach(a => a.cancel());
      const retained = el.childElementCount > 0;
      await wait(200);
      return {closing, reopened, retained, remaining: el.childElementCount};
    });
    expect(result).toEqual({closing: [true,true,true,true], reopened: [true,true,true], retained: true, remaining: 0});
  });
});
