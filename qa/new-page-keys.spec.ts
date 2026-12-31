import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { desktop, main, nav, note, openNote } from './auroraHarness';
import { expect, openJournal, test } from './harness';

const journal = 'MI/일지/2026/2026-12-15.md';

// Typing goes on while the page is still being written and opened.
for (const delay of [0, 25, 60]) {
  test('새 노트 단추 뒤 바로 친 제목 · ' + delay + 'ms', async ({}, info) => {
    test.setTimeout(180_000);
    await desktop(info, async (p, vault) => {
      await openNote(p);
      const before = await readFile(join(vault, note), 'utf8');
      const files = async () => (await readdir(join(vault, 'MI/노트'), { recursive: true })).map(name => name.replaceAll('\\', '/'));
      for (let i = 0; i < 8; i++) {
        await nav(p).locator('[data-action=newnote]').click();
        await p.keyboard.type('first name ' + i, { delay });
        await p.keyboard.press('Enter');
        await p.keyboard.type('body text ' + i, { delay });
        await expect.poll(async () => {
          const file = (await files()).find(name => name.endsWith('/first name ' + i + '.md') || name === 'first name ' + i + '.md');
          return file ? readFile(join(vault, 'MI/노트', file), 'utf8') : (await files()).filter(name => /first|name|새 노트/.test(name)).join();
        }, { timeout: 6000 }).toContain('body text ' + i);
      }
      expect(await readFile(join(vault, note), 'utf8')).toBe(before);
    }, 'light');
  });

  test('HTML 페이지를 만들며 친 글자는 앞 노트에 들어가지 않는다 · ' + delay + 'ms', async ({}, info) => {
    test.setTimeout(180_000);
    await desktop(info, async (p, vault) => {
      for (let i = 0; i < 6; i++) {
        await openNote(p);
        await main(p).locator('.mi-note .le-t').first().click();
        await p.keyboard.press('End');
        const before = await readFile(join(vault, note), 'utf8');
        await p.evaluate(() => (window.app!.commands as any).executeCommandById('mi-planner:new-html'));
        const input = p.locator('.mi-new-note input');
        await input.fill('페이지 ' + delay + i);
        await input.press('Enter');
        await p.keyboard.type('keys typed on', { delay });
        await expect(input).toHaveCount(0);
        await p.waitForTimeout(1200);
        expect(await readFile(join(vault, note), 'utf8')).toBe(before);
      }
    }, 'light');
  });

  test('일지에서 체크한 뒤 바로 친 글이 다음 줄에 남는다 · ' + delay + 'ms', async ({}, info) => {
    test.setTimeout(180_000);
    await desktop(info, async (p, vault) => {
      const path = join(vault, journal);
      await writeFile(path, (await readFile(path, 'utf8')).trimEnd() + '\n- next line\n');
      await openJournal(p, 'day');
      const day = main(p).locator('.jr-day.selected .le:visible');
      const row = (text: string) => day.locator('.le-l').filter({ hasText: text });
      const task = row('T-0509').last(), next = row('next line').first().locator('.le-t');
      for (let i = 0; i < 8; i++) {
        await task.locator('[data-editor=done]').click();
        if (i % 2) await p.waitForTimeout(60);
        await next.click();
        await p.keyboard.press('End');
        await p.keyboard.type(' w' + i + 'abc', { delay });
        const done = i % 2 === 0;
        await expect(task.locator('.mi-ring')).toHaveAttribute('data-status', done ? 'done' : 'todo');
        await expect.poll(() => readFile(path, 'utf8')).toContain('next line' + Array.from({ length: i + 1 }, (_, n) => ' w' + n + 'abc').join(''));
        expect(await readFile(path, 'utf8')).toMatch(done ? /- \[x\] .*\[\[T-0509\]\]/ : /- \[ \] .*\[\[T-0509\]\]/);
        await expect.poll(() => readFile(join(vault, 'MI/이슈/T-0509.md'), 'utf8')).toMatch(done ? /^status: "?done/m : /^status: "?todo/m);
      }
      await expect(main(p).locator('.le-conflict:visible')).toHaveCount(0);
    }, 'light');
  });
}
