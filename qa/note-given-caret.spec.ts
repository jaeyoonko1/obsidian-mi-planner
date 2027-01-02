import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.mjs';
import { desktop, main, nav, note } from './auroraHarness';
import { expect, test } from './harness';

// 노트를 열면 화면이 스스로 커서를 둔다. 사람이 치거나 누르기 전에는 단축키가 커서 없는 화면에서처럼 움직여야 한다.
async function files(vault: string) {
  const root = join(vault, 'MI/노트');
  return Object.fromEntries(await Promise.all((await readdir(root, { recursive: true })).filter(name => name.endsWith('.md'))
    .map(async name => [name, await readFile(join(root, name), 'utf8')])));
}
const body = (p: Page) => main(p).locator('.mi-note .le').last();
const open = async (p: Page) => {
  await nav(p).locator('[data-node="' + note + '"]').first().click();
  await expect(body(p)).toBeFocused();
  await p.waitForTimeout(300);
};

for (const columns of [false, true]) test('노트를 연 직후의 단축키는 글을 바꾸지 않는다' + (columns ? ' · 두 단' : ''), async ({}, info) => {
  test.setTimeout(180000);
  await desktop(info, async (p, vault) => {
    const path = join(vault, note), source = await readFile(path, 'utf8');
    await writeFile(path, source.slice(0, source.indexOf('\n---\n') + 5) + '왼쪽 글\n- 둘째 줄\n' + (columns ? '\n<!-- column -->\n오른쪽 글\n- 둘째 줄\n' : ''));
    await p.waitForTimeout(1500);
    const before = await files(vault);
    for (const key of ['Control+1', 'Alt+ArrowUp', 'Alt+ArrowDown', 'Control+Enter', 'Control+Shift+Enter', 'Control+Backspace', 'Backspace', 'Tab',
      'Shift+Tab', 'Alt+Shift+ArrowRight', 'Alt+Shift+ArrowDown', 'Control+Alt+ArrowLeft', 'Control+b', 'Control+.', 'Alt+8', 'Control+x', 'Control+c']) {
      await nav(p).locator('[data-nav=today]').first().click();
      await expect(main(p).locator('.mi-jr')).toBeVisible();
      await open(p);
      await p.keyboard.press(key);
      await p.waitForTimeout(250);
      await p.keyboard.press('Escape');
      expect(await files(vault), key).toEqual(before);
    }
    await p.waitForTimeout(1500);
    expect(await files(vault)).toEqual(before);
    await nav(p).locator('[data-nav=today]').first().click();
    await open(p);
    await p.keyboard.press('Alt+1');
    await expect(main(p).locator('.mi-jr')).toBeVisible();
    expect(await files(vault)).toEqual(before);
  }, 'light');
});

test('노트를 연 뒤 Alt+←는 앞 화면으로 가고, 휴지통 확인을 닫은 뒤의 Delete도 글을 지우지 않는다', async ({}, info) => {
  test.setTimeout(120000);
  await desktop(info, async (p, vault) => {
    const before = await files(vault);
    await open(p);
    for (const cancel of ['Escape', 'Enter', 'click', 'Escape']) {
      await p.keyboard.press('Delete');
      const dialog = p.locator('dialog[open]:visible, .modal:visible').first();
      await expect(dialog).toBeVisible();
      const button = dialog.getByRole('button', { name: '취소' });
      if (cancel === 'Escape') await p.keyboard.press('Escape');
      else if (cancel === 'Enter') { await button.focus(); await p.keyboard.press('Enter'); }
      else await button.click();
      await expect(dialog).toBeHidden();
      await p.waitForTimeout(300);
    }
    expect(await files(vault)).toEqual(before);
    await p.keyboard.press('Alt+ArrowLeft');
    await expect(main(p).locator('.mi-jr')).toBeVisible();
  }, 'light');
});

test('누른 적 없는 두 단 노트로 Alt+←로 돌아와 치면 마지막 단 끝에 들어간다', async ({}, info) => {
  test.setTimeout(120000);
  await desktop(info, async (p, vault) => {
    const path = join(vault, note), source = await readFile(path, 'utf8');
    await writeFile(path, source.slice(0, source.indexOf('\n---\n') + 5) + '왼쪽 글\n\n<!-- column -->\n오른쪽 글\n');
    await p.waitForTimeout(1500);
    await open(p);
    const other = nav(p).locator('[data-node$=".md"]:visible:not([data-node="' + note + '"])').first();
    await other.click();
    await p.waitForTimeout(900);
    await p.keyboard.press('Alt+ArrowLeft');
    await expect.poll(() => p.evaluate(() => window.app!.workspace.getActiveFile()?.path)).toBe(note);
    await expect(body(p)).toBeFocused();
    await p.waitForTimeout(900);
    await p.keyboard.type('XYZ', { delay: 60 });
    await expect.poll(() => readFile(path, 'utf8'), { timeout: 15000 }).toContain('오른쪽 글XYZ');
  }, 'light');
});

test('노트를 연 뒤 한/영이나 Caps Lock을 눌러도 커서가 글에 남는다', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    const before = await files(vault);
    const keys = [['HangulMode', 'Lang1', 21], ['HangulMode', 'AltRight', 21], ['Process', 'Lang1', 229], ['HanjaMode', 'Lang2', 25], ['CapsLock', 'CapsLock', 20],
      ['NumLock', 'NumLock', 144], ['PrintScreen', 'PrintScreen', 44], ['AudioVolumeUp', 'AudioVolumeUp', 175]] as const;
    for (const how of ['tree', 'palette']) {
      await nav(p).locator('[data-nav=today]').first().click();
      if (how === 'tree') await open(p);
      else {
        await p.keyboard.press('Control+k');
        await p.keyboard.insertText('검출력 비교');
        await expect(p.locator('.mi-palette:visible .pi').first()).toContainText('검출력 비교');
        await p.keyboard.press('Enter');
        await expect(body(p)).toBeFocused();
        await p.waitForTimeout(300);
      }
      for (const [key, code, keyCode] of keys) {
        await p.evaluate(([key, code, keyCode]) => {
          for (const type of ['keydown', 'keyup']) document.activeElement!.dispatchEvent(new KeyboardEvent(type, { key, code, keyCode, bubbles: true, cancelable: true } as KeyboardEventInit));
        }, [key, code, keyCode] as const);
        await p.waitForTimeout(60);
        await expect(body(p), how + ' ' + key + ' ' + code).toBeFocused();
      }
      await p.keyboard.press('Alt+1');
      await expect(main(p).locator('.mi-jr')).toBeVisible();
      expect(await files(vault)).toEqual(before);
    }
  }, 'light');
});
