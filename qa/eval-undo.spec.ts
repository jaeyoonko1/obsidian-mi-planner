import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { desktop, main, nav } from './auroraHarness';
import { expect, test } from './harness';

const create = async (p: Page, name: string) => {
  await main(p).getByRole('button', { name: '평가 만들기' }).first().click();
  const dialog = p.locator('dialog[open]');
  const fill = async (text: string) => {
    await dialog.locator('input:visible, textarea:visible').first().fill(text);
    await dialog.getByRole('button', { name: '다음', exact: true }).click();
  };
  await fill(name);
  await fill('OP-12\nOP-15');
  await fill('LOT01\t1\nLOT01\t2');
  await dialog.getByRole('button', { name: '평가 만들기', exact: true }).click();
  await expect(main(p).locator('td.eb-cell').first()).toBeVisible();
};

test('평가의 변경을 Ctrl+Z로 차례로 되돌리고, 되돌린 뒤 새로 만든 평가가 바로 보인다', async ({}, info) => {
  test.setTimeout(120000);
  await desktop(info, async (p, vault) => {
    const names = async () => JSON.parse(await readFile(join(vault, 'MI/평가/evaluations.json'), 'utf8').catch(() => '{"evaluations":[]}')).evaluations.map((e: { name: string }) => e.name);
    const before = await names();
    await nav(p).locator('[data-nav=evaluation]').click();
    await create(p, '첫 평가');
    const cells = main(p).locator('td.eb-cell');
    const read = async () => (await cells.allInnerTexts()).map(text => text.split('\n')[0]);
    const steps = [await read()];
    for (const [index, value] of [[0, '검사완료'], [1, '리뷰대기'], [0, '리뷰대기']] as const) {
      await cells.nth(index).click();
      await p.getByText(value, { exact: true }).last().click();
      await expect.poll(async () => (await read())[index]).toBe(value);
      await p.waitForTimeout(900);
      steps.push(await read());
    }
    for (const was of steps.slice(0, -1).reverse()) {
      await p.keyboard.press('Control+z');
      await expect.poll(read).toEqual(was);
      await p.waitForTimeout(300);
    }
    await p.screenshot({ path: info.outputPath('undone.png'), scale: 'css' });
    await p.keyboard.press('Control+y');
    await expect.poll(read).toEqual(steps[1]);
    await p.waitForTimeout(300);
    for (let i = 0; i < 2; i++) { await p.keyboard.press('Control+z'); await p.waitForTimeout(900); }
    expect(await names()).toEqual(before);
    await create(p, '둘째 평가');
    await expect(main(p).locator('.eval-title')).toContainText('둘째 평가');
    await expect.poll(names).toEqual([...before, '둘째 평가']);
  }, 'light');
});
