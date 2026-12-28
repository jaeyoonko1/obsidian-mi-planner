import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { desktop, main, nav } from './auroraHarness';
import { M } from '../plugin/src/ui/spring';
import { expect, test } from './harness';

test('WP38 new surfaces · filter motion and immediate reopen', async ({}, info) => {
  await desktop(info, async p => {
    for (const view of ['issues', 'kanban']) {
      await nav(p).locator(`[data-nav=${view}]`).click();
      for (const reducedMotion of ['no-preference', 'reduce'] as const) {
        await p.emulateMedia({ reducedMotion });
        const toggle = main(p).locator('[data-filter-facet=status]:not(.mi-ghost *)');
        const state = await toggle.evaluate(button => {
          const pop = document.getElementById(button.getAttribute('aria-controls')!)!;
          button.click();
          const frames = () => pop.getAnimations().filter(a => a instanceof Animation && !(a instanceof CSSTransition))
            .flatMap(a => (a.effect as KeyframeEffect).getKeyframes());
          const opening = frames();
          pop.hidePopover();
          const closing = {inert:pop.inert, frames:frames()};
          pop.showPopover();
          return { opening, closing, reopened: !pop.inert && pop.matches(':popover-open') };
        });
        expect(state.reopened).toBe(true);
        expect(state.closing.inert).toBe(true);
        expect(state.opening[0].opacity).toBe('0');
        expect(state.opening.at(-1)?.opacity).toBe('1');
        expect(state.closing.frames.at(-1)?.opacity).toBe('0');
        if (reducedMotion === 'reduce') {
          expect([...state.opening,...state.closing.frames].some(f => f.transform)).toBe(false);
        } else {
          expect(state.opening[0].transform).toBe('scale(0.98)');
          expect(state.closing.frames.at(-1)?.transform).toBe('scale(0.99)');
        }
        await p.keyboard.press('Escape');
        await expect(main(p).locator('.mi-filter-pop:popover-open')).toHaveCount(0);
        await expect(main(p).locator('.mi-filter-pop.mi-closing')).toHaveCount(0);
      }
    }
  });
});

for (const theme of ['dark', 'light']) {
  test('WP34 palette motion ' + theme, async ({}, info) => {
    await desktop(info, async p => {
      const editor = main(p).locator('.jr-days:not(.mi-ghost) .jr-day.selected .jr-editor:visible .le').first();
      const palette = p.locator('.mi-palette-panel:not(.mi-ghost)');
      for (const reducedMotion of ['no-preference', 'reduce'] as const) {
        await p.emulateMedia({ reducedMotion });
        // Sample on insertion, before a CDP round trip can miss the first frame.
        const samples = await p.evaluateHandle(() => {
          function snapshot(el: HTMLElement) {
            const animation = el.getAnimations().find(a => (a.effect as KeyframeEffect).getKeyframes().some(f => f.opacity !== undefined));
            const effect = animation?.effect as KeyframeEffect | undefined;
            return {inert:el.inert, duration:effect?.getTiming().duration, frames:effect?.getKeyframes() ?? []};
          }
          const states: {start?: ReturnType<typeof snapshot>; exit?: ReturnType<typeof snapshot>; backdrop?: string} = {};
          const observer = new MutationObserver(() => {
            const el = document.querySelector<HTMLElement>('.mi-palette-panel:not(.mi-ghost)');
            const ghost = document.querySelector<HTMLElement>('.mi-palette-panel.mi-ghost');
            if (el && !states.start) {
              states.start = snapshot(el);
              states.backdrop = getComputedStyle(el.parentElement!.querySelector('.modal-bg')!).transform;
            }
            if (ghost) { states.exit = snapshot(ghost); observer.disconnect(); }
          });
          observer.observe(document.body, { childList: true, subtree: true });
          return states;
        });
        await editor.focus();
        await p.keyboard.press('Control+Space');
        await expect(palette.locator('input')).toBeFocused();
        const { start, backdrop } = await samples.jsonValue();
        const reduced = reducedMotion === 'reduce';
        expect(backdrop).toBe('none');
        expect(start?.duration).toBe(reduced ? 120 : M.open.duration);
        expect(start?.frames[0].opacity).toBe('0');
        expect(start?.frames.at(-1)?.opacity).toBe('1');
        if (reduced) expect(start?.frames.some(f => f.transform)).toBe(false);
        else expect(start?.frames[0].transform).toBe('translateY(calc(var(--jr-u) * -14)) scale(.95)');
        await expect.poll(() => palette.evaluate(el => [getComputedStyle(el).opacity, getComputedStyle(el).transform])).toEqual(['1','none']);
        if (!reduced) await p.screenshot({path: join(repo, 'qa/screens/WP-34', 'palette-' + theme + '.png'), scale: 'css'});
        await p.keyboard.press('Escape');
        await expect(editor).toBeFocused();
        await expect(palette).toHaveCount(0);
        const { exit } = await samples.jsonValue();
        expect(exit?.inert).toBe(true);
        expect(exit?.duration).toBe(reduced ? 120 : M.out.duration);
        expect(exit?.frames.at(-1)?.opacity).toBe('0');
        expect(exit?.frames.at(-1)?.transform).toBe(reduced ? undefined : 'scale(0.97)');
        await expect(p.locator('.mi-palette-panel.mi-ghost')).toHaveCount(0, {timeout: 250});
        await samples.dispose();
      }
    }, theme);
  });
}

test('WP34 immediate reopen and Enter', async ({}, info) => {
  await desktop(info, async p => {
    await p.emulateMedia({reducedMotion: 'no-preference'});
    await main(p).locator('.jr-days:not(.mi-ghost) .jr-day.selected .jr-editor:visible .le').first().focus();
    await p.keyboard.press('Control+Space');
    await p.keyboard.press('Escape');
    await p.keyboard.press('Control+k');
    const input = p.locator('.mi-palette input');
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
    await main(p).locator('.jr-days:not(.mi-ghost) .jr-day.selected .jr-editor:visible .le').first().focus();
    await p.keyboard.press('Control+Alt+Slash');
    const menu = p.locator('.mi-ribbon-pop:popover-open');
    await expect(menu).toBeVisible();
    await p.waitForTimeout(200);
    // Cancel both exits to cover cleanup and immediate reopen before the cancel callback.
    const result = await menu.evaluate(async (el: HTMLElement) => {
      const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
      el.hidePopover();
      const exit = el.getAnimations().find(a => a.effect?.getTiming().duration === 150 &&
        (a.effect as KeyframeEffect).getKeyframes().at(-1)?.opacity === '0');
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
