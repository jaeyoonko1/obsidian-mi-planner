import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { expect, test } from './harness';
import { desktop, main, nav, openNote, tick } from './auroraHarness';

type StyleRow = {
  view: string; tag: string; cls: string; text: string;
  fam: string; size: string; weight: string; ls: string;
  list: boolean; h?: number; radius?: string; border?: string;
};

async function collectStyles(p: Page, view: string): Promise<StyleRow[]> {
  await tick(p);
  return p.evaluate(view => {
    const rows: StyleRow[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('.mi-root *, .mi-native-inspector *')) {
      if (!el.offsetWidth || !el.offsetHeight || el.closest('.le-code, pre, .raw')) continue;
      const list = el.matches('.nv, .tr, .ir, .msr, .str, .grr, .irow');
      const input = el.matches('input:not([type=checkbox], [type=radio], [type=range], [type=color])');
      const own = [...el.childNodes].some(n => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
      if (!own && !input && !list) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility !== 'visible' || cs.opacity === '0') continue;
      const control = input || el.matches('button, kbd, [role=button], .btn, .chip, .badge, .pill, .tag, .ct, .id, .idl, .mono, .kbd');
      rows.push({
        view, tag: el.localName, cls: [...el.classList].slice(0, 3).join('.'),
        text: (input ? (el as HTMLInputElement).value : el.textContent ?? '').trim().slice(0, 24),
        fam: cs.fontFamily.split(',')[0].replace(/"/g, '').trim(), size: cs.fontSize,
        weight: cs.fontWeight, ls: cs.letterSpacing, list,
        h: control || list ? el.getBoundingClientRect().height : undefined,
        radius: control ? cs.borderRadius : undefined, border: control ? cs.borderWidth : undefined,
      });
    }
    return rows;
  }, view);
}

for (const theme of ['dark', 'light']) for (const density of ['compact', 'normal', 'cozy'] as const) {
  test(`consistency ${theme} ${density}`, async ({}, info) => {
    await desktop(info, async p => {
      await expect(p.locator('body')).toHaveClass(new RegExp('theme-' + theme));
      await expect(main(p)).toHaveAttribute('data-density', density);
      // Resolve calc() in the same density scope as the rendered controls.
      const { sizes, heights } = await main(p).evaluate(root => {
        const probe = document.createElement('span');
        probe.style.cssText = 'position:absolute;visibility:hidden';
        root.append(probe);
        const sizes = ['xs', 'sm', 'md', 'lg', 'xl'].map(key => {
          probe.style.fontSize = `var(--mi-t-${key})`;
          return getComputedStyle(probe).fontSize;
        });
        const heights = ['tag', 'sm', 'md'].map(key => {
          probe.style.height = `var(--mi-h-${key})`;
          return probe.getBoundingClientRect().height;
        });
        probe.remove();
        return { sizes, heights };
      });
      const rows: StyleRow[] = [];
      for (const view of ['today', 'tasks', 'week', 'month', 'structure', 'evaluation', 'note']) {
        if (view === 'note') await openNote(p);
        else {
          await nav(p).locator(`[data-nav=${view}]`).click();
          await expect(p.locator(`.mod-root [data-type="mi-${view}"]:visible`).first()).toBeVisible();
        }
        await expect(main(p).locator('.vh, .eval-title, .eval-hero').first()).toBeVisible();
        const sample = await collectStyles(p, view);
        expect(sample.length, view).toBeGreaterThan(0);
        rows.push(...sample);
      }
      const rowHeight = { compact: 32, normal: 36, cozy: 40 }[density];
      const violations = new Set<string>();
      for (const r of rows) {
        const errors: string[] = [];
        if (r.fam !== 'Pretendard Variable') errors.push(r.fam);
        if (!sizes.includes(r.size)) errors.push('size=' + r.size);
        if (!['400', '500', '600'].includes(r.weight)) errors.push('weight=' + r.weight);
        if (r.ls !== 'normal' && !(parseFloat(r.ls) <= 0)) errors.push('spacing=' + r.ls);
        const allowed = r.list ? [rowHeight] : r.tag === 'kbd' ? [heights[0]] : heights;
        const height = r.h;
        if (height !== undefined && !allowed.some(h => Math.abs(h - height) < 0.05)) errors.push('height=' + height);
        if (r.tag === 'kbd' && (r.size !== sizes[0] || r.weight !== '500')) errors.push('kbd=' + r.size + '/' + r.weight);
        const radii = r.tag === 'kbd' ? ['4px'] : ['6px', '10px', '50%'];
        if (r.radius && !radii.includes(r.radius)) errors.push('radius=' + r.radius);
        if (r.border && r.tag !== 'input' && r.border !== '0px') errors.push('border=' + r.border);
        if (errors.length) violations.add(`${r.view}:${r.tag}.${r.cls}:"${r.text}" → ${errors.join(', ')}`);
      }
      expect([...violations].slice(0, 20), `${violations.size} inconsistent elements`).toEqual([]);
      expect(new Set(sizes).size).toBe(5);
      expect(new Set(heights).size).toBe(3);
      const scale = parseFloat(sizes[2]) / 13;
      if (density === 'compact') expect(scale).toBeLessThan(1);
      if (density === 'normal') expect(scale).toBe(1);
      if (density === 'cozy') expect(scale).toBeGreaterThan(1);
      [11, 12, 13, 15, 20].forEach((px, i) => expect(parseFloat(sizes[i])).toBeCloseTo(px * scale, 2));
      [20, 24, 28].forEach((px, i) => expect(heights[i]).toBeCloseTo(px * scale, 1));
    }, theme, density);
  });
}
