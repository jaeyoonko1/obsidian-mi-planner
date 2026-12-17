import type { Locator, Page } from '../plugin/node_modules/@playwright/test/index.js';
import { desktop, main, nav, openNote, tick } from './auroraHarness';
import { expect, test } from './harness';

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
      const accessory = el.matches('.row,.tr,.ir,.str,.msr,.mi-hit-row,.kb-card') &&
        child.matches('.tw,.row-acc,.go,.grip,.no,.mi-tree-add,[data-mini-edit],[data-kb-grip]');
      read(child, (accessory ? 'accessory' : 'child') + i + '/');
    });
    return {
      label: el.tagName + '.' + el.className,
      link: el.matches('.lk,.wl,.idl,a'),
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
  test('hover ' + theme, async ({}, info) => {
    test.setTimeout(300_000);
    await desktop(info, async p => {
      const row = nav(p).locator('.nv[data-nav=tasks]');
      await row.hover();
      await p.waitForTimeout(120);
      if (theme === 'light') await expect.poll(() => contrast(row)).toBeGreaterThanOrEqual(1.08);
      else await expect.poll(() => row.evaluate(el => getComputedStyle(el, '::before').backgroundColor)).toBe('rgba(255, 255, 255, 0.07)');

      for (const view of ['today', 'tasks', 'week', 'month', 'structure', 'issues', 'kanban', 'evaluation', 'note']) {
        if (view === 'note') await openNote(p);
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
          const { styles, link, label: control } = baseline[i];
          const label = view + ' ' + control;
          const changes = await hoverDiff(p, target, styles);
          expect(changes.filter(prop => prop !== 'background-color'), label).toEqual([]);
          expect(styles.cursor, label).toBe(link ? 'pointer' : 'default');
        }
      }
    }, theme, 'normal');
  });
}
