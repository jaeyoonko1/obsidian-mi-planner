import { test } from './harness';
import { desktop, main, nav } from './auroraHarness';

const out = process.env.MI_MENU_SHOTS;
for (const theme of ['dark', 'light']) test(`우클릭 메뉴 캡처 · ${theme}`, async ({}, info) => {
  test.skip(!out, 'MI_MENU_SHOTS 폴더를 지정할 때만 실행한다.');
  await desktop(info, async p => {
    const shot = async (name: string) => { await p.waitForTimeout(300); await p.screenshot({ path: `${out}/${name}-${theme}.png` }); };
    const close = async () => { await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.waitForTimeout(200); };
    await main(p).locator('.jr-days:not(.mi-ghost) .jr-day.selected .jr-editor:visible .le-t').first().click({ button: 'right' });
    await shot('journal');
    await close();
    await nav(p).locator('[data-nav=tasks]').click();
    await main(p).locator('#tl2 [data-iss]').nth(2).click({ button: 'right' });
    await p.locator('.menu:visible').getByText('마감일', { exact: true }).hover();
    await shot('tasks');
    await close();
    await nav(p).locator('[data-nav=structure]').click();
    await p.locator('.mi-structure:visible .str .lvi').nth(4).click({ button: 'right' });
    await p.locator('.menu:visible').getByText('이동', { exact: true }).hover();
    await shot('structure');
  }, theme);
});
