import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { desktop, nav, note, openNote } from './auroraHarness';
import { expect, test } from './harness';

// The body is typed while the new note is still being written, opened and focused.
for (const delay of [0, 25, 60, 110]) test('새 하위 노트 · 제목 뒤 이어 친 글의 순서 · ' + delay + 'ms', async ({}, info) => {
  test.setTimeout(180_000);
  await desktop(info, async (p, vault) => {
    await openNote(p);
    const add = nav(p).locator('[data-add-page="' + note + '"],[data-add-page="' + note.slice(0,-3) + '"]').first();
    for (let i = 0; i < 10; i++) {
      await add.locator('..').hover();
      await add.click();
      const input = p.locator('.mi-page-dialog[open] input[name=title]');
      await input.fill('첫 글자 ' + i);
      await input.press('Enter');
      await p.keyboard.type('first-key-' + i + ' ok', {delay});
      const saved = async () => {
        const files = await readdir(join(vault,'MI/노트'),{recursive:true});
        const file = files.find(name => name.endsWith('첫 글자 ' + i + '.md'));
        return file ? readFile(join(vault,'MI/노트',file),'utf8') : '';
      };
      await expect.poll(saved, {timeout:4000}).toContain('first-key-' + i + ' ok');
    }
  }, 'light');
});
