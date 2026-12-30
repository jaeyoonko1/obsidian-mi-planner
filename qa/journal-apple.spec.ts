import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Locator, Page } from '../plugin/node_modules/@playwright/test/index.js';
import { desktop, nav, tick } from './auroraHarness';
import { expect, journal, settleJournal, test } from './harness';

const monday = '2026-12-14';
const column = (p: Page, date: string) => journal(p).locator('.jr-days:not(.mi-ghost) .jr-day[data-day="' + date + '"]');
async function show(p: Page, view: 'day' | 'week' | 'month') {
  const button = journal(p).locator('[data-jr-view=' + view + ']');
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(journal(p)).toHaveAttribute('data-view', view);
  await tick(p);
  await settleJournal(p);
}

async function geometry(area: Locator) {
  await expect(area).toBeVisible();
  const box = (await area.boundingBox())!;
  expect(box.width).toBeGreaterThan(0);
  expect(box.height).toBeGreaterThan(0);
  return box;
}

test('일·주·월에서 메뉴, 할 일과 도구 고정 · 네 해상도 배율과 넘침', async ({}, info) => {
  await desktop(info, async p => {
    const root = journal(p);
    for (const [width, height, scale] of [[1366,768,1], [1920,1080,1], [2560,1440,1.25], [3840,2160,1.6]]) {
      await p.setViewportSize({ width, height });
      await tick(p);
      let first: Awaited<ReturnType<typeof geometry>>[] | undefined;
      for (const view of ['day','week','month'] as const) {
        await show(p, view);
        if (await root.locator('.jr-pane').isHidden()) await root.locator('[data-jr-todo]').click();
        await tick(p);
        const buttons = root.locator('.jr-tools :is(.jr-ribbon,.jr-idle) > button:visible');
        await expect(buttons).toHaveCount(4);
        const areas = [nav(p).locator('#side'), nav(p).locator('[data-nav=today]'),
          ...['[data-jr-left]', '[data-jr-todo]', '.jr-pane', '.jr-list-head', '.jr-list', '.jr-top', '.jr-seg', '.jr-tools']
            .map(selector => root.locator(selector)), ...await buttons.all()];
        const layout = await Promise.all(areas.map(geometry));
        first ??= layout;
        expect(layout, width + ' ' + view).toEqual(first);
        for (const box of layout) {
          expect(Math.min(box.x, box.y)).toBeGreaterThanOrEqual(-1);
          expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
          expect(box.y + box.height).toBeLessThanOrEqual(height + 1);
        }
        expect(await root.evaluate(el => Number(getComputedStyle(el).getPropertyValue('--mi-wide')))).toBe(scale);
        expect((await geometry(root.locator('.jr-top'))).height).toBeCloseTo(52 * scale, 1);
        expect(layout.at(-1)!.width).toBeCloseTo(32 * scale, 1);
        const overflow = await root.evaluate(el => {
          const areas = [el, ...el.querySelectorAll('.jr-top,.jr-tools,.jr-body,.jr-pane,.jr-list,.jr-main,.jr-head,.jr-sheet:not([hidden]),.jr-day-body,.jr-editor,.mog')];
          return areas.filter(node => node.checkVisibility() && !node.closest('[hidden]') &&
            (node.scrollWidth > node.clientWidth + 1 &&
              !(node.matches('.jr-days[data-layout=week]') && getComputedStyle(node).overflowX === 'auto') ||
              (node.scrollHeight > node.clientHeight + 1 && !/auto|scroll/.test(getComputedStyle(node).overflowY))))
            .map(node => node.className);
        });
        expect(overflow, width + ' ' + view).toEqual([]);
      }
    }
  }, 'light', 'normal');
});

function caret(line: Locator) {
  return line.evaluate(el => {
    const s = getSelection()!;
    if (!s.isCollapsed || !el.contains(s.focusNode) || !el.closest('.le')?.contains(document.activeElement)) return -1;
    const r = document.createRange();
    r.selectNodeContents(el);
    r.setEnd(s.focusNode!, s.focusOffset);
    return r.toString().length;
  });
}

