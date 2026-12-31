import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { desktop, main, nav } from './auroraHarness';
import { expect, test } from './harness';

const open = (p: Page, name: string) => nav(p).locator('[data-nav="' + name + '"]').click();
const panel = (p: Page) => p.locator('.mi-peek:visible');
const command = (p: Page, name: string) =>
  p.evaluate(id => window.app!.commands.executeCommandById('mi-planner:' + id), name);

test('D1, D2, D4, D7, D10 · detail keeps fast changes, independent undo and keyboard focus', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    await open(p, 'issues');
    await main(p).locator('[data-issue-detail=T-0509]').click();
    const detail = panel(p);
    const file = () => readFile(join(vault, 'MI/이슈/T-0509.md'), 'utf8');
    const pair = async (a: string, b: string) => {
      const second = detail.locator(b);
      await expect(second).toBeVisible();
      await expect.poll(() => second.boundingBox()).not.toBeNull();
      const point = (await second.boundingBox())!;
      await detail.locator(a).click();
      await p.waitForTimeout(100);
      await p.mouse.click(point.x + point.width / 2, point.y + point.height / 2);
    };
    const hold = '[data-field=status][data-value=hold]';
    await pair(hold, '[data-field=priority][data-value=high]');
    await expect.poll(file).toMatch(/^status: "?hold"?\r?\npriority: "?high"?/m);
    await expect(detail.locator('.toast')).toContainText('T-0509 우선순위');
    await p.keyboard.press('Control+z');
    await expect.poll(file).toMatch(/^status: "?hold"?\r?\npriority: "?normal"?/m);
    await p.keyboard.press('Control+z');
    await expect.poll(file).toMatch(/^status: "?doing"?/m);
    await pair(hold, '[data-field=status][data-value=done]');
    await expect.poll(file).toMatch(/^status: "?done"?/m);
    await expect(detail.locator('[data-panel-open=due]')).not.toContainText('지남');
    await p.keyboard.press('Control+z');
    await expect.poll(file).toMatch(/^status: "?hold"?/m);
    await p.keyboard.press('Control+z');
    await expect.poll(file).toMatch(/^status: "?doing"?/m);
    await detail.locator('[data-panel-open=assignee]').click();
    await expect(detail.locator('[data-panel-pop=assignee]')).toBeVisible();
    await p.keyboard.press('Escape');
    const title = detail.locator('[data-input=title]');
    await title.fill('길게 입력한 이슈 제목 '.repeat(24));
    expect(await title.evaluate(el => el.clientHeight / parseFloat(getComputedStyle(el).lineHeight))).toBeLessThanOrEqual(3.1);
    await title.press('Escape');
    const memo = detail.locator('[data-inspector-memo] .le');
    await memo.click();
    await p.keyboard.insertText('상세 메모 확인');
    await p.keyboard.press('Control+k');
    await expect(p.locator('.mi-palette input').first()).toBeFocused();
    await p.keyboard.press('Escape');
    await expect(memo).toBeFocused();
    await p.keyboard.press('Escape');
    await expect(detail).toBeFocused();
    await expect(detail.locator('.itop')).toBeInViewport();
    await p.keyboard.press('Control+k');
    await expect(p.locator('.mi-palette input').first()).toBeFocused();
    await p.keyboard.press('Escape');
    await expect(detail).toBeFocused();
    await p.keyboard.press('Escape');
    await expect(detail).toBeHidden();
    await expect.poll(file).toContain('상세 메모 확인');
  });
});

