import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.mjs';
import { desktop, main, nav, openNote } from './auroraHarness';
import { expect, test } from './harness';

// 't' goes to today and 'n' adds a task when the day opens without a caret.
const text = 'qwertyuiopn';
const day = '2026-12-11', file = '2026/' + day + '.md';
const routes: Record<string, (p: Page) => Promise<void>> = {
  async search(p) {
    await p.keyboard.press('Control+k');
    await p.locator('.mi-palette input[type=search]').fill(day);
    await expect(p.locator('.mi-palette .pi').filter({ hasText: day }).first()).toBeVisible();
    await p.waitForTimeout(500);
    await p.keyboard.press('Enter');
  },
  async tree(p) { await nav(p).locator('[data-date="' + day + '"]').click(); },
};
async function journals(vault: string) {
  const root = join(vault, 'MI/일지'), found: Record<string, string> = {};
  for (const name of await readdir(root, { recursive: true })) if (name.endsWith('.md')) found[name.replaceAll('\\', '/')] = await readFile(join(root, name), 'utf8');
  return found;
}
for (const [name, route] of Object.entries(routes)) for (const from of ['note', 'journal'] as const)
  test('지난 날짜의 일지를 열고 바로 친 글이 그 날짜에 남는다 · ' + name + ' · ' + from, async ({}, info) => {
    test.setTimeout(120000);
    await desktop(info, async (p, vault) => {
      await mkdir(join(vault, 'MI/일지/2026'), { recursive: true });
      if (!(file in await journals(vault))) await writeFile(join(vault, 'MI/일지', file), '---\nmi_type: "journal"\nmi_id: "jr/' + day + '"\n---\n- 지난 글\n');
      await expect(nav(p).locator('[data-date="' + day + '"]')).toBeVisible();
      if (from === 'note') await openNote(p);
      else {
        await p.evaluate(() => (window.app as any).commands.executeCommandById('mi-planner:today'));
        await expect(main(p).locator('.jr-day.selected .le:visible').first()).toBeFocused();
      }
      const before = await journals(vault);
      await route(p);
      await expect(main(p).locator('.jr-day.selected[data-day="' + day + '"] .le:visible')).toBeVisible();
      await p.waitForTimeout(600);
      await p.keyboard.type(text, { delay: 60 });
      await p.screenshot({ path: info.outputPath('typed.png') });
      await expect.poll(async () => (await journals(vault))[file], { timeout: 9000 }).toContain(text);
      const after = await journals(vault);
      for (const other of Object.keys(after)) if (other !== file) expect(after[other], other).toBe(before[other]);
      // Escape leaves the text, and then the single keys work as before.
      await p.keyboard.press('Escape');
      await p.keyboard.press('t');
      await expect(main(p).locator('.jr-day.selected[data-day="2026-12-15"]')).toBeVisible();
    });
  });

