import { readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { desktop, main, note, openNote } from './auroraHarness';
import { expect, test } from './harness';

test('긴 노트 아래에서 쓰는 동안 바깥에서 바뀌면 보던 자리에 안내가 나온다', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    const file = join(vault, note);
    await writeFile(file, (await readFile(file, 'utf8')).trimEnd() + '\n' + Array.from({ length: 200 }, (_, i) => '긴 글 ' + i + '번째 줄').join('\n') + '\n');
    await openNote(p);
    const last = main(p).locator('.mi-note .le .le-t').filter({ hasText: '긴 글 199번째 줄' });
    await last.scrollIntoViewIfNeeded();
    await last.click();
    await p.keyboard.press('End');
    await p.keyboard.type(' 내가 쓴 글');
    const before = await readFile(file, 'utf8');
    await writeFile(file, before.replace('긴 글 199번째 줄', '바깥에서 고친 줄'));
    await p.keyboard.type(' 더');
    const bar = main(p).locator('.le-conflict:visible');
    await expect(bar).toBeInViewport({ ratio: 1, timeout: 15000 });
    const [box, ribbon] = [await bar.boundingBox(), await main(p).locator('.col-root > .mi-ribbon').boundingBox()];
    expect(box!.y).toBeGreaterThanOrEqual(ribbon!.y + ribbon!.height - 1);
    await p.screenshot({ path: info.outputPath('conflict.png'), scale: 'css' });
    await bar.getByRole('button', { name: '비교' }).click();
    await expect(main(p).locator('.le-compare:visible').getByText('바깥에서 고친 줄')).toBeInViewport();
    await bar.getByRole('button', { name: '둘 다 남기기' }).click();
    await expect(bar).toHaveCount(0);
    // My text goes into a note beside it.
    await expect.poll(async () => {
      const copy = (await readdir(dirname(file))).find(name => name.includes('(내 글 '));
      return copy ? readFile(join(dirname(file), copy), 'utf8') : '';
    }).toContain('긴 글 199번째 줄 내가 쓴 글 더');
    expect(await readFile(file, 'utf8')).toContain('바깥에서 고친 줄');
  }, 'light');
});
