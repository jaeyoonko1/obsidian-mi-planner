import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.mjs';
import { desktop, main, nav } from './auroraHarness';
import { expect, test } from './harness';

// Windows turns the input method off while nothing editable has the focus. The first Korean letter then
// arrives as a Latin one, so the text must own the focus before any key is pressed.
const notes = (p: Page) => nav(p).locator('[data-node^="MI/노트/"][data-node$=".md"]:visible');
const editable = (p: Page) => p.evaluate(() => (document.activeElement as HTMLElement).isContentEditable);
const text = (p: Page) => main(p).locator('.mi-note .le').last();
async function files(vault: string) {
  const root = join(vault, 'MI/노트');
  return Object.fromEntries(await Promise.all((await readdir(root, { recursive: true })).filter(name => name.endsWith('.md'))
    .map(async name => [name, await readFile(join(root, name), 'utf8')])));
}
async function compose(p: Page) {
  const ime = await p.context().newCDPSession(p);
  for (const syllable of ['ㅎ', '하', '한']) await ime.send('Input.imeSetComposition', { text: syllable, selectionStart: 1, selectionEnd: 1 });
  await ime.send('Input.insertText', { text: '한' });
  await ime.detach();
}
const routes: Record<string, (p: Page) => Promise<void>> = {
  tree: p => notes(p).first().click(),
  'Ctrl+K': async p => {
    await p.keyboard.press('Control+k');
    await p.locator('.mi-palette input[type=search]').fill('검출력 비교');
    await p.waitForTimeout(700);
    await p.keyboard.press('Enter');
  },
  'tab return': async p => {
    await notes(p).first().click();
    await expect(text(p)).toBeFocused();
    await p.evaluate(() => {
      (window.app!.workspace.activeLeaf as any).tabHeaderEl.dataset.back = 'yes';
      return (window.app as any).plugins.plugins['mi-planner'].host.open('issues', '', true);
    });
    await p.waitForTimeout(800);
    await p.locator('.workspace-tab-header[data-back=yes]').click();
  },
  'tab return after Escape': async p => {
    await notes(p).first().click();
    await expect(text(p)).toBeFocused();
    await p.keyboard.press('Escape');
    expect(await editable(p)).toBe(false);
    await p.evaluate(() => {
      (window.app!.workspace.activeLeaf as any).tabHeaderEl.dataset.back = 'yes';
      return (window.app as any).plugins.plugins['mi-planner'].host.open('issues', '', true);
    });
    await p.waitForTimeout(800);
    await p.locator('.workspace-tab-header[data-back=yes]').click();
  },
};
for (const [name, route] of Object.entries(routes)) test('노트를 열면 첫 글자부터 한글로 조합할 수 있다 · ' + name, async ({}, info) => {
  test.setTimeout(120000);
  await desktop(info, async (p, vault) => {
    const before = await files(vault);
    await route(p);
    await expect(main(p).locator('.mi-note')).toBeVisible();
    await expect.poll(() => editable(p)).toBe(true);
    await p.screenshot({ path: info.outputPath('opened.png') });
    await p.waitForTimeout(4000);
    expect(await files(vault)).toEqual(before);
    await compose(p);
    await expect.poll(async () => Object.values(await files(vault)).filter(value => value.includes('한') && !Object.values(before).includes(value)).length, { timeout: 9000 }).toBe(1);
    const [changed, value] = Object.entries(await files(vault)).find(([name, value]) => before[name] !== value)!;
    expect(value.length, changed).toBe(before[changed]!.length + 1);
  });
});

test('트리에서 연 노트는 글에 커서가 있어도 F2와 Delete를 트리가 받고, 글을 친 뒤에는 글이 받는다', async ({}, info) => {
  test.setTimeout(120000);
  await desktop(info, async (p, vault) => {
    await notes(p).first().click();
    await expect(text(p)).toBeFocused();
    const before = await files(vault);
    await p.keyboard.press('F2');
    await expect(p.getByLabel('페이지 이름')).toBeVisible();
    await p.keyboard.press('Escape');
    await expect(p.getByLabel('페이지 이름')).toHaveCount(0);
    await p.keyboard.press('Delete');
    await expect(p.locator('dialog[open]:visible, .modal:visible').first()).toBeVisible();
    await p.screenshot({ path: info.outputPath('delete.png') });
    await p.keyboard.press('Escape');
    expect(await files(vault)).toEqual(before);
    await text(p).click();
    await p.keyboard.type('ab');
    await p.keyboard.press('ArrowLeft');
    await p.keyboard.press('Delete');
    await expect(p.locator('dialog[open]:visible, .modal:visible')).toHaveCount(0);
    await expect.poll(async () => Object.values(await files(vault)).some(value => /a(?!b)/.test(value) && !Object.values(before).includes(value)), { timeout: 9000 }).toBe(true);
  });
});

test('긴 노트를 열어도 화면이 커서가 있는 끝으로 내려가지 않는다', async ({}, info) => {
  test.setTimeout(120000);
  await desktop(info, async (p, vault) => {
    const name = Object.keys(await files(vault)).find(name => name.includes('검출력 비교'))!;
    const path = join(vault, 'MI/노트', name);
    const source = await readFile(path, 'utf8');
    await writeFile(path, source.trimEnd() + '\n' + Array.from({ length: 200 }, (_, i) => '- 줄 ' + i).join('\n') + '\n\n| 가 | 나 |\n| --- | --- |\n| 1 | 2 |\n');
    await p.waitForTimeout(1500);
    await nav(p).locator('[data-node$="' + name.split(/[\\/]/).pop() + '"]:visible').click();
    await expect.poll(() => editable(p)).toBe(true);
    await p.waitForTimeout(800);
    await p.screenshot({ path: info.outputPath('long.png') });
    const top = () => main(p).locator('.pscroll').evaluate(el => el.scrollTop);
    expect(await top()).toBe(0);
    await p.keyboard.press('PageDown');
    await expect.poll(top).toBeGreaterThan(200);
    const read = await top();
    expect(read).toBeLessThan(1200);
    await p.keyboard.press('Control+c');
    await p.waitForTimeout(300);
    expect(await top()).toBe(read);
  });
});
