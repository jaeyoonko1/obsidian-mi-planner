import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { openJournal, expect, test } from './harness';
import { desktop, main, nav, openNote, tick } from './auroraHarness';

// Columns are editor, list, tree and table pitches in CSS pixels.
const pitches = {
  compact: { compact: [24,28,24,26], normal: [26,30,30,30], cozy: [28,32,32,32] },
  normal:  { compact: [26,30,26,28], normal: [28,32,32,32], cozy: [32,36,36,36] },
  cozy:    { compact: [28,32,28,30], normal: [30,34,34,34], cozy: [36,40,40,40] },
};

type StyleRow = {
  view: string; tag: string; cls: string; text: string;
  fam: string; size: string; weight: string; ls: string;
  inlineLines?: number; foldWidth?: number; sidebar: boolean; unitHeight?: number; unitRadius?: number; line: number; today: boolean; list: boolean; stacked: boolean; h?: number; radius?: string; border?: string;
};

async function collectStyles(p: Page, view: string): Promise<StyleRow[]> {
  await tick(p);
  return p.evaluate(view => {
    const rows: StyleRow[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('.mi-root *, .mi-native-inspector *')) {
      if (!el.offsetWidth || !el.offsetHeight || el.closest('.mi-ghost, .le-code, pre, .raw')) continue;
      const list = el.matches('.nv, .tr, .ir, .today-step, .today-task, .str, .grr, .irow');
      const input = el.matches('input:not([type=checkbox], [type=radio], [type=range], [type=color])');
      const own = [...el.childNodes].some(n => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
      if (!own && !input && !list) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility !== 'visible' || cs.opacity === '0') continue;
      const control = input || el.matches('button, kbd, [role=button], .btn, .chip, .badge, .pill, .tag, .ct, .id, .idl, .mono, .kbd');
      const sidebar = !!el.closest('#side');
      const unitHeight = el.matches('#side .find') ? 32 : el.matches('#side :is(.nv,.tr)') ? 24 :
        el.matches('.jr-seg button') ? 28 : el.matches('.jr-top button,.jr-head button,.jr-list-head button') ? 30 :
        el.matches('.jr-list :is(.today-row,.today-more,#qa)') ? 28 :
        el.matches('.jr-list :is(.today-section button,.stall-more)') ? 24 :
        el.matches('.mog [data-issues-expand]') ? 21 :
        el.matches('[data-layout=day] .jr-day-head button') ? 25 : undefined;
      const unitRadius = el.matches('#side .find,.jr-list .today-row') ? 8 :
        el.matches('#side :is(.tr,.nv),.jr-top button,.jr-head button,.jr-list-head button') ? 7 :
        el.matches('.jr-list :is(.today-section button,.today-more,.stall-more),.jr-day-head button') ? 6 : undefined;
      const fold = el.matches('.mi-jr .le .le-l .le-f');
      const title = el.matches('.today-task') && el.querySelector('.today-title');
      const wrapped = title && new Set([...title.querySelectorAll('span')].flatMap(span => [...span.getClientRects()]).map(rect => rect.top)).size > 1;
      let inlineLines: number | undefined;
      if (el.matches('.mi-jr .le-t button.wl')) {
        const range = el.ownerDocument.createRange();
        range.selectNodeContents(el);
        inlineLines = new Set([...range.getClientRects()].map(rect => rect.top)).size;
      }
      rows.push({
        foldWidth: fold ? parseFloat(cs.width) : undefined, inlineLines,
        sidebar, unitHeight, unitRadius, line: parseFloat(cs.lineHeight),
        view, today: !!el.closest('.mi-jr'), tag: el.localName, cls: [...el.classList].slice(0, 3).join('.'),
        text: (input ? (el as HTMLInputElement).value : el.textContent ?? '').trim().slice(0, 24),
        fam: cs.fontFamily.split(',')[0].replace(/"/g, '').trim(), size: cs.fontSize,
        weight: cs.fontWeight, ls: cs.letterSpacing, list, stacked: false,
        // A title too long for the narrow list takes a second line. Every one-line row keeps the row height.
        h: fold ? parseFloat(cs.height) : wrapped ? undefined : control || list ? el.getBoundingClientRect().height : undefined,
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
        else if (view === 'today' || view === 'week' || view === 'month') await openJournal(p, view === 'today' ? 'day' : view);
        else {
          await nav(p).locator(`[data-nav=${view}]`).click();
          await expect(p.locator(`.mod-root [data-type="mi-${view}"]:visible`).first()).toBeVisible();
        }
        await expect(main(p).locator('.jr-head, .vh, .eval-title, .eval-hero').first()).toBeVisible();
        if (view === 'issues' || view === 'kanban') {
          await expect(main(p).locator(view === 'issues' ? 'tr[data-issue]' : '.kb-card').first()).toBeVisible();
          await expect(main(p).locator('[data-inline-add]').first()).toBeVisible();
          await expect(main(p).locator('.btn.pri:visible')).toHaveCount(0);
          await main(p).locator('[data-filter-facet=status]:not(.mi-ghost *)').click();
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
      const scale = parseFloat(sizes[2]) / 13;
      const violations = new Set<string>();
      for (const r of rows) {
        const errors: string[] = [];
        if (r.fam !== 'Pretendard Variable') errors.push(r.fam);
        const units = r.sidebar ? [12,13,14] : r.today ? [11,11.5,12,12.5,13,13.5,14,15,16,20,21,24,28] : [14,16]; // content follows the journal text
        const customSize = units.some(px => Math.abs(parseFloat(r.size) - px * scale) < .01);
        if (!sizes.includes(r.size) && !customSize) errors.push('size=' + r.size);
        const strong = r.today && ((r.weight === '650' && r.tag === 'b') ||
          (r.weight === '700' && (['h1','h2','b'].includes(r.tag) || /today-mark|jr-urgent/.test(r.cls))));
        if (!['400','500','600'].includes(r.weight) && !strong) errors.push('weight=' + r.weight);
        if (r.ls !== 'normal' && !(parseFloat(r.ls) <= 0)) errors.push('spacing=' + r.ls);
        const rowHeight = r.stacked ? stacked : /^(nv|tr)\b/.test(r.cls) ? tree : /^(str|grr)\b/.test(r.cls) ? table : list;
        const navKey = r.sidebar && r.tag === 'kbd';
        if (r.foldWidth !== undefined && Math.abs(r.foldWidth - parseFloat(r.size)) >= .05) errors.push('width=' + r.foldWidth);
        const allowed = r.foldWidth !== undefined ? [1.5 * parseFloat(r.size)] :
          r.inlineLines !== undefined ? [Math.max(heights[0], r.inlineLines * 1.3 * parseFloat(r.size))] :
          r.unitHeight !== undefined ? [r.unitHeight * scale] : navKey ? [r.line] :
          r.list ? [rowHeight] : r.tag === 'kbd' ? [heights[0]] : [...heights, 22 * scale, 23 * scale]; // task and structure cells around 16px text
        const height = r.h;
        const fits = r.inlineLines !== undefined && height! >= heights[0] && height! <= Math.max(rowHeight, allowed[0]);
        if (height !== undefined && !fits && !allowed.some(h => Math.abs(h - height) < 0.05)) errors.push('height=' + height);
        if (r.tag === 'kbd' && (r.size !== sizes[navKey ? 1 : 0] || r.weight !== (navKey ? '400' : '500'))) errors.push('kbd=' + r.size + '/' + r.weight);
        const radii = r.tag === 'kbd' ? ['4px'] : ['6px', '10px', '50%'];
        if (r.radius && (r.unitRadius === undefined ? !radii.includes(r.radius) :
          Math.abs(parseFloat(r.radius) - r.unitRadius * scale) > .01)) errors.push('radius=' + r.radius);
        if (r.border && r.tag !== 'input' && r.border !== '0px') errors.push('border=' + r.border);
        if (errors.length) violations.add(`${r.view}:${r.tag}.${r.cls}:"${r.text}" → ${errors.join(', ')}`);
      }
      expect([...violations], `${violations.size} inconsistent elements`).toEqual([]);
      expect(new Set(sizes).size).toBe(5);
      expect(new Set(heights).size).toBe(3);
      if (density === 'compact') expect(scale).toBeLessThan(1);
      if (density === 'normal') expect(scale).toBe(1);
      if (density === 'cozy') expect(scale).toBeGreaterThan(1);
      // The two smallest sizes never go below 11px and 12px.
      [11, 12, 13, 15, 20].forEach((px, i) => expect(parseFloat(sizes[i])).toBeCloseTo(i < 2 ? Math.max(px, px * scale) : px * scale, 2));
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
        const side = nav(p).locator('#side');
        const find = (await side.locator('.find').boundingBox())!;
        expect(find.height).toBeCloseTo(32 * scale, 1);
        const menu = await side.locator('.tr:visible, .nv:visible').evaluateAll(els => els.map(el => el.getBoundingClientRect().height));
        expect(menu.length).toBeGreaterThan(0);
        for (const height of menu) expect(height).toBeCloseTo(24 * scale, 1);
      }
    }, theme, density);
  });
}