const open = (p: Page) => p.evaluate(day => (window.app as any).plugins.plugins['mi-planner'].host.context.open('day', day), day);
const button = (target: string) => (p: Page) => main(p).locator('[data-jr-' + target + ']').click();
const press = (...keys: string[]) => async (p: Page) => { for (const key of keys) { await p.keyboard.press(key); await p.waitForTimeout(500); } };
const moves: [string, (p: Page) => Promise<void>, string, string][] = [
  ['prev button', button('nav=prev'), 'day', '2026-12-10'],
  ['next button', button('nav=next'), 'day', '2026-12-12'],
  ['Alt+PageUp', press('Alt+PageUp'), 'day', '2026-12-10'],
  ['Alt+PageDown', press('Alt+PageDown'), 'day', '2026-12-12'],
  ['week and day buttons', async p => { await button('view=week')(p); await p.waitForTimeout(500); await button('view=day')(p); }, 'day', day],
  ['Alt+2, Alt+1', press('Alt+2', 'Alt+1'), 'day', day],
  ['week, prev button', async p => { await button('view=week')(p); await p.waitForTimeout(500); await button('nav=prev')(p); }, 'week', '2026-12-04'],
  ['week, Alt+PageUp', press('Alt+2', 'Alt+PageUp'), 'week', '2026-12-04'],
  ['day strip', p => main(p).locator('.jr-strip button').filter({ hasText: '10' }).click(), 'day', '2026-12-10'],
  ['task list button', button('todo'), 'day', day],
  ['Alt+3, Alt+1', press('Alt+3', 'Alt+1'), 'day', day],
  ['month, arrow, Enter', press('Alt+3', 'ArrowLeft', 'Enter'), 'day', '2026-12-10'],
  ['another tab and back', async p => {
    await p.evaluate(() => {
      (window.app.workspace.activeLeaf as any).tabHeaderEl.dataset.back = 'yes';
      return (window.app as any).plugins.plugins['mi-planner'].host.open('issues', '', true);
    });
    await p.waitForTimeout(800);
    await p.locator('.workspace-tab-header[data-back=yes]').click();
  }, 'day', day],
  ['Escape, PageUp', press('Escape', 'PageUp'), 'day', '2026-12-10'],
];
for (const [name, move, view, target] of moves) for (const writing of [false, true])
  test('날짜를 옮기고 바로 친 글이 옮긴 날짜에 남는다 · ' + name + ' · ' + (writing ? 'caret' : 'no caret'), async ({}, info) => {
    test.setTimeout(120000);
    await desktop(info, async (p, vault) => {
      await open(p);
      await expect(main(p).locator('.jr-day.selected[data-day="' + day + '"] .le:visible')).toBeFocused();
      if (!writing) await p.keyboard.press('Escape');
      await move(p);
      await expect(main(p).locator('.mi-jr[data-view=' + view + ']:visible, .mi-jr[data-view=' + view + ']').first()).toBeVisible();
      await expect(main(p).locator('.jr-days:not(.mi-ghost) .jr-day[data-day="' + target + '"] .le:visible')).toBeVisible();
      await p.waitForTimeout(300);
      await p.keyboard.type(text, { delay: 60 });
      await p.screenshot({ path: info.outputPath('typed.png') });
      await expect.poll(async () => Object.entries(await journals(vault)).filter(([, value]) => value.includes(text)).map(([name]) => name),
        { timeout: 9000 }).toEqual([expect.stringContaining('2026-12-' + (view === 'week' ? '' : target.slice(8)))]);
      const found = Object.entries(await journals(vault)).find(([, value]) => value.includes(text))![0];
      if (view === 'week') expect(found >= '2026/2026-11-30' && found <= '2026/2026-12-06.md', found).toBe(true);
    });
  });

test('빈 날짜를 단추와 키로 넘기기만 하면 파일이 생기거나 바뀌지 않고, 단추의 Enter는 계속 넘긴다', async ({}, info) => {
  test.setTimeout(120000);
  await desktop(info, async (p, vault) => {
    await p.evaluate(() => (window.app as any).plugins.plugins['mi-planner'].host.context.open('day', '2026-12-15'));
    await expect(main(p).locator('.jr-day.selected .le:visible')).toBeFocused();
    await p.waitForTimeout(3000);
    const before = await journals(vault);
    for (let i = 0; i < 5; i++) { await button('nav=next')(p); await p.waitForTimeout(500); }
    await press('Alt+PageDown', 'Alt+PageDown', 'Alt+PageUp')(p);
    await button('view=week')(p);
    await p.waitForTimeout(500);
    await press('Alt+PageDown', 'Alt+1')(p);
    await p.waitForTimeout(6000);
    expect(await journals(vault)).toEqual(before);
    const selected = main(p).locator('.jr-days:not(.mi-ghost) .jr-day.selected:visible');
    const from = await selected.getAttribute('data-day');
    await main(p).locator('[data-jr-nav=next]').focus();
    await press('Enter', 'Enter')(p);
    const shown = new Date(Date.parse(from!) + 2 * 864e5).toISOString().slice(0, 10);
    await expect(selected).toHaveAttribute('data-day', shown);
    await expect(main(p).locator('[data-jr-nav=next]')).toBeFocused();
  });
});

const quick: [string, (p: Page) => Promise<void>, string][] = [
  ['Ctrl+K', routes.search!, day], ['tree', routes.tree!, day], ['Alt+PageDown', p => p.keyboard.press('Alt+PageDown'), '2026-12-16'],
  ['prev button', button('nav=prev'), '2026-12-14'],
];
for (const [name, move, target] of quick) test('옮기자마자 쉬지 않고 친 글도 첫 글자부터 남는다 · ' + name, async ({}, info) => {
  test.setTimeout(120000);
  await desktop(info, async (p, vault) => {
    await p.evaluate(() => (window.app as any).plugins.plugins['mi-planner'].host.context.open('day', '2026-12-15'));
    await expect(main(p).locator('.jr-day.selected .le:visible')).toBeFocused();
    await move(p);
    await p.keyboard.type(text);
    await p.screenshot({ path: info.outputPath('typed.png') });
    await expect.poll(async () => Object.entries(await journals(vault)).filter(([, value]) => value.includes(text)).map(([name]) => name),
      { timeout: 9000 }).toEqual([expect.stringContaining(target)]);
  });
});

