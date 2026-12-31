import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { desktop, main, nav, shots } from './auroraHarness';
import { expect, journal, test } from './harness';

async function open(p: Page, vault: string, name: string, body: string) {
  const path = 'MI/노트/' + name + '.md', file = join(vault, path);
  await writeFile(file, '---\nmi_type: "note"\nmi_id: "N-8300"\n---\n' + body);
  await expect.poll(() => p.evaluate(path => !!window.app!.vault.getAbstractFileByPath(path), path)).toBe(true);
  await p.evaluate(path => window.app!.workspace.openLinkText(path, '', false), path);
  await expect(main(p).locator('[data-note-title]')).toHaveValue(name);
  return { editor: main(p).locator('.mi-note .le').first(), read: async () => (await readFile(file, 'utf8')).replace(/\r/g, '') };
}

test('표의 머리글보다 많은 칸은 열을 넣고 지워도 남는다', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    const { editor, read } = await open(p, vault, 'QA-넘친 칸', '| 가 | 나 |\n| --- | --- |\n| 1 | 2 | 넘친 값 |\n| 3 | 4 |\n\n이후\n');
    const table = editor.locator('.note-table');
    await table.locator('textarea').nth(2).click();
    await p.keyboard.press('Alt+Shift+ArrowRight');
    await expect(table.locator('col')).toHaveCount(3);
    await p.keyboard.press('Control+s');
    await expect.poll(read).toMatch(/\| 1 \|\s*\| 2 \| 넘친 값 \|/);
    await p.screenshot({ path: join(shots, 'bugfix83-table.png') });
    await p.keyboard.press('Alt+Shift+Backspace');
    await expect(table.locator('col')).toHaveCount(2);
    await p.keyboard.press('Control+s');
    await expect.poll(async () => (await read()).includes('열 3')).toBe(false);
    expect(await read()).toContain('넘친 값');
    expect(await read()).toContain('이후');
  });
});

test('코드 안에 코드 표시를 붙여 넣어도 뒷줄이 코드에 남는다', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    const { editor, read } = await open(p, vault, 'QA-코드', '```\n시작\n```\n\n이후\n');
    await editor.locator('.le-code').getByText('시작').click();
    await p.keyboard.press('End');
    await p.evaluate(() => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', '\n```\n# 코드 속 줄');
      document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    });
    await p.keyboard.press('Control+s');
    await expect.poll(read).toContain('# 코드 속 줄');
    await p.screenshot({ path: join(shots, 'bugfix83-code.png') });
    expect((await read()).split('---\n').at(-1)).toMatch(/^(`{4,}|~{3,})\n시작\n```\n# 코드 속 줄\n\1\n\n이후\n/);
  });
});

test('연결한 할 일을 하루 미루면 딸린 코드까지 통째로 옮기고 한 번에 되돌린다', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    const day = (d: string) => join(vault, 'MI/일지/2026/2026-12-' + d + '.md');
    const source = async () => (await readFile(day('15'), 'utf8')).replace(/\r/g, '');
    const target = () => readFile(day('16'), 'utf8').then(s => s.replace(/\r/g, ''), () => '');
    const task = '- [ ] 설비사 간 검출력 비교 [[T-0509]]\n';
    const code = '  ```\n첫 줄\n\n  둘째 줄\n  ```\n  - 하위 메모\n';
    const before = (await source()).replace(task, task + code);
    expect(before).toContain(code);
    await writeFile(day('15'), before);
    await expect(journal(p).locator('.jr-days:not(.mi-ghost) .jr-day[data-day="2026-12-15"]')).toContainText('둘째 줄');
    await p.screenshot({ path: join(shots, 'bugfix83-journal.png') });
    await nav(p).locator('[data-nav=tasks]').click();
    await main(p).locator('#tl2 [data-iss=T-0509] .meta').click({ button: 'right' });
    const item = (text: string) => p.locator('.menu:visible .menu-item').filter({ hasText: text });
    await item('할 날').first().hover();
    await item('할 날').first().click();
    await item('하루 미루기').click();
    await expect.poll(target).toContain(task + code.trimEnd());
    expect(await source()).toBe(before.replace(task + code, ''));
    await main(p).focus();
    await p.keyboard.press('Control+z');
    await expect.poll(source).toBe(before);
    expect(await target()).not.toContain('T-0509');
  });
});
