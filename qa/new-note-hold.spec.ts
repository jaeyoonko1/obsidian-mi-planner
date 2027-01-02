import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.mjs';
import { desktop, main, nav, note } from './auroraHarness';
import { expect, test } from './harness';

// 새 노트의 본문 칸은 첫 음절이 끝날 때까지 키보드를 쥔다. 편집기로 넘기는 순간에 친 첫 자음을 입력기가 버리기 때문이다.
const waiting = (p: Page) => p.locator('textarea.mi-first-input');
const body = (p: Page) => main(p).locator('.mi-note .le').last();
async function saved(vault: string, title: string) {
  for (const name of await readdir(join(vault, 'MI'), { recursive: true })) if (name.endsWith(title + '.md'))
    return (await readFile(join(vault, 'MI', name), 'utf8')).split('\n---\n').slice(1).join('\n---\n').trim();
}
async function create(p: Page, title: string) {
  await nav(p).locator('[data-action=newnote]:visible').first().click();
  await expect.poll(() => p.evaluate(() => document.activeElement?.matches('textarea.mi-first-input, [data-note-title]'))).toBe(true);
  await p.keyboard.insertText(title);
  await p.keyboard.press('Enter');
  await expect(main(p).locator('[data-note-title]')).toHaveValue(title);
}

test('새 노트의 본문을 한글로 치기 시작하면 첫 음절이 끝난 뒤 편집기로 넘어간다', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    const cdp = await p.context().newCDPSession(p);
    for (const wait of [0, 100, 200, 400]) {
      await create(p, '한글 ' + wait);
      await p.waitForTimeout(wait);
      await expect(waiting(p)).toBeFocused();
      for (const letters of ['ㅇ 아 안', 'ㄴ 녀 녕']) {
        for (const text of letters.split(' ')) {
          await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Process', code: 'KeyR', windowsVirtualKeyCode: 229 });
          await cdp.send('Input.imeSetComposition', { text, selectionStart: 1, selectionEnd: 1 });
          await p.waitForTimeout(50);
          await expect(waiting(p)).toBeFocused();
        }
        if (letters[0] === 'ㅇ') await p.screenshot({ path: info.outputPath('first' + wait + '.png') });
        await cdp.send('Input.insertText', { text: letters.at(-1)! });
      }
      await expect(body(p)).toBeFocused();
      await expect(waiting(p)).toHaveCount(0);
      await p.keyboard.type(' more', { delay: 20 });
      await expect.poll(() => saved(vault, '한글 ' + wait), { timeout: 12000 }).toBe('안녕 more');
    }
  }, 'light');
});

test('새 노트에서 다른 키를 먼저 누르면 바로 편집기가 받고, 쉬거나 다른 곳을 눌러도 편집기가 남는다', async ({}, info) => {
  test.setTimeout(120000);
  await desktop(info, async (p, vault) => {
    // 편집기에 커서가 간 뒤에 친 것과 같아야 한다. 노트가 뜨기 전(0.1초쯤)에 친 글머리는 0.8.34처럼 글자 그대로 들어간다.
    for (const [title, wait] of [['나중', 1800], ['바로', 300]] as const) {
      await create(p, title);
      await p.waitForTimeout(wait);
      await p.keyboard.type('- abc', { delay: 20 });
      await expect(waiting(p)).toHaveCount(0);
      await expect.poll(() => saved(vault, title), { timeout: 12000 }).toContain('- abc');
    }
    expect(await saved(vault, '바로')).toBe(await saved(vault, '나중'));

    await create(p, '줄');
    await p.waitForTimeout(300);
    await expect(waiting(p)).toBeFocused();
    await p.keyboard.press('Enter');
    await expect(body(p)).toBeFocused();
    await p.keyboard.type('abc', { delay: 20 });
    await expect.poll(() => saved(vault, '줄'), { timeout: 12000 }).toBe('abc');

    await create(p, '굵게');
    await p.waitForTimeout(300);
    await expect(waiting(p)).toBeFocused();
    await p.keyboard.press('Control+b');
    await p.keyboard.type('abc', { delay: 20 });
    await expect.poll(() => saved(vault, '굵게'), { timeout: 12000 }).toBe('**abc**');

    await create(p, '쉼');
    await p.waitForTimeout(1800);
    await expect(body(p)).toBeFocused();
    await expect(waiting(p)).toHaveCount(0);

    await create(p, '떠남');
    await expect(waiting(p)).toBeFocused();
    await nav(p).locator('[data-node="' + note + '"]').first().click();
    await expect(waiting(p)).toHaveCount(0);
    await p.waitForTimeout(1500);
    expect(await saved(vault, '떠남')).toBe('');

    await create(p, '누름');
    await expect(waiting(p)).toBeFocused();
    await main(p).locator('[data-note-title]').click();
    await p.waitForTimeout(1500);
    await expect(main(p).locator('[data-note-title]')).toBeFocused();
    await expect(waiting(p)).toHaveCount(0);
    await p.screenshot({ path: info.outputPath('title.png') });
  }, 'light');
});

for (const time of [100, 300])
  test('느릴 때 새 노트를 만들고 바로 다른 노트를 눌러도 빈 칸이 남지 않는다 · ' + time, async ({}, info) => {
    test.setTimeout(120000);
    await desktop(info, async (p, vault) => {
      // 이미 열려 있는 노트로 돌아간다.
      await nav(p).locator('[data-node$=".md"]').first().click();
      await p.waitForTimeout(1500);
      await p.evaluate(time => {
        const vault = (window as any).app.vault;
        for (const owner of [vault, vault.adapter]) for (const name of time === 100 ? ['read', 'cachedRead', 'process', 'write', 'create'] : ['read', 'cachedRead']) {
          const real = owner[name];
          if (real) owner[name] = async function (...args: unknown[]) { await new Promise(done => setTimeout(done, time)); return real.apply(this, args); };
        }
      }, time);
      await p.evaluate(() => { (window as any).app.commands.executeCommandById('mi-planner:new-note'); });
      await p.waitForTimeout(400);
      await p.keyboard.type('empty box', { delay: 20 });
      await p.keyboard.press('Enter');
      await nav(p).locator('[data-node$=".md"]').first().click();
      await p.waitForTimeout(9000);
      await p.screenshot({ path: info.outputPath('after.png') });
      await expect(p.locator('textarea.mi-first-input, textarea.mi-first-recovery')).toHaveCount(0);
      await expect(body(p)).toBeFocused();
      expect(await saved(vault, 'empty box')).toBeDefined();
    }, 'light');
  });
