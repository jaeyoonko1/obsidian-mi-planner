import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { desktop, nav, note } from './auroraHarness';
import { expect, test } from './harness';

// 끝내며 남긴 글은, 꺼진 동안 노트의 이름이 바뀌어도 그 노트에 한 번만 있어야 한다.
test('꺼진 동안 이름이 바뀐 노트에도 쓰던 글이 한 번만 들어간다', async ({}, info) => {
  test.setTimeout(120000);
  await desktop(info, async (p, vault) => {
    const root = join(vault, 'MI/노트');
    for (const [id, text] of [['N-9101', '앞 글\n이미 쓴 글\n'], ['N-9102', '앞 글\n']]) await writeFile(join(root, '새 이름 ' + id + '.md'), '---\nmi_type: note\nmi_id: ' + id + '\n---\n' + text);
    await p.waitForTimeout(1500);
    const count = async (words: string) => {
      const found: string[] = [];
      for (const name of await readdir(root, { recursive: true })) if (name.endsWith('.md'))
        for (const _ of (await readFile(join(root, name), 'utf8')).split(words).slice(1)) found.push(name);
      return found;
    };
    await p.evaluate(async () => {
      const app = (window as any).app;
      await app.plugins.disablePlugin('mi-planner');
      const key = 'mi-planner.field-drafts';
      const draft = (number: string, held: string, text: string) => ({ path: 'MI/노트/옛 이름 ' + number + '.md', id: Date.now() + '.' + number + '-1' + held, field: 'lateText', before: '', text });
      app.saveLocalStorage(key, { a: draft('9101', '-0', '이미 쓴 글'), b: draft('9102', '', '못 쓴 글'), c: draft('9103', '-0', '지운 노트의 글') });
      await app.plugins.enablePlugin('mi-planner');
    });
    await expect(nav(p).locator('[data-node="' + note + '"]').first()).toBeVisible({ timeout: 20000 });
    await expect.poll(() => count('못 쓴 글'), { timeout: 15000 }).toEqual(['새 이름 N-9102.md']);
    await expect.poll(() => count('지운 노트의 글'), { timeout: 15000 }).toEqual(['옛 이름 9103.md']);
    expect(await count('이미 쓴 글')).toEqual(['새 이름 N-9101.md']);
    expect((await readdir(root)).filter(name => name.startsWith('옛 이름'))).toEqual(['옛 이름 9103.md']);
  }, 'light');
});
