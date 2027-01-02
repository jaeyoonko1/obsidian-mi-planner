import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.mjs';
import { desktop, main, nav, note } from './auroraHarness';
import { expect, test } from './harness';

// 노트를 열면 커서가 마지막 줄에 간다. 사람이 치기 전에는 그 줄이 다른 줄과 똑같이 보여야 한다.
const body = (p: Page) => main(p).locator('.mi-note .le').last();
const open = async (p: Page) => {
  await nav(p).locator('[data-nav=today]').first().click();
  await expect(main(p).locator('.mi-jr')).toBeVisible();
  await nav(p).locator('[data-node="' + note + '"]').first().click();
  await expect(body(p)).toBeFocused();
  await p.waitForTimeout(700);
};
const ends = {
  '줄 안 수식': ['비율 $\\frac{1}{2}$', '비율 $\\frac{1}{2}$@'],
  '글 앞 수식': ['$x^2$ 뒤 글', '$x^2$ 뒤 글@'],
  '수식 블록': ['$$\n\\frac{1}{2}\n$$', '$$\n\\frac{1}{2}\n$$\n@'],
} as const;

test('수식으로 끝나는 노트를 열면 수식이 그려져 있고, 바로 친 글은 그 끝에 들어간다', async ({}, info) => {
  test.setTimeout(240000);
  await desktop(info, async (p, vault) => {
    const path = join(vault, note), source = await readFile(path, 'utf8');
    const head = source.slice(0, source.indexOf('\n---\n') + 5);
    const saved = async () => (await readFile(path, 'utf8')).split('\n---\n').slice(1).join('\n---\n').replace(/\r/g, '').trim();
    const cdp = await p.context().newCDPSession(p);
    const math = body(p).locator('.mi-math-preview');
    // 앞에서 커서를 둔 적 없는 노트여야 한다. 노트마다 마지막 커서 자리를 기억한다.
    for (const [name, [end, typed]] of Object.entries(ends)) for (const how of ['영문', '한글', '누름']) {
      await writeFile(path, head + '첫 줄 $a$\n' + end + '\n');
      await p.evaluate(() => (window as any).app.plugins.disablePlugin('mi-planner'));
      await p.evaluate(() => (window as any).app.plugins.enablePlugin('mi-planner'));
      await expect(nav(p).locator('[data-node="' + note + '"]').first()).toBeVisible({ timeout: 20000 });
      await p.waitForTimeout(1200);
      await open(p);
      await expect(math, name).toHaveCount(2);
      await expect(math.last()).toBeVisible();
      if (how === '영문') await p.screenshot({ path: info.outputPath(name + '.png') });
      if (how === '누름') {
        await math.last().click();
        await expect(math, name).toHaveCount(1);
        await expect(body(p).locator('.mi-math-under')).toHaveCount(0);
        continue;
      }
      if (how === '영문') await p.keyboard.type('abc', { delay: 30 });
      else for (const letters of ['ㅎ 하 한', 'ㄱ 그 글']) {
        for (const text of letters.split(' ')) {
          await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Process', code: 'KeyG', windowsVirtualKeyCode: 229 });
          await cdp.send('Input.imeSetComposition', { text, selectionStart: 1, selectionEnd: 1 });
          await p.waitForTimeout(40);
        }
        await cdp.send('Input.insertText', { text: letters.at(-1)! });
      }
      await expect(body(p).locator('.mi-math-under')).toHaveCount(0);
      const word = how === '영문' ? 'abc' : '한글';
      await expect.poll(saved, { timeout: 12000 }).toContain(word);
      expect(await saved()).toBe('첫 줄 $a$\n' + typed.replace('@', word));
    }
  }, 'light');
});

test('노트를 열었을 때 마지막 줄의 링크·태그·강조·코드·할 일은 커서가 없을 때와 똑같이 보인다', async ({}, info) => {
  test.setTimeout(240000);
  await desktop(info, async (p, vault) => {
    const path = join(vault, note), source = await readFile(path, 'utf8');
    const head = source.slice(0, source.indexOf('\n---\n') + 5);
    for (const [i, line] of ['**굵게** *기울임* ~~취소~~', '[[다른 노트]] https://example.com', '#태그 글', '글 `코드`', '- [ ] 할 일', '- 글머리', '> 인용', '## 제목', '```\n코드\n```'].entries()) {
      await writeFile(path, head + '첫 줄\n' + line + '\n');
      await p.waitForTimeout(1200);
      await open(p);
      await p.mouse.move(5, 5);
      const look = () => p.evaluate(() => [...document.querySelectorAll('.mi-note .le .le-l:last-child, .mi-note .le .le-l:last-child *')]
        .filter(el => !el.closest('textarea')).map(el => { const s = getComputedStyle(el), r = el.getBoundingClientRect();
          return [el.tagName, s.visibility, s.display, s.color, s.backgroundColor, s.boxShadow, Math.round(r.width), Math.round(r.height)].join(); }));
      const caret = await look();
      await p.screenshot({ path: info.outputPath('line' + i + '.png') });
      await p.evaluate(() => (document.activeElement as HTMLElement).blur());
      await p.waitForTimeout(200);
      expect.soft(caret, line).toEqual(await look());
    }
  }, 'light');
});