// j, k, x, space and t used to change the to-do list beside the journal while nothing there had the focus.
for (const words of ['check list', 'kickoff max', 'kit 정리', 'jx jx', 'test', 'note']) for (const keys of [['Escape', 'ArrowLeft'], ['Alt+2', 'Escape', 'PageUp']])
  test('커서 없이 친 글은 그 날짜에 남고 할 일을 바꾸지 않는다 · ' + words + ' · ' + keys.join(' '), async ({}, info) => {
    test.setTimeout(120000);
    await desktop(info, async (p, vault) => {
      const issues = async () => Object.fromEntries(await Promise.all((await readdir(join(vault, 'MI/이슈'))).filter(name => name.endsWith('.md'))
        .map(async name => [name, await readFile(join(vault, 'MI/이슈', name), 'utf8')])));
      await open(p);
      await expect(main(p).locator('.jr-day.selected[data-day="' + day + '"] .le:visible')).toBeFocused();
      if (!await main(p).locator('.jr-pane').isVisible()) await button('todo')(p);
      await expect(main(p).locator('.jr-pane [data-iss]').first()).toBeVisible();
      const before = await issues();
      await press(...keys)(p);
      await p.keyboard.type(words, { delay: 60 });
      await p.screenshot({ path: info.outputPath('typed.png') });
      await expect.poll(async () => Object.values(await journals(vault)).filter(value => value.includes(words)).length, { timeout: 9000 }).toBe(1);
      expect(await issues()).toEqual(before);
    });
  });

// Windows may send the key under a Korean letter, or only say that an input method took it.
for (const kind of ['letter', 'hidden'] as const) test('커서 없이 한글로 치기 시작해도 할 일과 날짜가 그대로다 · ' + kind, async ({}, info) => {
  test.setTimeout(120000);
  await desktop(info, async (p, vault) => {
    const issues = async () => Object.fromEntries(await Promise.all((await readdir(join(vault, 'MI/이슈'))).filter(name => name.endsWith('.md'))
      .map(async name => [name, await readFile(join(vault, 'MI/이슈', name), 'utf8')])));
    await open(p);
    await expect(main(p).locator('.jr-day.selected[data-day="' + day + '"] .le:visible')).toBeFocused();
    const before = await issues();
    await press('Escape', 'ArrowLeft')(p);
    const ime = await p.context().newCDPSession(p);
    for (const [code, letter, done] of [['KeyK', 'ㅏ', '아'], ['KeyT', 'ㅅ', '시'], ['KeyX', 'ㅌ', '타'], ['KeyN', 'ㅜ', '우']]) {
      await ime.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key: kind === 'hidden' ? 'Process' : letter,
        windowsVirtualKeyCode: kind === 'hidden' ? 229 : code!.charCodeAt(3) });
      await ime.send('Input.imeSetComposition', { text: letter!, selectionStart: 1, selectionEnd: 1 });
      await ime.send('Input.insertText', { text: done! });
      await ime.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: letter });
    }
    await p.screenshot({ path: info.outputPath('typed.png') });
    await expect.poll(async () => (await journals(vault))['2026/2026-12-10.md'], { timeout: 9000 }).toContain('아시타우');
    expect(await issues()).toEqual(before);
  });
});

test('탭으로 돌아온 직후의 Ctrl+Shift+.은 밀도를 바꾸고, 글을 친 뒤에는 글자 크기를 바꾼다', async ({}, info) => {
  test.setTimeout(120000);
  await desktop(info, async p => {
    await open(p);
    await expect(main(p).locator('.jr-day.selected[data-day="' + day + '"] .le:visible')).toBeFocused();
    const root = main(p), density = () => root.getAttribute('data-density');
    await p.evaluate(() => {
      (window.app.workspace.activeLeaf as any).tabHeaderEl.dataset.back = 'yes';
      return (window.app as any).plugins.plugins['mi-planner'].host.open('issues', '', true);
    });
    await p.waitForTimeout(800);
    await p.locator('.workspace-tab-header[data-back=yes]').click();
    await p.waitForTimeout(500);
    await expect(root.locator('.jr-day.selected .le:visible')).toBeFocused();
    const first = await density();
    await p.keyboard.press('Control+Shift+.');
    await expect.poll(density).not.toBe(first);
    const second = await density();
    await p.keyboard.press('Control+Shift+.');
    await expect.poll(density).not.toBe(second);
    const third = await density();
    await p.keyboard.type('abc');
    await p.keyboard.press('Control+Shift+.');
    await p.waitForTimeout(500);
    expect(await density()).toBe(third);
  });
});
