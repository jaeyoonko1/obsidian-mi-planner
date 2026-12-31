import { join } from 'node:path';
import type { Locator, Page, TestInfo } from '../plugin/node_modules/@playwright/test/index.js';
import { repo } from '../tools/vault-fixtures.mjs';
import { desktop, main, nav, openNote, tick } from './auroraHarness';
import { openJournal, openInspectorDock, expect, test } from './harness';

const controls = 'button,[role=button],.nv,.row,[data-iss],.tr,.chip,.seg button,.str,.grr,.lk,.wl,.idl,a,.kb-card,tr[data-issue]';

async function sample(root: Locator, limit: number) {
  // The column editor inserts a temporary .col-grip button on pointerover.
  // It must not shift the indices of the controls measured before the move.
  const candidates = root.locator(':is(' + controls + '):not(.col-grip)');
  const indices = await candidates.evaluateAll((nodes, limit) => {
    const first = new Map<string, number>();
    const rest: number[] = [];
    for (const [i, el] of nodes.entries()) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      if (!hit || !el.contains(hit)) continue;
      const key = el.tagName + '.' + el.className + (el.matches(':disabled') ? ':disabled' : '');
      if (first.has(key)) rest.push(i);
      else first.set(key, i);
    }
    return [...first.values(), ...rest].slice(0, limit);
  }, limit);
  return indices.map(i => candidates.nth(i));
}

function appearance(target: Locator) {
  return target.evaluate(el => {
    const properties = [
      'background-color', 'background-image', 'color', 'fill', 'stroke', 'opacity',
      'font-weight', 'font-size', 'border-top-color', 'border-right-color', 'border-bottom-color',
      'border-left-color', 'box-shadow', 'text-shadow', 'outline', 'text-decoration',
      'filter', 'transform', 'scale', 'translate', 'width', 'height', 'cursor',
    ];
    const result: Record<string, string> = {};
    function read(node: Element, prefix: string, pseudo?: string) {
      const style = getComputedStyle(node, pseudo);
      for (const prop of properties) result[prefix + prop] = style.getPropertyValue(prop);
    }
    read(el, '');
    read(el, '::before/', '::before');
    el.querySelectorAll('button,svg,.tw,.row-acc,.go,.box').forEach((child, i) => {
      // Empty assignee and default priority are hover/focus edit actions in the task list and in Structure.
      const taskAction = el.matches('#tl2 .ir, .str') && child.matches(
        '.mi-inline-fields button[data-inline-field=assignee][data-inline-value=""],' +
        '.mi-inline-fields button[data-inline-field=priority][data-inline-value=normal]');
      const accessory = taskAction || el.matches('.row,.tr,.ir,.str,.today-step,.today-task,.mi-hit-row,.kb-card') &&
        child.matches('.tw,.row-acc,.go,.grip,.mi-tree-add,[data-mini-edit],[data-kb-grip]');
      read(child, (accessory ? 'accessory' : 'child') + i + '/');
    });
    return {
      label: el.tagName + '.' + el.className,
      link: el.matches('.lk,.wl,.idl,a'),
      card: el.matches('.kb-card[data-kb-card]'),
      styles: result,
    };
  });
}

async function hoverDiff(p: Page, target: Locator, before: Record<string, string>): Promise<string[]> {
  await target.hover();
  await p.waitForTimeout(120);
  const { styles: after } = await appearance(target);
  return Object.keys(after).filter(key => before[key] !== after[key])
    .filter(key => !/^accessory\d+\/opacity$/.test(key))
    .map(key => key.split('/').at(-1)!);
}

// Composite the actual inset fill over the sidebar, including translucent ancestor surfaces.
async function contrast(row: Locator) {
  return row.evaluate(el => {
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const paint = (color: string) => {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
    };
    const luminance = () => {
      const [r, g, b] = Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3), byte => {
        const v = byte / 255;
        return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
      });
      return .2126 * r + .7152 * g + .0722 * b;
    };
    const layers = [];
    for (let node: Element | null = el; node; node = node.parentElement) layers.push(getComputedStyle(node).backgroundColor);
    paint('white');
    layers.reverse().forEach(paint);
    const bg = luminance();
    paint(getComputedStyle(el, '::before').backgroundColor);
    const fill = luminance();
    return (Math.max(bg, fill) + .05) / (Math.min(bg, fill) + .05);
  });
}

