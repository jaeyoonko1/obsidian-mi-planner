import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.mjs';
import { desktop, main, nav, note } from './auroraHarness';
import { expect, test } from './harness';

// 다른 노트나 날짜를 열면서 바로 친 글은 새로 연 쪽에 들어가야 한다. 떠나는 노트에 들어가거나 사라지면 안 된다.
const head = (id: string) => '---\nmi_type: note\nmi_id: ' + id + '\n---\n';
async function holding(vault: string, words: string) {
  const root = join(vault, 'MI'), found: string[] = [];
  for (const name of await readdir(root, { recursive: true })) if (name.endsWith('.md')) {
    const n = (await readFile(join(root, name), 'utf8')).split(words).length - 1;
    if (n) found.push(name.replaceAll('\\', '/') + ' ×' + n);
  }
  return found;
}
const slow = (p: Page, time: number) => p.evaluate(time => {
  const vault = window.app!.vault as any;
  for (const owner of [vault, vault.adapter]) for (const name of ['read', 'cachedRead', 'readBinary']) {
    const real = owner[name];
    if (real) owner[name] = async function (...args: unknown[]) { await new Promise(done => setTimeout(done, time)); return real.apply(this, args); };
  }
}, time);
const body = (p: Page) => main(p).locator('.mi-note .le').last();

for (const how of ['palette', 'tree', 'empty note', 'day'] as const) for (const time of [0, 150, 700]) for (const paste of [false, true])
  test('여는 중에 ' + (paste ? '붙여 넣은' : '친') + ' 글이 새로 연 쪽에 들어간다 · ' + how + ' · ' + time, async ({}, info) => {
    test.setTimeout(120000);
    await desktop(info, async (p, vault) => {
      const target = how === 'day' ? '일지/2026/2026-12-12.md' : '노트/여는 시험.md', words = 'tnv quick words';
      if (how !== 'day') await writeFile(join(vault, 'MI/노트/여는 시험.md'), head('N-9001') + (how === 'empty note' ? '' : '처음 글\n\n| 가 | 나 |\n| --- | --- |\n| 1 | 2 |\n\n끝 글\n'));
      await expect(nav(p).locator('[data-node="' + note + '"]').first()).toBeVisible();
      await p.waitForTimeout(1500);
      await nav(p).locator('[data-node="' + note + '"]').first().click();
      await body(p).click();
      await p.keyboard.press('Control+End');
      const before = await readFile(join(vault, note), 'utf8');
      if (paste) await p.evaluate(words => navigator.clipboard.writeText(words + '\n- 둘째 줄'), words);
      if (how === 'palette' || how === 'day') {
        await p.keyboard.press('Control+k');
        await expect(p.locator('.mi-palette input')).toBeFocused();
        await p.keyboard.insertText(how === 'day' ? '2026-12-12' : '여는 시험');
        await expect(p.locator('.mi-palette')).toContainText(how === 'day' ? '2026-12-12' : '여는 시험');
        await p.waitForTimeout(500);
      }
      if (time) await slow(p, time);
      if (how === 'tree' || how === 'empty note') await nav(p).locator('[data-node="MI/노트/여는 시험.md"]').first().click();
      else await p.keyboard.press('Enter');
      if (paste) await p.keyboard.press('Control+v');
      else await p.keyboard.type(words, { delay: 30 });
      await p.screenshot({ path: info.outputPath('typing.png') });
      await expect.poll(() => holding(vault, words), { timeout: 25000 }).toEqual([target + ' ×1']);
      await expect(p.locator('.mi-first-input, .mi-first-recovery')).toHaveCount(0);
      // 이어서 치는 글도 그 뒤에 들어간다.
      await p.keyboard.type(' more', { delay: 30 });
      // 붙여 넣은 뒤의 커서는 이미 열린 노트에 붙여 넣을 때처럼 새 줄에 있다.
      // 저장 한 번에 일지와 초안 파일을 차례로 16번쯤 읽고, 여는 중의 붙여넣기는 두 번 저장한다. 읽기마다 0.7초를 늦추면
      // 24초쯤 걸린다. 그래서 이 경우만 더 기다리고, 대신 저장될 때까지 글이 늘 초안에 있는지 본다.
      if (paste && how === 'day' && time === 700) {
        await p.waitForTimeout(300);
        for (const end = Date.now() + 40000; Date.now() < end && !(await holding(vault, 'more')).length; await p.waitForTimeout(300)) {
          const kept = await p.evaluate(() => Object.entries(localStorage).filter(([key]) => /draft|recover/i.test(key)).map(([, value]) => value).join());
          if (!(await holding(vault, 'more')).length) { expect(kept).toContain('more'); expect(kept).toContain('둘째 줄'); }
        }
      }
      await expect.poll(() => holding(vault, paste ? 'more' : words + ' more'), { timeout: 15000 }).toEqual([target + ' ×1']);
      if (paste) expect(await holding(vault, '둘째 줄')).toEqual([target + ' ×1']);
      expect(await readFile(join(vault, note), 'utf8')).toBe(before);
      await p.screenshot({ path: info.outputPath('done.png') });
    }, 'light');
  });

