import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const local = createRequire(resolve('package.json'));

test('letters typed between the click and the new note wait for that note, in order', async () => {
  const { build } = local('esbuild') as typeof import('esbuild');
  const { chromium } = local('playwright') as typeof import('playwright');
  const code = (await build({ entryPoints: ['src/editor/newNoteFocus.ts'], bundle: true, write: false, format: 'iife', globalName: 'focus', platform: 'browser', external: ['obsidian'], banner: { js: 'var require = () => ({});' } })).outputFiles[0].text;
  const browser = await chromium.launch(process.env.MI_BROWSER ? { executablePath: process.env.MI_BROWSER } : { channel: 'msedge' });
  try {
    const page = await browser.newPage();
    await page.setContent('<div class="mi-root"><button data-node="a">a</button><input></div>');
    await page.addScriptTag({ content: code });
    await page.locator('button').focus();
    await page.evaluate(() => { (window as any).stop = (window as any).focus.collectEarlyKeys(document, 'n1'); });
    await page.keyboard.press('ArrowDown');
    await page.keyboard.type('a b');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Delete');
    assert.deepEqual(await page.evaluate(() => (window as any).focus.takeEarlyKeys(document, 'n2').length), 0);
    assert.deepEqual(await page.evaluate(() => (window as any).focus.takeEarlyKeys(document, 'n1').map((e: KeyboardEvent) => e.key)), ['a', ' ', 'b', 'Enter']);
    await page.keyboard.type('c');
    assert.deepEqual(await page.evaluate(() => (window as any).stop().length), 0);
    await page.evaluate(() => { (window as any).stop = (window as any).focus.collectEarlyKeys(document, 'n1'); });
    await page.locator('input').focus();
    await page.keyboard.type('field');
    assert.equal(await page.locator('input').inputValue(), 'field');
    assert.equal(await page.evaluate(() => (window as any).stop().length), 0);
  } finally { await browser.close(); }
});
