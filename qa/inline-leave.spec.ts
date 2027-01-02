import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { desktop, main, nav } from './auroraHarness';
import { expect, test } from './harness';

// 표의 칸을 고치다가 Enter 없이 다른 화면으로 가도 친 값이 저장된다.
const leave = {
  'Alt+←': (p: any) => p.keyboard.press('Alt+ArrowLeft'),
  '명령': (p: any) => p.evaluate(() => { void (window as any).app.commands.executeCommandById('mi-planner:tasks'); }),
  '왼쪽 메뉴': (p: any) => nav(p).locator('[data-nav=kanban]').click(),
};
for (const screen of ['issues', 'structure']) for (const [name, go] of Object.entries(leave))
  test('고치던 제목은 다른 화면으로 가도 저장된다 · ' + screen + ' · ' + name, async ({}, info) => {
    await desktop(info, async (p, vault) => {
      await nav(p).locator('[data-nav=today]').click();
      await p.waitForTimeout(600);
      await nav(p).locator('[data-nav=' + screen + ']').click();
      const cell = main(p).locator('[data-inline-field=title]:visible').first();
      await cell.waitFor();
      await p.waitForTimeout(800);
      const id = (await cell.getAttribute('data-inline-id'))!, file = join(vault, 'MI/이슈/' + id + '.md');
      await cell.dblclick();
      const input = main(p).locator('[data-inline-input=title]:focus');
      await expect(input).toBeVisible();
      await p.keyboard.press('End');
      await p.keyboard.type(' 다시 확인함', { delay: 20 });
      const text = await input.inputValue();
      await go(p);
      await expect.poll(async () => /^title: *(.*)$/m.exec(await readFile(file, 'utf8'))![1].replace(/^"|"$/g, ''), { timeout: 8000 }).toBe(text);
      await nav(p).locator('[data-nav=' + screen + ']').click();
      await expect(main(p).locator('[data-inline-id="' + id + '"][data-inline-field=title]:visible').first()).toContainText('다시 확인함');
    }, 'light');
  });

test('고치던 사이 바깥에서 바뀐 제목은 덮지 않고 알린다', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    await nav(p).locator('[data-nav=issues]').click();
    const cell = main(p).locator('[data-inline-field=title]:visible').first();
    await cell.waitFor();
    await p.waitForTimeout(800);
    const id = (await cell.getAttribute('data-inline-id'))!, file = join(vault, 'MI/이슈/' + id + '.md');
    await cell.dblclick();
    await p.keyboard.press('End');
    await p.keyboard.type(' 내 글', { delay: 20 });
    await writeFile(file, (await readFile(file, 'utf8')).replace(/^title: .*$/m, 'title: 바깥 제목'));
    await p.waitForTimeout(1500);
    await leave['명령'](p);
    await expect(p.getByText(id + ' 이슈 제목을(를) 저장하지 못했어요.', { exact: false }).first()).toBeVisible();
    expect(await readFile(file, 'utf8')).toContain('title: 바깥 제목');
  }, 'light');
});