test('D3, D5, D6 · same-tab navigation, visible due, range and keyboard continuation', async ({}, info) => {
  await desktop(info, async p => {
    await open(p, 'structure');
    await expect(main(p).locator('.mi-structure')).toBeVisible();
    await nav(p).locator('#lbody').hover();
    await p.mouse.wheel(0, 3000);
    await command(p, 'issues');
    await expect(nav(p).locator('[data-nav].on')).toHaveAttribute('data-nav','issues');
    await expect(nav(p).locator('[data-nav=today]')).toBeInViewport();
    const rows = main(p).locator('[data-issue-pick]');
    await expect(main(p).locator('[data-issue-head=due]')).toBeInViewport({ ratio: 0.99 });
    await rows.first().click();
    await rows.nth(3).click({modifiers:['Shift']});
    await rows.nth(5).click({modifiers:['Control']});
    await expect(main(p).locator('[data-issue-pick]:checked')).toHaveCount(5);
    await open(p, 'tasks');
    const list = main(p).locator('#tl2');
    await list.press('j');
    const selected = list.locator('.ir.sel');
    const id = await selected.getAttribute('data-iss');
    await p.keyboard.press('F2');
    await expect(selected.locator('[data-inline-editor]')).toBeVisible();
    await p.keyboard.press('Escape');
    await expect(list).toBeFocused();
    await p.keyboard.press('j');
    await expect(selected).not.toHaveAttribute('data-iss', id!);
    await p.keyboard.press('k');
    await expect(selected).toHaveAttribute('data-iss', id!);
  });
});

test('D8 · narrow Structure and journal leave room for primary controls', async ({}, info) => {
  await desktop(info, async p => {
    await open(p, 'structure');
    for (const screen of ['structure','today']) {
      await command(p,screen);
      for (const width of [360,370,420,548,720]) {
        await p.setViewportSize({width:width + 44,height:900});
        if (screen === 'structure') {
          const row = main(p).locator('.str').first();
          await expect(row.locator('.nm')).toBeVisible();
          if (width <= 420) await expect(row.locator(':scope > div:nth-of-type(5)')).toBeHidden();
          expect(await row.locator('.nm').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
        } else {
          const seg = main(p).locator('.jr-seg');
          await expect(seg).toBeVisible();
          expect(await seg.evaluate(el => [...el.parentElement!.querySelectorAll('.jr-right button')].every(
            b => !b.getClientRects().length || b.getBoundingClientRect().left >= el.getBoundingClientRect().right))).toBe(true);
        }
      }
    }
  });
});

test('D9 · Step picker searches issue titles and numbers and links by keyboard', async ({}, info) => {
  await desktop(info, async p => {
    await nav(p).locator('[data-plan]').filter({hasText:'R12B'}).click();
    await main(p).locator('[data-step=S-ZBGJ09] [data-step-actions]').click();
    const box = p.locator('dialog[open].mi-product-dialog');
    await box.locator('[data-link]').click();
    const search = box.getByRole('searchbox');
    await expect(search).toBeFocused();
    await expect(box).toContainText('T-0513');
    const rows = box.locator('[data-link-issue]');
    const id = await rows.nth(1).getAttribute('data-link-issue');
    const title = await rows.nth(1).locator('.mono + span').innerText();
    await search.fill(title.slice(0,3));
    await expect(rows.filter({hasText:id!})).toHaveCount(1);
    await search.fill(id!.slice(2));
    await expect(rows).toHaveCount(1);
    await search.fill('');
    await search.press('ArrowDown');
    await search.press('Enter');
    await expect(panel(p)).toContainText(id!);
  });
});

test('D10 · a native grid tooltip cannot intercept the undo action', async ({}, info) => {
  await desktop(info, async p => {
    await nav(p).locator('[data-plan]').filter({hasText:'R12B'}).click();
    const plan = main(p).locator('.mi-plan');
    const cell = plan.locator('.grr[data-step] .c-name').first();
    const before = await cell.innerText();
    await cell.click();
    await p.keyboard.press('F2');
    await p.keyboard.press('End');
    await p.keyboard.insertText(' 시험 변경 확인 자료');
    await p.keyboard.press('Enter');
    const undo = plan.locator('[data-a=undo-cell]');
    await expect(undo).toBeVisible();
    const grid = (await plan.locator('#gr').boundingBox())!;
    await p.mouse.move(grid.x + grid.width / 2, grid.y + grid.height - 50);
    await p.waitForTimeout(900);
    expect(await undo.evaluate(el => {
      const b = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
    })).toBe(true);
    await undo.click();
    await expect(cell).toHaveText(before);
  });
});