for (const theme of ['dark', 'light']) {
  test('Structure · 접힘 화살표와 코드 열 · ' + theme, async ({}, info: TestInfo) => {
    await desktop(info, async p => {
      const shots = process.env.MI_SHOTS === '1';
      const capture = async (state: 'off' | 'on') => {
        if (!shots) return;
        await tick(p);
        await p.screenshot({
          path: join(repo, 'release/screens/0.6.3', `structure-code-${state}-${theme}.png`),
          animations: 'disabled', scale: 'css',
        });
      };
      await nav(p).locator('[data-nav=structure]').click();
      const tree = p.locator('.mod-root .mi-structure:visible');
      const parent = tree.locator('.str[data-issue="T-0506"]');
      await expect(parent.locator('button.tw.open')).toBeVisible();
      await expect(tree.locator('.str button.no')).toHaveCount(0);
      await expect(tree.locator('.mi-board-code')).toHaveCount(0);

      // Leave enough room for the last column in both 1440×900 captures.
      if (shots) await p.evaluate(() => window.app!.workspace.rightSplit.collapse());
      await parent.locator('button.tw.open').click();
      await p.mouse.move(1, 1);
      // Let the hover fade finish before testing the resting opacity.
      await p.waitForTimeout(250);
      const collapsed = parent.locator('button.tw:not(.open)');
      await expect(collapsed).toBeInViewport();
      await expect(collapsed).toHaveCSS('opacity', '1');
      await expect(tree.locator('.str button.tw.open').first()).toHaveCSS('opacity', '1');
      await capture('off');

      await tree.locator('[data-action=columns]').click();
      const dialog = p.getByRole('dialog', { name: '열 · 정렬' });
      const code = dialog.getByRole('checkbox', { name: '코드', exact: true });
      await expect(code).not.toBeChecked();
      await code.check();
      await dialog.locator('button[type=submit]').click();
      await expect(dialog).toBeHidden();
      await p.mouse.move(1, 1);
      const header = tree.locator('.sth .mi-board-code');
      await expect(header).toBeVisible();
      await expect(header).toHaveText('코드');
      const ids = await tree.locator('.str').evaluateAll(rows => rows.map(row => row.getAttribute('data-issue')!));
      expect(ids.length).toBeGreaterThan(0);
      await expect(tree.locator('.str .mi-board-code:visible')).toHaveText(ids);
      if (shots) await expect(header).toBeInViewport({ ratio: 1 });
      await capture('on');
    }, theme);
  });

  test('hover ' + theme, async ({}, info) => {
    test.setTimeout(300_000);
    await desktop(info, async p => {
      await openInspectorDock(p);
      const row = nav(p).locator('.nv[data-nav=tasks]');
      await row.hover();
      await p.waitForTimeout(120);
      if (theme === 'light') await expect.poll(() => contrast(row)).toBeGreaterThanOrEqual(1.08);
      else await expect.poll(() => row.evaluate(el => getComputedStyle(el, '::before').backgroundColor)).toBe('rgba(255, 255, 255, 0.06)');

      for (const view of ['today', 'tasks', 'week', 'month', 'structure', 'issues', 'kanban', 'evaluation', 'note']) {
        if (view === 'note') await openNote(p);
        else if (view === 'today' || view === 'week' || view === 'month') await openJournal(p, view === 'today' ? 'day' : view);
        else {
          await nav(p).locator('[data-nav=' + view + ']').click();
          await expect(p.locator('.mod-root [data-type="mi-' + view + '"]:visible').first()).toBeVisible();
        }
        await p.mouse.move(1, 1);
        await tick(p);
        await p.waitForTimeout(250);
        const side = await sample(nav(p), 4);
        const inspector = await sample(p.locator('.mi-native-inspector:visible'), 4);
        const content = await sample(main(p), 40 - side.length - inspector.length);
        expect(content.length, view).toBeGreaterThan(0);
        // Capture a neutral baseline once, before any parent row can reveal its children.
        const targets = [...content, ...side, ...inspector];
        const baseline = await Promise.all(targets.map(appearance));
        for (const [i, target] of targets.entries()) {
          const { styles, link, card, label: control } = baseline[i];
          const label = view + ' ' + control;
          const changes = await hoverDiff(p, target, styles);
          expect(changes.filter(prop => prop !== 'background-color'), label).toEqual([]);
          expect(styles.cursor, label).toBe(card ? 'grab' : link ? 'pointer' : 'default');
        }
      }
    }, theme, 'normal');
  });
}