test('주간 다른 칸의 글자 클릭과 일·주·월 왕복 뒤 커서, 저장 및 되돌리기', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    const read = () => readFile(join(vault, 'MI/일지/2026', monday + '.md'), 'utf8');
    const before = await read();
    await show(p, 'week');
    const day = column(p, monday);
    const line = day.locator('.le-t').first();
    await expect(line).toHaveText(/^300020 /);
    await line.scrollIntoViewIfNeeded();
    const point = await line.evaluate(el => {
      const node = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!;
      const r = document.createRange();
      r.setStart(node, 3);
      r.setEnd(node, 4);
      const box = r.getBoundingClientRect();
      return { x: box.left + box.width * .2, y: box.top + box.height / 2 };
    });
    await p.mouse.click(point.x, point.y);
    await expect(day).toHaveClass(/\bselected\b/);
    await settleJournal(p);
    await expect.poll(() => caret(line)).toBe(3);
    await p.keyboard.insertText('검');
    await expect(line).toHaveText(/^300검020 /);
    for (const view of ['day','week','month','week','day'] as const) {
      await show(p, view);
      if (view !== 'month') await expect.poll(() => caret(line)).toBe(4);
    }
    await expect.poll(read).toContain('300검020');
    await p.keyboard.press('Control+z');
    await expect(line).toHaveText(/^300020 /);
    await expect.poll(read).toBe(before);
  });
});

test('열두 번 빠른 전환 후 마지막 보기만 유지하고 전환 잔상 제거', async ({}, info) => {
  await desktop(info, async p => {
    await p.emulateMedia({ reducedMotion: 'no-preference' });
    const root = journal(p);
    await root.evaluate(async el => {
      for (const view of ['week','month','day','week','day','month','week','month','day','month','day','week']) {
        el.querySelector<HTMLButtonElement>('[data-jr-view=' + view + ']')!.click();
        await new Promise(requestAnimationFrame);
      }
    });
    await expect(root).toHaveAttribute('data-view', 'week');
    await settleJournal(p);
    await expect(p.locator('.mi-ghost,.jr-leaving')).toHaveCount(0);
    await expect(root.locator('[data-jr-view][aria-pressed=true]')).toHaveAttribute('data-jr-view', 'week');
    await expect(root.locator('.jr-sheet:visible')).toHaveAttribute('data-layout', 'week');
    await expect(root.locator('.jr-day:visible')).toHaveCount(7);
  });
});

test('조합 중 Enter와 네 방향키를 편집기와 날짜 이동이 가로채지 않는다', async ({}, info) => {
  await desktop(info, async p => {
    await show(p, 'week');
    const editor = column(p, '2026-12-15').locator('.le');
    const line = editor.locator('.le-t').first();
    await line.click();
    // The first paragraph wraps across visual lines in a week column.
    await p.keyboard.press('Control+Home');
    const text = await editor.innerText();
    const count = await editor.locator('.le-l').count();
    const offset = await caret(line);
    expect(offset).toBe(0);
    for (const flags of [{isComposing:true}, {keyCode:229}]) {
      await editor.dispatchEvent('compositionstart');
      const handled = await editor.evaluate((el, flags) =>
        ['Enter','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].filter(key =>
          !el.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true, ...flags }))), flags);
      expect(handled).toEqual([]);
      await editor.dispatchEvent('compositionend');
      await tick(p);
      expect(await editor.innerText()).toBe(text);
      await expect(editor.locator('.le-l')).toHaveCount(count);
      expect(await caret(line)).toBe(offset);
      await expect(column(p, '2026-12-15')).toHaveClass(/\bselected\b/);
      await expect(journal(p)).toHaveAttribute('data-view', 'week');
    }
  });
});

