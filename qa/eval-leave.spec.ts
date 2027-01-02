import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { desktop, main, nav } from './auroraHarness';
import { expect, test } from './harness';

const create = async (p: Page, name: string) => {
  await main(p).getByRole('button', { name: '평가 만들기' }).first().click();
  const dialog = p.locator('dialog[open]');
  for (const text of [name, 'OP-12\nOP-15', 'LOT01\t1\nLOT01\t2']) {
    await dialog.locator('input:visible, textarea:visible').first().fill(text);
    await dialog.getByRole('button', { name: '다음', exact: true }).click();
  }
  await dialog.getByRole('button', { name: '평가 만들기', exact: true }).click();
  await expect(main(p).locator('td.eb-cell').first()).toBeVisible();
};
const field = (p: Page, kind: 'number' | 'text') =>
  main(p).locator('.eb-pfield input.eb-input' + (kind === 'number' ? '[inputmode=decimal]' : ':not([inputmode])')).first();

test('평가 칸에 쓰던 값은 그대로 두거나 화면을 옮기거나 창을 닫아도 남는다', async ({}, info) => {
  test.setTimeout(150000);
  await desktop(info, async (p, vault) => {
    const json = () => readFile(join(vault, 'MI/평가/evaluations.json'), 'utf8').catch(() => '');
    await nav(p).locator('[data-nav=evaluation]').click();
    await create(p, '첫 평가');
    const cell = (index: number) => main(p).locator('td.eb-cell').nth(index);

    // Left alone: saved without Enter, the text stays as typed.
    await cell(0).click();
    await field(p, 'text').click();
    await p.keyboard.type('edge ', { delay: 60 });
    await p.waitForTimeout(900);
    await p.keyboard.type('defect', { delay: 60 });
    await expect(field(p, 'text')).toHaveValue('edge defect');
    await expect.poll(json).toContain('edge defect');
    await p.screenshot({ path: info.outputPath('typed.png') });

    // A pause after the decimal point keeps the point.
    await field(p, 'number').click();
    await p.keyboard.type('12.', { delay: 60 });
    await p.waitForTimeout(900);
    await p.keyboard.type('75', { delay: 60 });
    await expect(field(p, 'number')).toHaveValue('12.75');
    await expect.poll(json).toContain('12.75');
    await p.keyboard.type('x');
    await p.waitForTimeout(700);
    expect(await json()).toContain('12.75');

    // Escape takes back what was there before typing, also after the save.
    await p.keyboard.press('Escape');
    await expect.poll(json).not.toContain('12.75');

    for (const [index, text, leave] of [
      [1, 'by-key', () => p.keyboard.press('Alt+ArrowLeft')],
      [2, 'by-menu', () => nav(p).locator('[data-nav=today]').click()],
    ] as const) {
      if (!await cell(index).isVisible()) await main(p).getByText('첫 평가').first().click();
      await cell(index).click();
      await field(p, 'text').click();
      await p.keyboard.type(text);
      await leave();
      await expect.poll(json, { message: text }).toContain(text);
      await nav(p).locator('[data-nav=evaluation]').click();
      await main(p).getByText('첫 평가').first().click();
    }

    // The popover of an equipment closes with a press outside before its field loses focus.
    await cell(0).click();
    await main(p).getByRole('button', { name: /^설비 .*상태·이름 편집$/ }).click();
    const name = p.locator('.eb-pop input').first();
    await name.fill('OP-99');
    await cell(3).click();
    await expect.poll(json).toContain('OP-99');

    await cell(3).click();
    await field(p, 'text').click();
    await p.keyboard.type('by-quit');
    const closed = p.waitForEvent('close', { timeout: 15000 }).catch(() => undefined);
    await p.evaluate(() => { setTimeout(() => window.close(), 0); });
    await closed;
    await expect.poll(json).toContain('by-quit');
  }, 'light');
});

test('평가 파일이 깨지면 이유를 알리고 이전 글로 되돌릴 수 있다', async ({}, info) => {
  test.setTimeout(120000);
  await desktop(info, async (p, vault) => {
    const file = join(vault, 'MI/평가/evaluations.json');
    await nav(p).locator('[data-nav=evaluation]').click();
    await create(p, '첫 평가');
    await main(p).locator('td.eb-cell').first().click();
    await field(p, 'text').click();
    await p.keyboard.type('keep me');
    await expect.poll(() => readFile(file, 'utf8')).toContain('keep me');
    await p.waitForTimeout(1500);
    await nav(p).locator('[data-nav=today]').click();
    await writeFile(file, '{"version":1,');
    await p.waitForTimeout(1500);
    await nav(p).locator('[data-nav=evaluation]').click();
    const alert = main(p).locator('.mi-eval [role=alert]').filter({ hasText: '평가 파일을 읽지 못했어요' });
    await expect(alert).toBeVisible();
    expect(await readFile(file, 'utf8')).toBe('{"version":1,');
    await p.screenshot({ path: info.outputPath('broken.png') });
    await alert.getByRole('button', { name: '이전 글 보기' }).click();
    await p.locator('.mi-history [data-version]').first().click();
    await p.screenshot({ path: info.outputPath('history.png') });
    await p.getByRole('button', { name: '이 글로 되돌리기' }).click();
    await expect.poll(() => readFile(file, 'utf8')).toContain('첫 평가');
    await expect(main(p).getByText('첫 평가').first()).toBeVisible();
  }, 'light');
});
