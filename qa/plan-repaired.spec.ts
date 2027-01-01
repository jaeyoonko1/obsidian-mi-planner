import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { desktop, main, nav } from './auroraHarness';
import { expect, test } from './harness';

test('Step 표 파일을 바로잡으면 오류 화면이 저절로 표로 바뀐다', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    const file = join(vault, 'MI/제품/DEMO-HBM12/R12B.steps.tsv'), text = await readFile(file, 'utf8');
    await writeFile(file, text + '이상한 줄\n');
    await p.waitForTimeout(1500);
    await nav(p).getByText('R12B', { exact: true }).first().click();
    await expect(main(p)).toContainText('열 개수가 달라요');
    await expect(p.locator('.notice, .mi-notice').filter({ hasText: 'Error:' })).toHaveCount(0);
    await writeFile(file, text);
    await expect(main(p).locator('#gr [data-row]').first()).toBeVisible();
    await expect(main(p).locator('.mi-plan-empty')).toBeHidden();
  }, 'light');
});

test('Ctrl+K에서 고른 줄의 납기는 글자와 같은 색으로 읽힌다', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    const file = join(vault, 'MI/이슈/T-0509.md');
    await writeFile(file, (await readFile(file, 'utf8')).replace(/^due:.*$/m, "due: '2026-12-16'"));
    await p.waitForTimeout(1500);
    await nav(p).locator('[data-nav=structure]').click();
    await p.keyboard.press('Control+k');
    await p.keyboard.insertText('T-0509');
    await expect(p.locator('.pal .pi.on .mi-date').first()).toBeVisible();
    const colors = await p.locator('.pal .pi.on').first().evaluate(row => [getComputedStyle(row).color, getComputedStyle(row.querySelector('.mi-date')!).color]);
    expect(colors[1]).toBe(colors[0]);
    await p.screenshot({ path: info.outputPath('palette.png'), scale: 'css' });
  }, 'light');
});
