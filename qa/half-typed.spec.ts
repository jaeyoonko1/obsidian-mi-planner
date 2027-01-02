import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { desktop, main, nav } from './auroraHarness';
import { expect, test } from './harness';

// 반쯤 친 날짜와 숫자가 이미 저장된 값을 덮지 않는다.
const id = 'T-0509', file = (vault: string) => join(vault, 'MI/이슈/' + id + '.md');
const value = async (vault: string, key: string) => new RegExp('^ *' + key + ': *(.*)$', 'm').exec(await readFile(file(vault), 'utf8'))?.[1].replace(/"/g, '');
const set = async (vault: string, line: string) => writeFile(file(vault), (await readFile(file(vault), 'utf8')).replace(/^due:.*\r?\n/m, '').replace(/^title:/m, line + '\ntitle:'));
const away = (p: Page) => nav(p).locator('[data-nav=today]').click();

for (const screen of ['issues', 'structure', 'kanban'])
  test('반쯤 친 연도는 납기를 덮지 않는다 · ' + screen, async ({}, info) => {
    await desktop(info, async (p, vault) => {
      await nav(p).locator('[data-nav=' + screen + ']').click();
      const cell = main(p).locator('[data-inline-field=due]:visible').first();
      await cell.waitFor();
      await p.waitForTimeout(800);
      const issue = (await cell.getAttribute('data-inline-id'))!, path = join(vault, 'MI/이슈/' + issue + '.md');
      const due = async () => /^due: *(.*)$/m.exec(await readFile(path, 'utf8'))?.[1];
      await cell.click();
      const input = main(p).locator('[data-inline-input=due]:focus');
      await expect(input).toBeVisible();
      await input.fill('2026-12-24');
      await p.keyboard.press('Enter');
      await expect.poll(due).toContain('2026-12-24');
      await p.waitForTimeout(500);
      await main(p).locator('[data-inline-id="' + issue + '"][data-inline-field=due]:visible').first().click();
      await expect(input).toBeVisible();
      await p.keyboard.type('202', { delay: 60 });
      await p.screenshot({ path: info.outputPath('typed.png') });
      await away(p);
      await p.waitForTimeout(2500);
      expect(await due()).toContain('2026-12-24');
    }, 'light');
  });

for (const [name, line, key, input, typed, old] of [
  ['납기', 'due: 2026-12-24', 'due', '[data-panel-pop=due] input', '202', '2026-12-24'],
  ['숫자', 'f_number: 7', 'f_number', '[data-input=f_number]', '1e', '7'],
  ['빼기표', 'f_number: 7', 'f_number', '[data-input=f_number]', '-', '7'],
]) for (const go of ['다른 화면', '다른 칸'])
  test('상세에서 반쯤 친 값은 저장된 값을 덮지 않는다 · ' + name + ' · ' + go, async ({}, info) => {
    await desktop(info, async (p, vault) => {
      await writeFile(join(vault, 'MI/.mi/structure.json'), JSON.stringify({ levels: [{ key: 'task', rank: 1, name: '할 일' }], fields: [{ key: 'f_number', name: '합성 수량', type: 'number' }] }));
      await set(vault, line);
      await writeFile(join(vault, 'MI/노트/칸.md'), '---\nmi_type: note\nmi_id: N-9001\ntitle: 칸\n---\n\n- [ ] 할 일 [[' + id + ']]\n');
      await p.reload();
      await nav(p).locator('[data-node="MI/노트/칸.md"]').first().click({ timeout: 20000 });
      await main(p).locator('.mi-note .le .tchip').first().click();
      await expect(p.locator('.mi-peek')).toBeVisible();
      await p.waitForTimeout(800);
      if (key === 'due') await p.locator('.mi-peek [data-panel-open=due]').click();
      const box = p.locator('.mi-peek ' + input).first();
      await box.click();
      if (key !== 'due') await p.keyboard.press('Control+a');
      await p.keyboard.type(typed, { delay: 60 });
      if (go === '다른 칸') await p.locator('.mi-peek textarea[data-input=title]').click();
      else await p.keyboard.press('Alt+ArrowLeft'), await away(p);
      await expect(p.getByText('입력이 끝나지 않아 저장하지 않았어요', { exact: false }).first()).toBeVisible();
      await p.screenshot({ path: info.outputPath('after.png') });
      await p.waitForTimeout(2000);
      expect(await value(vault, key)).toBe(old);
      if (go === '다른 칸') await expect(box).toHaveValue(old);
    }, 'light');
  });

test('설정의 내 이름은 천천히 쳐도 끊기지 않는다', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    const popup = p.context().waitForEvent('page', { timeout: 5000 }).catch(() => p);
    await nav(p).locator('[data-action=settings]').click();
    const settings = await popup;
    const name = settings.locator('.mi-settings .setting-item').filter({ hasText: '내 이름' }).locator('input');
    await name.click();
    await settings.keyboard.press('Control+a');
    await settings.keyboard.type('goodname', { delay: 200 });
    await expect(name).toBeFocused();
    await expect(name).toHaveValue('goodname');
    await settings.screenshot({ path: info.outputPath('name.png') });
    if (settings === p) await p.keyboard.press('Escape'); else await settings.close();
    await expect.poll(() => readFile(join(vault, '.obsidian/plugins/mi-planner/data.json'), 'utf8')).toContain('goodname');
  }, 'light');
});
