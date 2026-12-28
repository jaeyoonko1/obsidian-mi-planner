import { main, nav } from './auroraHarness';
import { expect, test } from './harness';
import { isolatedBoards } from './wp24-boardHelpers';

test('노트 목록과 일지 줄 높이를 숫자로 바꾸고, 하이라이트는 바로 바뀐다', async ({}, info) => {
  await isolatedBoards(info, async p => {
    await nav(p).locator('[data-nav=today]').click();
    const note = nav(p).locator('.tr[data-node]').first();
    const line = main(p).locator('.jr-day.selected .le-l:not(.blk, .k-h1, .k-h2, .k-h3)').first();
    const task = main(p).locator('.jr-list .today-row').first();
    const height = (row: typeof note) => row.evaluate(el =>
      el.getBoundingClientRect().height / parseFloat(getComputedStyle(el.closest('.mi-root')!).getPropertyValue('--mi-fs')) * 13);
    await expect(line).toBeVisible();
    await expect.poll(() => height(note)).toBeCloseTo(24, 1);
    await expect.poll(() => height(line)).toBeCloseTo(24, 1);
    await expect.poll(() => height(task)).toBeCloseTo(28, 1);
    expect(await note.evaluate(el => [getComputedStyle(el), getComputedStyle(el, '::before')]
      .map(css => css.transitionDuration))).toEqual(['0s', '0s']);

    const popup = p.context().waitForEvent('page');
    await nav(p).locator('[data-action=settings]').click();
    const settings = await popup;
    const list = settings.getByRole('spinbutton', { name: '노트 목록 줄 높이' });
    const journal = settings.getByRole('spinbutton', { name: '일지 줄 높이' });
    await expect(list).toHaveValue('24');
    await list.fill('30');
    await expect.poll(() => height(note)).toBeCloseTo(30, 1);
    expect(await height(line)).toBeCloseTo(24, 1);
    await journal.fill('22');
    // Inline chips and marks can keep a line slightly taller than a tight pitch.
    await expect.poll(async () => Math.abs(await height(line) - 22)).toBeLessThan(.5);
    await journal.fill('36');
    await expect.poll(() => height(line)).toBeCloseTo(36, 1);
    await journal.fill('3');
    expect(await height(line)).toBeCloseTo(36, 1);
    await journal.fill('99');
    await journal.blur();
    await expect(journal).toHaveValue('48');
    await expect.poll(() => height(line)).toBeCloseTo(48, 1);
    await journal.fill('');
    await journal.blur();
    await expect(journal).toHaveValue('24');
    await expect.poll(() => height(line)).toBeCloseTo(24, 1);
  }, 'light');
});