test('다음 날로 하위 줄과 연결 이슈까지 옮기고 한 번에 원복', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    const read = (path: string) => readFile(join(vault,'MI',path + '.md'),'utf8');
    const source = () => read('일지/2026/2026-12-15');
    const target = () => read('일지/2026/2026-12-16').catch((e: NodeJS.ErrnoException) => {
      if (e.code === 'ENOENT') return null;
      throw e;
    });
    const issue = () => read('이슈/T-0510');
    const before = await source(), original = await issue();
    expect(await target()).toBeNull();
    const branch = before.slice(before.indexOf('- **09:10**'), before.indexOf('- [ ] 설비사')).trimEnd();
    expect(branch).toContain('[[T-0510]]');
    await column(p, '2026-12-15').locator('.le-t').first().click({button:'right'});
    await p.locator('.menu:visible .menu-item').filter({hasText:'다음 날로 옮기기'}).click();
    await expect.poll(target).toContain(branch);
    expect(await source()).not.toMatch(/09:10|3점 재측정|T-0510/);
    expect(await source()).toContain('[[T-0509]]');
    const moved = await issue();
    expect(moved).toMatch(/^planned: "?2026-12-16"?$/m);
    const due = (source: string) => source.match(/^due: (["']?)(\d{4}-\d{2}-\d{2})\1$/m)?.[2];
    expect(due(original)).toBe('2026-12-16');
    expect(due(moved)).toBe(due(original));
    await p.locator('.mi-undo-toast:visible').filter({hasText:'다음 날로 옮기기'}).getByRole('button', {name:'되돌리기'}).click();
    await expect.poll(source).toBe(before);
    await expect.poll(target).toBeNull();
    await expect.poll(issue).toBe(original);
  });
});

test('찾기의 기록 결과에서 Enter로 해당 날짜 이동', async ({}, info) => {
  await desktop(info, async p => {
    const editor = column(p, '2026-12-15').getByRole('textbox', {name:'MI 편집기'});
    await editor.focus();
    await expect(editor).toBeFocused();
    await p.keyboard.press('Control+k');
    const input = p.locator('.mi-palette input[type="search"]');
    await expect(input).toBeFocused();
    await input.fill('300020 Pad Height 첫 Lot 도착');
    await expect(p.locator('.mi-palette .pg').filter({hasText:'기록'})).toBeVisible();
    await expect(p.locator('.mi-palette .pi.on .k')).toHaveText(monday);
    await input.press('Enter');
    await expect(input).toBeHidden();
    await expect(journal(p)).toHaveAttribute('data-ref', 'day:' + monday);
    await settleJournal(p);
    await expect(column(p, monday)).toHaveClass(/\bselected\b/);
    await expect(column(p, monday).locator('.le-t').first()).toContainText('300020 Pad Height');
  });
});

test('동작 줄이기에서 보기 전환은 불투명도만 변경', async ({}, info) => {
  await desktop(info, async p => {
    await p.emulateMedia({ reducedMotion: 'reduce' });
    const animations = await journal(p).evaluate(async root => {
      root.querySelector<HTMLButtonElement>('[data-jr-view=week]')!.click();
      for (let i = 0; i < 60; i++) {
        await new Promise(requestAnimationFrame);
        const running = [...root.querySelectorAll('.jr-sheet,.jr-head h1,.jr-day')].flatMap(el => el.getAnimations());
        if (root.getAttribute('data-view') === 'week' && running.length) return running.map(a => {
          const effect = a.effect as KeyframeEffect;
          return { duration: effect.getTiming().duration, frames: effect.getKeyframes() };
        });
      }
      return [];
    });
    expect(animations.some(a => a.frames.some(f => f.opacity === '0'))).toBe(true);
    for (const {duration, frames} of animations) {
      expect(duration).toBe(120);
      for (const f of frames) {
        expect(f.opacity).toBeDefined();
        expect(f.transform).toBeUndefined();
        expect(f.flexGrow).toBeUndefined();
      }
    }
    await settleJournal(p);
    await expect(journal(p)).toHaveAttribute('data-view', 'week');
  });
});
