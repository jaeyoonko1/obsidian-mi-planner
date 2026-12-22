import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { expect, test } from './harness';
import { desktop, main, nav, openNote, tick } from './auroraHarness';

// Columns are editor, list, tree and table pitches in CSS pixels.
const pitches = {
  compact: { compact: [22,28,24,26], normal: [26,30,30,30], cozy: [28,32,32,32] },
  normal:  { compact: [24,30,26,28], normal: [28,32,32,32], cozy: [32,36,36,36] },
  cozy:    { compact: [26,32,28,30], normal: [30,34,34,34], cozy: [36,40,40,40] },
};

type StyleRow = {
  view: string; tag: string; cls: string; text: string;
  fam: string; size: string; weight: string; ls: string;
  today: boolean; list: boolean; stacked: boolean; h?: number; radius?: string; border?: string;
};

async function collectStyles(p: Page, view: string): Promise<StyleRow[]> {
  await tick(p);
  return p.evaluate(view => {
    const rows: StyleRow[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('.mi-root *, .mi-native-inspector *')) {
      if (!el.offsetWidth || !el.offsetHeight || el.closest('.le-code, pre, .raw')) continue;
      const list = el.matches('.nv, .tr, .ir, .today-step, .today-task, .str, .grr, .irow');
      const input = el.matches('input:not([type=checkbox], [type=radio], [type=range], [type=color])');
      const own = [...el.childNodes].some(n => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
      if (!own && !input && !list) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility !== 'visible' || cs.opacity === '0') continue;
      const control = input || el.matches('button, kbd, [role=button], .btn, .chip, .badge, .pill, .tag, .ct, .id, .idl, .mono, .kbd');
      rows.push({
        view, today: !!el.closest('.mi-today'), tag: el.localName, cls: [...el.classList].slice(0, 3).join('.'),
        text: (input ? (el as HTMLInputElement).value : el.textContent ?? '').trim().slice(0, 24),
        fam: cs.fontFamily.split(',')[0].replace(/"/g, '').trim(), size: cs.fontSize,
        weight: cs.fontWeight, ls: cs.letterSpacing, list, stacked: el.matches('.wk .ir'),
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
      await expect(main(p)).toHaveAttribute('data-line-spacing', 'compact');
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
      for (const view of ['today', 'tasks', 'week', 'month', 'structure', 'issues', 'kanban', 'evaluation', 'note']) {
        if (view === 'note') await openNote(p);
        else {
          await nav(p).locator(`[data-nav=${view}]`).click();
          await expect(p.locator(`.mod-root [data-type="mi-${view}"]:visible`).first()).toBeVisible();
        }
        await expect(main(p).locator('.today-heading, .vh, .eval-title, .eval-hero').first()).toBeVisible();
        if (view === 'issues' || view === 'kanban') {
          await expect(main(p).locator(view === 'issues' ? 'tr[data-issue]' : '.kb-card').first()).toBeVisible();
          await expect(main(p).locator('[data-inline-add]').first()).toBeVisible();
          await expect(main(p).locator('.btn.pri:visible')).toHaveCount(0);
          await main(p).locator('[data-filter-facet=status]').click();
          await expect(main(p).locator('.mi-filter-pop:popover-open')).toBeVisible();
          await main(p).locator('.mi-filter-pop:popover-open').evaluate(async pop => {
            await Promise.all(pop.getAnimations().map(animation => animation.finished));
          });
        }
        const sample = await collectStyles(p, view);
        if (view === 'issues' || view === 'kanban') await p.keyboard.press('Escape');
        expect(sample.length, view).toBeGreaterThan(0);
        rows.push(...sample);
      }
      const [, list, tree, table] = pitches[density].compact;
      const stacked = Math.max(list, heights[0] + parseFloat(sizes[1]) * 1.05 + 1);
      const violations = new Set<string>();
      for (const r of rows) {
        const errors: string[] = [];
        if (r.fam !== 'Pretendard Variable') errors.push(r.fam);
        const customSize = r.today && [14,17,21,24].some(px=>Math.abs(parseFloat(r.size)-px*parseFloat(sizes[2])/13)<0.01);
        if (!sizes.includes(r.size) && !customSize) errors.push('size=' + r.size);
        if (!['400', '500', '600'].includes(r.weight) && !(r.today && r.weight==='700' && (r.tag==='h1' || r.cls.includes('today-mark')))) errors.push('weight=' + r.weight);
        if (r.ls !== 'normal' && !(parseFloat(r.ls) <= 0)) errors.push('spacing=' + r.ls);
        const rowHeight = r.stacked ? stacked : /^(nv|tr)\b/.test(r.cls) ? tree : /^(str|grr)\b/.test(r.cls) ? table : list;
        const allowed = r.today && r.list ? [36] : r.today && (r.tag === 'input' || /today-more/.test(r.cls)) ? [36] :
          r.today && r.tag==='button' ? [...heights,28,32] : r.list ? [rowHeight] : r.tag === 'kbd' ? [heights[0]] : heights;
        const height = r.h;
        if (height !== undefined && !allowed.some(h => Math.abs(h - height) < 0.05)) errors.push('height=' + height);
        if (r.tag === 'kbd' && (r.size !== sizes[0] || r.weight !== '500')) errors.push('kbd=' + r.size + '/' + r.weight);
        const radii = r.tag === 'kbd' ? ['4px'] : ['6px', '10px', '50%'];
        if (r.today && r.list) radii.push('8px');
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

      const popup = p.context().pages().find(page => page !== p && page.url() === 'about:blank')
        ?? p.context().waitForEvent('page');
      await nav(p).locator('[data-action=settings]').click();
      const settings = await popup;
      const group = settings.getByRole('group', { name: '줄 간격' });
      for (const [value, label] of [['compact','촘촘'], ['normal','보통'], ['cozy','넓게']] as const) {
        const button = group.getByRole('button', { name: label });
        if (value !== 'compact') await button.click();
        await expect(button).toHaveAttribute('aria-pressed', 'true');
        await expect(main(p)).toHaveAttribute('data-line-spacing', value);
        await expect(main(p)).toHaveAttribute('data-density', density);
        const [editor, listPitch, treePitch, tablePitch] = pitches[density][value];
        const result = await main(p).locator('.le-l.k-b .le-t').first().evaluate(text => {
          const css = getComputedStyle(text);
          const marker = text.parentElement!.querySelector('.le-m > *')!.getBoundingClientRect();
          const first = text.getBoundingClientRect().top + parseFloat(css.paddingTop) + parseFloat(css.lineHeight) / 2;
          return {
            pitch: text.parentElement!.getBoundingClientRect().height,
            ratio: parseFloat(css.lineHeight) / parseFloat(css.fontSize),
            offset: marker.top + marker.height / 2 - first,
            strides: ['--mi-row','--mi-nav','--mi-srh'].map(key => parseFloat(css.getPropertyValue(key))),
          };
        });
        expect(result.pitch).toBeCloseTo(editor, 1);
        expect(result.ratio).toBeCloseTo(value === 'compact' ? 1.4 : 1.5, 2);
        expect(result.offset).toBeCloseTo(0, 1);
        expect(result.strides).toEqual([listPitch, treePitch, tablePitch]);
        await expect(nav(p).locator('.tr').first()).toHaveCSS('height', treePitch + 'px');
      }
    }, theme, density);
  });
}