test('여는 중에 아무것도 치지 않으면 커서는 노트에 있고, 트리에서 누른 명령 키는 트리로 간다', async ({}, info) => {
  test.setTimeout(120000);
  await desktop(info, async p => {
    const rows = nav(p).locator('[data-node$=".md"]');
    await rows.nth(0).click();
    await expect(body(p)).toBeFocused();
    await slow(p, 500);
    await rows.nth(1).click();
    const name = await rows.nth(1).getAttribute('data-node');
    await p.keyboard.press('F2');
    await expect(nav(p).locator('.mi-page-rename')).toBeFocused();
    await p.screenshot({ path: info.outputPath('rename.png') });
    await p.keyboard.press('Escape');
    await p.waitForTimeout(2500);
    await expect(main(p).locator('.mi-note')).toBeVisible();
    await rows.nth(0).click();
    await expect(body(p)).toBeFocused({ timeout: 8000 });
    // 연달아 누르면 마지막 노트에 들어간다.
    await rows.nth(1).click();
    await rows.nth(0).click();
    await p.keyboard.type('last one', { delay: 20 });
    await expect(main(p).locator('.mi-note')).toContainText('last one', { timeout: 8000 });
    expect(name).toBeTruthy();
    await expect(p.locator('.mi-first-input, .mi-first-recovery')).toHaveCount(0);
  }, 'light');
});

test('여는 중에 Alt+1을 누르면 오늘 일지로 간다', async ({}, info) => {
  await desktop(info, async p => {
    const rows = nav(p).locator('[data-node$=".md"]');
    await rows.nth(0).click();
    await expect(body(p)).toBeFocused();
    await slow(p, 300);
    await rows.nth(1).click();
    await p.waitForTimeout(100);
    await p.keyboard.press('Alt+1');
    await expect(p.locator('.mod-root .mi-jr[data-view=day]:visible .jr-day.selected[data-day="2026-12-15"] .le').first()).toBeVisible({ timeout: 15000 });
    await expect(p.locator('.mi-first-input, .mi-first-recovery')).toHaveCount(0);
    await p.screenshot({ path: info.outputPath('today.png') });
  }, 'light');
});

for (const typed of ['', 'ab ', '조합']) test('여는 중에 Ctrl+K를 눌러도 찾기가 열리고 친 글이 남는다 · ' + (typed || '빈 칸'), async ({}, info) => {
  test.setTimeout(150000);
  await desktop(info, async (p, vault) => {
    const rows = nav(p).locator('[data-node$=".md"]'), palette = p.locator('.mi-palette input');
    await rows.nth(0).click();
    await expect(body(p)).toBeFocused();
    await slow(p, 300);
    for (const [i, wait] of [0, 60, 200].entries()) {
      const row = rows.nth(1 - i % 2), path = (await row.getAttribute('data-node'))!.slice(3);
      const words = typed && typed + 'k' + i, last = typed === '조합' ? '글' : '';
      await row.click();
      if (typed === '조합') {
        // 마지막 음절은 아직 조합 중이다.
        await p.keyboard.type(words, { delay: 10 });
        const cdp = await p.context().newCDPSession(p);
        for (const text of ['ㄱ', '그', '글']) await cdp.send('Input.imeSetComposition', { text, selectionStart: 1, selectionEnd: 1 });
      } else if (words) await p.keyboard.type(words, { delay: 10 });
      await p.waitForTimeout(wait);
      await p.keyboard.press('Control+k');
      await expect(palette).toBeFocused();
      await p.waitForTimeout(1500);
      await expect(palette).toBeFocused();
      await p.screenshot({ path: info.outputPath('palette' + i + '.png') });
      await p.keyboard.press('Escape');
      await expect(body(p)).toBeFocused({ timeout: 8000 });
      await p.keyboard.type('end' + i, { delay: 20 });
      await expect.poll(() => holding(vault, words + last + 'end' + i), { timeout: 15000 }).toEqual([path + ' ×1']);
      await expect(p.locator('.mi-first-input, .mi-first-recovery')).toHaveCount(0);
    }
  }, 'light');
});

for (const time of [0, 300, 700]) test('Alt+←·Alt+→로 오가며 바로 친 글이 가는 노트에 들어간다 · ' + time, async ({}, info) => {
  test.setTimeout(150000);
  await desktop(info, async (p, vault) => {
    const rows = nav(p).locator('[data-node$=".md"]'), paths: string[] = [];
    // 단이 여럿인 노트의 글에서는 Alt+방향키가 단을 옮기므로 단이 하나인 노트를 쓴다.
    for (const i of [0, 1]) {
      const row = rows.nth(i + 1);
      await row.click();
      await expect(body(p)).toBeFocused();
      paths.push((await row.getAttribute('data-node'))!.slice(3));
      await p.keyboard.type('old' + i, { delay: 20 });
      await expect.poll(() => holding(vault, 'old' + i), { timeout: 15000 }).toEqual([paths[i] + ' ×1']);
    }
    if (time) await slow(p, time);
    for (const [i, key] of ['Alt+ArrowLeft', 'Alt+ArrowRight', 'Alt+ArrowLeft'].entries()) {
      const to = paths[i % 2], from = await readFile(join(vault, 'MI', paths[1 - i % 2]), 'utf8');
      await p.keyboard.press(key);
      await p.keyboard.type('went' + i, { delay: 30 });
      await p.screenshot({ path: info.outputPath('typing' + i + '.png') });
      await expect.poll(() => holding(vault, 'went' + i), { message: key, timeout: 25000 }).toEqual([to + ' ×1']);
      await expect(p.locator('.mi-first-input, .mi-first-recovery')).toHaveCount(0);
      // 전에 쓰던 자리에 이어진다.
      expect(await readFile(join(vault, 'MI', to), 'utf8')).toContain('old' + i % 2);
      expect(await readFile(join(vault, 'MI', paths[1 - i % 2]), 'utf8')).toBe(from);
      await p.screenshot({ path: info.outputPath('went' + i + '.png') });
    }
  }, 'light');
});
