import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { desktop, main, note, openNote } from './auroraHarness';
import { expect, test } from './harness';

test('본문에 넣은 HTML 파일이 앱 안에서 열린다', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    await mkdir(join(vault, 'MI/첨부'), { recursive: true });
    const html = '<!doctype html><title>t</title><h1>합성 결과 표</h1><p>0003</p>';
    await writeFile(join(vault, 'MI/첨부/합성결과.html'), html);
    const file = join(vault, note);
    const header = (await readFile(file, 'utf8')).match(/^---[\s\S]*?\n---\n/)![0];
    await writeFile(file, header + '첨부 [[MI/첨부/합성결과.html]]\n');
    await openNote(p);
    await main(p).locator('.mi-note .le [data-link]').first().click({ modifiers: ['Control'] });
    await expect(main(p).locator('.mi-html')).toBeVisible();
    await expect.poll(async () => (await Promise.all(p.frames().map(frame => frame.locator('h1').allInnerTexts().catch(() => [])))).flat()).toContain('합성 결과 표');
    await p.screenshot({ path: info.outputPath('html.png') });
    expect(await readFile(join(vault, 'MI/첨부/합성결과.html'), 'utf8')).toBe(html);
    // An edit of the attached file is saved into that file.
    await p.evaluate(() => (window.app!.plugins.plugins['mi-planner'] as any).host.context.htmlAction('MI/첨부/합성결과.html', 'edit'));
    const source = main(p).locator('.mi-html textarea');
    await source.fill(html.replace('0003', '0004'));
    await main(p).locator('[data-html="저장"]').click();
    await expect.poll(() => readFile(join(vault, 'MI/첨부/합성결과.html'), 'utf8')).toBe(html.replace('0003', '0004'));
  }, 'light');
});

test('일지에서 우클릭으로 줄을 위아래로 옮기고 되돌린다', async ({}, info) => {
  await desktop(info, async p => {
    const day = main(p).locator('.jr-day.selected .le:visible').first();
    const texts = () => day.locator('.le-l:visible .le-t').allInnerTexts();
    await day.locator('.le-t').last().click();
    await p.keyboard.press('Control+End');
    for (const word of ['하나', '둘', '셋']) { await p.keyboard.press('Enter'); await p.keyboard.insertText(word); }
    const line = day.locator('.le-l').filter({ hasText: /^둘$/ });
    await line.locator('.le-t').click({ button: 'right' });
    await p.screenshot({ path: info.outputPath('menu.png') });
    await p.locator('.menu-item').filter({ hasText: '위로 옮기기' }).click();
    await expect.poll(async () => (await texts()).slice(-3)).toEqual(['둘', '하나', '셋']);
    await p.keyboard.press('Control+z');
    await expect.poll(async () => (await texts()).slice(-3)).toEqual(['하나', '둘', '셋']);
  }, 'light');
});
